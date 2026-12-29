---
title: "LangGraph: Parallelism and Send"
description: Static parallel branches, dynamic fan-out with Send, map-reduce graphs and RunnableParallel inside a node
date: 2026-12-29
sidebar:
  order: 12
---

# LangGraph: Parallelism and Send

> **Audience:** Anyone who wants to fan work out across branches, then fan the results back in - including a number of branches that is only known at run time.

Part of the [LangGraph course](/langgraph/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output shown above it.

A sequential graph is a list of things that happen one after another. Parallelism is how you say "these things are independent": fan out from `START` or from a routing function, let LangGraph schedule the branches in the same superstep, and combine their writes with a reducer. This lesson covers the two ways to fan out - static branches known when the graph is built, and dynamic `Send` tasks created from the state - and ends with the map-reduce shape and `RunnableParallel` inside a single node.

---

## Table of Contents

1. [Setup](#1-setup)
2. [Static parallel branches](#2-static-parallel-branches)
3. [Dynamic fan-out with Send](#3-dynamic-fan-out-with-send)
4. [Map-reduce](#4-map-reduce)
5. [RunnableParallel inside a node](#5-runnableparallel-inside-a-node)
6. [What to take away](#6-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.10 or newer
- [uv](https://docs.astral.sh/uv/) (or pip/venv — the imports are the same)
- **No API key or model endpoint is needed.** Every example on this page builds and runs a local LangGraph graph with mock data and no model calls.

### Install dependencies

```bash
uv init langgraph-parallelism-demo
cd langgraph-parallelism-demo
uv add langgraph
```

`langchain-core` is installed as a dependency of `langgraph`, so `RunnableParallel` in [section 5](#5-runnableparallel-inside-a-node) works without another package.

:::caution
These lessons need no `.env` file and no API key. If you extend an example to call a model, keep credentials in `.env` and never commit that file or paste a real key into code.
:::

:::note
The expected outputs below were captured from actual runs of the full scripts. Each full script has `assert` lines for deterministic verification. Focus snippets assume imports and helpers defined in the full script in the same section. Parallel branches may execute and finish in a different order on each run; the expected outputs are deterministic because the state reducers fix the order in which writes are combined.
:::

---

## 2. Static parallel branches

When the branches are known when you build the graph, wire them as separate nodes with edges from `START`. Each branch returns a partial state update, and the fan-in node waits for all of them.

`01_static_fanout.py` — focus on the reducer for the shared key and the fan-out/fan-in edges (assumes `State`, the three branch nodes, `summarize` and `builder` from the full script):

```python
def merge_findings(left: list[str], right: list[str]) -> list[str]:
    return sorted(left + right)

class State(TypedDict):
    text: str
    findings: Annotated[list[str], merge_findings]
    summary: str

for branch in ("count_chars", "first_word", "count_words"):
    builder.add_edge(START, branch)  # fan-out
builder.add_edge(["count_chars", "first_word", "count_words"], "summarize")  # fan-in
builder.add_edge("summarize", END)
```

Expected output (`uv run 01_static_fanout.py`, deterministic, no API key needed, full script below):

```text
findings: ['chars: 22', 'first: graphs', 'words: 4']
summary: chars: 22 | first: graphs | words: 4
```

What to notice:

- **Fan-out is just three edges from `START`.** `count_chars`, `first_word` and `count_words` all become runnable in the same superstep, so LangGraph can run them as parallel tasks instead of one after another.
- **Fan-in waits for every listed branch.** `builder.add_edge(["count_chars", "first_word", "count_words"], "summarize")` tells LangGraph to run `summarize` once, after all three branches finish. With plain separate edges to `summarize`, a join can run once per arriving branch when the paths have different lengths.
- **All three branches write the same key, so `findings` needs a reducer.** Without `Annotated[list[str], ...]`, two parallel writes to `findings` raise `InvalidUpdateError: At key 'findings': Can receive only one value per step. Use an Annotated key to handle multiple values.`
- **The reducer decides the merged value.** `merge_findings` combines the lists and sorts them, so the output order is fixed even though branch completion order is not guaranteed. `operator.add` would also work; the output order then follows LangGraph's deterministic merge order for the branches.
- **`summary` has no reducer because only one node writes it.** `summarize` reads the already-combined `findings` list and writes a single string.

<details>
<summary>Full runnable script: <code>01_static_fanout.py</code></summary>

```python
from typing import Annotated, TypedDict

from langgraph.graph import END, START, StateGraph


def merge_findings(left: list[str], right: list[str]) -> list[str]:
    return sorted(left + right)


class State(TypedDict):
    text: str
    findings: Annotated[list[str], merge_findings]
    summary: str


def count_chars(state: State) -> dict:
    return {"findings": [f"chars: {len(state['text'])}"]}


def first_word(state: State) -> dict:
    return {"findings": [f"first: {state['text'].split()[0]}"]}


def count_words(state: State) -> dict:
    return {"findings": [f"words: {len(state['text'].split())}"]}


def summarize(state: State) -> dict:
    return {"summary": " | ".join(state["findings"])}


builder = StateGraph(State)
builder.add_node("count_chars", count_chars)
builder.add_node("first_word", first_word)
builder.add_node("count_words", count_words)
builder.add_node("summarize", summarize)
for branch in ("count_chars", "first_word", "count_words"):
    builder.add_edge(START, branch)
builder.add_edge(["count_chars", "first_word", "count_words"], "summarize")
builder.add_edge("summarize", END)
graph = builder.compile()

result = graph.invoke({"text": "graphs run in parallel", "findings": [], "summary": ""})
print("findings:", result["findings"])
print("summary:", result["summary"])
assert result["findings"] == ["chars: 22", "first: graphs", "words: 4"]
assert result["summary"] == "chars: 22 | first: graphs | words: 4"
```

</details>

---

## 3. Dynamic fan-out with `Send`

Static branches are fixed when the graph is built. When the number of tasks is only known from the state - one task per item in a list - a routing function returns a list of `Send` objects instead.

`02_send_fanout.py` — focus on the routing function returning `list[Send]` and the worker that receives one payload (assumes `State`, `WorkerInput`, `builder` and `START` from the full script):

```python
class State(TypedDict):
    subjects: list[str]
    results: Annotated[list[str], operator.add]

def fan_out(state: State) -> list[Send]:
    return [Send("worker", {"subject": subject}) for subject in state["subjects"]]

def worker(state: WorkerInput) -> dict:
    subject = state["subject"]
    return {"results": [f"{subject}: {len(subject)}"]}

builder.add_conditional_edges(START, fan_out, ["worker"])
```

Expected output (`uv run 02_send_fanout.py`, deterministic, no API key needed, full script below):

```text
results: ['math: 4', 'history: 7', 'art: 3']
```

What to notice:

- **`Send("worker", payload)` creates one task per item at run time.** `fan_out` reads `state["subjects"]` and returns one `Send` for each subject, so three subjects mean three `worker` invocations in the same superstep. Add a fourth subject and there is a fourth task - no graph rebuild needed.
- **The second argument is the worker's input, not the whole graph state.** `worker` receives only `{"subject": subject}`, which is why it can use the small `WorkerInput` schema. Its return value still updates the shared `State` key `results`.
- **`results` needs a reducer because many workers write it in parallel.** `Annotated[list[str], operator.add]` accumulates each worker's one-item list into the final list.
- **Result order follows the order of `Send` creation in this version, not task completion order.** The script asserts both the exact list and the sorted multiset, so the content check does not depend on ordering.
- **`add_conditional_edges(START, fan_out, ["worker"])` registers the possible destination.** The `Send` objects name `worker` themselves, but the list tells the graph (and its diagram) that `worker` is the target. A path map is not used here because the routing function returns `Send` objects rather than string route keys.

<details>
<summary>Full runnable script: <code>02_send_fanout.py</code></summary>

```python
import operator
from typing import Annotated, TypedDict

from langgraph.graph import END, START, StateGraph
from langgraph.types import Send


class State(TypedDict):
    subjects: list[str]
    results: Annotated[list[str], operator.add]


class WorkerInput(TypedDict):
    subject: str


def fan_out(state: State) -> list[Send]:
    return [Send("worker", {"subject": subject}) for subject in state["subjects"]]


def worker(state: WorkerInput) -> dict:
    subject = state["subject"]
    return {"results": [f"{subject}: {len(subject)}"]}


builder = StateGraph(State)
builder.add_node("worker", worker)
builder.add_conditional_edges(START, fan_out, ["worker"])
builder.add_edge("worker", END)
graph = builder.compile()

result = graph.invoke({"subjects": ["math", "history", "art"], "results": []})
print("results:", result["results"])
assert result["results"] == ["math: 4", "history: 7", "art: 3"]
assert sorted(result["results"]) == sorted(["history: 7", "math: 4", "art: 3"])
```

</details>

---

## 4. Map-reduce

Map-reduce is the fan-out pattern with both halves named: an orchestrator splits the input into tasks, workers **map** over the tasks, and the results are **reduced** into a summary.

`03_map_reduce.py` — focus on the map step fanning out with `Send`, the reducer accumulating worker writes, and the reduce steps (assumes `State`, `orchestrator`, `summarize` and `builder` from the full script):

```python
def fan_out(state: State) -> list[Send]:
    return [Send("worker", {"word": word}) for word in state["tasks"]]

def worker(state: dict) -> dict:
    return {"lengths": [len(state["word"])]}

def reducer(state: State) -> dict:
    return {"total": sum(state["lengths"])}

builder.add_conditional_edges("orchestrator", fan_out, ["worker"])
builder.add_edge("worker", "reducer")
builder.add_edge("reducer", "summarize")
```

Expected output (`uv run 03_map_reduce.py`, deterministic, no API key needed, full script below):

```text
lengths: [6, 3, 3]
total: 12
summary: 3 words, 12 letters
```

What to notice:

- **The map phase is dynamic.** `orchestrator` writes `tasks` by splitting `text`, then `fan_out` creates one `Send` per word. The worker count comes from the input text, not from the graph definition.
- **Two different things are called "reducer" here.** The state annotation `Annotated[list[int], operator.add]` uses a reducer function to combine parallel writes into `lengths`. The `reducer` node then aggregates that combined list into the scalar `total`. The reducer function merges concurrent writes; the reducer node performs the reduce step of map-reduce.
- **`worker -> reducer` waits for the whole map phase.** All worker tasks are created in the same superstep, so `reducer` runs once after they finish and sees the complete `lengths` list.
- **`summarize` is the final presentation step.** It reads the aggregated state and writes one human-readable string. Keeping `reducer` and `summarize` separate makes the data reduction testable independently of the wording.
- **No loop is involved.** The graph's shape stays `START -> orchestrator -> worker(s) -> reducer -> summarize -> END`; the dynamic width comes from `Send`. For loops that repeat until a condition changes, see [loops and control flow](/langgraph/20-loops-and-control-flow/).

<details>
<summary>Full runnable script: <code>03_map_reduce.py</code></summary>

```python
import operator
from typing import Annotated, TypedDict

from langgraph.graph import END, START, StateGraph
from langgraph.types import Send


class State(TypedDict):
    text: str
    tasks: list[str]
    lengths: Annotated[list[int], operator.add]
    total: int
    summary: str


def orchestrator(state: State) -> dict:
    return {"tasks": state["text"].split()}


def fan_out(state: State) -> list[Send]:
    return [Send("worker", {"word": word}) for word in state["tasks"]]


def worker(state: dict) -> dict:
    return {"lengths": [len(state["word"])]}


def reducer(state: State) -> dict:
    return {"total": sum(state["lengths"])}


def summarize(state: State) -> dict:
    return {"summary": f"{len(state['lengths'])} words, {state['total']} letters"}


builder = StateGraph(State)
builder.add_node("orchestrator", orchestrator)
builder.add_node("worker", worker)
builder.add_node("reducer", reducer)
builder.add_node("summarize", summarize)
builder.add_edge(START, "orchestrator")
builder.add_conditional_edges("orchestrator", fan_out, ["worker"])
builder.add_edge("worker", "reducer")
builder.add_edge("reducer", "summarize")
builder.add_edge("summarize", END)
graph = builder.compile()

result = graph.invoke({"text": "graphs fan out", "tasks": [], "lengths": [], "total": 0, "summary": ""})
print("lengths:", result["lengths"])
print("total:", result["total"])
print("summary:", result["summary"])
assert result["lengths"] == [6, 3, 3]  # Send order, not task completion order
assert result["total"] == 12
assert result["summary"] == "3 words, 12 letters"
```

</details>

---

## 5. `RunnableParallel` inside a node

Not every fan-out needs to be a graph-level fan-out. If several pure computations run over the same input and you only want one combined state update, put a `RunnableParallel` inside a single node.

`04_runnable_parallel.py` — focus on running three computations in parallel inside one node (assumes `State` and the `RunnableParallel` import from the full script):

```python
def analyze(state: State) -> dict:
    pipeline = RunnableParallel(
        words=lambda data: len(data["text"].split()),
        chars=lambda data: len(data["text"]),
        upper=lambda data: data["text"].upper(),
    )
    return {"report": pipeline.invoke({"text": state["text"]})}
```

Expected output (`uv run 04_runnable_parallel.py`, deterministic, no API key needed, full script below):

```text
report: {'words': 4, 'chars': 22, 'upper': 'GRAPHS RUN IN PARALLEL'}
```

What to notice:

- **`RunnableParallel` runs the three callables and returns one dictionary** with the keys `words`, `chars` and `upper`. From LangGraph's point of view `analyze` is an ordinary node that writes the single key `report` once.
- **No reducer is needed** because only one node writes `report`. If the branches wrote to the same state key from separate graph nodes, that key would need a reducer.
- **The lambda receives the dictionary passed to `pipeline.invoke`.** `{"text": state["text"]}` is that input, which is why each lambda reads `data["text"]`.
- **Graph-level branches and `RunnableParallel` are different tools.** Use `RunnableParallel` for independent, pure computations over the same input inside one step; use graph branches or `Send` when each branch needs its own node in the graph, its own retries, conditional routing, or state updates. The comparison:

  | | Graph-level parallel branches | `RunnableParallel` inside a node |
  | --- | --- | --- |
  | Unit of work | One node per branch | One callable per branch |
  | State updates | Each branch returns a partial update; shared keys need a reducer | One node returns one dictionary |
  | Dynamic width | `Send` from a conditional edge | Fixed set of keys in the pipeline |
  | Graph visibility | Each branch is visible in the graph and traces | Collapsed into one node |
  | Best for | Branch-specific control, retries, shared state | Independent computations over the same input |

<details>
<summary>Full runnable script: <code>04_runnable_parallel.py</code></summary>

```python
from typing import TypedDict

from langchain_core.runnables import RunnableParallel
from langgraph.graph import END, START, StateGraph


class State(TypedDict):
    text: str
    report: dict


def analyze(state: State) -> dict:
    pipeline = RunnableParallel(
        words=lambda data: len(data["text"].split()),
        chars=lambda data: len(data["text"]),
        upper=lambda data: data["text"].upper(),
    )
    return {"report": pipeline.invoke({"text": state["text"]})}


builder = StateGraph(State)
builder.add_node("analyze", analyze)
builder.add_edge(START, "analyze")
builder.add_edge("analyze", END)
graph = builder.compile()

result = graph.invoke({"text": "graphs run in parallel", "report": {}})
print("report:", result["report"])
assert result["report"] == {"words": 4, "chars": 22, "upper": "GRAPHS RUN IN PARALLEL"}
assert len(result["report"]) == 3
```

</details>

---

## 6. What to take away

- **Static parallel branches are edges from `START` (or any node) to several nodes.** They run in the same superstep instead of sequentially.
- **Fan-in with the list form of `add_edge`.** `add_edge(["a", "b", "c"], "join")` waits for all listed branches before running the join; plain separate edges can trigger a join once per arriving branch on uneven paths.
- **Parallel writes to the same state key need a reducer.** `operator.add` appends lists; a custom reducer like `merge_findings` can also sort the combined result. Without a reducer, parallel writes raise `InvalidUpdateError`.
- **Execution completion order and state merge order are not the same thing.** Reducers and assertions on the final state give you deterministic output even when parallel tasks finish in a different order.
- **`Send` is dynamic fan-out.** A routing function returns `[Send("worker", payload) for item in items]`; the payload becomes each worker's input, and the number of workers is decided from state at run time.
- **`operator.add` collects worker results.** In this version, results arrive in the order the `Send` objects were created, not completion order; assert the multiset too if only content matters.
- **A map-reduce graph is orchestrator → workers → reducer → summarize.** The state reducer combines concurrent writes during the map phase; the reducer node aggregates the combined results.
- **`RunnableParallel` is lightweight parallelism inside one node.** Use graph branches or `Send` when branches need their own nodes, retries, routing or shared state updates.
- **The primitives are in [The API](/langgraph/15-langgraph/);** loops and stopping conditions are in [loops and control flow](/langgraph/20-loops-and-control-flow/); state schemas and reducers are covered in [state management](/langgraph/22-state-management/).

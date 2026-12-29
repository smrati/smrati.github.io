---
title: "LangGraph: Loops and control flow"
description: "Bounded loops, recursion limits, evaluator-optimizer reflection and retries - how to build cycles in LangGraph that always have a way out"
date: 2026-12-29
sidebar:
  order: 7
---

# LangGraph: Loops and control flow

> **Audience:** Anyone who wants to build agent loops, retries or reflection in LangGraph and needs them to stop safely.

Part of the [LangGraph course](/langgraph/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output shown above it.

A cycle in LangGraph is just an edge that points back to an earlier node. That is what makes agent loops possible — and what makes an unclosed loop dangerous. This page covers the four control-flow tools you will reach for: a bounded loop with a counter in state, the recursion limit as a backstop, an evaluator-optimizer reflection loop, and the choice between a graph-level retry loop and a node `RetryPolicy`.

---

## Table of Contents

1. [Setup](#1-setup)
2. [A bounded loop](#2-a-bounded-loop)
3. [Recursion limit and GraphRecursionError](#3-recursion-limit-and-graphrecursionerror)
4. [Reflection: an evaluator-optimizer loop](#4-reflection-an-evaluator-optimizer-loop)
5. [Graph loops vs node RetryPolicy](#5-graph-loops-vs-node-retrypolicy)
6. [What to take away](#6-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.10 or newer
- [uv](https://docs.astral.sh/uv/) (or pip/venv — the imports are the same)
- **No API key or model endpoint is needed.** Every example on this page builds and runs a local LangGraph graph with mock data and no model calls.

### Install dependencies

```bash
uv init langgraph-loops-demo
cd langgraph-loops-demo
uv add langgraph
```

:::caution
These lessons need no `.env` file and no API key. If you extend an example to call a model, keep credentials in `.env` and never commit that file or paste a real key into code.
:::

:::note
The expected outputs below were captured from actual runs of the full scripts. Every full script is deterministic and has `assert` lines so you can verify the run yourself. Focus snippets assume the imports, state and helpers defined in the full script in the same section.
:::

---

## 2. A bounded loop

A loop is an edge back to an earlier node: `"again": "process"` in a path map. For it to be safe, the state needs a termination condition and a budget, and the routing function must check both.

`01_bounded_loop.py` — focus on the routing function that exits on completion or budget (assumes `State`, `builder` and `END` from the full script; `process()` increments `index` and `rounds`):

```python
def check_budget(state: State) -> str:
    if state["index"] >= len(state["items"]):
        return "done"
    if state["rounds"] >= state["max_rounds"]:
        return "budget"
    return "again"

builder.add_conditional_edges(
    "process", check_budget, {"again": "process", "done": END, "budget": END}
)
```

Expected output (`uv run 01_bounded_loop.py`, no API key needed, deterministic, full script below):

```text
full: ['a', 'b', 'c', 'd'] rounds: 4 nodes: ['process', 'process', 'process', 'process']
capped: ['a', 'b'] rounds: 2 nodes: ['process', 'process']
```

What to notice:

- **Loops are first-class cycles in LangGraph.** `"again": "process"` sends the graph back to the node it just ran. Nothing special is needed to allow it — and the graph runs it again with the updated state.
- **Every loop needs a way out, and this one has two.** `index >= len(items)` ends when the work is done; `rounds >= max_rounds` ends when the budget is spent. The first run finishes all four items in four rounds; the second run is capped at two rounds and leaves `['c', 'd']` unprocessed.
- **The node changes the state; the routing function reads it.** `process()` increments `index` and `rounds` and appends the item; `check_budget()` never writes anything. That separation is what makes the termination condition obvious.
- **`steps` has `operator.add` as a reducer**, so the printed `nodes` list is the real node sequence. `['process', 'process', 'process', 'process']` confirms the cycle ran four times, not once.
- **Without the budget check, a stuck loop has no natural end.** The next section shows what LangGraph does when the state never satisfies a stop condition.

<details>
<summary>Full runnable script: <code>01_bounded_loop.py</code></summary>

```python
import operator
from typing import Annotated, TypedDict

from langgraph.graph import END, START, StateGraph

class State(TypedDict):
    items: list[str]
    index: int
    rounds: int
    max_rounds: int
    processed: list[str]
    steps: Annotated[list[str], operator.add]

def process(state: State) -> dict:
    item = state["items"][state["index"]]
    return {
        "processed": state["processed"] + [item],
        "index": state["index"] + 1,
        "rounds": state["rounds"] + 1,
        "steps": ["process"],
    }

def check_budget(state: State) -> str:
    if state["index"] >= len(state["items"]):
        return "done"
    if state["rounds"] >= state["max_rounds"]:
        return "budget"
    return "again"

builder = StateGraph(State)
builder.add_node("process", process)
builder.add_edge(START, "process")
builder.add_conditional_edges(
    "process", check_budget, {"again": "process", "done": END, "budget": END}
)
graph = builder.compile()

full = graph.invoke(
    {"items": ["a", "b", "c", "d"], "index": 0, "rounds": 0, "max_rounds": 5, "processed": []}
)
capped = graph.invoke(
    {"items": ["a", "b", "c", "d"], "index": 0, "rounds": 0, "max_rounds": 2, "processed": []}
)
print("full:", full["processed"], "rounds:", full["rounds"], "nodes:", full["steps"])
print("capped:", capped["processed"], "rounds:", capped["rounds"], "nodes:", capped["steps"])
assert full["processed"] == ["a", "b", "c", "d"] and full["rounds"] == 4
assert capped["processed"] == ["a", "b"] and capped["rounds"] == 2
assert full["steps"] == ["process", "process", "process", "process"]
assert capped["steps"] == ["process", "process"]
```

</details>

---

## 3. Recursion limit and GraphRecursionError

If a loop has no stop condition, LangGraph does not run forever. It counts graph steps and raises `GraphRecursionError` when the limit is reached.

`02_recursion_limit.py` — focus on catching the error with a deliberately small limit (assumes `graph` is the unbounded `tick -> tick` loop from the full script):

```python
try:
    graph.invoke({"count": 0}, {"recursion_limit": 4})
except GraphRecursionError as error:
    print("caught:", type(error).__name__)
    print("message:", error)
    assert "Recursion limit of 4 reached" in str(error)
else:
    raise AssertionError("expected GraphRecursionError")
```

Expected output (`uv run 02_recursion_limit.py`, no API key needed, deterministic, full script below):

```text
caught: GraphRecursionError
message: Recursion limit of 4 reached without hitting a stop condition. You can increase the limit by setting the `recursion_limit` config key.
For troubleshooting, visit: https://docs.langchain.com/oss/python/langgraph/errors/GRAPH_RECURSION_LIMIT
limit is per invocation: top-level config key recursion_limit
```

What to notice:

- **`recursion_limit` is a top-level config key**, passed as the second argument to `invoke`: `{"recursion_limit": 4}`. The script also shows `graph.with_config(recursion_limit=4)` for setting it at compile/config time.
- **Python's default is 10,007** in current LangGraph (1.1.4+, and the version used for this run is 1.3.6). It is overridable per invocation or per graph, but raising it is not a fix for a loop with no exit — it just buys more steps before the same error, and more CPU, memory and model cost.
- **The limit counts graph steps (supersteps),** not just "rounds" of your particular loop. `4` is small enough to trigger on demand, which is useful in a test or demo; production loops should end through their own state conditions.
- **`GraphRecursionError` comes from `langgraph.errors`.** Catch it where a caller needs a clean failure message, and let `assert` check it in tests. The [API lesson](/langgraph/15-langgraph/#4-conditional-edges) calls it the backstop for a loop you forgot to close — not the plan.
- **A bounded loop like section 2 never reaches this error.** It stops because the state says to stop, not because the runtime ran out of patience.

<details>
<summary>Full runnable script: <code>02_recursion_limit.py</code></summary>

```python
from typing import TypedDict

from langgraph.errors import GraphRecursionError
from langgraph.graph import START, StateGraph

class State(TypedDict):
    count: int

def tick(state: State) -> dict:
    return {"count": state["count"] + 1}

def always_again(state: State) -> str:
    return "again"

builder = StateGraph(State)
builder.add_node("tick", tick)
builder.add_edge(START, "tick")
builder.add_conditional_edges("tick", always_again, {"again": "tick"})
graph = builder.compile()

try:
    graph.invoke({"count": 0}, {"recursion_limit": 4})
except GraphRecursionError as error:
    print("caught:", type(error).__name__)
    print("message:", error)
    assert "Recursion limit of 4 reached" in str(error)
else:
    raise AssertionError("expected GraphRecursionError")

print("limit is per invocation: top-level config key recursion_limit")
bounded = graph.with_config(recursion_limit=4)
assert bounded.config["recursion_limit"] == 4
```

</details>

---

## 4. Reflection: an evaluator-optimizer loop

The evaluator-optimizer pattern is a loop with three jobs: produce a draft, judge it, and revise it if the judge is not satisfied. The judge is the routing function. No model is needed to see the shape.

`03_reflection_loop.py` — focus on the conditional edge that revises until the evaluator is satisfied or the round budget runs out (assumes `State`, `MAX_ROUNDS`, `builder` and `END` from the full script; `evaluate()` sets `missing`, `revise()` edits the answer):

```python
def route_evaluation(state: State) -> str:
    if not state["missing"] or state["rounds"] >= MAX_ROUNDS:
        return "done"
    return "revise"

builder.add_conditional_edges(
    "evaluate", route_evaluation, {"revise": "revise", "done": END}
)
builder.add_edge("revise", "evaluate")
```

Expected output (`uv run 03_reflection_loop.py`, no API key needed, deterministic, full script below):

```text
final answer: LangGraph has nodes edges state
rounds: 3
  draft: LangGraph has
  evaluate round 0: score 0/3, missing ['nodes', 'edges', 'state']
  revise: added 'nodes'
  evaluate round 1: score 1/3, missing ['edges', 'state']
  revise: added 'edges'
  evaluate round 2: score 2/3, missing ['state']
  revise: added 'state'
  evaluate round 3: score 3/3, missing []
```

What to notice:

- **The cycle is `evaluate -> revise -> evaluate`.** The draft node runs once; evaluate and revise alternate until the evaluator reports nothing missing (`missing == []`) or `rounds` reaches `MAX_ROUNDS`.
- **The evaluator is the router.** `evaluate()` stores the missing keywords in state; `route_evaluation()` turns that judgement into `"revise"` or `"done"`. In a model-backed agent the evaluator node would call a model and the routing function would read its structured verdict — same graph.
- **`history` uses `operator.add`**, so each evaluate and revise call appends to the log instead of overwriting it. The printed history is the loop's audit trail; `answer` has no reducer, so `revise()` returns the full new answer and replaces the old one.
- **There are two ways out, not one.** Passing the evaluator ends the loop at round 3, and `state["rounds"] >= MAX_ROUNDS` is the budget escape if the evaluator never passes. A reflection loop that only trusts the critic can spin forever.
- **Every iteration costs work.** In a deterministic mock an extra pass is free; with model calls each pass costs tokens and latency. A round budget in state is the cheapest guardrail you can add.
- The same shape powers ReAct agents: a node calls the model, a routing function decides whether the answer is done or whether to run a tool and come back. That is the graph built in the [core workflow](/langgraph/18-core-workflow/#5-practical-application-a-conversational-agent), and the next page, [Tools in graphs](/langgraph/21-tools-in-graphs/), wires tools into it.

<details>
<summary>Full runnable script: <code>03_reflection_loop.py</code></summary>

```python
import operator
from typing import Annotated, TypedDict

from langgraph.graph import END, START, StateGraph

REQUIRED = ("nodes", "edges", "state")
MAX_ROUNDS = 3

class State(TypedDict):
    answer: str
    missing: list[str]
    rounds: int
    history: Annotated[list[str], operator.add]

def draft(state: State) -> dict:
    return {"answer": "LangGraph has", "rounds": 0, "history": ["draft: LangGraph has"]}

def evaluate(state: State) -> dict:
    missing = [word for word in REQUIRED if word not in state["answer"]]
    score = len(REQUIRED) - len(missing)
    return {
        "missing": missing,
        "history": [f"evaluate round {state['rounds']}: score {score}/3, missing {missing}"],
    }

def route_evaluation(state: State) -> str:
    if not state["missing"] or state["rounds"] >= MAX_ROUNDS:
        return "done"
    return "revise"

def revise(state: State) -> dict:
    word = state["missing"][0]
    return {
        "answer": state["answer"] + " " + word,
        "rounds": state["rounds"] + 1,
        "history": [f"revise: added '{word}'"],
    }

builder = StateGraph(State)
builder.add_node("draft", draft)
builder.add_node("evaluate", evaluate)
builder.add_node("revise", revise)
builder.add_edge(START, "draft")
builder.add_edge("draft", "evaluate")
builder.add_conditional_edges(
    "evaluate", route_evaluation, {"revise": "revise", "done": END}
)
builder.add_edge("revise", "evaluate")
graph = builder.compile()

result = graph.invoke({"answer": "", "missing": [], "rounds": 0, "history": []})
print("final answer:", result["answer"])
print("rounds:", result["rounds"])
for line in result["history"]:
    print(" ", line)
assert result["answer"] == "LangGraph has nodes edges state"
assert result["rounds"] == 3
assert all(word in result["answer"] for word in REQUIRED)
assert result["history"][-1].startswith("evaluate round 3: score 3/3")
```

</details>

---

## 5. Graph loops vs node RetryPolicy

Retries can be a loop in the graph or a policy on a single node. They look similar in output and behave differently in the state.

`04_retry_vs_policy.py` — focus on the declarative `RetryPolicy` that retries a failing node without adding an edge to the graph (assumes `flaky` raises `ConnectionError` on its first two calls in the full script):

```python
builder.add_node(
    "flaky",
    flaky,
    retry_policy=RetryPolicy(
        retry_on=ConnectionError,
        max_attempts=3,
        initial_interval=0.01,
        backoff_factor=1.0,
        jitter=False,
    ),
)
```

Expected output (`uv run 04_retry_vs_policy.py`, no API key needed, deterministic, full script below):

```text
graph loop: 3 attempts, ok
node retry policy: 3 calls, ok after retries
```

What to notice:

- **The graph-level retry loop is explicit.** `call_service()` records `attempts` in state and returns `"failed"` until the third call; `route_attempt()` sends the graph back to `"call"` while attempts remain and ends at `END` on success or when attempts run out. The retry is a cycle in the diagram, state carries the count, and a failure could be routed to a fallback node instead of ending.
- **A node `RetryPolicy` is declarative.** `RetryPolicy` lives on `add_node` and re-runs that node when it raises a matching exception. No edge points back, no state update from a failed attempt, and the retry count lives in the policy, not in `State`. `retry_on`, `max_attempts`, `initial_interval`, `backoff_factor` and `jitter` control which errors retry and how long it waits; when attempts are exhausted the error propagates.
- **The full script's `flaky()` counts calls in a closure** (`calls = {"count": 0}`) purely so the demo is deterministic; a real flaky tool or HTTP client would fail for real. The graph loop's state shows `attempts == 3`; the policy run's state never records those attempts — only the outside counter sees three calls.
- **Which one to reach for:**

  | Need | Use |
  | --- | --- |
  | Transient tool/network error, retry the same call with backoff | Node `RetryPolicy` |
  | Retry where the failed attempt changes state, or exhaustion should branch to a fallback | Graph loop with a counter in state |
  | Agent-level model/tool retries inside `create_agent` | Middleware — see [middleware](/langchain/12-middleware/) |

- **Both need a cap.** A graph loop needs an attempts counter and a routing exit; a `RetryPolicy` needs `max_attempts`. Without either you get `GraphRecursionError` or an exception, not a retry that stops cleanly.

<details>
<summary>Full runnable script: <code>04_retry_vs_policy.py</code></summary>

```python
from typing import TypedDict

from langgraph.graph import END, START, StateGraph
from langgraph.types import RetryPolicy

class LoopState(TypedDict):
    attempts: int
    result: str

def call_service(state: LoopState) -> dict:
    attempts = state["attempts"] + 1
    return {"attempts": attempts, "result": "ok" if attempts >= 3 else "failed"}

def route_attempt(state: LoopState) -> str:
    if state["result"] == "ok" or state["attempts"] >= 3:
        return "done"
    return "retry"

loop_builder = StateGraph(LoopState)
loop_builder.add_node("call", call_service)
loop_builder.add_edge(START, "call")
loop_builder.add_conditional_edges("call", route_attempt, {"retry": "call", "done": END})
loop_graph = loop_builder.compile()
looped = loop_graph.invoke({"attempts": 0, "result": ""})
print("graph loop:", looped["attempts"], "attempts,", looped["result"])
assert looped["attempts"] == 3 and looped["result"] == "ok"

calls = {"count": 0}

def flaky(state: LoopState) -> dict:
    calls["count"] += 1
    if calls["count"] < 3:
        raise ConnectionError("temporary failure")
    return {"result": "ok after retries"}

retry_builder = StateGraph(LoopState)
retry_builder.add_node(
    "flaky",
    flaky,
    retry_policy=RetryPolicy(
        retry_on=ConnectionError,
        max_attempts=3,
        initial_interval=0.01,
        backoff_factor=1.0,
        jitter=False,
    ),
)
retry_builder.add_edge(START, "flaky")
retry_builder.add_edge("flaky", END)
retry_graph = retry_builder.compile()
retried = retry_graph.invoke({"attempts": 0, "result": ""})
print("node retry policy:", calls["count"], "calls,", retried["result"])
assert calls["count"] == 3 and retried["result"] == "ok after retries"
```

</details>

---

## 6. What to take away

- **A loop is an edge that points back to an earlier node.** LangGraph allows cycles as a first-class part of the graph.
- **Every loop needs a way out.** Put a termination condition in state, and add a counter/budget field so a stuck loop still ends.
- **The node updates state; the routing function reads it and decides.** That keeps loop exit conditions visible and testable.
- **`recursion_limit` is a backstop, not a design.** Python defaults to 10,007 steps in current LangGraph, it is overridable per invocation with `{"recursion_limit": N}`, and hitting it raises `GraphRecursionError` from `langgraph.errors`.
- **Evaluator-optimizer is a bounded loop.** Draft, evaluate, revise until the evaluator passes or the round budget runs out; a reducer on a `history` field gives you the audit trail.
- **Graph-level retry loops make attempts visible in state and can branch on failure.** Node `RetryPolicy` retries transient exceptions on the same node with backoff and no cycle in the graph.
- **Cap retries either way** — attempts in the routing function, or `max_attempts` in the policy.
- **The ReAct agent loop is this same cycle** at a higher level: `chat -> tools -> chat` until the model stops asking for tools. See the [core workflow](/langgraph/18-core-workflow/) and [Tools in graphs](/langgraph/21-tools-in-graphs/).

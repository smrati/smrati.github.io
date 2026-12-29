---
title: "LangGraph: Observability and evaluation"
description: "Inspect, trace and score LangGraph runs - graph topology, streamed debug events, local callbacks and a deterministic evaluation harness"
date: 2026-12-29
sidebar:
  order: 16
---

# LangGraph: Observability and evaluation

> **Audience:** Anyone who wants to debug and evaluate graph runs, not just print the final output.

Part of the [LangGraph course](/langgraph/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output shown above it.

A graph that returns the wrong answer is easy to spot. A graph that took the wrong branch, skipped a node, or silently lost a state update is harder: the final string can look fine while the path was broken. This tutorial covers four local, model-free ways to see and test what a graph actually did: inspect its topology, stream its execution events, attach a callback handler, and score its outputs and trajectory against test cases.

---

## Table of Contents

1. [Setup](#1-setup)
2. [Inspecting graph structure](#2-inspecting-graph-structure)
3. [Streaming updates and debug events](#3-streaming-updates-and-debug-events)
4. [Tracing with callbacks](#4-tracing-with-callbacks)
5. [Evaluating runs](#5-evaluating-runs)
6. [What to take away](#6-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.10 or newer
- [uv](https://docs.astral.sh/uv/) (or pip/venv — the imports are the same)
- **No API key or model endpoint is needed.** Every example builds and runs local graphs with mock nodes and deterministic data.

### Install dependencies

```bash
uv init langgraph-observability-demo
cd langgraph-observability-demo
uv add langgraph
```

`langchain-core` (for `BaseCallbackHandler`) is installed as a dependency of `langgraph`, so nothing else is needed.

:::caution
These lessons need no `.env` file and no API key. If you later add a model call or LangSmith tracing, keep credentials in `.env` and never commit it.
:::

:::note
All outputs below are deterministic and were captured from actual runs of the full scripts. Each full script has `assert` lines for deterministic verification. Focus snippets assume imports and helpers defined in the full script in the same section.
:::

---

## 2. Inspecting graph structure

Before running anything, check what you built. `get_graph()` returns the compiled graph's topology: nodes, edges, and whether each edge is conditional. `draw_mermaid()` renders the same information as text you can inspect in code, print in a log, or snapshot in a test.

`01_inspect_graph.py` — focus on reading nodes and conditional edges out of the compiled graph (assumes `graph` from the full script):

```python
diagram = graph.get_graph()
nodes = sorted(n for n in diagram.nodes if not n.startswith("__"))
conditional = sorted(
    (edge.source, edge.target) for edge in diagram.edges if edge.conditional
)
print("nodes:", nodes)
print("conditional:", conditional)
assert ("check", "ok") in conditional and ("check", "empty") in conditional
assert "check -.-> ok;" in diagram.draw_mermaid()
```

Expected output (`uv run 01_inspect_graph.py`, deterministic, no API key needed, full script below):

```text
nodes: ['check', 'empty', 'ok']
edges: [('__start__', 'check'), ('check', 'empty'), ('check', 'ok'), ('empty', '__end__'), ('ok', '__end__')]
conditional: [('check', 'empty'), ('check', 'ok')]
mermaid edges: ['__start__ --> check;', 'check -.-> empty;', 'check -.-> ok;', 'empty --> __end__;', 'ok --> __end__;']
```

What to notice:

- **`graph.get_graph()` is local and free.** It needs no model, no key, and no network — a topology assertion is one of the cheapest tests you can write.
- **`nodes` includes `__start__` and `__end__`.** Filter them out before comparing against your expected node names.
- **Conditional edges carry `edge.conditional = True`.** In the Mermaid text they are the dotted `-.->` lines; fixed edges are solid `-->`. Every target of a conditional edge appears as its own edge, so a missing branch or a wrong path-map target shows up here.
- **Topology tests catch wiring bugs that a happy-path output misses.** A wrong route target, a missing `END` edge, or a deleted node fails immediately, before any request reaches production.

<details>
<summary>Full runnable script: <code>01_inspect_graph.py</code></summary>

```python
from typing import TypedDict

from langgraph.graph import END, START, StateGraph


class State(TypedDict):
    text: str
    answer: str
    steps: list[str]


def check(state: State) -> dict:
    return {"answer": state["text"].strip(), "steps": ["check"]}


def route(state: State) -> str:
    return "ok" if state["answer"] else "empty"


def ok(state: State) -> dict:
    return {"answer": state["answer"].upper(), "steps": ["ok"]}


def empty(state: State) -> dict:
    return {"answer": "EMPTY", "steps": ["empty"]}


builder = StateGraph(State)
builder.add_node("check", check)
builder.add_node("ok", ok)
builder.add_node("empty", empty)
builder.add_edge(START, "check")
builder.add_conditional_edges("check", route, {"ok": "ok", "empty": "empty"})
builder.add_edge("ok", END)
builder.add_edge("empty", END)
graph = builder.compile()

diagram = graph.get_graph()
nodes = sorted(node for node in diagram.nodes if node not in {"__start__", "__end__"})
edges = [(edge.source, edge.target) for edge in diagram.edges]
conditional = sorted(
    (edge.source, edge.target) for edge in diagram.edges if edge.conditional
)
mermaid_edges = sorted(
    line.strip() for line in diagram.draw_mermaid().splitlines() if "->" in line
)

print("nodes:", nodes)
print("edges:", edges)
print("conditional:", conditional)
print("mermaid edges:", mermaid_edges)

assert nodes == ["check", "empty", "ok"]
assert ("check", "ok") in conditional and ("check", "empty") in conditional
assert ("ok", "__end__") in edges and ("empty", "__end__") in edges
assert "check -.-> ok;" in mermaid_edges and "check -.-> empty;" in mermaid_edges
```

</details>

---

## 3. Streaming updates and debug events

`invoke()` only hands back the final state. `stream()` runs the same graph and yields as it goes. Two modes are especially useful for debugging: `"updates"` gives one state update per node, and `"debug"` gives the underlying lifecycle events.

`02_stream_debug.py` — focus on `stream_mode="updates"` and `stream_mode="debug"` (assumes `graph` from the full script):

```python
for chunk in graph.stream({"text": " hello ", "steps": []}, stream_mode="updates"):
    node, update = next(iter(chunk.items()))
    print(node, "->", update)

events = list(graph.stream({"text": " hello ", "steps": []}, stream_mode="debug"))
trace = [(e["type"], e["step"], e["payload"].get("name")) for e in events]
assert ("task", 1, "check") in trace and ("task_result", 2, "ok") in trace
```

Expected output (`uv run 02_stream_debug.py`, deterministic, no API key needed, full script below):

```text
updates trace:
  check -> {'answer': 'hello', 'steps': ['check']}
  ok -> {'answer': 'HELLO', 'steps': ['ok']}
debug trace: [('task', 1, 'check'), ('task_result', 1, 'check'), ('task', 2, 'ok'), ('task_result', 2, 'ok')]
```

What to notice:

- **`updates` is a per-node trace of state changes.** Each chunk is `{node_name: partial_update}` in execution order — exactly what the node returned. This is the shape you forward to a UI for progress, as in [the deployment tutorial](/langgraph/30-deployment-production/#4-streaming-progress-to-an-api-or-ui).
- **`debug` shows the run's internals.** A `task` event appears when a node is about to run and a `task_result` when it finishes; with a checkpointer attached you also see `checkpoint` events. Each event carries a `step`, a `timestamp`, and a payload with generated ids, inputs, and results.
- **Print the stable fields, not whole events.** Timestamps, run ids, and payload reprs vary between runs. `(type, step, payload["name"])` is deterministic and enough to assert the order of execution.
- **Both modes can run together.** `stream_mode=["updates", "debug"]` yields `(mode, chunk)` pairs from a single run when you want progress and raw events at the same time.

<details>
<summary>Full runnable script: <code>02_stream_debug.py</code></summary>

```python
import operator
from typing import Annotated, TypedDict

from langgraph.graph import END, START, StateGraph


class State(TypedDict):
    text: str
    answer: str
    steps: Annotated[list[str], operator.add]


def check(state: State) -> dict:
    return {"answer": state["text"].strip(), "steps": ["check"]}


def route(state: State) -> str:
    return "ok" if state["answer"] else "empty"


def ok(state: State) -> dict:
    return {"answer": state["answer"].upper(), "steps": ["ok"]}


def empty(state: State) -> dict:
    return {"answer": "EMPTY", "steps": ["empty"]}


builder = StateGraph(State)
builder.add_node("check", check)
builder.add_node("ok", ok)
builder.add_node("empty", empty)
builder.add_edge(START, "check")
builder.add_conditional_edges("check", route, {"ok": "ok", "empty": "empty"})
builder.add_edge("ok", END)
builder.add_edge("empty", END)
graph = builder.compile()

print("updates trace:")
for chunk in graph.stream({"text": " hello ", "steps": []}, stream_mode="updates"):
    node, update = next(iter(chunk.items()))
    print(" ", node, "->", update)

trace = []
for event in graph.stream({"text": " hello ", "steps": []}, stream_mode="debug"):
    if event["type"] in {"task", "task_result"}:
        trace.append((event["type"], event["step"], event["payload"]["name"]))
print("debug trace:", trace)

assert trace == [
    ("task", 1, "check"),
    ("task_result", 1, "check"),
    ("task", 2, "ok"),
    ("task_result", 2, "ok"),
]
```

</details>

---

## 4. Tracing with callbacks

Callbacks are LangChain's local hook mechanism, and LangGraph runs every node inside it. Pass a `BaseCallbackHandler` in the invoke config and you get a `on_chain_start` / `on_chain_end` pair for each node, tagged with `graph:step:<n>`. No account, no extra package — and the same mechanism is what ships traces to a backend.

`03_callbacks.py` — focus on a callback handler that records each node's start and end (assumes `BaseCallbackHandler`, `graph` from the full script):

```python
class StepTracer(BaseCallbackHandler):
    def __init__(self) -> None:
        self.events: list[tuple[str, str]] = []

    def on_chain_start(self, serialized, inputs, *, name=None, tags=None, **kwargs) -> None:
        for tag in (tags or []):
            if tag.startswith("graph:step:"):
                self.events.append(("start", f"{name}@{tag}"))

tracer = StepTracer()
graph.invoke({"text": " hello "}, {"callbacks": [tracer]})
assert tracer.events[0] == ("start", "normalize@graph:step:1")
```

Expected output (`uv run 03_callbacks.py`, deterministic, no API key needed, full script below):

```text
('start', 'normalize@graph:step:1')
('end', 'graph:step:1')
('start', 'shout@graph:step:2')
('end', 'graph:step:2')
node starts: ['normalize', 'shout']
answer: HELLO
```

What to notice:

- **Callbacks travel with the config.** `{"callbacks": [tracer]}` on `invoke` (or `stream`) scopes the handler to that call; nothing is added to the graph itself.
- **Each node run is a chain run tagged with `graph:step:<n>`.** The start event's `name` is the node name. In this version the end event has `name=None`, so track steps by tag rather than by name.
- **A handler is how you instrument runs yourself.** Count steps, time each node, count retries, or forward events to your logging/metrics/tracing pipeline. The handler runs in-process and works offline.
- **The full script records both starts and ends** so you can see the complete four-event trace for the two-node graph.
- **LangSmith is the hosted option.** Install `langsmith` and set `LANGSMITH_TRACING=true` and `LANGSMITH_API_KEY` in the environment to send graph and node runs to LangSmith — it is optional and not required for anything on this page. See [LangChain: Observability](/langchain/18-observability/) for the callback-handler details and trace tags. For a history of checkpoints instead of live events, see `get_state_history()` in [Persistence and human-in-the-loop](/langgraph/16-persistence-and-hitl/#4-time-travel).

<details>
<summary>Full runnable script: <code>03_callbacks.py</code></summary>

```python
from typing import TypedDict

from langchain_core.callbacks import BaseCallbackHandler
from langgraph.graph import END, START, StateGraph


class State(TypedDict):
    text: str
    answer: str


class StepTracer(BaseCallbackHandler):
    def __init__(self) -> None:
        self.events: list[tuple[str, str]] = []

    def _step_tags(self, tags: list[str] | None) -> list[str]:
        return [tag for tag in (tags or []) if tag.startswith("graph:step:")]

    def on_chain_start(self, serialized, inputs, *, name=None, tags=None, **kwargs) -> None:
        for tag in self._step_tags(tags):
            self.events.append(("start", f"{name}@{tag}"))

    def on_chain_end(self, outputs, *, tags=None, **kwargs) -> None:
        for tag in self._step_tags(tags):
            self.events.append(("end", tag))


def normalize(state: State) -> dict:
    return {"answer": state["text"].strip()}


def shout(state: State) -> dict:
    return {"answer": state["answer"].upper()}


builder = StateGraph(State)
builder.add_node("normalize", normalize)
builder.add_node("shout", shout)
builder.add_edge(START, "normalize")
builder.add_edge("normalize", "shout")
builder.add_edge("shout", END)
graph = builder.compile()

tracer = StepTracer()
result = graph.invoke({"text": " hello "}, {"callbacks": [tracer]})
for event in tracer.events:
    print(event)
node_starts = [name.split("@")[0] for kind, name in tracer.events if kind == "start"]
print("node starts:", node_starts)
print("answer:", result["answer"])

assert tracer.events[0] == ("start", "normalize@graph:step:1")
assert [kind for kind, _ in tracer.events] == ["start", "end", "start", "end"]
assert node_starts == ["normalize", "shout"]
assert result["answer"] == "HELLO"
```

</details>

---

## 5. Evaluating runs

Observability tells you what happened in one run. Evaluation tells you whether a set of runs is right — and whether it stays right after a change. You do not need an evaluation framework to start: a list of cases, a grader function, and plain assertions cover most graph regressions.

The graph from the earlier lessons has two branches. Each test case states the expected **route** (the node sequence, or trajectory) and fragments the **answer** must contain. The grader turns those into a score between 0 and 1.

`04_evaluate.py` — focus on grading each case's route and answer (assumes `CASES`, `graph`, and `grade` from the full script):

```python
def grade(case: dict, output: dict) -> dict:
    checks = {
        "route": output["steps"] == case["expected_steps"],
        "answer": all(part in output["answer"] for part in case["must_contain"]),
    }
    return {"name": case["name"], "checks": checks, "score": sum(checks.values()) / len(checks)}

for case in CASES:
    result = grade(case, graph.invoke({"text": case["text"]}))
    print(result["name"], "->", result["checks"], "score:", result["score"])
```

Expected output (`uv run 04_evaluate.py`, deterministic, no API key needed, full script below):

```text
non-empty input -> {'route': True, 'answer': True} score: 1.0
blank input -> {'route': True, 'answer': True} score: 1.0
average score: 1.0
all passed: True
```

What to notice:

- **Two kinds of check, one score.** `route` compares the actual node sequence (`["check", "ok"]`) with the expected trajectory; `answer` checks the output contains the required text. Each case scores 1.0 only when both pass, and the average is the suite's pass rate.
- **Trajectory checks catch bugs final-answer checks miss.** If a change makes the blank-input case fall through the `ok` branch and still return `"EMPTY"` by coincidence, the `answer` check passes but `route` fails — and the grader reports which one.
- **This is model-free and deterministic.** Mock nodes make every check reproducible and free; assert on the average (or a threshold) in CI and print failing checks so a regression is obvious.
- **With real models, split the work.** Deterministic checks and fake models cover wiring and routing; a small golden set with reference answers covers known behavior; an LLM judge covers the qualities with no fixed expected string, such as tone or grounding. Keep the deterministic layer in CI on every change, and run the model-based layer on a schedule, like [LangChain: Testing and evaluation](/langchain/19-testing-and-evaluation/) describes.

| What you evaluate | Example check | Needs a model? |
| --- | --- | --- |
| Final answer | output contains required facts | no with mock nodes |
| Trajectory | node sequence or tool calls match expected steps | no with mock nodes |
| Quality / tone | LLM judge or human review | yes |

<details>
<summary>Full runnable script: <code>04_evaluate.py</code></summary>

```python
import operator
from typing import Annotated, TypedDict

from langgraph.graph import END, START, StateGraph


class State(TypedDict):
    text: str
    answer: str
    steps: Annotated[list[str], operator.add]


def check(state: State) -> dict:
    return {"answer": state["text"].strip(), "steps": ["check"]}


def route(state: State) -> str:
    return "ok" if state["answer"] else "empty"


def ok(state: State) -> dict:
    return {"answer": state["answer"].upper(), "steps": ["ok"]}


def empty(state: State) -> dict:
    return {"answer": "EMPTY", "steps": ["empty"]}


builder = StateGraph(State)
builder.add_node("check", check)
builder.add_node("ok", ok)
builder.add_node("empty", empty)
builder.add_edge(START, "check")
builder.add_conditional_edges("check", route, {"ok": "ok", "empty": "empty"})
builder.add_edge("ok", END)
builder.add_edge("empty", END)
graph = builder.compile()

CASES = [
    {"name": "non-empty input", "text": "  langgraph  ", "expected_steps": ["check", "ok"], "must_contain": ["LANGGRAPH"]},
    {"name": "blank input", "text": "   ", "expected_steps": ["check", "empty"], "must_contain": ["EMPTY"]},
]


def grade(case: dict, output: dict) -> dict:
    checks = {
        "route": output["steps"] == case["expected_steps"],
        "answer": all(part in output["answer"] for part in case["must_contain"]),
    }
    return {"name": case["name"], "checks": checks, "score": sum(checks.values()) / len(checks)}


results = [grade(case, graph.invoke({"text": case["text"]})) for case in CASES]
for result in results:
    print(result["name"], "->", result["checks"], "score:", result["score"])
average = sum(result["score"] for result in results) / len(results)
print("average score:", average)
print("all passed:", average == 1.0)
assert average == 1.0
assert all(all(result["checks"].values()) for result in results)
assert results[0]["checks"]["route"] and results[1]["checks"]["route"]
```

</details>

---

## 6. What to take away

- **Inspect the topology first.** `graph.get_graph()` gives nodes and conditional edges locally; asserting on them catches wiring bugs before a run.
- **Stream the run, not just the final state.** `stream_mode="updates"` is one state update per node; `stream_mode="debug"` gives `task` / `task_result` lifecycle events with steps and names.
- **A custom callback handler is local tracing.** Pass it in config, match node runs by the `graph:step:<n>` tag, and record only stable fields in logs and tests.
- **Grade outputs and trajectories.** A list of cases plus a small grader function scores routes and answers deterministically; assert the average in CI.
- **LangSmith is optional.** Callback-based tracing works offline; hosted tracing with `LANGSMITH_TRACING=true` adds a UI and history when you need it.

Related lessons: [The Core Workflow](/langgraph/18-core-workflow/) builds the router graphs you just tested, [Persistence and human-in-the-loop](/langgraph/16-persistence-and-hitl/) shows checkpoint history, and the LangChain course covers [Observability](/langchain/18-observability/) and [Testing and evaluation](/langchain/19-testing-and-evaluation/).

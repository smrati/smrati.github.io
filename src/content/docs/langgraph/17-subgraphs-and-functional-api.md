---
title: "LangGraph: Subgraphs and the functional API"
description: Composing graphs - putting one graph inside another, and the functional API for when you do not need a diagram
date: 2026-12-29
sidebar:
  order: 5
---

# LangGraph: Subgraphs and the functional API

> **Audience:** Anyone who has got a graph that is too big to hold in their head.

Part of the [LangGraph course](/langgraph/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output shown above it.

The graph itself is covered in [the API lesson](/langgraph/15-langgraph/). This lesson covers two ways to compose workflows: putting a compiled graph inside another graph, and the functional API for plain sequences of calls.

---

## Table of Contents

1. [Setup](#1-setup)
2. [A graph inside a graph](#2-a-graph-inside-a-graph)
3. [The functional API](#3-the-functional-api)
4. [What to take away](#4-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.10 or newer
- [uv](https://docs.astral.sh/uv/) (or pip/venv — the imports are the same)
- **No API key or model endpoint is needed.** Both examples run local LangGraph workflows with mock data and no model calls.

### Install dependencies

```bash
uv init langgraph-composition-demo
cd langgraph-composition-demo
uv add langgraph
```

:::caution
These lessons need no `.env` file and no API key. If you extend an example to call a model, keep credentials in `.env` and never commit that file or paste a real key into code.
:::

:::note
Expected outputs below were captured from actual runs of the full scripts. The parallel timing in the functional API example varies slightly between runs; the script asserts only stable facts. Focus snippets assume imports and helpers defined in the full script in the same section.
:::

---

## 2. A graph inside a graph

`01_subgraph.py` — focus on adding a compiled child graph as a node in the parent:

```python
child = StateGraph(ChildState)
child.add_node("count_characters", count_characters)
child.add_edge(START, "count_characters")
child.add_edge("count_characters", END)

parent = StateGraph(ParentState)
parent.add_node("count_characters", child.compile())
parent.add_node("judge", judge)
parent.add_edge(START, "count_characters")
parent.add_edge("count_characters", "judge")
parent.add_edge("judge", END)
```

Expected output (`uv run 01_subgraph.py`, no API key needed, full script below):

```text
length: 11
verdict: short
length: 34
verdict: long
```

What to notice:

- **A compiled graph is a node.** Compile the child before adding it - the error if you forget is unhelpful:

  ```text
  TypeError: Expected a Runnable, callable or dict.Instead got an unsupported type: <class 'langgraph.graph.state.StateGraph'>
  ```

- **The child's state keys must exist in the parent's state.** The child reads and writes the parent's keys, so `text` and `length` are shared, while `verdict` stays in the parent.
- **A subgraph is a reusable unit with its own state and its own checkpoints.** It can be tested on its own, deployed on its own, and reasoned about without reading the whole parent.

<details>
<summary>Full runnable script: <code>01_subgraph.py</code></summary>

```python
from typing import TypedDict

from langgraph.graph import END, START, StateGraph


class ChildState(TypedDict):
    text: str
    length: int


class ParentState(TypedDict):
    text: str
    length: int
    verdict: str


def count_characters(state: ChildState) -> dict:
    return {"length": len(state["text"])}


def judge(state: ParentState) -> dict:
    verdict = "long" if state["length"] > 20 else "short"
    return {"verdict": verdict}


child = StateGraph(ChildState)
child.add_node("count_characters", count_characters)
child.add_edge(START, "count_characters")
child.add_edge("count_characters", END)

parent = StateGraph(ParentState)
parent.add_node("count_characters", child.compile())
parent.add_node("judge", judge)
parent.add_edge(START, "count_characters")
parent.add_edge("count_characters", "judge")
parent.add_edge("judge", END)
graph = parent.compile()

short = graph.invoke({"text": "hello world", "length": 0, "verdict": ""})
print("length:", short["length"])
print("verdict:", short["verdict"])
assert short["length"] == 11
assert short["verdict"] == "short"

long = graph.invoke(
    {"text": "a much longer sentence than before", "length": 0, "verdict": ""}
)
print("length:", long["length"])
print("verdict:", long["verdict"])
assert long["length"] == 34
assert long["verdict"] == "long"
```

</details>

---

## 3. The functional API

There are two ways to build a workflow.

| | Graph API | Functional API |
| --- | --- | --- |
| You write | nodes and edges | functions |
| The structure | explicit | inferred from the calls |
| You can see it | yes, in a diagram | no |
| Good for | branching, cycles | a sequence of calls |

**Use the functional API when the work is a sequence of calls. Use the graph API when you need explicit branching or cycles.**

`02_functional.py` — focus on `@task` returning a future and `@entrypoint` reading it with `.result()`:

```python
@task
def double(value: int) -> int:
    return value * 2

@entrypoint()
def workflow(values: list[int]) -> list[int]:
    futures = [double(value) for value in values]
    return [future.result() for future in futures]

results = workflow.invoke([1, 2, 3])
```

Expected output (`uv run 02_functional.py`, wall-clock timing varies between runs, full script below):

```text
results: [2, 4, 6]
parallel results: [1, 2, 3, 4]
4 tasks x 0.3s took 0.31s
```

What to notice:

- **Calling a task does not give you a value.** It gives you a **future**, and you read the value with `.result()`.
- **Independent tasks run in parallel.** Four tasks of 0.3 seconds each finish well under the 1.2 second sequential total, because they run at the same time. The printed elapsed time varies slightly between runs; the script asserts only that results are correct and elapsed time is under 1.2s.
- **What you give up:** the functional API has no nodes to name, so there is nothing for a human to look at in a diagram. For a complex workflow, the graph API is easier to reason about and easier to hand to the next person.

<details>
<summary>Full runnable script: <code>02_functional.py</code></summary>

```python
import time

from langgraph.func import entrypoint, task


@task
def double(value: int) -> int:
    return value * 2


@task
def slow(value: int) -> int:
    time.sleep(0.3)
    return value


@entrypoint()
def workflow(values: list[int]) -> list[int]:
    futures = [double(value) for value in values]
    return [future.result() for future in futures]


@entrypoint()
def parallel_workflow(values: list[int]) -> list[int]:
    futures = [slow(value) for value in values]
    return [future.result() for future in futures]


results = workflow.invoke([1, 2, 3])
print("results:", results)
assert results == [2, 4, 6]

start = time.time()
parallel_results = parallel_workflow.invoke([1, 2, 3, 4])
elapsed = time.time() - start
print("parallel results:", parallel_results)
print(f"4 tasks x 0.3s took {elapsed:.2f}s")
assert parallel_results == [1, 2, 3, 4]
assert elapsed < 1.2  # well under 4 x 0.3s, so tasks ran concurrently
```

</details>

---

## 4. What to take away

- **A compiled graph is a node.** Compile the child before adding it to the parent.
- **The child's state keys must exist in the parent's state.**
- **A subgraph has its own checkpoints,** which is what makes it independently testable.
- **`@task` returns a future;** read it with `.result()`.
- **Independent tasks run in parallel** - four 0.3s tasks finish in well under 1.2s.
- **Use the functional API for sequences, the graph API for branching.**

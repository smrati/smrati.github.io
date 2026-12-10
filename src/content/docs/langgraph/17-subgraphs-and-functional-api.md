---
title: "LangGraph: Subgraphs and the functional API"
description: Composing graphs - putting one graph inside another, and the functional API for when you do not need a diagram
date: 2026-12-02
sidebar:
  order: 5
---

# LangGraph: Subgraphs and the functional API

> **Audience:** Anyone who has got a graph that is too big to hold in their head.

Part of the [LangGraph course](/langgraph/00-course-map/). The graph itself is covered in [the API lesson](/langgraph/15-langgraph/).

Two scripts in `course/17_subgraphs/`. **Every lesson below shows the whole script**, so you can copy one block into a file and run it - the command is printed above it. Each script prints numbered sections and labels its own output, so running it teaches the lesson without you having to read the article first.

---

## Table of Contents

1. [A graph inside a graph](#1-a-graph-inside-a-graph)
2. [The functional API](#2-the-functional-api)

---

## 1. A graph inside a graph

The script - `course/17_subgraphs/00_subgraph.py`:

```bash
uv run python course/17_subgraphs/00_subgraph.py
```

```python
"""Subgraphs: putting one graph inside another.

    uv run python course/17_subgraphs/00_subgraph.py
"""

from __future__ import annotations

from typing import TypedDict

from langgraph.graph import END, START, StateGraph


class ChildState(TypedDict):
    """The child's own state."""

    text: str
    length: int


class ParentState(TypedDict):
    """The parent's state."""

    text: str
    length: int
    verdict: str


def count_characters(state: ChildState) -> dict:
    """The child's one node."""
    return {"length": len(state["text"])}


def child_graph() -> StateGraph:
    """A small graph of its own."""
    builder = StateGraph(ChildState)
    builder.add_node("count_characters", count_characters)
    builder.add_edge(START, "count_characters")
    builder.add_edge("count_characters", END)
    return builder


def judge(state: ParentState) -> dict:
    """The parent's own node."""
    verdict = "long" if state["length"] > 20 else "short"
    return {"verdict": verdict}


def main() -> None:
    # --- 1. a graph inside a graph -----------------------------------------------
    print("== 1. a graph inside a graph ==")
    builder = StateGraph(ParentState)
    # A compiled graph is a node. Compile the child before adding it.
    builder.add_node("count_characters", child_graph().compile())
    builder.add_node("judge", judge)
    builder.add_edge(START, "count_characters")
    builder.add_edge("count_characters", "judge")
    builder.add_edge("judge", END)
    graph = builder.compile()
    print("  type ->", type(graph).__name__)
    print("  add_node takes a node or a whole compiled graph. A compiled")
    print("  graph is a node.")

    # --- 2. run it ----------------------------------------------------------------
    print("\n== 2. run it ==")
    result = graph.invoke({"text": "hello world", "length": 0, "verdict": ""})
    print("  length ->", result["length"])
    print("  verdict ->", result["verdict"])

    # --- 3. a different text ------------------------------------------------------
    print("\n== 3. a different text ==")
    result = graph.invoke({"text": "a much longer sentence than before", "length": 0, "verdict": ""})
    print("  length ->", result["length"])
    print("  verdict ->", result["verdict"])

    # --- 4. why bother ---------------------------------------------------------------
    print("\n== 4. why bother ==")
    print("  A subgraph is a reusable unit with its own state and its own")
    print("  checkpoints. It can be tested on its own, deployed on its own,")
    print("  and reasoned about without reading the whole parent.")

    # --- 5. the state has to line up --------------------------------------------------
    print("\n== 5. the state has to line up ==")
    print("  The child's state keys must exist in the parent's state. The")
    print("  child reads and writes the parent's keys, so 'text' and")
    print("  'length' are shared, while 'verdict' stays in the parent.")


if __name__ == "__main__":
    main()
```

Three things to take from it.

**A compiled graph is a node.** Compile the child before adding it - the error if you forget is unhelpful:

```
TypeError: Expected a Runnable, callable or dict.Instead got an unsupported type: <class 'langgraph.graph.state.StateGraph'>
```

**The child's state keys must exist in the parent's state.** The child reads and writes the parent's keys, so `text` and `length` are shared, while `verdict` stays in the parent.

**A subgraph is a reusable unit with its own state and its own checkpoints.** It can be tested on its own, deployed on its own, and reasoned about without reading the whole parent.

```
== 1. a graph inside a graph ==
  type -> CompiledStateGraph
  add_node takes a node or a whole compiled graph. A compiled
  graph is a node.

== 2. run it ==
  length -> 11
  verdict -> short

== 3. a different text ==
  length -> 34
  verdict -> long

== 4. why bother ==
  A subgraph is a reusable unit with its own state and its own
  checkpoints. It can be tested on its own, deployed on its own,
  and reasoned about without reading the whole parent.

== 5. the state has to line up ==
  The child's state keys must exist in the parent's state. The
  child reads and writes the parent's keys, so 'text' and
  'length' are shared, while 'verdict' stays in the parent.
```

---

## 2. The functional API

There are two ways to build a workflow.

| | Graph API | Functional API |
| --- | --- | --- |
| You write | nodes and edges | functions |
| The structure | explicit | inferred from the calls |
| You can see it | yes, in a diagram | no |
| Good for | branching, cycles | a sequence of calls |

**Use the functional API when the work is a sequence of calls. Use the graph API when you need explicit branching or cycles.**

The script - `course/17_subgraphs/01_functional.py`:

```bash
uv run python course/17_subgraphs/01_functional.py
```

```python
"""The functional API: tasks instead of nodes.

    uv run python course/17_subgraphs/01_functional.py
"""

from __future__ import annotations

from langgraph.func import entrypoint, task


@task
def double(value: int) -> int:
    """A task is a plain function that can be run in parallel."""
    return value * 2


@task
def add_ten(value: int) -> int:
    """Another task."""
    return value + 10


@entrypoint()
def workflow(values: list[int]) -> list[int]:
    """An entrypoint is the graph. Tasks run inside it."""
    doubled = [double(value) for value in values]
    return [result.result() for result in doubled]


def main() -> None:
    # --- 1. two APIs ---------------------------------------------------------------
    print("== 1. two APIs ==")
    print("  Graph API    : you draw the nodes and the edges.")
    print("  Functional API: you write functions, and the call graph is")
    print("                 inferred from the calls.")
    print("  Use the functional API when the work is a sequence of calls.")
    print("  Use the graph API when you need explicit branching or cycles.")

    # --- 2. a task -----------------------------------------------------------------
    print("\n== 2. a task ==")
    print("  @task marks a function as a step. Calling it returns a future,")
    print("  not a value. You read the value with .result().")

    # --- 3. an entrypoint ------------------------------------------------------------
    print("\n== 3. an entrypoint ==")
    results = workflow.invoke([1, 2, 3])
    print("  results ->", results)
    print("  Each value was doubled. The tasks ran, and the results came")
    print("  back in order.")

    # --- 4. tasks run in parallel -------------------------------------------------------
    print("\n== 4. tasks run in parallel ==")
    import time

    @task
    def slow(value: int) -> int:
        time.sleep(0.3)
        return value

    @entrypoint()
    def parallel_workflow(values: list[int]) -> list[int]:
        futures = [slow(value) for value in values]
        return [future.result() for future in futures]

    start = time.time()
    parallel_workflow.invoke([1, 2, 3, 4])
    elapsed = time.time() - start
    print(f"  4 tasks x 0.3s took {elapsed:.2f}s")
    print("  Four tasks of 0.3s each took under 0.6s, because they ran")
    print("  at the same time.")

    # --- 5. what you give up ------------------------------------------------------------
    print("\n== 5. what you give up ==")
    print("  The functional API has no nodes to name, so there is nothing")
    print("  for a human to look at in a diagram. For a complex workflow,")
    print("  the graph API is easier to reason about.")


if __name__ == "__main__":
    main()
```

Two things to take from it.

**Calling a task does not give you a value.** It gives you a **future**, and you read the value with `.result()`.

**Independent tasks run in parallel.** Four tasks of 0.3 seconds each took 0.31 seconds, because they ran at the same time. That is the whole reason the functional API exists - the call graph is inferred, and independent calls run concurrently.

```
== 1. two APIs ==
  Graph API    : you draw the nodes and the edges.
  Functional API: you write functions, and the call graph is
                 inferred from the calls.
  Use the functional API when the work is a sequence of calls.
  Use the graph API when you need explicit branching or cycles.

== 2. a task ==
  @task marks a function as a step. Calling it returns a future,
  not a value. You read the value with .result().

== 3. an entrypoint ==
  results -> [2, 4, 6]
  Each value was doubled. The tasks ran, and the results came
  back in order.

== 4. tasks run in parallel ==
  4 tasks x 0.3s took 0.31s
  Four tasks of 0.3s each took under 0.6s, because they ran
  at the same time.

== 5. what you give up ==
  The functional API has no nodes to name, so there is nothing
  for a human to look at in a diagram. For a complex workflow,
  the graph API is easier to reason about.
```

### What you give up

The functional API has no nodes to name, so there is nothing for a human to look at in a diagram. For a complex workflow, the graph API is easier to reason about and easier to hand to the next person.

---

## What to take away

- **A compiled graph is a node.** Compile the child before adding it to the parent.
- **The child's state keys must exist in the parent's state.**
- **A subgraph has its own checkpoints,** which is what makes it independently testable.
- **`@task` returns a future;** read it with `.result()`.
- **Independent tasks run in parallel** - four 0.3s tasks took 0.31s.
- **Use the functional API for sequences, the graph API for branching.**

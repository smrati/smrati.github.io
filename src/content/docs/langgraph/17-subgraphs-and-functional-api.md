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

Two scripts in `course/17_subgraphs/`.

---

## Table of Contents

1. [A graph inside a graph](#1-a-graph-inside-a-graph)
2. [The functional API](#2-the-functional-api)

---

## 1. A graph inside a graph

### The child

```python
class ChildState(TypedDict):
    text: str
    length: int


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
```

### The parent

```python
class ParentState(TypedDict):
    text: str
    length: int
    verdict: str


builder = StateGraph(ParentState)
# A compiled graph is a node. Compile the child before adding it.
builder.add_node("count_characters", child_graph().compile())
```

**A compiled graph is a node.** The error if you forget to compile is unhelpful:

```
TypeError: Expected a Runnable, callable or dict.Instead got an unsupported type: <class 'langgraph.graph.state.StateGraph'>
```

### Run it

```
== 2. run it ==
  length -> 11
  verdict -> short
```

And with a longer text:

```
== 3. a different text ==
  length -> 38
  verdict -> long
```

### The state has to line up

The child's state keys must exist in the parent's state. The child reads and writes the parent's keys - so `text` and `length` are shared, while `verdict` stays in the parent.

### Why bother

A subgraph is a **reusable unit with its own state and its own checkpoints**. It can be tested on its own, deployed on its own, and reasoned about without reading the whole parent.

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

### A task

```python
from langgraph.func import entrypoint, task


@task
def double(value: int) -> int:
    """A task is a plain function that can be run in parallel."""
    return value * 2
```

Calling a task does not give you a value. It gives you a **future**, and you read the value with `.result()`.

### An entrypoint

```python
@entrypoint()
def workflow(values: list[int]) -> list[int]:
    """An entrypoint is the graph. Tasks run inside it."""
    doubled = [double(value) for value in values]
    return [result.result() for result in doubled]
```

```
== 3. an entrypoint ==
  results -> [2, 4, 6]
```

### Tasks run in parallel

```python
@task
def slow(value: int) -> int:
    time.sleep(0.3)
    return value


@entrypoint()
def parallel_workflow(values: list[int]) -> list[int]:
    futures = [slow(value) for value in values]
    return [future.result() for future in futures]
```

```
== 4. tasks run in parallel ==
  4 tasks x 0.3s took 0.31s
```

Four tasks of 0.3 seconds each took 0.31 seconds, because they ran at the same time. That is the whole reason the functional API exists - the call graph is inferred, and independent calls run concurrently.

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

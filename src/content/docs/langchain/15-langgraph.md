---
title: "LangChain: The LangGraph API"
description: Nodes, edges, state and reducers - the graph primitives that every agent is built from
date: 2026-12-02
sidebar:
  order: 18
---

# LangChain: The LangGraph API

> **Audience:** Anyone who has used `create_agent` and wants to know what it built underneath.

Three scripts in `course/15_graph/`. Every agent is a compiled graph, so these four ideas are enough to build most of what people build agents for.

---

## Table of Contents

1. [Nodes and edges](#1-nodes-and-edges)
2. [Reducers](#2-reducers)
3. [Conditional edges](#3-conditional-edges)

---

## 1. Nodes and edges

### The state

```python
from typing import TypedDict


class State(TypedDict):
    question: str
    answer: str
    steps: list[str]
```

The state is a TypedDict. **Every node gets it and returns a partial update.**

### The nodes

```python
def receive(state: State) -> dict:
    return {"question": state["question"], "steps": ["received"]}


def answer(state: State) -> dict:
    return {"answer": f"The answer to '{state['question']}' is 42.", "steps": ["answered"]}


def shout(state: State) -> dict:
    return {"answer": state["answer"].upper(), "steps": ["shouted"]}
```

A node returns a **partial** update. It says what it changed, not the whole state.

### Wiring it up

```python
from langgraph.graph import END, START, StateGraph

builder = StateGraph(State)
builder.add_node("receive", receive)
builder.add_node("answer", answer)
builder.add_node("shout", shout)
builder.add_edge(START, "receive")
builder.add_edge("receive", "answer")
builder.add_edge("answer", "shout")
builder.add_edge("shout", END)

graph = builder.compile()
```

```
  type -> CompiledStateGraph
```

`START` and `END` are the entry and exit points. `add_edge` is unconditional.

### Run it

```python
result = graph.invoke({"question": "What is the meaning of life?"})
```

```
  answer -> THE ANSWER TO 'WHAT IS THE MEANING OF LIFE?' IS 42.
  steps  -> ['received', 'answered', 'shouted']
```

### See the graph

```python
print(graph.get_graph().draw_mermaid())
```

```
graph TD;
	__start__([__start__]):::first
	receive(receive)
	answer(answer)
	shout(shout)
	__end__([__end__]):::last
	__start__ --> receive;
	receive --> answer;
	answer --> shout;
	shout --> __end__;
```

There is no `draw_ascii()` in this version - it wants an extra dependency (`grandalf`) that LangChain does not require. Use `draw_mermaid()`.

---

## 2. Reducers

Two nodes writing the same key raises a question: **what is the new value?**

```python
from typing import Annotated


def add_one(left: list[str], right: list[str]) -> list[str]:
    """Combine two lists by joining them."""
    return left + right


class State(TypedDict):
    messages: Annotated[list[str], add_one]
    count: int
```

`Annotated[list[str], add_one]` is the answer. The reducer takes the current value and the new value, and returns the combined value.

### Two nodes, one key

```python
def first(state: State) -> dict:
    return {"messages": ["first"], "count": 1}


def second(state: State) -> dict:
    return {"messages": ["second"], "count": 2}
```

```
  messages -> ['first', 'second']
  count    -> 2
```

`messages` was combined. `count` was replaced, because it has no reducer - **last write wins**.

### What happens without a reducer

```python
class NoReducer(TypedDict):
    messages: list[str]
```

```
  messages -> ['b']
```

Only `b` is left. That is what "last write wins" looks like.

### The built-in reducer you will actually use

```python
from langgraph.graph.message import add_messages
```

`add_messages` is for message lists. It appends, and it **updates in place when a message has the same id** - which is what makes an agent's message history correct when a message is revised.

Most of the time, `add_messages` is the reducer you want.

---

## 3. Conditional edges

A conditional edge lets the graph choose its own next node.

```python
def route(state: State) -> str:
    """Pick the next node."""
    if state["confidence"] >= 0.7:
        return "done"
    return "research"
```

```python
builder.add_conditional_edges(
    "classify",
    route,
    {"research": "research", "done": "done"},
)
```

The third argument is the **path map**: it says which node each return value leads to.

### A confident question

```
== 2. a confident question ==
  answer     -> A guess about 'What is the capital of France?'.
  confidence -> 0.9
```

### An unconfident question

```
== 3. an unconfident question ==
  answer     -> After researching: A guess about 'capital of France'.
  confidence -> 0.95
```

The second one went through `research` on the way.

### The path map

```python
{"research": "research", "done": "done"}
```

Without it, LangGraph uses the returned string as the node name directly. A path map keeps the routing logic and the graph structure in two separate places, and makes the graph readable.

### Loops need a way out

My first version of this graph looped for ever:

```
GraphRecursionError: Recursion limit of 10007 reached without hitting a stop condition.
```

The reason: `research` fed back into `classify`, and `classify` set the confidence back down every time. The fix is that the score never goes down:

```python
def classify(state: State) -> dict:
    fresh = 0.9 if "?" in state["question"] else 0.4
    score = max(state.get("confidence", 0.0), fresh)
    return {"confidence": score, "answer": ...}
```

**A loop in a graph is bounded by the recursion limit, not by the graph.** If a node does not change the state in a way that leads somewhere else, you get an error rather than an answer.

---

## What to take away

- **A node returns a partial update,** not the whole state.
- **A reducer decides how two writes combine.** Without one, the last write wins.
- **Use `add_messages`** for message lists - it handles revised messages by id.
- **Conditional edges need a path map** if you want the graph to be readable.
- **Every loop needs a way out.** If nothing changes the state, you get a `GraphRecursionError`.
- **Use `draw_mermaid()`.** There is no `draw_ascii()` without an extra dependency.

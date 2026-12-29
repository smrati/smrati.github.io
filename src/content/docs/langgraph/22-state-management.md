---
title: "LangGraph: State management"
description: "Modelling graph state properly - optional keys, reducers, Overwrite, input/output schemas and runtime context"
date: 2026-12-29
sidebar:
  order: 9
---

# LangGraph: State management

> **Audience:** Anyone who has built a few LangGraph graphs and wants to model state properly in a real agent — optional keys, reducers, private fields, and context that should not live in state.

Part of the [LangGraph course](/langgraph/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output shown above it.

State is the contract between your nodes. This tutorial goes past the basics: optional keys and partial updates, combining writes with reducers, deliberately replacing a reducer field with `Overwrite`, hiding internal fields with input/output schemas, and keeping per-request context out of graph state with `context_schema` and `Runtime`.

---

## Table of Contents

1. [Setup](#1-setup)
2. [State schema basics](#2-state-schema-basics)
3. [Reducers: combining writes](#3-reducers-combining-writes)
4. [Replacing a reducer field with Overwrite](#4-replacing-a-reducer-field-with-overwrite)
5. [Input, output, and private state](#5-input-output-and-private-state)
6. [Runtime context vs graph state](#6-runtime-context-vs-graph-state)
7. [What to take away](#7-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.10 or newer
- [uv](https://docs.astral.sh/uv/) (or pip/venv — the imports are the same)
- **No API key or model endpoint is needed.** Every example on this page runs offline with mock data — there are no model calls.

### Install dependencies

```bash
uv init langgraph-state-demo
cd langgraph-state-demo
uv add langgraph
```

The `add_messages` example also imports message classes from `langchain-core`, which `langgraph` installs as a dependency, so no extra package is needed.

:::caution
These lessons need no `.env` file and no API key. If you extend an example to call a model, keep credentials in `.env` and never commit that file or paste a real key into code.
:::

:::note
The expected outputs below were captured from actual runs of the full scripts. Each full script has `assert` lines for deterministic verification. Focus snippets assume imports and helpers defined in the full script in the same section.
:::

---

## 2. State schema basics

A state schema is a `TypedDict`. Every key a node returns is merged into the state; every key a node omits is left alone. Keys that only some branches write should be optional — either `NotRequired[...]` or a `TypedDict` declared with `total=False`.

`01_state_schema.py` — focus on optional keys and a node that writes nothing on one branch (assumes `State`, `route`, `generate`, `no_answer` from the full script):

```python
class State(TypedDict):
    question: str
    answer: NotRequired[str]
    documents: NotRequired[list[str]]

def retrieve(state: State) -> dict:
    if "kubernetes" not in state["question"].lower():
        return {}
    return {"documents": ["Kubernetes is a container orchestration platform."]}
```

Expected output (`uv run 01_state_schema.py`, no API key needed, deterministic, full script below):

```text
found: Kubernetes is a container orchestration platform.
found keys: ['answer', 'documents', 'question']
missed: No relevant documents found.
missed keys: ['answer', 'question']
missed has documents: False
```

What to notice:

- **A node returns a partial update.** `retrieve` returns only the key it changed (`documents`), or `{}` when it found nothing; it never returns the whole state.
- **`NotRequired` marks keys that might not exist.** `documents` is only written on the `found` branch, so it is missing from the result when `no_answer` runs. Reading it there with `state["documents"]` would raise `KeyError`; routing reads it safely with `state.get("documents")`.
- **`total=False` is the other way to make keys optional.** `class State(TypedDict, total=False)` makes every key optional, and you can redeclare the required ones. `NotRequired` is more explicit when only a few keys are optional.
- **Missing is different from empty.** The missed result has no `documents` key at all — not `documents: []`. If downstream code needs a list, use `.get("documents", [])`.
- This is the same guard/branch behaviour covered in [The Core Workflow](/langgraph/18-core-workflow/#6-demo-the-conditional-edge) and [The API](/langgraph/15-langgraph/#5-nodes-routing-functions-and-the-guard).

<details>
<summary>Full runnable script: <code>01_state_schema.py</code></summary>

```python
from typing import NotRequired, TypedDict

from langgraph.graph import END, START, StateGraph


class State(TypedDict):
    question: str
    answer: NotRequired[str]
    documents: NotRequired[list[str]]


def retrieve(state: State) -> dict:
    if "kubernetes" not in state["question"].lower():
        return {}
    return {"documents": ["Kubernetes is a container orchestration platform."]}


def route(state: State) -> str:
    return "generate" if state.get("documents") else "no_answer"


def generate(state: State) -> dict:
    return {"answer": "\n".join(state["documents"])}


def no_answer(state: State) -> dict:
    return {"answer": "No relevant documents found."}


builder = StateGraph(State)
builder.add_node("retrieve", retrieve)
builder.add_node("generate", generate)
builder.add_node("no_answer", no_answer)
builder.add_edge(START, "retrieve")
builder.add_conditional_edges(
    "retrieve", route, {"generate": "generate", "no_answer": "no_answer"}
)
builder.add_edge("generate", END)
builder.add_edge("no_answer", END)
graph = builder.compile()

found = graph.invoke({"question": "What is Kubernetes?"})
print("found:", found["answer"])
print("found keys:", sorted(found))
assert found["documents"] == ["Kubernetes is a container orchestration platform."]

missed = graph.invoke({"question": "What is Rust?"})
print("missed:", missed["answer"])
print("missed keys:", sorted(missed))
print("missed has documents:", "documents" in missed)
assert "documents" not in missed and missed["answer"] == "No relevant documents found."
```

</details>

---

## 3. Reducers: combining writes

Without a reducer, the last node to write a key wins. With a reducer — attached with `Annotated[...]` — LangGraph calls a function with the current value and the new value to compute the merged value.

`02_reducers.py` — focus on one reducer vs one plain field, and `add_messages` updating a message by id (assumes the state, nodes and graph from the full script):

```python
class State(TypedDict):
    history: Annotated[list[str], operator.add]
    last_only: list[str]
    messages: Annotated[list, add_messages]

def revise(state: State) -> dict:
    return {
        "history": ["revise"],
        "last_only": ["revise"],
        "messages": [AIMessage("final answer", id="m1")],
    }
```

Expected output (`uv run 02_reducers.py`, no API key needed, deterministic, full script below):

```text
history: ['first', 'second', 'revise']
last_only: ['revise']
messages: [('human', 'Hello', 'h1'), ('ai', 'final answer', 'm1')]
```

What to notice:

- **`operator.add` concatenates lists.** `history` accumulates `['first', 'second', 'revise']` across three nodes.
- **No reducer means last write wins.** `last_only` ends up as `['revise']` — the earlier two lists were replaced, not merged.
- **`add_messages` appends new messages and updates existing ones by `id`.** `second` writes an `AIMessage` with id `m1`, then `revise` writes another with the same id `m1`; the result has two messages, not three, and `m1` holds `"final answer"`. That is how revised or streamed messages replace their earlier draft.
- **Use `add_messages` for message history, `operator.add` for simple logs,** and a custom function when merging is more complex — the [API lesson](/langgraph/15-langgraph/#3-reducers) shows how to write one.
- **Your custom `State` must keep `messages: Annotated[list[AnyMessage], add_messages]`** if you pass it to `ToolNode` or any component that appends messages.

<details>
<summary>Full runnable script: <code>02_reducers.py</code></summary>

```python
import operator
from typing import Annotated, TypedDict

from langchain_core.messages import AIMessage, HumanMessage
from langgraph.graph import END, START, StateGraph
from langgraph.graph.message import add_messages


class State(TypedDict):
    history: Annotated[list[str], operator.add]
    last_only: list[str]
    messages: Annotated[list, add_messages]


def first(state: State) -> dict:
    return {
        "history": ["first"],
        "last_only": ["first"],
        "messages": [HumanMessage("Hello", id="h1")],
    }


def second(state: State) -> dict:
    return {
        "history": ["second"],
        "last_only": ["second"],
        "messages": [AIMessage("draft answer", id="m1")],
    }


def revise(state: State) -> dict:
    return {
        "history": ["revise"],
        "last_only": ["revise"],
        "messages": [AIMessage("final answer", id="m1")],
    }


builder = StateGraph(State)
builder.add_node("first", first)
builder.add_node("second", second)
builder.add_node("revise", revise)
builder.add_edge(START, "first")
builder.add_edge("first", "second")
builder.add_edge("second", "revise")
builder.add_edge("revise", END)
graph = builder.compile()

result = graph.invoke({"history": [], "last_only": [], "messages": []})
print("history:", result["history"])
print("last_only:", result["last_only"])
print("messages:", [(m.type, m.content, m.id) for m in result["messages"]])
assert result["history"] == ["first", "second", "revise"]
assert result["last_only"] == ["revise"]
assert [(m.content, m.id) for m in result["messages"]] == [
    ("Hello", "h1"),
    ("final answer", "m1"),
]
```

</details>

---

## 4. Replacing a reducer field with Overwrite

A reducer normally combines the old value with the new one. Sometimes a node needs to **reset** the field instead — for example, starting a fresh plan or clearing a scratchpad. `langgraph.types.Overwrite` tells LangGraph to replace the value without calling the reducer.

`03_overwrite.py` — focus on returning `Overwrite(...)` from the resetting node (assumes `State`, `step_one`, `step_two` and the graph from the full script):

```python
from langgraph.types import Overwrite

class State(TypedDict):
    log: Annotated[list[str], operator.add]

def reset(state: State) -> dict:
    return {"log": Overwrite(["reset"])}
```

Expected output (`uv run 03_overwrite.py`, no API key needed, deterministic, full script below):

```text
log: ['reset', 'step_two']
```

What to notice:

- **`Overwrite` bypasses the reducer for that write.** `step_one` appended to `['seed']`, then `reset` replaced the whole list with `['reset']`, and `step_two` appended again. Without `Overwrite`, the log would be `['seed', 'step_one', 'reset', 'step_two']`.
- **The state schema does not change.** `log` still has `operator.add` as its reducer; only the node returning `Overwrite` opted out for that update.
- **Use it deliberately.** Replacing a reducer field discards history; for message history, prefer revising messages by id or keeping the full history, and use `Overwrite` when a reset is genuinely the intent (a new task, a cleared buffer, a fresh plan).
- **The import is from `langgraph.types`.** If you are on an older LangGraph version without `Overwrite`, upgrade LangGraph or implement an explicit replacement node that owns the field instead (the reducer can inspect a sentinel value in the update to decide whether to replace).

<details>
<summary>Full runnable script: <code>03_overwrite.py</code></summary>

```python
import operator
from typing import Annotated, TypedDict

from langgraph.graph import END, START, StateGraph
from langgraph.types import Overwrite


class State(TypedDict):
    log: Annotated[list[str], operator.add]


def step_one(state: State) -> dict:
    return {"log": ["step_one"]}


def reset(state: State) -> dict:
    return {"log": Overwrite(["reset"])}


def step_two(state: State) -> dict:
    return {"log": ["step_two"]}


builder = StateGraph(State)
builder.add_node("step_one", step_one)
builder.add_node("reset", reset)
builder.add_node("step_two", step_two)
builder.add_edge(START, "step_one")
builder.add_edge("step_one", "reset")
builder.add_edge("reset", "step_two")
builder.add_edge("step_two", END)
graph = builder.compile()

result = graph.invoke({"log": ["seed"]})
print("log:", result["log"])
assert result["log"] == ["reset", "step_two"]
```

</details>

---

## 5. Input, output, and private state

Not every state key belongs to the caller. `StateGraph` accepts `input_schema` and `output_schema` separately from the full internal schema: the caller provides only the input fields, and `invoke()` returns only the output fields. Anything else in the internal schema stays inside the graph.

`04_schemas.py` — focus on the three schemas and the compile call (assumes `think`, `answer` from the full script):

```python
class InputState(TypedDict):
    question: str

class OutputState(TypedDict):
    answer: str

class State(InputState, OutputState):
    scratch: str

builder = StateGraph(State, input_schema=InputState, output_schema=OutputState)
```

Expected output (`uv run 04_schemas.py`, no API key needed, deterministic, full script below):

```text
result: {'answer': 'Answer for What is the meaning of life?'}
result keys: ['answer']
```

What to notice:

- **Three schemas, three jobs.** `State` is the full internal shape nodes see; `InputState` is what callers may pass; `OutputState` is what `invoke()` returns. `State` inherits both public parts and adds the private `scratch` field.
- **`scratch` is internal.** `think` writes it, `answer` reads it, and the caller never sees it in the result — only `answer` comes back.
- **The input schema bounds what nodes receive.** Only keys declared in `InputState` are passed into the graph; extra keys in the call are not added to the state nodes see. That keeps accidental fields out of your internal state.
- **This is how you keep scratchpads, routing flags, and intermediate retrievals out of your API surface** without changing how nodes read and write state internally.

<details>
<summary>Full runnable script: <code>04_schemas.py</code></summary>

```python
from typing import TypedDict

from langgraph.graph import END, START, StateGraph


class InputState(TypedDict):
    question: str


class OutputState(TypedDict):
    answer: str


class State(InputState, OutputState):
    scratch: str


def think(state: State) -> dict:
    return {"scratch": f"draft for {state['question']}"}


def answer(state: State) -> dict:
    return {"answer": state["scratch"].replace("draft", "Answer")}


builder = StateGraph(State, input_schema=InputState, output_schema=OutputState)
builder.add_node("think", think)
builder.add_node("answer", answer)
builder.add_edge(START, "think")
builder.add_edge("think", "answer")
builder.add_edge("answer", END)
graph = builder.compile()

result = graph.invoke({"question": "What is the meaning of life?"})
print("result:", result)
print("result keys:", sorted(result))
assert sorted(result) == ["answer"]
assert result["answer"] == "Answer for What is the meaning of life?"
```

</details>

---

## 6. Runtime context vs graph state

Some values are fixed for one run and should not be written by nodes or passed through the reducer machinery: the current user, tenant, permissions, database handles. In LangGraph these belong in **runtime context**, declared with `context_schema` and injected into nodes as `Runtime[Context]`.

`05_runtime_context.py` — focus on declaring the context schema and reading it inside a node (assumes `UserContext`, `State`, `handle`, `builder` from the full script):

```python
class State(TypedDict):
    request: str
    summary: str

def handle(state: State, runtime: Runtime[UserContext]) -> dict:
    user = runtime.context
    return {"summary": f"{user.user_id} on {user.plan}: {state['request']}"}

builder = StateGraph(State, context_schema=UserContext)
```

Expected output (`uv run 05_runtime_context.py`, no API key needed, deterministic, full script below):

```text
first: {'request': 'export report', 'summary': 'u_123 on pro: export report'}
second: {'request': 'export report', 'summary': 'u_456 on free: export report'}
state has user_id: False
```

What to notice:

- **Context is passed at call time, not stored in state.** `invoke(..., context=UserContext(user_id="u_123", plan="pro"))` supplies it; `runtime.context` reads it inside the node.
- **The same graph handles different users with the same state input.** The second call passes a different `context` and gets a different `summary`; nothing in the state schema changed.
- **`user_id` and `plan` never appear in the result** — they are request-scoped dependencies, not graph state, so no reducer or node can accidentally overwrite them.
- **Context is read-only inside a node.** A node returns state updates; it cannot write back into `runtime.context`. That is the point: configuration and identity stay separate from data flowing through the graph.
- **This is the same mechanism as `ToolRuntime` in tool calls** — see [LangChain: Tools](/langchain/10-tools/#8-inject-trusted-context-with-toolruntime) for the tool-side pattern.

<details>
<summary>Full runnable script: <code>05_runtime_context.py</code></summary>

```python
from dataclasses import dataclass
from typing import TypedDict

from langgraph.graph import END, START, StateGraph
from langgraph.runtime import Runtime


@dataclass
class UserContext:
    user_id: str
    plan: str


class State(TypedDict):
    request: str
    summary: str


def handle(state: State, runtime: Runtime[UserContext]) -> dict:
    user = runtime.context
    return {"summary": f"{user.user_id} on {user.plan}: {state['request']}"}


builder = StateGraph(State, context_schema=UserContext)
builder.add_node("handle", handle)
builder.add_edge(START, "handle")
builder.add_edge("handle", END)
graph = builder.compile()

first = graph.invoke(
    {"request": "export report"},
    context=UserContext(user_id="u_123", plan="pro"),
)
second = graph.invoke(
    {"request": "export report"},
    context=UserContext(user_id="u_456", plan="free"),
)
print("first:", first)
print("second:", second)
print("state has user_id:", "user_id" in first)
assert first["summary"] == "u_123 on pro: export report"
assert second["summary"] == "u_456 on free: export report"
assert "user_id" not in first and "plan" not in first
```

</details>

---

## 7. What to take away

- **Nodes return partial updates.** Omitted keys are left untouched; optional keys (`NotRequired` or `total=False`) can be absent from the result when a branch never writes them.
- **A reducer decides how writes combine; without one, the last write wins.** Use `operator.add` for lists, `add_messages` for message history (it updates by `id`), and custom functions for other merges.
- **`Overwrite(...)` replaces a reducer field on purpose** for a single write without changing the schema.
- **`input_schema` / `output_schema` hide internal fields** like scratchpads and routing flags from callers while nodes still see the full state.
- **Runtime context (`context_schema` + `Runtime`) is not state.** Pass per-run values like user identity and config via `context=...`; nodes read them through `runtime.context` and cannot mutate them.

Continue with:

- [LangGraph: The API](/langgraph/15-langgraph/) — nodes, edges, reducers, and conditional routing.
- [LangGraph: The Core Workflow](/langgraph/18-core-workflow/) — building the agent loop step by step.
- [LangGraph: Memory](/langgraph/23-memory/) — checkpointers, threads, and persistence across runs.

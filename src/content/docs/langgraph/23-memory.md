---
title: "LangGraph: Memory"
description: Short-term thread memory with checkpoints, trimming an overgrown context, and long-term memory in a store
date: 2026-12-29
sidebar:
  order: 10
---

# LangGraph: Memory

> **Audience:** Anyone who wants their graph to remember a conversation, keep its context small, and remember a user across separate threads.

Part of the [LangGraph course](/langgraph/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output shown above it.

Memory in LangGraph comes in two shapes. **Short-term memory** is the state of one thread, saved by a checkpointer. **Long-term memory** is data kept in a store under a namespace, outside any single thread. A third habit — trimming — keeps the short-term context from growing without bound.

---

## Table of Contents

1. [Setup](#1-setup)
2. [Short-term memory](#2-short-term-memory)
3. [Keeping context small: trimming](#3-keeping-context-small-trimming)
4. [Long-term memory with a store](#4-long-term-memory-with-a-store)
5. [Memory vs state](#5-memory-vs-state)
6. [What to take away](#6-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.10 or newer
- [uv](https://docs.astral.sh/uv/) (or pip/venv — the imports are the same)
- **No API key or model endpoint is needed.** Every lesson uses a deterministic mock model and asserts its output.

### Install dependencies

```bash
uv init langgraph-memory-demo
cd langgraph-memory-demo
uv add langgraph
```

`langgraph` brings in `langchain-core` and the checkpoint, store and message modules used here.

:::caution
No `.env` file is needed for these lessons. If you extend an example to call a real model, keep credentials in `.env` and never commit it. Checkpoint and store data can contain full conversation history — do not commit persistence files either.
:::

:::note
Expected outputs below were captured from actual runs of the full scripts and are deterministic. Each full script has `assert` lines so you can verify the same facts programmatically. Focus snippets assume the imports and helpers defined in the full script in the same section.
:::

---

## 2. Short-term memory

Short-term memory belongs to **one thread**. A checkpointer saves the graph state after each step, keyed by `thread_id`, so the next `invoke` on the same thread continues from the saved state.

`01_short_term.py` — focus on compiling with a checkpointer and sending the next turn on the same thread:

```python
checkpointer = InMemorySaver()
graph = builder.compile(checkpointer=checkpointer)
thread_1 = {"configurable": {"thread_id": "1"}}

first = graph.invoke({"user_name": "Ada", "message": "Hello"}, thread_1)
second = graph.invoke({"message": "Remember my name?"}, thread_1)
print(second["user_name"], second["turns"])
```

Expected output (`uv run 01_short_term.py`, no API key needed, deterministic, full script below):

```text
thread 1 turn 1: ['Ada: Hello']
thread 1 turn 2: ['Ada: Hello', 'Ada: Remember my name?']
user_name kept: Ada
thread 2 turn 1: ['Bob: Hello']
thread 1 saved turns: 2
thread 2 saved turns: 1
```

What to notice:

- **The thread id ties calls together.** `thread_id` lives in the config passed to `invoke`, not in the state.
- **On the second call, only the new `message` is sent.** `user_name` comes from the checkpointed state of thread 1, and the `turns` reducer appends to the saved list rather than replacing it.
- **Same graph, same checkpointer, different thread = no memory.** Thread 2 starts with Bob and only sees its own one turn.
- **`InMemorySaver` keeps checkpoints in RAM** and loses them when the process exits. For a database-backed checkpointer, state snapshots and replay, see [Persistence and human-in-the-loop](/langgraph/16-persistence-and-hitl/).

<details>
<summary>Full runnable script: <code>01_short_term.py</code></summary>

```python
import operator
from typing import Annotated, TypedDict

from langgraph.checkpoint.memory import InMemorySaver
from langgraph.graph import END, START, StateGraph


class State(TypedDict):
    user_name: str
    message: str
    turns: Annotated[list[str], operator.add]


def chat(state: State) -> dict:
    return {"turns": [f"{state['user_name']}: {state['message']}"]}


builder = StateGraph(State)
builder.add_node("chat", chat)
builder.add_edge(START, "chat")
builder.add_edge("chat", END)
graph = builder.compile(checkpointer=InMemorySaver())

thread_1 = {"configurable": {"thread_id": "1"}}
thread_2 = {"configurable": {"thread_id": "2"}}

first = graph.invoke({"user_name": "Ada", "message": "Hello"}, thread_1)
print("thread 1 turn 1:", first["turns"])
assert first["turns"] == ["Ada: Hello"]

# Only the new message is sent: user_name comes from saved state.
second = graph.invoke({"message": "Remember my name?"}, thread_1)
print("thread 1 turn 2:", second["turns"])
print("user_name kept:", second["user_name"])
assert second["user_name"] == "Ada"
assert second["turns"] == ["Ada: Hello", "Ada: Remember my name?"]

other = graph.invoke({"user_name": "Bob", "message": "Hello"}, thread_2)
print("thread 2 turn 1:", other["turns"])
assert other["turns"] == ["Bob: Hello"]

snapshot = graph.get_state(thread_1)
print("thread 1 saved turns:", len(snapshot.values["turns"]))
print("thread 2 saved turns:", len(graph.get_state(thread_2).values["turns"]))
assert len(snapshot.values["turns"]) == 2
assert len(graph.get_state(thread_2).values["turns"]) == 1
```

</details>

---

## 3. Keeping context small: trimming

A checkpointer remembers everything, which is also its cost: every turn adds messages to the state, and every model call pays for them. Trimming picks a window before the model step and discards the rest — here, keep the system message plus the last few messages.

`02_trim_context.py` — focus on the `trim` policy and replacing old messages in state with `RemoveMessage` (assumes `mock_model` and the message imports from the full script):

```python
def trim(messages, keep_last=5):
    system = [m for m in messages if isinstance(m, SystemMessage)]
    rest = [m for m in messages if not isinstance(m, SystemMessage)]
    return system + rest[-keep_last:]

def respond(state):
    window = trim(state["messages"])
    kept = {m.id for m in window}
    dropped = [RemoveMessage(id=m.id) for m in state["messages"] if m.id not in kept]
    return {"messages": dropped + [mock_model(window)]}
```

Expected output (`uv run 02_trim_context.py`, no API key needed, deterministic, full script below):

```text
before: 12 after: 7
kept: ['You are a helpful assistant.', 'Question 3', 'Answer 3', 'Question 4', 'Answer 4', 'Question 5', 'Answer 5']
turn 2 after: 7
kept: ['You are a helpful assistant.', 'Question 4', 'Answer 4', 'Question 5', 'Answer 5', 'Question 6', 'Answer 6']
```

What to notice:

- **The mock model only ever sees the trimmed window** (`mock_model(window)`), not the full history, so old turns never reach the prompt.
- **`RemoveMessage(id=...)` tells the `add_messages` reducer to delete a message** from state. Without those removals the checkpoint would keep growing even though the model saw a small window; with them the state stays bounded at 7 messages across turns.
- **The system message is always kept.** Drop it and the model loses its instructions; the policy in `trim` separates it from the conversation before slicing.
- **Trimming is a policy choice with a cost.** "Question 0" through "Question 2" are gone from state, so the graph can no longer answer questions about them. For a gentler option, summarise old turns into one message instead of dropping them — the trade-off is the same, but the facts survive in compressed form.
- **LangChain's `langchain-core` also ships `trim_messages`** if you would rather configure a token or message budget than write the slice yourself.

<details>
<summary>Full runnable script: <code>02_trim_context.py</code></summary>

```python
from typing import Annotated, TypedDict

from langchain_core.messages import (
    AIMessage,
    AnyMessage,
    HumanMessage,
    RemoveMessage,
    SystemMessage,
)
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.graph import END, START, StateGraph
from langgraph.graph.message import add_messages


class State(TypedDict):
    messages: Annotated[list[AnyMessage], add_messages]


def trim(messages: list[AnyMessage], keep_last: int = 5) -> list[AnyMessage]:
    system = [m for m in messages if isinstance(m, SystemMessage)]
    rest = [m for m in messages if not isinstance(m, SystemMessage)]
    return system + rest[-keep_last:]


def mock_model(window: list[AnyMessage]) -> AIMessage:
    last = window[-1]
    if isinstance(last, HumanMessage):
        return AIMessage(content=f"Answer {last.content.split()[-1]}")
    return AIMessage(content="Ack")


def respond(state: State) -> dict:
    window = trim(state["messages"])
    kept = {m.id for m in window}
    dropped = [RemoveMessage(id=m.id) for m in state["messages"] if m.id not in kept]
    return {"messages": dropped + [mock_model(window)]}


builder = StateGraph(State)
builder.add_node("respond", respond)
builder.add_edge(START, "respond")
builder.add_edge("respond", END)
graph = builder.compile(checkpointer=InMemorySaver())
config = {"configurable": {"thread_id": "trim"}}

history = [SystemMessage(content="You are a helpful assistant.", id="sys")]
for i in range(5):
    history.append(HumanMessage(content=f"Question {i}", id=f"h{i}"))
    history.append(AIMessage(content=f"Answer {i}", id=f"a{i}"))
history.append(HumanMessage(content="Question 5", id="h5"))

first = graph.invoke({"messages": history}, config)
print("before: 12 after:", len(first["messages"]))
print("kept:", [m.content for m in first["messages"]])
assert len(first["messages"]) == 7 and "Question 0" not in [m.content for m in first["messages"]]

second = graph.invoke({"messages": [HumanMessage(content="Question 6", id="h6")]}, config)
print("turn 2 after:", len(second["messages"]))
print("kept:", [m.content for m in second["messages"]])
assert len(second["messages"]) <= 7 and second["messages"][-1].content == "Answer 6"
```

</details>

---

## 4. Long-term memory with a store

Long-term memory lives in a **store**, not in checkpointed state. Compile the graph with `store=...`, and nodes read and write through `runtime.store`. Entries are keyed by a namespace tuple and a key; because the data is in the store, a brand-new thread can still read it.

`03_long_term.py` — focus on the node that saves a fact on one thread and recalls it from the store later:

```python
def profile(state: State, runtime: Runtime) -> dict:
    namespace = (state["user_id"], "profile")
    if state["action"] == "save":
        runtime.store.put(namespace, "name", {"value": state["fact"]})
        return {"profile": ""}
    item = runtime.store.get(namespace, "name")
    return {"profile": item.value["value"] if item else "unknown"}
```

Expected output (`uv run 03_long_term.py`, no API key needed, deterministic, full script below):

```text
saved profile: True
new thread, same user: prefers Python
other user: unknown
store item: {'value': 'prefers Python'}
ada items: 1
```

What to notice:

- **The save and recall used different threads** (`thread-1` and `thread-2`). The recall still found "prefers Python" because it came from the store, not from the thread's checkpoint.
- **`put(namespace, key, value)` takes three arguments** and the value must be a mapping — here `{"value": ...}`. `get(namespace, key)` returns an `Item` whose `.value` is that mapping, or `None` if nothing is stored.
- **Namespaces keep users apart.** Bob's lookup in `("bob", "profile")` returns `unknown` even though Ada's namespace has an entry.
- **`InMemoryStore` lives in RAM** like `InMemorySaver`; swap in a database-backed store for production. `search(namespace_prefix)` can list everything under a namespace.
- **Semantic search is optional.** Passing an embeddings object to `InMemoryStore` enables `search(query=...)` over stored text; without embeddings, `get` and namespace `search` are deterministic and need no model or extra packages.

<details>
<summary>Full runnable script: <code>03_long_term.py</code></summary>

```python
from typing import NotRequired, TypedDict

from langgraph.checkpoint.memory import InMemorySaver
from langgraph.graph import END, START, StateGraph
from langgraph.runtime import Runtime
from langgraph.store.memory import InMemoryStore


class State(TypedDict):
    user_id: str
    action: str
    fact: NotRequired[str]
    profile: NotRequired[str]


def profile(state: State, runtime: Runtime) -> dict:
    namespace = (state["user_id"], "profile")
    if state["action"] == "save":
        runtime.store.put(namespace, "name", {"value": state["fact"]})
        return {"profile": ""}
    item = runtime.store.get(namespace, "name")
    return {"profile": item.value["value"] if item else "unknown"}


builder = StateGraph(State)
builder.add_node("profile", profile)
builder.add_edge(START, "profile")
builder.add_edge("profile", END)
store = InMemoryStore()
graph = builder.compile(store=store, checkpointer=InMemorySaver())

first = graph.invoke(
    {"user_id": "ada", "action": "save", "fact": "prefers Python"},
    {"configurable": {"thread_id": "thread-1"}},
)
print("saved profile:", first["profile"] == "")

recalled = graph.invoke(
    {"user_id": "ada", "action": "recall"},
    {"configurable": {"thread_id": "thread-2"}},
)
print("new thread, same user:", recalled["profile"])
assert recalled["profile"] == "prefers Python"

other = graph.invoke(
    {"user_id": "bob", "action": "recall"},
    {"configurable": {"thread_id": "thread-3"}},
)
print("other user:", other["profile"])
assert other["profile"] == "unknown"

item = store.get(("ada", "profile"), "name")
print("store item:", item.value)
print("ada items:", len(store.search(("ada", "profile"))))
assert item.value == {"value": "prefers Python"}
assert len(store.search(("ada", "profile"))) == 1
```

</details>

---

## 5. Memory vs state

The two mechanisms look similar in a small demo and behave very differently in an app.

| | Checkpointer (short-term) | Store (long-term) |
| --- | --- | --- |
| Scoped to | one thread (`thread_id`) | a namespace tuple |
| Survives a new thread | no | yes |
| Written by | the graph automatically after each step | your nodes, via `runtime.store` |
| Keyed by | `thread_id` | `namespace` + `key` |
| Typical content | conversation state, messages, scratch work | user profile, preferences, facts, documents |
| Cleared when | the thread is deleted | you delete the item or namespace |

State is the data flowing through **one run**; a checkpointer turns that state into short-term memory by saving it per thread. A store is not part of the state graph at all — it is a side store your nodes choose to consult. A common pattern is to load the user's profile from the store at the start of a turn, use it while answering, and write back any new facts at the end.

If your state is getting complicated, the reducers and schema rules are covered in [State management](/langgraph/22-state-management/). The LangChain-side view of threads, trimming and stores is in [Memory and context](/langchain/14-memory-and-context/).

---

## 6. What to take away

- **A checkpointer plus `thread_id` gives short-term memory.** Same thread continues; a new thread starts fresh.
- **Pass only the new input on later turns** — the checkpointer merges it into the saved state.
- **Trim before the model call and remove dropped messages from state** so both the prompt and the checkpoint stay bounded.
- **A store is scoped to a namespace and survives across threads.** `put(namespace, key, mapping)` takes three arguments; `get` returns an `Item` or `None`.
- **State belongs to one run, short-term memory to one thread, long-term memory to a namespace.**
- **`InMemorySaver` and `InMemoryStore` are for demos and tests;** use database-backed implementations in production.
- Next: [Persistence and human-in-the-loop](/langgraph/16-persistence-and-hitl/), [State management](/langgraph/22-state-management/), and [LangChain: Memory and context](/langchain/14-memory-and-context/).

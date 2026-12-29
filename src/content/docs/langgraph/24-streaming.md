---
title: "LangGraph: Streaming"
description: "Stream node updates, full state, model tokens and custom progress events from a running graph"
date: 2026-12-29
sidebar:
  order: 11
---

# LangGraph: Streaming

> **Audience:** Anyone building a CLI or UI that needs live progress or token-by-token output from a graph instead of waiting for the final state.

Part of the [LangGraph course](/langgraph/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output shown above it.

`invoke()` returns once, at the end. `stream()` yields as the graph runs. The `stream_mode` argument decides **what** each yielded piece is: a node's update, the accumulated state, model message chunks, or whatever your node emits as a custom event. The same modes work with `astream()` for async code and can be combined in a list, such as `stream_mode=["updates", "messages"]`.

---

## Table of Contents

1. [Setup](#1-setup)
2. [Per-node updates](#2-per-node-updates)
3. [Full state with values](#3-full-state-with-values)
4. [Token chunks with messages](#4-token-chunks-with-messages)
5. [Custom progress events](#5-custom-progress-events)
6. [What to take away](#6-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.10 or newer
- [uv](https://docs.astral.sh/uv/) (or pip/venv — the imports are the same)
- An OpenAI-compatible API endpoint and API key (needed only for section 4; sections 2, 3 and 5 need no API key)

### Install dependencies

```bash
uv init langgraph-streaming-demo
cd langgraph-streaming-demo
uv add python-dotenv langchain-openai langchain langgraph pydantic
```

### Create `.env`

Create a `.env` file in the project root and replace the values with your provider's details (only section 4 reads it):

```bash
LAB_LLM_BASE_URL=https://api.minimax.io/v1
LAB_LLM_API_KEY=your-key-here
LAB_LLM_MODEL=MiniMax-M3.1-Flash
```

:::caution
Never commit `.env` to git — add it to `.gitignore` and keep your real key out of code and tutorials. No credential ever appears in a source file or in an article.
:::

The model-backed full script loads `.env` with `load_dotenv()` and builds the model the same way:

```python
model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)
```

This works with any OpenAI-compatible provider — change only the three `.env` values.

:::note
Sections 2, 3 and 5 are fully deterministic and need no API key. In section 4, model wording and how the reply is split into chunks vary between runs (some providers also emit empty chunks); the full script filters empty chunks and asserts only stable words in the combined text. Expected outputs below are from actual runs of the full scripts, and every full script has `assert` lines. Focus snippets assume the imports and helpers defined in the full script in the same section.
:::

---

## 2. Per-node updates

With `stream_mode="updates"`, the graph yields one item per node step: a dictionary mapping the node name to the partial update that node returned. This is the mode for showing progress such as "fetch done, analyze done".

`01_updates.py` — focus on iterating node updates from a three-node graph (assumes `graph` and the nodes from the full script):

```python
for update in graph.stream({"topic": "France"}, stream_mode="updates"):
    node = next(iter(update))
    print(f"{node}: {update[node]}")
```

Expected output (`uv run 01_updates.py`, no API key needed, deterministic, full script below):

```text
updates:
fetch: {'facts': ['Paris is the capital of France.', 'France is in Europe.']}
analyze: {'summary': 'France has 2 facts.'}
format: {'answer': 'France has 2 facts. Paris is the capital of France. France is in Europe.'}
order: ['fetch', 'analyze', 'format']
final answer: France has 2 facts. Paris is the capital of France. France is in Europe.
```

What to notice:

- **Each yielded item is `{node_name: partial_update}`** — only what that node returned, not the whole state. `fetch` returns facts, `analyze` returns the summary, `format` returns the answer.
- **The order is the execution order** of the graph: `fetch`, `analyze`, `format`.
- **Streaming does not replace `invoke`.** `invoke` still returns the final merged state; the script prints it separately after the loop. (You can also collect the last item from `stream_mode="values"` instead of invoking twice.)
- **Compare with `values`:** `updates` gives only what changed, `values` gives the full state at every step. `updates` is usually the leaner feed for progress indicators.

<details>
<summary>Full runnable script: <code>01_updates.py</code></summary>

```python
from typing import TypedDict

from langgraph.graph import END, START, StateGraph


class State(TypedDict):
    topic: str
    facts: list[str]
    summary: str
    answer: str


def fetch(state: State) -> dict:
    facts = {
        "France": ["Paris is the capital of France.", "France is in Europe."]
    }
    return {"facts": facts.get(state["topic"], [])}


def analyze(state: State) -> dict:
    return {"summary": f"{state['topic']} has {len(state['facts'])} facts."}


def format_answer(state: State) -> dict:
    return {"answer": f"{state['summary']} " + " ".join(state["facts"])}


builder = StateGraph(State)
builder.add_node("fetch", fetch)
builder.add_node("analyze", analyze)
builder.add_node("format", format_answer)
builder.add_edge(START, "fetch")
builder.add_edge("fetch", "analyze")
builder.add_edge("analyze", "format")
builder.add_edge("format", END)
graph = builder.compile()

print("updates:")
seen = []
for update in graph.stream({"topic": "France"}, stream_mode="updates"):
    node = next(iter(update))
    seen.append(node)
    print(f"{node}: {update[node]}")
print("order:", seen)
assert seen == ["fetch", "analyze", "format"]

final = graph.invoke({"topic": "France"})
print("final answer:", final["answer"])
assert "Paris" in final["answer"]
```

</details>

---

## 3. Full state with values

With `stream_mode="values"`, every yielded item is the **complete accumulated state** after that step — starting with the input state before any node runs.

`02_values.py` — focus on printing the full state at each step (assumes `graph` and the nodes from the full script):

```python
for state in graph.stream({"n": 3, "log": ["start"]}, stream_mode="values"):
    print(state)
```

Expected output (`uv run 02_values.py`, no API key needed, deterministic, full script below):

```text
{'n': 3, 'log': ['start']}
{'n': 6, 'log': ['start', 'doubled']}
{'n': 16, 'log': ['start', 'doubled', 'added 10']}
chunks: 3
```

What to notice:

- **Three chunks for two nodes:** the first is the input state before any node runs, then one full state after each node. Do not assume chunk count equals node count.
- **The `log` list grows via the reducer** (`operator.add`), so each snapshot shows the whole trail so far — that is the "values" contract: complete state, not a diff.
- **The state is the same final state `invoke` would return.** The last chunk has `n == 16` and the full log; the script keeps the loop variable and asserts on it.
- **`values` is convenient for debugging or redrawing a UI from scratch,** but sends the entire state every step, which is wasteful once the state is large. Use `updates` when you only need changes.

<details>
<summary>Full runnable script: <code>02_values.py</code></summary>

```python
import operator
from typing import Annotated, TypedDict

from langgraph.graph import END, START, StateGraph


class State(TypedDict):
    n: int
    log: Annotated[list[str], operator.add]


def double(state: State) -> dict:
    return {"n": state["n"] * 2, "log": ["doubled"]}


def add_ten(state: State) -> dict:
    return {"n": state["n"] + 10, "log": ["added 10"]}


builder = StateGraph(State)
builder.add_node("double", double)
builder.add_node("add_ten", add_ten)
builder.add_edge(START, "double")
builder.add_edge("double", "add_ten")
builder.add_edge("add_ten", END)
graph = builder.compile()

steps = 0
for state in graph.stream({"n": 3, "log": ["start"]}, stream_mode="values"):
    steps += 1
    print(state)
print("chunks:", steps)
assert steps == 3
assert state["n"] == 16
assert state["log"] == ["start", "doubled", "added 10"]
```

</details>

---

## 4. Token chunks with messages

With `stream_mode="messages"`, the graph yields `(message_chunk, metadata)` pairs as a model streams its reply inside a node. The metadata names the node that produced the chunk (`langgraph_node`), which is how a UI can route tokens to the right place in a multi-node graph.

`03_messages.py` — focus on filtering real text chunks and joining them (assumes `graph`, `model` and the `chat` node from the full script):

```python
for message_chunk, metadata in graph.stream(
    {"messages": [{"role": "user", "content": "Reply with exactly: Streaming shows tokens as they arrive."}]},
    stream_mode="messages",
):
    piece = message_chunk.text
    if piece:
        print(f"[{metadata['langgraph_node']}] {piece!r}")
```

Expected output (`uv run 03_messages.py`, model wording and chunk boundaries/count vary between runs, full script below):

```text
chunks:
[chat] 'Streaming shows tokens as they arrive.'
combined: Streaming shows tokens as they arrive.
```

What to notice:

- **Chunk boundaries are not guaranteed.** The provider in this run returned the whole sentence as one non-empty chunk (along with empty chunks that the script skips); another run or provider may split it into many small pieces. That is why the script prints what arrives and asserts on the **combined** text, not the number of chunks.
- **Empty chunks happen.** Some OpenAI-compatible providers emit chunks with empty `text` alongside metadata; filtering `if piece` keeps the output clean. If your provider puts reasoning or list-shaped content blocks in `content`, filter on the actual text you want to display.
- **`message_chunk` is a message chunk from the model inside the node** — here `chat` called `model.invoke(...)`, and LangGraph streamed the tokens out of that call automatically. You did not call `model.stream()` yourself.
- **The metadata identifies the source node.** `metadata["langgraph_node"] == "chat"` tells the UI which node is speaking.
- **For async apps, use `astream()`** with the same `stream_mode`; combine modes with a list (for example `stream_mode=["updates", "messages"]`) when you want both node progress and tokens.

<details>
<summary>Full runnable script: <code>03_messages.py</code></summary>

```python
import os
from typing import Annotated, TypedDict

from dotenv import load_dotenv
from langchain_core.messages import AnyMessage
from langchain_openai import ChatOpenAI
from langgraph.graph import END, START, StateGraph
from langgraph.graph.message import add_messages

load_dotenv()
model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)


class State(TypedDict):
    messages: Annotated[list[AnyMessage], add_messages]


def chat(state: State) -> dict:
    return {"messages": [model.invoke(state["messages"])]}


builder = StateGraph(State)
builder.add_node("chat", chat)
builder.add_edge(START, "chat")
builder.add_edge("chat", END)
graph = builder.compile()

print("chunks:")
text = ""
for message_chunk, metadata in graph.stream(
    {
        "messages": [
            {
                "role": "user",
                "content": "Reply with exactly: Streaming shows tokens as they arrive.",
            }
        ]
    },
    stream_mode="messages",
):
    piece = message_chunk.text
    if not piece:
        continue
    text += piece
    print(f"[{metadata['langgraph_node']}] {piece!r}")
print("combined:", text)
assert (
    "streaming" in text.lower()
    and "tokens" in text.lower()
    and "arrive" in text.lower()
)
```

</details>

---

## 5. Custom progress events

`updates` and `messages` report what the framework knows about. When a node wants to send its own progress events — "processed item 2 of 3" — it calls the writer from `get_stream_writer()` and the caller receives those values with `stream_mode="custom"`.

`04_custom.py` — focus on emitting progress inside a node and consuming it with `stream_mode="custom"` (assumes `State`, `graph` and `get_stream_writer` from the full script):

```python
def process(state: State) -> dict:
    write = get_stream_writer()
    total = 0
    count = len(state["items"])
    for index, item in enumerate(state["items"], start=1):
        total += len(item)
        write({"progress": f"{index}/{count}", "item": item})
    return {"total": total}

for event in graph.stream({"items": ["alpha", "beta", "gamma"]}, stream_mode="custom"):
    print(event)
```

Expected output (`uv run 04_custom.py`, no API key needed, deterministic, full script below):

```text
{'progress': '1/3', 'item': 'alpha'}
{'progress': '2/3', 'item': 'beta'}
{'progress': '3/3', 'item': 'gamma'}
events: 3
total: 14
```

What to notice:

- **Custom events are exactly what the node passed to `write(...)`.** They are not wrapped in `{node: ...}` like `updates`; include any node or progress labels you need in the payload itself.
- **The node's return value still goes to state.** `total` is not emitted as a custom event; it appears in the final state returned by `invoke` (and in `updates`/`values` if you subscribe to those modes).
- **Multiple modes can be streamed together.** With `stream_mode=["custom", "updates"]`, each item is a `(mode, payload)` pair so the consumer can tell a progress event from a state update.
- **`get_stream_writer()` only works while the graph is streaming.** Calling the node through `invoke()` still runs it, but the writer has nowhere to send events — so make sure the node does not depend on a consumer being present.
- **This is the hook for UI and CLI progress.** Emit small JSON-serialisable dictionaries (stage, percentage, item id) from long nodes and render them in your interface.

<details>
<summary>Full runnable script: <code>04_custom.py</code></summary>

```python
from typing import TypedDict

from langgraph.config import get_stream_writer
from langgraph.graph import END, START, StateGraph


class State(TypedDict):
    items: list[str]
    total: int


def process(state: State) -> dict:
    write = get_stream_writer()
    total = 0
    count = len(state["items"])
    for index, item in enumerate(state["items"], start=1):
        total += len(item)
        write({"progress": f"{index}/{count}", "item": item})
    return {"total": total}


builder = StateGraph(State)
builder.add_node("process", process)
builder.add_edge(START, "process")
builder.add_edge("process", END)
graph = builder.compile()

events = []
for event in graph.stream(
    {"items": ["alpha", "beta", "gamma"]}, stream_mode="custom"
):
    events.append(event)
    print(event)
print("events:", len(events))
assert events == [
    {"progress": "1/3", "item": "alpha"},
    {"progress": "2/3", "item": "beta"},
    {"progress": "3/3", "item": "gamma"},
]
result = graph.invoke({"items": ["alpha", "beta", "gamma"]})
print("total:", result["total"])
assert result["total"] == 5 + 4 + 5
```

</details>

---

## 6. What to take away

- **`stream_mode` chooses what you receive:** `"updates"` = per-node partial updates, `"values"` = full state each step, `"messages"` = `(chunk, metadata)` from model calls, `"custom"` = whatever a node writes with `get_stream_writer()`.
- **`updates` is the lean progress feed; `values` is the full snapshot feed.**
- **`messages` streams tokens from inside nodes automatically,** and chunk boundaries/counts vary — assert on the combined text, and filter empty chunks.
- **`get_stream_writer()` lets long nodes report custom progress** with plain dictionaries.
- **Combine modes in a list and use `astream()` for async**, then render the events in your CLI or UI.
- **Build and debug the graph with [The core workflow](/langgraph/18-core-workflow/),** and make streaming resilient to failures with [Fault tolerance and retries](/langgraph/26-fault-tolerance-and-retries/).

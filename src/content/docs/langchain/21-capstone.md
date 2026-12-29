---
title: "LangChain: Capstone"
description: Retrieval, tools, memory and a checkpointer, in one application - and what a production version would change
date: 2026-12-29
sidebar:
  order: 24
---

# LangChain: Capstone

> **Audience:** Anyone who has finished the course and wants to see the pieces in one place.

Part of the [LangChain course](/langchain/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output shown above it.

This capstone puts retrieval, tools, a custom state and a checkpointer into one support agent. Every part of it was built in an earlier lesson - this is the walk-through.

---

## Table of Contents

1. [Setup](#1-setup)
2. [The tools](#2-the-tools)
3. [The agent](#3-the-agent)
4. [What production would change](#4-what-production-would-change)
5. [What to take away](#5-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.10 or newer
- [uv](https://docs.astral.sh/uv/) (or pip/venv — the imports are the same)
- An OpenAI-compatible API endpoint and API key (not needed for section 2 — the tools are tested directly; needed for the agent in section 3)

### Install dependencies

```bash
uv init langchain-capstone-demo
cd langchain-capstone-demo
uv add python-dotenv langchain-openai langchain
```

LangGraph is installed as a dependency of `langchain`; the scripts import `langgraph.checkpoint.memory` and `langgraph.types`.

### Create `.env`

Create a `.env` file in the project root and replace the values with your provider's details:

```bash
LAB_LLM_BASE_URL=https://api.minimax.io/v1
LAB_LLM_API_KEY=your-key-here
LAB_LLM_MODEL=MiniMax-M3.1-Flash
```

:::caution
Never commit `.env` to git — add it to `.gitignore` and keep your real key out of code and tutorials.
:::

Every full script that calls a model loads `.env` with `load_dotenv()` and builds the model the same way:

```python
model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)
```

This works with any OpenAI-compatible provider — change only the three `.env` values.

:::note
Model wording in final answers can vary between runs; the agent's tool choices can vary too. The expected outputs below are from actual runs of the full scripts; each full script has `assert` lines for deterministic verification. Focus snippets assume the shared `model` setup above and any imports/helpers defined in the full script.
:::

---

## 2. The tools

Three tools, each from a different lesson:

- **Search the knowledge base** - from [RAG](/langchain/09-rag/): an `InMemoryVectorStore` retriever, wrapped as a tool. The script uses a tiny deterministic bag-of-words `TinyEmbeddings` over two passages so it runs without an embedding API.
- **Look up an order** - from [tools](/langchain/10-tools/): a plain function with a docstring and type hints.
- **Save a note** - from [tools](/langchain/10-tools/): a tool that changes the state, which means a `Command` and a `ToolMessage`, with trusted runtime data injected by LangChain.

`00_tools.py` — focus on a tool that changes state with `Command` (assumes `tool`, `ToolRuntime`, `Command`, and `ToolMessage` are imported as in the full script):

```python
@tool
def save_note(note: str, runtime: ToolRuntime) -> Command:
    """Save a note about the customer for later in this conversation."""
    return Command(update={
        "messages": [ToolMessage(content=f"Noted: {note}", tool_call_id=runtime.tool_call_id)],
        "notes": runtime.state.get("notes", []) + [note],
    })
```

Expected output (`uv run 00_tools.py`, no API key needed, full script below):

```text
search -> [geography/water-cycle]
order -> Order A123 shipped on Tuesday and arrives on Friday.
save_note args -> ['note']
```

What to notice:

- `search_knowledge_base` returns the retrieved passage with its source label; the vector store and embeddings are hidden behind the tool.
- `TinyEmbeddings` is a stand-in with the same `Embeddings` interface as a real embedding model - swap it for real embeddings without changing the retriever tool.
- `look_up_order` is a plain typed function with a docstring; calling `.invoke` directly tests the tool without a model.
- `save_note` returns a `Command` that appends a `ToolMessage` (with the matching `tool_call_id`) and updates the custom `notes` state key.
- `save_note.args` is `['note']`: the `runtime` parameter is injected by LangChain and stays out of the schema the model sees.

<details>
<summary>Full runnable script: <code>00_tools.py</code></summary>

```python
from langchain.tools import ToolRuntime
from langchain_core.documents import Document
from langchain_core.embeddings import Embeddings
from langchain_core.messages import ToolMessage
from langchain_core.tools import tool
from langchain_core.vectorstores import InMemoryVectorStore
from langgraph.types import Command


class TinyEmbeddings(Embeddings):
    def _vec(self, text: str) -> list[float]:
        return [float(text.lower().count(w)) for w in ("water", "earth", "order", "shipping")]

    def embed_documents(self, texts: list[str]) -> list[list[float]]:
        return [self._vec(t) for t in texts]

    def embed_query(self, text: str) -> list[float]:
        return self._vec(text)


store = InMemoryVectorStore(embedding=TinyEmbeddings())
store.add_documents([
    Document(page_content="The water cycle describes how water moves around the Earth.", metadata={"source": "geography/water-cycle"}),
    Document(page_content="Orders ship within two days and arrive on Friday.", metadata={"source": "shop/shipping"}),
])


@tool
def search_knowledge_base(query: str) -> str:
    """Search the knowledge base for product and policy information."""
    found = store.as_retriever(search_kwargs={"k": 1}).invoke(query)
    return "\n\n".join(f"[{d.metadata['source']}]\n{d.page_content}" for d in found)


@tool
def look_up_order(order_id: str) -> str:
    """Look up the status of a customer order."""
    return f"Order {order_id} shipped on Tuesday and arrives on Friday."


@tool
def save_note(note: str, runtime: ToolRuntime) -> Command:
    """Save a note about the customer for later in this conversation."""
    return Command(update={
        "messages": [ToolMessage(content=f"Noted: {note}", tool_call_id=runtime.tool_call_id)],
        "notes": runtime.state.get("notes", []) + [note],
    })


passage = search_knowledge_base.invoke({"query": "How does water move around the Earth?"})
print("search ->", passage.splitlines()[0])
print("order ->", look_up_order.invoke({"order_id": "A123"}))
print("save_note args ->", list(save_note.args))
assert passage.startswith("[geography/water-cycle]")
assert "Friday" in look_up_order.invoke({"order_id": "A123"})
assert list(save_note.args) == ["note"]
```

</details>

---

## 3. The agent

`create_agent` takes the tools, a custom `SupportState` that adds `notes`, an `InMemorySaver` checkpointer, and a `ToolCallLimitMiddleware`. The first question searches the knowledge base and answers from the passage; the follow-up reuses the same `thread_id`, so the checkpointer keeps the conversation context.

`01_agent.py` — focus on calling the same agent twice with the same `thread_id` (assumes `create_agent`, `model`, the tools, `SupportState`, and `InMemorySaver` from the full script; the system prompt and middleware are omitted here for space):

```python
agent = create_agent(
    model=model,
    tools=[search_knowledge_base, look_up_order, save_note],
    state_schema=SupportState,
    checkpointer=InMemorySaver(),
)
config = {"configurable": {"thread_id": "c-1"}}
first = agent.invoke(
    {"messages": [{"role": "user", "content": "How does water move around the Earth?"}]},
    config,
)
follow_up = agent.invoke(
    {"messages": [{"role": "user", "content": "What did I just ask about?"}]},
    config,
)
```

The full script uses a tiny keyword-matching `search_knowledge_base` over two passages (the same tool shape as `00_tools.py`, without the vector store) to keep the agent script short.

Expected output (`uv run 01_agent.py`, full script below — model wording and tool choice can vary; the script asserts stable facts only):

```text
first answer non-empty -> True
used knowledge base -> True
follow-up kept context -> True
thread messages increased -> True
next -> ()
```

What to notice:

- The first turn's tool message contains the water-cycle passage, so the agent answered from the knowledge base.
- The checkpointer plus **the same `thread_id`** is what makes the second call work: the follow-up knows the previous question was about water. Drop the config or change the thread id and it would not.
- `agent.get_state(config)` shows the thread's messages grew and `next` is `()` - the graph finished cleanly.
- `SupportState(AgentState)` adds the `notes` field; the `save_note` tool returns a `Command` that must include the `ToolMessage` as well as the state update.
- `ToolCallLimitMiddleware(thread_limit=4, exit_behavior="end")` caps tool calls per thread in the full script.
- The model is not deterministic: it may phrase the answer differently, but the tool trace and thread behaviour should hold.

<details>
<summary>Full runnable script: <code>01_agent.py</code></summary>

```python
import os

from dotenv import load_dotenv
from langchain.agents import AgentState, create_agent
from langchain.agents.middleware import ToolCallLimitMiddleware
from langchain.tools import ToolRuntime
from langchain_core.messages import ToolMessage
from langchain_core.tools import tool
from langchain_openai import ChatOpenAI
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.types import Command

load_dotenv()
model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)
PASSAGES = [
    ("geography/water-cycle", "The water cycle describes how water moves around the Earth."),
    ("shop/shipping", "Orders ship within two days and arrive on Friday."),
]


@tool
def search_knowledge_base(query: str) -> str:
    """Search the knowledge base for product and policy information."""
    words = set(query.lower().split())
    source, text = max(PASSAGES, key=lambda p: len(words & set(p[1].lower().split())))
    return f"[{source}]\n{text}"


@tool
def look_up_order(order_id: str) -> str:
    """Look up the status of a customer order."""
    return f"Order {order_id} shipped on Tuesday and arrives on Friday."


@tool
def save_note(note: str, runtime: ToolRuntime) -> Command:
    """Save a note about the customer for later in this conversation."""
    return Command(update={
        "messages": [ToolMessage(content=f"Noted: {note}", tool_call_id=runtime.tool_call_id)],
        "notes": runtime.state.get("notes", []) + [note],
    })


class SupportState(AgentState):
    notes: list[str]


agent = create_agent(
    model=model,
    tools=[search_knowledge_base, look_up_order, save_note],
    state_schema=SupportState,
    checkpointer=InMemorySaver(),
    middleware=[ToolCallLimitMiddleware(thread_limit=4, exit_behavior="end")],
    system_prompt=(
        "You are a support agent for an online shop. Use the knowledge base for "
        "product and policy questions, the order tool for orders, and save_note "
        "for important customer details. If you do not know, say so."
    ),
)
config = {"configurable": {"thread_id": "c-1"}}
result = agent.invoke(
    {"messages": [{"role": "user", "content": "How does water move around the Earth?"}]},
    config,
)
print("first answer non-empty ->", bool(result["messages"][-1].text.strip()))
print("used knowledge base ->", any(
    m.type == "tool" and "water cycle" in str(m.content).lower() for m in result["messages"]
))
follow_up = agent.invoke(
    {"messages": [{"role": "user", "content": "What did I just ask about?"}]},
    config,
)
print("follow-up kept context ->", "water" in follow_up["messages"][-1].text.lower())
snapshot = agent.get_state(config)
print("thread messages increased ->", len(snapshot.values["messages"]) > len(result["messages"]))
print("next ->", snapshot.next)
assert "water" in follow_up["messages"][-1].text.lower()
assert snapshot.next == ()
```

</details>

---

## 4. What production would change

A production version would swap `InMemorySaver` for a database-backed checkpointer, and the in-memory/keyword retriever for a real vector store with real embeddings. It would also move secrets into a secret store and add tracing, as in [Deployment](/langchain/20-deployment/) and [Observability](/langchain/18-observability/). Everything else in the script is already the shape you would deploy.

---

## 5. What to take away

- **The pieces compose.** Retrieval, tools, a custom state and a checkpointer are four features, and they are four arguments to `create_agent`.
- **A tool that changes the state returns a `Command`** - and the `ToolMessage` inside it is not optional.
- **The thread id is what makes the second call work.**
- **What production changes is the storage,** not the shape of the code.

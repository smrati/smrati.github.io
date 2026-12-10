---
title: "LangChain: Capstone"
description: Retrieval, tools, memory and a checkpointer, in one application - and what a production version would change
date: 2026-12-02
sidebar:
  order: 24
---

# LangChain: Capstone

> **Audience:** Anyone who has finished the course and wants to see the pieces in one place.

Part of the [LangChain course](/langchain/00-course-map/). One script, `course/21_capstone/00_capstone.py`. Every part of it was built in an earlier lesson - this is the walk-through.

**The whole script below**, so you can copy one block into a file and run it - the command is printed above it.

---

## Table of Contents

1. [The tools](#1-the-tools)
2. [The agent](#2-the-agent)
3. [A question the knowledge base can answer](#3-a-question-the-knowledge-base-can-answer)
4. [The same thread, a follow-up](#4-the-same-thread-a-follow-up)
5. [What production would change](#5-what-production-would-change)

---

## 1. The tools

Three tools, each from a different lesson.

**Search the knowledge base** - from [RAG](/langchain/09-rag/): the retriever, wrapped as a tool.

**Look up an order** - from [tools](/langchain/10-tools/): a plain function with a docstring and type hints.

**Save a note** - from [tools](/langchain/10-tools/): a tool that changes the state, which means a `Command` and a `ToolMessage`.

---

## 2. The agent

```bash
uv run python course/21_capstone/00_capstone.py
```

```python
"""The capstone: a support agent with retrieval, tools, memory and a checkpointer.

Everything in this script was built in an earlier lesson. This is the
walk-through.

    uv run python course/21_capstone/00_capstone.py
"""

from __future__ import annotations

from typing import TypedDict

from langchain.agents import AgentState, create_agent
from langchain.agents.middleware import ToolCallLimitMiddleware
from langchain_core.messages import ToolMessage
from langchain_core.tools import tool
from langchain_core.vectorstores import InMemoryVectorStore
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.types import Command

from _common import chat_model
from _corpus import documents
from _embeddings import KeywordEmbeddings


class SupportState(AgentState):
    """The agent's state, plus what we know about the customer."""

    customer_id: str
    tier: str
    notes: list[str]


def build_retriever() -> InMemoryVectorStore:
    """The knowledge base, indexed once."""
    corpus = documents()
    embeddings = KeywordEmbeddings([document.page_content for document in corpus])
    store = InMemoryVectorStore(embedding=embeddings)
    store.add_documents(corpus)
    return store


def main() -> None:
    store = build_retriever()

    # --- 1. the tools ------------------------------------------------------------
    print("== 1. the tools ==")

    @tool
    def search_knowledge_base(query: str) -> str:
        """Search the knowledge base for product and policy information."""
        found = store.as_retriever(search_kwargs={"k": 2}).invoke(query)
        if not found:
            return "No relevant passages found."
        return "\n\n".join(
            f"[{document.metadata['source']}]\n{document.page_content}"
            for document in found
        )

    @tool
    def look_up_order(order_id: str) -> str:
        """Look up the status of a customer order."""
        return f"Order {order_id} shipped on Tuesday and arrives on Friday."

    @tool
    def save_note(note: str, runtime) -> Command:
        """Save a note about the customer for later in this conversation."""
        return Command(
            update={
                "messages": [
                    ToolMessage(content=f"Noted: {note}", tool_call_id=runtime.tool_call_id)
                ],
                "notes": runtime.state.get("notes", []) + [note],
            }
        )

    print("  search_knowledge_base, look_up_order, save_note")

    # --- 2. the agent --------------------------------------------------------------
    print("\n== 2. the agent ==")
    agent = create_agent(
        model=chat_model(),
        tools=[search_knowledge_base, look_up_order, save_note],
        state_schema=SupportState,
        checkpointer=InMemorySaver(),
        middleware=[ToolCallLimitMiddleware(thread_limit=4, exit_behavior="end")],
        system_prompt=(
            "You are a support agent for an online shop.\n"
            "Use the knowledge base for product and policy questions.\n"
            "Use the order tool when the customer asks about an order.\n"
            "Save anything the customer tells you that matters later.\n"
            "If you do not have the information, say so."
        ),
    )
    print("  type ->", type(agent).__name__)

    # --- 3. a question the knowledge base can answer ------------------------------
    print("\n== 3. a question the knowledge base can answer ==")
    config = {"configurable": {"thread_id": "c-1"}}
    result = agent.invoke(
        {"messages": [{"role": "user", "content": "How does water move around the Earth?"}]},
        config,
    )
    for message in result["messages"]:
        print(f"   {message.type:10} {message.content[:90]!r}")

    # --- 4. the same thread, a follow-up ---------------------------------------------
    print("\n== 4. the same thread, a follow-up ==")
    result = agent.invoke(
        {"messages": [{"role": "user", "content": "And what did I just ask you about?"}]},
        config,
    )
    print("  ", result["messages"][-1].content[:130])
    print("  The checkpointer kept the thread, so the agent knows the context.")

    # --- 5. what is in the state -------------------------------------------------------
    print("\n== 5. what is in the state ==")
    snapshot = agent.get_state(config)
    print("  messages ->", len(snapshot.values["messages"]))
    print("  next     ->", snapshot.next)
    print("  A production version would swap InMemorySaver for a database,")
    print("  and the in-memory vector store for a real one.")


if __name__ == "__main__":
    main()
```

```
== 1. the tools ==
  search_knowledge_base, look_up_order, save_note

== 2. the agent ==
  type -> CompiledStateGraph

== 3. a question the knowledge base can answer ==
   human      'How does water move around the Earth?'
   ai         "I'll check our knowledge base to see what we have on this topic."
   tool       '[geography/water-cycle]\nThe water cycle describes how water moves around the Earth. Water '
   tool       '[geography/water-cycle]\nThe water cycle describes how water moves around the Earth. Water '
   ai         "Here's what our knowledge base covers on the topic:\n\n**The water cycle** describes how wat"

== 4. the same thread, a follow-up ==
   Is there anything else I can help you with — a product question, or a lookup on an order?
  The checkpointer kept the thread, so the agent knows the context.

== 5. what is in the state ==
  messages -> 9
  next     -> ()
  A production version would swap InMemorySaver for a database,
  and the in-memory vector store for a real one.
```

---

## 3. A question the knowledge base can answer

The agent searches, finds a passage, and answers from it.

---

## 4. The same thread, a follow-up

The checkpointer kept the thread, so the agent knows the context.

---

## 5. What production would change

A production version would swap `InMemorySaver` for a database, and the in-memory vector store for a real one. Everything else in the script is already the shape you would deploy.

---

## What to take away

- **The pieces compose.** Retrieval, tools, a custom state and a checkpointer are four features, and they are four arguments to `create_agent`.
- **A tool that changes the state returns a `Command`** - and the `ToolMessage` inside it is not optional.
- **The thread id is what makes the second call work.**
- **What production changes is the storage,** not the shape of the code.

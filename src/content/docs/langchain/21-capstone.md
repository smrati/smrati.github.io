---
title: "LangChain: Capstone"
description: Retrieval, tools, memory and a checkpointer, in one application - and what a production version would change
date: 2026-12-02
sidebar:
  order: 24
---

# LangChain: Capstone

> **Audience:** Anyone who has finished the course and wants to see the pieces in one place.

One script, `course/21_capstone/00_capstone.py`. Every part of it was built in an earlier lesson - this is the walk-through.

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

### Search the knowledge base

From [RAG](/langchain/09-rag/) - the retriever, wrapped as a tool:

```python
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
```

### Look up an order

From [tools](/langchain/10-tools/) - a plain function with a docstring and type hints:

```python
@tool
def look_up_order(order_id: str) -> str:
    """Look up the status of a customer order."""
    return f"Order {order_id} shipped on Tuesday and arrives on Friday."
```

### Save a note

From [tools](/langchain/10-tools/) - a tool that changes the state, which means a `Command` and a `ToolMessage`:

```python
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
```

---

## 2. The agent

```python
class SupportState(AgentState):
    """The agent's state, plus what we know about the customer."""

    customer_id: str
    tier: str
    notes: list[str]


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
```

```
  type -> CompiledStateGraph
```

Every line of that is from a different lesson:

| Line | Lesson |
| --- | --- |
| `model=chat_model()` | [models](/langchain/01-models/) - an instance, because a string cannot infer a provider |
| `state_schema=SupportState` | [agents](/langchain/11-agents/) - a TypedDict that subclasses `AgentState` |
| `checkpointer=InMemorySaver()` | [memory](/langchain/14-memory-and-context/) - one thread |
| `middleware=[ToolCallLimitMiddleware(...)]` | [middleware](/langchain/12-middleware/) - the cheapest safety net there is |
| `system_prompt=(...)` | [agents](/langchain/11-agents/) - behaviour, not capability |

---

## 3. A question the knowledge base can answer

```
   human      'How does water move around the Earth?'
   ai         "I'll check our knowledge base for anything relevant to this."
   tool       '[geography/water-cycle]\nThe water cycle describes how water moves around the Earth...'
   tool       '[geography/water-cycle]\nThe water cycle describes how water moves around the Earth...'
   ai         "Great question! It's called **the water cycle** (also known as the hydrologic cycle), and "
```

Two tool calls in one turn. The model asked for the same passage twice, and both ran in parallel.

That repetition is the agent pattern showing its teeth - and it is exactly why `ToolCallLimitMiddleware(thread_limit=4)` is in the list. The limit is what keeps a confused agent from spending ten times what it should.

---

## 4. The same thread, a follow-up

```python
config = {"configurable": {"thread_id": "c-1"}}

agent.invoke({"messages": [{"role": "user", "content": "How does water move around the Earth?"}]}, config)
agent.invoke({"messages": [{"role": "user", "content": "And what did I just ask you about?"}]}, config)
```

```
   I've saved a note about your interest in earth science topics so I can help you more efficiently next time.
```

The checkpointer kept the thread, so the agent knew the context - and it used the `save_note` tool to record something for next time.

The state after the conversation:

```
== 5. what is in the state ==
  messages -> 9
  next     -> ()
```

Nine messages, and the graph is finished.

---

## 5. What production would change

| Here | Production |
| --- | --- |
| `InMemorySaver` | a database-backed checkpointer |
| `InMemoryVectorStore` | a real vector store |
| `DeterministicFakeEmbedding` | a real embedding model |
| `.env` | a secret store |
| `ToolCallLimitMiddleware(thread_limit=4)` | the same, plus rate limits, timeouts and a HITL review |

None of those changes touch the **shape** of the code. The agent is still `create_agent` with the same three tools, the same state schema and the same middleware list.

**That is the point of the whole course.** The parts that change between a laptop and production are the parts that were never part of the design - they are the implementations behind the same interfaces.

---

## What to take away

- **Every lesson composes.** This script is the sum of the other twenty-two.
- **The tools are ordinary functions** with good docstrings and type hints.
- **A tool that changes the state returns a `Command`**, with a `ToolMessage`.
- **Put a limit on the tool calls.** A confused agent will spend what you allow it to spend.
- **Production swaps the implementations, not the design.**

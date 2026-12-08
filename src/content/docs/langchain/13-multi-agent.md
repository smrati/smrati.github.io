---
title: "LangChain: Multi-agent patterns"
description: Handoffs, subagents and routers - three ways to split an agent, and how to tell them apart
date: 2026-12-02
sidebar:
  order: 16
---

# LangChain: Multi-agent patterns

> **Audience:** Anyone who has read "use multiple agents" and wanted to know which kind they actually need.

Three scripts in `course/13_multi_agent/`. There are three shapes, and they differ in more than their shape.

---

## Table of Contents

1. [Handoffs](#1-handoffs)
2. [Subagents](#2-subagents)
3. [Routers](#3-routers)
4. [Which one](#4-which-one)

---

## 1. Handoffs

There is no `handoff()` helper in this version of LangChain. **A handoff is a tool that returns a `Command`.** The `Command` updates the state, and the agent reads that state to decide how to behave next. (`Command` is a graph primitive - see [the LangGraph API](/langgraph/15-langgraph/).)

```python
from langchain_core.messages import ToolMessage
from langgraph.types import Command


@tool
def transfer_to_specialist(runtime) -> Command:
    """Transfer to the specialist agent."""
    return Command(
        update={
            "messages": [
                ToolMessage(
                    content="Transferred to specialist",
                    tool_call_id=runtime.tool_call_id,
                )
            ],
            "current_step": "specialist",
        }
    )
```

The `ToolMessage` is required - the same rule as in the [tools lesson](/langchain/10-tools/). The model asked a question, and it expects an answer with the same id.

### The prompt reads the state

```python
@dynamic_prompt
def instructions(request) -> str:
    step = request.state.get("current_step", "intake")
    if step == "specialist":
        return "You are the specialist. The device is under warranty. Give the technical repair process."
    return (
        "You are intake. A customer has a broken device. "
        "Use the transfer_to_specialist tool to hand over to the specialist."
    )
```

And the run:

```
   human      'My phone screen is cracked.'
   ai         "I'll hand this over to our device repair specialist. Let me first transfer you and note wh"
                -> transfer_to_specialist({})
   tool       'Transferred to specialist'
   ai         '# Cracked Screen Repair — Technical Process\n\nThanks for bringing this in...'
  current_step -> specialist
```

Read that trace: the model called the transfer tool, the tool updated `current_step`, and on the next turn the agent had a **different system prompt** - so it answered as the specialist.

**Nothing special happened to the agent.** It just saw a different prompt. That is the whole mechanism.

### When to use it

Handoffs are for **sequential constraints**: collect this before you are allowed to do that. Customer support is the classic case - get the warranty id before you offer a refund.

---

## 2. Subagents

A subagent is just another agent, wrapped as a tool:

```python
orders_agent = create_agent(
    model=chat_model(),
    tools=[lookup_order],
    system_prompt="You look up orders. Answer with the facts only.",
)


@tool("lookup_order")
def call_orders_agent(query: str) -> str:
    """Look up an order. Use this for anything about order status."""
    result = orders_agent.invoke(
        {"messages": [{"role": "user", "content": query}]}
    )
    return result["messages"][-1].content
```

```
  name -> lookup_order
  description -> Look up an order. Use this for anything about order status.
```

And the supervisor calls it:

```python
supervisor = create_agent(
    model=chat_model(),
    tools=[call_orders_agent],
    system_prompt=(
        "You are a support agent. Use the order tool for anything about "
        "orders. Keep the final answer short."
    ),
)

result = supervisor.invoke(
    {"messages": [{"role": "user", "content": "Where is order A-123?"}]}
)
```

```
   human      'Where is order A-123?'
   ai         ''
   tool       'Order A-123: shipped, arrives Friday.'
   ai         'Your order A-123 has shipped and will arrive on Friday.'
```

### The context isolation

The subagent starts with a **clean context**. It sees the query the supervisor gives it, and nothing else.

That is the point: the supervisor's context window stays small, because the subagent's work does not pollute it. The cost is that you have to pass in whatever the subagent needs.

A supervisor can call several subagents in one turn, and LangChain runs those tool calls concurrently.

---

## 3. Routers

A router classifies the question and dispatches. It is **one step**, not a conversation:

```python
classifier = (
    ChatPromptTemplate.from_template(
        "Answer with exactly one word, 'billing' or 'technical'. Question: {question}"
    )
    | model
    | StrOutputParser()
)
```

```
  How long do refunds take?                    -> billing
  The app crashes when I upload a file         -> technical
  Can I pay by invoice?                         -> billing
```

Then pick the specialist:

```python
label = classifier.invoke({"question": question}).strip().lower()
chosen = billing if label.startswith("billing") else technical
result = chosen.invoke({"messages": [{"role": "user", "content": question}]})
```

```
  routed to -> billing
  answer    -> Refunds are issued within 5 working days.
```

### A router keeps no state

The user does not talk to the specialist directly. The router classifies, dispatches, and returns. If the user has a follow-up, the router has to classify it again from scratch.

**A supervisor is not a router.** A supervisor is a full agent that maintains conversation context and decides which subagents to call across multiple turns. A router is a single classification step.

---

## 4. Which one

| | Handoff | Subagent | Router |
| --- | --- | --- | --- |
| The mechanism | a tool returns a `Command` | an agent wrapped as a tool | a classification step |
| Keeps conversation state | yes | the supervisor does | no |
| The user talks to | the agent | the supervisor | nobody |
| Cost | one agent | two models per call | one extra model call |
| Use for | sequential constraints | distinct domains | a clean split |

### And the thing to check first

Before reaching for any of them, ask whether a **single agent with the right tools** is enough. It very often is.

Multi-agent is worth the complexity when you have one of these:

- **Context management** - the knowledge is too big for one context window, and you want to surface only the relevant part.
- **Distributed development** - different teams own different capabilities.
- **Different models** - one step genuinely needs a different model than another.

If none of those apply, one agent with five tools beats two agents and a router.

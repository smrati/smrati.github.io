---
title: "LangChain: Multi-agent patterns"
description: Handoffs, subagents and routers - three ways to split an agent, and how to tell them apart
date: 2026-12-02
sidebar:
  order: 16
---

# LangChain: Multi-agent patterns

> **Audience:** Anyone who has read "use multiple agents" and wanted to know which kind they actually need.

Part of the [LangChain course](/langchain/00-course-map/). Three scripts in `course/13_multi_agent/`. **Every lesson below shows the whole script**, so you can copy one block into a file and run it - the command is printed above it.

There are three shapes, and they differ in more than their shape.

---

## Table of Contents

1. [Handoffs](#1-handoffs)
2. [Subagents](#2-subagents)
3. [Routers](#3-routers)
4. [Which one](#4-which-one)

---

## 1. Handoffs

There is no `handoff()` helper in this version of LangChain. **A handoff is a tool that returns a `Command`.** The `Command` updates the state, and the agent reads that state to decide how to behave next. (`Command` is a graph primitive - see [the LangGraph API](/langgraph/15-langgraph/).)

The script - `course/13_multi_agent/00_handoff.py`:

```bash
uv run python course/13_multi_agent/00_handoff.py
```

```python
"""Handoffs: one agent passing control to another.

    uv run python course/13_multi_agent/00_handoff.py
"""

from __future__ import annotations

from typing import TypedDict

from langchain.agents import AgentState, create_agent
from langchain.agents.middleware import dynamic_prompt
from langchain.tools import tool
from langgraph.types import Command

from _common import chat_model


class SupportState(AgentState):
    """The agent's state, plus which step we are on."""

    current_step: str


def main() -> None:
    # --- 1. what a handoff is ---------------------------------------------------
    print("== 1. what a handoff is ==")
    print("  There is no handoff() helper in this version of LangChain.")
    print("  A handoff is a tool that returns a Command. The Command")
    print("  updates the state, and the agent reads that state to decide")
    print("  how to behave next.")

    # --- 2. a tool that returns a Command ---------------------------------------
    print("\n== 2. a tool that returns a Command ==")

    @tool
    def transfer_to_specialist(runtime) -> Command:
        """Transfer to the specialist agent."""
        from langchain_core.messages import ToolMessage

        return Command(
            update={
                # The ToolMessage is required. The model asked a question - a
                # tool call - and it expects an answer with the same id.
                "messages": [
                    ToolMessage(
                        content="Transferred to specialist",
                        tool_call_id=runtime.tool_call_id,
                    )
                ],
                "current_step": "specialist",
            }
        )

    # --- 3. a state-driven prompt ------------------------------------------------
    print("\n== 3. a state-driven prompt ==")

    @dynamic_prompt
    def instructions(request) -> str:
        step = request.state.get("current_step", "intake")
        if step == "specialist":
            return (
                "You are the specialist. The device is under warranty. "
                "Give the technical repair process."
            )
        return (
            "You are intake. A customer has a broken device. "
            "Use the transfer_to_specialist tool to hand over to the "
            "specialist, and say what you need to know first."
        )

    agent = create_agent(
        model=chat_model(),
        tools=[transfer_to_specialist],
        state_schema=SupportState,
        middleware=[instructions],
    )

    result = agent.invoke(
        {"messages": [{"role": "user", "content": "My phone screen is cracked."}]}
    )
    for message in result["messages"]:
        print(f"   {message.type:10} {message.content[:90]!r}")
        for call in getattr(message, "tool_calls", []):
            print(f"                -> {call['name']}({call['args']})")
    print("  current_step ->", result.get("current_step"))

    # --- 4. the mechanism ---------------------------------------------------------
    print("\n== 4. the mechanism ==")
    print("  The tool changed a state field. The prompt reads that field.")
    print("  Nothing special happened to the agent - it just saw a different")
    print("  system prompt on the next turn.")

    # --- 5. when to use it ----------------------------------------------------------
    print("\n== 5. when to use it ==")
    print("  Handoffs are for sequential constraints: collect this before")
    print("  you are allowed to do that. Customer support is the classic case.")


if __name__ == "__main__":
    main()
```

```
== 1. what a handoff is ==
  There is no handoff() helper in this version of LangChain.
  A handoff is a tool that returns a Command. The Command
  updates the state, and the agent reads that state to decide
  how to behave next.

== 2. a tool that returns a Command ==

== 3. a state-driven prompt ==
   human      'My phone screen is cracked.'
   ai         "I'll hand this over to our repair specialist now. Let me pass along what I have so far."
                -> transfer_to_specialist({'runtime': {'customer_intake': 'Customer reports a broken device: cracked phone screen.', 'issue': 'Cracked phone screen'}})
   tool       'Transferred to specialist'
   ai         "You're now speaking with our repair specialist. Here's the technical repair process for yo"
  current_step -> specialist

== 4. the mechanism ==
  The tool changed a state field. The prompt reads that field.
  Nothing special happened to the agent - it just saw a different
  system prompt on the next turn.

== 5. when to use it ==
  Handoffs are for sequential constraints: collect this before
  you are allowed to do that. Customer support is the classic case.
```

The `ToolMessage` is required - the same rule as in the [tools lesson](/langchain/10-tools/). The model asked a question, and it expects an answer with the same id.

### The mechanism

The tool changed a state field. The prompt reads that field. **Nothing special happened to the agent** - it just saw a different system prompt on the next turn.

### When to use it

Handoffs are for **sequential constraints**: collect this before you are allowed to do that. Customer support is the classic case - get the warranty id before you offer a refund.

---

## 2. Subagents

A subagent is just another agent, wrapped as a tool.

The script - `course/13_multi_agent/01_subagent.py`:

```bash
uv run python course/13_multi_agent/01_subagent.py
```

```python
"""Subagents: an agent that calls another agent as a tool.

    uv run python course/13_multi_agent/01_subagent.py
"""

from __future__ import annotations

from langchain.agents import create_agent
from langchain.tools import tool

from _common import chat_model


def main() -> None:
    # --- 1. build the subagent --------------------------------------------------
    print("== 1. build the subagent ==")

    @tool
    def lookup_order(order_id: str) -> str:
        """Look up an order in the customer database."""
        return f"Order {order_id}: shipped, arrives Friday."

    orders_agent = create_agent(
        model=chat_model(),
        tools=[lookup_order],
        system_prompt="You look up orders. Answer with the facts only.",
    )
    print("  type ->", type(orders_agent).__name__)
    print("  (a subagent is just another agent)")

    # --- 2. wrap it as a tool ----------------------------------------------------
    print("\n== 2. wrap it as a tool ==")

    @tool("lookup_order")
    def call_orders_agent(query: str) -> str:
        """Look up an order. Use this for anything about order status."""
        result = orders_agent.invoke(
            {"messages": [{"role": "user", "content": query}]}
        )
        return result["messages"][-1].content

    print("  name ->", call_orders_agent.name)
    print("  description ->", call_orders_agent.description)

    # --- 3. the supervisor --------------------------------------------------------
    print("\n== 3. the supervisor ==")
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
    for message in result["messages"]:
        print(f"   {message.type:10} {message.content[:90]!r}")

    # --- 4. the context isolation ------------------------------------------------
    print("\n== 4. the context isolation ==")
    print("  The subagent starts with a clean context. It sees the query the")
    print("  supervisor gives it, and nothing else.")
    print("  That keeps the supervisor's context window small, at the cost of")
    print("  having to pass in whatever the subagent needs.")

    # --- 5. subagents can run in parallel -----------------------------------------
    print("\n== 5. subagents can run in parallel ==")
    print("  A supervisor can call several subagents in one turn, and LangChain")
    print("  runs those tool calls concurrently.")


if __name__ == "__main__":
    main()
```

```
== 1. build the subagent ==
  type -> CompiledStateGraph
  (a subagent is just another agent)

== 2. wrap it as a tool ==
  name -> lookup_order
  description -> Look up an order. Use this for anything about order status.

== 3. the supervisor ==
   human      'Where is order A-123?'
   ai         "I'll look up that order for you."
   tool       'Order A-123: shipped, arrives Friday.'
   ai         'Order A-123 has shipped and is due to arrive Friday.'

== 4. the context isolation ==
  The subagent starts with a clean context. It sees the query the
  supervisor gives it, and nothing else.
  That keeps the supervisor's context window small, at the cost of
  having to pass in whatever the subagent needs.

== 5. subagents can run in parallel ==
  A supervisor can call several subagents in one turn, and LangChain
  runs those tool calls concurrently.
```

### The context isolation

The subagent starts with a **clean context**. It sees the query the supervisor gives it, and nothing else.

That is the point: the supervisor's context window stays small, because the subagent's work does not pollute it. The cost is that you have to pass in whatever the subagent needs.

A supervisor can call several subagents in one turn, and LangChain runs those tool calls concurrently.

---

## 3. Routers

A router classifies the question and dispatches. It is **one step**, not a conversation.

The script - `course/13_multi_agent/02_router.py`:

```bash
uv run python course/13_multi_agent/02_router.py
```

```python
"""A router: classify the question, then pick one specialist.

    uv run python course/13_multi_agent/02_router.py
"""

from __future__ import annotations

from langchain.agents import create_agent
from langchain_core.output_parsers import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate
from langchain.tools import tool

from _common import chat_model


@tool
def billing_faq(question: str) -> str:
    """Answer a question about invoices, refunds and payments."""
    return "Billing answer: refunds are issued within 5 working days."


@tool
def technical_faq(question: str) -> str:
    """Answer a question about bugs, errors and the product itself."""
    return "Technical answer: check the logs for a stack trace."


def main() -> None:
    model = chat_model()

    # --- 1. a classifier -------------------------------------------------------
    print("== 1. a classifier ==")
    classifier = (
        ChatPromptTemplate.from_template(
            "Answer with exactly one word, 'billing' or 'technical'. "
            "Question: {question}"
        )
        | model
        | StrOutputParser()
    )
    for question in [
        "How long do refunds take?",
        "The app crashes when I upload a file",
        "Can I pay by invoice?",
    ]:
        answer = classifier.invoke({"question": question}).strip().lower()
        print(f"  {question:42} -> {answer}")

    # --- 2. two specialists ----------------------------------------------------
    print("\n== 2. two specialists ==")
    billing = create_agent(
        model=model,
        tools=[billing_faq],
        system_prompt="You handle billing questions. Be brief.",
    )
    technical = create_agent(
        model=model,
        tools=[technical_faq],
        system_prompt="You handle technical questions. Be brief.",
    )
    print("  billing agent   ->", type(billing).__name__)
    print("  technical agent ->", type(technical).__name__)

    # --- 3. route --------------------------------------------------------------
    print("\n== 3. route ==")
    question = "How long do refunds take?"
    label = classifier.invoke({"question": question}).strip().lower()
    chosen = billing if label.startswith("billing") else technical
    result = chosen.invoke({"messages": [{"role": "user", "content": question}]})
    print(f"  routed to -> {label}")
    print("  answer    ->", result["messages"][-1].content)

    # --- 4. a router is one step, not a conversation ---------------------------
    print("\n== 4. a router is one step, not a conversation ==")
    print("  A router classifies and dispatches. It does not keep state, and")
    print("  the user does not talk to the specialist directly.")
    print("  A supervisor (see the subagent lesson) does keep state.")

    # --- 5. the trade-off ------------------------------------------------------
    print("\n== 5. the trade-off ==")
    print("  A router costs one extra model call and gives you isolation.")
    print("  A supervisor costs more turns but can chain specialists together.")


if __name__ == "__main__":
    main()
```

```
== 1. a classifier ==
  How long do refunds take?                  -> billing
  The app crashes when I upload a file       -> technical
  Can I pay by invoice?                      -> billing

== 2. two specialists ==
  billing agent   -> CompiledStateGraph
  technical agent -> CompiledStateGraph

== 3. route ==
  routed to -> billing
  answer    -> Refunds are issued within **5 working days**.

== 4. a router is one step, not a conversation ==
  A router classifies and dispatches. It does not keep state, and
  the user does not talk to the specialist directly.
  A supervisor (see the subagent lesson) does keep state.

== 5. the trade-off ==
  A router costs one extra model call and gives you isolation.
  A supervisor costs more turns but can chain specialists together.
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

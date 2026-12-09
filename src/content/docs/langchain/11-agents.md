---
title: "LangChain: Agents"
description: create_agent - the loop that makes a model a tool user, the state it carries, and the prompt that shapes it
date: 2026-12-02
sidebar:
  order: 14
---

# LangChain: Agents

> **Audience:** Anyone who has read "an agent is a model calling tools in a loop" and wanted to see the loop.

Part of the [LangChain course](/langchain/00-course-map/). Three scripts in `course/11_agents/`. **Every lesson below shows the whole script**, so you can copy one block into a file and run it - the command is printed above it.

---

## Table of Contents

1. [The loop](#1-the-loop)
2. [AgentState](#2-agentstate)
3. [The system prompt](#3-the-system-prompt)

---

## 1. The loop

The script - `course/11_agents/00_create_agent.py`:

```bash
uv run python course/11_agents/00_create_agent.py
```

```python
"""create_agent: the loop that makes a model a tool user.

    uv run python course/11_agents/00_create_agent.py
"""

from __future__ import annotations

from langchain.agents import create_agent
from langchain.tools import tool

from _common import chat_model


@tool
def get_weather(city: str) -> str:
    """Get the current weather for a city."""
    return f"It is 22C and sunny in {city}."


@tool
def get_population(city: str) -> str:
    """Get the current population of a city."""
    return f"{city} has about 2.1 million people."


def main() -> None:
    # --- 1. a model INSTANCE, not a string ------------------------------------
    print("== 1. a model instance, not a string ==")
    print("  create_agent accepts a model string like 'openai:gpt-4o'.")
    print("  For an OpenAI-compatible endpoint it cannot infer a provider,")
    print("  so pass the instance you already built:")
    try:
        create_agent(model="some-model-name", tools=[])
    except Exception as error:
        print("   ", type(error).__name__)
        print("   ", str(error).splitlines()[0][:120])
    print("  chat_model() gives you a ready instance - pass that.")

    # --- 2. build the agent ----------------------------------------------------
    print("\n== 2. build the agent ==")
    agent = create_agent(model=chat_model(), tools=[get_weather, get_population])
    print("  type ->", type(agent).__name__)
    print("  (an agent is a compiled graph, not a class)")

    # --- 3. run it -------------------------------------------------------------
    print("\n== 3. run it ==")
    result = agent.invoke(
        {"messages": [{"role": "user", "content": "What is the weather in Paris?"}]}
    )
    print("  state keys ->", list(result.keys()))
    for message in result["messages"]:
        print(f"   {message.type:10} {message.content[:80]!r}")
        for call in getattr(message, "tool_calls", []):
            print(f"                -> called {call['name']}({call['args']})")

    # --- 4. the loop -----------------------------------------------------------
    print("\n== 4. the loop ==")
    print("  human message")
    print("    -> model decides to call a tool")
    print("    -> the tool runs, its result goes back as a ToolMessage")
    print("    -> the model sees the result and either calls another tool")
    print("       or answers")
    print("  Every message in result['messages'] is one step of that loop.")

    # --- 5. more than one tool -------------------------------------------------
    print("\n== 5. more than one tool ==")
    result = agent.invoke(
        {
            "messages": [
                {"role": "user", "content": "Weather in Paris, and how many people live there?"}
            ]
        }
    )
    for message in result["messages"]:
        tools = [call["name"] for call in getattr(message, "tool_calls", [])]
        print(f"   {message.type:10} {message.content[:60]!r} {tools if tools else ''}")


if __name__ == "__main__":
    main()
```

```
== 1. a model instance, not a string ==
  create_agent accepts a model string like 'openai:gpt-4o'.
  For an OpenAI-compatible endpoint it cannot infer a provider,
  so pass the instance you already built:
    ValueError
    Unable to infer model provider for model='some-model-name'. Please specify 'model_provider' directly.
  chat_model() gives you a ready instance - pass that.

== 2. build the agent ==
  type -> CompiledStateGraph
  (an agent is a compiled graph, not a class)

== 3. run it ==
  state keys -> ['messages']
   human      'What is the weather in Paris?'
   ai         "I'll check the current weather in Paris for you."
                -> called get_weather({'city': 'Paris'})
   tool       'It is 22C and sunny in Paris.'
   ai         'The weather in Paris is currently **22°C and sunny** ☀️\n\nA pleasant day to be ou'

== 4. the loop ==
  human message
    -> model decides to call a tool
    -> the tool runs, its result goes back as a ToolMessage
    -> the model sees the result and either calls another tool
       or answers
  Every message in result['messages'] is one step of that loop.

== 5. more than one tool ==
   human      'Weather in Paris, and how many people live there?' 
   ai         "I'll look up both for you." ['get_weather', 'get_population']
   tool       'It is 22C and sunny in Paris.' 
   tool       'Paris has about 2.1 million people.' 
   ai         "Here's what I found for Paris:\n\n**Weather:** Currently 22°C " 
```

**An agent is a compiled graph, not a class.** That matters later - it means everything you know about [LangGraph](/langgraph/00-course-map/) applies to it.

### Pass a model instance, not a string

`create_agent` accepts a model identifier like `"openai:gpt-4o"`, and it infers the provider from that string. For an OpenAI-compatible endpoint it cannot, and there is no `model_provider` argument to fix it. So pass the instance you already built.

### The loop, spelled out

```
  human message
    -> model decides to call a tool
    -> the tool runs, its result goes back as a ToolMessage
    -> the model sees the result and either calls another tool
       or answers
```

Four messages, and they are the whole loop:

1. The human message.
2. The model decides to call a tool - note `content` is empty and `tool_calls` carries the request.
3. The tool runs and its result goes back as a `ToolMessage`.
4. The model sees the result and answers.

**Every message in `result["messages"]` is one step of that loop.** There is no hidden state.

### More than one tool

The model made **two tool calls in one turn**, and they both ran. That is the point of the parallel tool execution - a question about two things costs one model call, not two.

The agent stops when the model answers without asking for a tool. Nothing else ends it - which is why you want a limit. See [middleware](/langchain/12-middleware/).

---

## 2. AgentState

The built-in state has three fields: `messages` is the conversation, `jump_to` lets a middleware redirect the loop, and `structured_response` holds the result when you ask for a typed answer.

The script - `course/11_agents/01_agent_state.py`:

```bash
uv run python course/11_agents/01_agent_state.py
```

```python
"""AgentState: what an agent knows while it runs.

    uv run python course/11_agents/01_agent_state.py
"""

from __future__ import annotations

from langchain.agents import AgentState, create_agent
from langchain.tools import tool

from _common import chat_model


@tool
def get_weather(city: str) -> str:
    """Get the current weather for a city."""
    return f"It is 22C and sunny in {city}."


class CustomerState(AgentState):
    """The agent's state, plus something of our own."""

    customer_id: str
    tier: str


def main() -> None:
    # --- 1. the built-in state ------------------------------------------------
    print("== 1. the built-in state ==")
    print("  AgentState has one field: messages.")
    print("  fields ->", list(AgentState.__annotations__.keys()))

    # --- 2. your own state ----------------------------------------------------
    print("\n== 2. your own state ==")
    print("  fields ->", list(CustomerState.__annotations__.keys()))
    print("  You can extend AgentState with your own fields, and the agent")
    print("  will keep them across the loop.")

    # --- 3. seed the state ----------------------------------------------------
    print("\n== 3. seed the state ==")
    agent = create_agent(
        model=chat_model(),
        tools=[get_weather],
        state_schema=CustomerState,
    )
    result = agent.invoke(
        {
            "messages": [{"role": "user", "content": "What is the weather in Paris?"}],
            "customer_id": "cust-42",
            "tier": "gold",
        }
    )
    print("  state keys ->", sorted(result.keys()))
    print("  customer_id ->", result["customer_id"])
    print("  tier        ->", result["tier"])

    # --- 4. the messages are the conversation --------------------------------
    print("\n== 4. the messages are the conversation ==")
    for message in result["messages"]:
        print(f"   {message.type:10} {message.content[:70]!r}")

    # --- 5. state is what tools read and write -------------------------------
    print("\n== 5. state is what tools read and write ==")
    print("  A tool that takes a ToolRuntime can read runtime.state and")
    print("  update it. That is how a tool changes what happens next.")


if __name__ == "__main__":
    main()
```

```
== 1. the built-in state ==
  AgentState has one field: messages.
  fields -> ['messages', 'jump_to', 'structured_response']

== 2. your own state ==
  fields -> ['messages', 'jump_to', 'structured_response', 'customer_id', 'tier']
  You can extend AgentState with your own fields, and the agent
  will keep them across the loop.

== 3. seed the state ==
  state keys -> ['customer_id', 'messages', 'tier']
  customer_id -> cust-42
  tier        -> gold

== 4. the messages are the conversation ==
   human      'What is the weather in Paris?'
   ai         "I'll check the current weather in Paris for you."
   tool       'It is 22C and sunny in Paris.'
   ai         'The weather in Paris is currently **22°C and sunny** ☀️\n\nA pleasant da'

== 5. state is what tools read and write ==
  A tool that takes a ToolRuntime can read runtime.state and
  update it. That is how a tool changes what happens next.
```

### Your own state

You can extend `AgentState` with your own fields, and the agent will keep them across the loop. Seed them in the input, and they come back in the result.

### A state schema is a TypedDict

Subclass `AgentState` instead. It is a TypedDict, and it is what `runtime.state` gives your tools.

---

## 3. The system prompt

The script - `course/11_agents/02_system_prompt.py`:

```bash
uv run python course/11_agents/02_system_prompt.py
```

```python
"""Shaping the agent with a system prompt.

    uv run python course/11_agents/02_system_prompt.py
"""

from __future__ import annotations

from typing import TypedDict

from langchain.agents import AgentState, create_agent
from langchain.agents.middleware import dynamic_prompt
from langchain.tools import tool

from _common import chat_model


@tool
def get_order_status(order_id: str) -> str:
    """Look up the status of a customer order."""
    return f"Order {order_id} shipped on Tuesday and arrives on Friday."


class CustomerState(AgentState):
    """The agent's state, plus the customer's tier."""

    tier: str


def main() -> None:
    # --- 1. the default prompt ------------------------------------------------
    print("== 1. the default prompt ==")
    agent = create_agent(model=chat_model(), tools=[get_order_status])
    result = agent.invoke(
        {"messages": [{"role": "user", "content": "Where is my order?"}]}
    )
    for message in result["messages"]:
        print(f"   {message.type:10} {message.content[:100]!r}")

    # --- 2. a system prompt changes the answer --------------------------------
    print("\n== 2. a system prompt changes the answer ==")
    agent = create_agent(
        model=chat_model(),
        tools=[get_order_status],
        system_prompt=(
            "You are a support agent for an online shop. Be brief. "
            "Always use the order tools when the customer asks about an order. "
            "If you do not have an order id, ask for one."
        ),
    )
    result = agent.invoke(
        {"messages": [{"role": "user", "content": "Where is my order?"}]}
    )
    for message in result["messages"]:
        print(f"   {message.type:10} {message.content[:100]!r}")

    # --- 3. a dynamic prompt reads the state ----------------------------------
    print("\n== 3. a dynamic prompt reads the state ==")
    print("  create_agent's system_prompt is a string. To make it depend on")
    print("  the state, use the dynamic_prompt middleware.")

    @dynamic_prompt
    def prompt_for(request) -> str:
        tier = request.state.get("tier", "standard")
        if tier == "gold":
            return "You are a gold-tier support agent. Offer a refund proactively."
        return "You are a support agent. Be helpful and brief."

    agent = create_agent(
        model=chat_model(),
        tools=[get_order_status],
        state_schema=CustomerState,
        middleware=[prompt_for],
    )
    result = agent.invoke(
        {
            "messages": [{"role": "user", "content": "Where is my order?"}],
            "tier": "gold",
        }
    )
    print("  final answer ->", result["messages"][-1].content[:140])

    # --- 4. the prompt is not magic -------------------------------------------
    print("\n== 4. the prompt is not magic ==")
    print("  A system prompt changes how the model behaves. It does not")
    print("  change what the model can do - that is the tools.")


if __name__ == "__main__":
    main()
```

```
== 1. the default prompt ==
   human      'Where is my order?'
   ai         "I can check that for you — I just need your order ID (it's usually in your confirmation email, start"
   tool       'Order list shipped on Tuesday and arrives on Friday.'
   ai         ''
   tool       'Order ORD-1001 shipped on Tuesday and arrives on Friday.'
   tool       'Order list shipped on Tuesday and arrives on Friday.'
   ai         "Here's what I found:\n\n**Your order shipped on Tuesday and is expected to arrive on Friday.**\n\nOne no"

== 2. a system prompt changes the answer ==
   human      'Where is my order?'
   ai         'I can help with that — could you share your order ID (usually in your confirmation email, starting w'

== 3. a dynamic prompt reads the state ==
  create_agent's system_prompt is a string. To make it depend on
  the state, use the dynamic_prompt middleware.
  final answer -> I can help you track your order — could you share the order number? If you don't have it handy, I can also look it up if you give me the ema

== 4. the prompt is not magic ==
  A system prompt changes how the model behaves. It does not
  change what the model can do - that is the tools.
```

### The default prompt

The agent has a tool it needs an argument for, and it asks. That is sensible behaviour from the default prompt.

### A system prompt changes the answer

The behaviour changed in the way you asked for. That is the whole mechanism - there is nothing more to it.

### A dynamic prompt reads the state

`system_prompt` is a **string**, not a callable. For a prompt that depends on the state, use the `dynamic_prompt` middleware.

The decorator takes a function that receives the `request` - which carries both the state and the runtime - and returns the prompt string.

### The prompt is not magic

A system prompt changes how the model behaves. It does not change what the model can do - that is the tools.

---

## What to take away

- **An agent is a compiled graph.** Everything from LangGraph applies to it.
- **Pass a model instance.** `create_agent` cannot infer a provider for an OpenAI-compatible endpoint, and there is no `model_provider` argument to fix it.
- **The messages are the whole loop.** Read them to see exactly what happened.
- **One turn can make several tool calls,** and they run in parallel.
- **A state schema is a TypedDict** that subclasses `AgentState`.
- **`system_prompt` is a string.** For a prompt that depends on the state, use `dynamic_prompt`.

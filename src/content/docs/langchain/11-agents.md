---
title: "LangChain: Agents"
description: create_agent - the loop that makes a model a tool user, the state it carries, and the prompt that shapes it
date: 2026-12-02
sidebar:
  order: 14
---

# LangChain: Agents

> **Audience:** Anyone who has read "an agent is a model calling tools in a loop" and wanted to see the loop.

Three scripts in `course/11_agents/`.

---

## Table of Contents

1. [The loop](#1-the-loop)
2. [AgentState](#2-agentstate)
3. [The system prompt](#3-the-system-prompt)

---

## 1. The loop

```python
from langchain.agents import create_agent

agent = create_agent(model=chat_model(), tools=[get_weather, get_population])
```

```
  type -> CompiledStateGraph
```

**An agent is a compiled graph, not a class.** That matters later - it means everything you know about [LangGraph](/langgraph/00-course-map/) applies to it.

### Pass a model instance, not a string

`create_agent` accepts a model identifier like `"openai:gpt-4o"`, and it infers the provider from that string. For an OpenAI-compatible endpoint it cannot:

```
   ValueError
   Unable to infer model provider for model='some-model-name'. Please specify 'model_provider' directly.
```

And there is no `model_provider` argument to `create_agent` to fix it. So pass the instance you already built:

```python
agent = create_agent(model=chat_model(), tools=[get_weather, get_population])
```

### Run it

```python
result = agent.invoke(
    {"messages": [{"role": "user", "content": "What is the weather in Paris?"}]}
)
```

```
  state keys -> ['messages']
   human      'What is the weather in Paris?'
   ai         ''
                -> called get_weather({'city': 'Paris'})
   tool       'It is 22C and sunny in Paris.'
   ai         'The weather in Paris is currently 22°C and sunny. ☀️'
```

Four messages, and they are the whole loop:

1. The human message.
2. The model decides to call a tool - note `content` is empty and `tool_calls` carries the request.
3. The tool runs and its result goes back as a `ToolMessage`.
4. The model sees the result and answers.

**Every message in `result["messages"]` is one step of that loop.** There is no hidden state.

### More than one tool

```python
result = agent.invoke(
    {"messages": [{"role": "user", "content": "Weather in Paris, and how many people live there?"}]}
)
```

```
   human      'Weather in Paris, and how many people live there?'
   ai         "I'll check both for you." ['get_weather', 'get_population']
   tool       'It is 22C and sunny in Paris.'
   tool       'Paris has about 2.1 million people.'
   ai         "Here's the current situation in Paris:\n\n**Weather:** 22°C an"
```

The model made **two tool calls in one turn**, and they both ran. That is the point of the parallel tool execution - a question about two things costs one model call, not two.

### The loop, spelled out

```
  human message
    -> model decides to call a tool
    -> the tool runs, its result goes back as a ToolMessage
    -> the model sees the result and either calls another tool
       or answers
```

The agent stops when the model answers without asking for a tool. Nothing else ends it - which is why you want a limit. See [middleware](/langchain/12-middleware/).

---

## 2. AgentState

The built-in state has three fields:

```python
from langchain.agents import AgentState

print(list(AgentState.__annotations__.keys()))
```

```
  fields -> ['messages', 'jump_to', 'structured_response']
```

`messages` is the conversation. `jump_to` lets a middleware redirect the loop. `structured_response` holds the result when you ask for a typed answer.

### Your own state

```python
class CustomerState(AgentState):
    customer_id: str
    tier: str
```

```
  fields -> ['messages', 'jump_to', 'structured_response', 'customer_id', 'tier']
```

And seed it:

```python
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
```

```
  state keys -> ['customer_id', 'messages', 'tier']
  customer_id -> cust-42
  tier        -> gold
```

Your fields survive the loop, and they come back in the result.

### A state schema is a TypedDict

```python
state_schema={"user_name": str, "memories": list}
```

```
TypeError: unhashable type: 'dict'
```

Subclass `AgentState` instead. It is a TypedDict, and it is what `runtime.state` gives your tools.

---

## 3. The system prompt

### The default prompt

```python
agent = create_agent(model=chat_model(), tools=[get_order_status])
result = agent.invoke({"messages": [{"role": "user", "content": "Where is my order?"}]})
```

```
   human      'Where is my order?'
   ai         'I can look that up for you — could you provide your order ID?'
```

The agent has a tool it needs an argument for, and it asks. That is sensible behaviour from the default prompt.

### A system prompt changes the answer

```python
agent = create_agent(
    model=chat_model(),
    tools=[get_order_status],
    system_prompt=(
        "You are a support agent for an online shop. Be brief. "
        "Always use the order tools when the customer asks about an order. "
        "If you do not have an order id, ask for one."
    ),
)
```

```
   human      'Where is my order?'
   ai         'Happy to help! Could you share your order ID so I can check its status?'
```

The behaviour changed in the way you asked for. That is the whole mechanism - there is nothing more to it.

### A dynamic prompt reads the state

`system_prompt` is a **string**, not a callable. Passing a function gives you:

```
ValidationError: 2 validation errors for SystemMessage
content.str
  Input should be a valid string [type=string_type, input_value=<function prompt_for at 0x...>]
```

For a prompt that depends on the state, use the `dynamic_prompt` middleware:

```python
from langchain.agents.middleware import dynamic_prompt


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
```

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

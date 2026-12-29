---
title: "LangChain: Agents"
description: "create_agent - the loop, the state, the prompt, and the graph it compiles to, plus when to reach for LangGraph instead"
date: 2026-12-29
sidebar:
  order: 14
---

# LangChain: Agents

> **Audience:** Anyone who has read "an agent is a model calling tools in a loop" and wants to see the loop — and know when the loop is not enough.

Part of the [LangChain course](/langchain/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output shown above it.

`create_agent` is LangChain's prebuilt agent: a model, a list of tools, and a loop that runs until the model stops asking for tools. This tutorial shows the loop in its messages, the state it carries, the prompt that shapes it, what it compiles to under the hood, and how to decide between `create_agent`, middleware, and a custom LangGraph graph.

---

## Table of Contents

1. [Setup](#1-setup)
2. [The loop](#2-the-loop)
3. [Pass a model instance, not a string](#3-pass-a-model-instance-not-a-string)
4. [What the state carries](#4-what-the-state-carries)
5. [Shape the agent with a system prompt](#5-shape-the-agent-with-a-system-prompt)
6. [State-dependent prompt with `dynamic_prompt`](#6-state-dependent-prompt-with-dynamic_prompt)
7. [What `create_agent` builds](#7-what-create_agent-builds)
8. [Build the loop by hand](#8-build-the-loop-by-hand)
9. [When one loop is not enough](#9-when-one-loop-is-not-enough)
10. [An agent inside a workflow](#10-an-agent-inside-a-workflow)
11. [Which one to reach for](#11-which-one-to-reach-for)
12. [What to take away](#12-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.10 or newer
- [uv](https://docs.astral.sh/uv/) (or pip/venv — the imports are the same)
- An OpenAI-compatible API endpoint and API key (section 7 inspects the compiled graph without making a model call, but still constructs the model)

### Install dependencies

```bash
uv init langchain-agents-demo
cd langchain-agents-demo
uv add python-dotenv langchain-openai langchain langgraph pydantic
```

`langgraph` is included because sections 7–10 build and inspect graphs directly.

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

Every script that calls a model loads `.env` with `load_dotenv()` and builds the model the same way:

```python
model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)
```

This works with any OpenAI-compatible provider — change only the three `.env` values.

:::note
Model wording in final answers can vary between runs. The expected outputs below are from actual runs of the full scripts; each script has `assert` lines for the stable facts (message types, tool names, graph shape, state values). Focus snippets assume the shared `model` setup above and any helpers defined in the full script.
:::

---

## 2. The loop

An agent is a model that can call tools, in a loop, until it answers without asking for another tool. `create_agent` builds that loop for you.

`01_agent_loop.py` — focus on the messages that make up the loop (assumes `get_weather` and `get_population` from the full script):

```python
agent = create_agent(model=model, tools=[get_weather, get_population])
result = agent.invoke(
    {
        "messages": [
            {
                "role": "user",
                "content": "What is the weather in Paris, and how many people live there?",
            }
        ]
    }
)
for message in result["messages"]:
    print(message.type, [call["name"] for call in getattr(message, "tool_calls", [])])
```

Expected output (`uv run 01_agent_loop.py`, final answer wording varies, full script below):

```text
human  'What is the weather in Paris, and how many people live there? Use both'
ai     ['get_weather', 'get_population']
tool   'It is 22C and sunny in Paris.'
tool   'Paris has about 2.1 million people.'
ai     "Here's what I found for Paris:\n\n- **Weather:** 22°C and sunny\n- **Popu"
ok: every message is one step of the loop
```

What to notice:

- The messages are the loop: `human` → `ai` with `tool_calls` → `tool` with the result → `ai` with the answer. The tool-calling `ai` message has empty content; `.tool_calls` carries the request.
- The model never runs your function. `create_agent` executes the tool and returns the result as a `ToolMessage` with the matching `tool_call_id`.
- In the example question the model made **two tool calls in one turn**, and both ran before the final answer.
- The loop ends only when the model answers without a tool call. Nothing else stops it — add `ModelCallLimitMiddleware` or a `recursion_limit` to cap it (see [Middleware](/langchain/12-middleware/)).
- Every message in `result["messages"]` is one step of the loop; there is no hidden state. Tools are covered in [Tools](/langchain/10-tools/).

<details>
<summary>Full runnable script: <code>01_agent_loop.py</code></summary>

```python
import os

from dotenv import load_dotenv
from langchain.agents import create_agent
from langchain.tools import tool
from langchain_openai import ChatOpenAI

load_dotenv()

model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)


@tool
def get_weather(city: str) -> str:
    """Get the current weather for a city."""
    return f"It is 22C and sunny in {city}."


@tool
def get_population(city: str) -> str:
    """Get the current population of a city."""
    return f"{city} has about 2.1 million people."


agent = create_agent(model=model, tools=[get_weather, get_population])

result = agent.invoke(
    {
        "messages": [
            {
                "role": "user",
                "content": "What is the weather in Paris, and how many people live there? Use both tools.",
            }
        ]
    }
)

for message in result["messages"]:
    calls = [call["name"] for call in getattr(message, "tool_calls", [])]
    print(f"{message.type:6} {calls or repr(message.content[:70])}")

types = [message.type for message in result["messages"]]
called = {
    call["name"]
    for message in result["messages"]
    for call in getattr(message, "tool_calls", [])
}
assert types[0] == "human" and types[-1] == "ai" and "tool" in types
assert called == {"get_weather", "get_population"}
print("ok: every message is one step of the loop")
```

</details>

---

## 3. Pass a model instance, not a string

`create_agent` accepts a model identifier string such as `"openai:gpt-4o"` and infers the provider from the prefix. An OpenAI-compatible endpoint's model name has no such prefix, so pass the `ChatOpenAI` instance you already built.

`02_model_instance.py` — focus on passing an instance instead of a string:

```python
print("== 1. a model name string ==")
try:
    create_agent(model="some-model-name", tools=[])
except Exception as error:
    print(" ", type(error).__name__)
    assert type(error).__name__ == "ValueError"

print("== 2. a model instance ==")
agent = create_agent(model=model, tools=[])
print("  agent type ->", type(agent).__name__)
```

Expected output (`uv run 02_model_instance.py`, no model call, full script below):

```text
== 1. a model name string ==
  ValueError
  Unable to infer model provider for model='some-model-name'. Please specify 'model_provider' directly.

== 2. a model instance ==
  agent type -> CompiledStateGraph

ok: pass the model instance you already built
```

What to notice:

- `create_agent(model="some-model-name")` raises `ValueError` because it cannot infer a provider from the name.
- `create_agent` has no `model_provider` argument to override that — passing an initialized model instance is the fix, and it already carries the `base_url` and API key.
- `create_agent` returns a `CompiledStateGraph`, not a custom agent class. Section 7 unpacks what that means.

<details>
<summary>Full runnable script: <code>02_model_instance.py</code></summary>

```python
import os

from dotenv import load_dotenv
from langchain.agents import create_agent
from langchain_openai import ChatOpenAI

load_dotenv()

model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)

# 1. A model name string tries to infer a provider from the prefix.
print("== 1. a model name string ==")
try:
    create_agent(model="some-model-name", tools=[])
except Exception as error:
    print(" ", type(error).__name__)
    print(" ", str(error).splitlines()[0][:120])
    assert type(error).__name__ == "ValueError"

# 2. An initialized model instance carries its own base_url and key.
print("\n== 2. a model instance ==")
agent = create_agent(model=model, tools=[])
print("  agent type ->", type(agent).__name__)
assert type(agent).__name__ == "CompiledStateGraph"
print("\nok: pass the model instance you already built")
```

</details>

---

## 4. What the state carries

Every agent runs on `AgentState`, a `TypedDict` holding `messages`, `jump_to`, and `structured_response`. Extend it with the fields your tools and middleware need.

`03_agent_state.py` — focus on extending `AgentState` and seeding your fields (assumes `get_weather` from the full script):

```python
class CustomerState(AgentState):
    customer_id: str
    tier: str

agent = create_agent(model=model, tools=[get_weather], state_schema=CustomerState)
result = agent.invoke(
    {
        "messages": [{"role": "user", "content": "What is the weather in Paris?"}],
        "customer_id": "cust-42",
        "tier": "gold",
    }
)
print(result["customer_id"], result["tier"])
```

Expected output (`uv run 03_agent_state.py`, full script below):

```text
== 1. the built-in state ==
  fields -> ['messages', 'jump_to', 'structured_response']

== 2. your own state ==
  fields -> ['messages', 'jump_to', 'structured_response', 'customer_id', 'tier']

== 3. seed the state ==
  state keys -> ['customer_id', 'messages', 'tier']
  customer_id -> cust-42
  tier        -> gold
  messages    -> ['human', 'ai', 'tool', 'ai']

ok: custom state fields survive the loop
```

What to notice:

- `AgentState` has three built-in fields: `messages`, `jump_to`, and `structured_response`.
- Subclassing `AgentState` adds your own fields: `customer_id` and `tier`.
- Seed custom fields in the input, and they come back in the result alongside `messages`.
- Tools can read and update this state through `ToolRuntime`. See [Memory and context](/langchain/14-memory-and-context/) for the full picture.

<details>
<summary>Full runnable script: <code>03_agent_state.py</code></summary>

```python
import os

from dotenv import load_dotenv
from langchain.agents import AgentState, create_agent
from langchain.tools import tool
from langchain_openai import ChatOpenAI

load_dotenv()

model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)


@tool
def get_weather(city: str) -> str:
    """Get the current weather for a city."""
    return f"It is 22C and sunny in {city}."


class CustomerState(AgentState):
    """The agent's state, plus something of our own."""

    customer_id: str
    tier: str


print("== 1. the built-in state ==")
print("  fields ->", list(AgentState.__annotations__.keys()))

print("\n== 2. your own state ==")
print("  fields ->", list(CustomerState.__annotations__.keys()))

print("\n== 3. seed the state ==")
agent = create_agent(
    model=model,
    tools=[get_weather],
    state_schema=CustomerState,
)
result = agent.invoke(
    {
        "messages": [
            {"role": "user", "content": "What is the weather in Paris? Use the tool."}
        ],
        "customer_id": "cust-42",
        "tier": "gold",
    }
)
print("  state keys ->", sorted(result.keys()))
print("  customer_id ->", result["customer_id"])
print("  tier        ->", result["tier"])
print("  messages    ->", [message.type for message in result["messages"]])

types = [message.type for message in result["messages"]]
assert result["customer_id"] == "cust-42"
assert result["tier"] == "gold"
assert types[0] == "human" and types[-1] == "ai" and "tool" in types
print("\nok: custom state fields survive the loop")
```

</details>

---

## 5. Shape the agent with a system prompt

`system_prompt` is a fixed string that shapes how the model behaves. When the prompt needs to depend on state (for example the customer's tier), use the `dynamic_prompt` middleware in the next section.

`04_system_prompt.py` — focus on the fixed system prompt (assumes `get_order_status` from the full script):

```python
agent = create_agent(
    model=model,
    tools=[get_order_status],
    system_prompt=(
        "You are a support agent for an online shop. Be brief. "
        "Always use the order tool when the customer asks about an order. "
        "If you do not have an order id, ask for one."
    ),
)
result = agent.invoke(
    {"messages": [{"role": "user", "content": "Where is order ORD-1001?"}]}
)
print(result["messages"][-1].content)
```

Expected output (`uv run 04_system_prompt.py`, final answer wording varies, full script below):

```text
called -> ['get_order_status']
answer -> Order ORD-1001 shipped on Tuesday and should arrive on Friday.

ok: the system prompt steered the model to the tool
```

What to notice:

- With a system prompt in place, the model called `get_order_status` for an order question instead of asking for the order id.
- The script asserts the deterministic part — that the tool was called — and prints the final answer, whose wording can vary.
- A system prompt changes how the model behaves, not what it can do. The tools decide what it can do. More hooks like this are in [Middleware](/langchain/12-middleware/).

<details>
<summary>Full runnable script: <code>04_system_prompt.py</code></summary>

```python
import os

from dotenv import load_dotenv
from langchain.agents import create_agent
from langchain.tools import tool
from langchain_openai import ChatOpenAI

load_dotenv()

model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)


@tool
def get_order_status(order_id: str) -> str:
    """Look up the status of a customer order."""
    return f"Order {order_id} shipped on Tuesday and arrives on Friday."


agent = create_agent(
    model=model,
    tools=[get_order_status],
    system_prompt=(
        "You are a support agent for an online shop. Be brief. "
        "Always use the order tool when the customer asks about an order. "
        "If you do not have an order id, ask for one."
    ),
)
result = agent.invoke(
    {"messages": [{"role": "user", "content": "Where is order ORD-1001?"}]}
)
called = [
    call["name"]
    for message in result["messages"]
    for call in getattr(message, "tool_calls", [])
]
answer = " ".join(result["messages"][-1].content.split())
print("called ->", called)
print("answer ->", answer[:80])
assert "get_order_status" in called
print("\nok: the system prompt steered the model to the tool")
```

</details>

---

## 6. State-dependent prompt with `dynamic_prompt`

When the prompt needs to depend on state — for example the customer's tier — use the `dynamic_prompt` middleware. `@dynamic_prompt` wraps a function that receives the `request`, can read `request.state`, and returns the prompt string.

`05_dynamic_prompt.py` — focus on the middleware that reads state (assumes `get_order_status` and `CustomerState` from the full script):

```python
@dynamic_prompt
def prompt_for(request) -> str:
    tier = request.state.get("tier", "standard")
    if tier == "gold":
        prompt = "You are a gold-tier support agent. Be brief and offer a refund proactively."
    else:
        prompt = "You are a standard support agent. Be helpful and brief."
    return prompt

agent = create_agent(
    model=model,
    tools=[get_order_status],
    state_schema=CustomerState,
    middleware=[prompt_for],
)
```

Expected output (`uv run 05_dynamic_prompt.py`, final answer wording varies, full script below):

```text
prompt used -> You are a gold-tier support agent. Be brief and offer a refund proactively.
answer -> Order ORD-1001 shipped on Tuesday and is expected to arrive on Friday. Since it'

ok: the prompt can depend on state via middleware
```

What to notice:

- `@dynamic_prompt` wraps a function that receives the `request` — it can read `request.state` — and returns the prompt string.
- The `tier` value comes from the input state passed to `agent.invoke(...)`. The full script records the prompt that was actually selected and asserts it is the gold-tier one.
- The final answer wording is allowed to vary; the prompt choice is deterministic.
- More hooks like this are in [Middleware](/langchain/12-middleware/).

<details>
<summary>Full runnable script: <code>05_dynamic_prompt.py</code></summary>

```python
import os

from dotenv import load_dotenv
from langchain.agents import AgentState, create_agent
from langchain.agents.middleware import dynamic_prompt
from langchain.tools import tool
from langchain_openai import ChatOpenAI

load_dotenv()

model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)


@tool
def get_order_status(order_id: str) -> str:
    """Look up the status of a customer order."""
    return f"Order {order_id} shipped on Tuesday and arrives on Friday."


class CustomerState(AgentState):
    """The agent's state, plus the customer's tier."""

    tier: str


seen_prompts = []


@dynamic_prompt
def prompt_for(request) -> str:
    tier = request.state.get("tier", "standard")
    if tier == "gold":
        prompt = "You are a gold-tier support agent. Be brief and offer a refund proactively."
    else:
        prompt = "You are a standard support agent. Be helpful and brief."
    seen_prompts.append(prompt)
    return prompt


agent = create_agent(
    model=model,
    tools=[get_order_status],
    state_schema=CustomerState,
    middleware=[prompt_for],
)
result = agent.invoke(
    {
        "messages": [{"role": "user", "content": "Where is order ORD-1001?"}],
        "tier": "gold",
    }
)
answer = " ".join(result["messages"][-1].content.split())
print("prompt used ->", seen_prompts[0])
print("answer ->", answer[:80])
assert seen_prompts and "gold-tier" in seen_prompts[0]
print("\nok: the prompt can depend on state via middleware")
```

</details>

---

## 7. What `create_agent` builds

`create_agent` does not run a proprietary loop. It compiles a `StateGraph` with two nodes — a model node and a tools node — and a conditional edge between them.

`06_inspect_graph.py` — focus on the graph `create_agent` compiles:

```python
agent = create_agent(model=model, tools=[get_weather])

print("type ->", type(agent).__name__)
graph = agent.get_graph()
print("nodes ->", sorted(graph.nodes))
print("edges ->", sorted(f"{e.source} -> {e.target}" for e in graph.edges))
print(graph.draw_mermaid())
assert {"model", "tools"} <= set(graph.nodes)
```

Expected output (`uv run 06_inspect_graph.py`, no model call, full script below):

```text
== 1. what create_agent returns ==
  type -> CompiledStateGraph

== 2. the graph inside ==
  nodes -> ['__end__', '__start__', 'model', 'tools']
  edges -> ['__start__ -> model', 'model -> __end__', 'model -> tools', 'tools -> model']

== 3. the diagram ==
---
config:
  flowchart:
    curve: linear
---
graph TD;
	__start__([<p>__start__</p>]):::first
	model(model)
	tools(tools<hr/><small><em>__tools = get_weather</em></small>)
	__end__([<p>__end__</p>]):::last
	__start__ --> model;
	model -.-> __end__;
	model -.-> tools;
	tools -.-> model;
	classDef default fill:#f2f0ff,line-height:1.2
	classDef first fill-opacity:0
	classDef last fill:#bfb6fc


ok: create_agent compiles a StateGraph
```

What to notice:

- `type(agent).__name__` is `CompiledStateGraph`.
- The nodes are `model` and `tools` (plus the graph's `__start__` and `__end__` markers).
- The edges show the whole agent loop: `__start__ → model`, `model → tools` when the model asks for a tool, `model → __end__` when it answers, and `tools → model` to let the model read the tool result.
- `agent.get_graph().draw_mermaid()` gives you the diagram — the same picture you would draw of the loop in section 2.
- Everything from the [LangGraph course](/langgraph/00-course-map/) therefore applies to an agent: it is a graph that can be composed, checkpointed, and interrupted.

<details>
<summary>Full runnable script: <code>06_inspect_graph.py</code></summary>

```python
import os

from dotenv import load_dotenv
from langchain.agents import create_agent
from langchain.tools import tool
from langchain_openai import ChatOpenAI

load_dotenv()

model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)


@tool
def get_weather(city: str) -> str:
    """Get the current weather for a city."""
    return f"It is 22C and sunny in {city}."


agent = create_agent(model=model, tools=[get_weather])

print("== 1. what create_agent returns ==")
print("  type ->", type(agent).__name__)
assert type(agent).__name__ == "CompiledStateGraph"

print("\n== 2. the graph inside ==")
graph = agent.get_graph()
print("  nodes ->", sorted(graph.nodes))
print("  edges ->", sorted(f"{e.source} -> {e.target}" for e in graph.edges))
assert {"model", "tools"} <= set(graph.nodes)

print("\n== 3. the diagram ==")
print(graph.draw_mermaid())
print("\nok: create_agent compiles a StateGraph")
```

</details>

---

## 8. Build the loop by hand

Here is the same agent as a LangGraph graph you write yourself: an `llm_call` node, a `ToolNode`, and a routing function that decides whether to continue to the tools or end.

`07_loop_by_hand.py` — focus on the nodes and edges that make the loop (assumes imports and `get_weather` from the full script):

```python
def llm_call(state: MessagesState) -> dict:
    return {"messages": [model_with_tools.invoke(state["messages"])]}

def should_continue(state: MessagesState) -> Literal["tools", END]:
    return "tools" if state["messages"][-1].tool_calls else END

builder = StateGraph(MessagesState)
builder.add_node("model", llm_call)
builder.add_node("tools", ToolNode([get_weather]))
builder.add_edge(START, "model")
builder.add_conditional_edges("model", should_continue, ["tools", END])
builder.add_edge("tools", "model")
graph = builder.compile()
```

Expected output (`uv run 07_loop_by_hand.py`, final answer wording varies, full script below):

```text
== 1. the hand-built graph ==
  nodes -> ['__end__', '__start__', 'model', 'tools']
  edges -> ['__start__ -> model', 'model -> __end__', 'model -> tools', 'tools -> model']

== 2. the hand-built loop ran ==
  human  'What is the weather in Paris? Use the tool.'
  ai     ['get_weather']
  tool   'It is 22C and sunny in Paris.'
  ai     'The weather in Paris is currently **22°C and sunny** ☀️\n\nA p'

ok: create_agent builds this same graph
```

What to notice:

- The hand-built graph prints exactly the same nodes and edges as `create_agent`'s compiled graph: `model → tools`, `model → __end__`, `tools → model`.
- The script builds both graphs and asserts their nodes match.
- The routing function `should_continue` returns `"tools"` or `END` based on `tool_calls` — that is the conditional edge `create_agent` installs for you.
- What you give up by writing it yourself: `create_agent` also wires up the system prompt, middleware, structured output, error handling, and state schema. Those are conveniences, not magic — the graph underneath is this simple. The graph primitives are covered in [The LangGraph API](/langgraph/15-langgraph/) and [The core workflow](/langgraph/18-core-workflow/).

<details>
<summary>Full runnable script: <code>07_loop_by_hand.py</code></summary>

```python
import os
from typing import Literal

from dotenv import load_dotenv
from langchain.agents import create_agent
from langchain.tools import tool
from langchain_openai import ChatOpenAI
from langgraph.graph import END, START, MessagesState, StateGraph
from langgraph.prebuilt import ToolNode

load_dotenv()

model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)


@tool
def get_weather(city: str) -> str:
    """Get the current weather for a city."""
    return f"It is 22C and sunny in {city}."


model_with_tools = model.bind_tools([get_weather])


def llm_call(state: MessagesState) -> dict:
    return {"messages": [model_with_tools.invoke(state["messages"])]}


def should_continue(state: MessagesState) -> Literal["tools", END]:
    return "tools" if state["messages"][-1].tool_calls else END


builder = StateGraph(MessagesState)
builder.add_node("model", llm_call)
builder.add_node("tools", ToolNode([get_weather]))
builder.add_edge(START, "model")
builder.add_conditional_edges("model", should_continue, ["tools", END])
builder.add_edge("tools", "model")
graph = builder.compile()

print("== 1. the hand-built graph ==")
print("  nodes ->", sorted(graph.get_graph().nodes))
print("  edges ->", sorted(f"{e.source} -> {e.target}" for e in graph.get_graph().edges))
question = "What is the weather in Paris? Use the tool."
result = graph.invoke({"messages": [{"role": "user", "content": question}]})
print("\n== 2. the hand-built loop ran ==")
for message in result["messages"]:
    calls = [call["name"] for call in getattr(message, "tool_calls", [])]
    print(f"  {message.type:6} {calls or repr(message.content[:60])}")

types = [message.type for message in result["messages"]]
assert types[0] == "human" and types[-1] == "ai" and "tool" in types

prebuilt = create_agent(model=model, tools=[get_weather])
assert sorted(prebuilt.get_graph().nodes) == sorted(graph.get_graph().nodes)
print("\nok: create_agent builds this same graph")
```

</details>

---

## 9. When one loop is not enough

`create_agent` gives you one topology: model ↔ tools until the model stops. That is the right shape for a standard tool-calling agent, and it is a poor fit when the *code*, not the model, must decide what happens next. Its limitations:

- **Fixed topology.** There is no built-in way to branch to different agents, run deterministic steps in a forced order, or add extra model/tool loops. The model's tool choice is the control flow.
- **Model-driven termination.** The default recursion limit is high (9,999 steps); you must cap it yourself with `recursion_limit` or `ModelCallLimitMiddleware`.
- **Message-centric state.** `state_schema` adds fields, but arbitrary workflow state, custom reducers, and channels belong to LangGraph.
- **No first-class fan-out or multi-agent graphs.** Parallel dynamic work (`Send`), subgraphs, supervisors, and swarms are graph features — see [LangGraph course](/langgraph/00-course-map/) and [Multi-agent patterns](/langchain/13-multi-agent/).
- **Middleware intercepts; it does not reshape the graph.** Middleware covers cross-cutting concerns (limits, retries, PII, summarisation, human-in-the-loop, dynamic prompts), not a different topology.
- **Durable execution, streaming, interrupts, and deployment are runtime features.** `create_agent` exposes a subset (`checkpointer`, `store`, `response_format`); the rest lives in the [LangGraph runtime](/langgraph/16-persistence-and-hitl/).

The routing workflow below shows the kind of control flow `create_agent` does not express: a classifier labels the question, and the graph's conditional edge — not the model — picks which node runs.

`08_route_workflow.py` — focus on the classifier plus conditional edge (assumes `State`, `router`, and the node names from the full script):

```python
def classify(state: State) -> dict:
    decision = router.invoke(f"Classify as 'weather' or 'math': {state['question']}")
    return {"route": decision.step}

def route_decision(state: State) -> Literal["weather_node", "math_node"]:
    return "weather_node" if state["route"] == "weather" else "math_node"

workflow = (
    StateGraph(State)
    .add_node("classify", classify)
    .add_edge(START, "classify")
    .add_conditional_edges("classify", route_decision)
    .compile()
)
```

Expected output (`uv run 08_route_workflow.py`, full script below):

```text
edges -> ['__start__ -> classify', 'classify -> math_node', 'classify -> weather_node', 'math_node -> __end__', 'weather_node -> __end__']
What is the weather in Paris? -> weather | It is 22C and sunny in Paris.
What is 2 + 2? -> math | 4
ok: the graph controls which node runs next
```

What to notice:

- `classify` returns a label (`weather` or `math`), and the routing function `route_decision` maps that label to a node. The path is fixed in code before the specialist node runs.
- The graph edges show both branches: `classify → weather_node` and `classify → math_node`.
- `with_structured_output(..., method="function_calling")` is used because many OpenAI-compatible endpoints do not support native JSON-schema output; tool calling is the portable path. Native structured output is covered in [Structured output](/langchain/05-structured-output/).
- The `weather_node` and `math_node` functions in the script are tiny deterministic stand-ins for the specialist steps; in a real workflow they would call a model or a tool. The graph still always runs the chosen node — the model is not asked whether to use a tool.

<details>
<summary>Full runnable script: <code>08_route_workflow.py</code></summary>

```python
import os
from typing import Literal

from dotenv import load_dotenv
from langchain_openai import ChatOpenAI
from langgraph.graph import END, START, StateGraph
from pydantic import BaseModel
from typing_extensions import TypedDict

load_dotenv()

model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)

class Route(BaseModel):
    step: Literal["weather", "math"]

class State(TypedDict):
    question: str
    route: str
    answer: str

# Tool calling is the portable way to get a typed object from OpenAI-compatible endpoints.
router = model.with_structured_output(Route, method="function_calling")

def classify(state: State) -> dict:
    decision = router.invoke(f"Classify as 'weather' or 'math': {state['question']}")
    return {"route": decision.step}

def weather_node(state: State) -> dict:
    return {"answer": "It is 22C and sunny in Paris."}

def math_node(state: State) -> dict:
    return {"answer": "4"}

def route_decision(state: State) -> Literal["weather_node", "math_node"]:
    return "weather_node" if state["route"] == "weather" else "math_node"

workflow = (
    StateGraph(State)
    .add_node("classify", classify)
    .add_node("weather_node", weather_node)
    .add_node("math_node", math_node)
    .add_edge(START, "classify")
    .add_conditional_edges("classify", route_decision)
    .add_edge("weather_node", END)
    .add_edge("math_node", END)
    .compile()
)

print("edges ->", sorted(f"{e.source} -> {e.target}" for e in workflow.get_graph().edges))
for question, expected in [("What is the weather in Paris?", "weather"), ("What is 2 + 2?", "math")]:
    result = workflow.invoke({"question": question})
    print(question, "->", result["route"], "|", result["answer"])
    assert result["route"] == expected
print("ok: the graph controls which node runs next")
```

</details>

---

## 10. An agent inside a workflow

The two approaches compose. Keep deterministic steps as plain nodes in a `StateGraph`, and call a `create_agent` agent for the open-ended part.

`09_agent_in_workflow.py` — focus on the agent as a graph node (assumes `State`, `agent`, `rewrite`, and `retrieve` from the full script):

```python
def answer(state: State) -> dict:
    prompt = f"Context:\n{state['documents'][0]}\n\nQuestion: {state['question']}"
    result = agent.invoke({"messages": [{"role": "user", "content": prompt}]})
    return {"answer": " ".join(result["messages"][-1].content.split())}

workflow = (
    StateGraph(State)
    .add_node("answer", answer)
    .add_edge("retrieve", "answer")
    .add_edge("answer", END)
    .compile()
)
```

Expected output (`uv run 09_agent_in_workflow.py`, final answer wording varies, full script below):

```text
nodes -> ['__end__', '__start__', 'answer', 'retrieve', 'rewrite']
documents -> 1
answer -> The New York Liberty won the 2024 WNBA championship.
ok: a create_agent agent runs inside a LangGraph workflow
```

What to notice:

- The workflow has three ordered nodes: `rewrite` (an LLM call) → `retrieve` (a deterministic dictionary lookup) → `answer` (an agent).
- `answer` calls `agent.invoke(...)`, gets the final messages back, and stores the last message's content in `result["answer"]`. To the graph, an agent is just a node with message input and message output.
- The `agent` node's `create_agent` configuration — system prompt, middleware, tools — still applies inside the workflow. Add tools to that `create_agent` call if the answer step needs them.
- `DOCS` is a tiny in-memory stand-in for retrieval; real retrieval is covered in [RAG](/langchain/09-rag/). For nesting graphs with their own state, see [Subgraphs](/langgraph/17-subgraphs-and-functional-api/).

<details>
<summary>Full runnable script: <code>09_agent_in_workflow.py</code></summary>

```python
import os
from typing import TypedDict

from dotenv import load_dotenv
from langchain.agents import create_agent
from langchain_openai import ChatOpenAI
from langgraph.graph import END, START, StateGraph
from pydantic import BaseModel

load_dotenv()

model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)

DOCS = {"wnba": "The New York Liberty won the 2024 WNBA championship."}
agent = create_agent(model=model, tools=[], system_prompt="Answer using the provided context. Be brief.")
class State(TypedDict):
    question: str
    rewritten_query: str
    documents: list[str]
    answer: str
class RewrittenQuery(BaseModel):
    query: str
def rewrite(state: State) -> dict:
    reply = model.with_structured_output(RewrittenQuery, method="function_calling").invoke(
        f"Rewrite as a short WNBA search query: {state['question']}"
    )
    return {"rewritten_query": reply.query}

def retrieve(state: State) -> dict:
    text = f"{state['question']} {state['rewritten_query']}".lower()
    return {"documents": [value for key, value in DOCS.items() if key in text]}

def answer(state: State) -> dict:
    prompt = f"Context:\n{state['documents'][0]}\n\nQuestion: {state['question']}"
    result = agent.invoke({"messages": [{"role": "user", "content": prompt}]})
    return {"answer": " ".join(result["messages"][-1].content.split())}

workflow = (
    StateGraph(State)
    .add_node("rewrite", rewrite)
    .add_node("retrieve", retrieve)
    .add_node("answer", answer)
    .add_edge(START, "rewrite")
    .add_edge("rewrite", "retrieve")
    .add_edge("retrieve", "answer")
    .add_edge("answer", END)
    .compile()
)

result = workflow.invoke({"question": "Who won the 2024 WNBA championship?"})
print("nodes ->", sorted(workflow.get_graph().nodes))
print("documents ->", len(result["documents"]))
print("answer ->", result["answer"][:80])
assert len(result["documents"]) == 1
assert "Liberty" in result["answer"]
print("ok: a create_agent agent runs inside a LangGraph workflow")
```

</details>

---

## 11. Which one to reach for

| | `create_agent` | Middleware | LangGraph `StateGraph` |
| --- | --- | --- | --- |
| Control flow | One model ↔ tools loop; the model decides | Same loop, hooks around model and tool calls | Any topology you build: branches, loops, parallel work, deterministic steps |
| State | `AgentState` + your fields via `state_schema` | Same `AgentState` | Your own state schema and reducers |
| Best for | A standard tool-calling agent | Cross-cutting concerns: call limits, retries, PII, summarisation, human-in-the-loop, dynamic prompts/tools | Routing, pipelines, evaluator loops, fan-out, several agents, mixing deterministic and agentic steps |
| Where you customise | `model`, `tools`, `system_prompt`, `response_format`, `state_schema`, `checkpointer` | `middleware=[...]` on `create_agent` | Nodes, edges, routing functions, checkpointer, interrupts |
| Learning path | This tutorial | [Middleware](/langchain/12-middleware/) | [LangGraph course](/langgraph/00-course-map/) |

Decision rules:

- **Start with `create_agent`.** It covers the common case, and you can inspect its graph.
- **Add middleware** for cross-cutting behaviour without changing the loop.
- **Drop to LangGraph** when the topology is more than one loop, when the code must choose the next step, or when you need custom state, fan-out, or multiple agents.
- **Compose both** when only part of the task is agentic — sections 9 and 10 are that pattern.

---

## 12. What to take away

- **An agent is a compiled graph.** `create_agent` returns a `CompiledStateGraph` with `model` and `tools` nodes and a conditional edge between them.
- **Pass a model instance.** `create_agent` cannot infer a provider for an OpenAI-compatible endpoint, and there is no `model_provider` argument to fix it.
- **The messages are the whole loop.** Read `result["messages"]` to see exactly what happened.
- **One turn can make several tool calls,** and they run in parallel.
- **`AgentState` is a TypedDict** you extend with `state_schema`; `system_prompt` is a string — use `dynamic_prompt` middleware for a state-dependent prompt.
- **`create_agent` cannot express arbitrary control flow.** Deterministic routing, pipelines, fan-out, and multi-agent graphs are LangGraph `StateGraph` territory.
- **The agent can be a node.** Put `create_agent` inside a `StateGraph` to mix deterministic steps with an agentic step.

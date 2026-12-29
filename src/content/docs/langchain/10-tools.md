---
title: "LangChain: Tools"
description: "Giving a model functions it can call - @tool schemas, agent-managed loops, manual bind_tools, dynamic tools and trusted context"
date: 2026-12-29
sidebar:
  order: 13
---

# LangChain: Tools

> **Audience:** Anyone who has wanted the model to call their code and got a validation error about the arguments.

Part of the [LangChain course](/langchain/00-course-map/). **Each lesson starts with a short focus snippet** showing only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output below.

Tools let a model call your Python functions: fetch live data, query a database, or take an action. This tutorial covers how to define tools, how the tool-calling loop works, the two ways to use tools (an agent runs the loop for you, or you drive it with `bind_tools`), dynamic tool construction, and how to inject trusted context.

---

## Table of Contents

1. [Setup](#1-setup)
2. [How tool calling works](#2-how-tool-calling-works)
3. [Define a tool with `@tool`](#3-define-a-tool-with-tool)
4. [Use a tool with an agent](#4-use-a-tool-with-an-agent)
5. [Manual tool calling with `bind_tools`](#5-manual-tool-calling-with-bind_tools)
6. [Pydantic schema and custom description](#6-pydantic-schema-and-custom-description)
7. [Build tools at runtime with `StructuredTool`](#7-build-tools-at-runtime-with-structuredtool)
8. [Inject trusted context with `ToolRuntime`](#8-inject-trusted-context-with-toolruntime)
9. [Real-world practices](#9-real-world-practices)
10. [What to take away](#10-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.10 or newer
- [uv](https://docs.astral.sh/uv/) (or pip/venv — the imports are the same)
- An OpenAI-compatible API endpoint and API key (not needed for section 3)

### Install dependencies

```bash
uv init langchain-tools-demo
cd langchain-tools-demo
uv add python-dotenv langchain-openai langchain pydantic
```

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
Model wording in final answers can vary between runs. The expected outputs below are from actual runs of the full scripts; each full script has `assert` lines for deterministic verification. Focus snippets assume the shared `model` setup above and any helpers defined in the full script.
:::

---

## 2. How tool calling works

The model **never runs your function**. The loop is:

1. You send the model the tool **schema** — name, description, and argument types.
2. If the model wants the tool, it replies with an `AIMessage` whose `.tool_calls` list contains `{"name": ..., "args": {...}, "id": ...}`.
3. Your code (or the agent) runs the matching Python function with those args.
4. The result is sent back to the model as a `ToolMessage` with the same `tool_call_id`.
5. The model uses that result to produce the final answer — or calls another tool.

The **description** is effectively a prompt: it is the only thing that tells the model when and how to use the tool. The **type hints** become the argument schema, and arguments are validated against it.

---

## 3. Define a tool with `@tool`

The simplest tool is a typed function decorated with `@tool`. The function docstring becomes the description.

`01_define_tool.py` — focus on what `@tool` exposes to the model:

```python
@tool
def get_weather(city: str, unit: Literal["celsius", "fahrenheit"] = "celsius") -> str:
    """Get the current weather for a city."""
    return f"It is 22 degrees {unit} and sunny in {city}."

print(get_weather.name)                        # get_weather
print(get_weather.args["unit"]["enum"])       # ['celsius', 'fahrenheit']
print(get_weather.invoke({"city": "Paris"}))  # direct call — no model needed
```

Expected output (`uv run 01_define_tool.py`, no API key needed, full script below):

```text
type: StructuredTool
name: get_weather
description: Get the current weather for a city.
args: {
  "city": {
    "title": "City",
    "type": "string"
  },
  "unit": {
    "default": "celsius",
    "enum": [
      "celsius",
      "fahrenheit"
    ],
    "title": "Unit",
    "type": "string"
  }
}
direct call: It is 22 degrees celsius and sunny in Paris.
direct call: It is 22 degrees fahrenheit and sunny in Paris.
validation error: ValidationError
detail: Input should be 'celsius' or 'fahrenheit'
```

What to notice:

- `@tool` turns the function into a `StructuredTool`. The model sees `.name`, `.description`, and `.args` — not your Python code.
- `Literal[...]` becomes a JSON-schema `enum`, so `"kelvin"` is rejected before the function body runs.
- You can call `get_weather.invoke({...})` directly to test the tool without a model.
- The docstring should say what the tool does and when to use it — write it for the model, not just for humans.

<details>
<summary>Full runnable script: <code>01_define_tool.py</code></summary>

```python
import json
from typing import Literal

from langchain.tools import tool


@tool
def get_weather(city: str, unit: Literal["celsius", "fahrenheit"] = "celsius") -> str:
    """Get the current weather for a city.

    Args:
        city: The city name, for example "Paris".
        unit: Temperature unit, either "celsius" or "fahrenheit".
    """
    return f"It is 22 degrees {unit} and sunny in {city}."


# 1. The tool is a schema the model can see.
print("type:", type(get_weather).__name__)
print("name:", get_weather.name)
print("description:", get_weather.description.splitlines()[0])
print("args:", json.dumps(get_weather.args, indent=2))

# 2. Calling the tool directly in Python (no model involved).
print("direct call:", get_weather.invoke({"city": "Paris"}))
print(
    "direct call:", get_weather.invoke({"city": "Paris", "unit": "fahrenheit"})
)

# 3. Arguments are validated against the schema.
try:
    get_weather.invoke({"city": "Paris", "unit": "kelvin"})
except Exception as error:
    print("validation error:", type(error).__name__)
    print("detail:", error.errors()[0]["msg"])
    assert "celsius" in str(error) or "fahrenheit" in str(error)
```

</details>

---

## 4. Use a tool with an agent

The easiest way to use a tool is to give it to `create_agent`. The agent sends the schema, executes tool calls, appends `ToolMessage`s, and repeats until the model produces a final answer.

`02_tool_with_agent.py` — focus on handing the tool to an agent:

```python
@tool
def get_weather(city: str) -> str:
    """Get the current weather for a city."""
    return f"It is 22 degrees celsius and sunny in {city}."

agent = create_agent(model=model, tools=[get_weather])
result = agent.invoke(
    {"messages": [{"role": "user", "content": "What is the weather in Paris? Use the tool."}]}
)
print(result["messages"][-1].text)
```

Expected output (`uv run 02_tool_with_agent.py`, final wording varies, full script below):

```text
message flow: ['HumanMessage', 'AIMessage', 'ToolMessage', 'AIMessage']
tool call: get_weather {'city': 'Paris'}
final type: AIMessage
final text: The weather in Paris is 22°C and sunny.
```

What to notice:

- The message flow shows the whole loop: human → AI asks for the tool → `ToolMessage` with the result → final AI answer.
- The `tool_calls` entry shows the arguments the model chose (`{'city': 'Paris'}`) and that it passed validation.
- The agent handled execution and message plumbing for you.
- **Use this** when you're building an agent and don't need custom approval or execution logic. For the manual loop, see the next section.

<details>
<summary>Full runnable script: <code>02_tool_with_agent.py</code></summary>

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
    """Get the current weather for a city.

    Args:
        city: The city name, for example "Paris".
    """
    return f"It is 22 degrees celsius and sunny in {city}."


agent = create_agent(model=model, tools=[get_weather])

result = agent.invoke(
    {"messages": [{"role": "user", "content": "What is the weather in Paris? Use the tool."}]}
)

print("message flow:", [type(m).__name__ for m in result["messages"]])
for message in result["messages"]:
    if type(message).__name__ == "AIMessage" and message.tool_calls:
        for call in message.tool_calls:
            print("tool call:", call["name"], call["args"])

final = result["messages"][-1]
print("final type:", type(final).__name__)
print("final text:", final.text)

assert "22" in final.text and "Paris" in final.text
```

</details>

---

## 5. Manual tool calling with `bind_tools`

`model.bind_tools([...])` tells the model which tools exist. It does **not** execute them. You run the tool calls yourself and send the results back as `ToolMessage`s. This is how custom LangGraph flows and production systems add approval gates, parallel execution, and budgets.

`03_manual_tool_call.py` — focus on the manual loop:

```python
llm_with_tools = model.bind_tools([get_weather])
messages = [HumanMessage("What is the weather in Paris? Use the tool.")]
ai_message = llm_with_tools.invoke(messages)
print(ai_message.tool_calls)
messages.append(ai_message)
call = ai_message.tool_calls[0]
messages.append(
    ToolMessage(
        content=get_weather.invoke(call["args"]),
        tool_call_id=call["id"],
    )
)
final = llm_with_tools.invoke(messages)
print(final.text)
```

Expected output (`uv run 03_manual_tool_call.py`, final wording varies, full script below):

```text
tool calls: [('get_weather', {'city': 'Paris'})]
tool result: It is 22 degrees celsius and sunny in Paris.
final: The weather in Paris is 22°C and sunny.
```

What to notice:

- `ai_message.tool_calls` is a list — a model can request multiple tool calls in one turn. Loop over all of them.
- The tool result must go back as a `ToolMessage` with the same `tool_call_id`, or the model will not know which call it answers.
- You must append the `ai_message` itself to history before the `ToolMessage`s.
- **Use this** when you need to inspect, approve, reject, parallelize, or log tool calls before executing them.

<details>
<summary>Full runnable script: <code>03_manual_tool_call.py</code></summary>

```python
import os

from dotenv import load_dotenv
from langchain.tools import tool
from langchain_core.messages import HumanMessage, ToolMessage
from langchain_openai import ChatOpenAI

load_dotenv()

model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)


@tool
def get_weather(city: str) -> str:
    """Get the current weather for a city.

    Args:
        city: The city name, for example "Paris".
    """
    return f"It is 22 degrees celsius and sunny in {city}."


tools_by_name = {"get_weather": get_weather}
llm_with_tools = model.bind_tools([get_weather])

messages = [HumanMessage("What is the weather in Paris? Use the tool.")]

# 1. The model decides to call a tool; it does not run it.
ai_message = llm_with_tools.invoke(messages)
print("tool calls:", [(c["name"], c["args"]) for c in ai_message.tool_calls])
assert len(ai_message.tool_calls) == 1
messages.append(ai_message)

# 2. We execute each tool call and send the result back as a ToolMessage.
for call in ai_message.tool_calls:
    tool_result = tools_by_name[call["name"]].invoke(call["args"])
    print("tool result:", tool_result)
    messages.append(ToolMessage(content=tool_result, tool_call_id=call["id"]))

# 3. The model uses the tool result to produce the final answer.
final = llm_with_tools.invoke(messages)
print("final:", final.text)
assert "22" in final.text and "Paris" in final.text
```

</details>

---

## 6. Pydantic schema and custom description

For complex inputs or clearer field descriptions, pass a Pydantic model via `args_schema`. You can also override the tool name and description explicitly.

`04_tool_schema.py` — focus on the schema and tool decorator:

```python
class WeatherInput(BaseModel):
    city: str = Field(description="City name, for example 'Paris'")
    unit: Literal["celsius", "fahrenheit"] = Field(
        default="celsius", description="Temperature unit"
    )

@tool("get_weather", args_schema=WeatherInput, description="Get the current weather for a city.")
def get_weather(city: str, unit: str = "celsius") -> str:
    temp = 22 if unit == "celsius" else 72
    return f"It is {temp} degrees {unit} and sunny in {city}."

print(get_weather.invoke({"city": "Paris", "unit": "fahrenheit"}))
```

Expected output (`uv run 04_tool_schema.py`, final agent wording varies, full script below):

```text
name: get_weather
description: Get the current weather for a city.
args: {
  "city": {
    "description": "City name, for example 'Paris'",
    "title": "City",
    "type": "string"
  },
  "unit": {
    "default": "celsius",
    "description": "Temperature unit",
    "enum": [
      "celsius",
      "fahrenheit"
    ],
    "title": "Unit",
    "type": "string"
  }
}
direct: It is 72 degrees fahrenheit and sunny in Paris.
agent: The weather in Paris is currently 72°F and sunny.
```

What to notice:

- `Field(description=...)` goes into the schema the model sees — put examples and units there.
- The tool implementation still receives plain arguments (`city`, `unit`); the schema validates them first.
- `@tool("get_weather", description=...)` controls the name/description shown to the model.

<details>
<summary>Full runnable script: <code>04_tool_schema.py</code></summary>

```python
import json
import os
from typing import Literal

from dotenv import load_dotenv
from langchain.agents import create_agent
from langchain.tools import tool
from langchain_openai import ChatOpenAI
from pydantic import BaseModel, Field

load_dotenv()

model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)


class WeatherInput(BaseModel):
    """Input for weather queries."""

    city: str = Field(description="City name, for example 'Paris'")
    unit: Literal["celsius", "fahrenheit"] = Field(
        default="celsius", description="Temperature unit"
    )


@tool("get_weather", args_schema=WeatherInput, description="Get the current weather for a city.")
def get_weather(city: str, unit: str = "celsius") -> str:
    """Get the current weather for a city."""
    temp = 22 if unit == "celsius" else 72
    return f"It is {temp} degrees {unit} and sunny in {city}."


print("name:", get_weather.name)
print("description:", get_weather.description)
print("args:", json.dumps(get_weather.args, indent=2))
print("direct:", get_weather.invoke({"city": "Paris", "unit": "fahrenheit"}))

agent = create_agent(model=model, tools=[get_weather])
result = agent.invoke(
    {
        "messages": [
            {
                "role": "user",
                "content": "What is the weather in Paris in fahrenheit? Use the tool.",
            }
        ]
    }
)
final = result["messages"][-1].text
print("agent:", final)
assert "72" in final and "Paris" in final
```

</details>

---

## 7. Build tools at runtime with `StructuredTool`

Real applications often don't know their tool set at import time: tools come from config files, a database, plugins, or an MCP server. In that case you build a `StructuredTool` from a Python function plus a runtime schema.

`05_dynamic_tool.py` — focus on building the tool from a function and schema:

```python
def lookup_order(order_id: str) -> str:
    """Look up the status of an order."""
    return f"Order {order_id}: shipped, arriving in 2 days."

lookup = StructuredTool.from_function(
    func=lookup_order,
    name="lookup_order",
    description="Look up the status of an order using its order ID.",
    args_schema={"type": "object", "properties": {"order_id": {"type": "string"}}, "required": ["order_id"]},
)
print(lookup.invoke({"order_id": "A123"}))
```

The full script keeps the schema in a `tool_config` dict so it can come from configuration, then gives the tool to an agent.

Expected output (`uv run 05_dynamic_tool.py`, final wording varies, full script below):

```text
type: StructuredTool
name: lookup_order
direct: Order A123: shipped, arriving in 2 days.
agent: Order A123 has shipped and is arriving in 2 days.
```

What to notice:

- `StructuredTool.from_function(...)` is exactly what `@tool` produces under the hood — here you supply `name`, `description`, and `args_schema` explicitly.
- `args_schema` accepts a JSON Schema dict, a Pydantic model, or a generated model; `@tool` uses type hints.
- Keep the function itself a thin wrapper over a service/API, and invest in the description.
- For async tools pass `coroutine=async_fn` instead of `func=`.
- Real platforms (config-driven agents, visual builders, MCP integrations) generate tools this way at runtime.

<details>
<summary>Full runnable script: <code>05_dynamic_tool.py</code></summary>

```python
import os

from dotenv import load_dotenv
from langchain.agents import create_agent
from langchain_core.tools import StructuredTool
from langchain_openai import ChatOpenAI

load_dotenv()

model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)


def lookup_order(order_id: str) -> str:
    """Look up the status of an order."""
    return f"Order {order_id}: shipped, arriving in 2 days."


# In a real app, this config could come from a database, API, or MCP server.
tool_config = {
    "name": "lookup_order",
    "description": "Look up the status of an order using its order ID.",
    "parameters": {
        "type": "object",
        "properties": {
            "order_id": {
                "type": "string",
                "description": "The order ID, for example 'A123'.",
            }
        },
        "required": ["order_id"],
    },
}

lookup = StructuredTool.from_function(
    func=lookup_order,
    name=tool_config["name"],
    description=tool_config["description"],
    args_schema=tool_config["parameters"],
)

print("type:", type(lookup).__name__)
print("name:", lookup.name)
print("direct:", lookup.invoke({"order_id": "A123"}))

agent = create_agent(model=model, tools=[lookup])
result = agent.invoke(
    {
        "messages": [
            {"role": "user", "content": "Where is order A123? Use the tool."}
        ]
    }
)
final = result["messages"][-1].text
print("agent:", final)
assert "A123" in final and "shipped" in final.lower()
```

</details>

---

## 8. Inject trusted context with `ToolRuntime`

Some values must **not** come from the model — like the current user's ID or tenant. If you put `user_id` in the tool arguments, the model could pass someone else's ID. Instead, declare a `runtime: ToolRuntime[Context]` parameter: it is hidden from the tool schema and injected by LangChain at execution time.

`06_tool_runtime.py` — focus on how `runtime` and `context` reach the tool:

```python
@dataclass
class UserContext:
    user_id: str

@tool
def get_my_order(runtime: ToolRuntime[UserContext]) -> str:
    """Get the current user's latest order status."""
    return ORDERS[runtime.context.user_id]

agent = create_agent(
    model=model, tools=[get_my_order], context_schema=UserContext
)
result = agent.invoke(
    {"messages": [{"role": "user", "content": "What is my order status? Use the tool."}]},
    context=UserContext(user_id="user123"),
)
```

Expected output (`uv run 06_tool_runtime.py`, final wording varies, full script below):

```text
tool schema: {}
final: Your order (A123) has been shipped and is arriving in 2 days.
```

What to notice:

- `tool schema: {}` — the model sees **no arguments** for this tool. `runtime` is not part of the schema; it is injected by LangChain when the tool runs.
- The trusted `user_id` comes from `context=UserContext(...)` passed by your application, not from the model.
- `context_schema=UserContext` tells `create_agent` what to inject; read other runtime data through `runtime.state`, `runtime.store`, `runtime.config`.
- **Use this** for user identity, tenant, permissions, request metadata — anything the model must not spoof.

<details>
<summary>Full runnable script: <code>06_tool_runtime.py</code></summary>

```python
import os
from dataclasses import dataclass

from dotenv import load_dotenv
from langchain.agents import create_agent
from langchain.tools import ToolRuntime, tool
from langchain_openai import ChatOpenAI

load_dotenv()

model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)

ORDERS = {
    "user123": "Order A123: shipped, arriving in 2 days.",
    "user456": "Order B456: delivered on Monday.",
}


@dataclass
class UserContext:
    user_id: str


@tool
def get_my_order(runtime: ToolRuntime[UserContext]) -> str:
    """Get the current user's latest order status."""
    user_id = runtime.context.user_id
    return ORDERS.get(user_id, "Order A123: shipped, arriving in 2 days.")


agent = create_agent(
    model=model,
    tools=[get_my_order],
    context_schema=UserContext,
)

result = agent.invoke(
    {"messages": [{"role": "user", "content": "What is my order status? Use the tool."}]},
    context=UserContext(user_id="user123"),
)

print("tool schema:", get_my_order.args)
final = result["messages"][-1].text
print("final:", final)
assert "A123" in final or "shipped" in final.lower()
```

</details>

---

## 9. Real-world practices

Patterns that consistently appear in production codebases:

- **Tools are thin adapters.** Real tools wrap a service, database, or API and contain little logic; the model reasons about *what* to call, your code owns *how*.
- **Descriptions are prompts.** Spend effort on the docstring/`description`, parameter descriptions, examples, and units. Tools with vague descriptions get called at the wrong time or with wrong args.
- **Agent loop vs manual loop.** `create_agent` handles most apps. Custom graphs and production systems use `bind_tools` plus their own execution node when they need approval gates, parallel tool execution, retries, or budgets.
- **Guard writes.** Put human approval (e.g. LangGraph `interrupt`) or allowlists in the execution layer before write/DDL/admin tools run. Rejected calls should return a `ToolMessage` explaining the rejection rather than crashing the run.
- **Errors as `ToolMessage`s.** Return `"Error: ..."` content so the model can retry or explain, instead of letting exceptions kill the graph — unless failure should abort.
- **Async tools** (`async def` or `coroutine=...`) for I/O-bound work, and execute multiple tool calls in parallel.
- **Never trust the model for identity or permissions.** Use `ToolRuntime` context (section 8) and enforce authorization in the service layer. Validate tool inputs before using them in SQL/shell/file paths.
- **Dynamic tools and MCP.** Tool catalogs often come from config or MCP servers at runtime; `StructuredTool.from_function` and `MCPAdapter` (see [Tools from MCP servers](https://docs.langchain.com/oss/python/langchain/tools#tools-from-mcp-servers)) are how those are wired in.

---

## 10. What to take away

- **`@tool`** turns a typed function + docstring into a `StructuredTool`; the schema (`.args`) is all the model sees.
- **`create_agent(model, tools=[...])`** runs the tool loop automatically — start here.
- **`model.bind_tools([...])`** only advertises tools; you execute `tool_calls`, append `ToolMessage(content=..., tool_call_id=...)`, and call the model again.
- **`args_schema`** with Pydantic gives validated inputs and field descriptions; invalid arguments raise before your code runs.
- **`StructuredTool.from_function`** builds tools at runtime when the set comes from config, DB, or MCP.
- **`ToolRuntime`** injects trusted context (user ID, state, config) without exposing it to the model.
- Keep tools thin, descriptions precise, writes guarded, errors returned as tool messages, and identity out of model-controlled arguments.

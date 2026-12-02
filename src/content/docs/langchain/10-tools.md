---
title: "LangChain: Tools"
description: Handing the model a function - the schema it sees, how failures are handled, and how a tool reaches the state
date: 2026-12-02
sidebar:
  order: 13
---

# LangChain: Tools

> **Audience:** Anyone who has wanted the model to call their code and got a validation error about the arguments.

Three scripts in `course/10_tools/`.

---

## Table of Contents

1. [The tool is a schema](#1-the-tool-is-a-schema)
2. [When a tool fails](#2-when-a-tool-fails)
3. [ToolRuntime](#3-toolruntime)
4. [Updating the state from a tool](#4-updating-the-state-from-a-tool)

---

## 1. The tool is a schema

```python
from langchain.tools import tool


@tool
def get_weather(city: str, unit: str = "celsius") -> str:
    """Get the current weather for a city.

    Args:
        city: The name of the city, for example "Paris".
        unit: Either "celsius" or "fahrenheit".
    """
    return f"It is 22 degrees {unit} and sunny in {city}."
```

```
  type -> StructuredTool
  name -> get_weather
  description -> Get the current weather for a city.
```

The model never sees your function. It sees this:

```python
print(json.dumps(get_weather.args, indent=2))
```

```
{
  "city": {
    "title": "City",
    "type": "string"
  },
  "unit": {
    "default": "celsius",
    "title": "Unit",
    "type": "string"
  }
}
```

Your type hints became the JSON schema. **The type hints are not decoration** - they are the contract the model has to satisfy.

### The docstring is the prompt

```
  bad description -> Do the thing.
  bad schema     -> {"query": {"title": "Query", "type": "string"}}
```

A bad description is a bug. The docstring is the only thing that tells the model what the tool does and when to use it.

Two rules that make a difference in practice:

1. **Say when to use it, not just what it does.** "Look up the status of a customer order" beats "Get order status" - the second one could be a database query, an API call, or a guess.
2. **Describe the arguments.** "The name of the city, for example 'Paris'" gives the model a format to copy.

### Calling it directly

```python
get_weather.invoke({"city": "Paris"})
```

```
   It is 22 degrees celsius and sunny in Paris.
```

Arguments are validated:

```
  ValidationError
   1 validation error for get_weather
  'unit' is not one of ['celsius', 'fahrenheit']
```

Which means the model gets a clear message when it picks something you did not allow, and you find out before it reaches your business logic.

---

## 2. When a tool fails

By default the exception is **not** caught. It propagates out of the agent and ends the run:

```
   ToolException
   the service is down
```

### `handle_tool_error` turns it into a message

`handle_tool_error` is a field on the tool, not a method. You set it with `model_copy`:

```python
def explain(error: ToolException) -> str:
    return f"The lookup failed: {error}. Try a different phrasing."

forgiving = flaky_service.model_copy(update={"handle_tool_error": explain})
```

```
   The lookup failed: the service is down. Try a different phrasing.
```

The model now gets a message it can react to, and the run continues.

The handler can be a callable, a string, or `None`. It sees every `ToolException` unless you narrow it down in the handler itself:

```python
def explain(error: ToolException) -> str:
    if isinstance(error, RateLimitError):
        return "The service is busy. Wait a moment and try again."
    raise error
```

### The other way: return an error string

```python
@tool
def polite_lookup(query: str) -> str:
    """Look something up, and report failure as text."""
    if not query:
        return "Error: you must give me something to look up."
    return f"Found something about {query}."
```

```
   Found something about weather.
   Error: you must give me something to look up.
```

Simpler, and the model handles it well. But you lose the distinction between a failure and an answer - which matters if you are counting failures, or if the failure needs a retry.

**Pick one and be consistent.** A codebase where half the tools raise and half return error strings is a codebase where you cannot tell what is going to happen.

---

## 3. ToolRuntime

A tool can ask for a `ToolRuntime` and get:

| | |
| --- | --- |
| `runtime.state` | the agent's state |
| `runtime.config` | the `RunnableConfig` for this call |
| `runtime.tool_call_id` | the id of the call being answered |
| `runtime.context` | your own context object |
| `runtime.store` | the long-term store, if there is one |

```python
@tool
def who_am_i(runtime: ToolRuntime) -> str:
    """Look up who the current user is."""
    print("  runtime.state keys   ->", sorted(runtime.state.keys()))
    print("  runtime.config keys  ->", sorted(runtime.config.keys()))
    print("  runtime.tool_call_id ->", runtime.tool_call_id)
    return f"You are {runtime.state.get('user_name', 'unknown')}"
```

In a real agent run:

```
  runtime.state keys   -> ['memories', 'messages', 'user_name']
  runtime.config keys  -> ['callbacks', 'configurable', 'metadata', 'recursion_limit', 'tags']
  runtime.tool_call_id -> call_01a2335c249c7116b899419d
```

**The runtime is a parameter, not a global.** The tool never reaches for a global. It asks for the runtime as an argument, and the harness passes it in. That is what makes the same tool work in an agent, in a chain, and in a test.

### The state has to be declared

```python
class UserState(AgentState):
    user_name: str
    memories: list[str]
```

A `state_schema` is a **TypedDict, not a plain dict**. Passing a dict gives you:

```
TypeError: unhashable type: 'dict'
```

---

## 4. Updating the state from a tool

This one caught me out, so it is worth being precise.

### Mutating the state in place does not work

```python
@tool
def remember_directly(fact: str, runtime: ToolRuntime) -> str:
    """Remember a fact by mutating the state in place."""
    runtime.state["memories"] = runtime.state.get("memories", []) + [fact]
    return f"Remembered: {fact}"
```

The tool ran, and reported success:

```
  the tool ran: Remembered: User prefers window seats (when booking flights).
  final memories -> []
```

**The state is still empty.** The tool mutated its own copy of the state. The graph never saw it.

### Returning a Command does work

```python
from langchain_core.messages import ToolMessage
from langgraph.types import Command


@tool
def remember(fact: str, runtime: ToolRuntime) -> Command:
    """Remember a fact, and write it back to the agent's state."""
    return Command(
        update={
            "messages": [
                ToolMessage(content=f"Remembered: {fact}", tool_call_id=runtime.tool_call_id)
            ],
            "memories": runtime.state.get("memories", []) + [fact],
        }
    )
```

```
  final memories -> ['x']
```

Two things are required, and the second one is easy to miss.

**The `ToolMessage` is mandatory.** The model asked a question - a tool call - and it expects an answer with the same id. Without it:

```
ValueError: Expected to have a matching ToolMessage in Command.update for tool 'command_update', got: []. Every tool call in the message history MUST have a corresponding ToolMessage.
```

**`Command` is how a tool changes the graph's state.** It is the same mechanism the multi-agent handoff pattern uses - see [multi-agent patterns](/langchain/13-multi-agent/).

---

## What to take away

- **The tool is a schema.** Your type hints become the contract the model has to satisfy.
- **The docstring is the prompt.** Say when to use the tool, and describe the arguments.
- **`handle_tool_error` is a field**, set with `model_copy`. It turns a crash into a message the model can react to.
- **`ToolRuntime` is a parameter**, not a global.
- **To change the state, return a `Command`** - with a matching `ToolMessage`. Mutating `runtime.state` in place does nothing.

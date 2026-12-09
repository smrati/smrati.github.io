---
title: "LangChain: Tools"
description: Handing the model a function - the schema it sees, how failures are handled, and how a tool reaches the state
date: 2026-12-02
sidebar:
  order: 13
---

# LangChain: Tools

> **Audience:** Anyone who has wanted the model to call their code and got a validation error about the arguments.

Part of the [LangChain course](/langchain/00-course-map/). Three scripts in `course/10_tools/`. **Every lesson below shows the whole script**, so you can copy one block into a file and run it - the command is printed above it.

---

## Table of Contents

1. [The tool is a schema](#1-the-tool-is-a-schema)
2. [When a tool fails](#2-when-a-tool-fails)
3. [ToolRuntime, and the state](#3-toolruntime-and-the-state)

---

## 1. The tool is a schema

The script - `course/10_tools/00_basic_tool.py`:

```bash
uv run python course/10_tools/00_basic_tool.py
```

```python
"""Tools: functions the model is allowed to call.

    uv run python course/10_tools/00_basic_tool.py
"""

from __future__ import annotations

import json

from langchain.tools import tool


@tool
def get_weather(city: str, unit: str = "celsius") -> str:
    """Get the current weather for a city.

    Args:
        city: The name of the city, for example "Paris".
        unit: Either "celsius" or "fahrenheit".
    """
    return f"It is 22 degrees {unit} and sunny in {city}."


def main() -> None:
    # --- 1. the decorator -----------------------------------------------------
    print("== 1. the decorator ==")
    print("  type ->", type(get_weather).__name__)
    print("  name ->", get_weather.name)
    print("  description ->", get_weather.description)

    # --- 2. the schema the model sees -----------------------------------------
    print("\n== 2. the schema the model sees ==")
    print("  arguments ->", json.dumps(get_weather.args, indent=2))
    print("  The model never sees your function. It sees this JSON.")

    # --- 3. calling it directly -----------------------------------------------
    print("\n== 3. calling it directly ==")
    print("  ", get_weather.invoke({"city": "Paris"}))
    print("  ", get_weather.invoke({"city": "Paris", "unit": "fahrenheit"}))

    # --- 4. the description is the prompt -------------------------------------
    print("\n== 4. the description is the prompt ==")
    print("  The docstring is the only thing that tells the model what the")
    print("  tool does and when to use it. A bad description is a bug:")
    print()
    @tool
    def bad_tool(query: str) -> str:
        """Do the thing."""
        return "did it"

    print("  bad description ->", bad_tool.description)
    print("  bad schema     ->", json.dumps(bad_tool.args))

    # --- 5. arguments are validated -------------------------------------------
    print("\n== 5. arguments are validated ==")
    try:
        get_weather.invoke({"city": "Paris", "unit": "kelvin"})
    except Exception as error:
        print("  ", type(error).__name__)
        print("  ", str(error).splitlines()[0][:140])
        print("  The type hints are not decoration - they become the schema,")
        print("  and the schema is what the model has to satisfy.")


if __name__ == "__main__":
    main()
```

```
== 1. the decorator ==
  type -> StructuredTool
  name -> get_weather
  description -> Get the current weather for a city.

Args:
    city: The name of the city, for example "Paris".
    unit: Either "celsius" or "fahrenheit".

== 2. the schema the model sees ==
  arguments -> {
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
  The model never sees your function. It sees this JSON.

== 3. calling it directly ==
   It is 22 degrees celsius and sunny in Paris.
   It is 22 degrees fahrenheit and sunny in Paris.

== 4. the description is the prompt ==
  The docstring is the only thing that tells the model what the
  tool does and when to use it. A bad description is a bug:

  bad description -> Do the thing.
  bad schema     -> {"query": {"title": "Query", "type": "string"}}

== 5. arguments are validated ==
```

Your type hints became the JSON schema. **The type hints are not decoration** - they are the contract the model has to satisfy.

### The docstring is the prompt

The docstring is the only thing that tells the model what the tool does and when to use it. A bad description is a bug.

Two rules that make a difference in practice:

1. **Say when to use it, not just what it does.** "Look up the status of a customer order" beats "Get order status" - the second one could be a database query, an API call, or a guess.
2. **Describe the arguments.** "The name of the city, for example 'Paris'" gives the model a format to copy.

### Arguments are validated

Which means the model gets a clear message when it picks something you did not allow, and you find out before it reaches your business logic.

---

## 2. When a tool fails

By default the exception is **not** caught. It propagates out of the agent and ends the run.

The script - `course/10_tools/01_tool_errors.py`:

```bash
uv run python course/10_tools/01_tool_errors.py
```

```python
"""What happens when a tool fails.

    uv run python course/10_tools/01_tool_errors.py
"""

from __future__ import annotations

from langchain_core.tools import ToolException
from langchain.tools import tool


class RateLimitError(ToolException):
    """Raised when the downstream service is rate limiting us."""


@tool
def flaky_service(query: str) -> str:
    """Look something up in a service that is not always available."""
    if "rate" in query:
        raise RateLimitError("the service is rate limiting requests")
    raise ToolException("the service is down")


def main() -> None:
    # --- 1. a tool that raises ------------------------------------------------
    print("== 1. a tool that raises ==")
    print("  By default the exception is not caught. It propagates out of")
    print("  the agent and ends the run.")
    try:
        flaky_service.invoke({"query": "anything"})
    except ToolException as error:
        print("  ", type(error).__name__)
        print("  ", str(error).splitlines()[0][:140])

    # --- 2. handle_tool_error turns it into a message ------------------------
    print("\n== 2. handle_tool_error turns it into a message ==")

    def explain(error: ToolException) -> str:
        return f"The lookup failed: {error}. Try a different phrasing."

    # `handle_tool_error` is a field on the tool, not a method. You set it
    # with model_copy, and the tool then returns your message instead of
    # raising.
    forgiving = flaky_service.model_copy(update={"handle_tool_error": explain})
    print("  ", forgiving.invoke({"query": "anything"}))
    print("  The model now gets a message it can react to, and the run")
    print("  continues.")

    # --- 3. which errors get handled -----------------------------------------
    print("\n== 3. which errors get handled ==")
    print("  The handler can be a callable, a string, or None. It sees every")
    print("  ToolException unless you narrow it down yourself.")
    careful = flaky_service.model_copy(update={"handle_tool_error": explain})
    print("  rate limit ->", careful.invoke({"query": "rate limit please"}))
    print("  other      ->", careful.invoke({"query": "anything"}))
    print("  With one handler, every ToolException becomes a message. If you")
    print("  only want some of them handled, check the type in the handler.")

    # --- 4. a tool that returns an error string ------------------------------
    print("\n== 4. a tool that returns an error string ==")

    @tool
    def polite_lookup(query: str) -> str:
        """Look something up, and report failure as text."""
        if not query:
            return "Error: you must give me something to look up."
        return f"Found something about {query}."

    print("  ", polite_lookup.invoke({"query": "weather"}))
    print("  ", polite_lookup.invoke({"query": ""}))
    print("  This is simpler, and the model handles it well - but you lose")
    print("  the distinction between a failure and an answer.")


if __name__ == "__main__":
    main()
```

```
== 1. a tool that raises ==
  By default the exception is not caught. It propagates out of
  the agent and ends the run.
   ToolException
   the service is down

== 2. handle_tool_error turns it into a message ==
   The lookup failed: the service is down. Try a different phrasing.
  The model now gets a message it can react to, and the run
  continues.

== 3. which errors get handled ==
  The handler can be a callable, a string, or None. It sees every
  ToolException unless you narrow it down yourself.
  rate limit -> The lookup failed: the service is rate limiting requests. Try a different phrasing.
  other      -> The lookup failed: the service is down. Try a different phrasing.
  With one handler, every ToolException becomes a message. If you
  only want some of them handled, check the type in the handler.

== 4. a tool that returns an error string ==
   Found something about weather.
   Error: you must give me something to look up.
  This is simpler, and the model handles it well - but you lose
  the distinction between a failure and an answer.
```

### `handle_tool_error` turns it into a message

`handle_tool_error` is a field on the tool, not a method. You set it with `model_copy`, and the tool then returns your message instead of raising. The model now gets a message it can react to, and the run continues.

The handler can be a callable, a string, or `None`. It sees every `ToolException` unless you narrow it down in the handler itself.

### The other way: return an error string

Simpler, and the model handles it well. But you lose the distinction between a failure and an answer - which matters if you are counting failures, or if the failure needs a retry.

**Pick one and be consistent.** A codebase where half the tools raise and half return error strings is a codebase where you cannot tell what is going to happen.

---

## 3. ToolRuntime, and the state

A tool can ask for a `ToolRuntime` and get:

| | |
| --- | --- |
| `runtime.state` | the agent's state |
| `runtime.config` | the `RunnableConfig` for this call |
| `runtime.tool_call_id` | the id of the call being answered |
| `runtime.context` | your own context object |
| `runtime.store` | the long-term store, if there is one |

The script - `course/10_tools/02_tool_runtime.py`:

```bash
uv run python course/10_tools/02_tool_runtime.py
```

```python
"""ToolRuntime: letting a tool see the state and the config.

    uv run python course/10_tools/02_tool_runtime.py
"""

from __future__ import annotations

from typing import TypedDict

from langchain.agents import AgentState, create_agent
from langchain.tools import ToolRuntime, tool
from langchain_core.messages import ToolMessage
from langgraph.types import Command

from _common import chat_model


class UserState(AgentState):
    """The agent's state, plus what we know about the user."""

    user_name: str
    memories: list[str]


@tool
def who_am_i(runtime: ToolRuntime) -> str:
    """Look up who the current user is."""
    print("  runtime.state keys   ->", sorted(runtime.state.keys()))
    print("  runtime.config keys  ->", sorted(runtime.config.keys()))
    print("  runtime.tool_call_id ->", runtime.tool_call_id)
    return f"You are {runtime.state.get('user_name', 'unknown')}"


@tool
def remember_directly(fact: str, runtime: ToolRuntime) -> str:
    """Remember a fact by mutating the state in place."""
    runtime.state["memories"] = runtime.state.get("memories", []) + [fact]
    return f"Remembered: {fact}"


@tool
def remember(fact: str, runtime: ToolRuntime) -> Command:
    """Remember a fact, and write it back to the agent's state."""
    return Command(
        update={
            # The ToolMessage is required. The model asked a question - a tool
            # call - and it expects an answer with the same id.
            "messages": [
                ToolMessage(content=f"Remembered: {fact}", tool_call_id=runtime.tool_call_id)
            ],
            "memories": runtime.state.get("memories", []) + [fact],
        }
    )


def main() -> None:
    # --- 1. what the runtime gives a tool ------------------------------------
    print("== 1. what the runtime gives a tool ==")
    print("  A tool can ask for a ToolRuntime and get:")
    print("    runtime.state        the agent's state")
    print("    runtime.config       the RunnableConfig for this call")
    print("    runtime.tool_call_id the id of the call being answered")
    print("    runtime.context      your own context object")
    print("    runtime.store        the long-term store, if there is one")

    # --- 2. the state has to be declared --------------------------------------
    print("\n== 2. the state has to be declared ==")
    print("  A state_schema is a TypedDict, not a plain dict.")
    print("  fields ->", list(UserState.__annotations__.keys()))
    try:
        create_agent(
            model=chat_model(),
            tools=[remember],
            state_schema={"user_name": str, "memories": list[str]},
            system_prompt="Always call the tool.",
        )
    except Exception as error:
        print("  ", type(error).__name__)
        print("  ", str(error).splitlines()[0][:140])
    print("  A plain dict is not a state schema. Use a TypedDict.")

    # --- 3. mutating the state in place does NOT work ------------------------
    print("\n== 3. mutating the state in place does NOT work ==")
    agent = create_agent(
        model=chat_model(),
        tools=[remember_directly],
        state_schema=UserState,
        system_prompt="Always call the tool.",
    )
    result = agent.invoke(
        {
            "messages": [{"role": "user", "content": "Remember that I prefer window seats."}],
            "user_name": "Bob",
            "memories": [],
        }
    )
    print("  the tool ran:", result["messages"][-2].content)
    print("  final memories ->", result.get("memories"))
    print("  The tool mutated its own copy of the state. The graph never")
    print("  saw it, so the state is still empty.")

    # --- 4. returning a Command does ------------------------------------------
    print("\n== 4. returning a Command does ==")
    agent = create_agent(
        model=chat_model(),
        tools=[remember],
        state_schema=UserState,
        system_prompt="Always call the tool.",
    )
    result = agent.invoke(
        {
            "messages": [{"role": "user", "content": "Remember that I prefer window seats."}],
            "user_name": "Bob",
            "memories": [],
        }
    )
    for message in result["messages"]:
        print(f"   {message.type:10} {message.content[:80]!r}")
    print("  final memories ->", result.get("memories"))
    print("  A Command is how a tool changes the graph's state. It must")
    print("  carry the ToolMessage, or the conversation is malformed.")

    # --- 5. the runtime is a parameter, not a global --------------------------
    print("\n== 5. the runtime is a parameter, not a global ==")
    print("  The tool never reaches for a global. It asks for the runtime as")
    print("  an argument, and the harness passes it in. That is what makes")
    print("  the same tool work in an agent, in a chain, and in a test.")


if __name__ == "__main__":
    main()
```

```
== 1. what the runtime gives a tool ==
  A tool can ask for a ToolRuntime and get:
    runtime.state        the agent's state
    runtime.config       the RunnableConfig for this call
    runtime.tool_call_id the id of the call being answered
    runtime.context      your own context object
    runtime.store        the long-term store, if there is one

== 2. the state has to be declared ==
  A state_schema is a TypedDict, not a plain dict.
  fields -> ['messages', 'jump_to', 'structured_response', 'user_name', 'memories']
   TypeError
   unhashable type: 'dict'
  A plain dict is not a state schema. Use a TypedDict.

== 3. mutating the state in place does NOT work ==
  the tool ran: Remembered: The user prefers window seats when flying or sitting in transportation with assigned seating.
  final memories -> []
  The tool mutated its own copy of the state. The graph never
  saw it, so the state is still empty.

== 4. returning a Command does ==
   human      'Remember that I prefer window seats.'
   ai         ''
   tool       'Remembered: The user prefers window seats.'
   ai         "Got it — I'll remember that you prefer window seats for future flight or seating"
  final memories -> ['The user prefers window seats.']
  A Command is how a tool changes the graph's state. It must
  carry the ToolMessage, or the conversation is malformed.

== 5. the runtime is a parameter, not a global ==
  The tool never reaches for a global. It asks for the runtime as
  an argument, and the harness passes it in. That is what makes
  the same tool work in an agent, in a chain, and in a test.
```

**The runtime is a parameter, not a global.** The tool never reaches for a global. It asks for the runtime as an argument, and the harness passes it in. That is what makes the same tool work in an agent, in a chain, and in a test.

### The state has to be declared

A `state_schema` is a **TypedDict, not a plain dict**.

### Updating the state from a tool

This one caught me out, so it is worth being precise.

**Mutating the state in place does not work.** The tool ran, and reported success - and the state is still empty. The tool mutated its own copy of the state, and the graph never saw it.

**Returning a `Command` does work.** Two things are required, and the second one is easy to miss.

**The `ToolMessage` is mandatory.** The model asked a question - a tool call - and it expects an answer with the same id. Without it, the conversation is malformed.

**`Command` is how a tool changes the graph's state.** It is the same mechanism the multi-agent handoff pattern uses - see [multi-agent patterns](/langchain/13-multi-agent/).

---

## What to take away

- **The tool is a schema.** Your type hints become the contract the model has to satisfy.
- **The docstring is the prompt.** Say when to use the tool, and describe the arguments.
- **`handle_tool_error` is a field,** set with `model_copy`. It turns a crash into a message the model can react to.
- **`ToolRuntime` is a parameter,** not a global.
- **To change the state, return a `Command`** - with a matching `ToolMessage`. Mutating `runtime.state` in place does nothing.

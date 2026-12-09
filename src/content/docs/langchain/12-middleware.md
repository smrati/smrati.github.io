---
title: "LangChain: Middleware"
description: The harness around the agent loop - the hooks, the middleware that ships with LangChain, and writing your own
date: 2026-12-02
sidebar:
  order: 15
---

# LangChain: Middleware

> **Audience:** Anyone who wants to control an agent without rewriting it.

Part of the [LangChain course](/langchain/00-course-map/). Three scripts in `course/12_middleware/`. **Every lesson below shows the whole script**, so you can copy one block into a file and run it - the command is printed above it.

Middleware is the answer to "how do I add a limit, a log, a retry or a guardrail to the loop without touching the loop".

---

## Table of Contents

1. [The hooks](#1-the-hooks)
2. [What ships with LangChain](#2-what-ships-with-langchain)
3. [Writing your own](#3-writing-your-own)

---

## 1. The hooks

Middleware is everything around the agent loop: the prompt, the tools, and anything that shapes the model's behaviour.

| Hook | When it fires |
| --- | --- |
| `before_agent` | once, before the loop starts |
| `before_model` | before every model call |
| `after_model` | after every model call |
| `after_agent` | once, after the loop ends |
| `wrap_model_call` | around the model call itself |
| `wrap_tool_call` | around a tool call |

`before_model` and `after_model` are the two you will use most.

The script - `course/12_middleware/00_hooks.py`:

```bash
uv run python course/12_middleware/00_hooks.py
```

```python
"""Middleware hooks: watching and changing the agent as it runs.

    uv run python course/12_middleware/00_hooks.py
"""

from __future__ import annotations

from langchain.agents import create_agent
from langchain.agents.middleware import after_model, before_model
from langchain.tools import tool

from _common import chat_model


@tool
def get_weather(city: str) -> str:
    """Get the current weather for a city."""
    return f"It is 22C and sunny in {city}."


@before_model
def count_before(state, runtime):
    """Runs before every model call."""
    print("   [before_model] messages in state ->", len(state["messages"]))
    return None


@after_model
def count_after(state, runtime):
    """Runs after every model call."""
    last = state["messages"][-1]
    calls = getattr(last, "tool_calls", [])
    print(f"   [after_model]  last message type -> {type(last).__name__}")
    print(f"   [after_model]  tool calls -> {[call['name'] for call in calls]}")
    return None


def main() -> None:
    # --- 1. what middleware is ------------------------------------------------
    print("== 1. what middleware is ==")
    print("  Middleware is the harness around the agent loop. It can:")
    print("    - observe what the agent does")
    print("    - change the prompt before a model call")
    print("    - change or refuse a model response")
    print("    - add retries, limits, guardrails, logging")

    # --- 2. the hooks ----------------------------------------------------------
    print("\n== 2. the hooks ==")
    print("  before_agent   once, before the loop starts")
    print("  before_model   before every model call")
    print("  after_model    after every model call")
    print("  after_agent    once, after the loop ends")
    print("  wrap_model_call  around the model call itself")

    # --- 3. watch an agent run -------------------------------------------------
    print("\n== 3. watch an agent run ==")
    agent = create_agent(
        model=chat_model(),
        tools=[get_weather],
        middleware=[count_before, count_after],
    )
    result = agent.invoke(
        {"messages": [{"role": "user", "content": "What is the weather in Paris?"}]}
    )
    print("  final ->", result["messages"][-1].content[:90])

    # --- 4. the hooks fire in order --------------------------------------------
    print("\n== 4. the hooks fire in order ==")
    print("  before_model -> model -> after_model -> (tool) -> before_model -> ...")
    print("  Each model call gets its own pair. A loop that calls the model")
    print("  three times fires before_model three times.")


if __name__ == "__main__":
    main()
```

```
== 1. what middleware is ==
  Middleware is the harness around the agent loop. It can:
    - observe what the agent does
    - change the prompt before a model call
    - change or refuse a model response
    - add retries, limits, guardrails, logging

== 2. the hooks ==
  before_agent   once, before the loop starts
  before_model   before every model call
  after_model    after every model call
  after_agent    once, after the loop ends
  wrap_model_call  around the model call itself

== 3. watch an agent run ==
   [before_model] messages in state -> 1
   [after_model]  last message type -> AIMessage
   [after_model]  tool calls -> ['get_weather']
   [before_model] messages in state -> 3
   [after_model]  last message type -> AIMessage
   [after_model]  tool calls -> []
  final -> The weather in Paris is currently **22°C and sunny** ☀️

A pleasant day — sounds perfect f

== 4. the hooks fire in order ==
  before_model -> model -> after_model -> (tool) -> before_model -> ...
  Each model call gets its own pair. A loop that calls the model
  three times fires before_model three times.
```

### Watch an agent run

Read that carefully. **Two model calls, two pairs of hooks.** The first model call asked for a tool, the tool ran, and the second model call produced the answer.

The hook sees the state *after* the previous step: the second `before_model` sees three messages, because the human message, the AI message with the tool call, and the tool result are all there.

Returning `None` from a hook means "change nothing".

---

## 2. What ships with LangChain

The script - `course/12_middleware/01_builtin.py`:

```bash
uv run python course/12_middleware/01_builtin.py
```

```python
"""The middleware that ships with LangChain.

    uv run python course/12_middleware/01_builtin.py
"""

from __future__ import annotations

from langchain.agents import create_agent
from langchain.agents.middleware import (
    ModelCallLimitMiddleware,
    ModelFallbackMiddleware,
    SummarizationMiddleware,
    ToolCallLimitMiddleware,
)
from langchain.tools import tool

from _common import chat_model


@tool
def get_weather(city: str) -> str:
    """Get the current weather for a city."""
    return f"It is 22C and sunny in {city}."


def main() -> None:
    # --- 1. what is in the box ------------------------------------------------
    print("== 1. what is in the box ==")
    from langchain.agents import middleware as mw

    built_in = [
        name
        for name in dir(mw)
        if name.endswith("Middleware")
    ]
    for name in sorted(built_in):
        print("  ", name)

    # --- 2. capping the model calls -------------------------------------------
    print("\n== 2. capping the model calls ==")
    print("  ModelCallLimitMiddleware stops an agent that is going round")
    print("  in circles. It is the cheapest safety net there is.")
    agent = create_agent(
        model=chat_model(),
        tools=[get_weather],
        middleware=[ModelCallLimitMiddleware(thread_limit=3, exit_behavior="end")],
    )
    print("  thread_limit=3, exit_behavior='end'")

    # --- 3. capping the tool calls ---------------------------------------------
    print("\n== 3. capping the tool calls ==")
    print("  ToolCallLimitMiddleware stops the model from calling the same")
    print("  tool over and over.")
    agent = create_agent(
        model=chat_model(),
        tools=[get_weather],
        middleware=[ToolCallLimitMiddleware(thread_limit=2, exit_behavior="end")],
    )
    print("  thread_limit=2")

    # --- 4. summarising a long conversation -----------------------------------
    print("\n== 4. summarising a long conversation ==")
    print("  SummarizationMiddleware replaces old messages with a summary")
    print("  once the history gets long. It needs a model to do it:")
    agent = create_agent(
        model=chat_model(),
        tools=[get_weather],
        middleware=[
            SummarizationMiddleware(
                model=chat_model(),
                trigger=("tokens", 100),
                keep=("messages", 2),
            )
        ],
    )
    print("  trigger at 100 tokens, keeping the last 2 messages")
    print("  (both are (kind, value) tuples - keep=('messages', 2))")

    # --- 5. falling back to another model --------------------------------------
    print("\n== 5. falling back to another model ==")
    print("  ModelFallbackMiddleware tries a second model when the first")
    print("  one fails. It is the agent-level version of with_fallbacks.")
    print("  The models you pass are the FALLBACKS - the agent keeps its own")
    print("  model as the primary.")
    agent = create_agent(
        model=chat_model(),
        tools=[get_weather],
        middleware=[ModelFallbackMiddleware(chat_model())],
    )
    print("  configured with one fallback model")

    # --- 6. all of them at once -----------------------------------------------
    print("\n== 6. all of them at once ==")
    agent = create_agent(
        model=chat_model(),
        tools=[get_weather],
        middleware=[
            ModelCallLimitMiddleware(thread_limit=5, exit_behavior="end"),
            ToolCallLimitMiddleware(thread_limit=3, exit_behavior="end"),
        ],
    )
    print("  Middleware is just a list. Order is the order they wrap the call.")


if __name__ == "__main__":
    main()
```

```
== 1. what is in the box ==
   AgentMiddleware
   AutoModeMiddleware
   ContextEditingMiddleware
   FilesystemFileSearchMiddleware
   HumanInTheLoopMiddleware
   LLMToolSelectorMiddleware
   ModelCallLimitMiddleware
   ModelFallbackMiddleware
   ModelRefusalMiddleware
   ModelRetryMiddleware
   ModelRouterMiddleware
   PIIMiddleware
   ProviderToolSearchMiddleware
   ShellToolMiddleware
   SummarizationMiddleware
   TodoListMiddleware
   ToolCallLimitMiddleware
   ToolErrorMiddleware
   ToolRetryMiddleware

== 2. capping the model calls ==
  ModelCallLimitMiddleware stops an agent that is going round
  in circles. It is the cheapest safety net there is.
  thread_limit=3, exit_behavior='end'

== 3. capping the tool calls ==
  ToolCallLimitMiddleware stops the model from calling the same
  tool over and over.
  thread_limit=2

== 4. summarising a long conversation ==
  SummarizationMiddleware replaces old messages with a summary
  once the history gets long. It needs a model to do it:
  trigger at 100 tokens, keeping the last 2 messages
  (both are (kind, value) tuples - keep=('messages', 2))

== 5. falling back to another model ==
  ModelFallbackMiddleware tries a second model when the first
  one fails. It is the agent-level version of with_fallbacks.
  The models you pass are the FALLBACKS - the agent keeps its own
  model as the primary.
  configured with one fallback model

== 6. all of them at once ==
  Middleware is just a list. Order is the order they wrap the call.
```

### Capping the model calls

This stops an agent that is going round in circles. It is the cheapest safety net there is.

### Capping the tool calls

This stops the model from calling the same tool over and over. In the [RAG lesson](/langchain/09-rag/) an uncapped agent made twelve searches for one question.

### Summarising a long conversation

`SummarizationMiddleware` replaces old messages with a summary once the history gets long. It needs a model to do it, and both `trigger` and `keep` are **`(kind, value)` tuples**, not dicts.

### Falling back to another model

The models you pass are the **fallbacks**. The agent keeps its own model as the primary and tries it first; the middleware's models are tried in order after it fails. That is why the first parameter is called `first_model` and reads like the primary - it is the first *fallback*.

### All of them at once

Middleware is just a list, and the order is the order they wrap the call.

---

## 3. Writing your own

The script - `course/12_middleware/02_custom.py`:

```bash
uv run python course/12_middleware/02_custom.py
```

```python
"""Writing your own middleware.

    uv run python course/12_middleware/02_custom.py
"""

from __future__ import annotations

from langchain.agents import create_agent
from langchain.agents.middleware import AgentMiddleware, wrap_model_call
from langchain.tools import tool
from langchain_core.messages import AIMessage

from _common import chat_model


@tool
def get_weather(city: str) -> str:
    """Get the current weather for a city."""
    return f"It is 22C and sunny in {city}."


class RedactEmails(AgentMiddleware):
    """Removes anything that looks like an email address from the prompt."""

    def wrap_model_call(self, request, handler):
        system_prompt = request.system_prompt or ""
        redacted = system_prompt.replace("@", " at ")
        request.system_prompt = redacted
        return handler(request)


@wrap_model_call
def count_tokens(request, handler):
    """Counts the model calls, then lets the call happen."""
    count = getattr(count_tokens, "calls", 0) + 1
    count_tokens.calls = count
    print(f"   [wrap_model_call] model call #{count}")
    print(f"   [wrap_model_call] tools available -> {len(request.tools or [])}")
    return handler(request)


def main() -> None:
    # --- 1. a middleware class -------------------------------------------------
    print("== 1. a middleware class ==")
    print("  AgentMiddleware is the base class. Override the hook you want:")
    print("    before_agent, before_model, after_model, after_agent")
    print("    wrap_model_call, wrap_tool_call")

    # --- 2. use the class ------------------------------------------------------
    print("\n== 2. use the class ==")
    agent = create_agent(
        model=chat_model(),
        tools=[get_weather],
        middleware=[RedactEmails()],
    )
    result = agent.invoke(
        {"messages": [{"role": "user", "content": "Weather in Paris?"}]}
    )
    print("  final ->", result["messages"][-1].content[:80])

    # --- 3. a decorator is shorter ---------------------------------------------
    print("\n== 3. a decorator is shorter ==")
    agent = create_agent(
        model=chat_model(),
        tools=[get_weather],
        middleware=[count_tokens],
    )
    result = agent.invoke(
        {"messages": [{"role": "user", "content": "Weather in Paris?"}]}
    )
    print("  final ->", result["messages"][-1].content[:80])

    # --- 4. refusing to let the call happen ------------------------------------
    print("\n== 4. refusing to let the call happen ==")
    print("  wrap_model_call can answer without calling the model at all.")
    print("  That is how you build a guardrail, a rate limiter, or a cache.")

    @wrap_model_call
    def refuse_without_permission(request, handler):
        """Refuses the call outright, without calling the model."""
        for message in request.messages or []:
            if "forbidden" in str(message.content).lower():
                # Returning a message *instead of* calling the handler is
                # the whole trick: the model is never asked.
                return AIMessage(content="I cannot help with that.")
        return handler(request)

    agent = create_agent(
        model=chat_model(),
        tools=[get_weather],
        middleware=[refuse_without_permission],
    )
    result = agent.invoke(
        {"messages": [{"role": "user", "content": "This is forbidden."}]}
    )
    print("  final ->", result["messages"][-1].content[:80])
    print("  The model was never called. The middleware answered for it.")

    # --- 5. middleware order ---------------------------------------------------
    print("\n== 5. middleware order ==")
    # The counter lives on the function, so it carries over from the run
    # above. Reset it, so the numbers here start at one.
    count_tokens.calls = 0
    agent = create_agent(
        model=chat_model(),
        tools=[get_weather],
        middleware=[RedactEmails(), count_tokens],
    )
    result = agent.invoke(
        {"messages": [{"role": "user", "content": "Weather in Paris?"}]}
    )
    print("  final ->", result["messages"][-1].content[:80])


if __name__ == "__main__":
    main()
```

```
/Volumes/my_slow_dis/learning/langchain_ecosystem/langchain/course/12_middleware/02_custom.py:28: DeprecationWarning: Direct attribute assignment to ModelRequest.system_prompt is deprecated. Use request.override(system_message=SystemMessage(...)) instead to create a new request with the modified system message.
  request.system_prompt = redacted
/Volumes/my_slow_dis/learning/langchain_ecosystem/langchain/course/12_middleware/02_custom.py:28: DeprecationWarning: Direct attribute assignment to ModelRequest.system_prompt is deprecated. Use request.override(system_message=SystemMessage(...)) instead to create a new request with the modified system message.
  request.system_prompt = redacted
== 1. a middleware class ==
  AgentMiddleware is the base class. Override the hook you want:
    before_agent, before_model, after_model, after_agent
    wrap_model_call, wrap_tool_call

== 2. use the class ==
  final -> It's currently **22°C and sunny** in Paris — a pleasant day! ☀️

== 3. a decorator is shorter ==
   [wrap_model_call] model call #1
   [wrap_model_call] tools available -> 1
   [wrap_model_call] model call #2
   [wrap_model_call] tools available -> 1
  final -> The current weather in Paris is **22°C and sunny** — a pleasant day! ☀️

== 4. refusing to let the call happen ==
  wrap_model_call can answer without calling the model at all.
  That is how you build a guardrail, a rate limiter, or a cache.
  final -> I cannot help with that.
  The model was never called. The middleware answered for it.

== 5. middleware order ==
   [wrap_model_call] model call #1
   [wrap_model_call] tools available -> 1
   [wrap_model_call] model call #2
   [wrap_model_call] tools available -> 1
  final -> It's currently **22°C and sunny** in Paris. Pleasant conditions — a light jacket
```

### As a class

`AgentMiddleware` is the base class. Override the hook you want. `wrap_model_call` receives the request and a handler: change the request, then call the handler.

### As a decorator

The same thing, shorter.

### Not calling the handler

The most useful thing `wrap_model_call` can do is **not call the handler**. That is how you build:

- a guardrail that refuses the request,
- a cache that returns a stored answer,
- a rate limiter that short-circuits,
- a redaction pass that rewrites the prompt.

Returning a message *instead of* calling the handler is the whole trick - the model is never asked.

---

## What to take away

- **Middleware is the harness around the loop,** and it is a plain list.
- **`before_model` and `after_model` fire once per model call.** Two model calls, two pairs.
- **The limits are the cheapest insurance:** `ModelCallLimitMiddleware` and `ToolCallLimitMiddleware`.
- **`trigger` and `keep` are tuples,** not dicts.
- **`ModelFallbackMiddleware` takes the fallbacks,** not the primary.
- **`wrap_model_call` can refuse to call the handler,** which is how you build guardrails.

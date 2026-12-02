---
title: "LangChain: Middleware"
description: The harness around the agent loop - the hooks, the middleware that ships with LangChain, and writing your own
date: 2026-12-02
sidebar:
  order: 15
---

# LangChain: Middleware

> **Audience:** Anyone who wants to control an agent without rewriting it.

Three scripts in `course/12_middleware/`. Middleware is the answer to "how do I add a limit, a log, a retry or a guardrail to the loop without touching the loop".

---

## Table of Contents

1. [The hooks](#1-the-hooks)
2. [Watching an agent run](#2-watching-an-agent-run)
3. [What ships with LangChain](#3-what-ships-with-langchain)
4. [Writing your own](#4-writing-your-own)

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

---

## 2. Watching an agent run

```python
from langchain.agents.middleware import after_model, before_model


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
```

Attach them and watch:

```
   [before_model] messages in state -> 1
   [after_model]  last message type -> AIMessage
   [after_model]  tool calls -> ['get_weather']
   [before_model] messages in state -> 3
   [after_model]  last message type -> AIMessage
   [after_model]  tool calls -> []
  final -> The weather in Paris is currently **22°C and sunny** ☀️
```

Read that carefully. **Two model calls, two pairs of hooks.** The first model call asked for a tool, the tool ran, and the second model call produced the answer.

The hook sees the state *after* the previous step: the second `before_model` sees three messages, because the human message, the AI message with the tool call, and the tool result are all there.

Returning `None` from a hook means "change nothing".

---

## 3. What ships with LangChain

This is the full list in `langchain.agents.middleware`:

```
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
```

### Capping the model calls

```python
middleware=[ModelCallLimitMiddleware(thread_limit=3, exit_behavior="end")]
```

This stops an agent that is going round in circles. It is the cheapest safety net there is.

### Capping the tool calls

```python
middleware=[ToolCallLimitMiddleware(thread_limit=2, exit_behavior="end")]
```

This stops the model from calling the same tool over and over. In the [RAG lesson](/langchain/09-rag/) an uncapped agent made twelve searches for one question.

### Summarising a long conversation

```python
middleware=[
    SummarizationMiddleware(
        model=chat_model(),
        trigger=("tokens", 100),
        keep=("messages", 2),
    )
]
```

Both `trigger` and `keep` are **`(kind, value)` tuples**, not dicts. Passing a dict gives you:

```
ValueError: not enough values to unpack (expected 2, got 1)
```

### Falling back to another model

```python
middleware=[ModelFallbackMiddleware(chat_model())]
```

The models you pass are the **fallbacks**. The agent keeps its own model as the primary - which is why the first argument is named `first_model` and reads like the primary. It is not.

### All of them at once

Middleware is just a list, and the order is the order they wrap the call:

```python
middleware=[
    ModelCallLimitMiddleware(thread_limit=5, exit_behavior="end"),
    ToolCallLimitMiddleware(thread_limit=3, exit_behavior="end"),
]
```

---

## 4. Writing your own

### As a class

```python
from langchain.agents.middleware import AgentMiddleware


class RedactEmails(AgentMiddleware):
    """Removes anything that looks like an email address from the prompt."""

    def wrap_model_call(self, request, handler):
        system_prompt = request.system_prompt or ""
        request.system_prompt = system_prompt.replace("@", " at ")
        return handler(request)
```

`wrap_model_call` receives the request and a handler. Change the request, then call the handler.

### As a decorator

The same thing, shorter:

```python
from langchain.agents.middleware import wrap_model_call


@wrap_model_call
def count_tokens(request, handler):
    """Counts the model calls, then lets the call happen."""
    count = getattr(count_tokens, "calls", 0) + 1
    count_tokens.calls = count
    print(f"   [wrap_model_call] model call #{count}")
    print(f"   [wrap_model_call] tools available -> {len(request.tools or [])}")
    return handler(request)
```

```
   [wrap_model_call] model call #1
   [wrap_model_call] tools available -> 1
```

### Not calling the handler

The most useful thing `wrap_model_call` can do is **not call the handler**. That is how you build:

- a guardrail that refuses the request,
- a cache that returns a stored answer,
- a rate limiter that short-circuits,
- a redaction pass that rewrites the prompt.

```python
@wrap_model_call
def refuse_without_permission(request, handler):
    if not has_permission(request):
        return ModelResponse(content="I cannot help with that.")
    return handler(request)
```

### `dynamic_prompt`

A special case of `wrap_model_call`, for a prompt that depends on the state:

```python
from langchain.agents.middleware import dynamic_prompt


@dynamic_prompt
def prompt_for(request) -> str:
    tier = request.state.get("tier", "standard")
    if tier == "gold":
        return "You are a gold-tier support agent. Offer a refund proactively."
    return "You are a support agent. Be helpful and brief."
```

The function receives the `request`, which carries the state and the runtime.

---

## What to take away

- **Middleware is the harness around the loop,** and it is a plain list.
- **`before_model` and `after_model` fire once per model call.** Two model calls, two pairs.
- **The limits are the cheapest insurance:** `ModelCallLimitMiddleware` and `ToolCallLimitMiddleware`.
- **`trigger` and `keep` are tuples,** not dicts.
- **`ModelFallbackMiddleware` takes the fallbacks,** not the primary.
- **`wrap_model_call` can refuse to call the handler,** which is how you build guardrails.

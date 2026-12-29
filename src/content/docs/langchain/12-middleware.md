---
title: "LangChain: Middleware"
description: The harness around the agent loop - the hooks, the middleware that ships with LangChain, and writing your own
date: 2026-12-29
sidebar:
  order: 15
---

# LangChain: Middleware

> **Audience:** Anyone who wants to control an agent without rewriting it.

Part of the [LangChain course](/langchain/00-course-map/). **Each lesson starts with a short focus snippet** showing only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output shown above it.

Middleware is the answer to "how do I add a limit, a log, a retry or a guardrail to the loop without touching the loop".

---

## Table of Contents

1. [Setup](#1-setup)
2. [The hooks](#2-the-hooks)
3. [What ships with LangChain](#3-what-ships-with-langchain)
4. [Writing your own](#4-writing-your-own)
5. [What to take away](#5-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.10 or newer
- [uv](https://docs.astral.sh/uv/) (or pip/venv — the imports are the same)
- An OpenAI-compatible API endpoint and API key (used in every section of this tutorial)

### Install dependencies

```bash
uv init langchain-middleware-demo
cd langchain-middleware-demo
uv add python-dotenv langchain-openai langchain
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
Model wording in final answers can vary between runs, and the list of built-in middleware can change between LangChain versions. The expected outputs below are from actual runs of the full scripts; each full script has `assert` lines for deterministic verification. Focus snippets assume the shared `model` setup above and any helpers defined in the full script.
:::

---

## 2. The hooks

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

`00_hooks.py` — focus on the two hooks that fire around each model call:

```python
@before_model
def log_before(state, runtime):
    print("before_model: messages =", len(state["messages"]))
    return None

@after_model
def log_after(state, runtime):
    last = state["messages"][-1]
    calls = len(getattr(last, "tool_calls", []))
    print("after_model:", type(last).__name__, "tool_calls =", calls)
    return None

agent = create_agent(model=model, tools=[get_weather], middleware=[log_before, log_after])
```

Expected output (`uv run 00_hooks.py`, final wording varies, full script below):

```text
before_model: messages = 1
after_model: AIMessage tool_calls = 1
before_model: messages = 3
after_model: AIMessage tool_calls = 0
final: The weather in Paris is currently **22°C and sunny** — pleasant conditions for being outdoors.
```

What to notice:

- **Two model calls, two pairs of hooks.** The first model call asks for a tool, the tool runs, and the second call produces the answer.
- The second `before_model` sees three messages: the human message, the AI message with the tool call, and the tool result.
- Returning `None` from a hook means "change nothing".
- The hooks fire in order: `before_model` → model → `after_model` → (tool) → `before_model` → ... Each model call gets its own pair.

<details>
<summary>Full runnable script: <code>00_hooks.py</code></summary>

```python
import os

from dotenv import load_dotenv
from langchain.agents import create_agent
from langchain.agents.middleware import after_model, before_model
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


@before_model
def log_before(state, runtime):
    print("before_model: messages =", len(state["messages"]))
    return None


@after_model
def log_after(state, runtime):
    last = state["messages"][-1]
    calls = len(getattr(last, "tool_calls", []))
    print("after_model:", type(last).__name__, "tool_calls =", calls)
    return None


agent = create_agent(
    model=model,
    tools=[get_weather],
    middleware=[log_before, log_after],
)
result = agent.invoke(
    {"messages": [{"role": "user", "content": "What is the weather in Paris? Use the tool."}]}
)

final = result["messages"][-1].text
print("final:", final)
assert len(result["messages"]) == 4
assert "22" in final and "Paris" in final
```

</details>

---

## 3. What ships with LangChain

LangChain ships a set of middleware for the common guardrails and limits:

| Middleware | What it does | Key arguments |
| --- | --- | --- |
| `ModelCallLimitMiddleware` | caps model calls so an agent cannot loop forever | `thread_limit`, `exit_behavior` |
| `ToolCallLimitMiddleware` | caps tool calls so the same tool is not called repeatedly | `thread_limit`, `exit_behavior` |
| `SummarizationMiddleware` | replaces old messages with a summary once history gets long | a model, `trigger=("tokens", 100)`, `keep=("messages", 2)` |
| `ModelFallbackMiddleware` | tries fallback models when the primary model fails | fallback models, in order |

`01_builtin.py` — focus on wrapping an agent with built-in limits:

```python
agent = create_agent(
    model=model,
    tools=[get_weather],
    middleware=[
        ModelCallLimitMiddleware(thread_limit=2, exit_behavior="end"),
        ToolCallLimitMiddleware(thread_limit=1, exit_behavior="end"),
    ],
)
result = agent.invoke(
    {"messages": [{"role": "user", "content": "What is the weather in Paris? Use the tool."}]}
)
```

Expected output (`uv run 01_builtin.py`, installed middleware list and final wording vary, full script below):

```text
built-in count: 19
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
message flow: ['HumanMessage', 'AIMessage', 'ToolMessage', 'AIMessage']
final: The weather in Paris is currently **22°C and sunny**. Pleasant conditions — a good day to be outdoors. 🌞
```

What to notice:

- `ModelCallLimitMiddleware` stops an agent that is going round in circles. It is the cheapest safety net there is.
- `ToolCallLimitMiddleware` stops the model from calling the same tool over and over. In the [RAG lesson](/langchain/09-rag/) an uncapped agent made twelve searches for one question.
- `SummarizationMiddleware` replaces old messages with a summary once the history gets long. It needs a model to do it, and both `trigger` and `keep` are **`(kind, value)` tuples**, not dicts.
- The models you pass to `ModelFallbackMiddleware` are the **fallbacks**. The agent keeps its own model as the primary and tries it first; the middleware's models are tried in order after it fails. That is why the first parameter is called `first_model` and reads like the primary — it is the first *fallback*.
- Middleware is just a list, and the order is the order they wrap the call.

<details>
<summary>Full runnable script: <code>01_builtin.py</code></summary>

```python
import os

from dotenv import load_dotenv
from langchain.agents import create_agent
from langchain.agents import middleware as mw
from langchain.agents.middleware import ModelCallLimitMiddleware, ToolCallLimitMiddleware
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


names = sorted(name for name in dir(mw) if name.endswith("Middleware"))
print("built-in count:", len(names))
for name in names:
    print(" ", name)
assert "ModelCallLimitMiddleware" in names
assert "ToolCallLimitMiddleware" in names

agent = create_agent(
    model=model,
    tools=[get_weather],
    middleware=[
        ModelCallLimitMiddleware(thread_limit=2, exit_behavior="end"),
        ToolCallLimitMiddleware(thread_limit=1, exit_behavior="end"),
    ],
)
result = agent.invoke(
    {"messages": [{"role": "user", "content": "What is the weather in Paris? Use the tool."}]}
)

print("message flow:", [type(message).__name__ for message in result["messages"]])
final = result["messages"][-1].text
print("final:", final)
assert len(result["messages"]) == 4
assert "22" in final and "Paris" in final
```

</details>

---

## 4. Writing your own

`AgentMiddleware` is the base class. Override the hook you want. `wrap_model_call` receives the request and a handler: change the request, then call the handler. The decorator form (`@wrap_model_call`) is the same hook, shorter.

The most useful thing `wrap_model_call` can do is **not call the handler**. That is how you build:

- a guardrail that refuses the request,
- a cache that returns a stored answer,
- a rate limiter that short-circuits,
- a redaction pass that rewrites the prompt.

Returning a message *instead of* calling the handler is the whole trick — the model is never asked.

`02_custom.py` — focus on a `wrap_model_call` hook that answers without calling the model:

```python
class RefuseForbidden(AgentMiddleware):
    """Answer blocked requests without calling the model."""

    def wrap_model_call(self, request, handler):
        for message in request.messages:
            if "forbidden" in str(message.content).lower():
                return AIMessage(content="I cannot help with that.")
        return handler(request)
```

Expected output (`uv run 02_custom.py`, final wording varies, full script below):

```text
model call: 1 tools: 1
model call: 2 tools: 1
final: The weather in Paris is currently **22°C and sunny** — pleasant conditions for being outdoors.
blocked: I cannot help with that.
calls after blocked request: 2
```

What to notice:

- `AgentMiddleware` is the base class; override `before_agent`, `before_model`, `after_model`, `after_agent`, `wrap_model_call`, or `wrap_tool_call`.
- `@wrap_model_call` is the decorator form of the same hook. In the full script, `count_calls` counts the model calls for the normal weather request: two, because the first call asks for the tool and the second answers.
- The blocked request returns an `AIMessage` *instead of* calling `handler(request)`, so the model is never called — `count_calls` stays at 2.
- The order of the middleware list is the order they wrap the call.

<details>
<summary>Full runnable script: <code>02_custom.py</code></summary>

```python
import os

from dotenv import load_dotenv
from langchain.agents import create_agent
from langchain.agents.middleware import AgentMiddleware, wrap_model_call
from langchain.tools import tool
from langchain_core.messages import AIMessage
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


class RefuseForbidden(AgentMiddleware):
    """Answer blocked requests without calling the model."""

    def wrap_model_call(self, request, handler):
        for message in request.messages:
            if "forbidden" in str(message.content).lower():
                return AIMessage(content="I cannot help with that.")
        return handler(request)


@wrap_model_call
def count_calls(request, handler):
    count_calls.calls = getattr(count_calls, "calls", 0) + 1
    print("model call:", count_calls.calls, "tools:", len(request.tools or []))
    return handler(request)


agent = create_agent(
    model=model, tools=[get_weather], middleware=[RefuseForbidden(), count_calls]
)
result = agent.invoke(
    {"messages": [{"role": "user", "content": "What is the weather in Paris? Use the tool."}]}
)
final = result["messages"][-1].text
print("final:", final)
calls_after_normal = count_calls.calls
blocked = agent.invoke(
    {"messages": [{"role": "user", "content": "This is forbidden."}]}
)
blocked_text = blocked["messages"][-1].text
print("blocked:", blocked_text)
print("calls after blocked request:", count_calls.calls)
assert "22" in final and "Paris" in final
assert blocked_text == "I cannot help with that."
assert count_calls.calls == calls_after_normal
```

</details>

---

## 5. What to take away

- **Middleware is the harness around the loop,** and it is a plain list.
- **`before_model` and `after_model` fire once per model call.** Two model calls, two pairs.
- **The limits are the cheapest insurance:** `ModelCallLimitMiddleware` and `ToolCallLimitMiddleware`.
- **`trigger` and `keep` are tuples,** not dicts.
- **`ModelFallbackMiddleware` takes the fallbacks,** not the primary.
- **`wrap_model_call` can refuse to call the handler,** which is how you build guardrails.

---
title: "LangGraph: Tools in graphs"
description: "Running tool calls explicitly in LangGraph - ToolNode, custom tool nodes, error recovery and human approval"
date: 2026-12-29
sidebar:
  order: 8
---

# LangGraph: Tools in graphs

> **Audience:** Anyone who wants to build tool-calling agents explicitly in LangGraph instead of handing the loop to `create_agent`.

Part of the [LangGraph course](/langgraph/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output shown above it.

A model does not run tools - it asks for them. In a graph, your nodes execute `tool_calls` and feed the results back as `ToolMessage`s. This tutorial covers the day-to-day patterns for doing that: the prebuilt `ToolNode`, a custom tool node when you need control, error handling the model can recover from, and a human approval gate with `interrupt`.

---

## Table of Contents

1. [Setup](#1-setup)
2. [The prebuilt tool node](#2-the-prebuilt-tool-node)
3. [Control: a custom tool node](#3-control-a-custom-tool-node)
4. [Tool errors the agent can recover from](#4-tool-errors-the-agent-can-recover-from)
5. [Human approval with interrupt](#5-human-approval-with-interrupt)
6. [What to take away](#6-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.10 or newer
- [uv](https://docs.astral.sh/uv/) (or pip/venv — the imports are the same)
- An OpenAI-compatible API endpoint and API key (every lesson on this page calls a model)

### Install dependencies

```bash
uv init langgraph-tools-demo
cd langgraph-tools-demo
uv add python-dotenv langchain-openai langchain langgraph pydantic
```

### Create `.env`

Create a `.env` file in the project root and replace the values with your provider's details:

```bash
LAB_LLM_BASE_URL=https://api.minimax.io/v1
LAB_LLM_API_KEY=your-key-here
LAB_LLM_MODEL=MiniMax-M3.1-Flash
```

:::caution
Never commit `.env` to git — add it to `.gitignore` and keep your real key out of code and tutorials. No credential ever appears in a source file or in an article.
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
Model wording in final answers can vary between runs. The expected outputs below are from actual runs of the full scripts; each full script has `assert` lines for stable facts (tool names, message types, numbers) rather than exact prose. Focus snippets assume the shared `model` setup above and any helpers defined in the full script for that section.
:::

---

## 2. The prebuilt tool node

LangGraph ships the two pieces almost every tool-calling graph needs: `ToolNode` runs the requested tools, and `tools_condition` decides whether it is time to run them.

`01_tool_node.py` — focus on wiring `ToolNode` and `tools_condition` into the agent loop (assumes `chat`, `tools`, and the imports from the full script):

```python
builder = StateGraph(MessagesState)
builder.add_node("chat", chat)
builder.add_node("tools", ToolNode(tools))
builder.add_edge(START, "chat")
builder.add_conditional_edges("chat", tools_condition)
builder.add_edge("tools", "chat")
graph = builder.compile()
```

Expected output (`uv run 01_tool_node.py`, final model wording varies, full script below):

```text
flow: ['human', 'ai', 'tool', 'ai']
tool result: It is 22C and sunny in Paris.
final: The weather in Paris is 22°C and sunny.
```

What to notice:

- **`MessagesState` is a ready-made state schema:** a `TypedDict` with one key, `messages: Annotated[list[AnyMessage], add_messages]`. The `add_messages` reducer is what lets each node append instead of overwriting the history.
- **`ToolNode(tools)` reads the last `AIMessage`'s `tool_calls`, runs the matching tool, and returns a `ToolMessage` with the same `tool_call_id`** for each call. You do not write that loop yourself.
- **`tools_condition` is the routing function.** It returns `"tools"` when the last message has `tool_calls`, and `"__end__"` (`END`) otherwise. Without a path map, the returned string must match the name of the tool node — here, `"tools"`.
- **The message flow is four messages:** human question → AI tool request → tool result → final AI answer. `tools` points back at `chat`, so the model gets to read the tool result and answer.
- This is the same loop [the core workflow lesson](/langgraph/18-core-workflow/#5-practical-application-a-conversational-agent) builds by hand, with the two repetitive parts replaced by library code.

<details>
<summary>Full runnable script: <code>01_tool_node.py</code></summary>

```python
import os

from dotenv import load_dotenv
from langchain.tools import tool
from langchain_openai import ChatOpenAI
from langgraph.graph import MessagesState, START, StateGraph
from langgraph.prebuilt import ToolNode, tools_condition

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


tools = [get_weather]
model_with_tools = model.bind_tools(tools, tool_choice="auto")


def chat(state: MessagesState) -> dict:
    return {"messages": [model_with_tools.invoke(state["messages"])]}


builder = StateGraph(MessagesState)
builder.add_node("chat", chat)
builder.add_node("tools", ToolNode(tools))
builder.add_edge(START, "chat")
builder.add_conditional_edges("chat", tools_condition)
builder.add_edge("tools", "chat")
graph = builder.compile()

result = graph.invoke(
    {"messages": [{"role": "user", "content": "What is the weather in Paris? Use the tool."}]}
)
print("flow:", [message.type for message in result["messages"]])
tool_message = next(m for m in result["messages"] if m.type == "tool")
print("tool result:", tool_message.content)
final = result["messages"][-1]
print("final:", final.text)
assert [message.type for message in result["messages"]] == ["human", "ai", "tool", "ai"]
assert "22" in final.text and "Paris" in final.text
```

</details>

---

## 3. Control: a custom tool node

`ToolNode` is a convenience, not a requirement. When you want to log calls, enforce an allowlist, rewrite arguments, or cap how many rounds run, replace it with a small node of your own.

`02_custom_tool_node.py` — focus on a custom tool node that executes each call and records it in state (assumes `State`, `tools`, `ToolMessage` and the imports from the full script):

```python
def run_tools(state: State) -> dict:
    calls = state["messages"][-1].tool_calls
    replies = [
        ToolMessage(content=tools[c["name"]].invoke(c["args"]), tool_call_id=c["id"])
        for c in calls
    ]
    return {"messages": replies, "tool_log": [f"{c['name']} {c['args']}" for c in calls]}
```

Expected output (`uv run 02_custom_tool_node.py`, final model wording varies, full script below):

```text
flow: ['human', 'ai', 'tool', 'ai']
tool_log: ["get_weather {'city': 'Paris'}"]
final: The weather in Paris is 22°C and sunny.
```

What to notice:

- **A custom tool node is about a dozen lines.** All it does is loop over the last message's `tool_calls`, invoke each tool, and return `ToolMessage`s with matching `tool_call_id`s.
- **You choose what else the node writes.** Here it appends to `tool_log`, which uses the `operator.add` reducer so entries accumulate across tool rounds. Production versions log latency, cost, or blocked calls the same way.
- **The routing is explicit too.** `route_after_chat` returns `"tools"` or `"done"`, and `add_conditional_edges` maps those strings to `"tools"` and `END` with a path map — the same pattern as [the core workflow](/langgraph/18-core-workflow/#4-the-decision-maker-the-conditional-router).
- **The message reducer is still `add_messages`.** `State` must keep the same `messages` field (with its reducer) that `ToolNode` or a custom node expects.

| Need | Use |
| --- | --- |
| Run tools the model asked for | `ToolNode(tools)` |
| Catch tool exceptions as `ToolMessage`s | `ToolNode(tools, handle_tool_errors=True)` |
| Log, filter, rate-limit, or reshape calls | A custom tool node |
| Guard a write tool behind human approval | An `interrupt` node before the tools (section 5) |

For the tool definitions themselves — schemas, docstrings, `ToolRuntime` — see [LangChain: Tools](/langchain/10-tools/).

<details>
<summary>Full runnable script: <code>02_custom_tool_node.py</code></summary>

```python
import operator
import os
from typing import Annotated, TypedDict

from dotenv import load_dotenv
from langchain.tools import tool
from langchain_core.messages import AnyMessage, ToolMessage
from langchain_openai import ChatOpenAI
from langgraph.graph import END, START, StateGraph
from langgraph.graph.message import add_messages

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


tools = {"get_weather": get_weather}
model_with_tools = model.bind_tools(list(tools.values()))


class State(TypedDict):
    messages: Annotated[list[AnyMessage], add_messages]
    tool_log: Annotated[list[str], operator.add]


def chat(state: State) -> dict:
    return {"messages": [model_with_tools.invoke(state["messages"])]}


def run_tools(state: State) -> dict:
    calls = state["messages"][-1].tool_calls
    replies = [
        ToolMessage(content=tools[c["name"]].invoke(c["args"]), tool_call_id=c["id"])
        for c in calls
    ]
    return {"messages": replies, "tool_log": [f"{c['name']} {c['args']}" for c in calls]}


def route_after_chat(state: State) -> str:
    return "tools" if state["messages"][-1].tool_calls else "done"


builder = StateGraph(State)
builder.add_node("chat", chat)
builder.add_node("tools", run_tools)
builder.add_edge(START, "chat")
builder.add_conditional_edges("chat", route_after_chat, {"tools": "tools", "done": END})
builder.add_edge("tools", "chat")
graph = builder.compile()

result = graph.invoke(
    {"messages": [{"role": "user", "content": "What is the weather in Paris? Use the tool."}]}
)
print("flow:", [m.type for m in result["messages"]])
print("tool_log:", result["tool_log"])
final = result["messages"][-1]
print("final:", final.text)
assert [m.type for m in result["messages"]] == ["human", "ai", "tool", "ai"]
assert result["tool_log"] == ["get_weather {'city': 'Paris'}"]
assert "22" in final.text and "Paris" in final.text
```

</details>

---

## 4. Tool errors the agent can recover from

A tool that raises an exception stops the whole graph by default. For expected failures — a missing order, a bad ID — return the failure to the model instead, so it can explain the problem or try another call.

`03_tool_errors.py` — focus on letting `ToolNode` turn a raised exception into a `ToolMessage` the model can read (assumes `lookup_order` and `tools` from the full script):

```python
@tool
def lookup_order(order_id: str) -> str:
    """Look up the status of an order by its order ID."""
    if order_id == "X999":
        raise ValueError(f"order {order_id} was not found")
    return f"Order {order_id}: shipped, arriving in 2 days."

builder.add_node("tools", ToolNode(tools, handle_tool_errors=True))
```

Expected output (`uv run 03_tool_errors.py`, final model wording varies, tool message is deterministic, full script below):

```text
tool message: Error: ValueError('order X999 was not found')
final: The order was not found.
```

What to notice:

- **By default `ToolNode` re-raises.** Without `handle_tool_errors=True`, the `ValueError` above ends the run with a traceback instead of reaching the model.
- **`handle_tool_errors=True` converts the exception into a `ToolMessage`** whose content starts with `Error:`. The `tool_call_id` still matches the request, so the model sees the failure as the answer to that call and can respond gracefully.
- **You can also catch inside the tool and return an error string yourself** — useful when you want a clean, user-facing message instead of `Error: ValueError(...)`. Either way, the model only sees text: keep internal details out of it.
- **The message types stay the same:** human → AI tool request → tool error message → final AI answer. Error-handling does not change the graph shape.

<details>
<summary>Full runnable script: <code>03_tool_errors.py</code></summary>

```python
import os

from dotenv import load_dotenv
from langchain.tools import tool
from langchain_openai import ChatOpenAI
from langgraph.graph import MessagesState, START, StateGraph
from langgraph.prebuilt import ToolNode, tools_condition

load_dotenv()
model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)


@tool
def lookup_order(order_id: str) -> str:
    """Look up the status of an order by its order ID."""
    if order_id == "X999":
        raise ValueError(f"order {order_id} was not found")
    return f"Order {order_id}: shipped, arriving in 2 days."


tools = [lookup_order]
model_with_tools = model.bind_tools(tools, tool_choice="auto")


def chat(state: MessagesState) -> dict:
    return {"messages": [model_with_tools.invoke(state["messages"])]}


builder = StateGraph(MessagesState)
builder.add_node("chat", chat)
builder.add_node("tools", ToolNode(tools, handle_tool_errors=True))
builder.add_edge(START, "chat")
builder.add_conditional_edges("chat", tools_condition)
builder.add_edge("tools", "chat")
graph = builder.compile()

result = graph.invoke(
    {
        "messages": [
            {
                "role": "user",
                "content": "Look up order X999 with lookup_order. If the tool returns an error, tell me the order was not found.",
            }
        ]
    }
)
tool_message = next(m for m in result["messages"] if m.type == "tool")
print("tool message:", tool_message.content.splitlines()[0])
final = result["messages"][-1]
print("final:", final.text)
assert "error" in tool_message.content.lower() and "X999" in tool_message.content
assert [m.type for m in result["messages"]] == ["human", "ai", "tool", "ai"]
assert "not found" in final.text.lower()
```

</details>

---

## 5. Human approval with interrupt

A write tool — refunding an order, sending an email, deleting a row — should not run just because the model asked. LangGraph's `interrupt()` pauses the graph mid-run, returns control to your code, and waits for you to resume with a decision.

`04_tool_approval.py` — focus on the approval node that pauses before the tools and routes on the answer (assumes `State`, `interrupt`, `Command`, `ToolMessage` from the full script):

```python
def approve(state: State) -> Command:
    calls = state["messages"][-1].tool_calls
    if interrupt([c["args"] for c in calls]):
        return Command(goto="tools")
    replies = [
        ToolMessage(content="Error: rejected by the user.", tool_call_id=c["id"])
        for c in calls
    ]
    return Command(update={"messages": replies}, goto="chat")
```

Expected output (`uv run 04_tool_approval.py`, final model wording varies, approval payload is deterministic, full script below):

```text
pending: [{'order_id': 'A123', 'amount': 50}]
flow: ['human', 'ai', 'tool', 'ai']
final: Done — I refunded $50 for order A123.
```

What to notice:

- **The graph needs a checkpointer for `interrupt()` to work.** `InMemorySaver()` keeps the paused state in memory, and `thread_id` in the config identifies which saved run to resume. In production you replace it with a durable checkpointer.
- **The first `invoke` returns with the graph paused.** The result contains `"__interrupt__"`, whose value is the payload passed to `interrupt()` — here the pending tool arguments. Nothing has been refunded yet.
- **`Command(resume=True)` resumes the same run** from the interrupted line; `interrupt()` returns `True`, `approve` routes to `tools`, and the model finishes the answer. Resuming with `Command(resume=False)` instead writes a rejection `ToolMessage` and sends the model back to `chat` so it can tell the user.
- **`Command` returns a state update and the next node in one value.** `destinations=("tools", "chat")` on `add_node` tells LangGraph (and the diagram) where this node's `Command` can jump.
- **This is the small version.** Approval queues, editing tool arguments before resume, and durable checkpointers are covered in [advanced human-in-the-loop](/langgraph/27-advanced-hitl/).

<details>
<summary>Full runnable script: <code>04_tool_approval.py</code></summary>

```python
import os
from typing import Annotated, TypedDict

from dotenv import load_dotenv
from langchain.tools import tool
from langchain_core.messages import AnyMessage, ToolMessage
from langchain_openai import ChatOpenAI
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.graph import END, START, StateGraph
from langgraph.graph.message import add_messages
from langgraph.prebuilt import ToolNode
from langgraph.types import Command, interrupt

load_dotenv()
model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)


@tool
def refund_order(order_id: str, amount: int) -> str:
    """Refund an order. This is a write action."""
    return f"Refunded {amount} dollars for order {order_id}."


tools = [refund_order]
model_with_tools = model.bind_tools(tools)


class State(TypedDict):
    messages: Annotated[list[AnyMessage], add_messages]


def chat(state: State) -> dict:
    return {"messages": [model_with_tools.invoke(state["messages"])]}


def approve(state: State) -> Command:
    calls = state["messages"][-1].tool_calls
    if interrupt([c["args"] for c in calls]):
        return Command(goto="tools")
    replies = [
        ToolMessage(content="Error: rejected by the user.", tool_call_id=c["id"])
        for c in calls
    ]
    return Command(update={"messages": replies}, goto="chat")


def route_after_chat(state: State) -> str:
    return "approve" if state["messages"][-1].tool_calls else "done"


builder = StateGraph(State)
builder.add_node("chat", chat)
builder.add_node("approve", approve, destinations=("tools", "chat"))
builder.add_node("tools", ToolNode(tools))
builder.add_edge(START, "chat")
builder.add_conditional_edges("chat", route_after_chat, {"approve": "approve", "done": END})
builder.add_edge("tools", "chat")
graph = builder.compile(checkpointer=InMemorySaver())

config = {"configurable": {"thread_id": "refund-demo"}}
paused = graph.invoke(
    {"messages": [{"role": "user", "content": "Refund order A123 for 50 dollars. Use the tool."}]},
    config,
)
pending = paused["__interrupt__"][0].value
print("pending:", pending)
assert pending == [{"order_id": "A123", "amount": 50}]

final = graph.invoke(Command(resume=True), config)
print("flow:", [m.type for m in final["messages"]])
print("final:", final["messages"][-1].text)
assert "tool" in [m.type for m in final["messages"]]
assert "A123" in final["messages"][-1].text and "50" in final["messages"][-1].text
```

</details>

---

## 6. What to take away

- **The model asks for tools; the graph runs them.** A tool-calling graph is a `chat` node, a tool execution node, and edges that loop between them.
- **Use `MessagesState` and `ToolNode(tools)` for the standard loop**, with `tools_condition` as the routing function.
- **Write a custom tool node when you need visibility or control** — logging, allowlists, argument rewriting, budgets — and wire the conditional edge explicitly.
- **Return expected failures to the model as `ToolMessage`s** (`ToolNode(handle_tool_errors=True)` or a caught error string) so the agent can recover instead of crashing.
- **Guard write tools with `interrupt()` and a checkpointer.** The run pauses with a payload, and your code resumes it with a decision.
- **Keep tool schemas, docstrings, and `ToolRuntime` context in mind** — see [LangChain: Tools](/langchain/10-tools/) for the tool definitions these graphs execute.

Continue with:

- [LangChain: Tools](/langchain/10-tools/) — defining tools, schemas, and manual `bind_tools` loops.
- [LangGraph: The Core Workflow](/langgraph/18-core-workflow/) — building the agent loop and custom tool node from scratch.
- [LangGraph: Advanced human-in-the-loop](/langgraph/27-advanced-hitl/) — approval flows, editing state, and resuming runs beyond the basics.

---
title: "LangChain: Multi-agent patterns"
description: Handoffs, subagents and routers - three ways to split an agent, and how to tell them apart
date: 2026-12-29
sidebar:
  order: 16
---

# LangChain: Multi-agent patterns

> **Audience:** Anyone who has read "use multiple agents" and wanted to know which kind they actually need.

Part of the [LangChain course](/langchain/00-course-map/). **Each lesson starts with a short focus snippet** showing only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output shown above it.

There are three shapes, and they differ in more than their shape.

---

## Table of Contents

1. [Setup](#1-setup)
2. [Handoffs](#2-handoffs)
3. [Subagents](#3-subagents)
4. [Routers](#4-routers)
5. [Which one](#5-which-one)
6. [What to take away](#6-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.10 or newer
- [uv](https://docs.astral.sh/uv/) (or pip/venv — the imports are the same)
- An OpenAI-compatible API endpoint and API key (used in every section of this tutorial)

### Install dependencies

```bash
uv init langchain-multi-agent-demo
cd langchain-multi-agent-demo
uv add python-dotenv langchain-openai langchain langgraph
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

Every full script loads `.env` with `load_dotenv()` and builds the model the same way:

```python
model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)
```

This works with any OpenAI-compatible provider — change only the three `.env` values.

:::note
Model wording in final answers can vary between runs, and the router's classification is model-generated. The expected outputs below are from actual runs of the full scripts; each full script has `assert` lines for deterministic verification. Focus snippets assume the shared `model` setup above and any helpers defined in the full script.
:::

---

## 2. Handoffs

There is no `handoff()` helper in this version of LangChain. **A handoff is a tool that returns a `Command`.** The `Command` updates the state, and the agent reads that state to decide how to behave next. (`Command` is a graph primitive - see [the LangGraph API](/langgraph/15-langgraph/).)

`00_handoff.py` — focus on a tool that updates state and returns a `Command`:

```python
@tool
def transfer_to_specialist(runtime: ToolRuntime) -> Command:
    """Transfer the conversation to the specialist agent."""
    message = ToolMessage(
        content="Transferred to specialist", tool_call_id=runtime.tool_call_id
    )
    return Command(
        update={"messages": [message], "current_step": "specialist"}
    )
```

Expected output (`uv run 00_handoff.py`, final wording varies, full script below):

```text
message types: ['human', 'ai', 'tool', 'ai']
current_step: specialist
final: Since the device is under warranty, the repair will be handled at no cost to you — our warranty service will either repl
```

What to notice:

- There is no `handoff()` helper: a handoff is a tool that returns a `Command`, and the `Command` updates `current_step` in the agent's state.
- The `ToolMessage` is required — the same rule as in the [tools lesson](/langchain/10-tools/). The model asked a question (a tool call), and it expects an answer with the same id.
- `runtime: ToolRuntime` is injected by LangChain and is **not** exposed as a tool argument. The tool reads `runtime.tool_call_id` to answer the call correctly.
- `@dynamic_prompt` reads `request.state["current_step"]`: on the next turn the agent sees a different system prompt. **Nothing special happened to the agent** — it just saw different instructions.
- Handoffs are for **sequential constraints**: collect this before you are allowed to do that. Customer support is the classic case — get the warranty id before you offer a refund.

<details>
<summary>Full runnable script: <code>00_handoff.py</code></summary>

```python
import os

from dotenv import load_dotenv
from langchain.agents import AgentState, create_agent
from langchain.agents.middleware import dynamic_prompt
from langchain.tools import ToolRuntime, tool
from langchain_core.messages import ToolMessage
from langchain_openai import ChatOpenAI
from langgraph.types import Command

load_dotenv()

model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)


class SupportState(AgentState):
    """Agent state plus the current support step."""

    current_step: str


@tool
def transfer_to_specialist(runtime: ToolRuntime) -> Command:
    """Transfer the conversation to the specialist agent."""
    message = ToolMessage(
        content="Transferred to specialist", tool_call_id=runtime.tool_call_id
    )
    return Command(
        update={"messages": [message], "current_step": "specialist"}
    )


@dynamic_prompt
def instructions(request) -> str:
    if request.state.get("current_step") == "specialist":
        return "You are the specialist. The device is under warranty. Explain the repair in two sentences."
    return "You are intake. The customer has a broken phone screen. Use transfer_to_specialist to hand over."


agent = create_agent(
    model=model,
    tools=[transfer_to_specialist],
    state_schema=SupportState,
    middleware=[instructions],
)
result = agent.invoke(
    {"messages": [{"role": "user", "content": "My phone screen is cracked."}]}
)

print("message types:", [message.type for message in result["messages"]])
print("current_step:", result.get("current_step"))
final = result["messages"][-1].text
print("final:", final[:120])
assert result.get("current_step") == "specialist"
assert any(message.type == "tool" for message in result["messages"])
assert final.strip()
```

</details>

---

## 3. Subagents

A subagent is just another agent, wrapped as a tool.

`01_subagent.py` — focus on wrapping an agent as a tool:

```python
@tool("lookup_order")
def call_orders_agent(query: str) -> str:
    """Look up an order. Use this for anything about order status."""
    result = orders_agent.invoke(
        {"messages": [{"role": "user", "content": query}]}
    )
    return result["messages"][-1].content
```

Expected output (`uv run 01_subagent.py`, final wording varies, full script below):

```text
subagent type: CompiledStateGraph
tool name: lookup_order
message types: ['human', 'ai', 'tool', 'ai']
final: Order A-123 has been shipped and is due to arrive Friday.
```

What to notice:

- `orders_agent` is just another agent (`CompiledStateGraph`) with its own tool `lookup_order`.
- Wrapping it as a tool with `@tool("lookup_order")` gives the supervisor a single callable: the description and name are all the supervisor sees.
- The subagent starts with a **clean context**. It sees only the query the supervisor gives it, and nothing else — the supervisor's context window stays small, at the cost of having to pass in whatever the subagent needs.
- A supervisor can call several subagents in one turn, and LangChain runs those tool calls concurrently.

<details>
<summary>Full runnable script: <code>01_subagent.py</code></summary>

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
def lookup_order(order_id: str) -> str:
    """Look up an order in the customer database."""
    return f"Order {order_id}: shipped, arrives Friday."


orders_agent = create_agent(
    model=model,
    tools=[lookup_order],
    system_prompt="You look up orders. Answer with the facts only.",
)


@tool("lookup_order")
def call_orders_agent(query: str) -> str:
    """Look up an order. Use this for anything about order status."""
    result = orders_agent.invoke(
        {"messages": [{"role": "user", "content": query}]}
    )
    return result["messages"][-1].content


supervisor = create_agent(
    model=model,
    tools=[call_orders_agent],
    system_prompt="You are a support agent. Use the order tool for order questions. Keep the final answer short.",
)
result = supervisor.invoke(
    {"messages": [{"role": "user", "content": "Where is order A-123?"}]}
)

print("subagent type:", type(orders_agent).__name__)
print("tool name:", call_orders_agent.name)
print("message types:", [message.type for message in result["messages"]])
final = result["messages"][-1].text
print("final:", final)
assert type(orders_agent).__name__ == "CompiledStateGraph"
assert call_orders_agent.name == "lookup_order"
assert any(message.type == "tool" for message in result["messages"])
assert "A-123" in final
```

</details>

---

## 4. Routers

A router classifies the question and dispatches. It is **one step**, not a conversation.

`02_router.py` — focus on classifying the question and dispatching to one specialist:

```python
classifier = ChatPromptTemplate.from_template(
    "Classify the question with one word, 'billing' or 'technical'. Q: {question}"
) | model | StrOutputParser()

question = "How long do refunds take?"
label = classifier.invoke({"question": question}).strip().lower()
if "billing" in label:
    label = "billing"
elif "technical" in label:
    label = "technical"
chosen = billing if label == "billing" else technical
result = chosen.invoke({"messages": [{"role": "user", "content": question}]})
print(label, result["messages"][-1].text)
```

Expected output (`uv run 02_router.py`, final wording varies, full script below):

```text
label: billing
agent type: CompiledStateGraph
answer: Refunds are issued within **5 working days**.
```

What to notice:

- The router is a chain (`prompt | model | StrOutputParser()`) that returns one label, then a Python `if` chooses which agent to invoke.
- It is **one step**: the router keeps no state, and the user never talks to the specialist directly. A follow-up question has to be classified again from scratch.
- **A supervisor is not a router.** A supervisor is a full agent that maintains conversation context and decides which subagents to call across multiple turns. A router is a single classification step.
- A router costs one extra model call and gives you isolation; a supervisor costs more turns but can chain specialists together.

<details>
<summary>Full runnable script: <code>02_router.py</code></summary>

```python
import os

from dotenv import load_dotenv
from langchain.agents import create_agent
from langchain.tools import tool
from langchain_core.output_parsers import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate
from langchain_openai import ChatOpenAI

load_dotenv()

model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)


@tool
def billing_faq(question: str) -> str:
    """Answer a question about invoices, refunds and payments."""
    return "Billing answer: refunds are issued within 5 working days."


@tool
def technical_faq(question: str) -> str:
    """Answer a question about bugs, errors and the product itself."""
    return "Technical answer: check the logs for a stack trace."


classifier = (
    ChatPromptTemplate.from_template(
        "Classify the question with one word, 'billing' or 'technical'. Q: {question}"
    )
    | model
    | StrOutputParser()
)

billing = create_agent(
    model=model, tools=[billing_faq], system_prompt="You handle billing. Be brief."
)
technical = create_agent(
    model=model, tools=[technical_faq], system_prompt="You handle technical. Be brief."
)

question = "How long do refunds take?"
label = classifier.invoke({"question": question}).strip().lower()
if "billing" in label:
    label = "billing"
elif "technical" in label:
    label = "technical"
chosen = billing if label == "billing" else technical
result = chosen.invoke({"messages": [{"role": "user", "content": question}]})
answer = result["messages"][-1].text

print("label:", label)
print("agent type:", type(chosen).__name__)
print("answer:", answer)
assert label == "billing"
assert "5" in answer and "day" in answer.lower()
```

</details>

---

## 5. Which one

| | Handoff | Subagent | Router |
| --- | --- | --- | --- |
| The mechanism | a tool returns a `Command` | an agent wrapped as a tool | a classification step |
| Keeps conversation state | yes | the supervisor does | no |
| The user talks to | the agent | the supervisor | nobody |
| Cost | one agent | two models per call | one extra model call |
| Use for | sequential constraints | distinct domains | a clean split |

### And the thing to check first

Before reaching for any of them, ask whether a **single agent with the right tools** is enough. It very often is.

Multi-agent is worth the complexity when you have one of these:

- **Context management** - the knowledge is too big for one context window, and you want to surface only the relevant part.
- **Distributed development** - different teams own different capabilities.
- **Different models** - one step genuinely needs a different model than another.

If none of those apply, one agent with five tools beats two agents and a router.

---

## 6. What to take away

- **A handoff is a tool that returns a `Command`** and updates state; a `@dynamic_prompt` middleware reads that state on the next turn.
- **A subagent is another agent wrapped as a tool**; it starts with a clean context, so pass it everything it needs.
- **A router is one classification step** with no conversation state; a supervisor is a full agent that keeps state.
- **Try a single agent with the right tools first** — split into multiple agents only for context limits, team ownership, or genuinely different models.

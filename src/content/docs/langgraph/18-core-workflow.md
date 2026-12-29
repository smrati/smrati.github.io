---
title: "LangGraph: The Core Workflow"
description: "Nodes, edges and routing - the core workflow of a LangGraph app, built up one lesson at a time, from a single node to a conversational agent"
date: 2026-12-29
sidebar:
  order: 2
---

# LangGraph: The Core Workflow

> **Audience:** Anyone who has used `create_agent` and wants to see the graph it builds underneath - written out, one node at a time.

Part of the [LangGraph course](/langgraph/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output shown above it.

This is the walkthrough: six lessons that build a graph from nothing up to a conversational agent. The [API lesson](/langgraph/15-langgraph/) is the reference for the same ground — nodes, edges, reducers — and goes deeper on each of them. Read this one first if the vocabulary is new, and return to it when you want the details.

---

## Table of Contents

1. [Setup](#1-setup)
2. [The actor: review of LangChain primitives](#2-the-actor-review-of-langchain-primitives)
3. [The path: simple, non-cyclical sequences](#3-the-path-simple-non-cyclical-sequences)
4. [The decision maker: the conditional router](#4-the-decision-maker-the-conditional-router)
5. [Practical application: a conversational agent](#5-practical-application-a-conversational-agent)
6. [Demo: the conditional edge](#6-demo-the-conditional-edge)
7. [Lab: the search-or-answer agent](#7-lab-the-search-or-answer-agent)
8. [Test yourself](#8-test-yourself)
9. [What to take away](#9-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.10 or newer
- [uv](https://docs.astral.sh/uv/) (or pip/venv — the imports are the same)
- An OpenAI-compatible API endpoint and API key (needed for sections 2 and 5; sections 3, 4, 6 and 7 need no API key)

### Install dependencies

```bash
uv init langgraph-core-workflow-demo
cd langgraph-core-workflow-demo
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
Model wording in final answers can vary between runs. The expected outputs below are from actual runs of the full scripts; each full script has `assert` lines for deterministic verification. Focus snippets assume the shared `model` setup above and any helpers defined in the full script for that section.
:::

---

## 2. The actor: review of LangChain primitives

A graph is not a thing you talk to. It is a thing that runs — and the thing it runs is the same model, messages and tools you already use in LangChain. That is the first thing to be clear about, so this lesson is a review rather than a new idea.

`00_review_primitives.py` — focus on the model as a callable that *asks* for tools instead of running them (assumes `model`, `get_weather` and the message classes from the full script):

```python
reply = model.invoke(
    [
        SystemMessage(content="Answer in one short sentence."),
        HumanMessage(content="What is LangGraph?"),
    ]
)
assert reply.type == "ai"

decision = model.bind_tools([get_weather], tool_choice="auto").invoke(
    [HumanMessage(content="What is the weather in Paris?")]
)
assert decision.tool_calls
```

Expected output (`uv run 00_review_primitives.py`, model wording varies between runs, full script below):

```text
model: ChatOpenAI
message types: ['system', 'human', 'ai', 'tool']
reply type: ai
reply: LangGraph is an open-source framework for building stateful, graph-based AI agent workflows with persistence, streaming,
decision type: ai
tool calls: [('get_weather', {'city': 'Paris'})]
```

What to notice:

- **The model is a callable.** It takes messages and returns a message. It knows nothing about graphs — it is the actor, not the plot.
- **A conversation is a list of messages, and each message has a type.** `system`, `human`, `ai`, `tool`. A graph carries that list from node to node; it does not rewrite it.
- **The model does not run the tool — it asks for it.** The reply is still an `AIMessage`. What is new is the `tool_calls` attribute on it: a list of requests the model is making.
- Something has to decide what happens next, and something has to run it. That is the graph's whole job, and it is what the next four lessons are about.

<details>
<summary>Full runnable script: <code>00_review_primitives.py</code></summary>

```python
import os

from dotenv import load_dotenv
from langchain.tools import tool
from langchain_core.messages import AIMessage, HumanMessage, SystemMessage, ToolMessage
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


print("model:", type(model).__name__)
print(
    "message types:",
    [
        SystemMessage(content="You are precise.").type,
        HumanMessage(content="What is LangGraph?").type,
        AIMessage(content="It is a graph library.").type,
        ToolMessage(content="22C", tool_call_id="call_1").type,
    ],
)

reply = model.invoke(
    [
        SystemMessage(content="Answer in one short sentence."),
        HumanMessage(content="What is LangGraph?"),
    ]
)
print("reply type:", reply.type)
print("reply:", reply.content[:120])
assert reply.type == "ai"

decision = model.bind_tools([get_weather], tool_choice="auto").invoke(
    [
        SystemMessage(content="Use the weather tool when asked about the weather."),
        HumanMessage(content="What is the weather in Paris?"),
    ]
)
print("decision type:", decision.type)
print("tool calls:", [(c["name"], c["args"]) for c in decision.tool_calls])
assert decision.type == "ai" and decision.tool_calls
assert decision.tool_calls[0]["name"] == "get_weather"
```

</details>

If you want the primitives on their own: [models](/langchain/01-models/), [messages](/langchain/02-messages/) and [tools](/langchain/10-tools/).

---

## 3. The path: simple, non-cyclical sequences

The simplest graph is a path: one node, an entry and an exit, and no decisions in it.

`01_sequence.py` — focus on wiring nodes with unconditional edges (assumes `State`, `receive` and `answer` from the full script):

```python
class State(TypedDict):
    question: str
    answer: str
    steps: Annotated[list[str], operator.add]

builder = StateGraph(State)
builder.add_node("receive", receive)
builder.add_node("answer", answer)
builder.add_edge(START, "receive")
builder.add_edge("receive", "answer")
builder.add_edge("answer", END)
graph = builder.compile()
```

Expected output (`uv run 01_sequence.py`, deterministic, full script below):

```text
answer: The answer to 'What is the meaning of life?' is 42.
steps: ['received', 'answered']
edges: [('__start__', 'receive', False), ('receive', 'answer', False), ('answer', '__end__', False)]
```

What to notice:

- **A node takes the state and returns a partial update** — the keys it changed, not the whole state. That is what makes a node composable: it only has to say what it changed.
- **`steps` has a reducer,** so each node appends to the trail instead of replacing it. Without one, the last node would wipe out the steps before it — the [API lesson](/langgraph/15-langgraph/#2-reducers) covers reducers in full.
- **`START` and `END` are the entry and the exit.** `add_edge` is unconditional: the graph always takes it.
- Every edge is non-conditional, because there is nothing to decide — the next lesson is about the decision.

<details>
<summary>Full runnable script: <code>01_sequence.py</code></summary>

```python
import operator
from typing import Annotated, TypedDict

from langgraph.graph import END, START, StateGraph


class State(TypedDict):
    question: str
    answer: str
    steps: Annotated[list[str], operator.add]


def receive(state: State) -> dict:
    return {"question": state["question"], "steps": ["received"]}


def answer(state: State) -> dict:
    return {
        "answer": f"The answer to '{state['question']}' is 42.",
        "steps": ["answered"],
    }


builder = StateGraph(State)
builder.add_node("receive", receive)
builder.add_node("answer", answer)
builder.add_edge(START, "receive")
builder.add_edge("receive", "answer")
builder.add_edge("answer", END)
graph = builder.compile()

result = graph.invoke({"question": "What is the meaning of life?"})
print("answer:", result["answer"])
print("steps:", result["steps"])
print(
    "edges:",
    [(edge.source, edge.target, edge.conditional) for edge in graph.get_graph().edges],
)
assert result["steps"] == ["received", "answered"]
assert all(not edge.conditional for edge in graph.get_graph().edges)
```

</details>

The graph, drawn:

```mermaid
graph TD;
	__start__([<p>__start__</p>]):::first
	receive(receive)
	answer(answer)
	__end__([<p>__end__</p>]):::last
	__start__ --> receive;
	receive --> answer;
	answer --> __end__;
	classDef default fill:#f2f0ff,line-height:1.2
	classDef first fill-opacity:0
	classDef last fill:#bfb6fc
```

---

## 4. The decision maker: the conditional router

A path that always does the same thing is not much of a workflow. The moment the graph can choose, it needs a second kind of function.

`02_conditional_router.py` — focus on the routing function and its path map (assumes `State`, `retrieve_documents`, the nodes and `builder` from the full script):

```python
def route_documents(state: State) -> str:
    return "found" if state["documents"] else "not_found"

builder.add_conditional_edges(
    "retrieve",
    route_documents,
    {"found": "generate", "not_found": "no_answer"},
)
```

Expected output (`uv run 02_conditional_router.py`, deterministic, full script below):

```text
What is Kubernetes? -> Based on the documents:
Kubernetes is a container orchestration platform.
What is Rust? -> Sorry, I couldn't find relevant documents.
conditional edges: [('retrieve', 'generate', 'found'), ('retrieve', 'no_answer', 'not_found')]
```

What to notice:

- **A node returns a `dict` — a state update. A routing function returns a `str` — the name of the next node.** The return type tells you which one you are looking at.
- The routing function changes the path and never touches the state.
- The third argument of `add_conditional_edges` is the **path map**: it says which node each return value leads to. Without it, LangGraph uses the returned string as the node name directly — the [API lesson](/langgraph/15-langgraph/#3-conditional-edges) explains why a path map is worth the extra line.
- **`STOPWORDS` is not decoration.** Match every word of the question and "What is Kubernetes?" also matches "Docker **is** used to containerize applications."
- **`strip("?.,!")` is not decoration either.** Without it the word is `kubernetes?`, which never matches `Kubernetes is ...`, and every question looks like a miss.
- Both branches show up in the diagram because each route points at a different node.

<details>
<summary>Full runnable script: <code>02_conditional_router.py</code></summary>

```python
from typing import TypedDict

from langgraph.graph import END, START, StateGraph

DOCUMENTS = [
    "Kubernetes is a container orchestration platform.",
    "Docker is used to containerize applications.",
    "LangGraph helps build stateful AI agent workflows.",
]
STOPWORDS = {"what", "is", "a", "the", "do", "you", "tell", "me", "about"}


class State(TypedDict):
    question: str
    documents: list[str]
    answer: str


def retrieve_documents(state: State) -> dict:
    words = {w.strip("?.,!").lower() for w in state["question"].split()} - STOPWORDS
    matches = [doc for doc in DOCUMENTS if any(w in doc.lower() for w in words)]
    return {"documents": matches}


def route_documents(state: State) -> str:
    return "found" if state["documents"] else "not_found"


def generate_answer(state: State) -> dict:
    return {"answer": "Based on the documents:\n" + "\n".join(state["documents"])}


def no_answer(state: State) -> dict:
    return {"answer": "Sorry, I couldn't find relevant documents."}


builder = StateGraph(State)
builder.add_node("retrieve", retrieve_documents)
builder.add_node("generate", generate_answer)
builder.add_node("no_answer", no_answer)
builder.add_edge(START, "retrieve")
builder.add_conditional_edges(
    "retrieve",
    route_documents,
    {"found": "generate", "not_found": "no_answer"},
)
builder.add_edge("generate", END)
builder.add_edge("no_answer", END)
graph = builder.compile()

results = {
    question: graph.invoke({"question": question})
    for question in ("What is Kubernetes?", "What is Rust?")
}
for question, result in results.items():
    print(question, "->", result["answer"])
edges = sorted(
    (e.source, e.target, e.data) for e in graph.get_graph().edges if e.conditional
)
print("conditional edges:", edges)
assert "Kubernetes" in results["What is Kubernetes?"]["answer"]
assert results["What is Rust?"]["answer"] == "Sorry, I couldn't find relevant documents."
```

</details>

The same graph, two questions, two different endings. The routing function is the only thing that changed the path.

The graph, drawn:

```mermaid
graph TD;
	__start__([<p>__start__</p>]):::first
	retrieve(retrieve)
	generate(generate)
	no_answer(no_answer)
	__end__([<p>__end__</p>]):::last
	__start__ --> retrieve;
	retrieve -. &nbsp;found&nbsp; .-> generate;
	retrieve -. &nbsp;not_found&nbsp; .-> no_answer;
	generate --> __end__;
	no_answer --> __end__;
	classDef default fill:#f2f0ff,line-height:1.2
	classDef first fill-opacity:0
	classDef last fill:#bfb6fc
```

| Function                | Role             | Return type                |
| ----------------------- | ---------------- | -------------------------- |
| `retrieve_documents()`  | Node             | `dict` - a state update   |
| `route_documents()`     | Routing function | `str` - a routing decision |

---

## 5. Practical application: a conversational agent

Everything so far has been a graph about a question. Now put the actor from lesson 2 into a graph, and you have the thing most people are actually building: an agent that talks.

`03_conversational_agent.py` — focus on the agent loop wired with `add_messages` and a conditional edge back to `chat` (assumes `State`, `chat`, `run_tools` and `route_after_chat` from the full script):

```python
class State(TypedDict):
    messages: Annotated[list[AnyMessage], add_messages]

builder = StateGraph(State)
builder.add_node("chat", chat)
builder.add_node("tools", run_tools)
builder.add_edge(START, "chat")
builder.add_conditional_edges("chat", route_after_chat, {"tools": "tools", "done": END})
builder.add_edge("tools", "chat")
graph = builder.compile()
```

Expected output (`uv run 03_conversational_agent.py`, final model wording varies, full script below):

```text
message types: ['human', 'ai', 'tool', 'ai']
final: The weather in Paris is currently **22°C and sunny** ☀️

A pleasant day to be out in the city!
```

What to notice:

- **`messages` has a reducer, `add_messages`,** so a node that returns a message **appends** to the history instead of replacing it. Without the reducer, `run_tools()` returning one `ToolMessage` would leave the history with a single message, and the model would never see the question it was asked.
- **`add_messages` is the reducer you will actually use for messages.** It appends, and it updates in place when a message has the same id.
- **`"tools"` points back at `"chat"`.** That is the agent loop, and it is a **cycle** in the graph — lesson 3 built a path with no cycle in it.
- The message flow is four messages: the question, the tool call, the tool result, and the answer. The model **asked** for the tool and the `tool_calls` attribute carries the request; its `content` may be empty or a sentence before it calls, but the routing function looks at `tool_calls`.

<details>
<summary>Full runnable script: <code>03_conversational_agent.py</code></summary>

```python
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


TOOLS = {"get_weather": get_weather}
model_with_tools = model.bind_tools(list(TOOLS.values()), tool_choice="auto")


class State(TypedDict):
    messages: Annotated[list[AnyMessage], add_messages]


def chat(state: State) -> dict:
    return {"messages": [model_with_tools.invoke(state["messages"])]}


def run_tools(state: State) -> dict:
    replies = [
        ToolMessage(
            content=TOOLS[call["name"]].invoke(call["args"]),
            tool_call_id=call["id"],
        )
        for call in state["messages"][-1].tool_calls
    ]
    return {"messages": replies}


def route_after_chat(state: State) -> str:
    return "tools" if getattr(state["messages"][-1], "tool_calls", []) else "done"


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
print("message types:", [message.type for message in result["messages"]])
final = result["messages"][-1]
print("final:", final.text)
assert "tool" in [message.type for message in result["messages"]]
assert "22" in final.text and "Paris" in final.text
```

</details>

The graph, drawn:

```mermaid
graph TD;
	__start__([<p>__start__</p>]):::first
	chat(chat)
	tools(tools)
	__end__([<p>__end__</p>]):::last
	__start__ --> chat;
	chat -. &nbsp;done&nbsp; .-> __end__;
	chat -.-> tools;
	tools --> chat;
	classDef default fill:#f2f0ff,line-height:1.2
	classDef first fill-opacity:0
	classDef last fill:#bfb6fc
```

The edge from `tools` back to `chat` is the cycle. The dotted edge is the decision: run the tools, or finish.

### The same graph, compiled for you

```python
from langchain.agents import create_agent

agent = create_agent(model=model, tools=[get_weather])
```

That is the [agents lesson](/langchain/11-agents/), and it is the same graph: state, nodes, routing function and all, compiled for you. Building it by hand is how you see what the compiler does for you, and how you change it when the compiler is not enough — a guard in front of the model, a second routing function, a state key the agent does not know about.

---

## 6. Demo: the conditional edge

A conditional edge is an edge whose target depends on the state. The demo puts two of them in one graph, with a guard node in front of the expensive work.

`04_conditional_edge_demo.py` — focus on the guard node and its conditional edge (assumes `State`, `builder` and `no_answer` from the full script):

```python
def validate_question(state: State) -> dict:
    return {"question_is_valid": bool(state["question"].strip())}

def route_validation(state: State) -> str:
    return "valid" if state.get("question_is_valid", False) else "invalid"

builder.add_conditional_edges(
    "validate", route_validation, {"valid": "retrieve", "invalid": "no_answer"}
)
```

Expected output (`uv run 04_conditional_edge_demo.py`, deterministic, full script below):

```text
invalid: False | Sorry, I couldn't find relevant documents.
invalid keys: ['answer', 'question', 'question_is_valid']
valid: True | ['Kubernetes is a container orchestration platform.']
```

What to notice:

- **The guard is cheap — it reads a string and writes a bool. The node it guards is not.** So the invalid branch skips the expensive work entirely. Nothing was searched for, and nothing was paid for.
- **A key that only some branches write is missing from the result.** `documents` is in the state, but the invalid branch never wrote it, so `result["documents"]` raises `KeyError`. The graph is not wrong — the node that owns that key simply did not run.
- Read it with `result.get("documents", [])`, or declare it `NotRequired`. A `TypedDict` is a promise about the shape of the state, and a key that only one branch writes breaks that promise.
- **`question_is_valid` is `NotRequired`** because the routing function reads it and nothing has written it yet. `state.get()` is how you read a key that might not be there.
- **A node can have more than one outgoing edge** — the graph decides which one it takes at run time.
- `invalid` and `not_found` both point at `no_answer`, and both edges are in the picture. They come from different nodes, so they do not collapse.

<details>
<summary>Full runnable script: <code>04_conditional_edge_demo.py</code></summary>

```python
from typing import NotRequired, TypedDict

from langgraph.graph import END, START, StateGraph

DOCUMENTS = [
    "Kubernetes is a container orchestration platform.",
    "Docker is used to containerize applications.",
]
STOPWORDS = {"what", "is", "a", "the"}


class State(TypedDict):
    question: str
    documents: list[str]
    answer: str
    question_is_valid: NotRequired[bool]


def validate_question(state: State) -> dict:
    return {"question_is_valid": bool(state["question"].strip())}


def route_validation(state: State) -> str:
    return "valid" if state.get("question_is_valid", False) else "invalid"


def retrieve_documents(state: State) -> dict:
    words = {w.strip("?.,!").lower() for w in state["question"].split()} - STOPWORDS
    matches = [doc for doc in DOCUMENTS if any(w in doc.lower() for w in words)]
    return {"documents": matches}


def route_documents(state: State) -> str:
    return "found" if state["documents"] else "not_found"


def generate_answer(state: State) -> dict:
    return {"answer": "\n".join(state["documents"])}


def no_answer(state: State) -> dict:
    return {"answer": "Sorry, I couldn't find relevant documents."}


builder = StateGraph(State)
builder.add_node("validate", validate_question)
builder.add_node("retrieve", retrieve_documents)
builder.add_node("generate", generate_answer)
builder.add_node("no_answer", no_answer)
builder.add_edge(START, "validate")
builder.add_conditional_edges("validate", route_validation, {"valid": "retrieve", "invalid": "no_answer"})
builder.add_conditional_edges("retrieve", route_documents, {"found": "generate", "not_found": "no_answer"})
builder.add_edge("generate", END)
builder.add_edge("no_answer", END)
graph = builder.compile()

invalid = graph.invoke({"question": "   "})
print("invalid:", invalid["question_is_valid"], "|", invalid["answer"])
print("invalid keys:", sorted(invalid))
assert invalid["question_is_valid"] is False and "documents" not in invalid
valid = graph.invoke({"question": "What is Kubernetes?"})
print("valid:", valid["question_is_valid"], "|", valid["documents"])
assert valid["question_is_valid"] is True and valid["documents"]
```

</details>

The graph, drawn:

```mermaid
graph TD;
	__start__([<p>__start__</p>]):::first
	validate(validate)
	retrieve(retrieve)
	generate(generate)
	no_answer(no_answer)
	__end__([<p>__end__</p>]):::last
	__start__ --> validate;
	retrieve -. &nbsp;found&nbsp; .-> generate;
	retrieve -. &nbsp;not_found&nbsp; .-> no_answer;
	validate -. &nbsp;invalid&nbsp; .-> no_answer;
	validate -. &nbsp;valid&nbsp; .-> retrieve;
	generate --> __end__;
	no_answer --> __end__;
	classDef default fill:#f2f0ff,line-height:1.2
	classDef first fill-opacity:0
	classDef last fill:#bfb6fc
```

### The picture and the code

`invalid` and `not_found` both point at `no_answer`, and both edges are in the picture. They come from different nodes, so they do not collapse.

The collapse happens when **one** node has two routes to the **same** target. The lab's graph has that, and the diagram drops a branch that the code still has.

One more thing about pictures: `draw_mermaid()` is local and free. `draw_mermaid_png()` posts the diagram to the [mermaid.ink](https://mermaid.ink) API and needs network access to do it. That is fine for a diagram in a README and a bad idea in a build step.

---

## 7. Lab: the search-or-answer agent

The lab is the shape most real graphs end up in: **search, and if that fails, try again, and if that fails too, give up.**

`05_search_or_answer.py` — focus on the retry routing function and its path map (assumes `State`, `MAX_ATTEMPTS` and `builder` from the full script):

```python
def check_attempts(state: State) -> str:
    if state.get("found", False):
        return "found"
    if state.get("attempts", 0) < MAX_ATTEMPTS:
        return "retry"
    return "exhausted"

builder.add_conditional_edges(
    "retrieve",
    check_attempts,
    {"found": "reply", "retry": "retrieve", "exhausted": "reply"},
)
```

Expected output (`uv run 05_search_or_answer.py`, deterministic, full script below):

```text
found: Docker is used to containerize applications. 1 True
missing: No answer found 2 False
conditional edges: [('retrieve', 'reply', 'exhausted'), ('retrieve', 'retrieve', 'retry')]
```

What to notice:

- **The counter goes up on every call, including the successful one.** So it counts **attempts**, not retries — which is why the field is named `attempts` and not `retry_count`. A name that lies is a bug waiting for the next reader.
- **`"retry": "retrieve"` is the whole mechanism.** The graph goes back to the node it just ran, and the counter is what stops it.
- **The state ended the loop, not the recursion limit.** `GraphRecursionError` is the backstop for a loop you forgot to close, not the plan.
- `attempts` and `found` are `NotRequired`; the first node reads them before anything has written them, so `state.get()` is the safe way to read them.
- **There is no `found` edge.** `found` and `exhausted` both point at `reply`, so LangGraph builds one edge per target node and keeps the alphabetically first label — `exhausted` beats `found`. Nothing breaks, because both routes arrive at the same node; only the picture is lossy.

<details>
<summary>Full runnable script: <code>05_search_or_answer.py</code></summary>

```python
from typing import NotRequired, TypedDict

from langgraph.graph import END, START, StateGraph

DOCUMENTS = [
    "Kubernetes is a container orchestration platform.",
    "Docker is used to containerize applications.",
]
STOPWORDS = {"what", "is", "a", "the"}
MAX_ATTEMPTS = 2


class State(TypedDict):
    question: str
    documents: list[str]
    answer: str
    attempts: NotRequired[int]
    found: NotRequired[bool]


def retrieve_documents(state: State) -> dict:
    attempts = state.get("attempts", 0) + 1
    words = {w.strip("?.,!").lower() for w in state["question"].split()} - STOPWORDS
    matches = [doc for doc in DOCUMENTS if any(w in doc.lower() for w in words)]
    return {"documents": matches, "found": bool(matches), "attempts": attempts}


def reply(state: State) -> dict:
    if state.get("found", False):
        return {"answer": "\n".join(state["documents"])}
    return {"answer": "No answer found"}


def check_attempts(state: State) -> str:
    if state.get("found", False):
        return "found"
    if state.get("attempts", 0) < MAX_ATTEMPTS:
        return "retry"
    return "exhausted"


builder = StateGraph(State)
builder.add_node("retrieve", retrieve_documents)
builder.add_node("reply", reply)
builder.add_edge(START, "retrieve")
builder.add_conditional_edges("retrieve", check_attempts, {"found": "reply", "retry": "retrieve", "exhausted": "reply"})
builder.add_edge("reply", END)
graph = builder.compile()

found = graph.invoke({"question": "What is Docker?"})
print("found:", found["answer"], found["attempts"], found["found"])
assert found["attempts"] == 1 and found["found"] is True

missing = graph.invoke({"question": "What is Rust?"})
print("missing:", missing["answer"], missing["attempts"], missing["found"])
assert missing["attempts"] == 2 and missing["found"] is False

edges = sorted((e.source, e.target, e.data) for e in graph.get_graph().edges if e.conditional)
print("conditional edges:", edges)
assert ("retrieve", "reply", "exhausted") in edges
assert not any(label == "found" for _, _, label in edges)
```

</details>

The graph, drawn:

```mermaid
graph TD;
	__start__([<p>__start__</p>]):::first
	retrieve(retrieve)
	reply(reply)
	__end__([<p>__end__</p>]):::last
	__start__ --> retrieve;
	retrieve -. &nbsp;exhausted&nbsp; .-> reply;
	reply --> __end__;
	retrieve -. &nbsp;retry&nbsp; .-> retrieve;
	classDef default fill:#f2f0ff,line-height:1.2
	classDef first fill-opacity:0
	classDef last fill:#bfb6fc
```

### When the diagram hides a branch

There is no `found` edge. `found` and `exhausted` both point at `reply`, so LangGraph builds one edge per target node, and the two routes collapse into a single edge. The label that survives is the alphabetically first one — `exhausted` beats `found`.

Nothing breaks at run time, because both routes arrive at the same node. But the picture now shows one branch where the code has two, and that is how a diagram starts lying to you.

The fix is to point two routes at two different nodes, or to accept that the diagram is lossy and read the path map instead.

---

## 8. Test yourself

<div class="quiz" data-answers="b,a,c,d,b,a">
	<fieldset class="quiz__q">
		<legend><strong>Q1.</strong> The model replies with a tool call. Who runs the tool?</legend>
		<label><input type="radio" name="q1" value="a"> The model, in the same call</label>
		<label><input type="radio" name="q1" value="b"> The graph, in a node the routing function points at</label>
		<label><input type="radio" name="q1" value="c"> The client library, automatically</label>
		<label><input type="radio" name="q1" value="d"> Nobody - the tool call is the answer</label>
	</fieldset>
	<fieldset class="quiz__q">
		<legend><strong>Q2.</strong> What does a node return?</legend>
		<label><input type="radio" name="q2" value="a"> A partial state update - the keys it changed</label>
		<label><input type="radio" name="q2" value="b"> The whole state, with every key filled in</label>
		<label><input type="radio" name="q2" value="c"> The name of the next node</label>
		<label><input type="radio" name="q2" value="d"> Nothing - nodes write to the state directly</label>
	</fieldset>
	<fieldset class="quiz__q">
		<legend><strong>Q3.</strong> What does a routing function return?</legend>
		<label><input type="radio" name="q3" value="a"> A state update</label>
		<label><input type="radio" name="q3" value="b"> A list of nodes to run next</label>
		<label><input type="radio" name="q3" value="c"> The name of the next node</label>
		<label><input type="radio" name="q3" value="d"> A boolean</label>
	</fieldset>
	<fieldset class="quiz__q">
		<legend><strong>Q4.</strong> In the conversational agent, why does the history grow instead of being replaced?</legend>
		<label><input type="radio" name="q4" value="a"> Because the state is a list</label>
		<label><input type="radio" name="q4" value="b"> Because the model returns the whole history</label>
		<label><input type="radio" name="q4" value="c"> Because the graph copies the state before each node</label>
		<label><input type="radio" name="q4" value="d"> Because <code>messages</code> has the <code>add_messages</code> reducer</label>
	</fieldset>
	<fieldset class="quiz__q">
		<legend><strong>Q5.</strong> One node has two routes to the same target node. How many edges does the diagram show?</legend>
		<label><input type="radio" name="q5" value="a"> Two - one per route</label>
		<label><input type="radio" name="q5" value="b"> One - LangGraph builds one edge per target node</label>
		<label><input type="radio" name="q5" value="c"> Zero - the routes collapse into the path map</label>
		<label><input type="radio" name="q5" value="d"> It depends on the renderer</label>
	</fieldset>
	<fieldset class="quiz__q">
		<legend><strong>Q6.</strong> The routing function always returns the same route, and nothing in the state changes. What happens?</legend>
		<label><input type="radio" name="q6" value="a"> The graph raises <code>GraphRecursionError</code></label>
		<label><input type="radio" name="q6" value="b"> The graph runs for ever, quietly</label>
		<label><input type="radio" name="q6" value="c"> The graph ends immediately</label>
		<label><input type="radio" name="q6" value="d"> LangGraph notices and stops the loop</label>
	</fieldset>
	<div class="quiz__bar">
		<button type="button" class="quiz__check">Check my answers</button>
		<span class="quiz__count" aria-live="polite">0/6 answered</span>
	</div>
	<p class="quiz__score" aria-live="polite" hidden></p>
</div>

<script>
	(() => {
		const quiz = document.querySelector('.quiz');
		if (!quiz) return;
		const answers = quiz.dataset.answers.split(',');
		const questions = [...quiz.querySelectorAll('.quiz__q')];
		const count = quiz.querySelector('.quiz__count');
		const score = quiz.querySelector('.quiz__score');
		const updateCount = () => {
			const answered = questions.filter((q) => q.querySelector('input:checked')).length;
			count.textContent = `${answered}/${questions.length} answered`;
		};
		quiz.addEventListener('change', updateCount);
		quiz.querySelector('.quiz__check').addEventListener('click', () => {
			let correct = 0;
			questions.forEach((q, i) => {
				const picked = q.querySelector('input:checked');
				const ok = picked !== null && picked.value === answers[i];
				if (ok) correct += 1;
				q.dataset.result = picked ? (ok ? 'correct' : 'wrong') : 'unanswered';
			});
			score.hidden = false;
			score.textContent = `${correct}/${questions.length} correct. The answer is explained below.`;
		});
		updateCount();
	})();
</script>

**Q1 is B.** The model only asks. The tool call is data on the `AIMessage` - `tool_calls` - and something has to read it and run the tool. In a hand-built graph that is a node, and the routing function is what points at it.

**Q2 is A.** A node returns a partial update: the keys it changed. The graph merges it into the shared state. A node that returned the whole state would overwrite keys it knows nothing about.

**Q3 is C.** A routing function returns the name of the next node - a string, or any other hashable the path map uses as a key. It never updates the state.

**Q4 is D.** `Annotated[list[AnyMessage], add_messages]` is the reducer. It appends, and it updates in place when a message has the same id. Without it, `run_tools()` returning one `ToolMessage` would leave the history with a single message, and the model would never see the question.

**Q5 is B.** LangGraph builds one edge per target node, so two routes from the same node to the same target collapse into one edge - and the label that survives is the alphabetically first. The graph still runs both routes correctly; only the picture is lossy.

**Q6 is A.** The recursion limit is the backstop for a loop you forgot to close:

```text
GraphRecursionError: Recursion limit of 10007 reached without hitting a stop condition.
```

The fix is not to raise the limit. It is to give the loop a way out - a counter in the state, like [section 7](#7-lab-the-search-or-answer-agent), or a state change that leads somewhere else.

---

## 9. What to take away

- **A graph runs the same primitives you already use** - a model, messages, and tool calls. The model asks for the tool; the graph runs it.
- **A node returns a partial update,** not the whole state.
- **A routing function returns a decision,** and the return type tells you which one you are reading.
- **The path map says where each decision leads.** Without one, the returned string is the node name.
- **`add_messages` is the reducer for messages,** and without it the history is replaced rather than appended to.
- **A conditional edge can come out of any node,** and one node can have several.
- **A guard node runs before the expensive work,** and its invalid branch skips that work entirely.
- **A key that only some branches write is missing from the result.** Read it with `.get()`.
- **A counter in the state can end a loop.** Then the graph stops on its own terms, not at the recursion limit.
- **Two routes to one node collapse into one edge,** and the diagram loses a branch.
- **`create_agent()` compiles the graph you just built.** Writing it by hand is how you see what the compiler does, and how you change it when the compiler is not enough.

---
title: "LangGraph: The Core Workflow"
description: Nodes, edges and routing - the core workflow of a LangGraph app, built up one lesson at a time, from a single node to a conversational agent
date: 2026-12-09
sidebar:
  order: 2
---

# LangGraph: The Core Workflow

> **Audience:** Anyone who has used `create_agent` and wants to see the graph it builds underneath - written out, one node at a time.

Part of the [LangGraph course](/langgraph/00-course-map/). This is the walkthrough: six lessons that build a graph from nothing up to a conversational agent. The [API lesson](/langgraph/15-langgraph/) is the reference for the same ground - nodes, edges, reducers - and it goes deeper on each of them. Read this one first if the vocabulary is new, and go back to it when you want the details.

Six scripts in `course/18_core_workflow/`. **Every lesson below shows the whole script**, so you can copy one block into a file and run it - the command is printed above it. Each script prints numbered sections and labels its own output, so running it teaches the lesson without you having to read the article first.

---

## Table of Contents

1. [The actor: review of LangChain primitives](#1-the-actor-review-of-langchain-primitives)
2. [The path: simple, non-cyclical sequences](#2-the-path-simple-non-cyclical-sequences)
3. [The decision maker: the conditional router](#3-the-decision-maker-the-conditional-router)
4. [Practical application: a conversational agent](#4-practical-application-a-conversational-agent)
5. [Demo: the conditional edge](#5-demo-the-conditional-edge)
6. [Lab: the search-or-answer agent](#6-lab-the-search-or-answer-agent)

---

## 1. The actor: review of LangChain primitives

A graph is not a thing you talk to. It is a thing that runs - and the thing it runs is the same model, messages and tools you already use in LangChain. That is the first thing to be clear about, so this lesson is a review rather than a new idea.

The script - `course/18_core_workflow/00_review_primitives.py`:

```bash
uv run python course/18_core_workflow/00_review_primitives.py
```

```python
"""The actor: a review of the LangChain primitives a graph is built from.

    uv run python course/18_core_workflow/00_review_primitives.py
"""

from __future__ import annotations

from langchain_core.messages import AIMessage, HumanMessage, SystemMessage, ToolMessage
from langchain.tools import tool

from _common import chat_model


@tool
def get_weather(city: str) -> str:
    """Get the current weather for a city."""
    return f"It is 22C and sunny in {city}."


def main() -> None:
    # --- 1. the model -----------------------------------------------------------
    print("== 1. the model ==")
    model = chat_model()
    print("  type ->", type(model).__name__)
    print("  A model is a callable. It takes messages and returns a message.")
    print("  It knows nothing about graphs - it is the actor, not the plot.")

    # --- 2. the messages --------------------------------------------------------
    print("\n== 2. the messages ==")
    print("  A conversation is a list of messages, and each message has a type.")
    print("  system ->", SystemMessage(content="You are precise.").type)
    print("  human  ->", HumanMessage(content="What is LangGraph?").type)
    print("  ai     ->", AIMessage(content="It is a graph library.").type)
    print("  tool   ->", ToolMessage(content="22C", tool_call_id="call_1").type)
    print("  A graph carries this list from node to node. It does not rewrite it.")

    # --- 3. the model in a loop -------------------------------------------------
    print("\n== 3. the model in a loop ==")
    reply = model.invoke(
        [
            SystemMessage(content="Answer in one short sentence."),
            HumanMessage(content="What is LangGraph?"),
        ]
    )
    print("  reply type ->", reply.type)
    print("  reply      ->", reply.content[:160])
    print("  The wording comes from the model, so it changes between runs.")
    print("  The type does not.")

    # --- 4. the tool call -------------------------------------------------------
    print("\n== 4. the tool call ==")
    tools = model.bind_tools([get_weather], tool_choice="auto")
    decision = tools.invoke(
        [
            SystemMessage(content="Use the weather tool when asked about the weather."),
            HumanMessage(content="What is the weather in Paris?"),
        ]
    )
    print("  reply type ->", decision.type)
    print("  tool calls ->", len(decision.tool_calls))
    for call in decision.tool_calls:
        print(f"                -> {call['name']}({call['args']})")
    print("  The model does not run the tool. It asks for it, and the graph")
    print("  decides what happens next - that is the routing decision.")

    # --- 5. the same three things -----------------------------------------------
    print("\n== 5. the three things a node needs ==")
    print("  state     -> the messages so far")
    print("  a model   -> the actor that reads them")
    print("  a decision-> whether to call a tool, or to answer")


if __name__ == "__main__":
    main()
```

Three things to take from it.

**The model is a callable.** It takes messages and returns a message. It knows nothing about graphs - it is the actor, not the plot.

**A conversation is a list of messages, and each message has a type.** `system`, `human`, `ai`, `tool`. A graph carries that list from node to node; it does not rewrite it.

**The model does not run the tool - it asks for it.** The reply is still an `AIMessage`. What is new is the `tool_calls` attribute on it: a list of requests the model is making. Something has to decide what happens next, and something has to run it. That is the graph's whole job, and it is what the next four lessons are about.

The endpoint is OpenAI-compatible and configured through `.env`, exactly as in the LangChain course. **No credential ever appears in a source file or in an article.**

```
== 1. the model ==
  type -> ChatOpenAI
  A model is a callable. It takes messages and returns a message.
  It knows nothing about graphs - it is the actor, not the plot.

== 2. the messages ==
  A conversation is a list of messages, and each message has a type.
  system -> system
  human  -> human
  ai     -> ai
  tool   -> tool
  A graph carries this list from node to node. It does not rewrite it.

== 3. the model in a loop ==
  reply type -> ai
  reply      -> LangGraph is an open-source Python framework for building stateful, multi-step AI agent workflows using graphs.
  The wording comes from the model, so it changes between runs.
  The type does not.

== 4. the tool call ==
  reply type -> ai
  tool calls -> 1
                -> get_weather({'city': 'Paris'})
  The model does not run the tool. It asks for it, and the graph
  decides what happens next - that is the routing decision.

== 5. the three things a node needs ==
  state     -> the messages so far
  a model   -> the actor that reads them
  a decision-> whether to call a tool, or to answer
```

The wording of the model's reply changes between runs - it is the model's, not the graph's. The type does not.

If you want the primitives on their own: [models](/langchain/01-models/), [messages](/langchain/02-messages/) and [tools](/langchain/10-tools/).

---

## 2. The path: simple, non-cyclical sequences

The simplest graph is a path: one node, an entry and an exit, and no decisions in it.

The script - `course/18_core_workflow/01_sequence.py`:

```bash
uv run python course/18_core_workflow/01_sequence.py
```

```python
"""The path: a simple, non-cyclical sequence of nodes.

    uv run python course/18_core_workflow/01_sequence.py
"""

from __future__ import annotations

import operator
from typing import Annotated, TypedDict

from langgraph.graph import END, START, StateGraph


class State(TypedDict):
    """What the graph carries from node to node.

    `steps` has a reducer, so each node appends to the trail instead of
    replacing it. Without one, the last node would wipe out the steps
    before it - the API lesson covers reducers in full.
    """

    question: str
    answer: str
    steps: Annotated[list[str], operator.add]


def receive(state: State) -> dict:
    """Take the question in."""
    return {"question": state["question"], "steps": ["received"]}


def answer(state: State) -> dict:
    """Answer it."""
    return {
        "answer": f"The answer to '{state['question']}' is 42.",
        "steps": ["answered"],
    }


def main() -> None:
    # --- 1. the state -----------------------------------------------------------
    print("== 1. the state ==")
    print("  fields ->", list(State.__annotations__.keys()))
    print("  The state is a TypedDict. Every node gets it and returns a")
    print("  partial update - the keys it changed, not the whole state.")

    # --- 2. the nodes -----------------------------------------------------------
    print("\n== 2. the nodes ==")
    print("  receive() returns a question and a step.")
    print("  answer() returns an answer and a step.")
    print("  Neither of them returns the whole state. That is what makes a")
    print("  node composable: it only has to say what it changed.")

    # --- 3. wire it up ----------------------------------------------------------
    print("\n== 3. wire it up ==")
    builder = StateGraph(State)
    builder.add_node("receive", receive)
    builder.add_node("answer", answer)
    builder.add_edge(START, "receive")
    builder.add_edge("receive", "answer")
    builder.add_edge("answer", END)
    graph = builder.compile()
    print("  type ->", type(graph).__name__)
    print("  START and END are the entry and the exit. add_edge is")
    print("  unconditional: the graph always takes it.")

    # --- 4. run it --------------------------------------------------------------
    print("\n== 4. run it ==")
    result = graph.invoke({"question": "What is the meaning of life?"})
    print("  answer ->", result["answer"])
    print("  steps  ->", result["steps"])
    print("  The steps list is the trail. It has a reducer, so each node")
    print("  appended to the list rather than replacing it.")

    # --- 5. see the graph --------------------------------------------------------
    print("\n== 5. see the graph ==")
    print("  A path with no branch in it. There is exactly one way through.")
    print(graph.get_graph().draw_mermaid())

    # --- 6. the edges, one by one -----------------------------------------------
    print("\n== 6. the edges, one by one ==")
    for edge in graph.get_graph().edges:
        print(f"  {edge.source} -> {edge.target}  (conditional: {edge.conditional})")
    print("  Every edge is unconditional, because there is nothing to")
    print("  decide. The next lesson is about the decision.")


if __name__ == "__main__":
    main()
```

Two things to take from it.

**A node takes the state and returns a partial update** - the keys it changed, not the whole state. That is what makes a node composable: it only has to say what it changed.

**`steps` has a reducer,** so each node appends to the trail instead of replacing it. Without one, the last node would wipe out the steps before it - the [API lesson](/langgraph/15-langgraph/#2-reducers) covers reducers in full.

`START` and `END` are the entry and the exit. `add_edge` is unconditional: the graph always takes it.

```
== 1. the state ==
  fields -> ['question', 'answer', 'steps']
  The state is a TypedDict. Every node gets it and returns a
  partial update - the keys it changed, not the whole state.

== 2. the nodes ==
  receive() returns a question and a step.
  answer() returns an answer and a step.
  Neither of them returns the whole state. That is what makes a
  node composable: it only has to say what it changed.

== 3. wire it up ==
  type -> CompiledStateGraph
  START and END are the entry and the exit. add_edge is
  unconditional: the graph always takes it.

== 4. run it ==
  answer -> The answer to 'What is the meaning of life?' is 42.
  steps  -> ['received', 'answered']
  The steps list is the trail. It has a reducer, so each node
  appended to the list rather than replacing it.

== 5. see the graph ==
  A path with no branch in it. There is exactly one way through.
---
config:
  flowchart:
    curve: linear
---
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


== 6. the edges, one by one ==
  __start__ -> receive  (conditional: False)
  receive -> answer  (conditional: False)
  answer -> __end__  (conditional: False)
  Every edge is unconditional, because there is nothing to
  decide. The next lesson is about the decision.
```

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

A path with no branch in it. There is exactly one way through. Every edge is unconditional, because there is nothing to decide - and the next lesson is about the decision.

---

## 3. The decision maker: the conditional router

A path that always does the same thing is not much of a workflow. The moment the graph can choose, it needs a second kind of function.

The script - `course/18_core_workflow/02_conditional_router.py`:

```bash
uv run python course/18_core_workflow/02_conditional_router.py
```

```python
"""The decision maker: a conditional router.

    uv run python course/18_core_workflow/02_conditional_router.py
"""

from __future__ import annotations

from typing import TypedDict

from langgraph.graph import END, START, StateGraph

# A tiny corpus to search, so the lesson is about the routing and not
# about retrieval.
DOCUMENTS = [
    "Kubernetes is a container orchestration platform.",
    "Docker is used to containerize applications.",
    "LangGraph helps build stateful AI agent workflows.",
]

# Words that appear in every document and would match all of them.
STOPWORDS = {"what", "is", "a", "the", "do", "you", "tell", "me", "about"}


class State(TypedDict):
    """What the graph carries from node to node."""

    question: str
    documents: list[str]
    answer: str


def retrieve_documents(state: State) -> dict:
    """Pull the documents that match the question."""
    # The question words, minus the ones that match everything. Without
    # this, "What is Rust?" matches all three documents - "what" and
    # "is" are in every one of them. The strip() takes the punctuation
    # off, or "kubernetes?" would never match "Kubernetes is ...".
    words = {w.strip("?.,!").lower() for w in state["question"].split()} - STOPWORDS

    matches: list[str] = []
    for document in DOCUMENTS:
        for word in words:
            if word in document.lower():
                matches.append(document)
                break

    return {"documents": matches}


def route_documents(state: State) -> str:
    """Decide which node runs next.

    This is a routing function, not a node: it returns the name of the
    next node and never updates the state.
    """
    if state["documents"]:
        return "found"

    return "not_found"


def generate_answer(state: State) -> dict:
    """Answer from the documents that were retrieved."""
    answer = "Based on the documents:\n"
    answer += "\n".join(state["documents"])

    return {"answer": answer}


def no_answer(state: State) -> dict:
    """Say so, when there is nothing to answer from."""
    return {"answer": "Sorry, I couldn't find relevant documents."}


def main() -> None:
    # --- 1. the two kinds of function --------------------------------------------
    print("== 1. the two kinds of function ==")
    print("  retrieve_documents() is a node. It returns a dict - a state")
    print("  update.")
    print("  route_documents() is a routing function. It returns a string -")
    print("  the name of the next node. The return type tells you which")
    print("  one you are looking at.")

    # --- 2. wire it up ----------------------------------------------------------
    print("\n== 2. wire it up ==")
    builder = StateGraph(State)
    builder.add_node("retrieve", retrieve_documents)
    builder.add_node("generate", generate_answer)
    builder.add_node("no_answer", no_answer)

    builder.add_edge(START, "retrieve")
    builder.add_conditional_edges(
        "retrieve",
        route_documents,
        {
            "found": "generate",
            "not_found": "no_answer",
        },
    )
    builder.add_edge("generate", END)
    builder.add_edge("no_answer", END)

    graph = builder.compile()
    print("  type ->", type(graph).__name__)
    print("  The third argument of add_conditional_edges is the path map.")
    print("  It says which node each return value leads to.")

    # --- 3. a question that matches ----------------------------------------------
    print("\n== 3. a question that matches ==")
    result = graph.invoke({"question": "What is Kubernetes?"})
    print("  answer ->", result["answer"])
    print("  The route was 'found', so the graph went to 'generate'.")

    # --- 4. a question that does not match ---------------------------------------
    print("\n== 4. a question that does not match ==")
    result = graph.invoke({"question": "What is Rust?"})
    print("  answer ->", result["answer"])
    print("  The same graph, the other branch. The routing function is the")
    print("  only thing that changed the path.")

    # --- 5. see the graph --------------------------------------------------------
    print("\n== 5. see the graph ==")
    print("  The two dotted edges are the conditional ones, and they carry")
    print("  the labels the routing function returned.")
    print(graph.get_graph().draw_mermaid())

    # --- 6. the conditional edges, one by one -------------------------------------
    print("\n== 6. the conditional edges, one by one ==")
    for edge in graph.get_graph().edges:
        if edge.conditional:
            print(f"  {edge.source} -> {edge.target}  ({edge.data})")
    print("  One edge per route, because each route points at a different")
    print("  node. That is why both branches show up in the diagram.")


if __name__ == "__main__":
    main()
```

This is the distinction the whole course turns on:

| Function                | Role             | Return type                |
| ----------------------- | ---------------- | -------------------------- |
| `retrieve_documents()`  | Node             | `dict` - a state update   |
| `route_documents()`     | Routing function | `str` - a routing decision |

**The return type tells you which one you are looking at.** A node updates the state; a routing function changes the path, and never touches the state.

Two details in the retrieval are worth stopping on.

The `STOPWORDS` set is not decoration. Match every word of the question and the question "What is Kubernetes?" also matches "Docker **is** used to containerize applications." - the word `is` is in both.

And the `strip("?.,!")` is not decoration either. Without it the word is `kubernetes?`, which never matches `Kubernetes is ...`, and every question looks like a miss.

The third argument of `add_conditional_edges` is the **path map**. It says which node each return value leads to. Without it, LangGraph uses the returned string as the node name directly - the [API lesson](/langgraph/15-langgraph/#3-conditional-edges) explains why a path map is worth the extra line.

```
== 1. the two kinds of function ==
  retrieve_documents() is a node. It returns a dict - a state
  update.
  route_documents() is a routing function. It returns a string -
  the name of the next node. The return type tells you which
  one you are looking at.

== 2. wire it up ==
  type -> CompiledStateGraph
  The third argument of add_conditional_edges is the path map.
  It says which node each return value leads to.

== 3. a question that matches ==
  answer -> Based on the documents:
Kubernetes is a container orchestration platform.
  The route was 'found', so the graph went to 'generate'.

== 4. a question that does not match ==
  answer -> Sorry, I couldn't find relevant documents.
  The same graph, the other branch. The routing function is the
  only thing that changed the path.

== 5. see the graph ==
  The two dotted edges are the conditional ones, and they carry
  the labels the routing function returned.
---
config:
  flowchart:
    curve: linear
---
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


== 6. the conditional edges, one by one ==
  retrieve -> generate  (found)
  retrieve -> no_answer  (not_found)
  One edge per route, because each route points at a different
  node. That is why both branches show up in the diagram.
```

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

The two dotted edges are the conditional ones, and they carry the labels the routing function returned. Both branches show up in the diagram because each route points at a different node.

---

## 4. Practical application: a conversational agent

Everything so far has been a graph about a question. Now put the actor from lesson 1 into a graph, and you have the thing most people are actually building: an agent that talks.

The script - `course/18_core_workflow/03_conversational_agent.py`:

```bash
uv run python course/18_core_workflow/03_conversational_agent.py
```

```python
"""Practical application: a conversational agent, built by hand.

    uv run python course/18_core_workflow/03_conversational_agent.py
"""

from __future__ import annotations

from typing import Annotated, TypedDict

from langchain_core.messages import AnyMessage, ToolMessage
from langchain.tools import tool
from langgraph.graph import END, START, StateGraph
from langgraph.graph.message import add_messages

from _common import chat_model


@tool
def get_weather(city: str) -> str:
    """Get the current weather for a city."""
    return f"It is 22C and sunny in {city}."


# The tool the graph can run, by the name the model asked for.
TOOLS = {"get_weather": get_weather}


class State(TypedDict):
    """What the graph carries from node to node.

    `messages` has a reducer, so a node that returns a message appends to
    the history instead of replacing it. Without the reducer, the second
    node would wipe out the first message.
    """

    messages: Annotated[list[AnyMessage], add_messages]


def chat(state: State) -> dict:
    """One turn: the model reads the history and writes a reply."""
    model = chat_model().bind_tools(list(TOOLS.values()), tool_choice="auto")

    response = model.invoke(state["messages"])

    return {"messages": [response]}


def run_tools(state: State) -> dict:
    """Run the tool calls the model asked for."""
    last = state["messages"][-1]

    replies: list[ToolMessage] = []
    for call in last.tool_calls:
        # The model asked for a tool by name. The graph runs it, and the
        # result goes back into the history as a ToolMessage.
        result = TOOLS[call["name"]].invoke(call["args"])
        replies.append(ToolMessage(content=result, tool_call_id=call["id"]))

    return {"messages": replies}


def route_after_chat(state: State) -> str:
    """Decide whether to run the tools or to finish the turn.

    A routing function: it returns the name of the next node and never
    updates the state.
    """
    last = state["messages"][-1]

    if getattr(last, "tool_calls", []):
        return "tools"

    return "done"


def main() -> None:
    # --- 1. the state -----------------------------------------------------------
    print("== 1. the state ==")
    print("  messages has a reducer: add_messages.")
    print("  A node that returns a message appends to the history. Without")
    print("  the reducer, the second node would wipe out the first message.")

    # --- 2. the nodes -----------------------------------------------------------
    print("\n== 2. the nodes ==")
    print("  chat()      - the model reads the history and writes a reply.")
    print("  run_tools() - the graph runs what the model asked for.")
    print("  Both are nodes: they return a state update.")

    # --- 3. wire it up ----------------------------------------------------------
    print("\n== 3. wire it up ==")
    builder = StateGraph(State)
    builder.add_node("chat", chat)
    builder.add_node("tools", run_tools)

    builder.add_edge(START, "chat")
    builder.add_conditional_edges(
        "chat",
        route_after_chat,
        {
            "tools": "tools",
            "done": END,
        },
    )
    builder.add_edge("tools", "chat")

    graph = builder.compile()
    print("  type ->", type(graph).__name__)
    print("  'tools' points back at 'chat'. That is the agent loop, and it")
    print("  is a cycle in the graph - the first lesson built a path with")
    print("  no cycle in it.")

    # --- 4. run it --------------------------------------------------------------
    print("\n== 4. run it ==")
    result = graph.invoke(
        {"messages": [{"role": "user", "content": "What is the weather in Paris?"}]}
    )
    for message in result["messages"]:
        content = str(message.content)
        if len(content) > 70:
            content = content[:70] + "..."
        print(f"   {message.type:10} {content!r}")
        for call in getattr(message, "tool_calls", []):
            print(f"                -> called {call['name']}({call['args']})")
    print("  Four messages: the question, the tool call, the tool result,")
    print("  and the answer. Every one of them is a step of the loop.")

    # --- 5. the graph -----------------------------------------------------------
    print("\n== 5. the graph ==")
    print("  The edge from 'tools' back to 'chat' is the cycle. The dotted")
    print("  edge is the decision: run the tools, or finish.")
    print(graph.get_graph().draw_mermaid())

    # --- 6. the same graph, compiled for you -------------------------------------
    print("\n== 6. the same graph, compiled for you ==")
    print("  create_agent() builds this graph for you - state, nodes,")
    print("  routing function and all. The agents lesson shows it:")
    print("    https://smrati.github.io/langchain/11-agents/")
    print("  Building it by hand is how you see what the compiler does for")
    print("  you, and how you change it when the compiler is not enough.")


if __name__ == "__main__":
    main()
```

Three things to take from it.

**`messages` has a reducer, `add_messages`,** so a node that returns a message **appends** to the history instead of replacing it. Without the reducer, `run_tools()` returning one `ToolMessage` would leave the history with a single message, and the model would never see the question it was asked.

**`add_messages` is the reducer you will actually use for messages.** It appends, and it updates in place when a message has the same id - which is what keeps a revised message correct.

**`"tools": "tools"` points back at `"chat"`.** That is the agent loop, and it is a **cycle** in the graph - lesson 2 built a path with no cycle in it.

```
== 1. the state ==
  messages has a reducer: add_messages.
  A node that returns a message appends to the history. Without
  the reducer, the second node would wipe out the first message.

== 2. the nodes ==
  chat()      - the model reads the history and writes a reply.
  run_tools() - the graph runs what the model asked for.
  Both are nodes: they return a state update.

== 3. wire it up ==
  type -> CompiledStateGraph
  'tools' points back at 'chat'. That is the agent loop, and it
  is a cycle in the graph - the first lesson built a path with
  no cycle in it.

== 4. run it ==
   human      'What is the weather in Paris?'
   ai         "I'll check the current weather in Paris for you."
                -> called get_weather({'city': 'Paris'})
   tool       'It is 22C and sunny in Paris.'
   ai         'The weather in Paris is currently **22°C and sunny** ☀️\n\nA pleasant da...'
  Four messages: the question, the tool call, the tool result,
  and the answer. Every one of them is a step of the loop.

== 5. the graph ==
  The edge from 'tools' back to 'chat' is the cycle. The dotted
  edge is the decision: run the tools, or finish.
---
config:
  flowchart:
    curve: linear
---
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


== 6. the same graph, compiled for you ==
  create_agent() builds this graph for you - state, nodes,
  routing function and all. The agents lesson shows it:
    https://smrati.github.io/langchain/11-agents/
  Building it by hand is how you see what the compiler does for
  you, and how you change it when the compiler is not enough.
```

Four messages: the question, the tool call, the tool result, and the answer. Every one of them is a step of the loop, and every one of them is in the state.

The second message is the interesting one. The model **asked** for a tool, and the `tool_calls` attribute carries the request. Its `content` may be empty or may be a sentence - the endpoint is a thinking model, and it sometimes narrates before it calls - but the request is in `tool_calls` either way, and that is what the routing function looks at.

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

agent = create_agent(model=chat_model(), tools=[get_weather])
```

That is the [agents lesson](/langchain/11-agents/), and it is the same graph: state, nodes, routing function and all, compiled for you.

Building it by hand is how you see what the compiler does, and how you change it when the compiler is not enough - a guard in front of the model, a second routing function, a state key the agent does not know about.

---

## 5. Demo: the conditional edge

A conditional edge is an edge whose target depends on the state. The demo puts two of them in one graph, with a guard node in front of the expensive work.

The script - `course/18_core_workflow/04_conditional_edge_demo.py`:

```bash
uv run python course/18_core_workflow/04_conditional_edge_demo.py
```

```python
"""Demo: the conditional edge, and what the diagram does not show.

    uv run python course/18_core_workflow/04_conditional_edge_demo.py
"""

from __future__ import annotations

from typing import NotRequired, TypedDict

from langgraph.graph import END, START, StateGraph

DOCUMENTS = [
    "Kubernetes is a container orchestration platform.",
    "Docker is used to containerize applications.",
    "LangGraph helps build stateful AI agent workflows.",
]

# Words that appear in every document and would match all of them.
STOPWORDS = {"what", "is", "a", "the", "do", "you", "tell", "me", "about"}


class State(TypedDict):
    """What the graph carries from node to node.

    `question_is_valid` is NotRequired: the guard node writes it, and the
    routing function reads it, so it is not there until that node has run.
    """

    question: str
    documents: list[str]
    answer: str
    question_is_valid: NotRequired[bool]


def validate_question(state: State) -> dict:
    """Decide whether the question is worth answering.

    A cheap check in front of the expensive work. It reads a string and
    writes a bool.
    """
    if not state["question"].strip():
        return {"question_is_valid": False}

    return {"question_is_valid": True}


def route_validation(state: State) -> str:
    """Decide whether to do the work or to answer straight away."""
    if state.get("question_is_valid", False):
        return "valid"

    return "invalid"


def retrieve_documents(state: State) -> dict:
    """Pull the documents that match the question."""
    # The question words, minus the ones that match everything. The
    # strip() takes the punctuation off, or "kubernetes?" would never
    # match "Kubernetes is ...".
    words = {w.strip("?.,!").lower() for w in state["question"].split()} - STOPWORDS

    matches: list[str] = []
    for document in DOCUMENTS:
        for word in words:
            if word in document.lower():
                matches.append(document)
                break

    return {"documents": matches}


def route_documents(state: State) -> str:
    """Decide whether there is anything to answer from."""
    if state["documents"]:
        return "found"

    return "not_found"


def generate_answer(state: State) -> dict:
    """Answer from the documents that were retrieved."""
    answer = "Based on the documents:\n"
    answer += "\n".join(state["documents"])

    return {"answer": answer}


def no_answer(state: State) -> dict:
    """Say so, when there is nothing to answer from."""
    return {"answer": "Sorry, I couldn't find relevant documents."}


def main() -> None:
    # --- 1. the graph -----------------------------------------------------------
    print("== 1. the graph ==")
    builder = StateGraph(State)
    builder.add_node("validate", validate_question)
    builder.add_node("retrieve", retrieve_documents)
    builder.add_node("generate", generate_answer)
    builder.add_node("no_answer", no_answer)

    builder.add_edge(START, "validate")
    builder.add_conditional_edges(
        "validate",
        route_validation,
        {
            "valid": "retrieve",
            "invalid": "no_answer",
        },
    )
    builder.add_conditional_edges(
        "retrieve",
        route_documents,
        {
            "found": "generate",
            "not_found": "no_answer",
        },
    )
    builder.add_edge("generate", END)
    builder.add_edge("no_answer", END)

    graph = builder.compile()
    print("  type ->", type(graph).__name__)
    print("  One guard node, two conditional edge groups - four edges in")
    print("  all - and two ways to reach 'no_answer'.")

    # --- 2. the guard in front of the work ---------------------------------------
    print("\n== 2. the guard in front of the work ==")
    invalid_result = graph.invoke({"question": "   "})
    print("  question_is_valid ->", invalid_result["question_is_valid"])
    print("  answer            ->", invalid_result["answer"])
    print("  'retrieve' never ran. Nothing was searched for, and nothing")
    print("  was paid for.")

    print("\n== 3. a question that passes the guard ==")
    result = graph.invoke({"question": "What is Kubernetes?"})
    print("  question_is_valid ->", result["question_is_valid"])
    print("  documents         ->", result["documents"])
    print("  The route was 'valid', so 'retrieve' ran, and then the second")
    print("  conditional edge decided again.")

    # --- 4. a key that only some branches write ----------------------------------
    print("\n== 4. a key that only some branches write ==")
    print("  'documents' is in the state, but the invalid branch never")
    print("  wrote it. Reading it raises:")
    try:
        invalid_result["documents"]
    except KeyError as error:
        print(f"   {type(error).__name__}: {error}")
    print("  Read it with result.get('documents', []), or declare it")
    print("  NotRequired. A TypedDict is a promise about the shape of the")
    print("  state, and a key that only one branch writes breaks it.")

    # --- 5. see the graph ---------------------------------------------------------
    print("\n== 5. see the graph ==")
    print(graph.get_graph().draw_mermaid())

    # --- 6. the conditional edges, one by one --------------------------------------
    print("\n== 6. the conditional edges, one by one ==")
    for edge in graph.get_graph().edges:
        if edge.conditional:
            print(f"  {edge.source} -> {edge.target}  ({edge.data})")
    print("  Each of these nodes has two outgoing conditional edges. A node")
    print("  can have more than one outgoing edge - the graph decides")
    print("  which one it takes at run time.")

    # --- 7. the picture and the code -----------------------------------------------
    print("\n== 7. the picture and the code ==")
    print("  'invalid' and 'not_found' both point at 'no_answer', and both")
    print("  edges are in the picture. They come from different nodes, so")
    print("  they do not collapse.")
    print("  The collapse happens when one node has two routes to the same")
    print("  target. The lab's graph has that: 'found' and 'exhausted' both")
    print("  point at 'reply', so the diagram drops a branch that the code")
    print("  still has.")
    print("  Use draw_mermaid() for the picture. draw_mermaid_png() posts to")
    print("  the mermaid.ink API and needs network access to do it - fine")
    print("  for a README, a bad idea in a build step.")


if __name__ == "__main__":
    main()
```

Two things to take from it.

**The guard is cheap - it reads a string and writes a bool. The node it guards is not.** So the invalid branch skips the expensive work entirely. Nothing was searched for, and nothing was paid for.

**A key that only some branches write is missing from the result.** `documents` is in the state, but the invalid branch never wrote it, so `result["documents"]` raises `KeyError`. The graph is not wrong - the node that owns that key simply did not run. Read it with `result.get("documents", [])`, or declare it `NotRequired`. A `TypedDict` is a promise about the shape of the state, and a key that only one branch writes breaks that promise.

`question_is_valid` is `NotRequired` because the routing function reads it and nothing has written it yet. `state.get()` is how you read a key that might not be there.

```
== 1. the graph ==
  type -> CompiledStateGraph
  One guard node, two conditional edge groups - four edges in
  all - and two ways to reach 'no_answer'.

== 2. the guard in front of the work ==
  question_is_valid -> False
  answer            -> Sorry, I couldn't find relevant documents.
  'retrieve' never ran. Nothing was searched for, and nothing
  was paid for.

== 3. a question that passes the guard ==
  question_is_valid -> True
  documents         -> ['Kubernetes is a container orchestration platform.']
  The route was 'valid', so 'retrieve' ran, and then the second
  conditional edge decided again.

== 4. a key that only some branches write ==
  'documents' is in the state, but the invalid branch never
  wrote it. Reading it raises:
   KeyError: 'documents'
  Read it with result.get('documents', []), or declare it
  NotRequired. A TypedDict is a promise about the shape of the
  state, and a key that only one branch writes breaks it.

== 5. see the graph ==
---
config:
  flowchart:
    curve: linear
---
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


== 6. the conditional edges, one by one ==
  retrieve -> generate  (found)
  retrieve -> no_answer  (not_found)
  validate -> no_answer  (invalid)
  validate -> retrieve  (valid)
  Each of these nodes has two outgoing conditional edges. A node
  can have more than one outgoing edge - the graph decides
  which one it takes at run time.

== 7. the picture and the code ==
  'invalid' and 'not_found' both point at 'no_answer', and both
  edges are in the picture. They come from different nodes, so
  they do not collapse.
  The collapse happens when one node has two routes to the same
  target. The lab's graph has that: 'found' and 'exhausted' both
  point at 'reply', so the diagram drops a branch that the code
  still has.
  Use draw_mermaid() for the picture. draw_mermaid_png() posts to
  the mermaid.ink API and needs network access to do it - fine
  for a README, a bad idea in a build step.
```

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

Each of the nodes that branches has two outgoing conditional edges. **A node can have more than one outgoing edge** - the graph decides which one it takes at run time.

### The picture and the code

`invalid` and `not_found` both point at `no_answer`, and both edges are in the picture. They come from different nodes, so they do not collapse.

The collapse happens when **one** node has two routes to the **same** target. The lab's graph has that, and the diagram drops a branch that the code still has.

One more thing about pictures: `draw_mermaid()` is local and free. `draw_mermaid_png()` posts the diagram to the [mermaid.ink](https://mermaid.ink) API and needs network access to do it. That is fine for a diagram in a README and a bad idea in a build step.

---

## 6. Lab: the search-or-answer agent

The lab is the shape most real graphs end up in: **search, and if that fails, try again, and if that fails too, give up.**

The script - `course/18_core_workflow/05_search_or_answer.py`:

```bash
uv run python course/18_core_workflow/05_search_or_answer.py
```

```python
"""Lab: the search-or-answer agent.

    uv run python course/18_core_workflow/05_search_or_answer.py
"""

from __future__ import annotations

from typing import NotRequired, TypedDict

from langgraph.graph import END, START, StateGraph

DOCUMENTS = [
    "Kubernetes is a container orchestration platform.",
    "Docker is used to containerize applications.",
    "LangGraph helps build stateful AI agent workflows.",
]

# Words that appear in every document and would match all of them.
STOPWORDS = {"what", "is", "a", "the", "do", "you", "tell", "me", "about"}

# How many times the agent tries before it gives up.
MAX_ATTEMPTS = 2


class State(TypedDict):
    """What the graph carries from node to node.

    `attempts` and `found` are NotRequired: the first node has to read
    them before anything has written them, so `state.get()` is the safe
    way to read them.
    """

    question: str
    documents: list[str]
    answer: str
    attempts: NotRequired[int]
    found: NotRequired[bool]


def retrieve_documents(state: State) -> dict:
    """Look for documents that match the question.

    The counter goes up on every call, including the successful one, so
    it counts attempts rather than retries. That is why the field is
    called `attempts` and not `retry_count`.
    """
    attempts = state.get("attempts", 0) + 1

    # The question words, minus the ones that match everything. The
    # strip() takes the punctuation off, or "docker?" would never match
    # "Docker is used to ...".
    words = {w.strip("?.,!").lower() for w in state["question"].split()} - STOPWORDS

    matches: list[str] = []
    for document in DOCUMENTS:
        for word in words:
            if word in document.lower():
                matches.append(document)
                break

    return {"documents": matches, "found": bool(matches), "attempts": attempts}


def reply(state: State) -> dict:
    """Answer with what was found, or say that there was nothing."""
    if state.get("found", False):
        return {"answer": "\n".join(state["documents"])}

    return {"answer": "No answer found"}


def check_attempts(state: State) -> str:
    """Decide whether to try again, to answer, or to give up.

    A routing function, not a node: it returns the name of the next node
    and never updates the state.
    """
    if state.get("found", False):
        return "found"

    if state.get("attempts", 0) < MAX_ATTEMPTS:
        return "retry"

    return "exhausted"


def main() -> None:
    # --- 1. the state -----------------------------------------------------------
    print("== 1. the state ==")
    print("  fields ->", list(State.__annotations__.keys()))
    print("  'attempts' is NotRequired. The first node reads it before")
    print("  anything has written it, so state.get('attempts', 0) is the")
    print("  safe way to read it.")

    # --- 2. the routing function ------------------------------------------------
    print("\n== 2. the routing function ==")
    print("  check_attempts() returns a node name, not a state update.")
    print("  'retry' sends the graph back to 'retrieve'. That is the loop.")

    # --- 3. the graph -----------------------------------------------------------
    print("\n== 3. the graph ==")
    builder = StateGraph(State)
    builder.add_node("retrieve", retrieve_documents)
    builder.add_node("reply", reply)

    builder.add_edge(START, "retrieve")
    builder.add_conditional_edges(
        "retrieve",
        check_attempts,
        {
            "found": "reply",
            "retry": "retrieve",
            "exhausted": "reply",
        },
    )
    builder.add_edge("reply", END)

    graph = builder.compile()
    print("  type ->", type(graph).__name__)
    print("  Three routes, two of them to the same node.")

    # --- 4. a question that matches ----------------------------------------------
    print("\n== 4. a question that matches ==")
    result = graph.invoke({"question": "What is Docker?"})
    print("  answer   ->", result["answer"])
    print("  attempts ->", result["attempts"])
    print("  found    ->", result["found"])
    print("  One attempt. The route was 'found', and the graph went to")
    print("  'reply'.")

    # --- 5. a question that does not match ----------------------------------------
    print("\n== 5. a question that does not match ==")
    result = graph.invoke({"question": "What is Rust?"})
    print("  answer   ->", result["answer"])
    print("  attempts ->", result["attempts"])
    print("  found    ->", result["found"])
    print("  The route was 'retry', so 'retrieve' ran again. The second")
    print("  attempt hit MAX_ATTEMPTS, the route became 'exhausted', and")
    print("  the graph stopped.")
    print("  The state ended the loop - not the recursion limit.")

    # --- 6. see the graph ---------------------------------------------------------
    print("\n== 6. see the graph ==")
    print("  The edge back into 'retrieve' is the loop.")
    print(graph.get_graph().draw_mermaid())

    # --- 7. the conditional edges, one by one ---------------------------------------
    print("\n== 7. the conditional edges, one by one ==")
    for edge in graph.get_graph().edges:
        if edge.conditional:
            print(f"  {edge.source} -> {edge.target}  ({edge.data})")
    print("  There is no 'found' edge. 'found' and 'exhausted' both point")
    print("  at 'reply', so LangGraph builds one edge and keeps the")
    print("  alphabetically first label - 'exhausted' beats 'found'.")
    print("  Nothing breaks, because both routes arrive at the same node.")
    print("  But the picture now shows one branch where the code has two.")


if __name__ == "__main__":
    main()
```

Two things to take from it.

**The counter goes up on every call, including the successful one.** So it counts **attempts**, not retries - which is why the field is named `attempts` and not `retry_count`. A name that lies is a bug waiting for the next reader.

**`"retry": "retrieve"` is the whole mechanism.** The graph goes back to the node it just ran, and the counter is what stops it.

```
== 1. the state ==
  fields -> ['question', 'documents', 'answer', 'attempts', 'found']
  'attempts' is NotRequired. The first node reads it before
  anything has written it, so state.get('attempts', 0) is the
  safe way to read it.

== 2. the routing function ==
  check_attempts() returns a node name, not a state update.
  'retry' sends the graph back to 'retrieve'. That is the loop.

== 3. the graph ==
  type -> CompiledStateGraph
  Three routes, two of them to the same node.

== 4. a question that matches ==
  answer   -> Docker is used to containerize applications.
  attempts -> 1
  found    -> True
  One attempt. The route was 'found', and the graph went to
  'reply'.

== 5. a question that does not match ==
  answer   -> No answer found
  attempts -> 2
  found    -> False
  The route was 'retry', so 'retrieve' ran again. The second
  attempt hit MAX_ATTEMPTS, the route became 'exhausted', and
  the graph stopped.
  The state ended the loop - not the recursion limit.

== 6. see the graph ==
  The edge back into 'retrieve' is the loop.
---
config:
  flowchart:
    curve: linear
---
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


== 7. the conditional edges, one by one ==
  retrieve -> reply  (exhausted)
  retrieve -> retrieve  (retry)
  There is no 'found' edge. 'found' and 'exhausted' both point
  at 'reply', so LangGraph builds one edge and keeps the
  alphabetically first label - 'exhausted' beats 'found'.
  Nothing breaks, because both routes arrive at the same node.
  But the picture now shows one branch where the code has two.
```

**The state ended the loop, not the recursion limit.** `GraphRecursionError` is the backstop for a loop you forgot to close, not the plan.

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

The edge back into `retrieve` is the loop.

### When the diagram hides a branch

There is no `found` edge. `found` and `exhausted` both point at `reply`, so LangGraph builds one edge per target node, and the two routes collapse into a single edge. The label that survives is the alphabetically first one - `exhausted` beats `found`.

Nothing breaks at run time, because both routes arrive at the same node. But the picture now shows one branch where the code has two, and that is how a diagram starts lying to you.

The fix is to point two routes at two different nodes, or to accept that the diagram is lossy and read the path map instead.

---

## Test yourself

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

```
GraphRecursionError: Recursion limit of 10007 reached without hitting a stop condition.
```

The fix is not to raise the limit. It is to give the loop a way out - a counter in the state, like [section 6](#6-lab-the-search-or-answer-agent), or a state change that leads somewhere else.

---

## What to take away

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

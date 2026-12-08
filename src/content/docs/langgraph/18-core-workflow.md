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

Six scripts in `course/18_core_workflow/`. Every one of them is self-contained and prints its sections, so running it teaches the lesson without you having to read the article first.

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

### The model

A model is a callable. It takes messages and returns a message.

```python
from _common import chat_model

model = chat_model()
```

The endpoint is OpenAI-compatible and configured through `.env`, exactly as in the LangChain course. **No credential ever appears in a source file or in an article.**

The model knows nothing about graphs. It is the actor, not the plot.

### The messages

A conversation is a list of messages, and each message has a type:

```python
from langchain_core.messages import AIMessage, HumanMessage, SystemMessage, ToolMessage

print("  system ->", SystemMessage(content="You are precise.").type)
print("  human  ->", HumanMessage(content="What is LangGraph?").type)
print("  ai     ->", AIMessage(content="It is a graph library.").type)
print("  tool   ->", ToolMessage(content="22C", tool_call_id="call_1").type)
```

```
  system -> system
  human  -> human
  ai     -> ai
  tool   -> tool
```

A graph carries this list from node to node. It does not rewrite it.

### The model in a loop

```python
reply = model.invoke(
    [
        SystemMessage(content="Answer in one short sentence."),
        HumanMessage(content="What is LangGraph?"),
    ]
)
print("  reply type ->", reply.type)
print("  reply      ->", reply.content[:160])
```

```
  reply type -> ai
  reply      -> LangGraph is an open-source framework for building stateful, graph-based AI agent workflows with controlled execution and human-in-the-loop support.
  The wording comes from the model, so it changes between runs.
  The type does not.
```

The wording is the model's, not the graph's - so it is different on every run. The type is not. Where a lesson quotes a model reply, it is from one run on a given day, and the structure around it is the part that does not move.

### The tool call

This is the part that matters for the rest of the course. The model does not run the tool - **it asks for it.**

```python
from langchain.tools import tool


@tool
def get_weather(city: str) -> str:
    """Get the current weather for a city."""
    return f"It is 22C and sunny in {city}."


tools = model.bind_tools([get_weather], tool_choice="auto")
decision = tools.invoke(
    [
        SystemMessage(content="Use the weather tool when asked about the weather."),
        HumanMessage(content="What is the weather in Paris?"),
    ]
)
```

```
  reply type -> ai
  tool calls -> 1
                -> get_weather({'city': 'Paris'})
```

The reply is still an `AIMessage`. What is new is the `tool_calls` attribute on it - a list of requests the model is making.

The model asked for a tool. **Something has to decide what happens next, and something has to run it.** That is the graph's whole job, and it is what the next four lessons are about.

If you want the primitives on their own: [models](/langchain/01-models/), [messages](/langchain/02-messages/) and [tools](/langchain/10-tools/).

---

## 2. The path: simple, non-cyclical sequences

The simplest graph is a path: one node, an entry and an exit, and no decisions in it.

### The state

```python
import operator
from typing import Annotated, TypedDict


class State(TypedDict):
    question: str
    answer: str
    steps: Annotated[list[str], operator.add]
```

`steps` has a reducer, so each node appends to the trail instead of replacing it. Without one, the last node would wipe out the steps before it - the [API lesson](/langgraph/15-langgraph/#2-reducers) covers reducers in full.

### The nodes

A node takes the state and returns a **partial update** - the keys it changed, not the whole state.

```python
def receive(state: State) -> dict:
    """Take the question in."""
    return {"question": state["question"], "steps": ["received"]}


def answer(state: State) -> dict:
    """Answer it."""
    return {
        "answer": f"The answer to '{state['question']}' is 42.",
        "steps": ["answered"],
    }
```

That is what makes a node composable: it only has to say what it changed.

### Wiring it up

```python
from langgraph.graph import END, START, StateGraph

builder = StateGraph(State)
builder.add_node("receive", receive)
builder.add_node("answer", answer)
builder.add_edge(START, "receive")
builder.add_edge("receive", "answer")
builder.add_edge("answer", END)

graph = builder.compile()
```

```
  type -> CompiledStateGraph
```

`START` and `END` are the entry and the exit. `add_edge` is unconditional: the graph always takes it.

### Run it

```
  answer -> The answer to 'What is the meaning of life?' is 42.
  steps  -> ['received', 'answered']
```

The `steps` list is the trail. It has a reducer, so each node appended to the list rather than replacing it.

### See the graph

```python
print(graph.get_graph().draw_mermaid())
```

This is the verbatim output:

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

A path with no branch in it. There is exactly one way through.

The edges, one by one, say the same thing:

```
  __start__ -> receive  (conditional: False)
  receive -> answer  (conditional: False)
  answer -> __end__  (conditional: False)
```

Every edge is unconditional, because there is nothing to decide. The next lesson is about the decision.

---

## 3. The decision maker: the conditional router

A path that always does the same thing is not much of a workflow. The moment the graph can choose, it needs a second kind of function.

### Two kinds of function

This is the distinction the whole course turns on:

| Function                | Role             | Return type                |
| ----------------------- | ---------------- | -------------------------- |
| `retrieve_documents()`  | Node             | `dict` - a state update   |
| `route_documents()`     | Routing function | `str` - a routing decision |

**The return type tells you which one you are looking at.**

### The node

```python
DOCUMENTS = [
    "Kubernetes is a container orchestration platform.",
    "Docker is used to containerize applications.",
    "LangGraph helps build stateful AI agent workflows.",
]

# Words that appear in every document and would match all of them.
STOPWORDS = {"what", "is", "a", "the", "do", "you", "tell", "me", "about"}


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
```

The `STOPWORDS` set is not decoration. Match every word of the question and the question "What is Kubernetes?" also matches "Docker **is** used to containerize applications." - the word `is` is in both.

### The routing function

The second function is different. It returns the **name of the next node**, and it never updates the state:

```python
def route_documents(state: State) -> str:
    """Decide which node runs next."""
    if state["documents"]:
        return "found"

    return "not_found"
```

### Wiring it up

```python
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
```

The third argument of `add_conditional_edges` is the **path map**. It says which node each return value leads to. Without it, LangGraph uses the returned string as the node name directly - the [API lesson](/langgraph/15-langgraph/#3-conditional-edges) explains why a path map is worth the extra line.

### Two branches, one graph

```
== 3. a question that matches ==
  answer -> Based on the documents:
Kubernetes is a container orchestration platform.
  The route was 'found', so the graph went to 'generate'.

== 4. a question that does not match ==
  answer -> Sorry, I couldn't find relevant documents.
  The same graph, the other branch. The routing function is the
  only thing that changed the path.
```

The same graph, two questions, two different endings. The routing function is the only thing that changed the path.

### See the graph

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

The two dotted edges are the conditional ones, and they carry the labels the routing function returned.

The conditional edges, one by one:

```
  retrieve -> generate  (found)
  retrieve -> no_answer  (not_found)
```

One edge per route, because each route points at a different node. That is why both branches show up in the diagram.

---

## 4. Practical application: a conversational agent

Everything so far has been a graph about a question. Now put the actor from lesson 1 into a graph, and you have the thing most people are actually building: an agent that talks.

### The state

```python
from typing import Annotated

from langchain_core.messages import AnyMessage
from langgraph.graph.message import add_messages


class State(TypedDict):
    messages: Annotated[list[AnyMessage], add_messages]
```

`messages` has a reducer, so a node that returns a message **appends** to the history instead of replacing it. Without the reducer, the second node would wipe out the first message, and the model would never see the question it was asked.

`add_messages` is the reducer you will actually use for messages. It appends, and it updates in place when a message has the same id - which is what keeps a revised message correct.

### The nodes

```python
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
```

Two nodes, and they are not the same kind of thing. `chat()` asks the model what to do. `run_tools()` does what it was asked.

### The routing function

```python
def route_after_chat(state: State) -> str:
    """Decide whether to run the tools or to finish the turn."""
    last = state["messages"][-1]

    if getattr(last, "tool_calls", []):
        return "tools"

    return "done"
```

This is the decision from lesson 1, made concrete. The model came back with tool calls, so the tools run. It came back with an answer, so the turn is over.

### Wiring it up

```python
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
```

`"tools": "tools"` points back at `"chat"`. That is the agent loop, and it is a **cycle** in the graph - lesson 2 built a path with no cycle in it.

### Run it

```
   human      'What is the weather in Paris?'
   ai         "I'll check the current weather in Paris for you."
                -> called get_weather({'city': 'Paris'})
   tool       'It is 22C and sunny in Paris.'
   ai         'The weather in Paris is currently **22°C and sunny** — a pleasant day!'
```

Four messages: the question, the tool call, the tool result, and the answer. Every one of them is a step of the loop, and every one of them is in the state.

The second message is the interesting one. The model **asked** for a tool, and the `tool_calls` attribute carries the request. Its `content` may be empty or may be a sentence - the endpoint is a thinking model, and it sometimes narrates before it calls - but the request is in `tool_calls` either way, and that is what the routing function looks at. The wording of the model's messages changes between runs; the four message types do not.

### See the graph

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

### The guard

```python
from typing import NotRequired


class State(TypedDict):
    question: str
    documents: list[str]
    answer: str
    question_is_valid: NotRequired[bool]


def validate_question(state: State) -> dict:
    """Decide whether the question is worth answering."""
    if not state["question"].strip():
        return {"question_is_valid": False}

    return {"question_is_valid": True}


def route_validation(state: State) -> str:
    """Decide whether to do the work or to answer straight away."""
    if state.get("question_is_valid", False):
        return "valid"

    return "invalid"
```

The guard is cheap - it reads a string and writes a bool. The node it guards is not. So the invalid branch skips it entirely.

`question_is_valid` is `NotRequired` because the routing function reads it and nothing has written it yet. `state.get()` is how you read a key that might not be there.

### The guard in front of the work

```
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
```

### A key that only some branches write

```
== 4. a key that only some branches write ==
  'documents' is in the state, but the invalid branch never
  wrote it. Reading it raises:
   KeyError: 'documents'
```

That is what `result["documents"]` raises on the invalid path. The graph is not wrong - the node that owns that key simply did not run.

So read a key that only some branches write with `result.get("documents", [])`, or declare it `NotRequired`. A `TypedDict` is a promise about the shape of the state, and a key that only one branch writes breaks that promise.

### See the graph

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

The conditional edges, one by one:

```
  retrieve -> generate  (found)
  retrieve -> no_answer  (not_found)
  validate -> no_answer  (invalid)
  validate -> retrieve  (valid)
```

Each of these nodes has two outgoing conditional edges. **A node can have more than one outgoing edge** - the graph decides which one it takes at run time.

### The picture and the code

`invalid` and `not_found` both point at `no_answer`, and both edges are in the picture. They come from different nodes, so they do not collapse.

The collapse happens when **one** node has two routes to the **same** target. The lab's graph has that, and the diagram drops a branch that the code still has.

One more thing about pictures: `draw_mermaid()` is local and free. `draw_mermaid_png()` posts the diagram to the [mermaid.ink](https://mermaid.ink) API and needs network access to do it. That is fine for a diagram in a README and a bad idea in a build step.

---

## 6. Lab: the search-or-answer agent

The lab is the shape most real graphs end up in: **search, and if that fails, try again, and if that fails too, give up.**

### The state

```python
class State(TypedDict):
    question: str
    documents: list[str]
    answer: str
    attempts: NotRequired[int]
    found: NotRequired[bool]
```

`attempts` and `found` are `NotRequired` because the first node has to read them before anything has written them.

### The node that counts

```python
MAX_ATTEMPTS = 2


def retrieve_documents(state: State) -> dict:
    """Look for documents that match the question."""
    attempts = state.get("attempts", 0) + 1

    words = {w.strip("?.,!").lower() for w in state["question"].split()} - STOPWORDS

    matches: list[str] = []
    for document in DOCUMENTS:
        for word in words:
            if word in document.lower():
                matches.append(document)
                break

    return {"documents": matches, "found": bool(matches), "attempts": attempts}
```

The counter goes up on every call, including the successful one. So it counts **attempts**, not retries - which is why the field is named `attempts` and not `retry_count`. A name that lies is a bug waiting for the next reader.

### The routing function

```python
def check_attempts(state: State) -> str:
    """Decide whether to try again, to answer, or to give up."""
    if state.get("found", False):
        return "found"

    if state.get("attempts", 0) < MAX_ATTEMPTS:
        return "retry"

    return "exhausted"
```

And the edge that loops:

```python
builder.add_conditional_edges(
    "retrieve",
    check_attempts,
    {
        "found": "reply",
        "retry": "retrieve",
        "exhausted": "reply",
    },
)
```

`"retry": "retrieve"` is the whole mechanism. The graph goes back to the node it just ran, and the counter is what stops it.

### Two runs

```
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
```

**The state ended the loop, not the recursion limit.** `GraphRecursionError` is the backstop for a loop you forgot to close, not the plan.

### See the graph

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

```
== 7. the conditional edges, one by one ==
  retrieve -> reply  (exhausted)
  retrieve -> retrieve  (retry)
```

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

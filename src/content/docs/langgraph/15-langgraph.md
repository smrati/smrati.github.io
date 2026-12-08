---
title: "LangGraph: The API"
description: Nodes, edges, state and reducers - the graph primitives that every agent is built from, and the difference between a node and a routing function
date: 2026-12-06
sidebar:
  order: 3
---

# LangGraph: The API

> **Audience:** Anyone who has used `create_agent` and wants to know what it built underneath.

Part of the [LangGraph course](/langgraph/00-course-map/). If you have not met the agent loop yet, start with [agents](/langchain/11-agents/) - an agent is a compiled graph, and this lesson is about the graph. If you would rather build one of these yourself first, the [core workflow walkthrough](/langgraph/18-core-workflow/) takes a graph from a single node up to a conversational agent.

Five scripts in `course/15_graph/`. Every agent is a compiled graph, so these five ideas are enough to build most of what people build agents for: nodes, edges, state, reducers - and the difference between a node and a routing function.

---

## Table of Contents

1. [Nodes and edges](#1-nodes-and-edges)
2. [Reducers](#2-reducers)
3. [Conditional edges](#3-conditional-edges)
4. [Nodes and routing functions](#4-nodes-and-routing-functions)
5. [Patterns worth copying](#5-patterns-worth-copying)

---

## 1. Nodes and edges

### The state

```python
from typing import TypedDict


class State(TypedDict):
    question: str
    answer: str
    steps: list[str]
```

The state is a TypedDict. **Every node gets it and returns a partial update.**

### The nodes

```python
def receive(state: State) -> dict:
    return {"question": state["question"], "steps": ["received"]}


def answer(state: State) -> dict:
    return {"answer": f"The answer to '{state['question']}' is 42.", "steps": ["answered"]}


def shout(state: State) -> dict:
    return {"answer": state["answer"].upper(), "steps": ["shouted"]}
```

A node returns a **partial** update. It says what it changed, not the whole state.

### Wiring it up

```python
from langgraph.graph import END, START, StateGraph

builder = StateGraph(State)
builder.add_node("receive", receive)
builder.add_node("answer", answer)
builder.add_node("shout", shout)
builder.add_edge(START, "receive")
builder.add_edge("receive", "answer")
builder.add_edge("answer", "shout")
builder.add_edge("shout", END)

graph = builder.compile()
```

```
  type -> CompiledStateGraph
```

`START` and `END` are the entry and exit points. `add_edge` is unconditional.

### Run it

```python
result = graph.invoke({"question": "What is the meaning of life?"})
```

```
  answer -> THE ANSWER TO 'WHAT IS THE MEANING OF LIFE?' IS 42.
  steps  -> ['shouted']
```

`steps` has no reducer, so the last write wins - the `shout` node replaced the list rather than adding to it. [Section 2](#2-reducers) is about what to do about that.

### See the graph

```python
print(graph.get_graph().draw_mermaid())
```

```
graph TD;
	__start__([<p>__start__</p>]):::first
	receive(receive)
	answer(answer)
	shout(shout)
	__end__([<p>__end__</p>]):::last
	__start__ --> receive;
	receive --> answer;
	answer --> shout;
	shout --> __end__;
```

(The mermaid styling header and the `classDef` lines are omitted - they are colours, not graph structure.)

There is no `draw_ascii()` in this version - it wants an extra dependency (`grandalf`) that LangChain does not require. Use `draw_mermaid()`.

`draw_mermaid_png()` also works, but it posts the diagram to the [mermaid.ink](https://mermaid.ink) API and needs network access to do it. That is fine for a diagram in a README and a bad idea in a build step - `draw_mermaid()` is local, and free.

---

## 2. Reducers

Two nodes writing the same key raises a question: **what is the new value?**

```python
from typing import Annotated


def add_one(left: list[str], right: list[str]) -> list[str]:
    """Combine two lists by joining them."""
    return left + right


class State(TypedDict):
    messages: Annotated[list[str], add_one]
    count: int
```

`Annotated[list[str], add_one]` is the answer. The reducer takes the current value and the new value, and returns the combined value.

### Two nodes, one key

```python
def first(state: State) -> dict:
    return {"messages": ["first"], "count": 1}


def second(state: State) -> dict:
    return {"messages": ["second"], "count": 2}
```

```
  messages -> ['first', 'second']
  count    -> 2
```

`messages` was combined. `count` was replaced, because it has no reducer - **last write wins**.

### What happens without a reducer

```python
class NoReducer(TypedDict):
    messages: list[str]
```

```
  messages -> ['b']
```

Only `b` is left. That is what "last write wins" looks like.

### The built-in reducer you will actually use

```python
from langgraph.graph.message import add_messages
```

`add_messages` is for message lists. It appends, and it **updates in place when a message has the same id** - which is what makes an agent's message history correct when a message is revised.

Most of the time, `add_messages` is the reducer you want.

---

## 3. Conditional edges

A conditional edge lets the graph choose its own next node.

```python
def route(state: State) -> str:
    """Pick the next node."""
    if state["confidence"] >= 0.7:
        return "done"
    return "research"
```

```python
builder.add_conditional_edges(
    "classify",
    route,
    {"research": "research", "done": "done"},
)
```

The third argument is the **path map**: it says which node each return value leads to.

### A confident question

```
== 2. a confident question ==
  answer     -> A guess about 'What is the capital of France?'.
  confidence -> 0.9
```

### An unconfident question

```
== 3. an unconfident question ==
  answer     -> After researching: A guess about 'capital of France'.
  confidence -> 0.95
```

The second one went through `research` on the way.

### The path map

```python
{"research": "research", "done": "done"}
```

Without it, LangGraph uses the returned string as the node name directly. A path map keeps the routing logic and the graph structure in two separate places, and makes the graph readable.

### Loops need a way out

My first version of this graph looped for ever:

```
GraphRecursionError: Recursion limit of 10007 reached without hitting a stop condition.
```

The reason: `research` fed back into `classify`, and `classify` set the confidence back down every time. The fix is that the score never goes down:

```python
def classify(state: State) -> dict:
    fresh = 0.9 if "?" in state["question"] else 0.4
    score = max(state.get("confidence", 0.0), fresh)
    return {"confidence": score, "answer": ...}
```

**A loop in a graph is bounded by the recursion limit, not by the graph.** If a node does not change the state in a way that leads somewhere else, you get an error rather than an answer.

The other way out is to put a counter in the state and let the counter end the loop. That is what [section 5](#5-patterns-worth-copying) is about.

---

## 4. Nodes and routing functions

Not every function in a LangGraph workflow is a node. Some functions do work and update the state. Others do nothing but decide where execution goes next.

**The return type tells you which one you are looking at.**

### The state

```python
from typing import TypedDict

from langgraph.graph import END, START, StateGraph


class AgentState(TypedDict):
    question: str
    documents: list[str]
    answer: str


DOCUMENTS = [
    "Kubernetes is a container orchestration platform.",
    "Docker is used to containerize applications.",
    "LangGraph helps build stateful AI agent workflows.",
]

STOPWORDS = {"what", "is", "a", "the", "do", "you", "tell", "me", "about"}
```

The `STOPWORDS` set is not decoration. Match every word of the question and the question "What is Kubernetes?" also matches "Docker **is** used to containerize applications." - the word `is` is in both. Drop the filler words and the retrieval does what you meant.

### The nodes

A node returns a **state update** - a dictionary holding the keys it wants to change.

```python
def retrieve_documents(state: AgentState) -> dict:
    """Pull the documents that match the question."""
    words = {w.strip("?.,!").lower() for w in state["question"].split()} - STOPWORDS

    results = [doc for doc in DOCUMENTS if any(word in doc.lower() for word in words)]

    return {"documents": results}


def generate_answer(state: AgentState) -> dict:
    """Answer from the documents that were retrieved."""
    answer = "Based on the documents:\n"
    answer += "\n".join(state["documents"])

    return {"answer": answer}


def no_answer(state: AgentState) -> dict:
    """Say so, when there is nothing to answer from."""
    return {"answer": "Sorry, I couldn't find relevant documents."}
```

Each one returns only the key it changed. `retrieve_documents()` says nothing about `answer`; `generate_answer()` says nothing about `documents`. LangGraph merges the returned dictionary into the shared state, so the state grows one field at a time:

```
  question -> What is Kubernetes?
  documents -> []
  answer -> ''
```

becomes

```
  question -> What is Kubernetes?
  documents -> ['Kubernetes is a container orchestration platform.']
  answer -> ''
```

### The routing function

The fourth function is different. It returns a **string naming the next node**:

```python
def check_documents(state: AgentState) -> str:
    """Decide which node runs next."""
    if state["documents"]:
        return "found"

    return "not_found"
```

Nothing is updated here. The string is a routing instruction, not a state update.

### Wiring it up

```python
builder = StateGraph(AgentState)

builder.add_node("retrieve", retrieve_documents)
builder.add_node("generate", generate_answer)
builder.add_node("no_answer", no_answer)

builder.add_edge(START, "retrieve")

builder.add_conditional_edges(
    "retrieve",
    check_documents,
    {
        "found": "generate",
        "not_found": "no_answer",
    },
)

builder.add_edge("generate", END)
builder.add_edge("no_answer", END)

graph = builder.compile()
```

### Run it

```
== found ==
  question -> What is Kubernetes?
  documents -> ['Kubernetes is a container orchestration platform.']
  answer -> Based on the documents:
Kubernetes is a container orchestration platform.

== not found ==
  question -> What is Rust?
  documents -> []
  answer -> Sorry, I couldn't find relevant documents.
```

The same graph, two questions, two different endings. The routing function is the only thing that changed the path.

### See the graph

```python
print(graph.get_graph().draw_mermaid())
```

```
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
```

The two dotted edges are the conditional ones, and they carry the labels the routing function returned. (The mermaid styling header and the `classDef` lines are omitted - they are colours, not graph structure.)

### The distinction, in one table

| Function                | Role             | Return type                   |
| ----------------------- | ---------------- | ----------------------------- |
| `retrieve_documents()`  | Node             | `dict` - a state update       |
| `generate_answer()`     | Node             | `dict` - a state update       |
| `no_answer()`           | Node             | `dict` - a state update       |
| `check_documents()`     | Routing function | `str` - a routing decision    |

This is the whole distinction. A node changes the state; a routing function changes the path.

### A routing function does not have to return a string

Any hashable value works, as long as the path map uses the same keys:

```python
def check_documents(state: AgentState) -> bool:
    return bool(state["documents"])


builder.add_conditional_edges(
    "retrieve",
    check_documents,
    {
        True: "generate",
        False: "no_answer",
    },
)
```

Enums work the same way, and read better when there are more than two paths.

### Command does both at once

A node can also return a `Command`, which carries a state update **and** the destination in one value. That is how a tool changes the state - see [tools](/langchain/10-tools/) and [multi-agent patterns](/langchain/13-multi-agent/).

So the rule has three parts, not two:

- **Node** - returns a state update, usually a dictionary.
- **Conditional routing function** - returns a routing decision.
- **`Command`** - returns both, in one value.

### Test it yourself

Suppose you change `check_documents()` to this, and leave `add_conditional_edges()` exactly as it is:

```python
def check_documents(state: AgentState) -> dict:
    return {"status": "found"} if state["documents"] else {"status": "not_found"}
```

<div class="quiz" data-answers="b">
	<fieldset class="quiz__q">
		<legend><strong>Q1.</strong> What happens when the graph runs?</legend>
		<label><input type="radio" name="q1" value="a"> It works - a dictionary is a valid routing decision</label>
		<label><input type="radio" name="q1" value="b"> It raises <code>TypeError: unhashable type: 'dict'</code></label>
		<label><input type="radio" name="q1" value="c"> LangGraph reads the <code>status</code> field and routes on it</label>
		<label><input type="radio" name="q1" value="d"> The state gains a <code>status</code> key</label>
	</fieldset>
	<div class="quiz__bar">
		<button type="button" class="quiz__check">Check my answers</button>
		<span class="quiz__count" aria-live="polite">0/1 answered</span>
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

**The answer is B.** The returned value is used as a lookup key in the path map, and a dictionary cannot be a key - so the graph dies before it routes anywhere:

```
TypeError: unhashable type: 'dict'
```

Which is the point of the whole distinction. A dictionary in the wrong slot is not a state update that LangGraph quietly ignores; it is an error, raised the first time the graph runs.

---

## 5. Patterns worth copying

Two shapes come up in every real graph: a loop that has to stop, and a check that has to run before the expensive work.

Both use the same corpus and the same stopwords as [section 4](#4-nodes-and-routing-functions).

### A loop the graph ends itself

The way out of a loop is not always the state changing. Sometimes it is a counter in the state, and the counter is what ends the run.

```python
from typing import NotRequired, TypedDict

from langgraph.graph import END, START, StateGraph

MAX_ATTEMPTS = 2


class State(TypedDict):
    question: str
    documents: list[str]
    answer: str
    attempts: NotRequired[int]
    found: NotRequired[bool]
```

`attempts` and `found` are `NotRequired` because the first node has to read them before anything has written them. `state.get()` is how you read a key that might not be there yet - `state["attempts"]` raises `KeyError` on the first pass.

The node counts the attempt:

```python
def retrieve(state: State) -> dict:
    """Look for documents that match the question."""
    attempts = state.get("attempts", 0) + 1

    # The question words, minus the ones that match everything.
    words = set(state["question"].lower().split()) - STOPWORDS

    matches: list[str] = []
    for document in DOCUMENTS:
        for word in words:
            if word in document.lower():
                matches.append(document)
                break

    return {"documents": matches, "found": bool(matches), "attempts": attempts}
```

The counter goes up on every call, including the successful one. So it counts **attempts**, not retries - which is why the field is named `attempts` and not `retry_count`. A name that lies is a bug waiting for the next reader.

The routing function decides whether to go round again:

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

```
== 5. a question that matches ==
  answer   -> Docker is used to containerize applications.
  attempts -> 1
  found    -> True

== 6. a question that does not match ==
  answer   -> No answer found
  attempts -> 2
  found    -> False
```

The second run routed to `retry`, so `retrieve` ran again. The second attempt hit `MAX_ATTEMPTS`, the route became `exhausted`, and the graph stopped.

**The state ended the loop, not the recursion limit.** The `GraphRecursionError` is the backstop for a loop you forgot to close, not the plan.

At the agent level you get this for free: `ModelRetryMiddleware` and `ToolRetryMiddleware` do the counting for you - see [middleware](/langchain/12-middleware/).

### A guard before the work

The second shape is a cheap check in front of an expensive node.

```python
class State(TypedDict):
    question: str
    documents: list[str]
    answer: str
    question_is_valid: bool


def validate_question(state: State) -> dict:
    """Decide whether the question is worth answering."""
    if not state["question"].strip():
        return {"question_is_valid": False}
    return {"question_is_valid": True}


def route_validation(state: State) -> str:
    """Decide whether to do the work or to answer straight away."""
    if state["question_is_valid"]:
        return "valid"
    return "invalid"
```

The guard is cheap - it reads a string and writes a bool. The node it guards is not. So the invalid branch skips it entirely:

```python
builder.add_conditional_edges(
    "validate",
    route_validation,
    {
        "valid": "retrieve",
        "invalid": "no_answer",
    },
)
```

```
== 5. a question that is not worth asking ==
  answer            -> Sorry, I couldn't find relevant documents.
  question_is_valid -> False
  documents         -> []
```

`retrieve` never ran. Nothing was searched for, and nothing was paid for.

The same idea one level up is a guardrail in [middleware](/langchain/12-middleware/) - the harness around the agent loop refuses the request before it costs anything.

### A key that only some paths write

There is a detail in that output worth stopping on. `documents` was never written on the invalid path, so it is **not in the result at all**:

```
KeyError: 'documents'
```

That is what `result["documents"]` raises on the invalid path. The graph is not wrong - the node that owns that key simply did not run.

So read a key that only some branches write with `result.get("documents", [])`, or declare it `NotRequired`. A `TypedDict` is a promise about the shape of the state, and a key that only one branch writes breaks that promise.

### When the diagram hides a branch

The retry graph has three routes and two conditional edges:

```
  The conditional edges in the graph:
    retrieve -> reply  (exhausted)
    retrieve -> retrieve  (retry)
```

The `found` route is gone. It is not in the picture, and it is not in the graph either - `get_graph().edges` does not have it.

The reason is the path map: `"found"` and `"exhausted"` both point at `reply`. **LangGraph builds one edge per target node**, so two routes to the same node collapse into a single edge, and the label that survives is the alphabetically first one - `exhausted` beats `found`.

Nothing breaks at runtime, because both routes arrive at the same node. But the picture now shows one branch where the code has two, and that is how a diagram starts lying to you.

The fix is to point two routes at two different nodes, or to accept that the diagram is lossy and read the path map instead.

---

## What to take away

- **A node returns a partial update,** not the whole state.
- **A reducer decides how two writes combine.** Without one, the last write wins.
- **Use `add_messages`** for message lists - it handles revised messages by id.
- **Conditional edges need a path map** if you want the graph to be readable.
- **Every loop needs a way out.** If nothing changes the state, you get a `GraphRecursionError`.
- **Use `draw_mermaid()`.** There is no `draw_ascii()` without an extra dependency.
- **A node returns state; a routing function returns a decision.** The return type tells you which one you are reading.
- **A routing function may return any hashable** - string, boolean, enum - as long as the path map uses the same keys.
- **Returning a dictionary from a routing function is an error**, not an implicit state update.
- **A counter in the state can end a loop.** Then the graph stops on its own terms, not at the recursion limit.
- **A guard node runs before the expensive work,** and its invalid branch skips that work entirely.
- **A key that only some branches write is missing from the result.** Read it with `.get()`.
- **Two routes to one node collapse into one edge,** and the diagram loses a branch.


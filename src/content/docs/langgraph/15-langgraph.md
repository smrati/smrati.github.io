---
title: "LangGraph: The API"
description: Nodes, edges, state and reducers - the graph primitives that every agent is built from, and the difference between a node and a routing function
date: 2026-12-29
sidebar:
  order: 3
---

# LangGraph: The API

> **Audience:** Anyone who has used `create_agent` and wants to know what it built underneath.

Part of the [LangGraph course](/langgraph/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output shown above it.

If you have not met the agent loop yet, start with [agents](/langchain/11-agents/) - an agent is a compiled graph, and this lesson is about the graph. If you would rather build one of these yourself first, the [core workflow walkthrough](/langgraph/18-core-workflow/) takes a graph from a single node up to a conversational agent.

Every agent is a compiled graph, so these five ideas are enough to build most of what people build agents for: nodes, edges, state, reducers - and the difference between a node and a routing function.

---

## Table of Contents

1. [Setup](#1-setup)
2. [Nodes and edges](#2-nodes-and-edges)
3. [Reducers](#3-reducers)
4. [Conditional edges](#4-conditional-edges)
5. [Nodes, routing functions, and the guard](#5-nodes-routing-functions-and-the-guard)
6. [Patterns worth copying](#6-patterns-worth-copying)
7. [What to take away](#7-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.10 or newer
- [uv](https://docs.astral.sh/uv/) (or pip/venv — the imports are the same)
- **No API key or model endpoint is needed.** Every example on this page builds and runs a local LangGraph graph with mock data and no model calls.

### Install dependencies

```bash
uv init langgraph-api-demo
cd langgraph-api-demo
uv add langgraph
```

:::caution
These lessons need no `.env` file and no API key. If you extend an example to call a model, keep credentials in `.env` and never commit that file or paste a real key into code.
:::

:::note
The expected outputs below were captured from actual runs of the full scripts. Each full script has `assert` lines for deterministic verification. Focus snippets assume imports and helpers defined in the full script in the same section.
:::

---

## 2. Nodes and edges

A graph is a state, some nodes that read and update it, and edges that say which node runs next.

`01_state_graph.py` — focus on the state, one node, and unconditional edges:

```python
class State(TypedDict):
    question: str
    answer: str
    steps: list[str]

def answer(state: State) -> dict:
    return {
        "answer": f"The answer to '{state['question']}' is 42.",
        "steps": ["answered"],
    }

builder = StateGraph(State)
builder.add_node("answer", answer)
builder.add_edge(START, "answer")
builder.add_edge("answer", END)
```

Expected output (`uv run 01_state_graph.py`, no API key needed, full script below):

```text
answer: THE ANSWER TO 'WHAT IS THE MEANING OF LIFE?' IS 42.
steps: ['shouted']
---
config:
  flowchart:
    curve: linear
---
graph TD;
	__start__([<p>__start__</p>]):::first
	receive(receive)
	answer(answer)
	shout(shout)
	__end__([<p>__end__</p>]):::last
	__start__ --> receive;
	answer --> shout;
	receive --> answer;
	shout --> __end__;
	classDef default fill:#f2f0ff,line-height:1.2
	classDef first fill-opacity:0
	classDef last fill:#bfb6fc
```

What to notice:

- **The state is a `TypedDict`.** Every node receives it and returns a **partial update** - only the keys it changed, not the whole state. That is what makes a node composable.
- **`START` and `END` are the entry and exit points**, and `add_edge` is unconditional - the graph always takes it.
- **Without a reducer the last write wins.** `steps` has no reducer, so `shout` replaced the list rather than adding to it; the result is `['shouted']`. [Section 3](#3-reducers) is about what to do about that.
- **Use `draw_mermaid()` to inspect the graph.** There is no `draw_ascii()` in this version - it wants an extra dependency (`grandalf`) that LangChain does not require. `draw_mermaid_png()` also works, but it posts the diagram to the [mermaid.ink](https://mermaid.ink) API and needs network access; that is fine for a diagram in a README and a bad idea in a build step. `draw_mermaid()` is local, and free.

The graph, drawn:

```mermaid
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
	classDef default fill:#f2f0ff,line-height:1.2
	classDef first fill-opacity:0
	classDef last fill:#bfb6fc
```

<details>
<summary>Full runnable script: <code>01_state_graph.py</code></summary>

```python
from typing import TypedDict

from langgraph.graph import END, START, StateGraph


class State(TypedDict):
    question: str
    answer: str
    steps: list[str]


def receive(state: State) -> dict:
    return {"question": state["question"], "steps": ["received"]}


def answer(state: State) -> dict:
    return {
        "answer": f"The answer to '{state['question']}' is 42.",
        "steps": ["answered"],
    }


def shout(state: State) -> dict:
    return {"answer": state["answer"].upper(), "steps": ["shouted"]}


builder = StateGraph(State)
builder.add_node("receive", receive)
builder.add_node("answer", answer)
builder.add_node("shout", shout)
builder.add_edge(START, "receive")
builder.add_edge("receive", "answer")
builder.add_edge("answer", "shout")
builder.add_edge("shout", END)
graph = builder.compile()

result = graph.invoke({"question": "What is the meaning of life?"})
print("answer:", result["answer"])
print("steps:", result["steps"])
print(graph.get_graph().draw_mermaid())

assert result["answer"] == "THE ANSWER TO 'WHAT IS THE MEANING OF LIFE?' IS 42."
assert result["steps"] == ["shouted"]  # no reducer: last write wins
```

</details>

---

## 3. Reducers

Two nodes writing the same key raises a question: **what is the new value?**

`02_reducers.py` — focus on `Annotated[...]` attaching a reducer to a state field:

```python
def add_one(left: list[str], right: list[str]) -> list[str]:
    return left + right

class State(TypedDict):
    messages: Annotated[list[str], add_one]
    count: int

def first(state: State) -> dict:
    return {"messages": ["first"], "count": 1}

def second(state: State) -> dict:
    return {"messages": ["second"], "count": 2}
```

Expected output (`uv run 02_reducers.py`, no API key needed, full script below):

```text
messages: ['first', 'second']
count: 2
without reducer: ['b']
```

What to notice:

- `Annotated[list[str], add_one]` is the answer. The reducer takes the current value and the new value and returns the combined value - here `['first'] + ['second']`.
- `count` has no reducer, so the second write replaces the first: the last write wins and `count` is `2`.
- The full script runs the no-reducer case side by side: only `'b'` is left, because the second node replaced the list.

### The built-in reducer you will actually use

```python
from langgraph.graph.message import add_messages
```

`add_messages` is for message lists. It appends, and it **updates in place when a message has the same id** - which is what makes an agent's message history correct when a message is revised.

`operator.add` is the built-in reducer for plain lists. Most of the time, `add_messages` is the reducer you want.

<details>
<summary>Full runnable script: <code>02_reducers.py</code></summary>

```python
from typing import Annotated, TypedDict

from langgraph.graph import END, START, StateGraph


def add_one(left: list[str], right: list[str]) -> list[str]:
    """Combine two lists by joining them."""
    return left + right


class State(TypedDict):
    messages: Annotated[list[str], add_one]
    count: int


def first(state: State) -> dict:
    return {"messages": ["first"], "count": 1}


def second(state: State) -> dict:
    return {"messages": ["second"], "count": 2}


builder = StateGraph(State)
builder.add_node("first", first)
builder.add_node("second", second)
builder.add_edge(START, "first")
builder.add_edge("first", "second")
builder.add_edge("second", END)
graph = builder.compile()

result = graph.invoke({"messages": [], "count": 0})
print("messages:", result["messages"])
print("count:", result["count"])
assert result["messages"] == ["first", "second"]  # reducer combined the writes
assert result["count"] == 2  # no reducer: last write wins


class NoReducer(TypedDict):
    messages: list[str]


def a(state: NoReducer) -> dict:
    return {"messages": ["a"]}


def b(state: NoReducer) -> dict:
    return {"messages": ["b"]}


plain = StateGraph(NoReducer)
plain.add_node("a", a)
plain.add_node("b", b)
plain.add_edge(START, "a")
plain.add_edge("a", "b")
plain.add_edge("b", END)
plain_result = plain.compile().invoke({"messages": []})
print("without reducer:", plain_result["messages"])
assert plain_result["messages"] == ["b"]  # last write wins
```

</details>

---

## 4. Conditional edges

A conditional edge lets the graph choose its own next node.

`03_conditional.py` — focus on the routing function and its path map:

```python
def route(state: State) -> str:
    if state["confidence"] >= 0.7:
        return "done"
    return "research"

builder.add_conditional_edges(
    "classify",
    route,
    {"research": "research", "done": "done"},
)
```

Expected output (`uv run 03_conditional.py`, no API key needed, full script below):

```text
confident answer: A guess about 'What is the capital of France?'.
confident score: 0.9
unsure answer: A guess about 'capital of France'.
unsure score: 0.95
```

What to notice:

- The third argument of `add_conditional_edges` is the **path map**: it says which node each return value leads to. Without it, LangGraph uses the returned string as the node name directly. A path map keeps the routing logic and the graph structure in two separate places, and makes the graph readable.
- **`research` goes back to `classify`. That is a loop.** A loop needs a way out: `classify` uses `max(...)`, so its confidence score never goes down; `research` raises it to `0.95`, and the second pass routes to `done`.
- If nothing changes the state, the graph runs until it hits the recursion limit and raises `GraphRecursionError`.

### Loops need a way out

The reason `research` feeds back into `classify` is that `classify` set the confidence back down every time. The fix is that the score never goes down:

```python
def classify(state: State) -> dict:
    fresh = 0.9 if "?" in state["question"] else 0.4
    score = max(state.get("confidence", 0.0), fresh)
    return {"confidence": score, "answer": f"A guess about '{state['question']}'."}
```

**A loop in a graph is bounded by the recursion limit, not by the graph.** If a node does not change the state in a way that leads somewhere else, you get an error rather than an answer:

```text
GraphRecursionError: Recursion limit of 10007 reached without hitting a stop condition.
```

The other way out is to put a counter in the state and let the counter end the loop. That is [section 6](#6-patterns-worth-copying).

<details>
<summary>Full runnable script: <code>03_conditional.py</code></summary>

```python
from typing import TypedDict

from langgraph.graph import END, START, StateGraph


class State(TypedDict):
    question: str
    answer: str
    confidence: float


def classify(state: State) -> dict:
    fresh = 0.9 if "?" in state["question"] else 0.4
    score = max(state.get("confidence", 0.0), fresh)
    return {"confidence": score, "answer": f"A guess about '{state['question']}'."}


def research(state: State) -> dict:
    return {"answer": f"After researching: {state['answer']}", "confidence": 0.95}


def route(state: State) -> str:
    if state["confidence"] >= 0.7:
        return "done"
    return "research"


builder = StateGraph(State)
builder.add_node("classify", classify)
builder.add_node("research", research)
builder.add_node("done", lambda state: {})
builder.add_edge(START, "classify")
builder.add_conditional_edges(
    "classify",
    route,
    {"research": "research", "done": "done"},
)
builder.add_edge("research", "classify")
builder.add_edge("done", END)
graph = builder.compile()

confident = graph.invoke(
    {"question": "What is the capital of France?", "answer": "", "confidence": 0}
)
print("confident answer:", confident["answer"])
print("confident score:", confident["confidence"])
assert confident["confidence"] == 0.9
assert confident["answer"] == "A guess about 'What is the capital of France?'."

unsure = graph.invoke({"question": "capital of France", "answer": "", "confidence": 0})
print("unsure answer:", unsure["answer"])
print("unsure score:", unsure["confidence"])
assert unsure["confidence"] == 0.95
assert unsure["answer"] == "A guess about 'capital of France'."
```

</details>

---

## 5. Nodes, routing functions, and the guard

Not every function in a LangGraph workflow is a node. Some functions do work and update the state. Others do nothing but decide where execution goes next.

**The return type tells you which one you are looking at.**

`04_guard_node.py` — focus on a cheap guard node and the routing function that skips the expensive work:

```python
def validate_question(state: State) -> dict:
    return {"question_is_valid": bool(state["question"].strip())}

def route_validation(state: State) -> str:
    return "valid" if state["question_is_valid"] else "invalid"

builder.add_conditional_edges(
    "validate", route_validation, {"valid": "retrieve", "invalid": "no_answer"}
)
```

Expected output (`uv run 04_guard_node.py`, no API key needed, full script below):

```text
invalid: Sorry, I couldn't find relevant documents. False []
valid: LangGraph helps build stateful AI agent workflows. True ['LangGraph helps build stateful AI agent workflows.']
```

What to notice:

- A node returns a `dict` state update; a routing function returns a routing decision. The distinction, in one table:

  | Function                | Role             | Return type                |
  | ----------------------- | ---------------- | -------------------------- |
  | `retrieve()`            | Node             | `dict` - a state update   |
  | `generate_answer()`     | Node             | `dict` - a state update   |
  | `no_answer()`           | Node             | `dict` - a state update   |
  | `check_documents()`     | Routing function | `str` - a routing decision |

  A node changes the state; a routing function changes the path.
- **The guard is cheap** - it reads a string and writes a bool - and it runs before anything expensive. On the invalid branch `retrieve` never ran, nothing was searched for, and nothing was paid for.
- **A key that only some branches write is missing from the result.** `documents` is in the state, but the invalid branch never wrote it, so `result["documents"]` raises `KeyError: 'documents'`. The graph is not wrong - the node that owns that key simply did not run. Read it with `result.get("documents", [])`, or declare it `NotRequired`.
- The same guard idea one level up is a guardrail in [middleware](/langchain/12-middleware/) - the harness around the agent loop refuses the request before it costs anything.

### A routing function does not have to return a string

Any hashable value works, as long as the path map uses the same keys:

```python
def check_documents(state: State) -> bool:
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

### Test it yourself

Suppose you change `check_documents()` to this, and leave `add_conditional_edges()` exactly as it is:

```python
def check_documents(state: State) -> dict:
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

```text
TypeError: unhashable type: 'dict'
```

Which is the point of the whole distinction. A dictionary in the wrong slot is not a state update that LangGraph quietly ignores; it is an error, raised the first time the graph runs.

<details>
<summary>Full runnable script: <code>04_guard_node.py</code></summary>

```python
from typing import TypedDict

from langgraph.graph import END, START, StateGraph

DOCUMENTS = [
    "Kubernetes is a container orchestration platform.",
    "Docker is used to containerize applications.",
    "LangGraph helps build stateful AI agent workflows.",
]

class State(TypedDict):
    question: str
    documents: list[str]
    answer: str
    question_is_valid: bool

def validate_question(state: State) -> dict:
    return {"question_is_valid": bool(state["question"].strip())}
def route_validation(state: State) -> str:
    return "valid" if state["question_is_valid"] else "invalid"
def retrieve(state: State) -> dict:
    words = state["question"].lower().split()
    matches = [d for d in DOCUMENTS if any(w in d.lower() for w in words)]
    return {"documents": matches}
def check_documents(state: State) -> str:
    return "found" if state["documents"] else "not_found"
def generate_answer(state: State) -> dict:
    return {"answer": "Based on the documents:\n" + "\n".join(state["documents"])}
def no_answer(state: State) -> dict:
    return {"answer": "Sorry, I couldn't find relevant documents."}

builder = StateGraph(State)
builder.add_node("validate", validate_question)
builder.add_node("retrieve", retrieve)
builder.add_node("generate", generate_answer)
builder.add_node("no_answer", no_answer)
builder.add_edge(START, "validate")
builder.add_conditional_edges(
    "validate", route_validation, {"valid": "retrieve", "invalid": "no_answer"}
)
builder.add_conditional_edges(
    "retrieve", check_documents, {"found": "generate", "not_found": "no_answer"}
)
builder.add_edge("generate", END)
builder.add_edge("no_answer", END)
graph = builder.compile()

invalid = graph.invoke({"question": ""})
print("invalid:", invalid["answer"], invalid["question_is_valid"], invalid.get("documents", []))
assert invalid["question_is_valid"] is False
assert "documents" not in invalid  # retrieve never ran

valid = graph.invoke({"question": "langgraph"})
print("valid:", valid["answer"].splitlines()[1], valid["question_is_valid"], valid["documents"])
assert valid["question_is_valid"] is True
assert valid["documents"] == ["LangGraph helps build stateful AI agent workflows."]
```

</details>

---

## 6. Patterns worth copying

Two shapes come up in every real graph: a loop that has to stop, and a check that has to run before the expensive work.

`05_retry_loop.py` — focus on the routing function that counts attempts and ends the loop:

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

Expected output (`uv run 05_retry_loop.py`, no API key needed, full script below):

```text
matched: Docker is used to containerize applications. 1 True
missed: No answer found 2 False
edge: retrieve -> reply (exhausted)
edge: retrieve -> retrieve (retry)
```

What to notice:

- **The counter goes up on every call, including the successful one.** So it counts **attempts**, not retries - which is why the field is named `attempts` and not `retry_count`. A name that lies is a bug waiting for the next reader.
- **`"retry": "retrieve"` is the whole mechanism.** The graph goes back to the node it just ran, and the counter is what stops it.
- **The state ended the loop, not the recursion limit.** `GraphRecursionError` is the backstop for a loop you forgot to close, not the plan.
- `attempts` and `found` are `NotRequired`, because the first node reads them before anything has written them; `state.get(...)` is the safe way to read them.
- At the agent level you get this for free: `ModelRetryMiddleware` and `ToolRetryMiddleware` do the counting for you - see [middleware](/langchain/12-middleware/).

### When the diagram hides a branch

The retry graph has three routes and two conditional edges:

```text
  The conditional edges in the graph:
    retrieve -> reply  (exhausted)
    retrieve -> retrieve  (retry)
```

The `found` route is gone. It is not in the picture, and it is not in the graph either - `get_graph().edges` does not have it.

The reason is the path map: `"found"` and `"exhausted"` both point at `reply`. **LangGraph builds one edge per target node**, so two routes to the same node collapse into a single edge, and the label that survives is the alphabetically first one - `exhausted` beats `found`.

Nothing breaks at run time, because both routes arrive at the same node. But the picture now shows one branch where the code has two, and that is how a diagram starts lying to you.

The fix is to point two routes at two different nodes, or to accept that the diagram is lossy and read the path map instead.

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

<details>
<summary>Full runnable script: <code>05_retry_loop.py</code></summary>

```python
from typing import NotRequired, TypedDict

from langgraph.graph import END, START, StateGraph

DOCUMENTS = [
    "Kubernetes is a container orchestration platform.",
    "Docker is used to containerize applications.",
    "LangGraph helps build stateful AI agent workflows.",
]
STOPWORDS = {"what", "is", "a", "the"}
MAX_ATTEMPTS = 2

class State(TypedDict):
    question: str
    documents: list[str]
    answer: str
    attempts: NotRequired[int]
    found: NotRequired[bool]
def retrieve(state: State) -> dict:
    attempts = state.get("attempts", 0) + 1
    words = set(state["question"].lower().split()) - STOPWORDS
    matches = [d for d in DOCUMENTS if any(w in d.lower() for w in words)]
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
builder.add_node("retrieve", retrieve)
builder.add_node("reply", reply)
builder.add_edge(START, "retrieve")
builder.add_conditional_edges(
    "retrieve",
    check_attempts,
    {"found": "reply", "retry": "retrieve", "exhausted": "reply"},
)
builder.add_edge("reply", END)
graph = builder.compile()

matched = graph.invoke({"question": "docker"})
print("matched:", matched["answer"], matched["attempts"], matched["found"])
assert matched["attempts"] == 1 and matched["found"] is True

missed = graph.invoke({"question": "rust"})
print("missed:", missed["answer"], missed["attempts"], missed["found"])
assert missed["attempts"] == 2 and missed["found"] is False

for edge in graph.get_graph().edges:
    if edge.conditional:
        print(f"edge: {edge.source} -> {edge.target} ({edge.data})")
```

</details>

---

## 7. What to take away

- **A node returns a partial update,** not the whole state.
- **A reducer decides how two writes combine.** Without one, the last write wins.
- **Use `add_messages`** for message lists - it handles revised messages by id.
- **Conditional edges need a path map** if you want the graph to be readable.
- **Every loop needs a way out.** If nothing changes the state, you get a `GraphRecursionError`.
- **Use `draw_mermaid()`.** There is no `draw_ascii()` without an extra dependency.
- **A node returns state; a routing function returns a decision.** The return type tells you which one you are reading.
- **A routing function may return any hashable** - string, boolean, enum - as long as the path map uses the same keys.
- **Returning a dictionary from a routing function is an error,** not an implicit state update.
- **A counter in the state can end a loop.** Then the graph stops on its own terms, not at the recursion limit.
- **A guard node runs before the expensive work,** and its invalid branch skips that work entirely.
- **A key that only some branches write is missing from the result.** Read it with `.get()`.
- **Two routes to one node collapse into one edge,** and the diagram loses a branch.

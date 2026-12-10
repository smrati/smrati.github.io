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

Five scripts in `course/15_graph/`. **Every lesson below shows the whole script**, so you can copy one block into a file and run it - the command is printed above it. Each script prints numbered sections and labels its own output, so running it teaches the lesson without you having to read the article first.

Every agent is a compiled graph, so these five ideas are enough to build most of what people build agents for: nodes, edges, state, reducers - and the difference between a node and a routing function.

---

## Table of Contents

1. [Nodes and edges](#1-nodes-and-edges)
2. [Reducers](#2-reducers)
3. [Conditional edges](#3-conditional-edges)
4. [Nodes, routing functions, and the guard](#4-nodes-routing-functions-and-the-guard)
5. [Patterns worth copying](#5-patterns-worth-copying)

---

## 1. Nodes and edges

The script - `course/15_graph/00_state_graph.py`:

```bash
uv run python course/15_graph/00_state_graph.py
```

```python
"""StateGraph: nodes, edges and state.

    uv run python course/15_graph/00_state_graph.py
"""

from __future__ import annotations

from typing import TypedDict

from langgraph.graph import END, START, StateGraph


class State(TypedDict):
    """What the graph carries from node to node."""

    question: str
    answer: str
    steps: list[str]


def main() -> None:
    # --- 1. the state -----------------------------------------------------------
    print("== 1. the state ==")
    print("  fields ->", list(State.__annotations__.keys()))
    print("  The state is a TypedDict. Every node gets it and returns a")
    print("  partial update.")

    # --- 2. the nodes -----------------------------------------------------------
    print("\n== 2. the nodes ==")

    def receive(state: State) -> dict:
        return {"question": state["question"], "steps": ["received"]}

    def answer(state: State) -> dict:
        return {"answer": f"The answer to '{state['question']}' is 42.", "steps": ["answered"]}

    def shout(state: State) -> dict:
        return {"answer": state["answer"].upper(), "steps": ["shouted"]}

    # --- 3. wire it up ----------------------------------------------------------
    print("\n== 3. wire it up ==")
    builder = StateGraph(State)
    builder.add_node("receive", receive)
    builder.add_node("answer", answer)
    builder.add_node("shout", shout)
    builder.add_edge(START, "receive")
    builder.add_edge("receive", "answer")
    builder.add_edge("answer", "shout")
    builder.add_edge("shout", END)
    graph = builder.compile()
    print("  type ->", type(graph).__name__)

    # --- 4. run it --------------------------------------------------------------
    print("\n== 4. run it ==")
    result = graph.invoke({"question": "What is the meaning of life?"})
    print("  answer ->", result["answer"])
    print("  steps  ->", result["steps"])

    # --- 5. see the graph --------------------------------------------------------
    print("\n== 5. see the graph ==")
    print(graph.get_graph().draw_mermaid())


if __name__ == "__main__":
    main()
```

Two things to take from it.

**The state is a TypedDict. Every node gets it and returns a partial update.** It says what it changed, not the whole state. That is what makes a node composable.

**`START` and `END` are the entry and the exit points, and `add_edge` is unconditional.** The graph always takes it.

```
== 1. the state ==
  fields -> ['question', 'answer', 'steps']
  The state is a TypedDict. Every node gets it and returns a
  partial update.

== 2. the nodes ==

== 3. wire it up ==
  type -> CompiledStateGraph

== 4. run it ==
  answer -> THE ANSWER TO 'WHAT IS THE MEANING OF LIFE?' IS 42.
  steps  -> ['shouted']

== 5. see the graph ==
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

The `steps` list has no reducer, so the last write wins - `shout` replaced the list rather than adding to it. [Section 2](#2-reducers) is about what to do about that.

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

There is no `draw_ascii()` in this version - it wants an extra dependency (`grandalf`) that LangChain does not require. Use `draw_mermaid()`.

`draw_mermaid_png()` also works, but it posts the diagram to the [mermaid.ink](https://mermaid.ink) API and needs network access to do it. That is fine for a diagram in a README and a bad idea in a build step - `draw_mermaid()` is local, and free.

---

## 2. Reducers

Two nodes writing the same key raises a question: **what is the new value?**

The script - `course/15_graph/01_reducers.py`:

```bash
uv run python course/15_graph/01_reducers.py
```

```python
"""Reducers: how two updates to the same key are combined.

    uv run python course/15_graph/01_reducers.py
"""

from __future__ import annotations

from typing import Annotated, TypedDict

from langgraph.graph import END, START, StateGraph


def add_one(left: list[str], right: list[str]) -> list[str]:
    """Combine two lists by joining them."""
    return left + right


class State(TypedDict):
    """The state, with a reducer on one field."""

    messages: Annotated[list[str], add_one]
    count: int


def first(state: State) -> dict:
    return {"messages": ["first"], "count": 1}


def second(state: State) -> dict:
    return {"messages": ["second"], "count": 2}


def main() -> None:
    # --- 1. the problem ---------------------------------------------------------
    print("== 1. the problem ==")
    print("  Two nodes both write 'messages'. What is the new value?")
    print("  Without a reducer, the second write replaces the first.")
    print("  With one, LangGraph asks the reducer how to combine them.")

    # --- 2. the reducer ----------------------------------------------------------
    print("\n== 2. the reducer ==")
    print("  Annotated[list[str], add_one]")
    print("  The reducer takes the current value and the new value, and")
    print("  returns the combined value.")

    # --- 3. two nodes writing the same key ----------------------------------------
    print("\n== 3. two nodes writing the same key ==")
    builder = StateGraph(State)
    builder.add_node("first", first)
    builder.add_node("second", second)
    builder.add_edge(START, "first")
    builder.add_edge("first", "second")
    builder.add_edge("second", END)
    graph = builder.compile()

    result = graph.invoke({"messages": [], "count": 0})
    print("  messages ->", result["messages"])
    print("  count    ->", result["count"])
    print("  'messages' was combined. 'count' was replaced - it has no")
    print("  reducer, so the last write wins.")

    # --- 4. the built-in reducers -------------------------------------------------
    print("\n== 4. the built-in reducers ==")
    from langgraph.graph.message import add_messages

    print("  add_messages - for message lists. It appends, and updates in")
    print("                 place when a message has the same id.")
    print("  operator.add - for lists")
    print("  Most of the time you want add_messages.")

    # --- 5. what happens without a reducer ------------------------------------------
    print("\n== 5. what happens without a reducer ==")

    class NoReducer(TypedDict):
        messages: list[str]

    def a(state: NoReducer) -> dict:
        return {"messages": ["a"]}

    def b(state: NoReducer) -> dict:
        return {"messages": ["b"]}

    builder = StateGraph(NoReducer)
    builder.add_node("a", a)
    builder.add_node("b", b)
    builder.add_edge(START, "a")
    builder.add_edge("a", "b")
    builder.add_edge("b", END)
    graph = builder.compile()
    result = graph.invoke({"messages": []})
    print("  messages ->", result["messages"])
    print("  Only 'b' is left. That is what 'last write wins' looks like.")


if __name__ == "__main__":
    main()
```

`Annotated[list[str], add_one]` is the answer. The reducer takes the current value and the new value, and returns the combined value.

Without a reducer, the second write replaces the first - that is what "last write wins" looks like, and the script shows both cases side by side.

```
== 1. the problem ==
  Two nodes both write 'messages'. What is the new value?
  Without a reducer, the second write replaces the first.
  With one, LangGraph asks the reducer how to combine them.

== 2. the reducer ==
  Annotated[list[str], add_one]
  The reducer takes the current value and the new value, and
  returns the combined value.

== 3. two nodes writing the same key ==
  messages -> ['first', 'second']
  count    -> 2
  'messages' was combined. 'count' was replaced - it has no
  reducer, so the last write wins.

== 4. the built-in reducers ==
  add_messages - for message lists. It appends, and updates in
                 place when a message has the same id.
  operator.add - for lists
  Most of the time you want add_messages.

== 5. what happens without a reducer ==
  messages -> ['b']
  Only 'b' is left. That is what 'last write wins' looks like.
```

### The built-in reducer you will actually use

```python
from langgraph.graph.message import add_messages
```

`add_messages` is for message lists. It appends, and it **updates in place when a message has the same id** - which is what makes an agent's message history correct when a message is revised.

Most of the time, `add_messages` is the reducer you want.

---

## 3. Conditional edges

A conditional edge lets the graph choose its own next node.

The script - `course/15_graph/02_conditional.py`:

```bash
uv run python course/15_graph/02_conditional.py
```

```python
"""Conditional edges: letting the graph choose its own next node.

    uv run python course/15_graph/02_conditional.py
"""

from __future__ import annotations

from typing import TypedDict

from langgraph.graph import END, START, StateGraph


class State(TypedDict):
    """What the graph carries."""

    question: str
    answer: str
    confidence: float


def classify(state: State) -> dict:
    """Give the question a confidence score.

    The score never goes down. That is what stops the loop below.
    """
    question = state["question"]
    fresh = 0.9 if "?" in question else 0.4
    score = max(state.get("confidence", 0.0), fresh)
    return {"confidence": score, "answer": f"A guess about '{question}'."}


def research(state: State) -> dict:
    """Do more work when the first answer was not confident.

    The confidence goes up, so the graph does not loop for ever.
    """
    return {
        "answer": f"After researching: {state['answer']}",
        "confidence": 0.95,
    }


def route(state: State) -> str:
    """Pick the next node."""
    if state["confidence"] >= 0.7:
        return "done"
    return "research"


def main() -> None:
    # --- 1. the graph -----------------------------------------------------------
    print("== 1. the graph ==")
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
    print("  type ->", type(graph).__name__)

    # --- 2. a confident question --------------------------------------------------
    print("\n== 2. a confident question ==")
    result = graph.invoke({"question": "What is the capital of France?", "answer": "", "confidence": 0})
    print("  answer     ->", result["answer"])
    print("  confidence ->", result["confidence"])

    # --- 3. an unconfident question -----------------------------------------------
    print("\n== 3. an unconfident question ==")
    result = graph.invoke({"question": "capital of France", "answer": "", "confidence": 0})
    print("  answer     ->", result["answer"])
    print("  confidence ->", result["confidence"])

    # --- 4. the path map -----------------------------------------------------------
    print("\n== 4. the path map ==")
    print("  The third argument to add_conditional_edges is the path map:")
    print('    {"research": "research", "done": "done"}')
    print("  It says which node each return value leads to. Without it,")
    print("  LangGraph uses the returned string as the node name directly.")
    print("  A path map keeps the routing logic and the graph structure")
    print("  in two separate places, and makes the graph readable.")

    # --- 5. the loop --------------------------------------------------------------
    print("\n== 5. the loop ==")
    print("  'research' goes back to 'classify'. That is a loop.")
    print("  A loop needs a way out: the research node raises the")
    print("  confidence, so the second pass routes to 'done'.")
    print("  If nothing changes the state, the graph runs until it hits the")
    print("  recursion limit - and you get a GraphRecursionError.")


if __name__ == "__main__":
    main()
```

The third argument of `add_conditional_edges` is the **path map**: it says which node each return value leads to.

Without it, LangGraph uses the returned string as the node name directly. A path map keeps the routing logic and the graph structure in two separate places, and makes the graph readable.

```
== 1. the graph ==
  type -> CompiledStateGraph

== 2. a confident question ==
  answer     -> A guess about 'What is the capital of France?'.
  confidence -> 0.9

== 3. an unconfident question ==
  answer     -> A guess about 'capital of France'.
  confidence -> 0.95

== 4. the path map ==
  The third argument to add_conditional_edges is the path map:
    {"research": "research", "done": "done"}
  It says which node each return value leads to. Without it,
  LangGraph uses the returned string as the node name directly.
  A path map keeps the routing logic and the graph structure
  in two separate places, and makes the graph readable.

== 5. the loop ==
  'research' goes back to 'classify'. That is a loop.
  A loop needs a way out: the research node raises the
  confidence, so the second pass routes to 'done'.
  If nothing changes the state, the graph runs until it hits the
  recursion limit - and you get a GraphRecursionError.
```

### Loops need a way out

The reason `research` feeds back into `classify` is that `classify` set the confidence back down every time. The fix is that the score never goes down:

```python
def classify(state: State) -> dict:
    fresh = 0.9 if "?" in question else 0.4
    score = max(state.get("confidence", 0.0), fresh)
    return {"confidence": score, "answer": ...}
```

**A loop in a graph is bounded by the recursion limit, not by the graph.** If a node does not change the state in a way that leads somewhere else, you get an error rather than an answer:

```
GraphRecursionError: Recursion limit of 10007 reached without hitting a stop condition.
```

The other way out is to put a counter in the state and let the counter end the loop. That is [section 5](#5-patterns-worth-copying).

---

## 4. Nodes, routing functions, and the guard

Not every function in a LangGraph workflow is a node. Some functions do work and update the state. Others do nothing but decide where execution goes next.

**The return type tells you which one you are looking at.**

The script - `course/15_graph/04_guard_node.py`:

```bash
uv run python course/15_graph/04_guard_node.py
```

```python
"""A guard node: refusing the work before it starts.

    uv run python course/15_graph/04_guard_node.py
"""

from __future__ import annotations

from typing import TypedDict

from langgraph.graph import END, START, StateGraph

# A tiny corpus to search, so the lesson is about the guard and not about
# retrieval.
DOCUMENTS = [
    "Kubernetes is a container orchestration platform.",
    "Docker is used to containerize applications.",
    "LangGraph helps build stateful AI agent workflows.",
]


class State(TypedDict):
    """What the graph carries from node to node."""

    question: str
    documents: list[str]
    answer: str
    question_is_valid: bool


def validate_question(state: State) -> dict:
    """Decide whether the question is worth answering.

    This is the guard. It is cheap - it reads a string and writes a bool -
    and it runs before anything expensive.
    """
    if not state["question"].strip():
        return {"question_is_valid": False}
    return {"question_is_valid": True}


def route_validation(state: State) -> str:
    """Decide whether to do the work or to answer straight away."""
    if state["question_is_valid"]:
        return "valid"
    return "invalid"


def retrieve(state: State) -> dict:
    """Look for documents that match the question."""
    matches: list[str] = []
    for document in DOCUMENTS:
        for word in state["question"].lower().split():
            if word in document.lower():
                matches.append(document)
                break

    return {"documents": matches}


def check_documents(state: State) -> str:
    """Decide whether the documents are enough to answer from."""
    if state["documents"]:
        return "found"
    return "not_found"


def generate_answer(state: State) -> dict:
    """Answer from the documents that were retrieved."""
    answer = "Based on the documents:\n"
    answer += "\n".join(state["documents"])
    return {"answer": answer}


def no_answer(state: State) -> dict:
    """Say that there is nothing to answer from."""
    return {"answer": "Sorry, I couldn't find relevant documents."}


def main() -> None:
    # --- 1. the state -------------------------------------------------------------
    print("== 1. the state ==")
    print("  fields ->", list(State.__annotations__.keys()))
    print("  'question_is_valid' is a flag the guard writes and the routing")
    print("  function reads. The state is how two nodes talk to each other.")

    # --- 2. the guard -------------------------------------------------------------
    print("\n== 2. the guard ==")
    print("  validate_question() is cheap. It reads one string and writes")
    print("  one bool. It runs before the expensive node, not after it.")

    # --- 3. the routing function --------------------------------------------------
    print("\n== 3. the routing function ==")
    print("  route_validation() returns a node name: 'valid' or 'invalid'.")
    print("  'invalid' goes straight to 'no_answer', so 'retrieve' never")
    print("  runs for a question that was never going to be answered.")

    # --- 4. the graph -------------------------------------------------------------
    print("\n== 4. the graph ==")
    builder = StateGraph(State)
    builder.add_node("validate", validate_question)
    builder.add_node("retrieve", retrieve)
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
        check_documents,
        {
            "found": "generate",
            "not_found": "no_answer",
        },
    )
    builder.add_edge("generate", END)
    builder.add_edge("no_answer", END)
    graph = builder.compile()
    print("  type ->", type(graph).__name__)

    # --- 5. a question that is not worth asking -------------------------------------
    print("\n== 5. a question that is not worth asking ==")
    result = graph.invoke({"question": ""})
    print("  answer            ->", result["answer"])
    print("  question_is_valid ->", result["question_is_valid"])
    # 'retrieve' never ran, so 'documents' was never written. The key is not
    # in the result at all - result["documents"] raises KeyError. Read it
    # with .get(), or declare it NotRequired.
    print("  documents         ->", result.get("documents", []))
    print("  The guard stopped it. 'retrieve' never ran, so there was")
    print("  nothing to retrieve and nothing was searched for.")

    # --- 6. a question worth answering ------------------------------------------------
    print("\n== 6. a question worth answering ==")
    # A one-word question, because the lesson here is the guard and not the
    # matching. Matching every word of "What is langgraph ?" would hit
    # every document, because "what" and "is" are in all of them - the
    # STOPWORDS set in 03_retry_loop.py is the fix.
    result = graph.invoke({"question": "langgraph"})
    print("  answer            ->", result["answer"])
    print("  question_is_valid ->", result["question_is_valid"])
    print("  documents         ->", result["documents"])

    # --- 7. see the graph ----------------------------------------------------------------
    print("\n== 7. see the graph ==")
    print("  The 'invalid' edge skips over 'retrieve' entirely. That is the")
    print("  whole point of the guard: the expensive node is only reached")
    print("  when the cheap node said yes.")
    print(graph.get_graph().draw_mermaid())


if __name__ == "__main__":
    main()
```

The distinction, in one table:

| Function                | Role             | Return type                |
| ----------------------- | ---------------- | -------------------------- |
| `retrieve()`            | Node             | `dict` - a state update   |
| `generate_answer()`     | Node             | `dict` - a state update   |
| `no_answer()`           | Node             | `dict` - a state update   |
| `check_documents()`     | Routing function | `str` - a routing decision |

This is the whole distinction. A node changes the state; a routing function changes the path.

```
== 1. the state ==
  fields -> ['question', 'documents', 'answer', 'question_is_valid']
  'question_is_valid' is a flag the guard writes and the routing
  function reads. The state is how two nodes talk to each other.

== 2. the guard ==
  validate_question() is cheap. It reads one string and writes
  one bool. It runs before the expensive node, not after it.

== 3. the routing function ==
  route_validation() returns a node name: 'valid' or 'invalid'.
  'invalid' goes straight to 'no_answer', so 'retrieve' never
  runs for a question that was never going to be answered.

== 4. the graph ==
  type -> CompiledStateGraph

== 5. a question that is not worth asking ==
  answer            -> Sorry, I couldn't find relevant documents.
  question_is_valid -> False
  documents         -> []
  The guard stopped it. 'retrieve' never ran, so there was
  nothing to retrieve and nothing was searched for.

== 6. a question worth answering ==
  answer            -> Based on the documents:
LangGraph helps build stateful AI agent workflows.
  question_is_valid -> True
  documents         -> ['LangGraph helps build stateful AI agent workflows.']

== 7. see the graph ==
  The 'invalid' edge skips over 'retrieve' entirely. That is the
  whole point of the guard: the expensive node is only reached
  when the cheap node said yes.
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
```

### The guard in front of the work

The guard is cheap - it reads a string and writes a bool. The node it guards is not. So the invalid branch skips it entirely: `retrieve` never ran, nothing was searched for, and nothing was paid for.

The same idea one level up is a guardrail in [middleware](/langchain/12-middleware/) - the harness around the agent loop refuses the request before it costs anything.

### A key that only some branches write

`documents` is in the state, but the invalid branch never wrote it, so it is **not in the result at all**:

```
KeyError: 'documents'
```

That is what `result["documents"]` raises on the invalid path. The graph is not wrong - the node that owns that key simply did not run.

So read a key that only some branches write with `result.get("documents", [])`, or declare it `NotRequired`. A `TypedDict` is a promise about the shape of the state, and a key that only one branch writes breaks that promise.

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
	(() => {{
		const quiz = document.querySelector('.quiz');
		if (!quiz) return;
		const answers = quiz.dataset.answers.split(',');
		const questions = [...quiz.querySelectorAll('.quiz__q')];
		const count = quiz.querySelector('.quiz__count');
		const score = quiz.querySelector('.quiz__score');
		const updateCount = () => {{
			const answered = questions.filter((q) => q.querySelector('input:checked')).length;
			count.textContent = `${{answered}}/${{questions.length}} answered`;
		}};
		quiz.addEventListener('change', updateCount);
		quiz.querySelector('.quiz__check').addEventListener('click', () => {{
			let correct = 0;
			questions.forEach((q, i) => {{
				const picked = q.querySelector('input:checked');
				const ok = picked !== null && picked.value === answers[i];
				if (ok) correct += 1;
				q.dataset.result = picked ? (ok ? 'correct' : 'wrong') : 'unanswered';
			}});
			score.hidden = false;
			score.textContent = `${{correct}}/${{questions.length}} correct. The answer is explained below.`;
		}});
		updateCount();
	}})();
</script>

**The answer is B.** The returned value is used as a lookup key in the path map, and a dictionary cannot be a key - so the graph dies before it routes anywhere:

```
TypeError: unhashable type: 'dict'
```

Which is the point of the whole distinction. A dictionary in the wrong slot is not a state update that LangGraph quietly ignores; it is an error, raised the first time the graph runs.

---

## 5. Patterns worth copying

Two shapes come up in every real graph: a loop that has to stop, and a check that has to run before the expensive work.

The script - `course/15_graph/03_retry_loop.py`:

```bash
uv run python course/15_graph/03_retry_loop.py
```

```python
"""A loop the graph ends itself: counting the attempts in the state.

    uv run python course/15_graph/03_retry_loop.py
"""

from __future__ import annotations

from typing import NotRequired, TypedDict

from langgraph.graph import END, START, StateGraph

# A tiny corpus to search, so the lesson is about the loop and not about
# retrieval.
DOCUMENTS = [
    "Kubernetes is a container orchestration platform.",
    "Docker is used to containerize applications.",
    "LangGraph helps build stateful AI agent workflows.",
]

# Words that appear in every document and would match all of them.
STOPWORDS = {"what", "is", "a", "the", "do", "you", "tell", "me", "about"}

# How many times the graph tries before it gives up.
MAX_ATTEMPTS = 2


class State(TypedDict):
    """What the graph carries from node to node.

    `attempts` and `found` are NotRequired because the first node has to be
    able to read them before anything has written them. `state.get()` is how
    you read a key that might not be there yet.
    """

    question: str
    documents: list[str]
    answer: str
    attempts: NotRequired[int]
    found: NotRequired[bool]


def retrieve(state: State) -> dict:
    """Look for documents that match the question.

    The counter goes up on every call, including the successful one, so it
    counts attempts rather than retries. That is why the field is called
    `attempts` and not `retry_count`.
    """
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


def reply(state: State) -> dict:
    """Answer with what was found, or say that there was nothing."""
    if state.get("found", False):
        return {"answer": "\n".join(state["documents"])}
    return {"answer": "No answer found"}


def check_attempts(state: State) -> str:
    """Decide whether to try again, to answer, or to give up.

    This is a routing function, not a node: it returns the name of the next
    node and never updates the state.
    """
    if state.get("found", False):
        return "found"

    if state.get("attempts", 0) < MAX_ATTEMPTS:
        return "retry"

    return "exhausted"


def main() -> None:
    # --- 1. the state -------------------------------------------------------------
    print("== 1. the state ==")
    print("  fields ->", list(State.__annotations__.keys()))
    print("  'attempts' is NotRequired. The first node reads it before")
    print("  anything has written it, so state.get('attempts', 0) is the")
    print("  safe way to read it.")

    # --- 2. the node --------------------------------------------------------------
    print("\n== 2. the node ==")
    print("  'retrieve' does the work and counts the attempt.")
    print("  It returns a partial update - three keys, not the whole state.")

    # --- 3. the routing function --------------------------------------------------
    print("\n== 3. the routing function ==")
    print("  check_attempts() returns a node name, not a state update.")
    print("  'retry' sends the graph back to 'retrieve'. That is the loop.")

    # --- 4. the graph -------------------------------------------------------------
    print("\n== 4. the graph ==")
    builder = StateGraph(State)
    builder.add_node("retrieve", retrieve)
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

    # --- 5. a question that matches ------------------------------------------------
    print("\n== 5. a question that matches ==")
    result = graph.invoke({"question": "docker"})
    print("  answer   ->", result["answer"])
    print("  attempts ->", result["attempts"])
    print("  found    ->", result["found"])
    print("  One attempt. The route was 'found', and the graph went to")
    print("  'reply'.")

    # --- 6. a question that does not match -------------------------------------------
    print("\n== 6. a question that does not match ==")
    result = graph.invoke({"question": "rust"})
    print("  answer   ->", result["answer"])
    print("  attempts ->", result["attempts"])
    print("  found    ->", result["found"])
    print("  The route was 'retry', so 'retrieve' ran again. The second")
    print("  attempt hit MAX_ATTEMPTS, the route became 'exhausted', and")
    print("  the graph stopped. The state ended the loop - not the")
    print("  recursion limit.")

    # --- 7. see the graph ------------------------------------------------------------
    print("\n== 7. see the graph ==")
    print("  The edge back into 'retrieve' is the loop. Note that there is")
    print("  no 'found' edge: 'found' and 'exhausted' both point at 'reply',")
    print("  so LangGraph builds one edge and keeps the alphabetically")
    print("  first label.")
    print("  The conditional edges in the graph:")
    for edge in graph.get_graph().edges:
        if edge.conditional:
            print(f"    {edge.source} -> {edge.target}  ({edge.data})")
    print(graph.get_graph().draw_mermaid())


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

== 2. the node ==
  'retrieve' does the work and counts the attempt.
  It returns a partial update - three keys, not the whole state.

== 3. the routing function ==
  check_attempts() returns a node name, not a state update.
  'retry' sends the graph back to 'retrieve'. That is the loop.

== 4. the graph ==
  type -> CompiledStateGraph

== 5. a question that matches ==
  answer   -> Docker is used to containerize applications.
  attempts -> 1
  found    -> True
  One attempt. The route was 'found', and the graph went to
  'reply'.

== 6. a question that does not match ==
  answer   -> No answer found
  attempts -> 2
  found    -> False
  The route was 'retry', so 'retrieve' ran again. The second
  attempt hit MAX_ATTEMPTS, the route became 'exhausted', and
  the graph stopped. The state ended the loop - not the
  recursion limit.

== 7. see the graph ==
  The edge back into 'retrieve' is the loop. Note that there is
  no 'found' edge: 'found' and 'exhausted' both point at 'reply',
  so LangGraph builds one edge and keeps the alphabetically
  first label.
  The conditional edges in the graph:
    retrieve -> reply  (exhausted)
    retrieve -> retrieve  (retry)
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
```

**The state ended the loop, not the recursion limit.** The `GraphRecursionError` is the backstop for a loop you forgot to close, not the plan.

At the agent level you get this for free: `ModelRetryMiddleware` and `ToolRetryMiddleware` do the counting for you - see [middleware](/langchain/12-middleware/).

### When the diagram hides a branch

The retry graph has three routes and two conditional edges:

```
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
- **Returning a dictionary from a routing function is an error,** not an implicit state update.
- **A counter in the state can end a loop.** Then the graph stops on its own terms, not at the recursion limit.
- **A guard node runs before the expensive work,** and its invalid branch skips that work entirely.
- **A key that only some branches write is missing from the result.** Read it with `.get()`.
- **Two routes to one node collapse into one edge,** and the diagram loses a branch.

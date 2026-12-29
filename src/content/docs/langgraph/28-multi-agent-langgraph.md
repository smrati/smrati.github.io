---
title: "LangGraph: Multi-agent patterns"
description: "Supervisors, handoffs, teams as subgraphs and critic loops in core LangGraph - deterministic mock agents that show the topology without extra packages"
date: 2026-12-29
sidebar:
  order: 15
---

# LangGraph: Multi-agent patterns

> **Audience:** Anyone who wants several agents or roles to cooperate in one graph, and does not want a framework to hide the wiring.

Part of the [LangGraph course](/langgraph/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output shown above it.

The [LangChain multi-agent lesson](/langchain/13-multi-agent/) covers handoffs, subagents and routers at the framework level. This lesson builds the same shapes directly in LangGraph: a **supervisor** choosing who works next, **handoffs** from one specialist to another, **teams** wrapped as subgraphs, and a bounded **critic loop** as a quality gate. There are no extra packages to install (`langgraph-supervisor` or `langgraph-swarm` are not needed): `StateGraph`, `Command`, `END` and subgraphs cover all four. Each "agent" is a plain deterministic Python function, so the state and the route are the only things on show. In a real graph, each mock function becomes a model call or a tool node.

---

## Table of Contents

1. [Setup](#1-setup)
2. [Supervisor](#2-supervisor)
3. [Handoffs](#3-handoffs)
4. [Teams as subgraphs](#4-teams-as-subgraphs)
5. [A critic loop as a guardrail](#5-a-critic-loop-as-a-guardrail)
6. [Which pattern when](#6-which-pattern-when)
7. [What to take away](#7-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.10 or newer
- [uv](https://docs.astral.sh/uv/) (or pip/venv — the imports are the same)
- **No API key or model endpoint is needed.** All four lessons run local LangGraph workflows with mock agents and mock data.

### Install dependencies

```bash
uv init langgraph-multi-agent-demo
cd langgraph-multi-agent-demo
uv add langgraph
```

`StateGraph`, `Command`, `END` and `START` all come from `langgraph` - no multi-agent add-on packages are required.

:::caution
These lessons need no `.env` file and no API key. If you extend an example to call a model, keep credentials in `.env` and never commit that file or paste a real key into code.
:::

:::note
Expected outputs below were captured from actual runs of the full scripts; the mock agents are deterministic, so the runs match exactly. Focus snippets assume imports, `State` and the other nodes defined in the full script in the same section.
:::

---

## 2. Supervisor

A supervisor is a node whose only job is to look at the shared state and decide who works next. The workers do the work and come back to the supervisor; the supervisor keeps choosing until the job is done.

`01_supervisor.py` — focus on the supervisor returning a `Command` with the next node in `goto` and its decision appended to `trail` (assumes `State` with a `trail` reducer, plus `researcher` and `writer` from the full script):

```python
def supervisor(state: State) -> Command:
    if not state["notes"]:
        goto = "researcher"
    elif not state["draft"]:
        goto = "writer"
    else:
        goto = END
    return Command(goto=goto, update={"trail": [f"supervisor -> {goto}"]})
```

Expected output (`uv run 01_supervisor.py`, no API key needed, deterministic, full script below):

```text
trail: ['supervisor -> researcher', 'researcher', 'supervisor -> writer', 'writer', 'supervisor -> __end__']
draft: Summary: notes on LangGraph interrupts: checkpoints save state, interrupts pause
```

What to notice:

- **`Command(goto=..., update=...)` is a state update and a routing decision in one return value.** `goto` is a node name or `END`; the `update` is merged into state just like any node's dict return. No conditional edge or path map is needed.
- **The supervisor runs three times.** It dispatches to `researcher` (no notes yet), dispatches to `writer` (notes exist, no draft), then sees both and routes to `END`. The trail records each decision, while each worker appends its own name.
- **Workers return to the hub through ordinary edges.** `builder.add_edge("researcher", "supervisor")` and `builder.add_edge("writer", "supervisor")` are what make this a loop; the only edge touching the supervisor from outside is `START -> supervisor`. `goto` targets still have to be nodes registered with `add_node`, or `END`.
- **The workers do not decide anything about routing.** `researcher` and `writer` just write state; all choice lives in one place, which is easy to read and easy to test.
- **With real agents, the supervisor's `if` becomes a model call** that picks the next worker from the state; the edges and the loop stay the same.

<details>
<summary>Full runnable script: <code>01_supervisor.py</code></summary>

```python
import operator
from typing import Annotated, TypedDict

from langgraph.graph import END, START, StateGraph
from langgraph.types import Command


class State(TypedDict):
    task: str
    notes: str
    draft: str
    trail: Annotated[list[str], operator.add]


def supervisor(state: State) -> Command:
    if not state["notes"]:
        goto = "researcher"
    elif not state["draft"]:
        goto = "writer"
    else:
        goto = END
    return Command(goto=goto, update={"trail": [f"supervisor -> {goto}"]})


def researcher(state: State) -> dict:
    notes = f"notes on {state['task']}: checkpoints save state, interrupts pause"
    return {"notes": notes, "trail": ["researcher"]}


def writer(state: State) -> dict:
    return {"draft": f"Summary: {state['notes']}", "trail": ["writer"]}


builder = StateGraph(State)
builder.add_node("supervisor", supervisor)
builder.add_node("researcher", researcher)
builder.add_node("writer", writer)
builder.add_edge(START, "supervisor")
builder.add_edge("researcher", "supervisor")
builder.add_edge("writer", "supervisor")
graph = builder.compile()

result = graph.invoke({"task": "LangGraph interrupts", "notes": "", "draft": "", "trail": []})
print("trail:", result["trail"])
print("draft:", result["draft"])
assert result["trail"] == [
    "supervisor -> researcher",
    "researcher",
    "supervisor -> writer",
    "writer",
    "supervisor -> __end__",
]
assert result["draft"].startswith("Summary: notes on LangGraph interrupts")
```

</details>

---

## 3. Handoffs

A handoff flips the shape: instead of going back to a central supervisor, the current specialist passes control directly to another specialist with `Command(goto=...)`. The active agent changes, and it carries the shared state and a handoff log with it.

`02_handoffs.py` — focus on `intake` handing off to `billing`, and `billing` ending the run by handing to `END` (assumes `State` with a `handoffs` reducer; `technical` is symmetrical in the full script):

```python
def intake(state: State) -> Command:
    if "refund" in state["request"].lower():
        return Command(goto="billing", update={"owner": "billing", "handoffs": ["intake -> billing"]})
    return Command(goto="technical", update={"owner": "technical", "handoffs": ["intake -> technical"]})

def billing(state: State) -> Command:
    return Command(
        goto=END,
        update={
            "owner": "done",
            "handoffs": ["billing -> done"],
            "answer": f"Billing: the refund for '{state['request']}' is on its way.",
        },
    )
```

Expected output (`uv run 02_handoffs.py`, no API key needed, deterministic, full script below):

```text
handoffs: ['intake -> billing', 'billing -> done']
owner: done
answer: Billing: the refund for 'Where is my refund?' is on its way.
technical handoffs: ['intake -> technical', 'technical -> done']
```

What to notice:

- **A handoff is `Command(goto=<specialist>, update=...)` returned by the current specialist.** There is no edge from `intake` to `billing` or `technical` in the builder - the `goto` is the transfer. Only `START -> intake` is wired up in advance.
- **`handoffs` has a reducer (`operator.add`), so each transfer appends its log entry.** That is how you get the sequence `['intake -> billing', 'billing -> done']` instead of only the last entry. `owner` has no reducer, so the latest write wins and shows who has control.
- **The first specialist is the router here.** `intake` chooses by a keyword in the request; with real agents this is a handoff tool that returns a `Command`, as the [LangChain multi-agent lesson](/langchain/13-multi-agent/) shows for a tool-based handoff.
- **Control moves with the work** - that is the swarm style. It is fast for domain-to-domain transfers, but every extra possible edge is a loop risk: real handoff graphs need a budget (a handoff counter in state) to stop two specialists bouncing a request forever.
- **Compare with the supervisor.** The supervisor stayed in control and chose each worker; here `intake` hands over and is never consulted again. Same `Command` primitive, different topology.

<details>
<summary>Full runnable script: <code>02_handoffs.py</code></summary>

```python
import operator
from typing import Annotated, TypedDict

from langgraph.graph import END, START, StateGraph
from langgraph.types import Command


class State(TypedDict):
    request: str
    owner: str
    answer: str
    handoffs: Annotated[list[str], operator.add]


def intake(state: State) -> Command:
    if "refund" in state["request"].lower():
        return Command(goto="billing", update={"owner": "billing", "handoffs": ["intake -> billing"]})
    return Command(goto="technical", update={"owner": "technical", "handoffs": ["intake -> technical"]})


def billing(state: State) -> Command:
    return Command(
        goto=END,
        update={
            "owner": "done",
            "handoffs": ["billing -> done"],
            "answer": f"Billing: the refund for '{state['request']}' is on its way.",
        },
    )


def technical(state: State) -> Command:
    return Command(
        goto=END,
        update={
            "owner": "done",
            "handoffs": ["technical -> done"],
            "answer": f"Technical: restart the app to fix '{state['request']}'.",
        },
    )


builder = StateGraph(State)
builder.add_node("intake", intake)
builder.add_node("billing", billing)
builder.add_node("technical", technical)
builder.add_edge(START, "intake")
graph = builder.compile()

refund = graph.invoke({"request": "Where is my refund?", "owner": "", "answer": "", "handoffs": []})
print("handoffs:", refund["handoffs"])
print("owner:", refund["owner"])
print("answer:", refund["answer"])
assert refund["handoffs"] == ["intake -> billing", "billing -> done"]
assert refund["owner"] == "done" and refund["answer"].startswith("Billing:")

bug = graph.invoke({"request": "The app crashes", "owner": "", "answer": "", "handoffs": []})
print("technical handoffs:", bug["handoffs"])
assert bug["handoffs"] == ["intake -> technical", "technical -> done"]
```

</details>

---

## 4. Teams as subgraphs

When a group of agents is a unit - a research team, a writing team - compile that group as its own graph and add the compiled graph as a **single node** in a parent graph. The parent's lead then routes to a team, not to every worker inside it.

`03_teams_as_subgraphs.py` — focus on adding the compiled team graphs as parent nodes and routing to them (assumes `State`, `TeamState`, `lead`, `research` and `writing` from the full script):

```python
parent = StateGraph(State)
parent.add_node("lead", lead)
parent.add_node("research_team", research.compile())
parent.add_node("writing_team", writing.compile())
parent.add_edge(START, "lead")
parent.add_edge("research_team", "lead")
parent.add_edge("writing_team", "lead")
graph = parent.compile()
```

Expected output (`uv run 03_teams_as_subgraphs.py`, no API key needed, deterministic, full script below):

```text
steps: ['lead -> research_team', 'lead -> writing_team', 'lead -> __end__']
draft: Article: 3 facts about LangGraph (summarized)
```

What to notice:

- **A compiled graph is a node.** `research` is two internal nodes (`search` then `summarize`), `writing` is one (`write`), and the parent sees each as a single node named `research_team` or `writing_team`.
- **`lead` supervises teams, not workers.** It routes `lead -> research_team`, gets control back through the ordinary edge, then routes `lead -> writing_team`, and finally `lead -> __end__`. The `steps` trail only shows those three high-level dispatches; the team's internal steps stay inside the team.
- **The parent and the team share overlapping state keys.** `TeamState` declares `topic`, `notes` and `draft`, which all exist in the parent `State`; `research` reads `topic` and writes `notes`, `writing` reads `notes` and writes `draft`. A compiled subgraph is a reusable unit - see [subgraphs and the functional API](/langgraph/17-subgraphs-and-functional-api/) for the state-key rules.
- **Keep the team schema narrow: `TeamState` does not declare `steps`.** Keys in the child's schema that are inherited from the parent's input are returned to the parent when the team finishes. If the team had declared `steps` with the same `operator.add` reducer, it would return the accumulated list from its input plus its own writes, and the parent would merge that whole list back - duplicating the trail. Only keys the team should own belong in `TeamState`.

<details>
<summary>Full runnable script: <code>03_teams_as_subgraphs.py</code></summary>

```python
import operator
from typing import Annotated, TypedDict

from langgraph.graph import END, START, StateGraph
from langgraph.types import Command


class State(TypedDict):
    topic: str
    notes: str
    draft: str
    steps: Annotated[list[str], operator.add]


class TeamState(TypedDict):
    topic: str
    notes: str
    draft: str


research = StateGraph(TeamState)
research.add_node("search", lambda state: {"notes": f"3 facts about {state['topic']}"})
research.add_node("summarize", lambda state: {"notes": state["notes"] + " (summarized)"})
research.add_edge(START, "search")
research.add_edge("search", "summarize")
research.add_edge("summarize", END)

writing = StateGraph(TeamState)
writing.add_node("write", lambda state: {"draft": f"Article: {state['notes']}"})
writing.add_edge(START, "write")
writing.add_edge("write", END)


def lead(state: State) -> Command:
    if not state["notes"]:
        goto = "research_team"
    elif not state["draft"]:
        goto = "writing_team"
    else:
        goto = END
    return Command(goto=goto, update={"steps": [f"lead -> {goto}"]})


parent = StateGraph(State)
parent.add_node("lead", lead)
parent.add_node("research_team", research.compile())
parent.add_node("writing_team", writing.compile())
parent.add_edge(START, "lead")
parent.add_edge("research_team", "lead")
parent.add_edge("writing_team", "lead")
graph = parent.compile()

result = graph.invoke({"topic": "LangGraph", "notes": "", "draft": "", "steps": []})
print("steps:", result["steps"])
print("draft:", result["draft"])
assert result["steps"] == ["lead -> research_team", "lead -> writing_team", "lead -> __end__"]
assert result["draft"] == "Article: 3 facts about LangGraph (summarized)"
```

</details>

---

## 5. A critic loop as a guardrail

The last shape is a two-role cycle: a producer writes, a critic reviews, and the critic either sends the work back with feedback or ends the run. To make it a guardrail rather than an infinite argument, the state carries a round counter and the critic must approve once the cap is reached.

`04_critic_loop.py` — focus on the reviewer returning `Command(goto=END, ...)` on approval or `Command(goto="writer", ...)` with feedback otherwise (assumes `State` and `writer` from the full script):

```python
def reviewer(state: State) -> Command:
    if "TODO" not in state["draft"] or state["rounds"] >= 2:
        return Command(goto=END, update={"feedback": "approved", "trail": ["reviewer: approved"]})
    return Command(
        goto="writer",
        update={"feedback": "add a concrete example", "trail": ["reviewer: needs revision"]},
    )
```

Expected output (`uv run 04_critic_loop.py`, no API key needed, deterministic, full script below):

```text
trail: ['writer', 'reviewer: needs revision', 'writer', 'reviewer: approved']
rounds: 2
draft: Final on checkpoints: example included (add a concrete example)
```

What to notice:

- **The cycle is built from `Command`, not from edges.** `writer` returns `Command(goto="reviewer", ...)` and `reviewer` returns either `Command(goto="writer", ...)` or `Command(goto=END, ...)`. Only `START -> writer` is wired in the builder.
- **`rounds` bounds the loop.** The reviewer approves when the draft no longer contains `TODO` **or** when `rounds >= 2`. Without the cap, a critic that always finds something to fix would loop until LangGraph raises `GraphRecursionError`.
- **Feedback travels in the shared state.** On the first pass `writer` writes `Draft ... TODO add example` with `rounds` 1; the reviewer sends back `add a concrete example`; on the second pass `writer` reads that feedback, increments `rounds` to 2, and the reviewer approves.
- **`trail` with a reducer records the whole dialogue in order:** `writer`, `reviewer: needs revision`, `writer`, `reviewer: approved`. The final draft reflects both the feedback and the edit.
- **This is a guardrail, not a router.** The supervisor decided who does the next piece of work; the critic decides whether the work already done is good enough. Swap the keyword check for an LLM reviewer and the loop is unchanged.

<details>
<summary>Full runnable script: <code>04_critic_loop.py</code></summary>

```python
import operator
from typing import Annotated, TypedDict

from langgraph.graph import END, START, StateGraph
from langgraph.types import Command


class State(TypedDict):
    topic: str
    draft: str
    feedback: str
    rounds: int
    trail: Annotated[list[str], operator.add]


def writer(state: State) -> Command:
    if state["feedback"]:
        draft = f"Final on {state['topic']}: example included ({state['feedback']})"
    else:
        draft = f"Draft on {state['topic']}: TODO add example"
    update = {"draft": draft, "rounds": state["rounds"] + 1, "trail": ["writer"]}
    return Command(goto="reviewer", update=update)


def reviewer(state: State) -> Command:
    if "TODO" not in state["draft"] or state["rounds"] >= 2:
        return Command(goto=END, update={"feedback": "approved", "trail": ["reviewer: approved"]})
    return Command(
        goto="writer",
        update={"feedback": "add a concrete example", "trail": ["reviewer: needs revision"]},
    )


builder = StateGraph(State)
builder.add_node("writer", writer)
builder.add_node("reviewer", reviewer)
builder.add_edge(START, "writer")
graph = builder.compile()

result = graph.invoke(
    {"topic": "checkpoints", "draft": "", "feedback": "", "rounds": 0, "trail": []}
)
print("trail:", result["trail"])
print("rounds:", result["rounds"])
print("draft:", result["draft"])
assert result["trail"] == ["writer", "reviewer: needs revision", "writer", "reviewer: approved"]
assert result["rounds"] == 2 and result["feedback"] == "approved"
assert result["draft"].startswith("Final on checkpoints:")
```

</details>

---

## 6. Which pattern when

| | Supervisor | Handoff (swarm) | Teams as subgraphs | Critic loop |
| --- | --- | --- | --- | --- |
| Who picks the next node | one supervisor node | the current specialist | parent `lead`, routing between teams | the reviewer |
| Shape | hub and spokes: workers return to the hub | peer-to-peer: specialist hands straight to specialist | graph inside a graph: one node is a whole team | cycle between producer and reviewer |
| Control returns to | supervisor | whoever receives the handoff | `lead` after each team finishes | writer on revision, otherwise ends |
| Shared state | all workers + supervisor | all specialists + handoff log | parent keys visible to the team; team schema narrows them | draft, feedback, round counter |
| Use for | clear stages and central control | domain-to-domain transfers by ownership | large graphs split by team or domain | quality gate, bounded revisions |
| Watch out for | supervisor becomes the bottleneck | handoff loops - add a budget | inherited reducer keys duplicated on return | unbounded rounds |

Before splitting work across several agents, check that a single agent with the right tools is not enough - the same advice as the [LangChain multi-agent lesson](/langchain/13-multi-agent/). Multi-agent topologies earn their complexity when different steps genuinely need different context, different tools, or different owners.

---

## 7. What to take away

- **A supervisor is a routing node.** It returns `Command(goto=..., update=...)`, workers return to it through ordinary edges, and it ends by routing to `END`.
- **A handoff is a specialist returning `Command(goto=<other specialist>, ...)`.** Use a reducer for the handoff log and add a handoff budget to rule out infinite bouncing.
- **A compiled subgraph is a node.** The parent routes to a team, not to its workers; keep the team's state schema narrow so inherited reducer keys are not merged back twice.
- **A critic loop is a guardrail.** Bound it with a round counter in state; approve on quality or on reaching the cap.
- **Core LangGraph is enough** - all four patterns use only `StateGraph`, `Command`, `END` and subgraphs. No multi-agent add-on packages required.

Compare the framework-level versions in [LangChain: multi-agent patterns](/langchain/13-multi-agent/) and the composition rules in [LangGraph: subgraphs and the functional API](/langgraph/17-subgraphs-and-functional-api/).

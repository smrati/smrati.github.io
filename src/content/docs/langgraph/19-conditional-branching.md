---
title: "LangGraph: Conditional branching"
description: "Routing functions, path maps, guard and fallback branches, multiple decision points and Command(goto) - real routing patterns in LangGraph"
date: 2026-12-29
sidebar:
  order: 6
---

# LangGraph: Conditional branching

> **Audience:** Anyone who understands LangGraph nodes, edges and state and wants to use real routing patterns in a graph.

Part of the [LangGraph course](/langgraph/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output shown above it.

The [API lesson](/langgraph/15-langgraph/) and the [core workflow](/langgraph/18-core-workflow/) introduce conditional edges one at a time. This page is about using them: several routes at once, a guard in front, a fallback that catches everything else, more than one decision point in the same graph, and the two ways to choose the next node — a conditional edge or a `Command` returned by the node itself.

---

## Table of Contents

1. [Setup](#1-setup)
2. [Routing function and path map](#2-routing-function-and-path-map)
3. [Multi-way branching with guard and fallback](#3-multi-way-branching-with-guard-and-fallback)
4. [Multiple conditional points in one graph](#4-multiple-conditional-points-in-one-graph)
5. [Command: update and route in one step](#5-command-update-and-route-in-one-step)
6. [Conditional entry points and where routing belongs](#6-conditional-entry-points-and-where-routing-belongs)
7. [What to take away](#7-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.10 or newer
- [uv](https://docs.astral.sh/uv/) (or pip/venv — the imports are the same)
- **No API key or model endpoint is needed.** Every example on this page builds and runs a local LangGraph graph with mock data and no model calls.

### Install dependencies

```bash
uv init langgraph-branching-demo
cd langgraph-branching-demo
uv add langgraph
```

:::caution
These lessons need no `.env` file and no API key. If you extend an example to call a model, keep credentials in `.env` and never commit that file or paste a real key into code.
:::

:::note
The expected outputs below were captured from actual runs of the full scripts. Every full script is deterministic and has `assert` lines so you can verify the run yourself. Focus snippets assume the imports, state and helpers defined in the full script in the same section.
:::

---

## 2. Routing function and path map

A conditional edge has two halves: a **routing function** that reads the state and returns a decision, and a **path map** that says which node each decision leads to.

`01_routing_path_map.py` — focus on three routers returning a string, a bool and an enum, each paired with a path map (assumes `State`, `Intent`, `build`, `billing` and `general` from the full script):

```python
def route_string(state: State) -> str:
    return state["intent"]

def route_bool(state: State) -> bool:
    return state["intent"] == "billing"

def route_enum(state: State) -> Intent:
    return Intent(state["intent"])

graphs = {
    "string": build(route_string, {"billing": "billing", "other": "general"}),
    "bool": build(route_bool, {True: "billing", False: "general"}),
    "enum": build(route_enum, {Intent.BILLING: "billing", Intent.OTHER: "general"}),
}
```

Expected output (`uv run 01_routing_path_map.py`, no API key needed, deterministic, full script below):

```text
string: Routing to billing. | Routing to general support.
bool: Routing to billing. | Routing to general support.
enum: Routing to billing. | Routing to general support.
```

What to notice:

- **The routing function returns a routing decision; the node returns a state update.** `classify()` writes `intent` into the state, then `route_string()` reads it and returns the name of a route. The [API lesson](/langgraph/15-langgraph/#5-nodes-routing-functions-and-the-guard) makes this distinction in detail.
- **Any hashable value can be a path-map key.** Strings are the usual choice, booleans read well for two-way checks, and enums stop typos because `Intent.BILLING` is not a string you can misspell.
- **The path map is the topology.** `{"invalid": "reject", "refunds": "refunds", ...}` tells the graph — and the next reader — where each decision goes. Without the third argument, LangGraph treats the returned string as a node name directly.
- **`build()` is only here to avoid repeating the same graph three times.** The topology is identical in all three runs; only the router's return type and the path-map keys change.
- Everything on this page is still **acyclic**: a decision picks a branch, but no edge points back to an earlier node. Cycles are the subject of [Loops and control flow](/langgraph/20-loops-and-control-flow/).

<details>
<summary>Full runnable script: <code>01_routing_path_map.py</code></summary>

```python
from enum import Enum
from typing import TypedDict

from langgraph.graph import END, START, StateGraph

class Intent(str, Enum):
    BILLING = "billing"
    OTHER = "other"

class State(TypedDict):
    message: str
    intent: str
    reply: str

def classify(state: State) -> dict:
    text = state["message"].lower()
    intent = Intent.BILLING if "bill" in text or "invoice" in text else Intent.OTHER
    return {"intent": intent.value}

def billing(state: State) -> dict:
    return {"reply": "Routing to billing."}

def general(state: State) -> dict:
    return {"reply": "Routing to general support."}

def route_string(state: State) -> str:
    return state["intent"]

def route_bool(state: State) -> bool:
    return state["intent"] == "billing"

def route_enum(state: State) -> Intent:
    return Intent(state["intent"])

def build(router, path_map):
    builder = StateGraph(State)
    builder.add_node("classify", classify)
    builder.add_node("billing", billing)
    builder.add_node("general", general)
    builder.add_edge(START, "classify")
    builder.add_conditional_edges("classify", router, path_map)
    builder.add_edge("billing", END)
    builder.add_edge("general", END)
    return builder.compile()

graphs = {
    "string": build(route_string, {"billing": "billing", "other": "general"}),
    "bool": build(route_bool, {True: "billing", False: "general"}),
    "enum": build(route_enum, {Intent.BILLING: "billing", Intent.OTHER: "general"}),
}
for name, graph in graphs.items():
    paid = graph.invoke({"message": "My invoice is wrong"})
    hello = graph.invoke({"message": "Hello there"})
    print(f"{name}: {paid['reply']} | {hello['reply']}")
    assert paid["reply"] == "Routing to billing."
    assert hello["reply"] == "Routing to general support."
```

</details>

---

## 3. Multi-way branching with guard and fallback

Real routers do not just split in two. They check whether the input is usable, send it to one of several specialists, and have a fallback for anything that matches no rule.

`02_guard_and_fallback.py` — focus on the guard branch first and the catch-all fallback last (assumes `guard()` has set `valid` and the branch nodes are defined in the full script):

```python
def route_ticket(state: State) -> str:
    if not state["valid"]:
        return "invalid"
    text = state["ticket"].lower()
    if "refund" in text:
        return "refunds"
    if "track" in text or "shipping" in text:
        return "shipping"
    return "human"

builder.add_conditional_edges(
    "guard",
    route_ticket,
    {"invalid": "reject", "refunds": "refunds", "shipping": "shipping", "human": "human"},
)
```

Expected output (`uv run 02_guard_and_fallback.py`, no API key needed, deterministic, full script below):

```text
'Hi' -> Rejected: ticket is too short.
'I want a refund' -> Refunds team will contact you.
'Track my order' -> Shipping team will trace the parcel.
'Something else entirely' -> Passed to a human agent (fallback).
```

What to notice:

- **The guard is checked first.** A ticket shorter than three characters goes to `reject` before any keyword matching runs. Cheap validation in front of routing is the same guard idea as [the API lesson](/langgraph/15-langgraph/#5-nodes-routing-functions-and-the-guard).
- **The last `return "human"` is the fallback.** It has no `if`, so every input that reaches it gets a destination. A multi-way router with no final fallback can return a value that is not in the path map, and that fails at run time.
- **The path map has one entry per route.** `invalid`, `refunds`, `shipping` and `human` each point at a different node, so all four branches are real, distinct destinations.
- **The guard node and the routing function are separate.** `guard()` writes `valid: bool`; `route_ticket()` only reads it. That keeps the decision function pure and easy to test.
- If you delete the fallback branch, add a test for an unmatched ticket — that is exactly where a router starts raising key errors in production.

<details>
<summary>Full runnable script: <code>02_guard_and_fallback.py</code></summary>

```python
from typing import TypedDict

from langgraph.graph import END, START, StateGraph

class State(TypedDict):
    ticket: str
    valid: bool
    reply: str

def guard(state: State) -> dict:
    return {"valid": len(state["ticket"].strip()) >= 3}

def route_ticket(state: State) -> str:
    if not state["valid"]:
        return "invalid"
    text = state["ticket"].lower()
    if "refund" in text:
        return "refunds"
    if "track" in text or "shipping" in text:
        return "shipping"
    return "human"

def reject(state: State) -> dict:
    return {"reply": "Rejected: ticket is too short."}

def refunds(state: State) -> dict:
    return {"reply": "Refunds team will contact you."}

def shipping(state: State) -> dict:
    return {"reply": "Shipping team will trace the parcel."}

def human(state: State) -> dict:
    return {"reply": "Passed to a human agent (fallback)."}

builder = StateGraph(State)
builder.add_node("guard", guard)
builder.add_node("reject", reject)
builder.add_node("refunds", refunds)
builder.add_node("shipping", shipping)
builder.add_node("human", human)
builder.add_edge(START, "guard")
builder.add_conditional_edges(
    "guard",
    route_ticket,
    {"invalid": "reject", "refunds": "refunds", "shipping": "shipping", "human": "human"},
)
for name in ("reject", "refunds", "shipping", "human"):
    builder.add_edge(name, END)
graph = builder.compile()

tickets = ["Hi", "I want a refund", "Track my order", "Something else entirely"]
results = [
    graph.invoke({"ticket": ticket, "valid": False, "reply": ""}) for ticket in tickets
]
for ticket, result in zip(tickets, results):
    print(f"{ticket!r} -> {result['reply']}")
assert results[0]["reply"].startswith("Rejected")
assert results[1]["reply"].startswith("Refunds")
assert results[2]["reply"].startswith("Shipping")
assert results[3]["reply"].startswith("Passed")
```

</details>

---

## 4. Multiple conditional points in one graph

A workflow rarely makes one decision. It makes one when the input arrives, then another after the work is done. Each conditional edge has its own routing function and its own path map.

`03_two_decisions.py` — focus on the two conditional edges in one graph (assumes `State`, `route_urgency`, `route_notify` and the nodes from the full script):

```python
builder.add_conditional_edges(
    "triage", route_urgency, {"escalate": "escalate", "auto_reply": "auto_reply"}
)
builder.add_edge("escalate", "notify")
builder.add_edge("auto_reply", "notify")
builder.add_conditional_edges("notify", route_notify, {"page": "page", "close": END})
```

Expected output (`uv run 03_two_decisions.py`, no API key needed, deterministic, full script below):

```text
urgent: Escalated to a human. ['triaged', 'escalated', 'notified', 'paged']
normal: Auto-replied with a template. ['triaged', 'auto_replied', 'notified']
```

What to notice:

- **The first decision is after `triage`.** Urgent email goes to `escalate`; everything else goes to `auto_reply`.
- **Both branches converge on `notify`** through ordinary unconditional edges. After `notify`, a **second** conditional edge reads `urgent` from the state — written earlier by `triage` — and chooses `page` or `close` (straight to `END`).
- **`steps` uses `operator.add`**, so each node appends its name instead of replacing the list. The printed node sequence is the actual path through the graph, and it is what the assertions check.
- **The two path maps are independent.** Each routing function answers one question, and you can read either edge without holding the whole workflow in your head.
- **The second decision does not need a new node.** Any node can have a conditional edge, and `notify` can be followed by `page` or by `END` directly.

<details>
<summary>Full runnable script: <code>03_two_decisions.py</code></summary>

```python
import operator
from typing import Annotated, TypedDict

from langgraph.graph import END, START, StateGraph

class State(TypedDict):
    email: str
    urgent: bool
    reply: str
    steps: Annotated[list[str], operator.add]

def triage(state: State) -> dict:
    text = state["email"].lower()
    return {"urgent": "urgent" in text or "asap" in text, "steps": ["triaged"]}

def route_urgency(state: State) -> str:
    return "escalate" if state["urgent"] else "auto_reply"

def escalate(state: State) -> dict:
    return {"reply": "Escalated to a human.", "steps": ["escalated"]}

def auto_reply(state: State) -> dict:
    return {"reply": "Auto-replied with a template.", "steps": ["auto_replied"]}

def notify(state: State) -> dict:
    return {"steps": ["notified"]}

def route_notify(state: State) -> str:
    return "page" if state["urgent"] else "close"

def page_oncall(state: State) -> dict:
    return {"steps": ["paged"]}

builder = StateGraph(State)
builder.add_node("triage", triage)
builder.add_node("escalate", escalate)
builder.add_node("auto_reply", auto_reply)
builder.add_node("notify", notify)
builder.add_node("page", page_oncall)
builder.add_edge(START, "triage")
builder.add_conditional_edges(
    "triage", route_urgency, {"escalate": "escalate", "auto_reply": "auto_reply"}
)
builder.add_edge("escalate", "notify")
builder.add_edge("auto_reply", "notify")
builder.add_conditional_edges("notify", route_notify, {"page": "page", "close": END})
builder.add_edge("page", END)
graph = builder.compile()

urgent = graph.invoke({"email": "URGENT: invoice is wrong"})
normal = graph.invoke({"email": "Question about my account"})
print("urgent:", urgent["reply"], urgent["steps"])
print("normal:", normal["reply"], normal["steps"])
assert urgent["steps"] == ["triaged", "escalated", "notified", "paged"]
assert normal["steps"] == ["triaged", "auto_replied", "notified"]
assert urgent["reply"] == "Escalated to a human."
```

</details>

---

## 5. Command: update and route in one step

A conditional edge keeps the decision in a separate routing function. A node returning `Command` puts the state update and the destination in the **same** return value, so there is no routing function and no `add_conditional_edges` call.

`04_command_goto.py` — focus on a node that both updates the state and chooses where to go next (assumes `State`, `billing` and `general` from the full script):

```python
def triage(state: State) -> Command[Literal["billing", "general"]]:
    if "bill" in state["ticket"].lower() or "invoice" in state["ticket"].lower():
        return Command(goto="billing", update={"route": "billing"})
    return Command(goto="general", update={"route": "general"})
```

Expected output (`uv run 04_command_goto.py`, no API key needed, deterministic, full script below):

```text
paid: billing | Billing team will help.
hello: general | General team will help.
conditional edges: [('triage', 'billing'), ('triage', 'general')]
```

What to notice:

- **`Command(goto=..., update=...)` returns two things at once.** `update` is the partial state update (the same dictionary a normal node would return); `goto` is the next node. `triage` sets `route` and picks `billing` or `general` in one step.
- **The graph stops gaining a routing function.** Compare `04_command_goto.py` with `03_two_decisions.py`: there is no `route_*` function and no `add_conditional_edges()` call. The decision lives in the node that already knows the answer.
- **The `Literal[...]` return annotation is the topology.** It tells LangGraph the possible destinations; the printed output shows they become conditional edges `('triage', 'billing')` and `('triage', 'general')` in the graph. Without declared destinations the diagram cannot know where `goto` might lead.
- **When to use each:**

  | Approach | Where the decision lives | Topology | Good for |
  | --- | --- | --- | --- |
  | Conditional edge | Pure routing function of the state | Explicit path map in the builder | Workflow branches, guards, fallbacks |
  | `Command(goto=...)` | Inside the node's return value | Declared via `Literal` / destinations | Tool nodes, agent handoffs, update-and-route in one step |

- `Command` is the same mechanism a tool node uses to hand control back to the right node — see [tools](/langchain/10-tools/) and [multi-agent patterns](/langchain/13-multi-agent/).
- `goto` can also point back at an earlier node. That is a cycle, which is the next page: [Loops and control flow](/langgraph/20-loops-and-control-flow/).

<details>
<summary>Full runnable script: <code>04_command_goto.py</code></summary>

```python
from typing import Literal, TypedDict

from langgraph.graph import END, START, StateGraph
from langgraph.types import Command

class State(TypedDict):
    ticket: str
    route: str
    reply: str

def triage(state: State) -> Command[Literal["billing", "general"]]:
    if "bill" in state["ticket"].lower() or "invoice" in state["ticket"].lower():
        return Command(goto="billing", update={"route": "billing"})
    return Command(goto="general", update={"route": "general"})

def billing(state: State) -> dict:
    return {"reply": "Billing team will help."}

def general(state: State) -> dict:
    return {"reply": "General team will help."}

builder = StateGraph(State)
builder.add_node("triage", triage)
builder.add_node("billing", billing)
builder.add_node("general", general)
builder.add_edge(START, "triage")
builder.add_edge("billing", END)
builder.add_edge("general", END)
graph = builder.compile()

paid = graph.invoke({"ticket": "My invoice is wrong", "route": "", "reply": ""})
hello = graph.invoke({"ticket": "Hello there", "route": "", "reply": ""})
print("paid:", paid["route"], "|", paid["reply"])
print("hello:", hello["route"], "|", hello["reply"])
conditional = sorted((e.source, e.target) for e in graph.get_graph().edges if e.conditional)
print("conditional edges:", conditional)
assert paid["route"] == "billing" and paid["reply"] == "Billing team will help."
assert hello["route"] == "general" and hello["reply"] == "General team will help."
assert conditional == [("triage", "billing"), ("triage", "general")]
```

</details>

---

## 6. Conditional entry points and where routing belongs

A conditional edge does not have to start at a node. It can leave `START`, choosing the **first node to run** from the input state.

`05_conditional_entry.py` — focus on a conditional edge from `START`:

```python
def route_entry(state: State) -> str:
    return "skip" if state["mode"] == "skip" else "process"

builder = StateGraph(State)
builder.add_node("process", process)
builder.add_node("skip", skip)
builder.add_conditional_edges(START, route_entry, {"process": "process", "skip": "skip"})
builder.add_edge("process", END)
builder.add_edge("skip", END)
```

Expected output (`uv run 05_conditional_entry.py`, no API key needed, deterministic, full script below):

```text
process: Processed the input.
skip: Skipped processing.
```

What to notice:

- **`add_conditional_edges` accepts `START` just like a node.** There is no unconditional `START -> ...` edge; the routing function chooses the first node from `{"mode": ...}`.
- **`route_entry` has a default branch too.** Anything that is not `"skip"` goes to `process`, so an unexpected `mode` still runs instead of crashing. The full script asserts there is no unconditional edge out of `__start__`.
- **Where should routing live?** Use a conditional edge when the decision is a simple function of the state and you want the path map to document the topology. Use `Command(goto=...)` when the node is already producing the update that implies the destination, as tools and handoff nodes do in [multi-agent patterns](/langchain/13-multi-agent/). When in doubt, an explicit path map is easier to read and test.
- `START` and `END` are not special node functions — they are markers the builder understands, and `add_conditional_edges` works with either side of the graph.

<details>
<summary>Full runnable script: <code>05_conditional_entry.py</code></summary>

```python
from typing import TypedDict

from langgraph.graph import END, START, StateGraph

class State(TypedDict):
    mode: str
    reply: str

def route_entry(state: State) -> str:
    return "skip" if state["mode"] == "skip" else "process"

def process(state: State) -> dict:
    return {"reply": "Processed the input."}

def skip(state: State) -> dict:
    return {"reply": "Skipped processing."}

builder = StateGraph(State)
builder.add_node("process", process)
builder.add_node("skip", skip)
builder.add_conditional_edges(START, route_entry, {"process": "process", "skip": "skip"})
builder.add_edge("process", END)
builder.add_edge("skip", END)
graph = builder.compile()

ran = graph.invoke({"mode": "process", "reply": ""})
skipped = graph.invoke({"mode": "skip", "reply": ""})
print("process:", ran["reply"])
print("skip:", skipped["reply"])
assert ran["reply"] == "Processed the input."
assert skipped["reply"] == "Skipped processing."
assert not any(e.source == "__start__" and not e.conditional for e in graph.get_graph().edges)
```

</details>

---

## 7. What to take away

- **A routing function returns a decision; a node returns a state update.** Keep them separate unless you deliberately use `Command`.
- **The path map is the topology.** Give every possible return value an entry, and use a string, bool or enum consistently on both sides.
- **Put a guard first and a fallback last.** Cheap validation before domain rules, and a catch-all branch for anything that matches no rule.
- **A graph can have as many conditional points as the workflow needs.** Each edge gets its own routing function and path map; branches can converge and decide again later.
- **`Command(goto=..., update=...)` updates state and routes in one step.** Declare destinations with `Literal[...]` so the graph still knows the topology.
- **Conditional edges work from `START` too.** The first node can be chosen from the input state.
- **Pointing an edge back at an earlier node is a cycle.** Every cycle needs a way out — that is [Loops and control flow](/langgraph/20-loops-and-control-flow/).

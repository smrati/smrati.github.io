---
title: "LangGraph: Persistence and human-in-the-loop"
description: Checkpoints that survive the process, interrupts that pause for a human, and replaying from the past
date: 2026-12-29
sidebar:
  order: 4
---

# LangGraph: Persistence and human-in-the-loop

> **Audience:** Anyone who has needed to pause an agent and ask a person, or wanted to re-run a decision with different code.

Part of the [LangGraph course](/langgraph/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output shown above it.

The graph itself is covered in [the API lesson](/langgraph/15-langgraph/). This lesson adds checkpoints, interrupts, and time travel: the graph can pause, remember where it was, and resume from an earlier step.

---

## Table of Contents

1. [Setup](#1-setup)
2. [A checkpointer that survives the process](#2-a-checkpointer-that-survives-the-process)
3. [Interrupts](#3-interrupts)
4. [Time travel](#4-time-travel)
5. [What to take away](#5-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.10 or newer
- [uv](https://docs.astral.sh/uv/) (or pip/venv — the imports are the same)
- **No API key or model endpoint is needed.** These examples run local graphs with mock state and no model calls.

### Install dependencies

```bash
uv init langgraph-persistence-demo
cd langgraph-persistence-demo
uv add langgraph langgraph-checkpoint-sqlite
```

`InMemorySaver` comes with `langgraph`; `langgraph-checkpoint-sqlite` supplies `SqliteSaver`.

:::caution
No `.env` file is needed for these lessons. If you extend an example to call a model, keep credentials in `.env` and never commit it. Do not commit checkpoint database files either - they can contain full conversation history.
:::

:::note
Expected outputs below were captured from actual runs of the full scripts. Interrupt metadata contains a generated id that varies between runs, so the script prints only the stable payload value and `next` node. Focus snippets assume imports and helpers defined in the full script in the same section.
:::

---

## 2. A checkpointer that survives the process

A checkpointer writes the graph's state after every step, so the next call can pick up where the last one stopped.

`InMemorySaver` keeps that in RAM. `SqliteSaver` writes it to a file.

`01_checkpointer.py` — focus on compiling with `SqliteSaver` and reading state back by `thread_id`:

```python
with SqliteSaver.from_conn_string(str(database)) as checkpointer:
    graph = builder.compile(checkpointer=checkpointer)
    config = {"configurable": {"thread_id": "demo"}}
    result = graph.invoke({"step": 0, "notes": []}, config)
    snapshot = graph.get_state(config)
    print(snapshot.values["step"], snapshot.values["notes"])
```

Expected output (`uv run 01_checkpointer.py`, no API key needed, full script below):

```text
step: 1
notes: ['step 0 did the thing']
saved step: 1
saved notes: ['step 0 did the thing']
other thread values: {}
file exists: True
file non-empty: True
```

What to notice:

- **The graph writes the checkpoints.** You do not call `put` yourself - and if you do, the signature is `put(config, checkpoint, metadata, new_versions)`, four positional arguments.
- **`SqliteSaver.from_conn_string(...)` is a context manager** - use it with `with`. The `with` block is what closes the database connection.
- **Threads are separate.** Same database, separate conversations. A thread that has never run has no state yet (`other thread values: {}`), and that is not an error - it just means nothing has happened in that thread.
- **The file really is on disk** while the connection is open. Delete the file and the history is gone; in production this is a database, not a file in `/tmp`. (The demo script removes its temp file after verifying it.)

<details>
<summary>Full runnable script: <code>01_checkpointer.py</code></summary>

```python
import tempfile
from pathlib import Path
from typing import TypedDict

from langgraph.checkpoint.sqlite import SqliteSaver
from langgraph.graph import END, START, StateGraph


class State(TypedDict):
    step: int
    notes: list[str]


def work(state: State) -> dict:
    return {
        "step": state["step"] + 1,
        "notes": state["notes"] + [f"step {state['step']} did the thing"],
    }


database = Path(tempfile.gettempdir()) / "langgraph_checkpoints_demo.db"
database.unlink(missing_ok=True)

builder = StateGraph(State)
builder.add_node("work", work)
builder.add_edge(START, "work")
builder.add_edge("work", END)

with SqliteSaver.from_conn_string(str(database)) as checkpointer:
    graph = builder.compile(checkpointer=checkpointer)
    config = {"configurable": {"thread_id": "demo"}}

    result = graph.invoke({"step": 0, "notes": []}, config)
    print("step:", result["step"])
    print("notes:", result["notes"])

    snapshot = graph.get_state(config)
    print("saved step:", snapshot.values["step"])
    print("saved notes:", snapshot.values["notes"])

    other = {"configurable": {"thread_id": "other"}}
    other_values = graph.get_state(other).values
    print("other thread values:", other_values)

print("file exists:", database.exists())
print("file non-empty:", database.stat().st_size > 0)
assert result["step"] == 1
assert snapshot.values["notes"] == ["step 0 did the thing"]
assert other_values == {}
assert database.exists() and database.stat().st_size > 0
database.unlink()
```

</details>

---

## 3. Interrupts

`interrupt()` stops the graph and hands a payload back to the caller. The state is saved, so it can be resumed later - and **nothing is lost and nothing is re-run**.

`02_interrupt.py` — focus on pausing inside a node and resuming with `Command(resume=...)`:

```python
def ask(state: State) -> dict:
    decision = interrupt(
        {"question": "Approve this request?", "request": state["request"]}
    )
    return {"approved": bool(decision)}

paused = graph.invoke({"request": "delete prod database", "approved": False}, config)
resumed = graph.invoke(Command(resume=True), config)
print(resumed["result"])
```

Expected output (`uv run 02_interrupt.py`, interrupt id metadata varies, full script below):

```text
interrupted: True
payload: {'question': 'Approve this request?', 'request': 'delete prod database'}
next: ('ask',)
result: Approved: delete prod database
rejected: Rejected
```

What to notice:

- **The `ask` node did not run again.** That is the difference between a pause and a retry. The graph picked up at the interrupt and carried on from the saved state.
- **The value you pass to `Command(resume=...)` is what `interrupt()` returns inside the node** - so `resume=True` approves the request and `resume=False` rejects it.
- **The graph is waiting at `ask` while paused** (`next: ('ask',)`) and the payload is returned under `__interrupt__`.
- The `Interrupt` object also carries a generated `id` and response metadata; those vary between runs, which is why the script prints only `item.value`.

<details>
<summary>Full runnable script: <code>02_interrupt.py</code></summary>

```python
from typing import TypedDict

from langgraph.checkpoint.memory import InMemorySaver
from langgraph.graph import END, START, StateGraph
from langgraph.types import Command, interrupt


class State(TypedDict):
    request: str
    approved: bool
    result: str


def ask(state: State) -> dict:
    decision = interrupt(
        {"question": "Approve this request?", "request": state["request"]}
    )
    return {"approved": bool(decision)}


def run(state: State) -> dict:
    if state.get("approved"):
        return {"result": f"Approved: {state['request']}"}
    return {"result": "Rejected"}


builder = StateGraph(State)
builder.add_node("ask", ask)
builder.add_node("run", run)
builder.add_edge(START, "ask")
builder.add_edge("ask", "run")
builder.add_edge("run", END)
graph = builder.compile(checkpointer=InMemorySaver())

config = {"configurable": {"thread_id": "1"}}
paused = graph.invoke({"request": "delete prod database", "approved": False}, config)
print("interrupted:", bool(paused.get("__interrupt__")))
for item in paused.get("__interrupt__", []):
    print("payload:", item.value)

snapshot = graph.get_state(config)
print("next:", snapshot.next)

resumed = graph.invoke(Command(resume=True), config)
print("result:", resumed["result"])
assert resumed["result"] == "Approved: delete prod database"

config2 = {"configurable": {"thread_id": "2"}}
graph.invoke({"request": "delete prod database", "approved": False}, config2)
rejected = graph.invoke(Command(resume=False), config2)
print("rejected:", rejected["result"])
assert rejected["result"] == "Rejected"
```

</details>

---

## 4. Time travel

Every step is a checkpoint, so you can look back at them - and replay from any of them.

`03_time_travel.py` — focus on finding an earlier checkpoint and resuming from it:

```python
history = list(graph.get_state_history(config))
target = next(s for s in history if s.next == ("work",))
replay = graph.invoke(None, target.config)
print(replay["step"], replay["notes"])
```

Expected output (`uv run 03_time_travel.py`, no API key needed, full script below):

```text
step: 1
notes: ['step 0 did the thing']
checkpoints: 3
step=1 next=()
step=0 next=('work',)
step=None next=('__start__',)
replaying from step: 0
replayed step: 1
replayed notes: ['step 0 did the thing']
```

What to notice:

- **Every step is a checkpoint.** This one-node graph has three: the initial state, the state after `work`, and the final state.
- **`invoke(None, ...)` means "resume from this checkpoint"** rather than "run with this input". The graph re-ran from the checkpoint where `step` was `0`, not from the start.
- **What time travel is for:** it lets you ask **"what would have happened if"**. Change a tool, change a prompt, and re-run from the point where the decision was made. The steps before that point are not re-run, and not re-paid for.
- **`interrupt` and time travel are the same mechanism:** both are just "stop at a checkpoint and resume from it".

<details>
<summary>Full runnable script: <code>03_time_travel.py</code></summary>

```python
from typing import TypedDict

from langgraph.checkpoint.memory import InMemorySaver
from langgraph.graph import END, START, StateGraph


class State(TypedDict):
    step: int
    notes: list[str]


def work(state: State) -> dict:
    note = f"step {state['step']} did the thing"
    return {"step": state["step"] + 1, "notes": state["notes"] + [note]}


builder = StateGraph(State)
builder.add_node("work", work)
builder.add_edge(START, "work")
builder.add_edge("work", END)
graph = builder.compile(checkpointer=InMemorySaver())
config = {"configurable": {"thread_id": "1"}}

result = graph.invoke({"step": 0, "notes": []}, config)
print("step:", result["step"])
print("notes:", result["notes"])

history = list(graph.get_state_history(config))
print("checkpoints:", len(history))
for snapshot in history:
    print(f"step={snapshot.values.get('step')} next={snapshot.next}")

target = next(s for s in history if s.next == ("work",))
print("replaying from step:", target.values["step"])
replay = graph.invoke(None, target.config)
print("replayed step:", replay["step"])
print("replayed notes:", replay["notes"])
assert replay["step"] == 1
assert replay["notes"] == ["step 0 did the thing"]
```

</details>

---

## 5. What to take away

- **The graph writes the checkpoints.** You do not call `put`.
- **`SqliteSaver.from_conn_string(...)` is a context manager** - use it with `with`.
- **A thread that has never run has no state,** and that is not an error.
- **`interrupt()` pauses; `Command(resume=...)` continues,** and the node does not run again.
- **Time travel is replaying a checkpoint.** `invoke(None, checkpoint.config)`.
- **In production, use a database-backed checkpointer,** not a file in `/tmp`.

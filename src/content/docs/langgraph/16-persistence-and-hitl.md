---
title: "LangGraph: Persistence and human-in-the-loop"
description: Checkpoints that survive the process, interrupts that pause for a human, and replaying from the past
date: 2026-12-02
sidebar:
  order: 4
---

# LangGraph: Persistence and human-in-the-loop

> **Audience:** Anyone who has needed to pause an agent and ask a person, or wanted to re-run a decision with different code.

Part of the [LangGraph course](/langgraph/00-course-map/). The graph itself is covered in [the API lesson](/langgraph/15-langgraph/).

Three scripts in `course/16_persistence/`. **Every lesson below shows the whole script**, so you can copy one block into a file and run it - the command is printed above it. Each script prints numbered sections and labels its own output, so running it teaches the lesson without you having to read the article first.

---

## Table of Contents

1. [A checkpointer that survives the process](#1-a-checkpointer-that-survives-the-process)
2. [Interrupts](#2-interrupts)
3. [Time travel](#3-time-travel)

---

## 1. A checkpointer that survives the process

A checkpointer writes the graph's state after every step, so the next call can pick up where the last one stopped.

`InMemorySaver` keeps that in RAM. `SqliteSaver` writes it to a file.

The script - `course/16_persistence/00_checkpointer.py`:

```bash
uv run python course/16_persistence/00_checkpointer.py
```

```python
"""A checkpointer that survives the process.

    uv run python course/16_persistence/00_checkpointer.py
"""

from __future__ import annotations

import tempfile
from pathlib import Path
from typing import TypedDict

from langgraph.checkpoint.sqlite import SqliteSaver
from langgraph.graph import END, START, StateGraph


class State(TypedDict):
    """What the graph carries."""

    step: int
    notes: list[str]


def work(state: State) -> dict:
    """Do a bit of work and record it."""
    return {
        "step": state["step"] + 1,
        "notes": state["notes"] + [f"step {state['step']} did the thing"],
    }


def main() -> None:
    # --- 1. what a checkpointer does ---------------------------------------------
    print("== 1. what a checkpointer does ==")
    print("  A checkpointer writes the graph's state after every step, so")
    print("  the next call can pick up where the last one stopped.")
    print("  InMemorySaver keeps that in RAM. SqliteSaver writes it to a file.")

    # --- 2. build a graph with a sqlite checkpointer ------------------------------
    print("\n== 2. build a graph with a sqlite checkpointer ==")
    database = Path(tempfile.gettempdir()) / "langchain_course_checkpoints.db"
    if database.exists():
        database.unlink()
    # The full path is not printed: it is the system temp directory, and it
    # is different on every machine. The name is the part that matters.
    print(f"  database -> {database.name} (in the system temp directory)")

    builder = StateGraph(State)
    builder.add_node("work", work)
    builder.add_edge(START, "work")
    builder.add_edge("work", END)

    with SqliteSaver.from_conn_string(str(database)) as checkpointer:
        graph = builder.compile(checkpointer=checkpointer)
        config = {"configurable": {"thread_id": "demo"}}

        # --- 3. run it, and let the checkpointer do the writing ----------------
        print("\n== 3. run it, and let the checkpointer do the writing ==")
        result = graph.invoke({"step": 0, "notes": []}, config)
        print("  step  ->", result["step"])
        print("  notes ->", result["notes"])
        print("  The graph wrote a checkpoint after the node ran.")

        # --- 4. read the state back -------------------------------------------------
        print("\n== 4. read the state back ==")
        snapshot = graph.get_state(config)
        print("  step  ->", snapshot.values["step"])
        print("  notes ->", snapshot.values["notes"])
        print("  The state came back off disk.")

        # --- 5. a different thread --------------------------------------------------
        print("\n== 5. a different thread ==")
        other = {"configurable": {"thread_id": "other"}}
        snapshot = graph.get_state(other)
        print("  values ->", snapshot.values)
        print("  A thread that has never run has no state yet. That is not an")
        print("  error - it just means nothing has happened in that thread.")
        print("  Threads are separate. Same database, separate conversations.")

    # --- 6. it really is on disk ----------------------------------------------------
    print("\n== 6. it really is on disk ==")
    print("  file exists ->", database.exists())
    print(f"  size        -> {database.stat().st_size} bytes")
    print("  Delete the file and the history is gone. In production this")
    print("  is a database, not a file in /tmp.")


if __name__ == "__main__":
    main()
```

Three things to take from it.

**The graph writes the checkpoints.** You do not call `put` yourself - and if you do, the signature is `put(config, checkpoint, metadata, new_versions)`, four positional arguments.

**`SqliteSaver.from_conn_string(...)` is a context manager** - use it with `with`. The `with` block is what closes the database connection.

**Threads are separate.** Same database, separate conversations. A thread that has never run has no state yet, and that is not an error - it just means nothing has happened in that thread.

```
== 1. what a checkpointer does ==
  A checkpointer writes the graph's state after every step, so
  the next call can pick up where the last one stopped.
  InMemorySaver keeps that in RAM. SqliteSaver writes it to a file.

== 2. build a graph with a sqlite checkpointer ==
  database -> langchain_course_checkpoints.db (in the system temp directory)

== 3. run it, and let the checkpointer do the writing ==
  step  -> 1
  notes -> ['step 0 did the thing']
  The graph wrote a checkpoint after the node ran.

== 4. read the state back ==
  step  -> 1
  notes -> ['step 0 did the thing']
  The state came back off disk.

== 5. a different thread ==
  values -> {}
  A thread that has never run has no state yet. That is not an
  error - it just means nothing has happened in that thread.
  Threads are separate. Same database, separate conversations.

== 6. it really is on disk ==
  file exists -> True
  size        -> 20480 bytes
  Delete the file and the history is gone. In production this
  is a database, not a file in /tmp.
```

Delete the file and the history is gone. In production this is a database, not a file in `/tmp`.

---

## 2. Interrupts

`interrupt()` stops the graph and hands a payload back to the caller. The state is saved, so it can be resumed later - and **nothing is lost and nothing is re-run**.

The script - `course/16_persistence/01_interrupt.py`:

```bash
uv run python course/16_persistence/01_interrupt.py
```

```python
"""Interrupts: pausing a graph to ask a human.

    uv run python course/16_persistence/01_interrupt.py
"""

from __future__ import annotations

from typing import TypedDict

from langgraph.checkpoint.memory import InMemorySaver
from langgraph.graph import END, START, StateGraph
from langgraph.types import Command, interrupt


class State(TypedDict):
    """What the graph carries."""

    request: str
    approved: bool
    result: str


def ask(state: State) -> dict:
    """Pause and ask a human whether to approve the request."""
    decision = interrupt(
        {
            "question": "Approve this request?",
            "request": state["request"],
        }
    )
    return {"approved": bool(decision)}


def run(state: State) -> dict:
    """Do the work, if it was approved."""
    if state.get("approved"):
        return {"result": f"Approved: {state['request']}"}
    return {"result": "Rejected"}


def main() -> None:
    # --- 1. what an interrupt is ---------------------------------------------------
    print("== 1. what an interrupt is ==")
    print("  interrupt() stops the graph and hands a payload back to the")
    print("  caller. The graph's state is saved, so it can be resumed later.")
    print("  Nothing is lost and nothing is re-run.")

    builder = StateGraph(State)
    builder.add_node("ask", ask)
    builder.add_node("run", run)
    builder.add_edge(START, "ask")
    builder.add_edge("ask", "run")
    builder.add_edge("run", END)
    graph = builder.compile(checkpointer=InMemorySaver())

    config = {"configurable": {"thread_id": "1"}}

    # --- 2. run it, and watch it stop ------------------------------------------------
    print("\n== 2. run it, and watch it stop ==")
    result = graph.invoke({"request": "delete prod database", "approved": False}, config)
    print("  stopped at ->", result.get("__interrupt__"))
    print("  The payload the human has to answer:")
    for interrupt_payload in result.get("__interrupt__", []):
        print("   ", interrupt_payload.value)

    # --- 3. look at the state while it is paused --------------------------------------
    print("\n== 3. look at the state while it is paused ==")
    snapshot = graph.get_state(config)
    print("  next ->", snapshot.next)
    print("  the graph is waiting at the 'ask' node")

    # --- 4. resume it ------------------------------------------------------------------
    print("\n== 4. resume it ==")
    result = graph.invoke(Command(resume=True), config)
    print("  result ->", result["result"])
    print("  The graph picked up at the interrupt and carried on. The 'ask'")
    print("  node did not run again - it resumed from the saved state.")

    # --- 5. reject it instead -----------------------------------------------------------
    print("\n== 5. reject it instead ==")
    config2 = {"configurable": {"thread_id": "2"}}
    graph.invoke({"request": "delete prod database", "approved": False}, config2)
    result = graph.invoke(Command(resume=False), config2)
    print("  result ->", result["result"])


if __name__ == "__main__":
    main()
```

The important part is in the resume:

```
  result -> Approved: delete prod database
  The graph picked up at the interrupt and carried on. The 'ask'
  node did not run again - it resumed from the saved state.
```

**The `ask` node did not run again.** That is the difference between a pause and a retry. The graph picked up at the interrupt and carried on.

The value you pass to `Command(resume=...)` is what `interrupt()` returns inside the node - so `resume=True` approves the request and `resume=False` rejects it.

```
== 1. what an interrupt is ==
  interrupt() stops the graph and hands a payload back to the
  caller. The graph's state is saved, so it can be resumed later.
  Nothing is lost and nothing is re-run.

== 2. run it, and watch it stop ==
  stopped at -> [Interrupt(value={'question': 'Approve this request?', 'request': 'delete prod database'}, id='c50bc08eb11b759e9f872a377b787ea2', response_schema=None)]
  The payload the human has to answer:
    {'question': 'Approve this request?', 'request': 'delete prod database'}

== 3. look at the state while it is paused ==
  next -> ('ask',)
  the graph is waiting at the 'ask' node

== 4. resume it ==
  result -> Approved: delete prod database
  The graph picked up at the interrupt and carried on. The 'ask'
  node did not run again - it resumed from the saved state.

== 5. reject it instead ==
  result -> Rejected
```

---

## 3. Time travel

Every step is a checkpoint, so you can look back at them - and replay from any of them.

The script - `course/16_persistence/02_time_travel.py`:

```bash
uv run python course/16_persistence/02_time_travel.py
```

```python
"""Time travel: replaying a graph from an earlier checkpoint.

    uv run python course/16_persistence/02_time_travel.py
"""

from __future__ import annotations

from typing import TypedDict

from langgraph.checkpoint.memory import InMemorySaver
from langgraph.graph import END, START, StateGraph


class State(TypedDict):
    """What the graph carries."""

    step: int
    notes: list[str]


def work(state: State) -> dict:
    """Do a bit of work and record it."""
    note = f"step {state['step']} did the thing"
    return {"step": state["step"] + 1, "notes": state["notes"] + [note]}


def main() -> None:
    # --- 1. build a graph with a checkpointer -----------------------------------------
    print("== 1. build a graph with a checkpointer ==")
    builder = StateGraph(State)
    builder.add_node("work", work)
    builder.add_edge(START, "work")
    builder.add_edge("work", END)
    graph = builder.compile(checkpointer=InMemorySaver())
    config = {"configurable": {"thread_id": "1"}}
    print("  type ->", type(graph).__name__)

    # --- 2. run it ----------------------------------------------------------------------
    print("\n== 2. run it ==")
    result = graph.invoke({"step": 0, "notes": []}, config)
    print("  step  ->", result["step"])
    print("  notes ->", result["notes"])

    # --- 3. look at the history -----------------------------------------------------------
    print("\n== 3. look at the history ==")
    history = list(graph.get_state_history(config))
    print("  checkpoints ->", len(history))
    for snapshot in history:
        print(f"   step={snapshot.values.get('step')}  next={snapshot.next}")

    # --- 4. replay from an earlier point -----------------------------------------------------
    print("\n== 4. replay from an earlier point ==")
    earlier = [snapshot for snapshot in history if snapshot.values.get("step") == 1]
    if earlier:
        target = earlier[0]
        print("  replaying from the checkpoint where step was", target.values["step"])
        replay = graph.invoke(None, target.config)
        print("  step  ->", replay["step"])
        print("  notes ->", replay["notes"])
        print("  The graph re-ran from that checkpoint, not from the start.")

    # --- 5. what time travel is for ----------------------------------------------------------
    print("\n== 5. what time travel is for ==")
    print("  Time travel lets you ask 'what would have happened if' -")
    print("  change a tool, change a prompt, and re-run from the point")
    print("  where the decision was made.")


if __name__ == "__main__":
    main()
```

`invoke(None, ...)` means "resume from this checkpoint" rather than "run with this input". The graph re-ran from that checkpoint, not from the start.

```
== 1. build a graph with a checkpointer ==
  type -> CompiledStateGraph

== 2. run it ==
  step  -> 1
  notes -> ['step 0 did the thing']

== 3. look at the history ==
  checkpoints -> 3
   step=1  next=()
   step=0  next=('work',)
   step=None  next=('__start__',)

== 4. replay from an earlier point ==
  replaying from the checkpoint where step was 1
  step  -> 1
  notes -> ['step 0 did the thing']
  The graph re-ran from that checkpoint, not from the start.

== 5. what time travel is for ==
  Time travel lets you ask 'what would have happened if' -
  change a tool, change a prompt, and re-run from the point
  where the decision was made.
```

### What time travel is for

It lets you ask **"what would have happened if"**. Change a tool, change a prompt, and re-run from the point where the decision was made. The steps before that point are not re-run, and not re-paid for.

That is also why `interrupt` and time travel are the same mechanism: both are just "stop at a checkpoint and resume from it".

---

## What to take away

- **The graph writes the checkpoints.** You do not call `put`.
- **`SqliteSaver.from_conn_string(...)` is a context manager** - use it with `with`.
- **A thread that has never run has no state,** and that is not an error.
- **`interrupt()` pauses; `Command(resume=...)` continues,** and the node does not run again.
- **Time travel is replaying a checkpoint.** `invoke(None, checkpoint.config)`.
- **In production, use a database-backed checkpointer,** not a file in `/tmp`.

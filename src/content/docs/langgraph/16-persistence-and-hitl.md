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

Three scripts in `course/16_persistence/`.

---

## Table of Contents

1. [A checkpointer that survives the process](#1-a-checkpointer-that-survives-the-process)
2. [Interrupts](#2-interrupts)
3. [Time travel](#3-time-travel)

---

## 1. A checkpointer that survives the process

A checkpointer writes the graph's state after every step, so the next call can pick up where the last one stopped.

`InMemorySaver` keeps that in RAM. `SqliteSaver` writes it to a file:

```python
from langgraph.checkpoint.sqlite import SqliteSaver

with SqliteSaver.from_conn_string(str(database)) as checkpointer:
    graph = builder.compile(checkpointer=checkpointer)
    result = graph.invoke({"step": 0, "notes": []}, config)
```

```
== 3. run it, and let the checkpointer do the writing ==
  step  -> 1
  notes -> ['step 0 did the thing']
  The graph wrote a checkpoint after the node ran.
```

The graph writes the checkpoints. You do not call `put` yourself - and if you do, the signature is `put(config, checkpoint, metadata, new_versions)`, four positional arguments.

### Read it back

```python
snapshot = graph.get_state(config)
```

```
== 4. read the state back ==
  step  -> 1
  notes -> ['step 0 did the thing']
  The state came back off disk.
```

### A thread that has never run

```
== 5. a different thread ==
  values -> {}
  A thread that has never run has no state yet. That is not an error -
  it just means nothing has happened in that thread.
```

Threads are separate. Same database, separate conversations.

### And it really is on disk

```
  file exists -> True
  size        -> 53248 bytes
```

Delete the file and the history is gone. In production this is a database, not a file in `/tmp`.

---

## 2. Interrupts

`interrupt()` stops the graph and hands a payload back to the caller. The state is saved, so it can be resumed later - and **nothing is lost and nothing is re-run**.

```python
from langgraph.types import Command, interrupt


def ask(state: State) -> dict:
    decision = interrupt(
        {
            "question": "Approve this request?",
            "request": state["request"],
        }
    )
    return {"approved": bool(decision)}
```

### Run it, and watch it stop

```python
result = graph.invoke({"request": "delete prod database", "approved": False}, config)
```

```
== 2. run it, and watch it stop ==
  stopped at -> [Interrupt(value={'question': 'Approve this request?', 'request': 'delete prod database'}, id='436a5e...', response_schema=None)]
  The payload the human has to answer:
    {'question': 'Approve this request?', 'request': 'delete prod database'}
```

The graph stopped and gave you a payload to show to a human.

### Look at the state while it is paused

```python
snapshot = graph.get_state(config)
print(snapshot.next)
```

```
== 3. look at the state while it is paused ==
  next -> ('ask',)
  the graph is waiting at the 'ask' node
```

### Resume it

```python
result = graph.invoke(Command(resume=True), config)
```

```
== 4. resume it ==
  result -> Approved: delete prod database
  The graph picked up at the interrupt and carried on. The 'ask'
  node did not run again - it resumed from the saved state.
```

**The `ask` node did not run again.** That is the important part. The interrupt is not a retry - it is a pause.

### Reject it instead

```python
result = graph.invoke(Command(resume=False), config)
```

```
== 5. reject it instead ==
  result -> Rejected
```

The value you pass to `Command(resume=...)` is what `interrupt()` returns inside the node.

---

## 3. Time travel

Every step is a checkpoint, so you can look back at them:

```python
history = list(graph.get_state_history(config))
```

```
== 3. look at the history ==
  checkpoints -> 3
   step=0  next=('work',)
   step=1  next=()
   step=0  next=('work',)
```

And you can replay from any of them:

```python
target = [snapshot for snapshot in history if snapshot.values.get("step") == 1][0]
replay = graph.invoke(None, target.config)
```

```
== 4. replay from an earlier point ==
  replaying from the checkpoint where step was 1
  step  -> 2
  notes -> ['step 0 did the thing', 'step 1 did the thing']
  The graph re-ran from that checkpoint, not from the start.
```

`invoke(None, ...)` means "resume from this checkpoint" rather than "run with this input".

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

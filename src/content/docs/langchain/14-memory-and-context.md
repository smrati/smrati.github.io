---
title: "LangChain: Memory and context"
description: What survives between calls - checkpoints, threads, stores, namespaces, and trimming what you do not need
date: 2026-12-02
sidebar:
  order: 17
---

# LangChain: Memory and context

> **Audience:** Anyone who has wondered why their agent forgot the user's name three turns ago.

Three scripts in `course/14_memory/`. There are two different mechanisms here, and mixing them up is the usual mistake.

---

## Table of Contents

1. [Short-term memory](#1-short-term-memory)
2. [Long-term memory](#2-long-term-memory)
3. [Trimming](#3-trimming)

---

## 1. Short-term memory

Short-term memory is scoped to **one thread**. One conversation.

### Without a checkpointer

```python
agent = create_agent(model=chat_model())
agent.invoke({"messages": [{"role": "user", "content": "My name is Bob."}]})
result = agent.invoke({"messages": [{"role": "user", "content": "What is my name?"}]})
```

```
  The agent answered. Nothing was kept.
  A second call starts from nothing:
   I'm sorry, I don't have any information about your name...
```

The agent answered and forgot, in the space of two calls.

### With a checkpointer

```python
from langgraph.checkpoint.memory import InMemorySaver

agent = create_agent(model=chat_model(), checkpointer=InMemorySaver())
config = {"configurable": {"thread_id": "1"}}

agent.invoke({"messages": [{"role": "user", "content": "My name is Bob."}]}, config)
result = agent.invoke({"messages": [{"role": "user", "content": "What is my name?"}]}, config)
```

```
  Your name is Bob.
```

**The thread id is what ties the two calls together.** It is a key in the config, not a parameter to `invoke`.

### A different thread, a different conversation

```python
other = {"configurable": {"thread_id": "2"}}
result = agent.invoke({"messages": [{"role": "user", "content": "What is my name?"}]}, other)
```

```
  I'm sorry, I don't have any information about your name...
```

Same agent, same checkpointer, different thread. No memory.

### What is in the thread

```python
snapshot = agent.get_state(config)
print(len(snapshot.values["messages"]))
print(snapshot.next)
```

The state is written after every step, so the next call can pick up where the last one stopped.

`InMemorySaver` keeps it in RAM. A real deployment uses a database-backed checkpointer - see [persistence and human-in-the-loop](/langchain/16-persistence-and-hitl/).

---

## 2. Long-term memory

Long-term memory is scoped to a **namespace**, and it survives across threads.

| | Checkpointer | Store |
| --- | --- | --- |
| Scoped to | a thread | a namespace |
| Survives a new thread | no | yes |
| Keyed by | `thread_id` | `namespace` + `key` |

### The store

```python
from langgraph.store.memory import InMemoryStore

store = InMemoryStore()
```

A key-value store organised by namespace. A namespace is a tuple - `("users", "bob")`.

### A tool that uses it

```python
@tool
def save_note(note: str, runtime: ToolRuntime) -> str:
    """Save a note about the user for later conversations."""
    store = runtime.store
    if store is None:
        return "There is no store configured."
    namespace = ("users", runtime.context.get("user_id", "unknown"))
    # put(namespace, key, value) - the value is a mapping, not a string.
    store.put(namespace, note[:40], {"note": note})
    return f"Saved: {note}"
```

Two details that cost me a run each:

**`put` takes three positional arguments:** `put(namespace, key, value)`. Passing `key=` as a keyword gives `TypeError: got multiple values for argument 'key'`.

**The value is a mapping, not a string.** `store.put(namespace, key, {"note": note})`.

### The context is a keyword argument

```python
agent = create_agent(
    model=chat_model(),
    tools=[save_note, read_notes],
    store=store,
    context_schema=Context,
)

result = agent.invoke(
    {"messages": [...]},
    config,
    context=Context(user_id="bob"),
)
```

**The context is a keyword argument to `invoke`, not a key in the config.** Putting it in the config gives you `runtime.context` as `None`.

### The same user, a new thread

```
== 4. a new thread, same user ==
   Here's what I've got on file for you:

- **Peanut allergy** - this is the only note I currently have saved about you.
```

A different thread, the same user, and the note was still there. That is the difference from a checkpointer.

### A different user

```
== 5. a different user ==
   I don't have anything saved about you yet - my notes are currently empty.
```

The namespace kept Alice's notes away from Bob's.

---

## 3. Trimming

There is no `TrimMessages` in langchain-core 1.8.5. So the trimming lesson does it by hand, which is a good thing - the mechanism is four lines:

```python
def trim(messages: list, keep_last: int = 4, keep_system: bool = True) -> list:
    """Keep the system message and the last few turns."""
    system = [message for message in messages if isinstance(message, SystemMessage)]
    rest = [message for message in messages if not isinstance(message, SystemMessage)]

    if keep_system and system:
        return system + rest[-keep_last:]
    return rest[-keep_last:]
```

### A conversation that grew

```
  messages -> 13
```

A long conversation does two things: it costs tokens, and the model gets distracted by the old turns.

### After trimming

```
  messages -> 5
   system     'You are a helpful assistant.'
   human      'Question 4'
   ai         'Answer 4'
   human      'Question 5'
   ai         'Answer 5'
```

### Keep the system message

```
  messages -> 4
   human      'Question 4'
   ...
```

Drop the system message and the model forgets its instructions. Keep it, always, unless you are deliberately resetting.

### The trade-off

```
  keep_last=2 -> ['Question 5', 'Answer 5']
```

The name the user gave in turn 1 is gone. **Trimming is a policy decision with a real cost, not a free win.**

### Where this belongs

In a plain chain, trim before the prompt:

```
  history | trim | prompt | model
```

In an agent, use the middleware instead. `ContextEditingMiddleware` and `SummarizationMiddleware` do this around the model call - and `SummarizationMiddleware` can *summarise* the old turns instead of dropping them, which keeps the information at a fraction of the tokens.

---

## What to take away

- **A checkpointer is scoped to a thread.** Same agent, different `thread_id`, no memory.
- **A store is scoped to a namespace** and survives across threads.
- **The context is a keyword argument** to `invoke`: `agent.invoke(input, config, context=...)`.
- **`store.put(namespace, key, value)`** takes three positional arguments, and the value is a mapping.
- **There is no `TrimMessages` in this version.** Write your own policy, or use the middleware.
- **Trimming loses information.** Summarising loses less.

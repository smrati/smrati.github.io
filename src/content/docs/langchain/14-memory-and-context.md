---
title: "LangChain: Memory and context"
description: What survives between calls - checkpoints, threads, stores, namespaces, and trimming what you do not need
date: 2026-12-02
sidebar:
  order: 17
---

# LangChain: Memory and context

> **Audience:** Anyone who has wondered why their agent forgot the user's name three turns ago.

Part of the [LangChain course](/langchain/00-course-map/). Three scripts in `course/14_memory/`. **Every lesson below shows the whole script**, so you can copy one block into a file and run it - the command is printed above it.

There are two different mechanisms here, and mixing them up is the usual mistake.

---

## Table of Contents

1. [Short-term memory](#1-short-term-memory)
2. [Long-term memory](#2-long-term-memory)
3. [Trimming](#3-trimming)

---

## 1. Short-term memory

Short-term memory is scoped to **one thread**. One conversation.

The script - `course/14_memory/00_short_term.py`:

```bash
uv run python course/14_memory/00_short_term.py
```

```python
"""Short-term memory: a checkpointer and a thread id.

    uv run python course/14_memory/00_short_term.py
"""

from __future__ import annotations

from langchain.agents import create_agent
from langgraph.checkpoint.memory import InMemorySaver

from _common import chat_model


def main() -> None:
    # --- 1. an agent without a checkpointer -----------------------------------
    print("== 1. an agent without a checkpointer ==")
    agent = create_agent(model=chat_model())
    agent.invoke({"messages": [{"role": "user", "content": "My name is Bob."}]})
    print("  The agent answered. Nothing was kept.")
    print("  A second call starts from nothing:")
    result = agent.invoke({"messages": [{"role": "user", "content": "What is my name?"}]})
    print("  ", result["messages"][-1].content[:90])

    # --- 2. add a checkpointer -------------------------------------------------
    print("\n== 2. add a checkpointer ==")
    checkpointer = InMemorySaver()
    agent = create_agent(model=chat_model(), checkpointer=checkpointer)
    config = {"configurable": {"thread_id": "1"}}
    agent.invoke({"messages": [{"role": "user", "content": "My name is Bob."}]}, config)
    print("  The state is now written to a checkpoint after every step.")

    # --- 3. the same thread remembers -----------------------------------------
    print("\n== 3. the same thread remembers ==")
    result = agent.invoke(
        {"messages": [{"role": "user", "content": "What is my name?"}]}, config
    )
    print("  ", result["messages"][-1].content[:120])
    print("  The thread id is what ties the two calls together.")

    # --- 4. a different thread does not ----------------------------------------
    print("\n== 4. a different thread does not ==")
    other = {"configurable": {"thread_id": "2"}}
    result = agent.invoke(
        {"messages": [{"role": "user", "content": "What is my name?"}]}, other
    )
    print("  ", result["messages"][-1].content[:120])

    # --- 5. what is in the thread ---------------------------------------------
    print("\n== 5. what is in the thread ==")
    snapshot = agent.get_state(config)
    print("  messages in the checkpoint ->", len(snapshot.values["messages"]))
    print("  next step ->", snapshot.next)
    print("  InMemorySaver keeps it in RAM. A real deployment uses a database")
    print("  backed checkpointer - see the persistence module.")


if __name__ == "__main__":
    main()
```

```
== 1. an agent without a checkpointer ==
  The agent answered. Nothing was kept.
  A second call starts from nothing:
   I don’t know your name yet—what would you like me to call you?

== 2. add a checkpointer ==
  The state is now written to a checkpoint after every step.

== 3. the same thread remembers ==
   Your name is Bob.
  The thread id is what ties the two calls together.

== 4. a different thread does not ==
   I don’t know your name yet—what would you like me to call you?

== 5. what is in the thread ==
  messages in the checkpoint -> 4
  next step -> ()
  InMemorySaver keeps it in RAM. A real deployment uses a database
  backed checkpointer - see the persistence module.
```

### Without a checkpointer

The agent answered and forgot, in the space of two calls.

### With a checkpointer

**The thread id is what ties the two calls together.** It is a key in the config, not a parameter to `invoke`.

### A different thread, a different conversation

Same agent, same checkpointer, different thread. No memory.

### What is in the thread

The state is written after every step, so the next call can pick up where the last one stopped.

`InMemorySaver` keeps it in RAM. A real deployment uses a database-backed checkpointer - see [persistence and human-in-the-loop](/langgraph/16-persistence-and-hitl/).

---

## 2. Long-term memory

Long-term memory is scoped to a **namespace**, and it survives across threads.

| | Checkpointer | Store |
| --- | --- | --- |
| Scoped to | a thread | a namespace |
| Survives a new thread | no | yes |
| Keyed by | `thread_id` | `namespace` + `key` |

The script - `course/14_memory/01_long_term.py`:

```bash
uv run python course/14_memory/01_long_term.py
```

```python
"""Long-term memory: a store that outlives the thread.

    uv run python course/14_memory/01_long_term.py
"""

from __future__ import annotations

import warnings
from typing import TypedDict

from langchain.agents import create_agent
from langchain.tools import ToolRuntime, tool
from langgraph.store.memory import InMemoryStore

from _common import chat_model

# The runtime context is a TypedDict, which is a plain dict at runtime.
# Pydantic complains when it serialises one, and the warning is noise.
warnings.filterwarnings("ignore", message=".*Pydantic serializer warnings.*")
warnings.filterwarnings("ignore", message=".*PydanticSerializationUnexpectedValue.*")


class Context(TypedDict):
    """Who we are talking to."""

    user_id: str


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


@tool
def read_notes(runtime: ToolRuntime) -> str:
    """Read every note saved for this user."""
    store = runtime.store
    if store is None:
        return "There is no store configured."
    namespace = ("users", runtime.context.get("user_id", "unknown"))
    items = store.search(namespace)
    if not items:
        return "No notes saved yet."
    return "\n".join(item.value["note"] for item in items)


def main() -> None:
    # --- 1. the difference ------------------------------------------------------
    print("== 1. the difference ==")
    print("  Short-term memory (a checkpointer) is scoped to one thread.")
    print("  Long-term memory (a store) is scoped to a namespace, and")
    print("  survives across threads.")

    # --- 2. the store -----------------------------------------------------------
    print("\n== 2. the store ==")
    store = InMemoryStore()
    print("  type ->", type(store).__name__)
    print("  A store is a key-value store organised by namespace.")
    print("  A namespace is a tuple, for example ('users', 'bob').")

    # --- 3. the arguments of put -----------------------------------------------
    print("\n== 3. the arguments of put ==")
    store = InMemoryStore()
    namespace = ("users", "carol")
    print("  put(namespace, key, value) - three arguments.")
    print("  The value is a mapping, not a string:")
    try:
        store.put(namespace, "a note", "a note")
    except Exception as error:
        print("  ", type(error).__name__)
        print("  ", str(error).splitlines()[0][:120])
    print("  A plain string is a sequence of characters, and the store")
    print("  tries to read it as a mapping.")

    # --- 4. an agent with a store ----------------------------------------------
    print("\n== 4. an agent with a store ==")
    agent = create_agent(
        model=chat_model(),
        tools=[save_note, read_notes],
        store=store,
        context_schema=Context,
        system_prompt="Save what the user tells you, and read it back.",
    )
    # The context is a keyword argument to invoke, not a config key.
    config = {"configurable": {"thread_id": "1"}}
    result = agent.invoke(
        {"messages": [{"role": "user", "content": "Remember that I am allergic to peanuts."}]},
        config,
        context=Context(user_id="bob"),
    )
    print("  ", result["messages"][-1].content[:110])

    # --- 5. the context is a keyword argument, not a config key --------------
    print("\n== 5. the context is a keyword argument, not a config key ==")
    try:
        agent.invoke(
            {"messages": [{"role": "user", "content": "What do you know about me?"}]},
            {"configurable": {"thread_id": "4", "context": {"user_id": "bob"}}},
        )
    except Exception as error:
        print("  ", type(error).__name__)
        print("  ", str(error).splitlines()[0][:120])
    print("  Putting the context in the config does not work - it has to be")
    print("  the `context=` keyword argument to invoke. In the config it")
    print("  arrives as None, and the tool trips over it.")

    # --- 6. a new thread, same user --------------------------------------------
    print("\n== 6. a new thread, same user ==")
    other_thread = {"configurable": {"thread_id": "2"}}
    result = agent.invoke(
        {"messages": [{"role": "user", "content": "What do you know about me?"}]},
        other_thread,
        context=Context(user_id="bob"),
    )
    print("  ", result["messages"][-1].content[:160])
    print("  A different thread, the same user. The note was still there.")

    # --- 7. a different user ------------------------------------------------------
    print("\n== 7. a different user ==")
    other_user = {"configurable": {"thread_id": "3"}}
    result = agent.invoke(
        {"messages": [{"role": "user", "content": "What do you know about me?"}]},
        other_user,
        context=Context(user_id="alice"),
    )
    print("  ", result["messages"][-1].content[:160])
    print("  The namespace kept Alice's notes away from Bob's.")


if __name__ == "__main__":
    main()
```

```
== 1. the difference ==
  Short-term memory (a checkpointer) is scoped to one thread.
  Long-term memory (a store) is scoped to a namespace, and
  survives across threads.

== 2. the store ==
  type -> InMemoryStore
  A store is a key-value store organised by namespace.
  A namespace is a tuple, for example ('users', 'bob').

== 3. the arguments of put ==
  put(namespace, key, value) - three arguments.
  The value is a mapping, not a string:
   ValueError
   dictionary update sequence element #0 has length 1; 2 is required
  A plain string is a sequence of characters, and the store
  tries to read it as a mapping.

== 4. an agent with a store ==
   I've saved that down — you're allergic to peanuts, so I'll steer clear of peanuts and peanut-derived ingredien

== 5. the context is a keyword argument, not a config key ==
   AttributeError
   'NoneType' object has no attribute 'get'
  Putting the context in the config does not work - it has to be
  the `context=` keyword argument to invoke. In the config it
  arrives as None, and the tool trips over it.

== 6. a new thread, same user ==
   Here's what I've got saved about you:

**Peanut allergy** — I've noted that you're allergic to peanuts, and that I should always avoid peanuts and peanut-derive
  A different thread, the same user. The note was still there.

== 7. a different user ==
   I don't have any saved notes about you yet, so there's nothing to report.

Here's what I can tell you about how this works:

- **I can remember things you tell 
  The namespace kept Alice's notes away from Bob's.
```

### The arguments of `put`

Two details that cost a run each: `put(namespace, key, value)` takes three arguments, and the value is a mapping, not a string.

### The context is a keyword argument

**The context is a keyword argument to `invoke`, not a key in the config.** Putting it in the config gives you `runtime.context` as `None`.

### The same user, a new thread

A different thread, the same user, and the note was still there. That is the difference from a checkpointer.

### A different user

The namespace kept Alice's notes away from Bob's.

---

## 3. Trimming

There is no `TrimMessages` in langchain-core 1.8.5. So the trimming lesson does it by hand, which is a good thing - the mechanism is four lines.

The script - `course/14_memory/02_trimming.py`:

```bash
uv run python course/14_memory/02_trimming.py
```

```python
"""Trimming a conversation that has grown too long.

There is no TrimMessages in langchain-core 1.8.5, so this lesson does the
trimming by hand. That is a good thing: the mechanism is four lines, and
knowing it means you can write your own policy.

    uv run python course/14_memory/02_trimming.py
"""

from __future__ import annotations

from langchain_core.messages import AIMessage, HumanMessage, SystemMessage


def trim(
    messages: list,
    keep_last: int = 4,
    keep_system: bool = True,
) -> list:
    """Keep the system message and the last few turns.

    The system message is the instructions. The last few messages are what
    the conversation is about. Everything between them is history that the
    model can usually do without.
    """
    system = [message for message in messages if isinstance(message, SystemMessage)]
    rest = [message for message in messages if not isinstance(message, SystemMessage)]

    if keep_system and system:
        return system + rest[-keep_last:]
    return rest[-keep_last:]


def main() -> None:
    # --- 1. a conversation that grew -------------------------------------------
    print("== 1. a conversation that grew ==")
    history = [SystemMessage(content="You are a helpful assistant.")]
    for index in range(6):
        history.append(HumanMessage(content=f"Question {index}"))
        history.append(AIMessage(content=f"Answer {index}"))
    print("  messages ->", len(history))
    print("  A long conversation does two things: it costs tokens, and the")
    print("  model gets distracted by the old turns.")

    # --- 2. trim it -----------------------------------------------------------
    print("\n== 2. trim it ==")
    trimmed = trim(history, keep_last=4)
    print("  messages ->", len(trimmed))
    for message in trimmed:
        print(f"   {message.type:10} {message.content}")

    # --- 3. keep the system message ------------------------------------------
    print("\n== 3. keep the system message ==")
    trimmed = trim(history, keep_last=4, keep_system=False)
    print("  messages ->", len(trimmed))
    for message in trimmed:
        print(f"   {message.type:10} {message.content}")
    print("  Drop the system message and the model forgets its instructions.")
    print("  Keep it, always, unless you are deliberately resetting.")

    # --- 4. the trade-off ------------------------------------------------------
    print("\n== 4. the trade-off ==")
    trimmed = trim(history, keep_last=2)
    print("  keep_last=2 ->", [message.content for message in trimmed])
    print("  The name the user gave in turn 1 is gone. Trimming is a policy")
    print("  decision with a real cost, not a free win.")

    # --- 5. where this belongs -------------------------------------------------
    print("\n== 5. where this belongs ==")
    print("  In a plain chain, trim before the prompt:")
    print("    history | trim | prompt | model")
    print("  In an agent, use the middleware instead - it runs around the")
    print("  model call. ContextEditingMiddleware prunes old tool results,")
    print("  and SummarizationMiddleware summarises the old turns instead of")
    print("  dropping them.")


if __name__ == "__main__":
    main()
```

```
== 1. a conversation that grew ==
  messages -> 13
  A long conversation does two things: it costs tokens, and the
  model gets distracted by the old turns.

== 2. trim it ==
  messages -> 5
   system     You are a helpful assistant.
   human      Question 4
   ai         Answer 4
   human      Question 5
   ai         Answer 5

== 3. keep the system message ==
  messages -> 4
   human      Question 4
   ai         Answer 4
   human      Question 5
   ai         Answer 5
  Drop the system message and the model forgets its instructions.
  Keep it, always, unless you are deliberately resetting.

== 4. the trade-off ==
  keep_last=2 -> ['You are a helpful assistant.', 'Question 5', 'Answer 5']
  The name the user gave in turn 1 is gone. Trimming is a policy
  decision with a real cost, not a free win.

== 5. where this belongs ==
  In a plain chain, trim before the prompt:
    history | trim | prompt | model
  In an agent, use the middleware instead - it runs around the
  model call. ContextEditingMiddleware prunes old tool results,
  and SummarizationMiddleware summarises the old turns instead of
  dropping them.
```

### A conversation that grew

A long conversation does two things: it costs tokens, and the model gets distracted by the old turns.

### Keep the system message

Drop the system message and the model forgets its instructions. Keep it, always, unless you are deliberately resetting.

### The trade-off

The name the user gave in turn 1 is gone. **Trimming is a policy decision with a real cost, not a free win.**

### Where this belongs

In a plain chain, trim before the prompt:

```
    history | trim | prompt | model
```

In an agent, use the middleware instead - it runs around the model call. `ContextEditingMiddleware` prunes old **tool results** (today `ClearToolUsesEdit` is the only strategy it supports), and `SummarizationMiddleware` goes further: it *summarises* the old turns instead of dropping them, which keeps the information at a fraction of the tokens.

---

## What to take away

- **A checkpointer is scoped to a thread.** Same agent, different `thread_id`, no memory.
- **A store is scoped to a namespace** and survives across threads.
- **The context is a keyword argument** to `invoke`: `agent.invoke(input, config, context=...)`.
- **`store.put(namespace, key, value)`** takes three arguments, and the value is a mapping.
- **There is no `TrimMessages` in this version.** Write your own policy, or use the middleware.
- **Trimming loses information.** Summarising loses less.

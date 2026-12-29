---
title: "LangChain: Memory and context"
description: What survives between calls - checkpoints, threads, stores, namespaces, and trimming what you do not need
date: 2026-12-29
sidebar:
  order: 17
---

# LangChain: Memory and context

> **Audience:** Anyone who has wondered why their agent forgot the user's name three turns ago.

Part of the [LangChain course](/langchain/00-course-map/). **Each lesson starts with a short focus snippet** showing only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output shown above it.

There are two different mechanisms here, and mixing them up is the usual mistake.

---

## Table of Contents

1. [Setup](#1-setup)
2. [Short-term memory](#2-short-term-memory)
3. [Long-term memory](#3-long-term-memory)
4. [Trimming](#4-trimming)
5. [What to take away](#5-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.10 or newer
- [uv](https://docs.astral.sh/uv/) (or pip/venv — the imports are the same)
- An OpenAI-compatible API endpoint and API key (not needed for section 4)

### Install dependencies

```bash
uv init langchain-memory-demo
cd langchain-memory-demo
uv add python-dotenv langchain-openai langchain langgraph
```

### Create `.env`

Create a `.env` file in the project root and replace the values with your provider's details:

```bash
LAB_LLM_BASE_URL=https://api.minimax.io/v1
LAB_LLM_API_KEY=your-key-here
LAB_LLM_MODEL=MiniMax-M3.1-Flash
```

:::caution
Never commit `.env` to git — add it to `.gitignore` and keep your real key out of code and tutorials.
:::

Every full script that calls a model loads `.env` with `load_dotenv()` and builds the model the same way:

```python
model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)
```

This works with any OpenAI-compatible provider — change only the three `.env` values.

:::note
Model wording in final answers can vary between runs. The expected outputs below are from actual runs of the full scripts (the trimming script is fully deterministic); each full script has `assert` lines for deterministic verification. Focus snippets assume the shared `model` setup above and any helpers defined in the full script.
:::

---

## 2. Short-term memory

Short-term memory is scoped to **one thread**. One conversation.

`00_short_term.py` — focus on a checkpointer and a `thread_id`:

```python
checkpointer = InMemorySaver()
agent = create_agent(model=model, checkpointer=checkpointer)
thread1 = {"configurable": {"thread_id": "1"}}
thread2 = {"configurable": {"thread_id": "2"}}

agent.invoke(
    {"messages": [{"role": "user", "content": "My name is Bob."}]}, thread1
)
same = agent.invoke(
    {"messages": [{"role": "user", "content": "What is my name?"}]}, thread1
)
other = agent.invoke(
    {"messages": [{"role": "user", "content": "What is my name?"}]}, thread2
)
```

Expected output (`uv run 00_short_term.py`, final wording varies, full script below):

```text
no checkpointer: I don’t know your name. If you tell me, I can remember it for the rest of our conversation.
same thread: Your name is Bob.
other thread: I don’t know your name yet—what would you like me to call you?
messages in thread 1: 4
next step: ()
```

What to notice:

- Without a checkpointer, the agent answered and forgot, in the space of two calls.
- **The thread id is what ties the two calls together.** It is a key in the config, not a parameter to `invoke`.
- Same agent, same checkpointer, different thread: no memory.
- The state is written after every step, so the next call can pick up where the last one stopped. `snapshot.values["messages"]` has four messages (two from each turn) and `next` is empty.
- `InMemorySaver` keeps it in RAM. A real deployment uses a database-backed checkpointer — see [persistence and human-in-the-loop](/langgraph/16-persistence-and-hitl/).

<details>
<summary>Full runnable script: <code>00_short_term.py</code></summary>

```python
import os

from dotenv import load_dotenv
from langchain.agents import create_agent
from langchain_openai import ChatOpenAI
from langgraph.checkpoint.memory import InMemorySaver

load_dotenv()

model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)

# 1. Without a checkpointer, each call starts from nothing.
stateless = create_agent(model=model)
stateless.invoke({"messages": [{"role": "user", "content": "My name is Bob."}]})
forgot = stateless.invoke(
    {"messages": [{"role": "user", "content": "What is my name?"}]}
)
print("no checkpointer:", forgot["messages"][-1].text)

# 2. With a checkpointer, the thread_id ties calls together.
checkpointer = InMemorySaver()
agent = create_agent(model=model, checkpointer=checkpointer)
thread1 = {"configurable": {"thread_id": "1"}}
thread2 = {"configurable": {"thread_id": "2"}}

agent.invoke(
    {"messages": [{"role": "user", "content": "My name is Bob."}]}, thread1
)
same = agent.invoke(
    {"messages": [{"role": "user", "content": "What is my name?"}]}, thread1
)
other = agent.invoke(
    {"messages": [{"role": "user", "content": "What is my name?"}]}, thread2
)

print("same thread:", same["messages"][-1].text)
print("other thread:", other["messages"][-1].text)
snapshot = agent.get_state(thread1)
print("messages in thread 1:", len(snapshot.values["messages"]))
print("next step:", snapshot.next)

assert "bob" not in forgot["messages"][-1].text.lower()
assert "bob" in same["messages"][-1].text.lower()
assert "bob" not in other["messages"][-1].text.lower()
assert len(snapshot.values["messages"]) == 4
```

</details>

---

## 3. Long-term memory

Long-term memory is scoped to a **namespace**, and it survives across threads.

| | Checkpointer | Store |
| --- | --- | --- |
| Scoped to | a thread | a namespace |
| Survives a new thread | no | yes |
| Keyed by | `thread_id` | `namespace` + `key` |

`01_long_term.py` — focus on reading and writing notes through `runtime.store`:

```python
@tool
def save_note(note: str, runtime: ToolRuntime[UserContext]) -> str:
    """Save a note about the user for later conversations."""
    namespace = ("users", runtime.context.user_id)
    runtime.store.put(namespace, note[:40], {"note": note})
    return f"Saved: {note}"

@tool
def read_notes(runtime: ToolRuntime[UserContext]) -> str:
    """Read every note saved for this user."""
    items = runtime.store.search(("users", runtime.context.user_id))
    return "\n".join(item.value["note"] for item in items) or "No notes saved yet."
```

Expected output (`uv run 01_long_term.py`, final wording varies, full script below):

```text
save reply: Saved! I've noted that you're allergic to peanuts, so I'll keep that in mind when suggesting recipes
new thread, same user: Here's what I have saved about you:

**Allergies:** You're allergic to peanuts.

That's the only note on file so far — e
bob notes: ['User is allergic to peanuts.']
alice notes: 0
```

What to notice:

- A store is a key-value store organised by namespace; a namespace is a tuple like `("users", "bob")`.
- Two details that cost a run each: `put(namespace, key, value)` takes three arguments, and the value is a **mapping**, not a string — a plain string raises `ValueError` because the store tries to read it as a mapping.
- **The context is a keyword argument to `invoke`, not a key in the config.** Putting it in the config gives you `runtime.context` as `None`.
- The `user_id` comes from `context=UserContext("bob")` set by your application, via the `ToolRuntime[UserContext]` injection — not from a model-controlled tool argument.
- A different thread, the same user: the note was still there. `alice` has no notes because the namespace keeps her stored notes apart from Bob's.

<details>
<summary>Full runnable script: <code>01_long_term.py</code></summary>

```python
import os
from dataclasses import dataclass

from dotenv import load_dotenv
from langchain.agents import create_agent
from langchain.tools import ToolRuntime, tool
from langchain_openai import ChatOpenAI
from langgraph.store.memory import InMemoryStore

load_dotenv()

model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)


@dataclass
class UserContext:
    user_id: str


@tool
def save_note(note: str, runtime: ToolRuntime[UserContext]) -> str:
    """Save a note about the user for later conversations."""
    namespace = ("users", runtime.context.user_id)
    runtime.store.put(namespace, note[:40], {"note": note})
    return f"Saved: {note}"


@tool
def read_notes(runtime: ToolRuntime[UserContext]) -> str:
    """Read every note saved for this user."""
    items = runtime.store.search(("users", runtime.context.user_id))
    return "\n".join(item.value["note"] for item in items) or "No notes saved yet."


store = InMemoryStore()
agent = create_agent(
    model=model,
    tools=[save_note, read_notes],
    store=store,
    context_schema=UserContext,
    system_prompt="Save what the user tells you, and read notes when asked.",
)
save_input = {"messages": [{"role": "user", "content": "Use save_note to remember I am allergic to peanuts."}]}
read_input = {"messages": [{"role": "user", "content": "Use read_notes to tell me what you know about me."}]}
saved = agent.invoke(save_input, {"configurable": {"thread_id": "1"}}, context=UserContext("bob"))
recalled = agent.invoke(read_input, {"configurable": {"thread_id": "2"}}, context=UserContext("bob"))

print("save reply:", saved["messages"][-1].text[:100])
print("new thread, same user:", recalled["messages"][-1].text[:120])
bob_items = store.search(("users", "bob"))
print("bob notes:", [item.value["note"] for item in bob_items])
print("alice notes:", len(store.search(("users", "alice"))))
assert len(bob_items) == 1
assert len(store.search(("users", "alice"))) == 0
assert "peanut" in recalled["messages"][-1].text.lower()
```

</details>

---

## 4. Trimming

Rather than hiding the policy inside a helper, this lesson does the trimming by hand — the mechanism is four lines, and knowing it means you can write your own policy. (`langchain-core` also ships a `trim_messages` helper; writing the policy yourself shows exactly what it does.)

`02_trimming.py` — focus on the `trim` policy:

```python
def trim(messages: list, keep_last: int = 4, keep_system: bool = True) -> list:
    """Keep the system message and the last few messages."""
    system = [m for m in messages if isinstance(m, SystemMessage)]
    rest = [m for m in messages if not isinstance(m, SystemMessage)]
    if keep_system and system:
        return system + rest[-keep_last:]
    return rest[-keep_last:]
```

Expected output (`uv run 02_trimming.py`, no API key needed, deterministic, full script below):

```text
before: 13 after: 5
system   You are a helpful assistant.
human    Question 4
ai       Answer 4
human    Question 5
ai       Answer 5
no system: 4 ['Question 4', 'Answer 4', 'Question 5', 'Answer 5']
keep_last=2: ['You are a helpful assistant.', 'Question 5', 'Answer 5']
```

What to notice:

- A long conversation does two things: it costs tokens, and the model gets distracted by the old turns.
- `trim` keeps the system message first, then the last `keep_last` messages (here, the system message plus Questions/Answers 4 and 5).
- Drop the system message (`keep_system=False`) and the model forgets its instructions. Keep it, always, unless you are deliberately resetting.
- The name the user gave in turn 1 is gone. **Trimming is a policy decision with a real cost, not a free win.**
- In a plain chain, trim before the prompt:

  ```text
  history | trim | prompt | model
  ```

- In an agent, use middleware instead — it runs around the model call. `ContextEditingMiddleware` prunes old **tool results** (today `ClearToolUsesEdit` is the only strategy it supports), and `SummarizationMiddleware` goes further: it *summarises* the old turns instead of dropping them, which keeps the information at a fraction of the tokens.

<details>
<summary>Full runnable script: <code>02_trimming.py</code></summary>

```python
from langchain_core.messages import AIMessage, HumanMessage, SystemMessage


def trim(messages: list, keep_last: int = 4, keep_system: bool = True) -> list:
    """Keep the system message and the last few messages."""
    system = [m for m in messages if isinstance(m, SystemMessage)]
    rest = [m for m in messages if not isinstance(m, SystemMessage)]
    if keep_system and system:
        return system + rest[-keep_last:]
    return rest[-keep_last:]


history = [SystemMessage(content="You are a helpful assistant.")]
for index in range(6):
    history.append(HumanMessage(content=f"Question {index}"))
    history.append(AIMessage(content=f"Answer {index}"))

trimmed = trim(history, keep_last=4)
print("before:", len(history), "after:", len(trimmed))
for message in trimmed:
    print(f"{message.type:8} {message.content}")
assert len(history) == 13
assert len(trimmed) == 5
assert isinstance(trimmed[0], SystemMessage)
assert [m.content for m in trimmed[1:]] == [
    "Question 4",
    "Answer 4",
    "Question 5",
    "Answer 5",
]

no_system = trim(history, keep_last=4, keep_system=False)
print("no system:", len(no_system), [m.content for m in no_system])
assert len(no_system) == 4
assert all(not isinstance(m, SystemMessage) for m in no_system)

tiny = trim(history, keep_last=2)
print("keep_last=2:", [m.content for m in tiny])
assert [m.content for m in tiny] == [
    "You are a helpful assistant.",
    "Question 5",
    "Answer 5",
]
```

</details>

---

## 5. What to take away

- **A checkpointer is scoped to a thread.** Same agent, different `thread_id`, no memory.
- **A store is scoped to a namespace** and survives across threads.
- **The context is a keyword argument** to `invoke`: `agent.invoke(input, config, context=...)`.
- **`store.put(namespace, key, value)`** takes three arguments, and the value is a mapping.
- **Trimming the policy by hand is four lines** (and `trim_messages` is available in `langchain-core`): pick a policy deliberately, and remember trimming loses information — summarising loses less.

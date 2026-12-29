---
title: "LangChain: Prompts"
description: "Turning variables into messages - templates, partials, few-shot examples and conversation history"
date: 2026-12-29
sidebar:
  order: 5
---

# LangChain: Prompts

> **Audience:** Anyone who has written a prompt with a `{placeholder}` in it and been surprised by what came out.

Part of the [LangChain course](/langchain/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output shown above it.

Prompts are simple enough that there is not much to get wrong — but the details are the details. This tutorial covers `ChatPromptTemplate`, fixing variables with `.partial()`, few-shot examples as messages, and `MessagesPlaceholder` for conversation history.

---

## Table of Contents

1. [Setup](#1-setup)
2. [A prompt is a template](#2-a-prompt-is-a-template)
3. [Fixing variables ahead of time](#3-fixing-variables-ahead-of-time)
4. [Few-shot prompting](#4-few-shot-prompting)
5. [Conversation history](#5-conversation-history)
6. [What to take away](#6-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.10 or newer
- [uv](https://docs.astral.sh/uv/) (or pip/venv — the imports are the same)
- No API key or model endpoint is needed for this lesson: every script builds and renders prompts locally and makes no model calls

### Install dependencies

```bash
uv init langchain-prompts-demo
cd langchain-prompts-demo
uv add langchain-core
```

### `.env` template (not needed here)

No script in this lesson reads `.env`. When you continue to lessons that call a model, create one in the project root and replace the values with your provider's details:

```bash
LAB_LLM_BASE_URL=https://api.minimax.io/v1
LAB_LLM_API_KEY=your-key-here
LAB_LLM_MODEL=MiniMax-M3.1-Flash
```

:::caution
Never commit `.env` to git — add it to `.gitignore` and keep your real key out of code and tutorials.
:::

The shared `ChatOpenAI` setup is not needed here; it is shown in the [Models and providers lesson](/langchain/01-models/) and used in later lessons.

:::note
These scripts make no model calls, so their output is deterministic. In lessons that do call a model, wording can vary between runs. Focus snippets below assume the imports and helpers shown in each corresponding full script.
:::

---

## 2. A prompt is a template

`ChatPromptTemplate` knows its variables up front and turns a dict into messages.

`01_chat_prompt_template.py` — focus on building a template and rendering its messages:

```python
prompt = ChatPromptTemplate.from_messages(
    [
        ("system", "You are a {role}."),
        ("human", "{question}"),
    ]
)
value = prompt.invoke({"role": "geologist", "question": "Name one mineral."})
for message in value.to_messages():
    print(message.type, message.content)
```

Expected output (`uv run 01_chat_prompt_template.py`, no API key needed, full script below):

```text
type: ChatPromptTemplate
variables: ['question', 'role']
invoke type: ChatPromptValue
messages:
  system   'You are a geologist.'
  human    'Name one mineral.'
reused: Name one mineral.
reused: Name one fossil.
missing variable -> KeyError: Input to ChatPromptTemplate is missing variables {'question'}.  Expected: ['question', 'role'] Received: ['role']
```

What to notice:

- **The template knows its variables up front.** That `input_variables` list is worth checking before you call, because it is the cheapest error you can catch.
- **Invoking it gives you a `ChatPromptValue`, not a list of messages.** Get at the messages with `.to_messages()`.
- **A missing variable is an error, not an empty string.** The `KeyError` message is thorough, and even tells you the escape hatch: if you meant a literal `{question}` in the text rather than a variable, write `{{question}}`.
- **A template is reusable.** The same prompt can be invoked with different variable values.

<details>
<summary>Full runnable script: <code>01_chat_prompt_template.py</code></summary>

```python
from langchain_core.prompts import ChatPromptTemplate

prompt = ChatPromptTemplate.from_messages(
    [
        ("system", "You are a {role}."),
        ("human", "{question}"),
    ]
)
print("type:", type(prompt).__name__)
print("variables:", sorted(prompt.input_variables))
assert sorted(prompt.input_variables) == ["question", "role"]

value = prompt.invoke({"role": "geologist", "question": "Name one mineral."})
print("invoke type:", type(value).__name__)
assert type(value).__name__ == "ChatPromptValue"

print("messages:")
for message in value.to_messages():
    print(f"  {message.type:8} {message.content!r}")
assert [message.type for message in value.to_messages()] == ["system", "human"]

for question in ["Name one mineral.", "Name one fossil."]:
    result = prompt.invoke({"role": "geologist", "question": question})
    print("reused:", result.to_messages()[-1].content)

try:
    prompt.invoke({"role": "geologist"})
except KeyError as error:
    print("missing variable -> KeyError:", error.args[0].splitlines()[0])
    assert "question" in str(error)
```

</details>

---

## 3. Fixing variables ahead of time

`.partial()` bakes in a value. The fixed variable is gone from the list of things you must pass.

`02_partial.py` — focus on removing a variable from the template:

```python
prompt = ChatPromptTemplate.from_messages(
    [
        ("system", "You are a {role}."),
        ("human", "{question}"),
    ]
)
specialised = prompt.partial(role="geologist")
print(sorted(specialised.input_variables))  # ['question']
print(specialised.invoke({"question": "Name one mineral."}).to_messages()[0].content)
```

Expected output (`uv run 02_partial.py`, no API key needed, full script below):

```text
after partial variables: ['question']
  system   'You are a geologist.'
  human    'Name one mineral.'
one partial variables: ['question']
rendered: Answer in one word style. Question: Name one mineral.
multi partial variables: []
rendered: Answer in one word style. Question: Name one mineral.
```

What to notice:

- **`.partial()` returns a new `ChatPromptTemplate`** with the fixed variable removed from `input_variables`.
- **It works for both message templates and single-string templates** (`from_template`).
- **You can partial several variables at once.** With no variables left, you can invoke the template with an empty dict.
- **The original template is unchanged** — keep it around if you need the unspecialised version.

<details>
<summary>Full runnable script: <code>02_partial.py</code></summary>

```python
from langchain_core.prompts import ChatPromptTemplate

prompt = ChatPromptTemplate.from_messages(
    [
        ("system", "You are a {role}."),
        ("human", "{question}"),
    ]
)

specialised = prompt.partial(role="geologist")
print("after partial variables:", sorted(specialised.input_variables))
assert sorted(specialised.input_variables) == ["question"]

value = specialised.invoke({"question": "Name one mineral."})
for message in value.to_messages():
    print(f"  {message.type:8} {message.content!r}")
assert value.to_messages()[0].content == "You are a geologist."

template = ChatPromptTemplate.from_template(
    "Answer in {style} style. Question: {question}"
)
fixed = template.partial(style="one word")
print("one partial variables:", sorted(fixed.input_variables))
print("rendered:", fixed.invoke({"question": "Name one mineral."}).to_messages()[0].content)
assert sorted(fixed.input_variables) == ["question"]

multi = template.partial(style="one word", question="Name one mineral.")
print("multi partial variables:", sorted(multi.input_variables))
print("rendered:", multi.invoke({}).to_messages()[0].content)
assert multi.input_variables == []
```

</details>

---

## 4. Few-shot prompting

The simplest form of few-shot is just more messages in the same list. The examples are just messages. The model copies the pattern — that is the whole mechanism.

`03_few_shot.py` — focus on examples as ordinary messages:

```python
prompt = ChatPromptTemplate.from_messages(
    [
        ("system", "Classify the ticket. Answer with one word."),
        ("user", "My laptop will not boot."),
        ("assistant", "Incident"),
        ("user", "{ticket}"),
    ]
)
print(sorted(prompt.input_variables))  # ['ticket']
value = prompt.invoke({"ticket": "Please install Docker Desktop"})
print([message.type for message in value.to_messages()])
```

Expected output (`uv run 03_few_shot.py`, no API key needed, full script below):

```text
transcript variables: ['ticket']
transcript system: Classify the ticket.
Human: Ticket: My laptop will not boot
Category: Incident

Human: Ticket: I need access to the Finance app
Category: Service Request

role-aware variables: ['ticket']
  system   'Classify the ticket. Answer with one word.'
  human    'Ticket: My laptop will not boot'
  ai       'Incident'
  human    'Ticket: I need access to the Finance app'
  ai       'Service Request'
  human    'Ticket: Please install Docker Desktop\nCategory:'
```

What to notice:

- **The examples are just more messages in the same list.** Each `("user", ...)` / `("assistant", ...)` pair becomes a real `human` / `ai` message in the rendered prompt.
- **Building examples as a rendered string loses the roles.** Look at the rendered system message in the transcript version: `ChatPromptTemplate.from_template` renders each example as a message with a role, and joining the rendered text carries `Human:` along as literal text. It works, but it is not what you meant.
- **Building the messages properly keeps the roles intact.** The second prompt in the script produces a real conversation rather than a transcript of one.
- **The trade-off:** every example costs tokens on every single call. Few-shot buys accuracy with context, and context costs money.

<details>
<summary>Full runnable script: <code>03_few_shot.py</code></summary>

```python
from langchain_core.prompts import ChatPromptTemplate

examples = [
    {"ticket": "My laptop will not boot", "category": "Incident"},
    {"ticket": "I need access to the Finance app", "category": "Service Request"},
]

example_prompt = ChatPromptTemplate.from_template("Ticket: {ticket}\nCategory: {category}")
few_shot = ChatPromptTemplate.from_messages(
    [
        ("system", "Classify the ticket.\n{examples}"),
        ("human", "Ticket: {ticket}\nCategory:"),
    ]
).partial(
    examples="\n\n".join(example_prompt.format(**example) for example in examples)
)
print("transcript variables:", sorted(few_shot.input_variables))
rendered = few_shot.invoke({"ticket": "Please install Docker Desktop"})
print("transcript system:", rendered.to_messages()[0].content)

messages = [("system", "Classify the ticket. Answer with one word.")]
for example in examples:
    messages.append(("user", f"Ticket: {example['ticket']}"))
    messages.append(("assistant", example["category"]))
messages.append(("human", "Ticket: {ticket}\nCategory:"))
proper = ChatPromptTemplate.from_messages(messages)
print("\nrole-aware variables:", sorted(proper.input_variables))
rendered = proper.invoke({"ticket": "Please install Docker Desktop"})
for message in rendered.to_messages():
    print(f"  {message.type:8} {message.content!r}")
assert [message.type for message in rendered.to_messages()] == [
    "system", "human", "ai", "human", "ai", "human"
]
```

</details>

---

## 5. Conversation history

A `MessagesPlaceholder` is a slot in the prompt that holds messages rather than text. `history` is a variable too, but it holds messages.

`04_chat_history.py` — focus on adding a slot for conversation history:

```python
prompt = ChatPromptTemplate.from_messages(
    [
        ("system", "You are a helpful assistant."),
        MessagesPlaceholder("history"),
        ("human", "{question}"),
    ]
)
history = [
    HumanMessage(content="My name is Bob."),
    AIMessage(content="Hi Bob, nice to meet you."),
]
value = prompt.invoke({"history": history, "question": "What did I say my name was?"})
print(len(value.to_messages()))  # 4
```

Expected output (`uv run 04_chat_history.py`, no API key needed, full script below):

```text
variables: ['history', 'question']
full prompt messages: 6
  system   'You are a helpful assistant.'
  human    'My name is Bob.'
  ai       'Hi Bob, nice to meet you.'
  human    'I work on the payments team.'
  ai       'Noted - payments team.'
  human    'What did I say my name was?'
trimmed messages: 4
  system   'You are a helpful assistant.'
  human    'I work on the payments team.'
  ai       'Noted - payments team.'
  human    'What did I say my name was?'
optional messages: 2
```

What to notice:

- **`history` is a variable too, but it holds messages, not text.** `input_variables` lists both `history` and `question`.
- **The slot is filled in order** between the system message and the current human message.
- **Trimming a history is just list slicing.** The history is a list, so `history[-2:]` drops the first messages — here the name is gone. Trimming is a policy decision with a real cost, not a free win, and the prompt does not trim it for you. The [memory lesson](/langchain/14-memory-and-context/) covers context management.
- **The placeholder can be optional.** With `optional=True`, you can leave the history out entirely and only the system and human messages are rendered.

<details>
<summary>Full runnable script: <code>04_chat_history.py</code></summary>

```python
from langchain_core.messages import AIMessage, HumanMessage
from langchain_core.prompts import ChatPromptTemplate, MessagesPlaceholder

prompt = ChatPromptTemplate.from_messages(
    [
        ("system", "You are a helpful assistant."),
        MessagesPlaceholder("history"),
        ("human", "{question}"),
    ]
)
print("variables:", sorted(prompt.input_variables))
assert sorted(prompt.input_variables) == ["history", "question"]

history = [
    HumanMessage(content="My name is Bob."),
    AIMessage(content="Hi Bob, nice to meet you."),
    HumanMessage(content="I work on the payments team."),
    AIMessage(content="Noted - payments team."),
]
value = prompt.invoke({"history": history, "question": "What did I say my name was?"})
print("full prompt messages:", len(value.to_messages()))
for message in value.to_messages():
    print(f"  {message.type:8} {message.content!r}")
assert len(value.to_messages()) == 6

trimmed = history[-2:]
value = prompt.invoke({"history": trimmed, "question": "What did I say my name was?"})
print("trimmed messages:", len(value.to_messages()))
for message in value.to_messages():
    print(f"  {message.type:8} {message.content!r}")
assert len(value.to_messages()) == 4

optional = ChatPromptTemplate.from_messages(
    [
        ("system", "You are a helpful assistant."),
        MessagesPlaceholder("history", optional=True),
        ("human", "{question}"),
    ]
)
value = optional.invoke({"question": "Hello"})
print("optional messages:", len(value.to_messages()))
assert len(value.to_messages()) == 2
```

</details>

---

## 6. What to take away

- **A prompt knows its variables.** Check `input_variables` before you call.
- **`invoke` gives a `ChatPromptValue`.** Use `.to_messages()`.
- **`.partial()` removes variables** from the list you have to pass.
- **Few-shot examples are messages,** and building them as real messages with real roles beats pasting rendered text.
- **A history is a list,** so trimming it is list slicing — the prompt does not trim it for you.

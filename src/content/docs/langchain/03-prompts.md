---
title: "LangChain: Prompts"
description: Turning variables into messages - templates, partials, few-shot examples and conversation history
date: 2026-12-02
sidebar:
  order: 5
---

# LangChain: Prompts

> **Audience:** Anyone who has written a prompt with a `{placeholder}` in it and been surprised by what came out.

Four scripts in `course/03_prompts/`. Prompts are simple enough that there is not much to get wrong - but the details are the details.

---

## Table of Contents

1. [A prompt is a template](#1-a-prompt-is-a-template)
2. [Fixing variables ahead of time](#2-fixing-variables-ahead-of-time)
3. [Few-shot prompting](#3-few-shot-prompting)
4. [Conversation history](#4-conversation-history)

---

## 1. A prompt is a template

```python
from langchain_core.prompts import ChatPromptTemplate

prompt = ChatPromptTemplate.from_messages(
    [
        ("system", "You are a {role}."),
        ("human", "{question}"),
    ]
)
```

```
  type      -> ChatPromptTemplate
  variables -> ['question', 'role']
```

The template knows its variables up front. That list is worth checking before you call, because it is the cheapest error you can catch.

Invoking it gives you a `ChatPromptValue`:

```python
value = prompt.invoke({"role": "geologist", "question": "Name one mineral."})
print(type(value).__name__)
```

```
  type -> ChatPromptValue
```

A `ChatPromptValue`, not a list of messages. Get at the messages with `.to_messages()`:

```
   system     'You are a geologist.'
   human      'Name one mineral.'
```

A template is reusable, and the same template gives you different prompts:

```
  Name one mineral.
  Name one fossil.
```

### A missing variable is an error, not an empty string

```python
prompt.invoke({"role": "geologist"})
```

```
   KeyError -> "Input to ChatPromptTemplate is missing variables {'question'}.  Expected: ['question', 'role'] Received: ['role']"
```

The message is thorough, and it even tells you the escape hatch: if you meant a literal `{question}` in the text rather than a variable, write `{{question}}`.

---

## 2. Fixing variables ahead of time

`.partial()` bakes in a value:

```python
specialised = prompt.partial(role="geologist")
print(sorted(specialised.input_variables))
```

```
  type      -> ChatPromptTemplate
  variables -> ['question']
```

The fixed variable is gone from the list of things you must pass.

```
   system     'You are a geologist.'
   human      'Name one mineral.'
```

It works on a message template too:

```python
template = ChatPromptTemplate.from_template(
    "Answer in {style} style. Question: {question}"
)
fixed = template.partial(style="one word")
```

```
  variables -> ['question']
   Answer in one word style. Question: Name one mineral.
```

And you can fix several at once:

```python
multi = template.partial(style="one word", question="Name one mineral.")
print(sorted(multi.input_variables))
```

```
  variables -> []
   Answer in one word style. Question: Name one mineral.
```

With no variables left, you can invoke it with an empty dict.

---

## 3. Few-shot prompting

The simplest form of few-shot is just more messages in the same list:

```python
prompt = ChatPromptTemplate.from_messages(
    [
        ("system", "Classify the ticket. Answer with one word."),
        ("user", "My laptop will not boot."),
        ("assistant", "Incident"),
        ("user", "I need access to the Finance app."),
        ("assistant", "Service Request"),
        ("user", "{ticket}"),
    ]
)
```

```
  variables -> ['ticket']
```

The examples are just messages. The model copies the pattern - that is the whole mechanism.

When you want to build the examples from data, use a template to render each one and join them:

```python
example_prompt = ChatPromptTemplate.from_template(
    "Ticket: {ticket}\nCategory: {category}"
)

few_shot = ChatPromptTemplate.from_messages(
    [
        ("system", "Classify the ticket.\n{examples}"),
        ("human", "Ticket: {ticket}\nCategory:"),
    ]
).partial(
    examples="\n\n".join(example_prompt.format(**example) for example in examples)
)
```

The rendered system message:

```
   system     'Classify the ticket.\nHuman: Ticket: My laptop will not boot\nCategory: Incident\n\nHuman: Ticket: I need access to the Finance application\nCategory: Service Request\n\nHuman: Ticket: I need to upgrade the production database\nCategory: Change Request'
   human      'Ticket: Please install Docker Desktop\nCategory:'
```

Notice the `Human:` prefixes - `ChatPromptTemplate.from_template` renders each example as a message with a role, and joining the rendered text carries those roles along as literal text. It works, but it is not what you meant.

The cleaner way is to build the example messages properly:

```python
examples = [
    {"ticket": "My laptop will not boot", "category": "Incident"},
    {"ticket": "I need access to the Finance application", "category": "Service Request"},
]

example_messages = []
for example in examples:
    example_messages.append(("user", f"Ticket: {example['ticket']}"))
    example_messages.append(("assistant", example["category"]))

few_shot = ChatPromptTemplate.from_messages(
    [("system", "Classify the ticket. Answer with one word.")]
    + example_messages
    + [("human", "Ticket: {ticket}\nCategory:")]
)
```

Now the examples are real messages with real roles, and the model sees a conversation rather than a transcript of one.

**The trade-off:** every example costs tokens on every single call. Few-shot buys accuracy with context, and context costs money.

---

## 4. Conversation history

A `MessagesPlaceholder` is a slot in the prompt that holds messages rather than text:

```python
from langchain_core.prompts import MessagesPlaceholder

prompt = ChatPromptTemplate.from_messages(
    [
        ("system", "You are a helpful assistant."),
        MessagesPlaceholder("history"),
        ("human", "{question}"),
    ]
)
```

```
  variables -> ['history', 'question']
```

`history` is a variable too, but it holds messages:

```python
history = [
    HumanMessage(content="My name is Bob."),
    AIMessage(content="Hi Bob, nice to meet you."),
    HumanMessage(content="I work on the payments team."),
    AIMessage(content="Noted - payments team."),
]

value = prompt.invoke({"history": history, "question": "What did I say my name was?"})
```

```
   system     'You are a helpful assistant.'
   human      'My name is Bob.'
   ai         'Hi Bob, nice to meet you.'
   human      'I work on the payments team.'
   ai         'Noted - payments team.'
   human      'What did I say my name was?'
```

### Trimming a history is just list slicing

The history is a list, so trimming it is ordinary Python:

```python
trimmed = history[-2:]
```

```
  messages in the rendered prompt -> 4
   system     'You are a helpful assistant.'
   human      'I work on the payments team.'
   ai         'Noted - payments team.'
   human      'What did I say my name was?'
```

The name is gone. Trimming is a policy decision with a real cost, not a free win - and there is no `TrimMessages` in langchain-core 1.8.5, so writing that policy is on you. The [memory lesson](/langchain/14-memory-and-context/) does it by hand.

### The placeholder can be optional

```python
optional = ChatPromptTemplate.from_messages(
    [
        ("system", "You are a helpful assistant."),
        MessagesPlaceholder("history", optional=True),
        ("human", "{question}"),
    ]
)
```

```
  messages -> 2
   system     'You are a helpful assistant.'
   human      'Hello'
```

With `optional=True`, you can leave the history out entirely.

---

## What to take away

- **A prompt knows its variables.** Check `input_variables` before you call.
- **`invoke` gives a `ChatPromptValue`.** Use `.to_messages()`.
- **`.partial()` removes variables** from the list you have to pass.
- **Few-shot examples are messages**, and building them as real messages with real roles beats pasting rendered text.
- **A history is a list**, so trimming it is list slicing - and there is no built-in trimmer in this version.

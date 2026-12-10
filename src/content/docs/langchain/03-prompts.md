---
title: "LangChain: Prompts"
description: Turning variables into messages - templates, partials, few-shot examples and conversation history
date: 2026-12-02
sidebar:
  order: 5
---

# LangChain: Prompts

> **Audience:** Anyone who has written a prompt with a `{placeholder}` in it and been surprised by what came out.

Part of the [LangChain course](/langchain/00-course-map/). Four scripts in `course/03_prompts/`. **Every lesson below shows the whole script**, so you can copy one block into a file and run it - the command is printed above it.

Prompts are simple enough that there is not much to get wrong - but the details are the details.

---

## Table of Contents

1. [A prompt is a template](#1-a-prompt-is-a-template)
2. [Fixing variables ahead of time](#2-fixing-variables-ahead-of-time)
3. [Few-shot prompting](#3-few-shot-prompting)
4. [Conversation history](#4-conversation-history)

---

## 1. A prompt is a template

The script - `course/03_prompts/00_chat_prompt_template.py`:

```bash
uv run python course/03_prompts/00_chat_prompt_template.py
```

```python
"""ChatPromptTemplate: turning variables into a prompt value.

    uv run python course/03_prompts/00_chat_prompt_template.py
"""

from __future__ import annotations

from langchain_core.prompts import ChatPromptTemplate


def main() -> None:
    # --- 1. build a prompt ---------------------------------------------------
    print("== 1. build a prompt ==")
    prompt = ChatPromptTemplate.from_messages(
        [
            ("system", "You are a {role}."),
            ("human", "{question}"),
        ]
    )
    print("  type      ->", type(prompt).__name__)
    print("  variables ->", sorted(prompt.input_variables))

    # --- 2. invoke it --------------------------------------------------------
    print("\n== 2. invoke it ==")
    value = prompt.invoke({"role": "geologist", "question": "Name one mineral."})
    print("  type ->", type(value).__name__)
    print("  (a ChatPromptValue, not a list of messages)")

    # --- 3. get at the messages ----------------------------------------------
    print("\n== 3. get at the messages ==")
    for message in value.to_messages():
        print(f"   {message.type:10} {message.content!r}")

    # --- 4. a template is reusable -------------------------------------------
    print("\n== 4. a template is reusable ==")
    for question in ["Name one mineral.", "Name one fossil."]:
        result = prompt.invoke({"role": "geologist", "question": question})
        print("  ", result.to_messages()[-1].content)

    # --- 5. a missing variable is an error -----------------------------------
    print("\n== 5. a missing variable is an error ==")
    try:
        prompt.invoke({"role": "geologist"})
    except KeyError as error:
        print("   KeyError ->", error)
        print("   The template lists its variables up front, so you can check")
        print("   before you call: sorted(prompt.input_variables)")


if __name__ == "__main__":
    main()
```

```
== 1. build a prompt ==
  type      -> ChatPromptTemplate
  variables -> ['question', 'role']

== 2. invoke it ==
  type -> ChatPromptValue
  (a ChatPromptValue, not a list of messages)

== 3. get at the messages ==
   system     'You are a geologist.'
   human      'Name one mineral.'

== 4. a template is reusable ==
   Name one mineral.
   Name one fossil.

== 5. a missing variable is an error ==
   KeyError -> "Input to ChatPromptTemplate is missing variables {'question'}.  Expected: ['question', 'role'] Received: ['role']\nNote: if you intended {question} to be part of the string and not a variable, please escape it with double curly braces like: '{{question}}'.\nFor troubleshooting, visit: https://docs.langchain.com/oss/python/langchain/errors/INVALID_PROMPT_INPUT "
   The template lists its variables up front, so you can check
   before you call: sorted(prompt.input_variables)
```

The template knows its variables up front. That list is worth checking before you call, because it is the cheapest error you can catch.

Invoking it gives you a `ChatPromptValue`, not a list of messages. Get at the messages with `.to_messages()`.

### A missing variable is an error, not an empty string

The message is thorough, and it even tells you the escape hatch: if you meant a literal `{question}` in the text rather than a variable, write `{{question}}`.

---

## 2. Fixing variables ahead of time

`.partial()` bakes in a value. The fixed variable is gone from the list of things you must pass.

The script - `course/03_prompts/01_partial.py`:

```bash
uv run python course/03_prompts/01_partial.py
```

```python
"""Fixing one variable ahead of time with .partial().

    uv run python course/03_prompts/01_partial.py
"""

from __future__ import annotations

from langchain_core.prompts import ChatPromptTemplate


def main() -> None:
    prompt = ChatPromptTemplate.from_messages(
        [
            ("system", "You are a {role}."),
            ("human", "{question}"),
        ]
    )

    # --- 1. what .partial() does ---------------------------------------------
    print("== 1. what .partial() does ==")
    specialised = prompt.partial(role="geologist")
    print("  type      ->", type(specialised).__name__)
    print("  variables ->", sorted(specialised.input_variables))
    print("  The fixed variable is gone from the list of things you must pass.")

    # --- 2. use it -----------------------------------------------------------
    print("\n== 2. use it ==")
    value = specialised.invoke({"question": "Name one mineral."})
    for message in value.to_messages():
        print(f"   {message.type:10} {message.content!r}")

    # --- 3. partial on a message template ------------------------------------
    print("\n== 3. partial on a message template ==")
    template = ChatPromptTemplate.from_template(
        "Answer in {style} style. Question: {question}"
    )
    fixed = template.partial(style="one word")
    print("  variables ->", sorted(fixed.input_variables))
    print("  ", fixed.invoke({"question": "Name one mineral."}).to_messages()[0].content)

    # --- 4. partial several variables at once -------------------------------
    print("\n== 4. partial several variables at once ==")
    multi = template.partial(style="one word", question="Name one mineral.")
    print("  variables ->", sorted(multi.input_variables))
    print("  ", multi.invoke({}).to_messages()[0].content)


if __name__ == "__main__":
    main()
```

```
== 1. what .partial() does ==
  type      -> ChatPromptTemplate
  variables -> ['question']
  The fixed variable is gone from the list of things you must pass.

== 2. use it ==
   system     'You are a geologist.'
   human      'Name one mineral.'

== 3. partial on a message template ==
  variables -> ['question']
   Answer in one word style. Question: Name one mineral.

== 4. partial several variables at once ==
  variables -> []
   Answer in one word style. Question: Name one mineral.
```

With no variables left, you can invoke it with an empty dict.

---

## 3. Few-shot prompting

The simplest form of few-shot is just more messages in the same list. The examples are just messages. The model copies the pattern - that is the whole mechanism.

The script - `course/03_prompts/02_few_shot.py`:

```bash
uv run python course/03_prompts/02_few_shot.py
```

```python
"""Few-shot prompting: showing the model examples instead of describing them.

    uv run python course/03_prompts/02_few_shot.py
"""

from __future__ import annotations

from langchain_core.prompts import ChatPromptTemplate


def main() -> None:
    # --- 1. examples as plain messages ---------------------------------------
    print("== 1. examples as plain messages ==")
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
    value = prompt.invoke({"ticket": "Please install Docker Desktop on my laptop"})
    print("  variables ->", sorted(prompt.input_variables))
    print("  the examples are just more messages in the same list")

    # --- 2. the examples are what the model copies --------------------------
    print("\n== 2. the examples are what the model copies ==")
    for message in value.to_messages():
        print(f"   {message.type:10} {message.content!r}")

    # --- 3. a template that builds the examples ------------------------------
    print("\n== 3. a template that builds the examples ==")
    examples = [
        {"ticket": "My laptop will not boot", "category": "Incident"},
        {"ticket": "I need access to the Finance application", "category": "Service Request"},
        {"ticket": "I need to upgrade the production database", "category": "Change Request"},
    ]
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
    print("  variables ->", sorted(few_shot.input_variables))
    rendered = few_shot.invoke({"ticket": "Please install Docker Desktop"})
    for message in rendered.to_messages():
        print(f"   {message.type:10} {message.content!r}")

    # --- 4. the same examples, as real messages ---------------------------------
    print("\n== 4. the same examples, as real messages ==")
    # Rendering each example with `from_template` and joining the text
    # carries the role prefix along as literal text - the model sees a
    # transcript, not a conversation. Building the messages properly is
    # the same work with the roles intact.
    example_messages = []
    for example in examples:
        example_messages.append(("user", f"Ticket: {example['ticket']}"))
        example_messages.append(("assistant", example["category"]))

    proper_few_shot = ChatPromptTemplate.from_messages(
        [("system", "Classify the ticket. Answer with one word.")]
        + example_messages
        + [("human", "Ticket: {ticket}\nCategory:")]
    )
    print("  variables ->", sorted(proper_few_shot.input_variables))
    rendered = proper_few_shot.invoke({"ticket": "Please install Docker Desktop"})
    for message in rendered.to_messages():
        print(f"   {message.type:10} {message.content!r}")

    # --- 5. the trade-off --------------------------------------------------------
    print("\n== 5. the trade-off ==")
    print("  Every example costs tokens on every single call.")
    print("  Few-shot buys accuracy with context - and context costs money.")


if __name__ == "__main__":
    main()
```

```
== 1. examples as plain messages ==
  variables -> ['ticket']
  the examples are just more messages in the same list

== 2. the examples are what the model copies ==
   system     'Classify the ticket. Answer with one word.'
   human      'My laptop will not boot.'
   ai         'Incident'
   human      'I need access to the Finance app.'
   ai         'Service Request'
   human      'Please install Docker Desktop on my laptop'

== 3. a template that builds the examples ==
  variables -> ['ticket']
   system     'Classify the ticket.\nHuman: Ticket: My laptop will not boot\nCategory: Incident\n\nHuman: Ticket: I need access to the Finance application\nCategory: Service Request\n\nHuman: Ticket: I need to upgrade the production database\nCategory: Change Request'
   human      'Ticket: Please install Docker Desktop\nCategory:'

== 4. the same examples, as real messages ==
  variables -> ['ticket']
   system     'Classify the ticket. Answer with one word.'
   human      'Ticket: My laptop will not boot'
   ai         'Incident'
   human      'Ticket: I need access to the Finance application'
   ai         'Service Request'
   human      'Ticket: I need to upgrade the production database'
   ai         'Change Request'
   human      'Ticket: Please install Docker Desktop\nCategory:'

== 5. the trade-off ==
  Every example costs tokens on every single call.
  Few-shot buys accuracy with context - and context costs money.
```

### The same examples, as real messages

Look at the rendered system message in section 3. Notice the `Human:` prefixes - `ChatPromptTemplate.from_template` renders each example as a message with a role, and joining the rendered text carries those roles along as literal text. It works, but it is not what you meant.

Section 4 builds the example messages properly instead, and the model sees a conversation rather than a transcript of one.

**The trade-off:** every example costs tokens on every single call. Few-shot buys accuracy with context, and context costs money.

---

## 4. Conversation history

A `MessagesPlaceholder` is a slot in the prompt that holds messages rather than text. `history` is a variable too, but it holds messages.

The script - `course/03_prompts/03_chat_history.py`:

```bash
uv run python course/03_prompts/03_chat_history.py
```

```python
"""Putting a conversation history into a prompt with MessagesPlaceholder.

    uv run python course/03_prompts/03_chat_history.py
"""

from __future__ import annotations

from langchain_core.messages import AIMessage, HumanMessage
from langchain_core.prompts import ChatPromptTemplate, MessagesPlaceholder


def main() -> None:
    # --- 1. a prompt with a slot for history ---------------------------------
    print("== 1. a prompt with a slot for history ==")
    prompt = ChatPromptTemplate.from_messages(
        [
            ("system", "You are a helpful assistant."),
            MessagesPlaceholder("history"),
            ("human", "{question}"),
        ]
    )
    print("  variables ->", sorted(prompt.input_variables))
    print("  history is a variable too, but it holds messages, not text")

    # --- 2. fill the slot ----------------------------------------------------
    print("\n== 2. fill the slot ==")
    history = [
        HumanMessage(content="My name is Bob."),
        AIMessage(content="Hi Bob, nice to meet you."),
        HumanMessage(content="I work on the payments team."),
        AIMessage(content="Noted - payments team."),
    ]
    value = prompt.invoke({"history": history, "question": "What did I say my name was?"})
    for message in value.to_messages():
        print(f"   {message.type:10} {message.content!r}")

    # --- 3. a history is a list, so you can trim it --------------------------
    print("\n== 3. a history is a list, so you can trim it ==")
    trimmed = history[-2:]
    value = prompt.invoke({"history": trimmed, "question": "What did I say my name was?"})
    print("  messages in the rendered prompt ->", len(value.to_messages()))
    for message in value.to_messages():
        print(f"   {message.type:10} {message.content!r}")
    print("  The name is gone. Trimming is a policy decision, not a free win.")

    # --- 4. the placeholder can also be optional -----------------------------
    print("\n== 4. the placeholder can also be optional ==")
    optional = ChatPromptTemplate.from_messages(
        [
            ("system", "You are a helpful assistant."),
            MessagesPlaceholder("history", optional=True),
            ("human", "{question}"),
        ]
    )
    value = optional.invoke({"question": "Hello"})
    print("  messages ->", len(value.to_messages()))
    for message in value.to_messages():
        print(f"   {message.type:10} {message.content!r}")


if __name__ == "__main__":
    main()
```

```
== 1. a prompt with a slot for history ==
  variables -> ['history', 'question']
  history is a variable too, but it holds messages, not text

== 2. fill the slot ==
   system     'You are a helpful assistant.'
   human      'My name is Bob.'
   ai         'Hi Bob, nice to meet you.'
   human      'I work on the payments team.'
   ai         'Noted - payments team.'
   human      'What did I say my name was?'

== 3. a history is a list, so you can trim it ==
  messages in the rendered prompt -> 4
   system     'You are a helpful assistant.'
   human      'I work on the payments team.'
   ai         'Noted - payments team.'
   human      'What did I say my name was?'
  The name is gone. Trimming is a policy decision, not a free win.

== 4. the placeholder can also be optional ==
  messages -> 2
   system     'You are a helpful assistant.'
   human      'Hello'
```

### Trimming a history is just list slicing

The history is a list, so trimming it is ordinary Python - `history[-2:]`.

The name is gone. Trimming is a policy decision with a real cost, not a free win - and there is no `TrimMessages` in langchain-core 1.8.5, so writing that policy is on you. The [memory lesson](/langchain/14-memory-and-context/) does it by hand.

### The placeholder can be optional

With `optional=True`, you can leave the history out entirely.

---

## What to take away

- **A prompt knows its variables.** Check `input_variables` before you call.
- **`invoke` gives a `ChatPromptValue`.** Use `.to_messages()`.
- **`.partial()` removes variables** from the list you have to pass.
- **Few-shot examples are messages,** and building them as real messages with real roles beats pasting rendered text.
- **A history is a list,** so trimming it is list slicing - and there is no built-in trimmer in this version.

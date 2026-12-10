---
title: "LangChain: Messages"
description: What actually travels between you and the model - the four message types, content blocks, and tool calls
date: 2026-12-02
sidebar:
  order: 4
---

# LangChain: Messages

> **Audience:** Anyone who has read a LangChain trace and wondered what the difference between `content` and `text` is.

Part of the [LangChain course](/langchain/00-course-map/). Three scripts in `course/02_messages/`. **Every lesson below shows the whole script**, so you can copy one block into a file and run it - the command is printed above it.

Messages are the part of LangChain that is easiest to get wrong, because the same attribute means different things depending on who wrote it.

---

## Table of Contents

1. [The four types](#1-the-four-types)
2. [Content as a string, content as blocks](#2-content-as-a-string-content-as-blocks)
3. [A tool call and its result](#3-a-tool-call-and-its-result)

---

## 1. The four types

The script - `course/02_messages/00_message_types.py`:

```bash
uv run python course/02_messages/00_message_types.py
```

```python
"""The four message types, and what each one carries.

    uv run python course/02_messages/00_message_types.py
"""

from __future__ import annotations

from langchain_core.messages import AIMessage, HumanMessage, SystemMessage, ToolMessage


def main() -> None:
    # --- 1. the four types ---------------------------------------------------
    print("== 1. the four types ==")
    messages = [
        SystemMessage(content="You are a terse assistant."),
        HumanMessage(content="Name one mineral and nothing else."),
        AIMessage(content="Quartz"),
        ToolMessage(content="It is 22C and sunny in Paris.", tool_call_id="call_1"),
    ]
    for message in messages:
        print(f"  {type(message).__name__:14} role={message.type:10} {message.content!r}")

    # --- 2. what every message has -------------------------------------------
    print("\n== 2. what every message has ==")
    message = messages[1]
    print("  .type     ->", message.type)
    print("  .content  ->", message.content)
    print("  .id       ->", message.id)
    print("  (a message you build yourself has no id yet - the model")
    print("   assigns one when it replies)")

    # --- 3. a message can carry more than text -------------------------------
    print("\n== 3. a message can carry more than text ==")
    tool_call_message = AIMessage(
        content="Let me check that.",
        tool_calls=[
            {
                "name": "get_weather",
                "args": {"city": "Paris"},
                "id": "call_1",
                "type": "tool_call",
            }
        ],
    )
    print("  content    ->", tool_call_message.content)
    print("  tool_calls ->", tool_call_message.tool_calls)
    print("  the tool name, the arguments and the id all travel on the message")

    # --- 4. a conversation is just a list ------------------------------------
    print("\n== 4. a conversation is just a list ==")
    conversation = messages + [tool_call_message]
    for message in conversation:
        print(f"  {message.type:10} {message.content!r}")


if __name__ == "__main__":
    main()
```

```
== 1. the four types ==
  SystemMessage  role=system     'You are a terse assistant.'
  HumanMessage   role=human      'Name one mineral and nothing else.'
  AIMessage      role=ai         'Quartz'
  ToolMessage    role=tool       'It is 22C and sunny in Paris.'

== 2. what every message has ==
  .type     -> human
  .content  -> Name one mineral and nothing else.
  .id       -> None
  (a message you build yourself has no id yet - the model
   assigns one when it replies)

== 3. a message can carry more than text ==
  content    -> Let me check that.
  tool_calls -> [{'name': 'get_weather', 'args': {'city': 'Paris'}, 'id': 'call_1', 'type': 'tool_call'}]
  the tool name, the arguments and the id all travel on the message

== 4. a conversation is just a list ==
  system     'You are a terse assistant.'
  human      'Name one mineral and nothing else.'
  ai         'Quartz'
  tool       'It is 22C and sunny in Paris.'
  ai         'Let me check that.'
```

A conversation is just a list of these. There is no `Conversation` object, no session, no state - you pass a list in and you get a list out.

A message you build yourself has no id yet. The model assigns one when it replies, and that id is what links a tool call to its result.

### An AI message carries more than text

The tool name, the arguments and the id all travel on the message. Nothing else is needed to make the model pick up where it left off.

---

## 2. Content as a string, content as blocks

`content` can be a plain string, or a list of blocks. That distinction matters the moment you add an image or an audio file - then a block can carry more than text.

The script - `course/02_messages/01_content_blocks.py`:

```bash
uv run python course/02_messages/01_content_blocks.py
```

```python
"""Message content as plain text versus as a list of blocks.

    uv run python course/02_messages/01_content_blocks.py
"""

from __future__ import annotations

from langchain_core.messages import AIMessage, HumanMessage


def main() -> None:
    # --- 1. content as a string ----------------------------------------------
    print("== 1. content as a string ==")
    plain = HumanMessage(content="What is the capital of France?")
    print("  content        ->", plain.content)
    print("  type(content)  ->", type(plain.content).__name__)

    # --- 2. content as a list of blocks --------------------------------------
    print("\n== 2. content as a list of blocks ==")
    with_blocks = HumanMessage(
        content=[
            {"type": "text", "text": "What is the capital of France?"},
            {"type": "text", "text": "And its population?"},
        ]
    )
    print("  content        ->", with_blocks.content)
    print("  type(content)  ->", type(with_blocks.content).__name__)
    print("  len(content)   ->", len(with_blocks.content))
    print("  (the same text, but now it is two separate parts)")

    # --- 3. .text flattens the blocks back to a string -----------------------
    print("\n== 3. .text flattens the blocks back to a string ==")
    print("  with_blocks.text ->", repr(with_blocks.text))
    print("  plain.text       ->", repr(plain.text))

    # --- 4. content_blocks is the normalised view ----------------------------
    print("\n== 4. content_blocks is the normalised view ==")
    reply = AIMessage(
        content="Checking the weather.",
        tool_calls=[
            {
                "name": "get_weather",
                "args": {"city": "Paris"},
                "id": "call_1",
                "type": "tool_call",
            }
        ],
    )
    for block in reply.content_blocks:
        print("  block ->", block)

    # --- 5. what a model gives back is a string ------------------------------
    print("\n== 5. what a model gives back is a string ==")
    print("  AIMessage.content ->", repr(reply.content))
    print("  AIMessage.text    ->", repr(reply.text))
    print("  the blocks only appear once there is a tool call to describe")


if __name__ == "__main__":
    main()
```

```
== 1. content as a string ==
  content        -> What is the capital of France?
  type(content)  -> str

== 2. content as a list of blocks ==
  content        -> [{'type': 'text', 'text': 'What is the capital of France?'}, {'type': 'text', 'text': 'And its population?'}]
  type(content)  -> list
  len(content)   -> 2
  (the same text, but now it is two separate parts)

== 3. .text flattens the blocks back to a string ==
  with_blocks.text -> 'What is the capital of France?And its population?'
  plain.text       -> 'What is the capital of France?'

== 4. content_blocks is the normalised view ==
  block -> {'type': 'text', 'text': 'Checking the weather.'}
  block -> {'type': 'tool_call', 'id': 'call_1', 'name': 'get_weather', 'args': {'city': 'Paris'}}

== 5. what a model gives back is a string ==
  AIMessage.content -> 'Checking the weather.'
  AIMessage.text    -> 'Checking the weather.'
  the blocks only appear once there is a tool call to describe
```

### `.text` flattens the blocks back to a string

Note there is no space between the two parts. `.text` concatenates the blocks - it does not join them with spaces.

### `content_blocks` is the normalised view

Whatever shape `content` arrived in, `content_blocks` gives you one consistent list.

**Use `content_blocks` when you need to handle any kind of content uniformly.** Use `.content` when you know it is a string and you want the string.

---

## 3. A tool call and its result

A tool call is **two messages**, not one.

The script - `course/02_messages/02_tool_messages.py`:

```bash
uv run python course/02_messages/02_tool_messages.py
```

```python
"""A tool call and its result, as two messages in the conversation.

    uv run python course/02_messages/02_tool_messages.py
"""

from __future__ import annotations

from langchain_core.messages import AIMessage, HumanMessage, ToolMessage


def main() -> None:
    # --- 1. the request ------------------------------------------------------
    print("== 1. the request ==")
    request = HumanMessage(content="What is the weather in Paris? Use the tool.")
    print("  ", request.type, "|", request.content)

    # --- 2. the model's answer: a tool call, not text -----------------------
    print("\n== 2. the model's answer: a tool call, not text ==")
    answer = AIMessage(
        content="I'll check the weather in Paris.",
        tool_calls=[
            {
                "name": "get_weather",
                "args": {"city": "Paris"},
                "id": "call_abc123",
                "type": "tool_call",
            }
        ],
    )
    print("   content    ->", answer.content)
    print("   tool_calls ->", answer.tool_calls)
    call = answer.tool_calls[0]
    print("   name       ->", call["name"])
    print("   args       ->", call["args"])
    print("   id         ->", call["id"])
    print("   The id is the link between the request and the result.")

    # --- 3. the result comes back as a ToolMessage ---------------------------
    print("\n== 3. the result comes back as a ToolMessage ==")
    result = ToolMessage(
        content="It is 22C and sunny in Paris.",
        tool_call_id=call["id"],
    )
    print("   content      ->", result.content)
    print("   tool_call_id ->", result.tool_call_id)
    print("   It must carry the id of the call it answers.")

    # --- 4. the whole turn, in order -----------------------------------------
    print("\n== 4. the whole turn, in order ==")
    turn = [request, answer, result]
    for message in turn:
        print(f"   {message.type:10} {message.content!r}")
    print("   A tool call is two messages: the model asking, then the answer.")

    # --- 5. what happens when the tool fails ---------------------------------
    print("\n== 5. what happens when the tool fails ==")
    failure = ToolMessage(
        content="Error: the weather service is unreachable.",
        tool_call_id=call["id"],
        status="error",
    )
    print("   content ->", failure.content)
    print("   status  ->", failure.status)
    print("   A failed tool result is still a message. It goes back to the")
    print("   model, which can then decide what to do about it.")


if __name__ == "__main__":
    main()
```

```
== 1. the request ==
   human | What is the weather in Paris? Use the tool.

== 2. the model's answer: a tool call, not text ==
   content    -> I'll check the weather in Paris.
   tool_calls -> [{'name': 'get_weather', 'args': {'city': 'Paris'}, 'id': 'call_abc123', 'type': 'tool_call'}]
   name       -> get_weather
   args       -> {'city': 'Paris'}
   id         -> call_abc123
   The id is the link between the request and the result.

== 3. the result comes back as a ToolMessage ==
   content      -> It is 22C and sunny in Paris.
   tool_call_id -> call_abc123
   It must carry the id of the call it answers.

== 4. the whole turn, in order ==
   human      'What is the weather in Paris? Use the tool.'
   ai         "I'll check the weather in Paris."
   tool       'It is 22C and sunny in Paris.'
   A tool call is two messages: the model asking, then the answer.

== 5. what happens when the tool fails ==
   content -> Error: the weather service is unreachable.
   status  -> error
   A failed tool result is still a message. It goes back to the
   model, which can then decide what to do about it.
```

The id is the link between the request and the result.

### A failed tool result is still a message

This is the important one. A failed tool result goes back to the model, which can then decide what to do about it - try a different tool, rephrase, or tell the user. That is why the failure is a message and not an exception.

---

## What to take away

- **A conversation is a list of messages.** Nothing more.
- **`.content` can be a string or a list of blocks.** `.text` always gives you a string; `content_blocks` gives you a uniform view.
- **A tool call is two messages.** The call, then the answer with the matching `tool_call_id`.
- **A failed tool result is still a message**, and that is what lets the model recover.

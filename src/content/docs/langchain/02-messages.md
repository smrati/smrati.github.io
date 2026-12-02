---
title: "LangChain: Messages"
description: What actually travels between you and the model - the four message types, content blocks, and tool calls
date: 2026-12-02
sidebar:
  order: 4
---

# LangChain: Messages

> **Audience:** Anyone who has read a LangChain trace and wondered what the difference between `content` and `text` is.

Three scripts in `course/02_messages/`. Messages are the part of LangChain that is easiest to get wrong, because the same attribute means different things depending on who wrote it.

---

## Table of Contents

1. [The four types](#1-the-four-types)
2. [Content as a string, content as blocks](#2-content-as-a-string-content-as-blocks)
3. [A tool call and its result](#3-a-tool-call-and-its-result)

---

## 1. The four types

```python
from langchain_core.messages import AIMessage, HumanMessage, SystemMessage, ToolMessage

messages = [
    SystemMessage(content="You are a terse assistant."),
    HumanMessage(content="Name one mineral and nothing else."),
    AIMessage(content="Quartz"),
    ToolMessage(content="It is 22C and sunny in Paris.", tool_call_id="call_1"),
]
```

```
  SystemMessage  role=system     'You are a terse assistant.'
  HumanMessage   role=human      'Name one mineral and nothing else.'
  AIMessage      role=ai         'Quartz'
  ToolMessage    role=tool       'It is 22C and sunny in Paris.'
```

A conversation is just a list of these. There is no `Conversation` object, no session, no state - you pass a list in and you get a list out.

Every message has a `type`, a `content`, and an `id`:

```
  .type     -> human
  .content  -> Name one mineral and nothing else.
  .id       -> None
```

A message you build yourself has no id yet. The model assigns one when it replies, and that id is what links a tool call to its result.

### An AI message carries more than text

```python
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
```

```
  content    -> Let me check that.
  tool_calls -> [{'name': 'get_weather', 'args': {'city': 'Paris'}, 'id': 'call_1', 'type': 'tool_call'}]
```

The tool name, the arguments and the id all travel on the message. Nothing else is needed to make the model pick up where it left off.

---

## 2. Content as a string, content as blocks

`content` can be a plain string:

```python
plain = HumanMessage(content="What is the capital of France?")
```

```
  content        -> What is the capital of France?
  type(content)  -> str
```

Or a list of blocks:

```python
with_blocks = HumanMessage(
    content=[
        {"type": "text", "text": "What is the capital of France?"},
        {"type": "text", "text": "And its population?"},
    ]
)
```

```
  content        -> [{'type': 'text', 'text': 'What is the capital of France?'}, {'type': 'text', 'text': 'And its population?'}]
  type(content)  -> list
  len(content)   -> 2
```

The same text, but now it is two separate parts. That distinction matters the moment you add an image or an audio file - then a block can carry more than text.

### `.text` flattens the blocks back to a string

```
  with_blocks.text -> 'What is the capital of France?And its population?'
  plain.text       -> 'What is the capital of France?'
```

Note there is no space between the two parts. `.text` concatenates the blocks - it does not join them with spaces.

### `content_blocks` is the normalised view

Whatever shape `content` arrived in, `content_blocks` gives you one consistent list:

```python
reply = AIMessage(
    content="Checking the weather.",
    tool_calls=[...],
)

for block in reply.content_blocks:
    print("  block ->", block)
```

```
  block -> {'type': 'text', 'text': 'Checking the weather.'}
  block -> {'type': 'tool_call', 'id': 'call_1', 'name': 'get_weather', 'args': {'city': 'Paris'}}
```

**Use `content_blocks` when you need to handle any kind of content uniformly.** Use `.content` when you know it is a string and you want the string.

What a model gives back is a string:

```
  AIMessage.content -> 'Checking the weather.'
  AIMessage.text    -> 'Checking the weather.'
```

The blocks only appear once there is a tool call to describe.

---

## 3. A tool call and its result

A tool call is **two messages**, not one.

### The request

```python
request = HumanMessage(content="What is the weather in Paris? Use the tool.")
```

### The model's answer: a tool call, not text

```python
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
```

```
   content    -> I'll check the weather in Paris.
   tool_calls -> [{'name': 'get_weather', 'args': {'city': 'Paris'}, 'id': 'call_abc123', 'type': 'tool_call'}]
   name       -> get_weather
   args       -> {'city': 'Paris'}
   id         -> call_abc123
```

The id is the link between the request and the result.

### The result comes back as a ToolMessage

```python
result = ToolMessage(
    content="It is 22C and sunny in Paris.",
    tool_call_id=call["id"],
)
```

```
   content      -> It is 22C and sunny in Paris.
   tool_call_id -> call_abc123
```

It **must** carry the id of the call it answers. If the ids do not match, the model sees a tool call with no answer and will ask again - or, worse, a malformed conversation.

### The whole turn

```
   human      'What is the weather in Paris? Use the tool.'
   ai         "I'll check the weather in Paris."
   tool       'It is 22C and sunny in Paris.'
```

### A failed tool result is still a message

```python
failure = ToolMessage(
    content="Error: the weather service is unreachable.",
    tool_call_id=call["id"],
    status="error",
)
```

```
   content -> Error: the weather service is unreachable.
   status  -> error
```

This is the important one. A failed tool result goes back to the model, which can then decide what to do about it - try a different tool, rephrase, or tell the user. That is why the failure is a message and not an exception.

---

## What to take away

- **A conversation is a list of messages.** Nothing more.
- **`.content` can be a string or a list of blocks.** `.text` always gives you a string; `content_blocks` gives you a uniform view.
- **A tool call is two messages.** The call, then the answer with the matching `tool_call_id`.
- **A failed tool result is still a message**, and that is what lets the model recover.

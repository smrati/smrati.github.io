---
title: "LangChain: Messages"
description: "What actually travels between you and the model - the four message types, content blocks, and tool calls"
date: 2026-12-29
sidebar:
  order: 4
---

# LangChain: Messages

> **Audience:** Anyone who has read a LangChain trace and wondered what the difference between `content` and `text` is.

Part of the [LangChain course](/langchain/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output shown above it.

Messages are the part of LangChain that is easiest to get wrong, because the same attribute means different things depending on who wrote it. This tutorial covers the four message types, string versus block content, and how a tool call and its result are represented as two messages.

---

## Table of Contents

1. [Setup](#1-setup)
2. [The four types](#2-the-four-types)
3. [Content as a string, content as blocks](#3-content-as-a-string-content-as-blocks)
4. [A tool call and its result](#4-a-tool-call-and-its-result)
5. [What to take away](#5-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.10 or newer
- [uv](https://docs.astral.sh/uv/) (or pip/venv — the imports are the same)
- No API key or model endpoint is needed for this lesson: every script builds and inspects messages locally and makes no model calls

### Install dependencies

```bash
uv init langchain-messages-demo
cd langchain-messages-demo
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

## 2. The four types

Every message has a `type` and `content`; the class name tells you who wrote it.

`01_message_types.py` — focus on the four message classes and their roles:

```python
messages = [
    SystemMessage(content="You are a terse assistant."),
    HumanMessage(content="Name one mineral and nothing else."),
    AIMessage(content="Quartz"),
    ToolMessage(content="It is 22C and sunny in Paris.", tool_call_id="call_1"),
]
for message in messages:
    print(f"{type(message).__name__:14} role={message.type:10} {message.content!r}")
```

Expected output (`uv run 01_message_types.py`, no API key needed, full script below):

```text
SystemMessage  role=system     'You are a terse assistant.'
HumanMessage   role=human      'Name one mineral and nothing else.'
AIMessage      role=ai         'Quartz'
ToolMessage    role=tool       'It is 22C and sunny in Paris.'

human type: human
human content: Name one mineral and nothing else.
human id: None
tool_calls: [{'name': 'get_weather', 'args': {'city': 'Paris'}, 'id': 'call_1', 'type': 'tool_call'}]
conversation roles: ['system', 'human', 'ai', 'tool', 'ai']
```

What to notice:

- **The four classes map to four roles:** `SystemMessage` → `system`, `HumanMessage` → `human`, `AIMessage` → `ai`, `ToolMessage` → `tool`.
- **A message you build yourself has no id yet** (`.id` is `None`). The model assigns one when it replies, and that id is what links a tool call to its result.
- **An AI message carries more than text.** `tool_calls` is a list of dicts with `name`, `args`, `id`, and `type`; all of that travels on the message.
- **A conversation is just a list of these.** There is no `Conversation` object, no session, no state — you pass a list in and you get a list out.
- **`ToolMessage` requires `tool_call_id`** so the result can be matched back to the call.

<details>
<summary>Full runnable script: <code>01_message_types.py</code></summary>

```python
from langchain_core.messages import AIMessage, HumanMessage, SystemMessage, ToolMessage

messages = [
    SystemMessage(content="You are a terse assistant."),
    HumanMessage(content="Name one mineral and nothing else."),
    AIMessage(content="Quartz"),
    ToolMessage(content="It is 22C and sunny in Paris.", tool_call_id="call_1"),
]
for message in messages:
    print(f"{type(message).__name__:14} role={message.type:10} {message.content!r}")

human = messages[1]
print("\nhuman type:", human.type)
print("human content:", human.content)
print("human id:", human.id)
assert human.type == "human"
assert human.id is None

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
print("tool_calls:", tool_call_message.tool_calls)
assert tool_call_message.tool_calls[0]["name"] == "get_weather"
assert tool_call_message.tool_calls[0]["args"] == {"city": "Paris"}

conversation = messages + [tool_call_message]
print("conversation roles:", [message.type for message in conversation])
assert len(conversation) == 5
```

</details>

---

## 3. Content as a string, content as blocks

`content` can be a plain string, or a list of blocks. That distinction matters the moment you add an image or an audio file — then a block can carry more than text.

`02_content_blocks.py` — focus on content as a list of blocks and `.text` flattening it back:

```python
with_blocks = HumanMessage(
    content=[
        {"type": "text", "text": "What is the capital of France?"},
        {"type": "text", "text": "And its population?"},
    ]
)
print(with_blocks.content)
print(with_blocks.text)  # blocks concatenated - no space added
```

Expected output (`uv run 02_content_blocks.py`, no API key needed, full script below):

```text
plain content: What is the capital of France?
plain content type: str

blocks content: [{'type': 'text', 'text': 'What is the capital of France?'}, {'type': 'text', 'text': 'And its population?'}]
blocks content type: list
blocks length: 2
blocks text: 'What is the capital of France?And its population?'

content_blocks:
  block: {'type': 'text', 'text': 'Checking the weather.'}
  block: {'type': 'tool_call', 'id': 'call_1', 'name': 'get_weather', 'args': {'city': 'Paris'}}
reply content: 'Checking the weather.'
reply text: 'Checking the weather.'
```

What to notice:

- **`.content` can be a `str` or a `list`.** The type depends on what you passed in.
- **`.text` always flattens to a string.** Note there is no space between the two parts: `.text` concatenates the blocks, it does not join them with spaces.
- **`content_blocks` is the normalised view.** Whatever shape `content` arrived in, `content_blocks` gives you one consistent list — including a `tool_call` block for an AI message with tool calls.
- **Use `content_blocks` when you need to handle any kind of content uniformly.** Use `.content` when you know it is a string and you want the string.

<details>
<summary>Full runnable script: <code>02_content_blocks.py</code></summary>

```python
from langchain_core.messages import AIMessage, HumanMessage

plain = HumanMessage(content="What is the capital of France?")
print("plain content:", plain.content)
print("plain content type:", type(plain.content).__name__)

with_blocks = HumanMessage(
    content=[
        {"type": "text", "text": "What is the capital of France?"},
        {"type": "text", "text": "And its population?"},
    ]
)
print("\nblocks content:", with_blocks.content)
print("blocks content type:", type(with_blocks.content).__name__)
print("blocks length:", len(with_blocks.content))
print("blocks text:", repr(with_blocks.text))
assert plain.content == "What is the capital of France?"
assert with_blocks.text == "What is the capital of France?And its population?"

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
print("\ncontent_blocks:")
for block in reply.content_blocks:
    print("  block:", block)
print("reply content:", repr(reply.content))
print("reply text:", repr(reply.text))
assert any(block["type"] == "tool_call" for block in reply.content_blocks)
assert reply.text == "Checking the weather."
```

</details>

---

## 4. A tool call and its result

A tool call is **two messages**, not one: the AI message carrying the `tool_calls`, and the `ToolMessage` carrying the result.

`03_tool_messages.py` — focus on linking a tool result to its call by id:

```python
answer = AIMessage(
    content="I'll check the weather in Paris.",
    tool_calls=[
        {"name": "get_weather", "args": {"city": "Paris"},
         "id": "call_abc123", "type": "tool_call"}
    ],
)
result = ToolMessage(
    content="It is 22C and sunny in Paris.",
    tool_call_id=answer.tool_calls[0]["id"],
)
```

Expected output (`uv run 03_tool_messages.py`, no API key needed, full script below):

```text
request: human | What is the weather in Paris? Use the tool.
tool call: get_weather {'city': 'Paris'} call_abc123
tool result: It is 22C and sunny in Paris. | tool_call_id: call_abc123
turn roles: ['human', 'ai', 'tool']
failure status: error
failure content: Error: the weather service is unreachable.
```

What to notice:

- **The id is the link between the request and the result.** The `ToolMessage` must carry the `tool_call_id` of the call it answers.
- **A turn is three messages in order:** the human request, the AI tool call, then the tool result.
- **A failed tool result is still a message.** Setting `status="error"` sends the failure back to the model, which can then decide what to do about it — try a different tool, rephrase, or tell the user. That is why the failure is a message and not an exception.

<details>
<summary>Full runnable script: <code>03_tool_messages.py</code></summary>

```python
from langchain_core.messages import AIMessage, HumanMessage, ToolMessage

request = HumanMessage(content="What is the weather in Paris? Use the tool.")
print("request:", request.type, "|", request.content)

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
call = answer.tool_calls[0]
print("tool call:", call["name"], call["args"], call["id"])
assert call["name"] == "get_weather"
assert call["args"] == {"city": "Paris"}

result = ToolMessage(
    content="It is 22C and sunny in Paris.",
    tool_call_id=call["id"],
)
print("tool result:", result.content, "| tool_call_id:", result.tool_call_id)
assert result.tool_call_id == call["id"]

turn = [request, answer, result]
print("turn roles:", [message.type for message in turn])
assert [message.type for message in turn] == ["human", "ai", "tool"]

failure = ToolMessage(
    content="Error: the weather service is unreachable.",
    tool_call_id=call["id"],
    status="error",
)
print("failure status:", failure.status)
print("failure content:", failure.content)
assert failure.status == "error"
assert failure.tool_call_id == call["id"]
```

</details>

---

## 5. What to take away

- **A conversation is a list of messages.** Nothing more.
- **`.content` can be a string or a list of blocks.** `.text` always gives you a string; `content_blocks` gives you a uniform view.
- **A tool call is two messages.** The call, then the answer with the matching `tool_call_id`.
- **A failed tool result is still a message**, and that is what lets the model recover.

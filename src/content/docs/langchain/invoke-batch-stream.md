---
title: "LangChain: Invoke, Batch and Stream"
description: "The three ways to call a chat model - one call, many in parallel, or token by token - with runnable scripts and expected output"
date: 2026-12-28
sidebar:
  order: 8
---

# LangChain: Invoke, Batch and Stream

> **Audience:** Anyone calling a LangChain chat model who wants to know when to send one request, a batch of requests, or stream the response token by token.

Part of the [LangChain course](/langchain/00-course-map/). **Every snippet below is a complete script** — copy one into a new file, run it, and compare the output with the expected output shown underneath it.

These are the three primary ways to invoke a chat model in LangChain: `invoke`, `batch`, and `stream`. They are part of the `Runnable` interface, so the same methods work on prompts, parsers, chains, retrievers, and agents too. For the deeper mechanics of Runnables, see [LangChain Runnables](/langchain/langchain-runnables/).

---

## Table of Contents

1. [Setup](#1-setup)
2. [The mental model](#2-the-mental-model)
3. [`invoke` — one input, one output](#3-invoke--one-input-one-output)
4. [`batch` — many inputs in parallel](#4-batch--many-inputs-in-parallel)
5. [`stream` — output token by token](#5-stream--output-token-by-token)
6. [Async variants](#6-async-variants)
7. [Choosing the right method](#7-choosing-the-right-method)
8. [What to take away](#8-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.10 or newer
- [uv](https://docs.astral.sh/uv/) (or pip/venv — the imports are the same)
- An OpenAI-compatible API endpoint and API key

### Install dependencies

```bash
uv init invoke-batch-stream-demo
cd invoke-batch-stream-demo
uv add python-dotenv langchain-openai langchain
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

Every script below is self-contained: it loads `.env` with `load_dotenv()` and builds the model the same way:

```python
model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)
```

This works with any OpenAI-compatible provider — change only the three `.env` values.

:::note
Model wording and chunk boundaries can vary between runs. The expected outputs below are from actual runs; use the `assert` lines in each script for deterministic verification.
:::

---

## 2. The mental model

| Method | Input | Returns | Use when |
| --- | --- | --- | --- |
| `invoke` | one message or conversation | one complete `AIMessage` | you need the whole answer before continuing — structured output, tool calls, backend JSON APIs |
| `batch` | a list of inputs | a list of complete results, in input order | you have many independent inputs — bulk summarization, enrichment, evaluation |
| `stream` | one message or conversation | an iterator of `AIMessageChunk`s | a human is reading live — chat UIs, long answers, time-to-first-token matters |
| `batch_as_completed` | a list of inputs | `(index, result)` as each finishes | you want batch results as they complete, order not required |

Every synchronous method has an async sibling (`ainvoke`, `abatch`, `astream`, `abatch_as_completed`). In a web server or async app, use those so you don't block the event loop.

---

## 3. `invoke` — one input, one output

`invoke` is the default. It sends one input and returns one `AIMessage` after the model finishes generating the whole response. The input can be a single string or a list of messages representing conversation history.

`01_invoke.py`:

```python
import os

from dotenv import load_dotenv
from langchain_openai import ChatOpenAI

load_dotenv()

model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)

# 1. A single message -> one AIMessage.
response = model.invoke("Reply with exactly one word: the capital of France.")
print("type:", type(response).__name__)
print("text:", response.text)
assert "paris" in response.text.lower()

# 2. A conversation -> one AIMessage.
conversation = [
    {"role": "system", "content": "You translate English to French."},
    {"role": "user", "content": "I love programming."},
    {"role": "assistant", "content": "J'adore la programmation."},
    {"role": "user", "content": "I love building applications."},
]
reply = model.invoke(conversation)
print("type:", type(reply).__name__)
print("reply:", reply.text)
assert reply.text.strip() != ""
```

Run it:

```bash
uv run 01_invoke.py
```

Expected output:

```text
type: AIMessage
text: Paris
type: AIMessage
reply: J'adore créer des applications.
```

What to notice:

- `invoke` returns an `AIMessage`; `.text` gives you the string content. Without an output parser, `.text` or `.content` is yours to read.
- A conversation is just a list of role/content dicts (or message objects) — the same `invoke` call accepts both.
- The translation wording varies per run; the assertion only checks that a non-empty reply came back.
- **Use `invoke` when** the next step needs the complete answer: structured output, parsing, tool-call handling, or returning a JSON response from an API.

---

## 4. `batch` — many inputs in parallel

`batch` takes a list of inputs and sends them concurrently client-side. It is far faster than looping with `invoke` over independent inputs. Results come back in input order. Use `config={"max_concurrency": N}` to throttle large batches.

`batch_as_completed` also runs inputs in parallel, but yields `(index, result)` pairs as each request finishes — results may arrive out of order, so use the index to map them back.

`02_batch.py`:

```python
import os

from dotenv import load_dotenv
from langchain_openai import ChatOpenAI

load_dotenv()

model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)

questions = [
    "Reply with exactly one word: the capital of France.",
    "Reply with exactly one word: the capital of Japan.",
    "Reply with exactly one word: the capital of Italy.",
]

# 1. batch(): all results, in input order.
print("== batch ==")
responses = model.batch(questions, config={"max_concurrency": 2})
for index, response in enumerate(responses):
    print(index, response.text.strip())
assert [r.text.strip().rstrip(".").lower() for r in responses] == [
    "paris",
    "tokyo",
    "rome",
]

# 2. batch_as_completed(): results as each request finishes.
print("== batch_as_completed ==")
answers = [None] * len(questions)
for index, response in model.batch_as_completed(questions):
    answers[index] = response.text.strip()
    print(f"finished {index}: {answers[index]}")
print("ordered:", answers)
assert [a.rstrip(".").lower() for a in answers] == ["paris", "tokyo", "rome"]
```

Run it:

```bash
uv run 02_batch.py
```

Expected output:

```text
== batch ==
0 Paris
1 Tokyo
2 Rome
== batch_as_completed ==
finished 1: Tokyo
finished 0: Paris
finished 2: Rome
ordered: ['Paris', 'Tokyo', 'Rome']
```

What to notice:

- `batch` always returns results in the same order as the inputs; the assertions check the exact order.
- `batch_as_completed` can finish in any order — here Tokyo came back first. The `index` maps each answer back to its input, and `answers` ends up in the original order.
- `batch` is **client-side parallelization**, not a provider's discounted asynchronous batch API (OpenAI Batch, Anthropic Message Batches). For large offline jobs where latency doesn't matter, the provider batch APIs are cheaper.
- **Use `batch` when** you have a list of independent requests and want the speedup without managing threads. Set `max_concurrency` to respect rate limits.

---

## 5. `stream` — output token by token

`stream` returns an iterator of `AIMessageChunk` objects as the model generates. Each chunk has a `.text` piece. Chunks sum (`+`) into a complete `AIMessage`, which behaves like an `invoke` result. You can stream a chain too — the chunks are the output of the chain's last step.

`03_stream.py`:

```python
import os

from dotenv import load_dotenv
from langchain_core.output_parsers import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate
from langchain_openai import ChatOpenAI

load_dotenv()

model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)

# 1. Stream raw chunks and aggregate them into a full message.
print("== streaming chunks ==")
full = None
chunk_count = 0
for chunk in model.stream("Write one short sentence about the Sahara."):
    if chunk.text:
        print(chunk.text, end="", flush=True)
    full = chunk if full is None else full + chunk
    chunk_count += 1
print()
print("chunks:", chunk_count)
print("type:", type(full).__name__)
print("full text:", full.text)
assert full.text.strip() != ""

# 2. Stream through a chain.
print("== streaming a chain ==")
prompt = ChatPromptTemplate.from_messages(
    [
        ("system", "Reply with exactly one word."),
        ("human", "What is the capital of France?"),
    ]
)
chain = prompt | model | StrOutputParser()

pieces = []
for piece in chain.stream({}):
    print(piece, end="", flush=True)
    pieces.append(piece)
print()
print("joined:", "".join(pieces).strip())
assert "".join(pieces).strip().rstrip(".").lower() == "paris"
```

Run it:

```bash
uv run 03_stream.py
```

Expected output (chunk boundaries, chunk count, and sentence wording vary per run):

```text
== streaming chunks ==
The Sahara is the world’s largest hot desert, covering much of North Africa.
chunks: 5
type: AIMessageChunk
full text: The Sahara is the world’s largest hot desert, covering much of North Africa.
== streaming a chain ==
Paris
joined: Paris
```

What to notice:

- `chunk.text` is the new text in that chunk; printing with `end="", flush=True` shows the answer building up live.
- Summing chunks with `+` gives back a complete message (`AIMessageChunk` when streamed raw) whose `.text` matches the joined text.
- On "thinking" models, some chunks carry no text (reasoning tokens). The `if chunk.text:` guard avoids printing empties; don't count raw chunks as a measure of answer text.
- Chain streaming works the same way: `prompt | model | StrOutputParser` yields string pieces.
- **Use `stream` when** a human is reading live output. **Don't** use it when the next step needs the whole message first — structured output parsing, tool calls, or JSON validation.
- For **agents**, use the agent's own stream: `agent.stream(..., stream_mode="messages")` streams LLM tokens (and tool calls) while `stream_mode="updates"` emits an event per agent step. See [Streaming](https://docs.langchain.com/oss/python/langchain/streaming).

---

## 6. Async variants

`ainvoke`, `abatch`, and `astream` have the same semantics as their synchronous counterparts. Use them in async apps (FastAPI, aiohttp, Jupyter) so concurrent work overlaps without blocking the event loop.

`04_async.py`:

```python
import asyncio
import os

from dotenv import load_dotenv
from langchain_openai import ChatOpenAI

load_dotenv()

model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)


async def main() -> None:
    # ainvoke: one request.
    reply = await model.ainvoke("Reply with exactly one word: the capital of France.")
    print("ainvoke:", reply.text.strip())

    # abatch: many requests, results in input order.
    replies = await model.abatch(
        [
            "Reply with exactly one word: the capital of Japan.",
            "Reply with exactly one word: the capital of Italy.",
        ]
    )
    print("abatch:", [r.text.strip() for r in replies])

    # astream: chunks arrive as they are generated.
    chunks = []
    async for chunk in model.astream(
        "Reply with exactly one word: the capital of Spain."
    ):
        if chunk.text:
            chunks.append(chunk.text)
    print("astream:", "".join(chunks).strip())

    assert "paris" in reply.text.lower()
    assert [r.text.strip().rstrip(".").lower() for r in replies] == ["tokyo", "rome"]
    assert "".join(chunks).strip().rstrip(".").lower() == "madrid"


asyncio.run(main())
```

Run it:

```bash
uv run 04_async.py
```

Expected output:

```text
ainvoke: Paris
abatch: ['Tokyo', 'Rome']
astream: Madrid
```

What to notice:

- `await` the coroutines; for `astream` use `async for`.
- `abatch` preserves input order just like `batch`.
- For more advanced async streaming, `astream_events()` emits semantic events (e.g. `on_chat_model_start`, `on_chat_model_stream`, `on_chat_model_end`).

---

## 7. Choosing the right method

| Situation | Method |
| --- | --- |
| One user request; return the complete answer (structured output, tool calls, API JSON) | `invoke` |
| Many independent inputs; latency not interactive | `batch` (with `max_concurrency`) |
| Many inputs, process results as they finish | `batch_as_completed` |
| Human-facing chat or long generation; show tokens live | `stream` |
| Agent UI showing steps and tokens | `agent.stream(..., stream_mode=["messages", "updates"])` |
| Inside an async web framework | `ainvoke` / `abatch` / `astream` |

---

## 8. What to take away

- **`invoke`** is the default: one input, one complete `AIMessage` — uses `.text` or a parser to get usable output.
- **`batch`** runs independent inputs in parallel and returns results in input order; `batch_as_completed` yields results as they finish with an index. Throttle with `max_concurrency`. It is not a provider-side batch API.
- **`stream`** yields `AIMessageChunk`s with `.text` pieces; aggregate with `+` for a full message. It is for live UX, not for structured parsing.
- **Every method has an async sibling**: `ainvoke`, `abatch`, `astream`, `abatch_as_completed` — use them in async servers.
- **They all work on chains**, not just models — streaming a chain yields the last step's output.
- **Agents have their own streaming**: `agent.stream(..., stream_mode="messages")` for tokens, `"updates"` for per-step events.

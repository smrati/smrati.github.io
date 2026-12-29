---
title: "LangChain: Invoke, Batch and Stream"
description: "The three ways to call a chat model - one call, many in parallel, or token by token - with runnable scripts and expected output"
date: 2026-12-29
sidebar:
  order: 8
---

# LangChain: Invoke, Batch and Stream

> **Audience:** Anyone calling a LangChain chat model who wants to know when to send one request, a batch of requests, or stream the response token by token.

Part of the [LangChain course](/langchain/00-course-map/). **Each lesson starts with a short focus snippet** showing only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output below.

These are the three primary ways to invoke a chat model in LangChain: `invoke`, `batch`, and `stream`. They are part of the `Runnable` interface, so the same methods work on prompts, parsers, chains, retrievers, and agents too. For the deeper mechanics of Runnables, see [LangChain Runnables](/langchain/langchain-runnables/).

---

## Table of Contents

1. [Setup](#1-setup)
2. [The mental model](#2-the-mental-model)
3. [`invoke` — one input, one output](#3-invoke--one-input-one-output)
4. [`invoke` with a conversation](#4-invoke-with-a-conversation)
5. [`batch` — many inputs in parallel](#5-batch--many-inputs-in-parallel)
6. [`batch_as_completed` — results as they finish](#6-batch_as_completed--results-as-they-finish)
7. [`stream` — output token by token](#7-stream--output-token-by-token)
8. [Streaming a chain](#8-streaming-a-chain)
9. [Async `ainvoke`](#9-async-ainvoke)
10. [Async `abatch`](#10-async-abatch)
11. [Async `astream`](#11-async-astream)
12. [Choosing the right method](#12-choosing-the-right-method)
13. [What to take away](#13-what-to-take-away)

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
Model wording, stream chunk boundaries/counts, and `batch_as_completed` completion order can vary between runs. The expected outputs below are from actual runs of the full scripts; each full script has `assert` lines for deterministic verification. Focus snippets assume the shared `model` setup above and any imports/helpers defined in the full script.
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

`invoke` is the default. It sends one input and returns one `AIMessage` after the model finishes generating the whole response.

`01_invoke.py` — focus on the single call and the returned message:

```python
response = model.invoke("Reply with exactly one word: the capital of France.")
print("type:", type(response).__name__)
print("text:", response.text)
```

Expected output (`uv run 01_invoke.py`, final wording can vary, full script below):

```text
type: AIMessage
text: Paris
```

What to notice:

- `invoke` returns an `AIMessage`; `.text` gives you the string content. Without an output parser, `.text` or `.content` is yours to read.
- The assertion checks the answer contains `"paris"` case-insensitively.
- **Use `invoke` when** the next step needs the complete answer: structured output, parsing, tool-call handling, or returning a JSON response from an API.

<details>
<summary>Full runnable script: <code>01_invoke.py</code></summary>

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

response = model.invoke("Reply with exactly one word: the capital of France.")

print("type:", type(response).__name__)
print("text:", response.text)
assert type(response).__name__ == "AIMessage"
assert "paris" in response.text.lower()
```

</details>

---

## 4. `invoke` with a conversation

The same `invoke` call accepts a list of messages representing conversation history instead of a single string.

`02_invoke_conversation.py` — focus on passing the role/content history:

```python
conversation = [
    {"role": "system", "content": "You translate English to French."},
    {"role": "user", "content": "I love programming."},
    {"role": "assistant", "content": "J'adore la programmation."},
    {"role": "user", "content": "I love building applications."},
]
reply = model.invoke(conversation)
print("type:", type(reply).__name__)
print("reply:", reply.text)
```

Expected output (`uv run 02_invoke_conversation.py`, translation wording varies, full script below):

```text
type: AIMessage
reply: J'adore créer des applications.
```

What to notice:

- A conversation is just a list of role/content dicts (or message objects) — the same `invoke` call accepts both.
- The earlier user/assistant turns are the context for the final user message.
- The translation wording varies per run; the assertion only checks that a non-empty `AIMessage` came back.

<details>
<summary>Full runnable script: <code>02_invoke_conversation.py</code></summary>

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

conversation = [
    {"role": "system", "content": "You translate English to French."},
    {"role": "user", "content": "I love programming."},
    {"role": "assistant", "content": "J'adore la programmation."},
    {"role": "user", "content": "I love building applications."},
]
reply = model.invoke(conversation)

print("type:", type(reply).__name__)
print("reply:", reply.text)
assert type(reply).__name__ == "AIMessage"
assert reply.text.strip() != ""
```

</details>

---

## 5. `batch` — many inputs in parallel

`batch` takes a list of inputs and sends them concurrently client-side. It is far faster than looping with `invoke` over independent inputs. Results come back in input order. Use `config={"max_concurrency": N}` to throttle large batches.

`03_batch.py` — focus on sending the list and reading results in order:

```python
questions = [
    "Reply with exactly one word: the capital of France.",
    "Reply with exactly one word: the capital of Japan.",
    "Reply with exactly one word: the capital of Italy.",
]
responses = model.batch(questions, config={"max_concurrency": 2})
for index, response in enumerate(responses):
    print(index, response.text.strip())
```

Expected output (`uv run 03_batch.py`, full script below):

```text
0 Paris
1 Tokyo
2 Rome
```

What to notice:

- `batch` always returns results in the same order as the inputs; the assertion checks the exact order.
- `max_concurrency=2` caps how many requests are in flight at once — use it to respect rate limits.
- `batch` is **client-side parallelization**, not a provider's discounted asynchronous batch API (OpenAI Batch, Anthropic Message Batches). For large offline jobs where latency doesn't matter, the provider batch APIs are cheaper.
- **Use `batch` when** you have a list of independent requests and want the speedup without managing threads.

<details>
<summary>Full runnable script: <code>03_batch.py</code></summary>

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

responses = model.batch(questions, config={"max_concurrency": 2})
for index, response in enumerate(responses):
    print(index, response.text.strip())
assert [r.text.strip().rstrip(".").lower() for r in responses] == [
    "paris",
    "tokyo",
    "rome",
]
```

</details>

---

## 6. `batch_as_completed` — results as they finish

`batch_as_completed` also runs inputs in parallel, but yields `(index, result)` pairs as each request finishes — results may arrive out of order, so use the index to map them back.

`04_batch_as_completed.py` — focus on rebuilding input order from `(index, result)` pairs:

```python
answers = [None] * len(questions)
for index, response in model.batch_as_completed(
    questions, config={"max_concurrency": 2}
):
    answers[index] = response.text.strip()
    print(f"finished {index}: {answers[index]}")
print("ordered:", answers)
```

The snippet assumes `questions` from the full script.

Expected output (`uv run 04_batch_as_completed.py`, completion order varies, full script below):

```text
finished 0: Paris
finished 1: Tokyo
finished 2: Rome
ordered: ['Paris', 'Tokyo', 'Rome']
```

What to notice:

- `batch_as_completed` yields `(index, result)` pairs as each request finishes — the order of the `finished ...` lines can change between runs.
- The `index` maps each answer back to its input, so `answers` ends up in the original order regardless of completion order.
- `config={"max_concurrency": 2}` keeps the number of in-flight requests bounded.
- **Use `batch_as_completed` when** you want to process or display each result as soon as it is ready and input order is not required.

<details>
<summary>Full runnable script: <code>04_batch_as_completed.py</code></summary>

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

answers = [None] * len(questions)
for index, response in model.batch_as_completed(
    questions, config={"max_concurrency": 2}
):
    answers[index] = response.text.strip()
    print(f"finished {index}: {answers[index]}")
print("ordered:", answers)
assert [a.rstrip(".").lower() for a in answers] == ["paris", "tokyo", "rome"]
```

</details>

---

## 7. `stream` — output token by token

`stream` returns an iterator of `AIMessageChunk` objects as the model generates. Each chunk has a `.text` piece. Chunks sum (`+`) into a complete message, which behaves like an `invoke` result.

`05_stream.py` — focus on iterating chunks and aggregating them:

```python
full = None
for chunk in model.stream("Write one short sentence about the Sahara."):
    if chunk.text:
        print(chunk.text, end="", flush=True)
    full = chunk if full is None else full + chunk
print()
print("type:", type(full).__name__)
```

Expected output (`uv run 05_stream.py`, sentence wording and chunk count vary, full script below):

```text
The Sahara is the vast, hot desert covering much of North Africa.
chunks: 7
type: AIMessageChunk
full text: The Sahara is the vast, hot desert covering much of North Africa.
```

What to notice:

- `chunk.text` is the new text in that chunk; printing with `end="", flush=True` shows the answer building up live.
- Summing chunks with `+` gives back a complete `AIMessageChunk` whose `.text` matches the joined text.
- On "thinking" models, some chunks carry no text (reasoning tokens). The `if chunk.text:` guard avoids printing empties; don't count raw chunks as a measure of answer text.
- **Use `stream` when** a human is reading live output. **Don't** use it when the next step needs the whole message first — structured output parsing, tool calls, or JSON validation.
- For **agents**, use the agent's own stream: `agent.stream(..., stream_mode="messages")` streams LLM tokens (and tool calls) while `stream_mode="updates"` emits an event per agent step. See [Streaming](https://docs.langchain.com/oss/python/langchain/streaming).

<details>
<summary>Full runnable script: <code>05_stream.py</code></summary>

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
assert type(full).__name__ == "AIMessageChunk"
```

</details>

---

## 8. Streaming a chain

You can stream a chain too — the chunks are the output of the chain's last step. With `StrOutputParser` at the end, the pieces are plain strings.

`06_stream_chain.py` — focus on swapping `invoke` for `stream` on the chain:

```python
chain = prompt | model | StrOutputParser()
pieces = []
for piece in chain.stream({}):
    print(piece, end="", flush=True)
    pieces.append(piece)
print()
print("joined:", "".join(pieces).strip())
```

The snippet assumes `prompt` from the full script.

Expected output (`uv run 06_stream_chain.py`, full script below):

```text
Paris
joined: Paris
```

What to notice:

- Chain streaming works the same way as model streaming, but the pieces are the chain's final output type (`str` here because of `StrOutputParser`).
- The prompt is built once, then `chain.stream({})` calls the whole `prompt | model | StrOutputParser()` pipeline step by step.
- **Use `stream` when** a human is reading live output; collect the pieces to get the full answer.

<details>
<summary>Full runnable script: <code>06_stream_chain.py</code></summary>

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
joined = "".join(pieces).strip()
print("joined:", joined)
assert joined.rstrip(".").lower() == "paris"
```

</details>

---

## 9. Async `ainvoke`

`ainvoke` has the same semantics as `invoke`, but returns a coroutine you `await`. Use async methods in async apps (FastAPI, aiohttp, Jupyter) so concurrent work overlaps without blocking the event loop.

`07_async_invoke.py` — focus on awaiting one request:

```python
async def main() -> None:
    reply = await model.ainvoke("Reply with exactly one word: the capital of France.")
    print("ainvoke:", reply.text.strip())
    assert "paris" in reply.text.lower()


asyncio.run(main())
```

Expected output (`uv run 07_async_invoke.py`, final wording can vary, full script below):

```text
ainvoke: Paris
```

What to notice:

- `ainvoke` returns the same `AIMessage` as `invoke`; you just `await` it.
- `asyncio.run(main())` is the entry point for a standalone async script.
- The assertion checks the answer contains `"paris"` case-insensitively.

<details>
<summary>Full runnable script: <code>07_async_invoke.py</code></summary>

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
    reply = await model.ainvoke("Reply with exactly one word: the capital of France.")
    print("ainvoke:", reply.text.strip())
    assert "paris" in reply.text.lower()


asyncio.run(main())
```

</details>

---

## 10. Async `abatch`

`await model.abatch([...])` runs multiple inputs concurrently and returns results in input order, just like `batch`.

`08_async_batch.py` — focus on awaiting a batch:

```python
async def main() -> None:
    replies = await model.abatch(
        [
            "Reply with exactly one word: the capital of Japan.",
            "Reply with exactly one word: the capital of Italy.",
        ]
    )
    print("abatch:", [r.text.strip() for r in replies])
```

Expected output (`uv run 08_async_batch.py`, full script below):

```text
abatch: ['Tokyo', 'Rome']
```

What to notice:

- `abatch` preserves input order just like `batch`.
- It overlaps requests concurrently inside your event loop instead of blocking it.
- The assertion checks the exact order of answers.

<details>
<summary>Full runnable script: <code>08_async_batch.py</code></summary>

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
    replies = await model.abatch(
        [
            "Reply with exactly one word: the capital of Japan.",
            "Reply with exactly one word: the capital of Italy.",
        ]
    )
    print("abatch:", [r.text.strip() for r in replies])
    assert [r.text.strip().rstrip(".").lower() for r in replies] == ["tokyo", "rome"]


asyncio.run(main())
```

</details>

---

## 11. Async `astream`

`astream` is the async version of `stream`: use `async for` and handle each `AIMessageChunk` as it arrives.

`09_async_stream.py` — focus on `async for` over chunks:

```python
async def main() -> None:
    chunks = []
    async for chunk in model.astream(
        "Reply with exactly one word: the capital of Spain."
    ):
        if chunk.text:
            chunks.append(chunk.text)
    print("astream:", "".join(chunks).strip())
```

Expected output (`uv run 09_async_stream.py`, full script below):

```text
astream: Madrid
```

What to notice:

- Use `async for` with `astream`, and `await` with `ainvoke`/`abatch`.
- The `if chunk.text:` guard ignores chunks that carry no text.
- For more advanced async streaming, `astream_events()` emits semantic events (e.g. `on_chat_model_start`, `on_chat_model_stream`, `on_chat_model_end`).

<details>
<summary>Full runnable script: <code>09_async_stream.py</code></summary>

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
    chunks = []
    async for chunk in model.astream(
        "Reply with exactly one word: the capital of Spain."
    ):
        if chunk.text:
            chunks.append(chunk.text)
    reply = "".join(chunks).strip()
    print("astream:", reply)
    assert reply.rstrip(".").lower() == "madrid"


asyncio.run(main())
```

</details>

---

## 12. Choosing the right method

| Situation | Method |
| --- | --- |
| One user request; return the complete answer (structured output, tool calls, API JSON) | `invoke` |
| Many independent inputs; latency not interactive | `batch` (with `max_concurrency`) |
| Many inputs, process results as they finish | `batch_as_completed` |
| Human-facing chat or long generation; show tokens live | `stream` |
| Agent UI showing steps and tokens | `agent.stream(..., stream_mode=["messages", "updates"])` |
| Inside an async web framework | `ainvoke` / `abatch` / `astream` |

---

## 13. What to take away

- **`invoke`** is the default: one input (a string or conversation history), one complete `AIMessage` — use `.text` or a parser to get usable output.
- **`batch`** runs independent inputs in parallel and returns results in input order; `batch_as_completed` yields `(index, result)` pairs as they finish. Throttle with `max_concurrency`. It is not a provider-side batch API.
- **`stream`** yields `AIMessageChunk`s with `.text` pieces; aggregate with `+` for a full message. It is for live UX, not for structured parsing.
- **Every method has an async sibling**: `ainvoke`, `abatch`, `astream`, `abatch_as_completed` — use them in async servers.
- **They all work on chains**, not just models — streaming a chain yields the last step's output.
- **Agents have their own streaming**: `agent.stream(..., stream_mode="messages")` for tokens, `"updates"` for per-step events.

---
title: "LangChain: Deployment"
description: Configuration, streaming, and what actually changes when a chain leaves your laptop
date: 2026-12-29
sidebar:
  order: 23
---

# LangChain: Deployment

> **Audience:** Anyone whose chain works on their machine and has to work on someone else's.

Part of the [LangChain course](/langchain/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output shown above it.

Deployment does not change the chain; it changes where the settings come from and how the output is transported. This tutorial covers reading every setting from the environment with a loud failure when one is missing, and the streaming modes a server exposes.

---

## Table of Contents

1. [Setup](#1-setup)
2. [Configuration](#2-configuration)
3. [Streaming](#3-streaming)
4. [What to take away](#4-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.10 or newer
- [uv](https://docs.astral.sh/uv/) (or pip/venv — the imports are the same)
- An OpenAI-compatible API endpoint and API key (section 2 only builds the model client; section 3 calls it)

### Install dependencies

```bash
uv init langchain-deployment-demo
cd langchain-deployment-demo
uv add python-dotenv langchain-openai langchain
```

### Create `.env`

Create a `.env` file in the project root and replace the values with your provider's details:

```bash
LAB_LLM_BASE_URL=https://api.minimax.io/v1
LAB_LLM_API_KEY=your-key-here
LAB_LLM_MODEL=MiniMax-M3.1-Flash
LAB_LLM_TIMEOUT_S=60
```

`LAB_LLM_TIMEOUT_S` is optional and defaults to `60` in the configuration script.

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

This works with any OpenAI-compatible provider — change only the `.env` values.

:::note
Model wording in final answers can vary between runs, and streaming chunk counts/boundaries vary too. The expected outputs below are from actual runs of the full scripts; each full script has `assert` lines for deterministic verification. Focus snippets assume the shared `model` setup above and any imports/helpers defined in the full script.
:::

---

## 2. Configuration

### Every setting comes from the environment

| Setting | Meaning |
| --- | --- |
| `LAB_LLM_BASE_URL` | the API root, including `/v1` |
| `LAB_LLM_API_KEY` | the secret |
| `LAB_LLM_MODEL` | the model id the endpoint serves |
| `LAB_LLM_TIMEOUT_S` | the per-request timeout |

Never from a literal in the source. The rule is not about style - it is about the fact that a secret in a source file is a secret in a git history.

### A missing setting fails loudly

A `KeyError` says what went wrong to you. It says nothing to whoever is trying to run the thing.

`00_config.py` — focus on reading a required setting with a clear failure and never printing the secret (assumes `os` and `load_dotenv()` from the full script):

```python
def required_setting(name: str) -> str:
    value = os.environ.get(name)
    if not value:
        raise SystemExit(f"Cannot start: {name} is not set.")
    return value

try:
    required_setting("LAB_LLM_DOES_NOT_EXIST")
except SystemExit as error:
    print("SystemExit ->", error)

api_key = required_setting("LAB_LLM_API_KEY")
print("key is set ->", bool(api_key))
print("key length is positive ->", len(api_key) > 0)
```

Expected output (`uv run 00_config.py`, full script below — the script prints booleans, never the key or endpoint):

```text
SystemExit -> Cannot start: LAB_LLM_DOES_NOT_EXIST is not set.
key is set -> True
key length is positive -> True
never print the key -> True
model configured -> True
timeout set -> True
base url set -> True
```

What to notice:

- `required_setting` stops the process with a one-line explanation instead of a `KeyError` traceback when a setting is missing.
- Printing the model id and the base URL is fine; printing the key is not. The script prints only `bool(api_key)` and whether its length is positive - never the value.
- The model client reads the same environment settings; the timeout is parsed from `LAB_LLM_TIMEOUT_S` and passed as `timeout=`.
- **What changes between your laptop and production is the environment, not the code:** `.env` on your laptop, a secret store in production, and different `LAB_LLM_MODEL`, endpoint, or timeout values. If a value has to change per environment, it belongs in the environment, not in the source.

<details>
<summary>Full runnable script: <code>00_config.py</code></summary>

```python
import os

from dotenv import load_dotenv
from langchain_openai import ChatOpenAI

load_dotenv()


def required_setting(name: str) -> str:
    value = os.environ.get(name)
    if not value:
        raise SystemExit(f"Cannot start: {name} is not set.")
    return value


base_url = required_setting("LAB_LLM_BASE_URL")
api_key = required_setting("LAB_LLM_API_KEY")
model_id = required_setting("LAB_LLM_MODEL")
timeout = float(os.environ.get("LAB_LLM_TIMEOUT_S", "60"))

try:
    required_setting("LAB_LLM_DOES_NOT_EXIST")
except SystemExit as error:
    print("SystemExit ->", error)
    assert "LAB_LLM_DOES_NOT_EXIST" in str(error)

print("key is set ->", bool(api_key))
print("key length is positive ->", len(api_key) > 0)
print("never print the key -> True")

model = ChatOpenAI(
    base_url=base_url,
    api_key=api_key,
    model=model_id,
    timeout=timeout,
)
print("model configured ->", model.model_name == model_id)
print("timeout set ->", model.request_timeout == timeout)
print("base url set ->", bool(base_url))
assert model.request_timeout == timeout
```

</details>

---

## 3. Streaming

`stream` yields the tokens as they arrive. `astream_log` adds the intermediate steps as `RunLogPatch` diffs, and `astream_events` adds named events with payloads. A streaming server endpoint takes the request, forwards the events as they happen, and keeps the connection open; the chain itself is the same.

`01_streaming.py` — focus on the `stream` call and tolerating empty chunks (assumes `model`, `ChatPromptTemplate`, `StrOutputParser`, and `asyncio.run` from the full script):

```python
async def main() -> None:
    prompt = ChatPromptTemplate.from_template("Write a short paragraph about {topic}.")
    chain = prompt | model | StrOutputParser()
    chunks = list(chain.stream({"topic": "the water cycle"}))
    text_chunks = [chunk for chunk in chunks if chunk]
    print("stream chunks ->", len(chunks))
    print("chunks with text ->", len(text_chunks))
    print("full text non-empty ->", bool("".join(chunks).strip()))
```

Expected output (`uv run 01_streaming.py`, full script below — chunk counts and boundaries vary between runs; the script asserts only that text arrived, patches are `RunLogPatch`, and the expected events were seen):

```text
stream chunks -> 43
chunks with text -> 28
full text non-empty -> True
patches received -> True
first patch type -> RunLogPatch
saw model stream event -> True
saw chain end event -> True
saw RunnableSequence start -> True
```

What to notice:

- **`stream`** yields tokens as they arrive, but some chunks are empty. An empty chunk is not an error: this endpoint is a thinking model, and its reasoning tokens arrive with no text - see the [models lesson](/langchain/01-models/).
- **`astream_log`** yields `RunLogPatch` objects that describe what changed in the run state, so it shows the steps as well as the tokens. There is no synchronous `stream_log` on a `Runnable` in this version - only `astream_log`.
- `astream_log` is deprecated in this version; the full script still uses it on purpose and silences the warning, because the warning prints the path of the Python installation.
- **`astream_events`** gives the same information as named events (`on_chat_model_stream`, `on_chain_end`, ...) with payloads, which is the shape a server forwards to a client.
- An agent adds one thing: it can stream the messages it produces, not just the final text.

<details>
<summary>Full runnable script: <code>01_streaming.py</code></summary>

```python
import asyncio
import os
import warnings

from dotenv import load_dotenv
from langchain_core.output_parsers import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate
from langchain_openai import ChatOpenAI

warnings.filterwarnings("ignore", message=".*astream_log is deprecated.*")

load_dotenv()

model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)

prompt = ChatPromptTemplate.from_template("Write a short paragraph about {topic}.")
chain = prompt | model | StrOutputParser()


async def main() -> None:
    chunks = list(chain.stream({"topic": "the water cycle"}))
    text_chunks = [chunk for chunk in chunks if chunk]
    print("stream chunks ->", len(chunks))
    print("chunks with text ->", len(text_chunks))
    print("full text non-empty ->", bool("".join(chunks).strip()))

    patches = [patch async for patch in chain.astream_log(
        {"topic": "the water cycle"}
    )]
    print("patches received ->", len(patches) > 0)
    print("first patch type ->", type(patches[0]).__name__)

    events = [event async for event in chain.astream_events(
        {"topic": "the water cycle"}
    )]
    kinds = sorted({event["event"] for event in events})
    print("saw model stream event ->", "on_chat_model_stream" in kinds)
    print("saw chain end event ->", "on_chain_end" in kinds)
    steps = [event["name"] for event in events if event["event"] == "on_chain_start"]
    print("saw RunnableSequence start ->", "RunnableSequence" in steps)

    assert text_chunks and "".join(chunks).strip()
    assert patches and type(patches[0]).__name__ == "RunLogPatch"
    assert "on_chat_model_stream" in kinds and "on_chain_end" in kinds
    assert "RunnableSequence" in steps


if __name__ == "__main__":
    asyncio.run(main())
```

</details>

---

## 4. What to take away

- **Every setting comes from the environment.** A secret in a source file is a secret in a git history.
- **A missing setting should stop the process** with an explanation, not a `KeyError` traceback.
- **Never print the key.** Its length is enough to tell you the file was filled in.
- **Three streaming modes:** `stream` for the tokens, `astream_log` for the steps, `astream_events` for both.
- **An empty chunk is not an error.** This endpoint is a thinking model, and its reasoning tokens arrive with no text - see the [models lesson](/langchain/01-models/).

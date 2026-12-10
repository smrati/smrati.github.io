---
title: "LangChain: Deployment"
description: Configuration, streaming, and what actually changes when a chain leaves your laptop
date: 2026-12-02
sidebar:
  order: 23
---

# LangChain: Deployment

> **Audience:** Anyone whose chain works on their machine and has to work on someone else's.

Part of the [LangChain course](/langchain/00-course-map/). Two scripts in `course/20_deployment/`. **Every lesson below shows the whole script**, so you can copy one block into a file and run it - the command is printed above it.

---

## Table of Contents

1. [Configuration](#1-configuration)
2. [Streaming](#2-streaming)

---

## 1. Configuration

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

The script - `course/20_deployment/00_config.py`:

```bash
uv run python course/20_deployment/00_config.py
```

```python
"""Configuration: what to read from the environment, and what to log.

    uv run python course/20_deployment/00_config.py
"""

from __future__ import annotations

import os

from dotenv import load_dotenv

from _common import REPO_ROOT, chat_model, public_base_url, public_model_name, required_setting

load_dotenv(REPO_ROOT / ".env")


def main() -> None:
    # --- 1. the settings we read -------------------------------------------------
    print("== 1. the settings we read ==")
    print("  Every setting comes from the environment, never from a literal")
    print("  in the source. The names here are the ones this repo uses.")
    print("  LAB_LLM_BASE_URL   - the API root, including /v1")
    print("  LAB_LLM_API_KEY    - the secret")
    print("  LAB_LLM_MODEL      - the model id the endpoint serves")
    print("  LAB_LLM_TIMEOUT_S  - the per-request timeout")

    # --- 2. a missing setting fails loudly ------------------------------------------
    print("\n== 2. a missing setting fails loudly ==")
    try:
        required_setting("LAB_LLM_DOES_NOT_EXIST")
    except SystemExit as error:
        print("   SystemExit ->", str(error).splitlines()[0])
        print("  A missing setting is a setup mistake. It should stop the")
        print("  process with an explanation, not a KeyError traceback.")

    # --- 3. never print the secret ---------------------------------------------------
    print("\n== 3. never print the secret ==")
    print("  Printing the model id and the base URL is fine. Printing the")
    print("  key is not, and there is no reason to.")
    print("  key is set   ->", bool(os.environ.get("LAB_LLM_API_KEY")))
    print("  key length   ->", len(os.environ.get("LAB_LLM_API_KEY", "")))
    print("  (the length, never the value)")
    print("  The model id and the base URL are printed as placeholders")
    print("  here, so a published run does not name your endpoint.")

    # --- 4. the model reads them too ----------------------------------------------------
    print("\n== 4. the model reads them too ==")
    model = chat_model()
    print("  model id   ->", public_model_name())
    print("  base url   ->", public_base_url())
    print("  timeout    ->", model.request_timeout)

    # --- 5. what changes between your laptop and production ---------------------------------
    print("\n== 5. what changes between your laptop and production ==")
    print("  Nothing in the code. The environment changes:")
    print("    .env on your laptop, a secret store in production")
    print("    LAB_LLM_MODEL, the endpoint, the timeout")
    print("  If a value has to change per environment, it belongs in the")
    print("  environment, not in the source.")


if __name__ == "__main__":
    main()
```

```
== 1. the settings we read ==
  Every setting comes from the environment, never from a literal
  in the source. The names here are the ones this repo uses.
  LAB_LLM_BASE_URL   - the API root, including /v1
  LAB_LLM_API_KEY    - the secret
  LAB_LLM_MODEL      - the model id the endpoint serves
  LAB_LLM_TIMEOUT_S  - the per-request timeout

== 2. a missing setting fails loudly ==
   SystemExit -> Cannot start: LAB_LLM_DOES_NOT_EXIST is not set.
  A missing setting is a setup mistake. It should stop the
  process with an explanation, not a KeyError traceback.

== 3. never print the secret ==
  Printing the model id and the base URL is fine. Printing the
  key is not, and there is no reason to.
  key is set   -> True
  key length   -> 125
  (the length, never the value)
  The model id and the base URL are printed as placeholders
  here, so a published run does not name your endpoint.

== 4. the model reads them too ==
  model id   -> <your-model-id>
  base url   -> <your-base-url>
  timeout    -> 600.0

== 5. what changes between your laptop and production ==
  Nothing in the code. The environment changes:
    .env on your laptop, a secret store in production
    LAB_LLM_MODEL, the endpoint, the timeout
  If a value has to change per environment, it belongs in the
  environment, not in the source.
```

### What changes between your laptop and production

Nothing in the code. The environment changes:

```
    .env on your laptop, a secret store in production
    LAB_LLM_MODEL, the endpoint, the timeout
```

If a value has to change per environment, it belongs in the environment, not in the source.

---

## 2. Streaming

The script - `course/20_deployment/01_streaming.py`:

```bash
uv run python course/20_deployment/01_streaming.py
```

```python
"""Streaming a chain in production: the modes that matter.

    uv run python course/20_deployment/01_streaming.py
"""

from __future__ import annotations

import asyncio
import warnings

from langchain_core.output_parsers import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate

from _common import chat_model

# `astream_log` is deprecated in this version. The script still uses it on
# purpose - it is the way to see the steps - but the warning is noise, and
# it prints the path of the Python installation, which is not portable.
warnings.filterwarnings("ignore", message=".*astream_log is deprecated.*")


async def main() -> None:
    model = chat_model()
    prompt = ChatPromptTemplate.from_template("Write a short paragraph about {topic}.")
    chain = prompt | model | StrOutputParser()

    # --- 1. stream: the tokens as they arrive ----------------------------------
    print("== 1. stream: the tokens as they arrive ==")
    chunks = list(chain.stream({"topic": "the water cycle"}))
    with_text = [chunk for chunk in chunks if chunk]
    print(f"  chunks -> {len(chunks)} ({len(chunks) - len(with_text)} empty)")
    for chunk in with_text[:4]:
        print("   ", repr(chunk))

    # --- 2. astream_log: the tokens plus the steps ------------------------------
    print("\n== 2. astream_log: the tokens plus the steps ==")
    print("  There is no synchronous stream_log on a Runnable in this")
    print("  version - only astream_log. It yields RunLogPatch objects,")
    print("  which describe what changed rather than the whole state.")
    patches = [patch async for patch in chain.astream_log({"topic": "the water cycle"})]
    print("  patches ->", len(patches))
    print("  first patch type ->", type(patches[0]).__name__)

    # --- 3. astream_events: the same, with payloads ----------------------------
    print("\n== 3. astream_events: the same, with payloads ==")
    events = [event async for event in chain.astream_events({"topic": "the water cycle"})]
    kinds = sorted({event["event"] for event in events})
    print("  event kinds ->", kinds)
    starts = [event["name"] for event in events if event["event"] == "on_chain_start"]
    print("  steps that started ->", starts)

    # --- 4. what a server would do with this -----------------------------------
    print("\n== 4. what a server would do with this ==")
    print("  A streaming endpoint does exactly this:")
    print("    - take the request")
    print("    - stream the events out as they happen")
    print("    - keep the connection open")
    print("  The chain is the same. The transport is the only difference.")
    print("  An agent adds one thing: it can stream the messages it")
    print("  produces, not just the final text.")


if __name__ == "__main__":
    asyncio.run(main())
```

```
== 1. stream: the tokens as they arrive ==
  chunks -> 35 (12 empty)
    'The water cycle i'
    's the conti'
    'nuous mov'
    'ement of water th'

== 2. astream_log: the tokens plus the steps ==
  There is no synchronous stream_log on a Runnable in this
  version - only astream_log. It yields RunLogPatch objects,
  which describe what changed rather than the whole state.
  patches -> 94
  first patch type -> RunLogPatch

== 3. astream_events: the same, with payloads ==
  event kinds -> ['on_chain_end', 'on_chain_start', 'on_chain_stream', 'on_chat_model_end', 'on_chat_model_start', 'on_chat_model_stream', 'on_parser_end', 'on_parser_start', 'on_parser_stream', 'on_prompt_end', 'on_prompt_start']
  steps that started -> ['RunnableSequence']

== 4. what a server would do with this ==
  A streaming endpoint does exactly this:
    - take the request
    - stream the events out as they happen
    - keep the connection open
  The chain is the same. The transport is the only difference.
  An agent adds one thing: it can stream the messages it
  produces, not just the final text.
```

### The modes that matter

- **`stream`** - the tokens as they arrive.
- **`astream_log`** - the tokens plus the steps, as `RunLogPatch` objects.
- **`astream_events`** - the same, with payloads, and every event carries a name and a kind.

`astream_log` is deprecated in this version. The script still uses it on purpose - it is the way to see the steps - but the warning is silenced, because it prints the path of the Python installation, which is not portable.

---

## What to take away

- **Every setting comes from the environment.** A secret in a source file is a secret in a git history.
- **A missing setting should stop the process** with an explanation, not a `KeyError` traceback.
- **Never print the key.** Its length is enough to tell you the file was filled in.
- **Three streaming modes:** `stream` for the tokens, `astream_log` for the steps, `astream_events` for both.
- **An empty chunk is not an error.** This endpoint is a thinking model, and its reasoning tokens arrive with no text - see the [models lesson](/langchain/01-models/).

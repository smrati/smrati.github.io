---
title: "LangChain: Deployment"
description: Configuration, streaming, and what actually changes when a chain leaves your laptop
date: 2026-12-02
sidebar:
  order: 23
---

# LangChain: Deployment

> **Audience:** Anyone whose chain works on their machine and has to work on someone else's.

Two scripts in `course/20_deployment/`.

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

```python
try:
    required_setting("LAB_LLM_DOES_NOT_EXIST")
except SystemExit as error:
    print("   SystemExit ->", str(error).splitlines()[0])
```

```
   SystemExit -> Cannot start: LAB_LLM_DOES_NOT_EXIST is not set.
```

```
  A missing setting is a setup mistake. It should stop the process with
  an explanation, not a KeyError traceback.
```

A `KeyError` says what went wrong to you. It says nothing to whoever is trying to run the thing.

### Never print the secret

```
  key is set   -> True
  key length   -> 125
  (the length, never the value)
```

Printing the model id and the base URL is fine - they are not secrets. Printing the key is not, and there is no reason to.

### The model reads them too

```
  model id   -> <your-model-id>
  base url   -> <your-base-url>
  timeout    -> 600.0
```

### What changes between your laptop and production

**Nothing in the code. The environment changes.**

| | Laptop | Production |
| --- | --- | --- |
| Secrets | `.env` on disk | a secret store |
| Model | whatever you use | whatever you serve |
| Timeout | 600s | whatever your users tolerate |
| Concurrency | unbounded | capped |

If a value has to change per environment, it belongs in the environment, not in the source.

---

## 2. Streaming

### Stream: the tokens as they arrive

```python
chunks = list(chain.stream({"topic": "the water cycle"}))
with_text = [chunk for chunk in chunks if chunk]
print(f"  chunks -> {len(chunks)} ({len(chunks) - len(with_text)} empty)")
```

```
  chunks -> 49 (14 empty)
```

Filter the empty ones - see the [models lesson](/langchain/01-models/) for why a thinking model sends them.

### `astream_log`: the tokens plus the steps

There is **no synchronous `stream_log`** on a Runnable in this version - only `astream_log`:

```python
patches = [patch async for patch in chain.astream_log({"topic": "the water cycle"})]
print(type(patches[0]).__name__)
```

```
  patches -> 169
  first patch type -> RunLogPatch
```

The patches describe what *changed*, not the whole state - so you cannot index them like dictionaries.

### `astream_events`: the same, with payloads

```python
events = [event async for event in chain.astream_events({"topic": "the water cycle"})]
kinds = sorted({event["event"] for event in events})
```

```
  event kinds -> ['on_chain_end', 'on_chain_start', 'on_chain_stream', 'on_chat_model_end', 'on_chat_model_start', 'on_chat_model_stream', 'on_parser_end', 'on_parser_start', 'on_parser_stream', 'on_prompt_end', 'on_prompt_start']
```

Every kind of event in the chain, in one list. This is the richest view, and it is what you want for a progress indicator that says which step is running.

### What a server does with this

A streaming endpoint does exactly this:

1. take the request,
2. stream the events out as they happen,
3. keep the connection open.

**The chain is the same. The transport is the only difference.**

An agent adds one thing: it can stream the messages it produces, not just the final text. The user sees "searching the knowledge base" before they see the answer.

---

## What to take away

- **Secrets come from the environment.** A missing one is a `SystemExit` with a message, not a `KeyError`.
- **Print the model id and base URL if you want to. Never the key.**
- **Your laptop and production differ only in the environment.** If the code has to change, the value was in the wrong place.
- **There is no synchronous `stream_log`** - use `astream_log` or `astream_events`.
- **A streaming endpoint is the same chain with a different transport.**

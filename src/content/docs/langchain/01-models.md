---
title: "LangChain: Models and providers"
description: Which API a model call actually uses, why the model name decides it, and what the parameters really do
date: 2026-12-02
sidebar:
  order: 3
---

# LangChain: Models and providers

> **Audience:** Anyone who has wired up a model, got a confusing error, and wants to know what the client is actually doing.

Everything below came from four scripts in `course/01_models/`. The model was a "thinking" model on an OpenAI-compatible endpoint, so some of the details are specific to that setup - and some of them are not, which is the interesting part.

---

## Table of Contents

1. [The object you are holding](#1-the-object-you-are-holding)
2. [Which API gets called](#2-which-api-gets-called)
3. [Reasoning tokens and empty chunks](#3-reasoning-tokens-and-empty-chunks)
4. [The parameters that matter](#4-the-parameters-that-matter)

---

## 1. The object you are holding

`ChatOpenAI` is the client. It holds the endpoint, the model id, and the settings that shape every call.

```python
from _common import chat_model

model = chat_model()

print("  class   ->", type(model).__name__)
print("  model id->", model.model_name)
print("  base url->", model.openai_api_base)
print("  temperature       ->", model.temperature)
print("  request timeout   ->", model.request_timeout)
print("  max_retries       ->", model.max_retries)
print("  use_responses_api ->", model.use_responses_api)
print("  max_tokens        ->", model.max_tokens)
```

Output from a real run:

```
  class   -> ChatOpenAI
  model id-> <your-model-id>
  base url-> <your-base-url>
  temperature       -> 0.0
  request timeout   -> 600.0
  max_retries       -> 2
  use_responses_api -> False
  max_tokens        -> None
```

Two things to notice.

**`temperature` is not the same as "no temperature".** The factory sets it to `0` deliberately. Most models are still not fully deterministic at `0` - the token boundaries shift between runs - but it removes the largest source of variation.

**`use_responses_api` is `False` because the factory says so**, and that matters more than it looks. The next section is about why.

The same model, different settings, is a different object:

```python
chatty = chat_model(temperature=0.9, max_tokens=50)
```

```
  temperature       -> 0.9
  max_tokens        -> 50
  model id          -> <your-model-id>
```

---

## 2. Which API gets called

OpenAI has two chat APIs: `/v1/chat/completions` and `/v1/responses`. Most OpenAI-compatible servers implement only the first.

LangChain decides between them **from the model name and the request payload - never from `base_url`**. That is the trap. You can point a client at a server that only speaks one API, and LangChain can still send the request to the other one.

The rule, read from `langchain_openai/chat_models/base.py`:

```python
_RESPONSES_API_ONLY_PREFIXES = (
    "gpt-5-pro",
    "gpt-5.2-pro",
    "gpt-5.4-pro",
    "gpt-5.5-pro",
    "gpt-5.6-sol",
)


def _model_prefers_responses_api(model_name: str | None) -> bool:
    if not model_name:
        return False
    return model_name.startswith(_RESPONSES_API_ONLY_PREFIXES) or "codex" in model_name
```

A name that starts with one of those prefixes, or contains `codex`, goes to `/v1/responses` - whatever `base_url` says.

You can watch the decision happen:

```python
probe = ChatOpenAI(model=name, base_url=base_url, api_key=api_key)
uses_responses = probe._use_responses_api({})
```

Same `base_url` for every row, only the model name changes:

```
  <your-model-id>   -> responses_api=False
  gpt-4o             -> responses_api=False
  o3-mini            -> responses_api=False
  gpt-5              -> responses_api=False
  codex-mini         -> responses_api=True <- Responses API
  gpt-5-pro          -> responses_api=True <- Responses API
```

So the fix is to pin it:

```python
ChatOpenAI(..., use_responses_api=False)
```

`False` is a bool, so `_use_responses_api` returns it immediately and never looks at the model name at all:

```
  codex-mini         -> responses_api=False (pinned)
  gpt-5-pro          -> responses_api=False (pinned)
```

**Pin it explicitly.** The cost is one argument; the benefit is that you never have to think about which model ids your endpoint happens to serve.

### A wrong model id fails early

The endpoint validates the model id before generating anything:

```
   OpenAIInvalidRequestError
   Error code: 400 - invalid params, unknown model 'not-a-real-model' (2013)
```

That is a good failure - it costs nothing and tells you exactly what is wrong. It is much better than the alternative, where the model id is fine but the API is wrong and you get a 404 on a URL you never meant to call.

---

## 3. Reasoning tokens and empty chunks

This endpoint is a *thinking* model. Its reasoning tokens arrive as chunks whose `content` is an empty string.

```python
chunks = list(model.stream("Count from 1 to 5."))
for index, chunk in enumerate(chunks):
    print(f"  chunk {index:2}  type={type(chunk.content).__name__:6}  {chunk.content!r}")
```

Real output:

```
  chunk  0  type=str     ''
  chunk  1  type=str     ''
  chunk  2  type=str     '1, 2, 3, '
  chunk  3  type=str     '4, 5.'
  chunk  4  type=str     ''
  chunk  5  type=str     ''
  chunk  6  type=str     ''
  -> 7 chunks, 5 of them carry no text
```

Seven chunks, and five of them are empty. If you count chunks without filtering, every count you report is wrong.

The same stream through a chain:

```
  chain: 49 chunks (14 empty), first content at 0.91s, last at 1.46s
```

The counts vary between runs. What does not vary is the shape: **a chunk count is only meaningful if you say which chunks you counted.**

The good news is that the answer is complete either way:

```
  joining everything   -> The Sahara is the vast, hot desert that covers much of North Africa.
  joining text only    -> The Sahara is the vast, hot desert that covers much of North Africa.
  identical?           -> True
```

So filtering is for *counting and display*, not for correctness.

---

## 4. The parameters that matter

### Temperature

```python
for temperature in [0.0, 1.0]:
    model = chat_model(temperature=temperature)
    print(model.invoke("Name one mineral and nothing else.").content)
```

```
  temperature=0.0
    Quartz
  temperature=1.0
    Quartz
```

Both gave the same answer here, because the question has one obvious answer. Temperature is a dial on how *varied* the output may be, not a dial on quality.

### max_tokens

This one surprised me, so it is worth showing:

```python
for cap in [12, 64, 256]:
    capped = chat_model(max_tokens=cap)
    print(cap, repr(capped.invoke("Write a long paragraph about the water cycle.").content))
```

```
  max_tokens=  12 -> ''
  max_tokens=  64 -> 'The water cycle is a continuous process...'
  max_tokens= 256 -> 'The water cycle is a fundamental...'
```

**The budget covers reasoning tokens too.** A cap of 12 left nothing for the answer at all - the model spent the whole budget thinking, and returned an empty string.

This is worth knowing before you tune `max_tokens` for cost. You are not just capping the visible answer.

### Timeout

```python
slow = chat_model(timeout=5)
slow.invoke("Write a 5000 word essay about industrial farming.")
```

```
  failed after 16.60s
   OpenAITimeoutError
   Request timed out.
```

Five seconds per request, but it took sixteen. The SDK retried twice before giving up. So the timeout is **per attempt**, not per call - and `max_retries` multiplies your worst-case latency.

### max_retries vs with_retry

These are different things and it is easy to confuse them:

| | Where it lives | What it retries |
| --- | --- | --- |
| `max_retries=2` | the OpenAI SDK client | transport failures, 429s, 5xx |
| `.with_retry(...)` | LangChain, on the Runnable | the **whole chain**, including your own code |

A tool that raises a `RuntimeError` is not retried by `max_retries`. It is retried by `with_retry`.

---

## What to take away

- **Pin `use_responses_api=False`.** The API choice comes from the model name, not the base URL.
- **Filter empty chunks** before you count or print them. Thinking models send them.
- **`max_tokens` includes reasoning.** A small cap can leave you with nothing.
- **The timeout is per attempt.** `max_retries` multiplies your worst case.
- **Never put the key in the source.** The factory reads the environment, and the endpoint's model id and base URL are the only things worth printing.

---
title: "LangChain: Models and providers"
description: Which API a model call actually uses, why the model name decides it, and what the parameters really do
date: 2026-12-02
sidebar:
  order: 3
---

# LangChain: Models and providers

> **Audience:** Anyone who has wired up a model, got a confusing error, and wants to know what the client is actually doing.

Part of the [LangChain course](/langchain/00-course-map/). Four scripts in `course/01_models/`. **Every lesson below shows the whole script**, so you can copy one block into a file and run it - the command is printed above it.

The model id and the base URL are printed as placeholders here. The script prints your own; the published article does not name your endpoint.

---

## Table of Contents

1. [The object you are holding](#1-the-object-you-are-holding)
2. [Which API gets called](#2-which-api-gets-called)
3. [Reasoning tokens and empty chunks](#3-reasoning-tokens-and-empty-chunks)
4. [The parameters that matter](#4-the-parameters-that-matter)

---

## 1. The object you are holding

`ChatOpenAI` is the client. It holds the endpoint, the model id, and the settings that shape every call.

The script - `course/01_models/00_the_model.py`:

```bash
uv run python course/01_models/00_the_model.py
```

```python
"""What the model factory actually builds.

Prints the settings that shape every single call, so there is nothing hidden
behind `chat_model()`.

    uv run python course/01_models/00_the_model.py
"""

from __future__ import annotations

from _common import chat_model, public_base_url, public_model_name


def main() -> None:
    model = chat_model()

    # --- 1. the object -------------------------------------------------------
    print("== 1. the object ==")
    print("  class   ->", type(model).__name__)
    print("  model id->", public_model_name())
    print("  base url->", public_base_url())

    # --- 2. the settings that shape every call ------------------------------
    print("\n== 2. the settings that shape every call ==")
    print("  temperature       ->", model.temperature)
    print("  request timeout   ->", model.request_timeout)
    print("  max_retries       ->", model.max_retries)
    print("  use_responses_api ->", model.use_responses_api)
    print("  max_tokens        ->", model.max_tokens)

    # --- 3. the same model, different settings ------------------------------
    print("\n== 3. the same model, different settings ==")
    chatty = chat_model(temperature=0.9, max_tokens=50)
    print("  temperature       ->", chatty.temperature)
    print("  max_tokens        ->", chatty.max_tokens)
    print("  model id          ->", public_model_name())
    print("  (same endpoint, same model - only the settings changed)")

    # --- 4. one real call ----------------------------------------------------
    print("\n== 4. one real call ==")
    reply = model.invoke("Reply with exactly: hello")
    print("  reply type ->", type(reply).__name__)
    print("  reply      ->", reply.content)


if __name__ == "__main__":
    main()
```

Two things to notice.

**`temperature` is not the same as "no temperature".** The factory sets it to `0` deliberately. Most models are still not fully deterministic at `0` - the token boundaries shift between runs - but it removes the largest source of variation.

**`use_responses_api` is `False` because the factory says so**, and that matters more than it looks. The next section is about why.

```
== 1. the object ==
  class   -> ChatOpenAI
  model id-> <your-model-id>
  base url-> <your-base-url>

== 2. the settings that shape every call ==
  temperature       -> 0.0
  request timeout   -> 600.0
  max_retries       -> 2
  use_responses_api -> False
  max_tokens        -> None

== 3. the same model, different settings ==
  temperature       -> 0.9
  max_tokens        -> 50
  model id          -> <your-model-id>
  (same endpoint, same model - only the settings changed)

== 4. one real call ==
  reply type -> AIMessage
  reply      -> hello
```

The same model, different settings, is a different object:

```python
chatty = chat_model(temperature=0.9, max_tokens=50)
```

---

## 2. Which API gets called

OpenAI has two chat APIs: `/v1/chat/completions` and `/v1/responses`. Most OpenAI-compatible servers implement only the first.

LangChain decides between them **from the model name and the request payload - never from `base_url`**. That is the trap. You can point a client at a server that only speaks one API, and LangChain can still send the request to the other one.

The script - `course/01_models/01_responses_api.py`:

```bash
uv run python course/01_models/01_responses_api.py
```

```python
"""How LangChain decides between the Chat Completions API and the Responses API.

The decision is made from the *model name* and the request payload - never
from `base_url`. So an endpoint that only speaks `/v1/chat/completions` can be
sent to `/v1/responses` by accident.

    uv run python course/01_models/01_responses_api.py
"""

from __future__ import annotations

import os

from dotenv import load_dotenv
from langchain_openai import ChatOpenAI

from _common import REPO_ROOT, chat_model, public_base_url, public_model_name

load_dotenv(REPO_ROOT / ".env")


def main() -> None:
    base_url = os.environ["LAB_LLM_BASE_URL"]
    api_key = os.environ["LAB_LLM_API_KEY"]

    # --- 1. the rule, read from the source ---------------------------------
    print("== 1. the rule, read from the source ==")
    print("  langchain_openai/chat_models/base.py")
    print("    _RESPONSES_API_ONLY_PREFIXES = ('gpt-5-pro', 'gpt-5.2-pro',")
    print("                                 'gpt-5.4-pro', 'gpt-5.5-pro',")
    print("                                 'gpt-5.6-sol')")
    print("    _model_prefers_responses_api(name)")
    print("        -> name.startswith(_RESPONSES_API_ONLY_PREFIXES)")
    print("        or 'codex' in name")
    print("  A name that starts with one of those prefixes - or contains")
    print("  'codex' - is routed to /v1/responses no matter what base_url says.")

    # --- 2. the decision, made at request time ------------------------------
    print("\n== 2. the decision, made at request time ==")
    print("  Same base_url for every row. Only the model name changes.")
    names = [
        public_model_name(),
        "gpt-4o",
        "o3-mini",
        "gpt-5",
        "codex-mini",
        "gpt-5-pro",
    ]
    for name in names:
        # No `use_responses_api` here, so LangChain infers it from the name.
        probe = ChatOpenAI(model=name, base_url=base_url, api_key=api_key)
        uses_responses = probe._use_responses_api({})
        marker = "<- Responses API" if uses_responses else ""
        print(f"  {name:20} -> responses_api={uses_responses} {marker}")

    # --- 3. pinning the API --------------------------------------------------
    print("\n== 3. pinning the API ==")
    print("  chat_model() sets use_responses_api=False explicitly.")
    print("  That is a bool, so _use_responses_api returns it straight away")
    print("  and never looks at the model name at all.")
    for name in ["codex-mini", "gpt-5-pro"]:
        pinned = ChatOpenAI(
            model=name,
            base_url=base_url,
            api_key=api_key,
            use_responses_api=False,
        )
        print(f"  {name:20} -> responses_api={pinned._use_responses_api({})} (pinned)")
    print("  use_responses_api ->", chat_model().use_responses_api)
    print("  base url in use  ->", public_base_url())
    print("  api key          -> read from the environment, never printed")

    # --- 4. what a wrong model id costs -------------------------------------
    print("\n== 4. what a wrong model id costs ==")
    print("  The endpoint checks the model id. An id it does not serve is")
    print("  rejected before any generation happens:")
    wrong = ChatOpenAI(
        model="not-a-real-model",
        base_url=base_url,
        api_key=api_key,
        use_responses_api=False,
    )
    try:
        wrong.invoke("hello")
    except Exception as error:
        print("  ", type(error).__name__)
        print("  ", str(error).splitlines()[0][:160])


if __name__ == "__main__":
    main()
```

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

```
== 1. the rule, read from the source ==
  langchain_openai/chat_models/base.py
    _RESPONSES_API_ONLY_PREFIXES = ('gpt-5-pro', 'gpt-5.2-pro',
                                 'gpt-5.4-pro', 'gpt-5.5-pro',
                                 'gpt-5.6-sol')
    _model_prefers_responses_api(name)
        -> name.startswith(_RESPONSES_API_ONLY_PREFIXES)
        or 'codex' in name
  A name that starts with one of those prefixes - or contains
  'codex' - is routed to /v1/responses no matter what base_url says.

== 2. the decision, made at request time ==
  Same base_url for every row. Only the model name changes.
  <your-model-id>      -> responses_api=False 
  gpt-4o               -> responses_api=False 
  o3-mini              -> responses_api=False 
  gpt-5                -> responses_api=False 
  codex-mini           -> responses_api=True <- Responses API
  gpt-5-pro            -> responses_api=True <- Responses API

== 3. pinning the API ==
  chat_model() sets use_responses_api=False explicitly.
  That is a bool, so _use_responses_api returns it straight away
  and never looks at the model name at all.
  codex-mini           -> responses_api=False (pinned)
  gpt-5-pro            -> responses_api=False (pinned)
  use_responses_api -> False
  base url in use  -> <your-base-url>
  api key          -> read from the environment, never printed

== 4. what a wrong model id costs ==
  The endpoint checks the model id. An id it does not serve is
  rejected before any generation happens:
   OpenAIInvalidRequestError
   Error code: 400 - invalid params, unknown model 'not-a-real-model' (2013)
```

### Pin it explicitly

```python
ChatOpenAI(..., use_responses_api=False)
```

`False` is a bool, so `_use_responses_api` returns it immediately and never looks at the model name at all.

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

The script - `course/01_models/02_reasoning_tokens.py`:

```bash
uv run python course/01_models/02_reasoning_tokens.py
```

```python
"""Why a stream from this model contains chunks with no text.

The endpoint is a "thinking" model. Its reasoning tokens arrive as chunks
whose `content` is an empty string. Count them and every count is wrong.

    uv run python course/01_models/02_reasoning_tokens.py
"""

from __future__ import annotations

from langchain_core.output_parsers import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate

from _common import chat_model, show, timed


def main() -> None:
    model = chat_model()
    prompt = ChatPromptTemplate.from_template("Write a short paragraph about {topic}.")

    # --- 1. what the raw stream looks like ----------------------------------
    print("== 1. the raw stream, chunk by chunk ==")
    chunks = list(model.stream("Count from 1 to 5."))
    for index, chunk in enumerate(chunks):
        content = chunk.content
        print(f"  chunk {index:2}  type={type(content).__name__:6}  {content!r}")
    empty = sum(1 for chunk in chunks if not chunk.content)
    print(f"  -> {len(chunks)} chunks, {empty} of them carry no text")

    # --- 2. the same stream, through a chain -------------------------------
    print("\n== 2. the same stream, through a chain ==")
    chain = prompt | model | StrOutputParser()
    show("chain", timed(chain.stream({"topic": "the water cycle"})))

    # --- 3. counting only the chunks that carry text ------------------------
    print("\n== 3. counting only the chunks that carry text ==")
    raw = list(model.stream("Write one sentence about the Sahara."))
    with_text = [chunk for chunk in raw if chunk.content]
    print(f"  raw chunks          -> {len(raw)}")
    print(f"  chunks with text    -> {len(with_text)}")
    print(f"  empty reasoning ones-> {len(raw) - len(with_text)}")
    print("  A chunk count is only meaningful if you say which chunks you counted.")

    # --- 4. the joined answer is complete either way ------------------------
    print("\n== 4. the joined answer is complete either way ==")
    joined_all = "".join(str(chunk.content) for chunk in raw)
    joined_text = "".join(str(chunk.content) for chunk in with_text)
    print("  joining everything   ->", joined_all[:90])
    print("  joining text only    ->", joined_text[:90])
    print("  identical?           ->", joined_all == joined_text)


if __name__ == "__main__":
    main()
```

```
== 1. the raw stream, chunk by chunk ==
  chunk  0  type=str     ''
  chunk  1  type=str     '1, 2, 3, 4, 5.'
  chunk  2  type=str     ''
  chunk  3  type=str     ''
  chunk  4  type=str     ''
  -> 5 chunks, 4 of them carry no text

== 2. the same stream, through a chain ==
  [ 1.56s] 'The water cycle i'
  [ 1.58s] 's the continuous mov'
  [ 1.60s] 'ement of water th'
  [ 1.64s] 'rough Earth’s atmos'
  [ 1.72s] 'phere, land, and o'
  ... 11 more chunks ...
  chain: 32 chunks (16 empty), first content at 1.56s, last at 2.38s

== 3. counting only the chunks that carry text ==
  raw chunks          -> 19
  chunks with text    -> 12
  empty reasoning ones-> 7
  A chunk count is only meaningful if you say which chunks you counted.

== 4. the joined answer is complete either way ==
  joining everything   -> The Sahara is the vast hot desert that stretches across most of North Africa, covering are
  joining text only    -> The Sahara is the vast hot desert that stretches across most of North Africa, covering are
  identical?           -> True
```

Seven chunks, and five of them are empty. If you count chunks without filtering, every count you report is wrong.

The counts vary between runs. What does not vary is the shape: **a chunk count is only meaningful if you say which chunks you counted.**

The good news is that the answer is complete either way - joining everything and joining only the text give the same string. So filtering is for *counting and display*, not for correctness.

---

## 4. The parameters that matter

The script - `course/01_models/03_parameters.py`:

```bash
uv run python course/01_models/03_parameters.py
```

```python
"""The parameters that change what comes back: temperature, max_tokens, timeout.

    uv run python course/01_models/03_parameters.py
"""

from __future__ import annotations

import time

from _common import chat_model


def main() -> None:
    # --- 1. temperature 0 is not the same as "no temperature" ----------------
    print("== 1. temperature ==")
    for temperature in [0.0, 1.0]:
        model = chat_model(temperature=temperature)
        print(f"  temperature={temperature}")
        print("   ", model.invoke("Name one mineral and nothing else.").content)

    # --- 2. max_tokens caps the answer --------------------------------------
    print("\n== 2. max_tokens caps the answer ==")
    print("  The budget covers reasoning tokens too, so a small cap can")
    print("  leave nothing for the answer at all.")
    for cap in [12, 64, 256]:
        capped = chat_model(max_tokens=cap)
        answer = capped.invoke("Write a long paragraph about the water cycle.")
        print(f"  max_tokens={cap:4} -> {answer.content!r}")

    # --- 3. timeout is per request, not per chain ----------------------------
    print("\n== 3. timeout is per request ==")
    slow = chat_model(timeout=5)
    start = time.time()
    try:
        slow.invoke("Write a 5000 word essay about industrial farming.")
        print(f"  finished in {time.time() - start:.2f}s")
    except Exception as error:
        print(f"  failed after {time.time() - start:.2f}s")
        print("  ", type(error).__name__)
        print("  ", str(error).splitlines()[0][:140])
        print("   -> the SDK retried twice before giving up")
        print("   -> raise LAB_LLM_TIMEOUT_S, or pass timeout= to chat_model()")

    # --- 4. max_retries is handled by the SDK, not by LangChain --------------
    print("\n== 4. max_retries ==")
    print("  chat_model() sets max_retries=2 on the client.")
    print("  That is the OpenAI SDK retrying transport and 429/5xx failures.")
    print("  It is not the same thing as Runnable.with_retry, which retries")
    print("  the whole chain including your own code.")


if __name__ == "__main__":
    main()
```

```
== 1. temperature ==
  temperature=0.0
    Quartz
  temperature=1.0
    Quartz

== 2. max_tokens caps the answer ==
  The budget covers reasoning tokens too, so a small cap can
  leave nothing for the answer at all.
  max_tokens=  12 -> ''
  max_tokens=  64 -> ''
  max_tokens= 256 -> 'The water cycle, also known as the hydrologic cycle, is the continuous movement of water through the Earth’s atmosphere, land, surface waters, and underground. It begins primarily with evaporation, when the Sun’s heat causes liquid water in oceans, lakes, rivers, puddles, and soil to turn into water vapor and rise into the atmosphere. Plants also contribute to this process through transpiration, releasing water vapor through tiny openings in their leaves, while evaporation from the ground and the surfaces of water bodies adds additional moisture to the air. As the water vapor rises and encounters cooler air, it condenses into tiny droplets, forming clouds; this process is called condensation. When the droplets or ice crystals in clouds become heavy enough,'

== 3. timeout is per request ==
  failed after 16.44s
   OpenAITimeoutError
   Request timed out.
   -> the SDK retried twice before giving up
   -> raise LAB_LLM_TIMEOUT_S, or pass timeout= to chat_model()

== 4. max_retries ==
  chat_model() sets max_retries=2 on the client.
  That is the OpenAI SDK retrying transport and 429/5xx failures.
  It is not the same thing as Runnable.with_retry, which retries
  the whole chain including your own code.
```

Three things to take from it.

**Temperature is a dial on how *varied* the output may be, not a dial on quality.** The two runs above can give the same answer, because the question has one obvious answer.

**The budget covers reasoning tokens too.** A small cap of `max_tokens` can leave nothing for the answer at all - the model spent the whole budget thinking, and returned an empty string. This is worth knowing before you tune `max_tokens` for cost. You are not just capping the visible answer.

**The timeout is per attempt, not per call.** Five seconds per request, but it took longer, because the SDK retried twice before giving up. So `max_retries` multiplies your worst-case latency.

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

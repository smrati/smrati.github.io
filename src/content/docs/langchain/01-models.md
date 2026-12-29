---
title: "LangChain: Models and providers"
description: "Which API a model call actually uses, why the model name decides it, and what the parameters really do"
date: 2026-12-29
sidebar:
  order: 3
---

# LangChain: Models and providers

> **Audience:** Anyone who has wired up a model, got a confusing error, and wants to know what the client is actually doing.

Part of the [LangChain course](/langchain/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output shown above it.

`ChatOpenAI` is the client: it holds the endpoint, the model id, and the settings that shape every call. This tutorial looks at what that object actually contains, how LangChain chooses between the Chat Completions and Responses APIs, why a thinking model streams chunks with no text, and which parameters change what comes back.

The model id and base URL are printed as placeholders here. Your scripts can print your own values locally; the published article does not name your endpoint.

---

## Table of Contents

1. [Setup](#1-setup)
2. [The object you are holding](#2-the-object-you-are-holding)
3. [Which API gets called](#3-which-api-gets-called)
4. [Reasoning tokens and empty chunks](#4-reasoning-tokens-and-empty-chunks)
5. [The parameters that matter](#5-the-parameters-that-matter)
6. [What to take away](#6-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.10 or newer
- [uv](https://docs.astral.sh/uv/) (or pip/venv — the imports are the same)
- An OpenAI-compatible API endpoint and API key (the scripts in this tutorial call the endpoint)

### Install dependencies

```bash
uv init langchain-models-demo
cd langchain-models-demo
uv add python-dotenv langchain-openai langchain-core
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

This works with any OpenAI-compatible provider — change only the three `.env` values. The full scripts in this tutorial add `use_responses_api=False` explicitly (see section 3), and each script sets only the parameters it is demonstrating.

:::note
Model wording, token counts, and streaming chunk counts can vary between runs. The expected outputs below are from actual runs of the full scripts; each full script has `assert` lines for the stable facts. Focus snippets assume the shared `model` setup above, the imports shown in the full script, and any helpers defined there.
:::

---

## 2. The object you are holding

`ChatOpenAI` is the client. It holds the endpoint, the model id, and the settings that shape every call.

`01_the_model.py` — focus on the settings stored on the client:

```python
model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
    temperature=0,
    timeout=600,
    max_retries=2,
    use_responses_api=False,
)
print(model.temperature, model.request_timeout, model.max_retries)
```

Expected output (`uv run 01_the_model.py`, the final reply wording can vary, full script below):

```text
class: ChatOpenAI
model id: <your-model-id>
base url: <your-base-url>
temperature: 0.0
request timeout: 600.0
max_retries: 2
use_responses_api: False
max_tokens: None
chatty temperature: 0.9
chatty max_tokens: 50
reply type: AIMessage
reply: hello
```

What to notice:

- **`temperature` is not the same as "no temperature".** Setting it to `0` deliberately removes the largest source of variation. Most models are still not fully deterministic at `0` — token boundaries can shift between runs — but it is a sensible default.
- **`use_responses_api` is `False` because we passed it explicitly.** That matters more than it looks; section 3 explains why.
- **The same model with different settings is a different object.** `chatty` has `temperature=0.9` and `max_tokens=50`; the endpoint and model id are unchanged.
- `request_timeout` is `600.0` because we passed `timeout=600`, and `max_retries=2` is stored on the client.
- The script prints placeholders for the model id and base URL, never the real key.

<details>
<summary>Full runnable script: <code>01_the_model.py</code></summary>

```python
import os

from dotenv import load_dotenv
from langchain_openai import ChatOpenAI

load_dotenv()

model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
    temperature=0,
    timeout=600,
    max_retries=2,
    use_responses_api=False,
)

print("class:", type(model).__name__)
print("model id: <your-model-id>")
print("base url: <your-base-url>")
print("temperature:", model.temperature)
print("request timeout:", model.request_timeout)
print("max_retries:", model.max_retries)
print("use_responses_api:", model.use_responses_api)
print("max_tokens:", model.max_tokens)

chatty = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
    temperature=0.9,
    max_tokens=50,
    use_responses_api=False,
)
print("chatty temperature:", chatty.temperature)
print("chatty max_tokens:", chatty.max_tokens)

reply = model.invoke("Reply with exactly: hello")
print("reply type:", type(reply).__name__)
print("reply:", reply.content)
assert "hello" in reply.content.lower()
```

</details>

---

## 3. Which API gets called

OpenAI has two chat APIs: `/v1/chat/completions` and `/v1/responses`. Most OpenAI-compatible servers implement only the first.

LangChain decides between them **from the model name and the request payload — never from `base_url`**. That is the trap. You can point a client at a server that only speaks one API, and LangChain can still send the request to the other one.

In `langchain_openai/chat_models/base.py`, a model name that starts with one of `("gpt-5-pro", "gpt-5.2-pro", "gpt-5.4-pro", "gpt-5.5-pro", "gpt-5.6-sol")` — or contains `"codex"` — is routed to `/v1/responses` whatever `base_url` says.

`02_responses_api.py` — focus on inferring the API from the name, then pinning it:

```python
probe = ChatOpenAI(base_url=base_url, api_key=api_key, model="codex-mini")
print(probe._use_responses_api({}))  # True: inferred from the model name

pinned = ChatOpenAI(
    base_url=base_url,
    api_key=api_key,
    model="codex-mini",
    use_responses_api=False,
)
print(pinned._use_responses_api({}))  # False: pinned
```

Expected output (`uv run 02_responses_api.py`, the error text is provider-specific, full script below):

```text
== inferred from the model name ==
<your-model-id>      -> responses_api=False
gpt-4o               -> responses_api=False
codex-mini           -> responses_api=True
gpt-5-pro            -> responses_api=True

== pinned explicitly ==
codex-mini           -> responses_api=False (pinned)
gpt-5-pro            -> responses_api=False (pinned)

== wrong model id ==
OpenAIInvalidRequestError
Error code: 400 - invalid params, unknown model 'not-a-real-model' (2013)
```

What to notice:

- **The decision is made from the model name, not `base_url`.** Every row above uses the same `base_url`; only the model name changes.
- **A bool wins immediately.** Passing `use_responses_api=False` makes `_use_responses_api` return `False` straight away — it never looks at the model name at all.
- **Pin it explicitly.** The cost is one argument; the benefit is that you never have to think about which model ids your endpoint happens to serve.
- **A wrong model id fails early.** The endpoint validates the model id before generating anything and returns an error that costs nothing — much better than a 404 on a URL you never meant to call.
- `_use_responses_api({})` is an internal helper; the script uses it only to inspect the decision locally. The last step makes one real request with a bad model id to show the early failure.

<details>
<summary>Full runnable script: <code>02_responses_api.py</code></summary>

```python
import os

from dotenv import load_dotenv
from langchain_openai import ChatOpenAI

load_dotenv()

base_url = os.environ["LAB_LLM_BASE_URL"]
api_key = os.environ["LAB_LLM_API_KEY"]

print("== inferred from the model name ==")
for name in ["<your-model-id>", "gpt-4o", "codex-mini", "gpt-5-pro"]:
    probe = ChatOpenAI(base_url=base_url, api_key=api_key, model=name)
    uses_responses = probe._use_responses_api({})
    print(f"{name:20} -> responses_api={uses_responses}")
    if name == "codex-mini":
        assert uses_responses is True

print("\n== pinned explicitly ==")
for name in ["codex-mini", "gpt-5-pro"]:
    pinned = ChatOpenAI(
        base_url=base_url,
        api_key=api_key,
        model=name,
        use_responses_api=False,
    )
    uses_responses = pinned._use_responses_api({})
    print(f"{name:20} -> responses_api={uses_responses} (pinned)")
    assert uses_responses is False

print("\n== wrong model id ==")
wrong = ChatOpenAI(
    base_url=base_url,
    api_key=api_key,
    model="not-a-real-model",
    use_responses_api=False,
)
try:
    wrong.invoke("hello")
except Exception as error:
    print(type(error).__name__)
    print(str(error).splitlines()[0][:120])
```

</details>

---

## 4. Reasoning tokens and empty chunks

This endpoint is a *thinking* model. Its reasoning tokens arrive as chunks whose `content` is an empty string.

`03_reasoning_tokens.py` — focus on filtering out empty chunks:

```python
chunks = list(model.stream("Count from 1 to 5."))
with_text = [chunk for chunk in chunks if chunk.content]
print(f"total={len(chunks)}, with text={len(with_text)}")
assert "".join(str(chunk.content) for chunk in chunks) == "".join(
    str(chunk.content) for chunk in with_text
)
```

Expected output (`uv run 03_reasoning_tokens.py`, chunk counts vary between runs, full script below):

```text
== raw stream ==
chunk  0 str   ''
chunk  1 str   ''
chunk  2 str   '1, 2, 3, 4, 5.'
chunk  3 str   ''
chunk  4 str   ''
chunk  5 str   ''
total: 6, empty: 5
joined equal: True

== through a chain ==
chain chunks: 38
chain chars: 275
preview: The water cycle is the continuous movement of water through 
```

What to notice:

- **Many chunks carry no text.** The reasoning tokens show up as chunks with `content == ''`, so a raw chunk count is misleading.
- **A chunk count is only meaningful if you say which chunks you counted.** Count `chunks` or `with_text`, never an unlabelled mixture.
- **The joined answer is complete either way.** Joining everything and joining only the text-only chunks give the same string; `assert` checks that. Filtering is for counting and display, not correctness.
- **The same happens through a chain.** With `StrOutputParser`, the streamed chunks still include empty strings; joining them gives the full answer.

<details>
<summary>Full runnable script: <code>03_reasoning_tokens.py</code></summary>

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
    temperature=0,
    use_responses_api=False,
)

print("== raw stream ==")
chunks = list(model.stream("Count from 1 to 5."))
for index, chunk in enumerate(chunks):
    print(f"chunk {index:2} {type(chunk.content).__name__:5} {chunk.content!r}")
with_text = [chunk for chunk in chunks if chunk.content]
print(f"total: {len(chunks)}, empty: {len(chunks) - len(with_text)}")
assert len(with_text) >= 1

joined_all = "".join(str(chunk.content) for chunk in chunks)
joined_text = "".join(str(chunk.content) for chunk in with_text)
print("joined equal:", joined_all == joined_text)
assert joined_all == joined_text

print("\n== through a chain ==")
prompt = ChatPromptTemplate.from_template("Write a short paragraph about {topic}.")
chain = prompt | model | StrOutputParser()
streamed = list(chain.stream({"topic": "the water cycle"}))
text = "".join(streamed)
print("chain chunks:", len(streamed))
print("chain chars:", len(text))
print("preview:", text[:60])
assert len(text) > 0
```

</details>

---

## 5. The parameters that matter

Temperature, `max_tokens`, `timeout`, and `max_retries` are the settings you will tune first.

`04_parameters.py` — focus on capping the answer with `max_tokens`:

```python
for cap in [12, 64, 256]:
    capped = ChatOpenAI(
        base_url=os.environ["LAB_LLM_BASE_URL"],
        api_key=os.environ["LAB_LLM_API_KEY"],
        model=os.environ["LAB_LLM_MODEL"],
        use_responses_api=False,
        max_tokens=cap,
    )
    answer = capped.invoke("Write one sentence about the water cycle.")
    print(cap, len(answer.content), answer.content[:40])
```

Expected output (`uv run 04_parameters.py`, model wording and lengths vary between runs, full script below):

```text
== temperature ==
temperature=0.0: Quartz
temperature=1.0: Quartz

== max_tokens ==
max_tokens=  12 ->  82 chars: 'Water continuously cycles through evaporation, con'
max_tokens=  64 -> 130 chars: 'Water continuously circulates between Earth’s surf'
max_tokens= 256 -> 143 chars: 'The water cycle continuously moves water through t'

== timeout and retries ==
request timeout: 5.0
max_retries: 2
```

What to notice:

- **Temperature is a dial on how *varied* the output may be, not a dial on quality.** The two runs above can give the same answer because the question has one obvious answer. Lower temperature reduces variation; it does not guarantee identical output.
- **`max_tokens` caps the visible answer.** On thinking models the budget may also cover reasoning tokens, so a small cap can leave nothing for the answer at all. That depends on the provider and model — in this run each cap returned some text, with longer output for larger caps.
- **The timeout is per attempt, not per call.** The SDK retries transport failures, so `max_retries` multiplies your worst-case latency. `request_timeout` shows the per-request timeout; `max_retries=2` means up to two retries after the first attempt.
- **`max_retries` is handled by the SDK, not by LangChain** — see the table below.

### `max_retries` vs `with_retry`

These are different things and it is easy to confuse them:

| | Where it lives | What it retries |
| --- | --- | --- |
| `max_retries=2` | the OpenAI SDK client | transport failures, 429s, 5xx |
| `.with_retry(...)` | LangChain, on the Runnable | the **whole chain**, including your own code |

A tool that raises a `RuntimeError` is not retried by `max_retries`. It is retried by `with_retry`.

<details>
<summary>Full runnable script: <code>04_parameters.py</code></summary>

```python
import os

from dotenv import load_dotenv
from langchain_openai import ChatOpenAI

load_dotenv()


def make_model(**kwargs):
    options = {
        "base_url": os.environ["LAB_LLM_BASE_URL"],
        "api_key": os.environ["LAB_LLM_API_KEY"],
        "model": os.environ["LAB_LLM_MODEL"],
        "use_responses_api": False,
    }
    options.update(kwargs)
    return ChatOpenAI(**options)


print("== temperature ==")
for temperature in [0.0, 1.0]:
    model = make_model(temperature=temperature)
    answer = model.invoke("Name one mineral and nothing else.")
    print(f"temperature={temperature}: {answer.content.strip()}")
    assert answer.content.strip()

print("\n== max_tokens ==")
for cap in [12, 64, 256]:
    model = make_model(temperature=0, max_tokens=cap)
    answer = model.invoke("Write one sentence about the water cycle.")
    print(f"max_tokens={cap:4} -> {len(answer.content):3} chars: {answer.content[:50]!r}")
    assert model.max_tokens == cap

print("\n== timeout and retries ==")
model = make_model(timeout=5, max_retries=2)
print("request timeout:", model.request_timeout)
print("max_retries:", model.max_retries)
assert model.request_timeout == 5
assert model.max_retries == 2
```

</details>

---

## 6. What to take away

- **Pin `use_responses_api=False`.** The API choice comes from the model name, not the base URL.
- **Filter empty chunks** before you count or print them. Thinking models send them.
- **`max_tokens` caps the answer, and may also cover reasoning.** A small cap can leave you with nothing.
- **The timeout is per attempt.** `max_retries` multiplies your worst case.
- **`max_retries` and `with_retry` are different layers.** The SDK retries transport/429/5xx; LangChain's `with_retry` retries the whole chain.
- **Never put the key in the source.** Read credentials from the environment, and keep real endpoints out of published output.

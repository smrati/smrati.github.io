---
title: "LangChain: Observability"
description: Watching a chain run - debug mode, the callback handlers, and the tags that make a trace readable
date: 2026-12-29
sidebar:
  order: 21
---

# LangChain: Observability

> **Audience:** Anyone who has debugged a chain by adding print statements and then had to delete them.

Part of the [LangChain course](/langchain/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output shown above it.

Everything here works **without a LangSmith account** - the callback handlers are local. This tutorial covers three ways to see what a chain is doing: global debug mode, local callback handlers, and the tags and metadata that make a trace readable later.

---

## Table of Contents

1. [Setup](#1-setup)
2. [Three levels of noise](#2-three-levels-of-noise)
3. [The callback handlers](#3-the-callback-handlers)
4. [Tags and metadata](#4-tags-and-metadata)
5. [What to take away](#5-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.10 or newer
- [uv](https://docs.astral.sh/uv/) (or pip/venv — the imports are the same)
- An OpenAI-compatible API endpoint and API key (all sections below invoke a model)

### Install dependencies

```bash
uv init langchain-observability-demo
cd langchain-observability-demo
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

Every full script loads `.env` with `load_dotenv()` and builds the model the same way:

```python
model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)
```

This works with any OpenAI-compatible provider — change only the three `.env` values.

:::note
Model wording in final answers can vary between runs, and callback/debug traces include timings and token counts that vary between runs too. The expected outputs below are from actual runs of the full scripts; each full script has `assert` lines for deterministic verification. Focus snippets assume the shared `model` setup above and any helpers defined in the full script.
:::

---

## 2. Three levels of noise

| | What you get |
| --- | --- |
| `set_verbose(True)` | a one-line summary of each run |
| `set_debug(True)` | the inputs and outputs of every step |
| a callback handler | whatever you want to write |

### Debug mode

Everything LangChain does is printed. It is the fastest way to see what a chain is actually doing, and the fastest way to realise that a step you did not know about is there.

Turn it off again. Debug mode is for when something is wrong, not for production.

`00_debug.py` — focus on turning debug on around one call and capturing its trace (assumes `set_debug`, `io`, `redirect_stdout`, and `chain` from the full script):

```python
set_debug(True)
buffer = io.StringIO()
with redirect_stdout(buffer):
    answer = chain.invoke({"colour": "red"})
trace = buffer.getvalue()
set_debug(False)

print("answer is non-empty:", bool(answer.strip()))
print("saw chain start:", "[chain/start]" in trace)
print("saw llm end:", "[llm/end]" in trace)
```

Expected output (`uv run 00_debug.py`, full script below — the debug trace is captured and summarized, and the model's answer wording varies):

```text
debug is on
answer is non-empty: True
saw chain start: True
saw llm end: True
debug is off
```

What to notice:

- `set_debug(True)` is global: it prints every step's start and end, inputs, outputs, timings, and token usage.
- The trace shows the hidden steps of a pipe — prompt, LLM, parser — not just your final answer.
- Redirecting stdout lets you inspect the trace programmatically; the raw trace contains timings and model-generated text, so don't assert on its exact contents.
- Turn debug off again, and prefer a callback handler when you want the same detail scoped to one call or sent somewhere other than stdout.

<details>
<summary>Full runnable script: <code>00_debug.py</code></summary>

```python
import io
import os
from contextlib import redirect_stdout

from dotenv import load_dotenv
from langchain_core.globals import set_debug
from langchain_core.output_parsers import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate
from langchain_openai import ChatOpenAI

load_dotenv()

model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)

prompt = ChatPromptTemplate.from_template("Name one {colour} fruit, nothing else.")
chain = prompt | model | StrOutputParser()

set_debug(True)
print("debug is on")
buffer = io.StringIO()
with redirect_stdout(buffer):
    answer = chain.invoke({"colour": "red"})
trace = buffer.getvalue()
set_debug(False)

print("answer is non-empty:", bool(answer.strip()))
print("saw chain start:", "[chain/start]" in trace)
print("saw llm end:", "[llm/end]" in trace)
print("debug is off")
assert "[chain/start]" in trace and "[llm/end]" in trace
```

</details>

---

## 3. The callback handlers

| Handler | Where it goes |
| --- | --- |
| `StdOutCallbackHandler` | one line per run, to stdout |
| `ConsoleCallbackHandler` | the full input and output of each step |
| `FileCallbackHandler` | the same, into a file |
| `FunctionCallbackHandler` | the same, into a function you write |

All of them work without a LangSmith account.

`01_callbacks.py` — focus on sending the trace to your own function (assumes `chain` and `FunctionCallbackHandler` from the full script):

```python
lines: list[str] = []
function_handler = FunctionCallbackHandler(lines.append)
chain.invoke({"colour": "green"}, config={"callbacks": [function_handler]})
print("function captured lines:", len(lines))
print("function saw chain start:", any("[chain/start]" in line for line in lines))
```

Expected output (`uv run 01_callbacks.py`, full script below — model wording varies, and handler line counts can vary with the LangChain version):

```text
stdout saw sequence start: True
file written: True
function captured lines: 8
function saw chain start: True
console saw chain start: True
console saw llm end: True
```

What to notice:

- `StdOutCallbackHandler` prints one-line enter/finish summaries; `ConsoleCallbackHandler` prints the inputs and outputs of every step for just that call — the same detail as `set_debug(True)`, but scoped rather than global.
- `FileCallbackHandler` writes the full trace to disk; `FunctionCallbackHandler` sends it to a function you write, which is how you ship traces to your own tracing system.
- **A `FunctionCallbackHandler` is not a context manager.** `FileCallbackHandler` is. That inconsistency is worth knowing before you write a `with` block around it.
- The captured traces contain timings, token counts, and model wording, so the full script asserts only stable facts such as "the chain started" and "the file is non-empty".

<details>
<summary>Full runnable script: <code>01_callbacks.py</code></summary>

```python
import io
import os
import tempfile
from contextlib import redirect_stdout
from pathlib import Path

from dotenv import load_dotenv
from langchain_core.callbacks import FileCallbackHandler, StdOutCallbackHandler
from langchain_core.output_parsers import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate
from langchain_core.tracers import ConsoleCallbackHandler
from langchain_core.tracers.stdout import FunctionCallbackHandler
from langchain_openai import ChatOpenAI

load_dotenv()

model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)

prompt = ChatPromptTemplate.from_template("Name one {colour} fruit, nothing else.")
chain = prompt | model | StrOutputParser()

# 1. StdOutCallbackHandler: one summary line per run.
buffer = io.StringIO()
with redirect_stdout(buffer):
    chain.invoke({"colour": "red"}, config={"callbacks": [StdOutCallbackHandler()]})
stdout_text = buffer.getvalue()
print("stdout saw sequence start:", "Entering new RunnableSequence chain" in stdout_text)

# 2. FileCallbackHandler: full trace into a file; it is a context manager.
log_file = Path(tempfile.gettempdir()) / "langchain_course_chain.log"
with FileCallbackHandler(str(log_file), mode="w") as file_handler:
    chain.invoke({"colour": "yellow"}, config={"callbacks": [file_handler]})
print("file written:", log_file.exists() and log_file.stat().st_size > 0)

# 3. FunctionCallbackHandler: full trace into a function; it is NOT a context manager.
lines: list[str] = []
function_handler = FunctionCallbackHandler(lines.append)
chain.invoke({"colour": "green"}, config={"callbacks": [function_handler]})
print("function captured lines:", len(lines))
print("function saw chain start:", any("[chain/start]" in line for line in lines))

# 4. ConsoleCallbackHandler: full trace for just this call.
buffer = io.StringIO()
with redirect_stdout(buffer):
    chain.invoke({"colour": "orange"}, config={"callbacks": [ConsoleCallbackHandler()]})
console_text = buffer.getvalue()
print("console saw chain start:", "[chain/start]" in console_text)
print("console saw llm end:", "[llm/end]" in console_text)

assert "Entering new RunnableSequence chain" in stdout_text
assert log_file.exists() and log_file.stat().st_size > 0
assert any("[chain/start]" in line for line in lines)
assert "[chain/start]" in console_text and "[llm/end]" in console_text
```

</details>

---

## 4. Tags and metadata

Tags and metadata are the labels that make a trace readable later: **tags** are a list of strings for grouping and filtering, and **metadata** is key/value pairs for anything structured. Both are what a tracing backend groups and filters by.

`02_tags.py` — focus on reading config tags/metadata and baking defaults with `with_config` (assumes `RunnableConfig` and `RunnableLambda` are imported as in the full script):

```python
def show_config(text: str, config: RunnableConfig) -> dict:
    return {
        "text": text,
        "tags": config.get("tags"),
        "metadata": config.get("metadata"),
    }

probe = RunnableLambda(show_config)
tagged = probe.with_config({"tags": ["production"], "metadata": {"version": "v1"}})
print(tagged.invoke("hello"))
print(tagged.invoke("hello", config={"tags": ["override"]}))
```

Expected output (`uv run 02_tags.py`, full script below — the model's fruit wording varies):

```text
invoke: {'text': 'hello', 'tags': ['experiment-42'], 'metadata': {'user': 'alice'}}
baked: {'text': 'hello', 'tags': ['production'], 'metadata': {'version': 'v1'}}
merged: {'text': 'hello', 'tags': ['override', 'production'], 'metadata': {'version': 'v1'}}
chain tags: ['fruits']
chain metadata: {'experiment': 1, 'user': 'alice'}
chain text non-empty: True
```

What to notice:

- `RunnableConfig` is passed to a step as `config`; `config.get("tags")` and `config.get("metadata")` show what labels are attached to the run.
- An invoke-time config still merges on top of `with_config` defaults: **tags concatenate** (`['override', 'production']`), and **metadata merges key by key** (scalar values are overridden, other keys survive).
- Tags and metadata set on the outer chain flow down to every step, so a tracing backend can filter the whole run.
- They cost nothing to add, and they are the difference between a trace you can read and a wall of text.

<details>
<summary>Full runnable script: <code>02_tags.py</code></summary>

```python
import os

from dotenv import load_dotenv
from langchain_core.output_parsers import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate
from langchain_core.runnables import RunnableConfig, RunnableLambda
from langchain_openai import ChatOpenAI

load_dotenv()

model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)


def show_config(text: str, config: RunnableConfig) -> dict:
    return {
        "text": text,
        "tags": config.get("tags"),
        "metadata": config.get("metadata"),
    }


probe = RunnableLambda(show_config)

print("invoke:", probe.invoke(
    "hello",
    config={"tags": ["experiment-42"], "metadata": {"user": "alice"}},
))

tagged = probe.with_config({"tags": ["production"], "metadata": {"version": "v1"}})
print("baked:", tagged.invoke("hello"))
print("merged:", tagged.invoke("hello", config={"tags": ["override"]}))

prompt = ChatPromptTemplate.from_template("Name one {colour} fruit, nothing else.")
chain = prompt | model | StrOutputParser() | RunnableLambda(show_config)
result = chain.invoke(
    {"colour": "red"},
    config={"tags": ["fruits"], "metadata": {"experiment": 1, "user": "alice"}},
)
print("chain tags:", result["tags"])
print("chain metadata:", result["metadata"])
print("chain text non-empty:", bool(result["text"].strip()))

assert result["metadata"] == {"experiment": 1, "user": "alice"}
assert result["tags"] == ["fruits"]
assert result["text"].strip()
```

</details>

---

## 5. What to take away

- **`set_debug(True)` shows everything.** Use it to find out what is happening, not to find out what happened in production.
- **The callback handlers work with no account.** `FileCallbackHandler` writes to disk; `FunctionCallbackHandler` writes wherever you want.
- **`FunctionCallbackHandler` is not a context manager.** `FileCallbackHandler` is.
- **Tags concatenate and metadata merges.** `with_config` defaults accumulate rather than disappear.
- **Tag every production call.** It costs nothing and it is what makes a trace useful later.

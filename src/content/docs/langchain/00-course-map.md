---
title: The LangChain Course
description: A complete, hands-on course on LangChain v1 - every lesson is a runnable script with measured output
date: 2026-12-02
sidebar:
  order: 1
---

# The LangChain Course

> **Audience:** Anyone who wants to learn LangChain properly - not the API surface, but what the pieces underneath actually do.

This is a course built the only way it can honestly be built: every lesson is a script that runs, and every number in these articles was measured on a real model rather than written from memory.

Versions used throughout:

- `langchain==1.5.2`
- `langchain-openai==1.8.3`
- `langchain-core==1.8.5`
- `langgraph==1.2.25`

The model endpoint is OpenAI-compatible and configured through a `.env` file. **No credential ever appears in a source file or in an article** - the code reads three settings from the environment, and the articles show your endpoint's model id as a placeholder.

---

## Table of Contents

1. [How this course is built](#1-how-this-course-is-built)
2. [The reading order](#2-the-reading-order)
3. [Setup](#3-setup)
4. [Running the labs](#4-running-the-labs)
5. [The rules the labs follow](#5-the-rules-the-labs-follow)

---

## 1. How this course is built

Every lesson has two halves:

- **An article**, which is this site, explaining the idea and showing the output.
- **A lab script**, in the learning repository, that produces that output.

The lab scripts follow one rule that makes them readable: **one idea per file**. Each script prints numbered sections and labels its own output, so running it teaches you the lesson without you having to read the article first.

```
course/
  22_quick_start/
    00_invoke.py
    01_messages.py
    02_prompts.py
    03_few_shot.py
    04_structured_output.py
    05_traces.py
    06_callbacks.py
    07_runnables.py
    _common.py -> ../../_common.py
```

Every folder links `_common.py` back to a single file at the repository root, so there is exactly one copy of the setup code and every script can still say `from _common import chat_model`.

**Every lesson shows the whole script**, with the command to run it printed above the code block and the real output of that run printed below it. Copy one block into a file and you have a working program - there is nothing to assemble from a second block.

The scripts are deliberately *teaching* scripts. Some of them make real requests that fail, on purpose, so you can see the error and understand it:

```bash
uv run python course/05_structured_output/01_json_mode.py
```

```
== 2. method='json_mode' ==
  FAILED -> OutputParserException
      Failed to parse IncidentAnalysis from completion {"isNewTopic": true, ...}
```

That is the lesson. You cannot learn that `json_mode` guarantees JSON but not *your* schema by reading about it.

---

## 2. The reading order

| # | Lesson | What it settles |
| --- | --- | --- |
| 1 | [LangChain quick start](/langchain/langchain-quick-start/) | The broad sweep: models, messages, prompts, structured output, traces |
| 2 | [Models and providers](/langchain/01-models/) | Which API gets called, and why the model name decides |
| 3 | [Messages](/langchain/02-messages/) | What actually travels between you and the model |
| 4 | [Prompts](/langchain/03-prompts/) | Turning variables into messages |
| 5 | [Output parsers](/langchain/04-output-parsers/) | Turning a reply into a Python object |
| 6 | [Structured output](/langchain/05-structured-output/) | The three methods, and which one works |
| 7 | [LangChain Runnables](/langchain/langchain-runnables/) | The interface everything shares |
| 8 | [Documents and chunking](/langchain/06-documents-and-chunking/) | What a retrievable unit of text is |
| 9 | [Embeddings](/langchain/07-embeddings/) | Text as numbers, and what similarity means |
| 10 | [Vector stores and retrievers](/langchain/08-vector-stores/) | Searching, and filtering |
| 11 | [RAG](/langchain/09-rag/) | Putting it together - and the cost of it |
| 12 | [Tools](/langchain/10-tools/) | Handing the model a function |
| 13 | [Agents](/langchain/11-agents/) | The loop, the state, the prompt |
| 14 | [Middleware](/langchain/12-middleware/) | The harness around the loop |
| 15 | [Multi-agent patterns](/langchain/13-multi-agent/) | Handoffs, subagents, routers |
| 16 | [Memory and context](/langchain/14-memory-and-context/) | What survives between calls |
| 17 | [Observability](/langchain/18-observability/) | Watching a chain run |
| 18 | [Testing and evaluation](/langchain/19-testing-and-evaluation/) | Asserting on values, and on meaning |
| 19 | [Deployment](/langchain/20-deployment/) | Configuration, streaming, what changes |
| 20 | [Capstone](/langchain/21-capstone/) | All of it, in one application |

The graph material is deliberately not in this list. **[The LangGraph course](/langgraph/00-course-map/) is a separate track** - nodes, edges, state and reducers first, then checkpoints, interrupts and time travel, then subgraphs and the functional API.

Two of these already existed and are kept as they were: the **quick start** is the broad sweep, and **Runnables** is the LCEL core. Everything else was written for this course.

If you want the short version, read the quick start, then Runnables, then Agents and Middleware. That covers most application code.

---

## 3. Setup

The endpoint is configured through a `.env` file at the repository root. It is gitignored and must never be committed.

| Setting | Meaning |
| --- | --- |
| `LAB_LLM_BASE_URL` | API root including `/v1` - the SDK appends the rest |
| `LAB_LLM_API_KEY` | The secret. Never commit it, never print it |
| `LAB_LLM_MODEL` | Model id exactly as the endpoint exposes it |
| `LAB_LLM_TIMEOUT_S` | Optional. Per-request timeout, default `600` |

```bash
cp .env.template .env
```

Then fill in the three values and check the endpoint is alive:

```bash
uv run python course/00_setup/00_check_endpoint.py
```

---

## 4. Running the labs

Each lesson's scripts are numbered, and each one is self-contained:

```bash
uv run python course/01_models/00_the_model.py
uv run python course/09_rag/00_rag_chain.py
uv run python course/15_graph/00_state_graph.py
```

Some scripts need a few seconds because they make real model calls. The streaming ones in particular will produce different chunk counts on every run - the model is a "thinking" model, and its token boundaries are not fixed.

Where a lesson quotes numbers, they are from one run on a given day, and the article says so.

---

## 5. The rules the labs follow

**Credentials never appear in source.** The model factory reads the environment, and it is the only module that touches the `LAB_LLM_*` settings. Here it is in full:

```python
"""Shared setup and helpers for every experiment in this repository.

This is the one shared module. Each lesson folder links to it as `_common.py`,
so `from _common import chat_model` works the same way in every folder while
there is only one copy of the setup code.

Credentials live in a `.env` file at the repository root - never in the code,
never in git. Copy `.env.template` to `.env` and fill it in:

    cp .env.template .env

The model endpoint is OpenAI-compatible, so `ChatOpenAI` is pointed at it with
an explicit `base_url`. The model name, base URL and API key are read from the
environment, so no secret is ever written down in a source file.
"""

from __future__ import annotations

import contextlib
import io
import os
import re
import time
from collections.abc import Callable, Iterator
from pathlib import Path

from dotenv import load_dotenv
from langchain_openai import ChatOpenAI

# This file lives at the repository root. When a lesson folder imports it
# through a symlink, `.resolve()` still lands on this real path.
REPO_ROOT = Path(__file__).resolve().parent
load_dotenv(REPO_ROOT / ".env")

DEFAULT_TIMEOUT_S = 600


def required_setting(name: str) -> str:
    """Read a required setting, failing with a message a human can act on.

    A missing credential is a setup mistake, not a bug, so it gets a plain
    explanation rather than a KeyError traceback.
    """
    value = os.environ.get(name, "").strip()
    if not value:
        raise SystemExit(
            f"Cannot start: {name} is not set.\n"
            f"Copy .env.template to .env and fill in LAB_LLM_BASE_URL, "
            f"LAB_LLM_API_KEY and LAB_LLM_MODEL."
        )
    return value


def chat_model(**kwargs) -> ChatOpenAI:
    """A ChatOpenAI pointed at the OpenAI-compatible endpoint in `.env`.

    `use_responses_api` is set explicitly because LangChain infers the API from
    the model name independently of `base_url` - most OpenAI-compatible servers
    implement `/v1/chat/completions` only, and inference would silently route
    to `/v1/responses`.
    """
    timeout = float(os.environ.get("LAB_LLM_TIMEOUT_S", DEFAULT_TIMEOUT_S))
    # `setdefault` rather than a literal, so a caller can override a setting
    # without it colliding with the default.
    kwargs.setdefault("temperature", 0)
    kwargs.setdefault("timeout", timeout)
    return ChatOpenAI(
        model=required_setting("LAB_LLM_MODEL"),
        base_url=required_setting("LAB_LLM_BASE_URL"),
        api_key=required_setting("LAB_LLM_API_KEY"),
        use_responses_api=False,
        max_retries=2,
        **kwargs,
    )


def timed(stream: Iterator[str]) -> list[tuple[float, str]]:
    """Record the time each chunk arrived, relative to the first one."""
    start = time.time()
    return [(time.time() - start, chunk) for chunk in stream]


def public_model_name() -> str:
    """The model id, for printing.

    The articles are published, and they show a placeholder rather than
    the reader's own endpoint - so a script prints the same placeholder
    and the output quoted in an article is what the script actually
    printed. The real value is still one call away:

        print("  model id->", model.model_name)   # the real thing, for you
    """
    return "<your-model-id>"


def public_base_url() -> str:
    """The base URL, for printing. Same reason as `public_model_name`."""
    return "<your-base-url>"


# Terminal colour codes. LangChain prints its debug output with them, and
# they are unreadable once the output is in a file.
ANSI_ESCAPE = re.compile(r"\x1b\[[0-9;]*m")


def plain(text: str, model: object) -> str:
    """Make captured output fit to be printed: no colours, no identifiers.

    Two things get in the way of printing a captured run as it is. The
    terminal colours are noise in a file. And the raw provider response
    carries the endpoint's own model id, which the published articles
    show as a placeholder.
    """
    text = ANSI_ESCAPE.sub("", text)
    text = text.replace(model.model_name, public_model_name())
    text = text.replace(model.openai_api_base, public_base_url())
    return text


def capture_stdout(action: Callable[[], object], model: object) -> str:
    """Run something that prints, and return what it printed - cleaned up.

    LangChain's debug output and its callback handlers both write to
    stdout, with terminal colours and with the provider's own model id in
    it. This captures that, tidies it, and hands it back as a string.
    """
    buffer = io.StringIO()
    with contextlib.redirect_stdout(buffer):
        action()
    return plain(buffer.getvalue(), model)

def show(label: str, chunks: list[tuple[float, str]], keep: int = 5) -> None:
    """Print a few non-empty chunks with the time each one arrived.

    The model is a "thinking" model, so many chunks arrive with no text.
    Those are counted but not printed - showing them would bury the answer.
    """
    non_empty = [(at, chunk) for at, chunk in chunks if chunk]
    for at, chunk in non_empty[:keep]:
        print(f"  [{at:5.2f}s] {chunk!r}")
    if len(non_empty) > keep:
        print(f"  ... {len(non_empty) - keep} more chunks ...")
    if not non_empty:
        print("  (no content chunks)")
        return
    print(
        f"  {label}: {len(chunks)} chunks ({len(chunks) - len(non_empty)} empty), "
        f"first content at {non_empty[0][0]:.2f}s, last at {non_empty[-1][0]:.2f}s"
    )
```

A missing setting raises a `SystemExit` that names the setting and points at `.env.template`, rather than letting a `KeyError` traceback be the only output.

**Errors teach.** Where a script expects a failure, it catches the specific exception and says what it means and what to do next.

**The script is the source of truth.** Every code block in these articles came from a file you can run. If an article and the script ever disagree, the script is right.

That last rule is why a lesson shows the whole script rather than a fragment of it. The article and the script are the same text, so they cannot drift apart.

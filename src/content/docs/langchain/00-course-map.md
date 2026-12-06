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
  01_models/
    00_the_model.py
    01_responses_api.py
    02_reasoning_tokens.py
    03_parameters.py
    _common.py -> ../../_common.py
```

Every folder links `_common.py` back to a single file at the repository root, so there is exactly one copy of the setup code and every script can still say `from _common import chat_model`.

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
| 17 | [The LangGraph API](/langchain/15-langgraph/) | Nodes, edges, state, reducers, patterns |
| 18 | [Persistence and human-in-the-loop](/langchain/16-persistence-and-hitl/) | Checkpoints, interrupts, time travel |
| 19 | [Subgraphs and the functional API](/langchain/17-subgraphs-and-functional-api/) | Composing graphs |
| 20 | [Observability](/langchain/18-observability/) | Watching a chain run |
| 21 | [Testing and evaluation](/langchain/19-testing-and-evaluation/) | Asserting on values, and on meaning |
| 22 | [Deployment](/langchain/20-deployment/) | Configuration, streaming, what changes |
| 23 | [Capstone](/langchain/21-capstone/) | All of it, in one application |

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

**Credentials never appear in source.** The model factory reads the environment:

```python
def chat_model(**kwargs) -> ChatOpenAI:
    """A ChatOpenAI pointed at the OpenAI-compatible endpoint in `.env`."""
    timeout = float(os.environ.get("LAB_LLM_TIMEOUT_S", DEFAULT_TIMEOUT_S))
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
```

A missing setting raises a `SystemExit` that names the setting and points at `.env.template`, rather than letting a `KeyError` traceback be the only output.

**Errors teach.** Where a script expects a failure, it catches the specific exception and says what it means and what to do next.

**The script is the source of truth.** Every code block in these articles came from a file you can run. If an article and the script ever disagree, the script is right.

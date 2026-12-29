---
title: The LangChain Course
description: A complete, hands-on course on LangChain v1 - each lesson explains the idea with a focus snippet and a complete runnable script
date: 2026-12-29
sidebar:
  order: 1
---

# The LangChain Course

> **Audience:** Anyone who wants to learn LangChain properly - not the API surface, but what the pieces underneath actually do.

This is a course built the only way it can honestly be built: every lesson explains one idea with a short focus snippet and backs it with a complete script that runs. Every number in these articles was measured on a real model rather than written from memory.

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

Every lesson has two layers:

- **A focus snippet** showing only the lines that demonstrate the concept.
- **A full runnable script** in a collapsible block in the same section, with the command to run it and the real output of that run. Copy the script into a new file and you have a working program - there is nothing to assemble from a second block.

The scripts follow one rule that makes them readable: **one idea per file**. Each script is self-contained - imports, model setup, tiny inline mock data, prints and assertions - with no hidden shared helper module. That keeps the concept visible while still giving you code you can run.

Some lessons make real requests that fail on purpose, so you can see the error and understand it. The expected output is captured from an actual run, and non-deterministic wording is called out explicitly.

---

## 2. The reading order

| # | Lesson | What it settles |
| --- | --- | --- |
| 1 | [LangChain quick start](/langchain/langchain-quick-start/) | The broad sweep: models, messages, prompts, structured output, traces |
| 2 | [Models and providers](/langchain/01-models/) | Which API gets called, and why the model name decides |
| 3 | [Messages](/langchain/02-messages/) | What actually travels between you and the model |
| 4 | [Prompts](/langchain/03-prompts/) | Turning variables into messages |
| 5 | [Output parsers](/langchain/04-output-parsers/) | Turning a reply into a Python object |
| 6 | [Structured output](/langchain/05-structured-output/) | Seven ways to get a typed object back, and which one works |
| 7 | [LangChain Runnables](/langchain/langchain-runnables/) | The interface everything shares |
| 8 | [Invoke, batch and stream](/langchain/invoke-batch-stream/) | The three ways to call a model |
| 9 | [Documents and chunking](/langchain/06-documents-and-chunking/) | What a retrievable unit of text is |
| 10 | [Embeddings](/langchain/07-embeddings/) | Text as numbers, and what similarity means |
| 11 | [Vector stores and retrievers](/langchain/08-vector-stores/) | Searching, and filtering |
| 12 | [RAG](/langchain/09-rag/) | Putting it together - and the cost of it |
| 13 | [Tools](/langchain/10-tools/) | Handing the model a function |
| 14 | [Agents](/langchain/11-agents/) | The loop, the state, the prompt |
| 15 | [Middleware](/langchain/12-middleware/) | The harness around the loop |
| 16 | [Multi-agent patterns](/langchain/13-multi-agent/) | Handoffs, subagents, routers |
| 17 | [Memory and context](/langchain/14-memory-and-context/) | What survives between calls |
| 18 | [Observability](/langchain/18-observability/) | Watching a chain run |
| 19 | [Testing and evaluation](/langchain/19-testing-and-evaluation/) | Asserting on values, and on meaning |
| 20 | [Deployment](/langchain/20-deployment/) | Configuration, streaming, what changes |
| 21 | [Capstone](/langchain/21-capstone/) | All of it, in one application |

The graph material is deliberately not in this list. **[The LangGraph course](/langgraph/00-course-map/) is a separate track** - nodes, edges, state and reducers first, then checkpoints, interrupts and time travel, then subgraphs and the functional API.

Two of these already existed and are kept as they were: the **quick start** is the broad sweep, and **Runnables** is the LCEL core. Everything else was written for this course.

If you want the short version, read the quick start, then Runnables, then Agents and Middleware. That covers most application code.

---

## 3. Setup

Each lesson includes its own Setup section with the exact packages it needs. The standard project setup is:

```bash
uv init langchain-course
cd langchain-course
uv add python-dotenv langchain-openai langchain pydantic
```

The endpoint is configured through a `.env` file. It is gitignored and must never be committed:

```bash
LAB_LLM_BASE_URL=https://api.minimax.io/v1
LAB_LLM_API_KEY=your-key-here
LAB_LLM_MODEL=MiniMax-M3.1-Flash
```

:::caution
Never commit `.env` to git. Only the placeholder `your-key-here` appears in these lessons.
:::

The shared model setup used by scripts that call a model:

```python
model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)
```

---

## 4. Running the labs

Open any lesson, read the focus snippet, then expand **Full runnable script** in the same section. Copy that complete script into a new file and run it:

```bash
uv run 01_invoke.py
```

Some scripts need a few seconds because they make real model calls. Streaming chunk counts and model wording can change between runs - the lesson captions call this out, and the assertions check only stable facts.

Where a lesson quotes numbers, they are from one run on a given day, and the article says so.

---

## 5. The rules the labs follow

- **Credentials never appear in source.** Scripts read `LAB_LLM_BASE_URL`, `LAB_LLM_API_KEY` and `LAB_LLM_MODEL` from `.env`; only the placeholder appears in tutorials.
- **Complete scripts, no shared helpers.** Each full script includes its own imports, model setup, tiny mock data and assertions. Copy it from the collapsible block and run it without a companion module.
- **One concept per script.** Focus snippets stay short and strip incidental complexity; full scripts stay lean (aim for 60 lines or fewer).
- **Errors teach.** Where a script expects a failure, it catches the specific exception and explains what it means.
- **The script is the source of truth.** Every full script is extracted from its article and re-run during verification, and expected output is captured from that exact script. Focus snippets are excerpts of the same script, not separate code.

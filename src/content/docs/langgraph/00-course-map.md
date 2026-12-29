---
title: The LangGraph Course
description: A hands-on course on LangGraph - nodes, edges, state, branching, loops, tools, memory, streaming, interrupts and subgraphs, with complete runnable scripts behind every lesson
date: 2026-12-29
sidebar:
  order: 1
---

# The LangGraph Course

> **Audience:** Anyone who has used an agent framework and wants to know what runs underneath it.

This is the companion course to the [LangChain course](/langchain/00-course-map/), and it is deliberately separate.

Versions used throughout:

- `langgraph==1.2.25`

The model endpoint is OpenAI-compatible and configured through a `.env` file, exactly as in the LangChain course. **No credential ever appears in a source file or in an article** - the setup, the credential rules and the checks are the same, so this course does not repeat them.

---

## Table of Contents

1. [Why this is a separate course](#1-why-this-is-a-separate-course)
2. [The reading order](#2-the-reading-order)
3. [Running the labs](#3-running-the-labs)
4. [The rules the labs follow](#4-the-rules-the-labs-follow)

---

## 1. Why this is a separate course

LangChain is the layer you talk to: models, messages, prompts, tools, parsers. LangGraph is the layer that runs - it holds the state, decides which node goes next, writes the checkpoints, and pauses for a human.

**Every LangChain agent is a compiled LangGraph.** `create_agent` returns a `CompiledStateGraph`, and the [agents lesson](/langchain/11-agents/) shows it.

| | LangChain course | This course |
| --- | --- | --- |
| The question | What do I send the model? | What runs, and in what order? |
| The pieces | models, messages, prompts, tools, parsers | state, nodes, edges, checkpoints, interrupts |
| The output | a parsed object | a graph that ran |

### Prerequisite

Read [agents](/langchain/11-agents/) first. It defines the loop, the state and the prompt, and it shows that the agent is a graph. [Middleware](/langchain/12-middleware/) is useful but not required.

---

## 2. The reading order

| # | Lesson | What it settles |
| --- | --- | --- |
| 1 | [The core workflow](/langgraph/18-core-workflow/) | Nodes, edges, routing, built up one lesson at a time |
| 2 | [The LangGraph API](/langgraph/15-langgraph/) | Nodes, edges, state, reducers, patterns |
| 3 | [Persistence and human-in-the-loop](/langgraph/16-persistence-and-hitl/) | Checkpoints, interrupts, time travel |
| 4 | [Subgraphs and the functional API](/langgraph/17-subgraphs-and-functional-api/) | Composing graphs |
| 5 | [Conditional branching](/langgraph/19-conditional-branching/) | Routing functions, path maps, fallbacks, `Command` |
| 6 | [Loops and control flow](/langgraph/20-loops-and-control-flow/) | Cycles, termination, recursion limits, retry and reflection loops |
| 7 | [Tools in graphs](/langgraph/21-tools-in-graphs/) | `ToolNode`, tool loops, errors, parallel calls and approval |
| 8 | [State management](/langgraph/22-state-management/) | Schemas, reducers, overwrites, private and runtime state |
| 9 | [Memory](/langgraph/23-memory/) | Short-term threads, trimming, long-term `Store` |
| 10 | [Streaming](/langgraph/24-streaming/) | Updates, values, messages and custom progress events |
| 11 | [Parallelism and `Send`](/langgraph/25-parallelism-and-send/) | Fan-out, dynamic map-reduce and fan-in |
| 12 | [Fault tolerance and retries](/langgraph/26-fault-tolerance-and-retries/) | Retry policies, fallback paths and failure handling |
| 13 | [Advanced human-in-the-loop](/langgraph/27-advanced-hitl/) | Tool approval, editing, multiple interrupts and replay safety |
| 14 | [Multi-agent patterns](/langgraph/28-multi-agent-langgraph/) | Supervisors, handoffs and team subgraphs |
| 15 | [Observability and evaluation](/langgraph/29-observability-evaluation/) | Graph inspection, traces and evaluation |
| 16 | [Deployment and production](/langgraph/30-deployment-production/) | Configuration, threads, streaming and production readiness |

Seventeen lessons, in this order. The first one is the walkthrough - it builds a graph from a single node up to a conversational agent, and it is the place to start. The second is the vocabulary, and it goes deeper on each of the ideas the walkthrough introduces: every later lesson assumes you know what a node and a reducer are. Lessons 5 onward build the day-to-day agentic toolkit: control flow, tools, state, memory, streaming, parallelism, reliability, human approval, multi-agent patterns, observability and deployment.

---

## 3. Running the labs

Each lesson is self-contained. It shows a short **focus snippet** for the concept, the expected output from an actual run, and a collapsible **Full runnable script** containing the complete program. Copy the full script into a new file and run it:

```bash
uv run 01_sequence.py
uv run 01_state_graph.py
uv run 01_interrupt.py
```

Each lesson's Setup section lists the packages it needs (`langgraph`, plus `langgraph-checkpoint-sqlite` for persistence, and `langchain-openai` when a model is used). Scripts are complete - imports, tiny mock data, prints and assertions - with no hidden shared helpers. Lessons without model calls note that no API key is needed; new tutorials are verified in the shared course project.

Where a lesson quotes numbers, they are from one run on a given day, and the article says so. Non-deterministic output is called out in the expected-output caption.

---

## 4. The rules the labs follow

The same rules as the LangChain course:

- **Credentials never appear in source.** Scripts that call a model read the endpoint settings from `.env`; only the placeholder appears in tutorials.
- **Complete scripts, no shared helpers.** Each full script includes its own imports, setup, tiny mock data and assertions.
- **Errors teach.** Where a script expects a failure, it catches the specific exception and says what it means.
- **The script is the source of truth.** Every full script is extracted from its article and re-run during verification. Focus snippets are excerpts of the same script, so the article and the runnable code cannot drift apart.

---

## What to take away

- **LangGraph is the runtime,** and LangChain agents are compiled graphs.
- **A node returns a partial state update;** a routing function returns a decision.
- **A reducer decides how two writes combine,** and without one the last write wins.
- **The graph writes the checkpoints,** which is what makes interrupts and time travel possible.
- **Subgraphs are reusable units** with their own state and their own checkpoints.

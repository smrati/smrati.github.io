---
title: The LangGraph Course
description: A hands-on course on LangGraph - nodes, edges, state, checkpoints, interrupts and subgraphs, with the code behind every number
date: 2026-12-06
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

Four lessons, in this order. The first one is the walkthrough - it builds a graph from a single node up to a conversational agent, and it is the place to start. The second is the vocabulary, and it goes deeper on each of the ideas the walkthrough introduces: every later lesson assumes you know what a node and a reducer are.

---

## 3. Running the labs

The scripts live next to the LangChain ones, in the learning repository:

```
course/
  18_core_workflow/ -> lesson 1
  15_graph/          -> lesson 2
  16_persistence/    -> lesson 3
  17_subgraphs/      -> lesson 4
```

Each script is self-contained and prints numbered sections, so running it teaches the lesson without you having to read the article first:

```bash
uv run python course/18_core_workflow/01_sequence.py
uv run python course/15_graph/00_state_graph.py
uv run python course/16_persistence/01_interrupt.py
```

**Every lesson shows the whole script**, with the command to run it printed above the code block, and the real output of that run printed below it. Copy one block into a file and you have a working program - there is nothing to assemble from a second block.

Where a lesson quotes numbers, they are from one run on a given day, and the article says so.

---

## 4. The rules the labs follow

The same three rules as the LangChain course, and they are worth repeating because they are what make the articles trustworthy:

- **Credentials never appear in source.** The model factory reads the environment.
- **Errors teach.** Where a script expects a failure, it catches the specific exception and says what it means.
- **The script is the source of truth.** Every code block in these articles came from a file you can run. If an article and the script ever disagree, the script is right.

That last rule is why a lesson shows the whole script rather than a fragment of it. The article and the script are the same text, so they cannot drift apart.

---

## What to take away

- **LangGraph is the runtime,** and LangChain agents are compiled graphs.
- **A node returns a partial state update;** a routing function returns a decision.
- **A reducer decides how two writes combine,** and without one the last write wins.
- **The graph writes the checkpoints,** which is what makes interrupts and time travel possible.
- **Subgraphs are reusable units** with their own state and their own checkpoints.

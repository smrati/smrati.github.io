---
title: The FastMCP Course
description: A practical, hands-on course on MCP and FastMCP - protocol fundamentals, tools, resources, prompts, clients, agents, security and deployment, with complete runnable scripts behind every lesson
date: 2026-12-29
sidebar:
  order: 1
---

# The FastMCP Course

> **Audience:** Anyone building agents or AI integrations who wants to expose tools and context over the Model Context Protocol, and understand what is happening on the wire.

This is a practical course on the Model Context Protocol and FastMCP, built for day-to-day AI engineering: defining tools, resources and prompts, connecting clients and agents, securing and testing servers, and deploying them beyond your laptop.

Versions used throughout:

- `fastmcp==4.2.12`
- `mcp==2.4.1`
- `langchain==1.7.1`
- `langchain-openai==1.8.11`
- `langgraph==1.3.6`

The model endpoint is OpenAI-compatible and configured through a `.env` file, exactly as in the LangChain and LangGraph courses. **No credential ever appears in a source file or in an article** — only the placeholder `your-key-here` appears in setup instructions.

---

## Table of Contents

1. [Why MCP and FastMCP](#1-why-mcp-and-fastmcp)
2. [The reading order](#2-the-reading-order)
3. [Setup](#3-setup)
4. [Running the labs](#4-running-the-labs)
5. [The rules the labs follow](#5-the-rules-the-labs-follow)

---

## 1. Why MCP and FastMCP

The **Model Context Protocol (MCP)** is the standard interface between AI clients (agents, IDEs, desktop apps) and servers that expose capabilities: tools, resources and prompts. FastMCP is a Python framework for building those servers and clients without hand-writing JSON-RPC plumbing.

In daily AI engineering, MCP is how you give an agent access to systems you already have — files, databases, APIs, internal knowledge, ticketing tools, deployment actions — without baking every integration into the agent framework. FastMCP adds typed schemas, context, progress, auth, middleware, composition and testing around the protocol.

This course starts with the protocol mental model, then builds FastMCP servers and clients, then moves through integration with agents, testing, security, state and production deployment.

---

## 2. The reading order

| # | Lesson | What it settles |
| --- | --- | --- |
| 1 | [MCP protocol fundamentals](/fastmcp/01-mcp-protocol-fundamentals/) | Hosts, clients, servers, JSON-RPC, capabilities, tools/resources/prompts, transports |
| 2 | [Your first FastMCP server](/fastmcp/02-first-fastmcp-server/) | `FastMCP`, `@mcp.tool`, type hints, docstrings, running and calling a server |
| 3 | [Resources and prompts](/fastmcp/03-resources-and-prompts/) | Static and templated resources, binary content, prompts and messages |
| 4 | [Tools in depth](/fastmcp/04-tools-in-depth/) | Pydantic schemas, validation, structured results, errors, async tools |
| 5 | [Context and interactions](/fastmcp/05-context-and-interactions/) | Logging, progress, request metadata, sampling, elicitation, dependency injection |
| 6 | [Clients and transports](/fastmcp/06-clients-and-transports/) | FastMCP `Client`, in-process vs stdio vs HTTP, CLI and MCP client configs |
| 7 | [Testing MCP servers](/fastmcp/07-testing-mcp-servers/) | In-process tests, transport smoke tests, mocking LLM calls and CI checks |
| 8 | [Integrating with agents](/fastmcp/08-integrating-with-agents/) | Connecting MCP tools to LangChain/LangGraph agents safely |
| 9 | [Composition and proxies](/fastmcp/09-composition-and-proxies/) | Mounting servers, namespaces, providers, proxy and OpenAPI integration |
| 10 | [Middleware, observability and versioning](/fastmcp/10-middleware-observability-versioning/) | Middleware hooks, logging, telemetry, visibility, versioning and response limits |
| 11 | [Auth and security](/fastmcp/11-auth-and-security/) | Auth providers, authorization, secrets, prompt injection, destructive tools |
| 12 | [Sessions, state and tasks](/fastmcp/12-sessions-state-and-tasks/) | Sessions, state and storage, plus runnable background tasks |
| 13 | [Deployment and production](/fastmcp/13-deployment-production/) | stdio vs HTTP, ASGI, Docker, health checks, configuration and rollout |
| 14 | [Capstone: agentic MCP system](/fastmcp/14-capstone-agentic-mcp-system/) | Combine server, auth/context, tests, observability and an agent client |

Read in order if MCP is new to you. If you already build agents with LangChain or LangGraph, start with lessons 1–4 to learn the protocol and server model, then focus on lessons 8–13 for integration and production.

---

## 3. Setup

Each lesson includes its own Setup section with the exact packages it needs. The standard project setup is:

```bash
uv init fastmcp-course
cd fastmcp-course
uv add fastmcp "fastmcp[tasks]" python-dotenv
```

The `tasks` extra is used by the background-task examples in [Sessions, state and tasks](/fastmcp/12-sessions-state-and-tasks/). Add `langchain-openai langchain langgraph` when a lesson integrates with an LLM or agent. Lessons that do not call a model say so explicitly and need no API key.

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

Each lesson shows a short **focus snippet** for the concept, the expected output from an actual run, and collapsible **Full runnable scripts**. Normal lessons use two separate files — a server and a client — because that is how MCP works in production:

- `NN_topic_server.py` — a standalone server with a real transport entrypoint (`stdio` or HTTP on `PORT`).
- `NN_topic_client.py` — a client that connects over that transport, usually to `MCP_URL`.

Copy both files into the same project directory and follow the run order in the expected-output caption. For HTTP, run the server in one terminal and the client in another:

```bash
# terminal 1
uv run 01_first_tool_server.py
# terminal 2
uv run 01_first_tool_client.py
```

For stdio lessons, the client launches the server script automatically, so you only run the client. The testing lesson explicitly shows in-process `Client(mcp)` tests as a fast test pattern and a real process smoke test. Some examples make real model calls — wording and timing can vary, and the lesson captions call this out.

Where a lesson quotes numbers or outputs, they come from a run on a given day, and non-deterministic parts are called out explicitly.

---

## 5. The rules the labs follow

- **Credentials never appear in source.** Scripts that call a model read `LAB_LLM_BASE_URL`, `LAB_LLM_API_KEY` and `LAB_LLM_MODEL` from `.env`; only the placeholder appears in tutorials.
- **Complete scripts, no shared helpers.** Server and client are separate full scripts, each with its own imports, setup, tiny mock data and assertions. Copy both from the collapsible blocks and run them as separate processes.
- **One concept per lesson.** Focus snippets stay short and strip incidental complexity; full scripts stay lean (aim for 60 lines or fewer each). Client scripts exit cleanly; server scripts are real long-running entrypoints.
- **FastMCP APIs are verified.** Every script is checked against the installed FastMCP version, not assumed from memory or older docs.
- **The script is the source of truth.** Every full script is extracted from its article and re-run during verification, and expected output is captured from that exact script. Focus snippets are excerpts of the same script, not separate code.

---

## What to take away

- **MCP is the protocol;** FastMCP is a practical Python framework for building servers and clients.
- **Tools do work, resources provide context, prompts provide reusable message templates.**
- **Typed schemas and docstrings are the interface the model sees** — design them carefully.
- **Clients and transports decide integration:** in-process for tests, stdio for local clients, HTTP for shared services.
- **Security, testing and observability are part of the server design,** not afterthoughts.

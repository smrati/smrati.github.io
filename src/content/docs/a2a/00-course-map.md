---
title: The A2A Protocol Course
description: A practical, hands-on course on the Agent2Agent protocol - Agent Cards, tasks, artifacts, streaming, multi-agent orchestration, security and deployment, with complete runnable scripts behind every lesson
date: 2026-12-29
sidebar:
  order: 1
---

# The A2A Protocol Course

> **Audience:** AI engineers building agent systems that need to delegate work across service, framework and organizational boundaries.

This is a practical course on the **Agent2Agent (A2A) protocol** using the Python SDK. It covers how agents discover each other, exchange messages and tasks, stream progress, collaborate across frameworks, and stay secure in production.

Versions used throughout:

- `a2a-sdk==1.4.1`
- `fastmcp==4.2.12`
- `langchain==1.7.1`
- `langchain-openai==1.8.11`
- `langgraph==1.3.6`

The model endpoint is OpenAI-compatible and configured through a `.env` file, exactly as in the other courses. **No credential ever appears in a source file or in an article** — only the placeholder `your-key-here` appears in setup instructions.

---

## Table of Contents

1. [Why A2A](#1-why-a2a)
2. [The reading order](#2-the-reading-order)
3. [Setup](#3-setup)
4. [Running the labs](#4-running-the-labs)
5. [The rules the labs follow](#5-the-rules-the-labs-follow)

---

## 1. Why A2A

The **Agent2Agent protocol** is an open standard for communication between opaque agentic applications. Instead of exposing internal prompts, memory or tools, an agent publishes an **Agent Card** describing its capabilities and accepts **Messages** and **Tasks** over HTTP using JSON-RPC 2.0.

MCP/FastMCP connects an agent to its tools and context. A2A connects an agent to other agents. In day-to-day AI engineering, A2A is how you wire a LangGraph orchestrator to a specialist agent running on another team's platform, or delegate a long-running research/analysis task to a remote service and stream results back.

This course starts with the protocol model, builds a server and client with the A2A Python SDK, then covers tasks, artifacts, streaming, push notifications, agent integration, multi-agent orchestration, security, testing and deployment.

---

## 2. The reading order

| # | Lesson | What it settles |
| --- | --- | --- |
| 1 | [A2A protocol fundamentals](/a2a/01-a2a-protocol-fundamentals/) | Actors, Agent Cards, Messages/Parts/Artifacts, Tasks, sync vs streaming vs push, A2A vs MCP, v1.0 changes |
| 2 | [Agent cards and discovery](/a2a/02-agent-cards-and-discovery/) | Skills, capabilities, supported interfaces, security schemes, extended cards, discovery |
| 3 | [Your first A2A server](/a2a/03-first-a2a-server/) | SDK server setup, AgentExecutor, request handler, task store, Starlette/uvicorn routes |
| 4 | [Client and tasks](/a2a/04-a2a-client-and-tasks/) | Card resolver, A2A client, `SendMessage`, `GetTask`, `ListTasks`, `CancelTask` |
| 5 | [Messages, parts and artifacts](/a2a/05-messages-parts-and-artifacts/) | Text/file/data parts, artifacts, structured outputs, validation |
| 6 | [Task lifecycle and multi-turn](/a2a/06-task-lifecycle-and-multiturn/) | Task states, `contextId`, refinements, follow-ups, artifact references |
| 7 | [Streaming and push notifications](/a2a/07-streaming-and-push-notifications/) | Streaming message events over SSE, `SubscribeToTask`, push notification config, webhook security |
| 8 | [Integrating with agents and MCP](/a2a/08-integrating-with-agents-and-mcp/) | Wrapping LangGraph/FastMCP agents as A2A servers and calling remote A2A agents |
| 9 | [Multi-agent orchestration](/a2a/09-multi-agent-orchestration/) | Supervisor, sequential, hierarchical teams, fan-out, discovery, failure handling |
| 10 | [Auth, security and multi-tenancy](/a2a/10-auth-security-and-multitenancy/) | TLS, OAuth2/JWT/API keys, authorization, tenant isolation, prompt injection, audit logging |
| 11 | [Testing and observability](/a2a/11-testing-and-observability/) | In-process and local server tests, contract tests, tracing, metrics, structured logs |
| 12 | [Reliability and production deployment](/a2a/12-reliability-and-production-deployment/) | Error model, retries, idempotency, timeouts, persistent task stores, ASGI/Docker, health checks |
| 13 | [Extensions and interoperability](/a2a/13-extensions-and-interoperability/) | Extensions, custom protocol bindings, version negotiation, SDK vs raw JSON-RPC |
| 14 | [Capstone: agentic A2A system](/a2a/14-capstone-a2a-agent-system/) | Orchestrator + specialist agents, internal MCP tools, streaming, auth, tests, deployment config |

Read in order if A2A is new to you. If you already use FastMCP or LangGraph, lessons 1–4 give the protocol and SDK grounding; lessons 8–10 connect A2A to the agent systems you already build.

---

## 3. Setup

Each lesson includes its own Setup section with the exact packages it needs. The standard project setup is:

```bash
uv init a2a-course
cd a2a-course
uv add "a2a-sdk[all]" python-dotenv
```

Add `fastmcp` or `langchain-openai langchain langgraph` when a lesson integrates with MCP or an LLM agent. Lessons that do not call a model say so explicitly and need no API key.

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

Each lesson shows a short **focus snippet** for the concept, the expected output from an actual run, and collapsible **Full runnable scripts**. Normal lessons use two separate files — a server and a client — because that is how A2A works in production:

- `NN_topic_server.py` — a standalone A2A server with Agent Card, request handler, task store, ASGI routes and a `uvicorn` entrypoint reading `PORT` (default `8000`).
- `NN_topic_client.py` — a client that resolves the Agent Card and sends requests over HTTP using `A2A_BASE_URL` (default `http://127.0.0.1:8000`).

Copy both files into the same project directory and run the server in one terminal and the client in another:

```bash
# terminal 1
uv run 01_first_server_server.py
# terminal 2
uv run 01_first_server_client.py
```

The testing lesson explicitly shows in-process ASGI contract tests as a fast test pattern and a real server-process smoke test. Where an example makes real model calls, wording and timing can vary; lesson captions call this out.

Where a lesson quotes numbers or outputs, they come from a run on a given day, and non-deterministic parts are called out explicitly.

---

## 5. The rules the labs follow

- **Credentials never appear in source.** Scripts that call a model read `LAB_LLM_BASE_URL`, `LAB_LLM_API_KEY` and `LAB_LLM_MODEL` from `.env`; only the placeholder appears in tutorials.
- **Complete scripts, no shared helpers.** Server and client are separate full scripts, each with its own imports, setup, tiny mock data and assertions. Copy both from the collapsible blocks and run them as separate processes.
- **One concept per lesson.** Focus snippets stay short and strip incidental complexity; full scripts stay lean (aim for 60 lines or fewer each). Client scripts exit cleanly; server scripts are real long-running entrypoints.
- **A2A v1.0 APIs are verified.** Every script is checked against the installed `a2a-sdk`, not assumed from memory or older v0.3 docs.
- **The script is the source of truth.** Every full script is extracted from its article and re-run during verification, and expected output is captured from that exact script. Focus snippets are excerpts of the same script, not separate code.

---

## What to take away

- **MCP connects agents to tools; A2A connects agents to each other.**
- **Agent Cards advertise capabilities; Tasks represent long-running work; Artifacts carry results.**
- **Streaming reports progress over SSE; push notifications reach disconnected clients.**
- **A2A agents are opaque services** — secure, validate and trace every boundary.
- **The Python SDK handles the protocol plumbing** so you can focus on agent behavior.

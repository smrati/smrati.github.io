---
title: "A2A: Multi-agent orchestration"
description: "Coordinate A2A agents with skill-based discovery, supervisor selection, sequential context chaining and deterministic failure handling"
date: 2026-12-29
sidebar:
  order: 10
---

# A2A: Multi-agent orchestration

> **Audience:** Engineers who can already call one A2A agent and now need to coordinate several remote agents as a supervisor, a pipeline or a resilient team.

Part of the [A2A Protocol course](/a2a/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output shown above it.

An A2A orchestrator is an application that acts as an A2A **client** to several agents: it discovers their Agent Cards, selects one or more agents by the skills they advertise, sends messages or tasks, inspects task state and artifacts, and decides what to do next. This tutorial builds three deterministic orchestrators — a skill-based supervisor, a sequential two-agent pipeline with an explicit `contextId`, and a fallback supervisor that handles failed and unreachable agents. All lessons run offline against in-process ASGI apps, so no API key, model or network port is needed.

---

## Table of Contents

1. [Setup](#1-setup)
2. [Supervisor selection by Agent Card skills](#2-supervisor-selection-by-agent-card-skills)
3. [Sequential workflows and context chaining](#3-sequential-workflows-and-context-chaining)
4. [Failure handling and fallback](#4-failure-handling-and-fallback)
5. [Orchestration patterns compared](#5-orchestration-patterns-compared)
6. [What to take away](#6-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.10 or newer (`a2a-sdk==1.4.1` declares `Requires-Python >=3.10`)
- [uv](https://docs.astral.sh/uv/)
- **No API key, no `.env` file and no model endpoint.** Every lesson uses tiny deterministic Python handlers and in-process ASGI apps.

### Install dependencies

```bash
uv init a2a-orchestration
cd a2a-orchestration
uv add "a2a-sdk[all]"
```

The lessons were verified with `a2a-sdk==1.4.1`.

:::caution
Agent Cards in these lessons use only local `.local` endpoints and dummy values. Never put real tokens, API keys, OAuth secrets or private URLs in an Agent Card, prompt, task or artifact. Never commit `.env`.
:::

:::note
Expected outputs were captured from actual runs of the full scripts and are deterministic. Each lesson builds Starlette A2A apps in memory and wraps them in `httpx.ASGITransport`; hostnames such as `http://echo.local` and `http://math.local` only select the in-process app — no DNS lookup, socket or uvicorn server is started. Clients use `ClientConfig(streaming=False)`, so each `send_message` call yields one final `Message` or `Task`. No model is called, so wording does not vary; task IDs, message IDs, auto-generated context IDs and timestamps are produced by the SDK, asserted where relevant and **never printed**. Focus snippets assume the imports, helpers and setup from the full script in the same section.
:::

---

## 2. Supervisor selection by Agent Card skills

A supervisor should not hard-code "the echo agent lives at URL X". It fetches each candidate's **Agent Card** from `/.well-known/agent-card.json`, reads the advertised `skills`, and routes a request to the agent whose skill matches. The card is the contract: `id`, `tags`, `description`, `examples`, input/output modes and interfaces all help a supervisor (or an LLM planner) choose a specialist.

The official [Agent Discovery](https://a2a-protocol.org/latest/topics/agent-discovery/) guide describes three discovery strategies: the well-known URI, curated registries (a catalog of Agent Cards) and direct configuration. This lesson implements the well-known URI strategy in-process: `A2ACardResolver` fetches each card, `ClientFactory(...).create(card)` creates a JSON-RPC client for the card's declared interface, and the supervisor stores both the card and the client under the advertised skill ID.

`01_skill_discovery.py` — focus on discovering each Agent Card and selecting a specialist by its advertised skill (assumes `apps`, `stack` and `ask` from the full script):

```python
async def discover_and_route(apps, stack) -> None:
    registry = {}
    for name, app in apps.items():
        url = f"http://{name}.local"
        http = await stack.enter_async_context(
            httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url=url)
        )
        card = await A2ACardResolver(http, url).get_agent_card()
        client = ClientFactory(ClientConfig(streaming=False, httpx_client=http)).create(card)
        registry[card.skills[0].id] = (card, client)
    for text in ("6+7", "hello a2a"):
        card, client = registry["math" if "+" in text else "echo"]
        reply = await ask(client, text)
        print(f"selected {card.skills[0].id} -> {reply}")
```

Expected output (`uv run 01_skill_discovery.py`, full script below):

```text
selected math -> sum=13
selected echo -> echo:hello a2a
skills discovered: echo, math
```

What to notice:

- **Selection comes from the discovered card.** The registry is keyed by `card.skills[0].id`, and the supervisor chooses `math` for arithmetic and `echo` otherwise. It never assumes a fixed URL-to-skill mapping; the card is the source of truth.
- **Discovery is a normal HTTP GET to the well-known path.** `A2ACardResolver(http, url).get_agent_card()` fetches `http://<host>/.well-known/agent-card.json` through the shared ASGI transport, then `ClientFactory` picks the matching `JSONRPC` interface declared in `supported_interfaces`.
- **Both specialists answer with a direct `Message`.** The echo agent returns `echo:hello a2a`; the math agent parses `6+7` and returns `sum=13`. Because these are immediate messages, the supervisor does not create or poll tasks.
- **In production, guard the planner.** If an LLM chooses the skill, validate the chosen skill ID against the registry and keep an allowlist of agent endpoints/tenants. A model must never invent a new URL, credential or tenant; see [Auth, security and multi-tenancy](/a2a/10-auth-security-and-multitenancy/).
- **Discovery choices differ by deployment.** Well-known URIs fit public agents; curated registries fit large fleets; direct configuration fits private or regulated agents where the card itself is sensitive. Section 5 compares them.

<details>
<summary>Full runnable script: <code>01_skill_discovery.py</code></summary>

```python
import asyncio
from contextlib import AsyncExitStack
import httpx
from a2a.client import A2ACardResolver, ClientConfig, ClientFactory
from a2a.helpers import get_message_text, new_text_message
from a2a.server.agent_execution import AgentExecutor, RequestContext
from a2a.server.events import EventQueue
from a2a.server.request_handlers import DefaultRequestHandler
from a2a.server.routes import create_agent_card_routes, create_jsonrpc_routes
from a2a.server.tasks import InMemoryTaskStore
from a2a.types import AgentCapabilities, AgentCard, AgentInterface, AgentSkill, Role, SendMessageRequest
from starlette.applications import Starlette

class SkillExecutor(AgentExecutor):
    def __init__(self, handler): self.handler = handler

    async def execute(self, context: RequestContext, event_queue: EventQueue) -> None:
        reply = self.handler(context.get_user_input())
        await event_queue.enqueue_event(new_text_message(reply, role=Role.ROLE_AGENT, context_id=context.context_id))

    async def cancel(self, context, event_queue): raise NotImplementedError

def make_agent(host, skill, handler):
    card = AgentCard(
        name=f"{skill.name} Agent", description=skill.description, version="1.0.0",
        default_input_modes=["text/plain"], default_output_modes=["text/plain"],
        capabilities=AgentCapabilities(streaming=False),
        supported_interfaces=[AgentInterface(url=f"http://{host}", protocol_binding="JSONRPC", protocol_version="1.0")],
        skills=[skill],
    )
    request_handler = DefaultRequestHandler(agent_executor=SkillExecutor(handler), task_store=InMemoryTaskStore(), agent_card=card)
    return Starlette(routes=create_agent_card_routes(card) + create_jsonrpc_routes(request_handler, rpc_url="/"))

async def ask(client, text):
    request = SendMessageRequest(message=new_text_message(text, role=Role.ROLE_USER))
    async for event in client.send_message(request):
        if event.HasField("message"):
            return get_message_text(event.message)
    raise AssertionError("expected a direct message")

async def main():
    echo = AgentSkill(id="echo", name="Echo", description="Repeat text.", tags=["text"], input_modes=["text/plain"], output_modes=["text/plain"])
    math = AgentSkill(id="math", name="Math", description="Add two integers.", tags=["math"], input_modes=["text/plain"], output_modes=["text/plain"])
    apps = {
        "echo.local": make_agent("echo.local", echo, lambda text: f"echo:{text}"),
        "math.local": make_agent("math.local", math, lambda text: "sum=" + str(sum(map(int, text.split("+"))))),
    }
    async with AsyncExitStack() as stack:
        registry = {}
        for name, app in apps.items():
            url = f"http://{name}.local"
            http = await stack.enter_async_context(httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url=url))
            card = await A2ACardResolver(http, url).get_agent_card()
            registry[card.skills[0].id] = (card, ClientFactory(ClientConfig(streaming=False, httpx_client=http)).create(card))
        results = []
        for text in ("6+7", "hello a2a"):
            card, client = registry["math" if "+" in text else "echo"]
            reply = await ask(client, text)
            results.append((card.skills[0].id, reply))
            print(f"selected {card.skills[0].id} -> {reply}")
    assert results == [("math", "sum=13"), ("echo", "echo:hello a2a")]
    print("skills discovered:", ", ".join(sorted(registry)))

if __name__ == "__main__":
    asyncio.run(main())
```

</details>

---

## 3. Sequential workflows and context chaining

A sequential workflow (pipeline) sends the output of agent A into agent B and so on. With A2A, the handoff is explicit: A returns a `Task` whose artifact contains the result; the orchestrator extracts the artifact text and builds B's input message from it.

A2A's `contextId` is a **grouping label inside one agent's task store**. Tasks and messages sent with the same `contextId` to the same agent belong to the same logical conversation, which is what multi-turn refinements and `ListTasks` filtering use. Two things follow:

- **Same `contextId` across two different agents is only a correlation label.** Each agent has its own task store and sees only its own tasks; passing `"workflow-1"` to both agents helps you correlate logs and traces, but it does not share memory or state between agents.
- **Omit `contextId` and each server generates a fresh one.** Independent tasks should not accidentally share a context; explicit context IDs are how you opt into grouping.

`02_sequential_chaining.py` — focus on passing agent A's artifact into agent B under the same `contextId`:

```python
async def chain(clients) -> None:
    first = await send_task(clients["uppercase"], "hello a2a", "workflow-1")
    first_text = get_artifact_text(first.artifacts[0])
    second = await send_task(clients["length"], first_text, "workflow-1")
    second_text = get_artifact_text(second.artifacts[0])
    assert first_text == "HELLO A2A" and second_text == "length:9"
    assert first.context_id == second.context_id == "workflow-1"
```

Expected output (`uv run 02_sequential_chaining.py`, full script below):

```text
agent A: HELLO A2A
agent B: length:9
context_id: workflow-1
```

What to notice:

- **Agent A's artifact is agent B's input.** `uppercase` returns a completed `Task` with text artifact `HELLO A2A`; the orchestrator extracts it with `get_artifact_text` and sends that exact string to `length`, which returns `length:9`.
- **Both tasks carry the explicit `contextId`.** `"workflow-1"` is echoed by both servers and asserted on both tasks. Task IDs are generated by each server; the script asserts they exist but does not print them, so the output stays deterministic.
- **Context lives per agent.** Agent A and agent B each store their own task records. Passing the same `contextId` correlates the workflow; it does not give B access to A's memory, prompts or tools.
- **Independent work gets a new context.** Don't reuse a workflow context ID for unrelated requests, and don't let remote text or a model choose an arbitrary context ID belonging to another user's conversation.
- **Treat intermediate artifacts as untrusted.** Before feeding agent A's output to agent B (or to a file, shell, database or URL fetch), validate its type and bounds; see [Input validation and artifact safety](/a2a/10-auth-security-and-multitenancy/) and the integration patterns in [Integrating with agents and MCP](/a2a/08-integrating-with-agents-and-mcp/).

<details>
<summary>Full runnable script: <code>02_sequential_chaining.py</code></summary>

```python
import asyncio
from contextlib import AsyncExitStack
import httpx
from a2a.client import A2ACardResolver, ClientConfig, ClientFactory
from a2a.helpers import get_artifact_text, new_task_from_user_message, new_text_message, new_text_part
from a2a.server.agent_execution import AgentExecutor, RequestContext
from a2a.server.events import EventQueue
from a2a.server.request_handlers import DefaultRequestHandler
from a2a.server.routes import create_agent_card_routes, create_jsonrpc_routes
from a2a.server.tasks import InMemoryTaskStore, TaskUpdater
from a2a.types import AgentCapabilities, AgentCard, AgentInterface, AgentSkill, Role, SendMessageRequest, TaskState
from starlette.applications import Starlette

class TaskExecutor(AgentExecutor):
    def __init__(self, transform): self.transform = transform

    async def execute(self, context: RequestContext, event_queue: EventQueue) -> None:
        task = context.current_task or new_task_from_user_message(context.message)
        if context.current_task is None:
            await event_queue.enqueue_event(task)
        updater = TaskUpdater(event_queue, task.id, task.context_id)
        await updater.start_work()
        await updater.add_artifact(parts=[new_text_part(self.transform(context.get_user_input()))], name="result")
        await updater.complete()

    async def cancel(self, context, event_queue): raise NotImplementedError

def make_agent(host, skill_id, transform):
    card = AgentCard(
        name=f"{skill_id} agent", description="Sequential demo agent.", version="1.0.0",
        default_input_modes=["text/plain"], default_output_modes=["text/plain"],
        capabilities=AgentCapabilities(streaming=False),
        supported_interfaces=[AgentInterface(url=f"http://{host}", protocol_binding="JSONRPC", protocol_version="1.0")],
        skills=[AgentSkill(id=skill_id, name=skill_id.title(), description="Transform text.", tags=["workflow"], input_modes=["text/plain"], output_modes=["text/plain"])],
    )
    handler = DefaultRequestHandler(agent_executor=TaskExecutor(transform), task_store=InMemoryTaskStore(), agent_card=card)
    return Starlette(routes=create_agent_card_routes(card) + create_jsonrpc_routes(handler, rpc_url="/"))

async def send_task(client, text, context_id):
    request = SendMessageRequest(message=new_text_message(text, role=Role.ROLE_USER, context_id=context_id))
    async for event in client.send_message(request):
        if event.HasField("task"):
            return event.task
    raise AssertionError("expected a Task")

async def main():
    apps = {
        "upper.local": make_agent("upper.local", "uppercase", str.upper),
        "length.local": make_agent("length.local", "length", lambda text: f"length:{len(text)}"),
    }
    async with AsyncExitStack() as stack:
        clients = {}
        for name, app in apps.items():
            url = f"http://{name}.local"
            http = await stack.enter_async_context(httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url=url))
            card = await A2ACardResolver(http, url).get_agent_card()
            clients[card.skills[0].id] = ClientFactory(ClientConfig(streaming=False, httpx_client=http)).create(card)
        context_id = "workflow-1"
        first = await send_task(clients["uppercase"], "hello a2a", context_id)
        first_text = get_artifact_text(first.artifacts[0])
        second = await send_task(clients["length"], first_text, context_id)
        second_text = get_artifact_text(second.artifacts[0])
    print("agent A:", first_text)
    print("agent B:", second_text)
    print("context_id:", second.context_id)
    assert first_text == "HELLO A2A" and second_text == "length:9"
    assert first.context_id == second.context_id == context_id
    assert first.status.state == second.status.state == TaskState.TASK_STATE_COMPLETED
    assert first.id and second.id

if __name__ == "__main__":
    asyncio.run(main())
```

</details>

---

## 4. Failure handling and fallback

Distributed orchestration has three common failure shapes, and each has a different representation in A2A v1.0:

| Failure shape | What the agent returns | What the client sees |
| --- | --- | --- |
| Agent could not finish the work | A `Task` whose status is `TASK_STATE_FAILED` (or `TASK_STATE_REJECTED`, `TASK_STATE_CANCELED`) with an optional `TaskStatus.message` | A normal `StreamResponse` carrying the `Task`; read `task.status.state` and `task.status.message` |
| Request or execution error | The handler raises or returns a typed A2A error such as `InvalidParamsError` or `InternalError` | A JSON-RPC error mapped by the client to the matching SDK exception (for example `InvalidParamsError`, `InternalError`) |
| Agent unreachable | Card fetch returns 5xx, or the RPC call returns 5xx / cannot connect / times out | `AgentCardResolutionError` with `.status_code` on discovery, `A2AClientError` on HTTP or network errors, `A2AClientTimeoutError` on timeouts |

A supervisor should branch on those **typed states and exception classes** — never on message wording. The script below uses a primary agent that publishes a failed task and a backup agent that succeeds, plus a `down.local` app that always returns HTTP 503 to show the unreachable discovery path.

`03_failure_fallback.py` — focus on detecting a failed task, extracting its reason and falling back to the backup agent:

```python
async def fallback(primary, backup) -> None:
    kind, result = await send(primary, "process invoice")
    if kind == "task" and result.status.state == TaskState.TASK_STATE_FAILED:
        reason = get_message_text(result.status.message)
        kind, reply = await send(backup, "process invoice")
    assert reason == "primary unavailable"
    assert reply == "backup handled: process invoice"
```

Expected output (`uv run 03_failure_fallback.py`, full script below):

```text
primary: TASK_STATE_FAILED (primary unavailable)
fallback: backup handled: process invoice
down.local discovery failed: HTTP 503
```

What to notice:

- **A failed task is still a successful protocol exchange.** The primary executor publishes a `Task` and then `TaskUpdater.failed(...)` with a status message; the client receives a `Task` in `TASK_STATE_FAILED`, not an exception. The orchestrator checks `result.status.state` and reads the reason from `result.status.message`.
- **Fallback is a policy decision.** The orchestrator only calls `backup` after classifying the primary result. Production policies also cap retries, set per-call timeouts (`ClientCallContext(timeout=...)`) and record why the primary was skipped so the decision is auditable.
- **Unreachable discovery is a typed exception.** Fetching the card from the 503 app raises `AgentCardResolutionError` with `status_code == 503`. If the card is already cached, the RPC `send_message` call against the 503 app raises `A2AClientError` containing `HTTP Error 503`, and a connection failure raises `A2AClientError` with a `Network communication error` message. A timeout configured through `ClientCallContext` raises `A2AClientTimeoutError`.
- **Don't blindly retry side effects.** A retried `SendMessage` can duplicate work. Before retrying, check the task's state with `GetTask`, use idempotent designs where possible and keep retries bounded; see [Reliability and production deployment](/a2a/12-reliability-and-production-deployment/).
- **Use the protocol error types.** Raising `InternalError` inside an executor becomes a JSON-RPC internal error that the client receives as the SDK's `InternalError`, while a failed `Task` keeps partial artifacts and task state available for inspection. Choose deliberately which one your callers can handle.

<details>
<summary>Full runnable script: <code>03_failure_fallback.py</code></summary>

```python
import asyncio
from contextlib import AsyncExitStack
import httpx
from a2a.client import A2ACardResolver, ClientConfig, ClientFactory
from a2a.client.errors import AgentCardResolutionError
from a2a.helpers import get_message_text, new_task_from_user_message, new_text_message
from a2a.server.agent_execution import AgentExecutor, RequestContext
from a2a.server.events import EventQueue
from a2a.server.request_handlers import DefaultRequestHandler
from a2a.server.routes import create_agent_card_routes, create_jsonrpc_routes
from a2a.server.tasks import InMemoryTaskStore, TaskUpdater
from a2a.types import AgentCapabilities, AgentCard, AgentInterface, AgentSkill, Role, SendMessageRequest, TaskState
from starlette.applications import Starlette
from starlette.responses import JSONResponse

class FailingExecutor(AgentExecutor):
    async def execute(self, context: RequestContext, event_queue: EventQueue) -> None:
        task = new_task_from_user_message(context.message)
        await event_queue.enqueue_event(task)
        updater = TaskUpdater(event_queue, task.id, task.context_id)
        await updater.failed(message=new_text_message("primary unavailable", role=Role.ROLE_AGENT))

    async def cancel(self, context, event_queue): raise NotImplementedError

class BackupExecutor(AgentExecutor):
    async def execute(self, context: RequestContext, event_queue: EventQueue) -> None:
        reply = f"backup handled: {context.get_user_input()}"
        await event_queue.enqueue_event(new_text_message(reply, role=Role.ROLE_AGENT, context_id=context.context_id))

    async def cancel(self, context, event_queue): raise NotImplementedError

def make_agent(host, executor):
    card = AgentCard(
        name="Agent", description="Failure demo agent.", version="1.0.0",
        default_input_modes=["text/plain"], default_output_modes=["text/plain"],
        capabilities=AgentCapabilities(streaming=False),
        supported_interfaces=[AgentInterface(url=f"http://{host}", protocol_binding="JSONRPC", protocol_version="1.0")],
        skills=[AgentSkill(id="work", name="Work", description="Process a request.", tags=["demo"], input_modes=["text/plain"], output_modes=["text/plain"])],
    )
    handler = DefaultRequestHandler(agent_executor=executor, task_store=InMemoryTaskStore(), agent_card=card)
    return Starlette(routes=create_agent_card_routes(card) + create_jsonrpc_routes(handler, rpc_url="/"))

async def connect(name, app, stack):
    url = f"http://{name}.local"
    http = await stack.enter_async_context(httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url=url))
    card = await A2ACardResolver(http, url).get_agent_card()
    return ClientFactory(ClientConfig(streaming=False, httpx_client=http)).create(card)

async def send(client, text):
    request = SendMessageRequest(message=new_text_message(text, role=Role.ROLE_USER))
    async for event in client.send_message(request):
        if event.HasField("task"):
            return "task", event.task
        if event.HasField("message"):
            return "message", get_message_text(event.message)
    raise AssertionError("no response")

async def main():
    async def unavailable(scope, receive, send):
        await JSONResponse({"error": "unavailable"}, status_code=503)(scope, receive, send)

    async with AsyncExitStack() as stack:
        primary = await connect("primary", make_agent("primary.local", FailingExecutor()), stack)
        backup = await connect("backup", make_agent("backup.local", BackupExecutor()), stack)
        kind, result = await send(primary, "process invoice")
        assert kind == "task" and result.status.state == TaskState.TASK_STATE_FAILED
        reason = get_message_text(result.status.message)
        print(f"primary: {TaskState.Name(result.status.state)} ({reason})")
        kind, reply = await send(backup, "process invoice")
        assert kind == "message" and reply == "backup handled: process invoice"
        print("fallback:", reply)
        down_url = "http://down.local"
        down_http = await stack.enter_async_context(httpx.AsyncClient(transport=httpx.ASGITransport(app=unavailable), base_url=down_url))
        try:
            await A2ACardResolver(down_http, down_url).get_agent_card()
            raise AssertionError("discovery should have failed")
        except AgentCardResolutionError as exc:
            print(f"down.local discovery failed: HTTP {exc.status_code}")
            assert exc.status_code == 503
    assert reason == "primary unavailable"

if __name__ == "__main__":
    asyncio.run(main())
```

</details>

---

## 5. Orchestration patterns compared

Supervisor selection is only one topology. The same SDK building blocks — Agent Cards, `ClientFactory`, `send_message`, `Task` state and artifacts — implement all of these:

| Pattern | Shape | How it maps to A2A | Good for | Watch out for |
| --- | --- | --- | --- | --- |
| **Supervisor / router** | One orchestrator chooses one specialist per request | Discover cards, select by skill ID/tags, send a `Message` or `SendMessageRequest` to the chosen client | Mixed workloads with clear specialists (lesson 1) | Stale cards, wrong skill selection by an LLM planner, authorization per specialist |
| **Sequential pipeline** | A → B → C; each step consumes the previous artifact | Extract `Artifact` text/data from A's completed `Task`, validate it, send it to B under the same or a new `contextId` | Deterministic multi-step transformations (lesson 2) | Intermediate schema drift, context-ID confusion, untrusted intermediate content |
| **Fan-out / fan-in** | Broadcast one request to several agents in parallel, then aggregate | Call several clients concurrently (for example `asyncio.gather`) and merge results or artifacts by source | Independent subtasks, multi-source research, cross-checks | Partial failures, timeouts, cost, duplicate side effects, result ranking |
| **Hierarchical team** | A supervisor delegates to sub-supervisors, which delegate to specialists | Any A2A agent can itself be a client of other agents; each level only sees cards and tasks | Large domains owned by different teams or organizations | Latency and cost grow with depth; auth delegation; tracing across hops; recursion limits |

**A2A vs in-process multi-agent.** In-process frameworks such as LangGraph give you shared state, direct function calls and low latency inside one process. A2A gives you an **opaque service boundary**: each agent keeps its own prompts, memory, tools, scaling and security, and the only contract is the card plus the protocol. Use in-process orchestration for tightly coupled steps inside one team's agent; use A2A when specialists are separate services, frameworks or organizations, need independent deployment or data boundaries, or must be discovered dynamically. The two compose: an in-process graph can be wrapped as an A2A server and called by an A2A supervisor, as shown in [Integrating with agents and MCP](/a2a/08-integrating-with-agents-and-mcp/).

**Agent discovery and selection.** Choose discovery by deployment: well-known URI for public agents, a curated registry for an organization-wide catalog, or direct configuration for private/regulated agents (see [Agent Discovery](https://a2a-protocol.org/latest/topics/agent-discovery/)). Whatever the source, the selection loop is the same: fetch and cache the card, filter by skill `id`/`tags`/modes, confirm the interface and security requirements, then send the task. Re-check authorization at the remote agent; a supervisor selecting an agent is not a substitute for that agent authenticating and authorizing the caller (next lesson: [Auth, security and multi-tenancy](/a2a/10-auth-security-and-multitenancy/)).

---

## 6. What to take away

- **An A2A orchestrator is a client** that discovers Agent Cards, selects agents by skills and combines messages, tasks and artifacts.
- **Agent Cards are the routing contract** — discover them, validate the selected skill, and cache them deliberately rather than hard-coding endpoints.
- **Sequential handoffs are explicit** — read A's artifact, validate it, and pass it to B; `contextId` groups tasks at one agent, it does not share state across agents.
- **Handle failures by type** — failed/rejected/canceled `Task` states, typed A2A errors and `A2AClientError`/`AgentCardResolutionError`/`A2AClientTimeoutError` exceptions — then apply bounded retries and fallback.
- **Pick the topology that matches the boundary** — supervisor, pipeline, fan-out or hierarchy; use A2A across service and organizational boundaries and in-process orchestration for tightly coupled logic.

---
title: "A2A: Protocol fundamentals"
description: "Understand the A2A v1.0 protocol model — actors, opaque agents, Agent Cards, Messages and Parts, Artifacts, Tasks, and sync vs streaming vs push interactions — with verified a2a-sdk 1.4.1 scripts"
date: 2026-12-29
sidebar:
  order: 2
---

# A2A: Protocol fundamentals

> **Audience:** AI engineers new to the Agent2Agent protocol who want a correct mental model and the core SDK objects before building a server or client.

Part of the [A2A Protocol course](/a2a/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable scripts are in the collapsible **Full runnable script** blocks in the same section — copy them into files, run them, and compare the output with the expected output shown above it.

The Agent2Agent (A2A) protocol is an open standard for communication between opaque agentic applications over HTTP. Version 1.0 defines a protobuf data model with JSON-RPC 2.0, HTTP+JSON and gRPC bindings, and the Python SDK (`a2a-sdk==1.4.1`) exposes that model as generated types in `a2a.types`. This tutorial builds the core objects with the SDK, inspects their normalized fields, and then serves a minimal echo agent from a real local A2A server and calls it from a separate client process over HTTP. It calls no model and needs no API key; the round-trip example only uses a loopback socket on `127.0.0.1`.

---

## Table of Contents

1. [Setup](#1-setup)
2. [Actors and core objects](#2-actors-and-core-objects)
3. [How agents talk: sync, streaming and push](#3-how-agents-talk-sync-streaming-and-push)
4. [Messages and Parts](#4-messages-and-parts)
5. [Tasks, statuses and Artifacts](#5-tasks-statuses-and-artifacts)
6. [Response shapes: Messages, Tasks and stream events](#6-response-shapes-messages-tasks-and-stream-events)
7. [A minimal SendMessage round trip](#7-a-minimal-sendmessage-round-trip)
8. [A2A vs MCP and v1.0 changes](#8-a2a-vs-mcp-and-v10-changes)
9. [What to take away](#9-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.10 or newer (`a2a-sdk==1.4.1` declares `Requires-Python: >=3.10`)
- [uv](https://docs.astral.sh/uv/) (or pip/venv — the imports are the same)
- **No API key, model endpoint or `.env` file is needed.** The model-only scripts run offline against the SDK; the round-trip lesson starts a local server on `127.0.0.1` (default port `8000`) and connects a separate client process over HTTP. There is no model call and no external network call.

### Install dependencies

```bash
uv init a2a-fundamentals
cd a2a-fundamentals
uv add "a2a-sdk[all]"
```

:::caution
These lessons need no `.env` file and no API key. If you extend an example to call a model, keep credentials in `.env`, add it to `.gitignore`, and never commit that file or paste a real key into code.
:::

:::note
The expected outputs below were captured from actual runs of the full scripts with `a2a-sdk==1.4.1` on Python 3.14. The model-only scripts are single-file and deterministic; the round-trip lesson runs `04_roundtrip_server.py` in one terminal and `04_roundtrip_client.py` in another, and the expected output shows the client's stdout. A real A2A server and client are separate services and often separate projects; for these tutorials both files live in the same demo project so you do not need two `uv` projects. The server binds `127.0.0.1` and reads `PORT` (default `8000`), the client reads `A2A_BASE_URL` (default `http://127.0.0.1:8000`), and the Agent Card advertises the same local endpoint. Every full script includes deterministic `assert` lines; the client does not print generated task/context/message IDs or timestamps, and uvicorn logs stay in the server terminal. Focus snippets are excerpts from the same section's full script and assume its imports and objects. Because the SDK uses protobuf-generated types, Python attributes are `snake_case` (`message_id`, `context_id`, `supported_interfaces`) while JSON on the wire is `camelCase` (`messageId`, `contextId`, `supportedInterfaces`). This course targets A2A v1.0: older v0.3 examples use different operation names, separate `TextPart`/`FilePart`/`DataPart` types, `kind` discriminators and lowercase enum strings, so do not mix them with the code below.
:::

---

## 2. Actors and core objects

Every A2A interaction has three roles:

- **User** — the person or automated service with a goal to accomplish.
- **A2A client (client agent)** — the application or agent that acts on the user's behalf. It discovers the remote agent's Agent Card and sends A2A messages or tasks over HTTP.
- **A2A server (remote agent)** — an agentic system exposing an HTTP endpoint and an Agent Card. It receives messages, executes work and returns messages, tasks, artifacts or stream updates.

The remote agent is **opaque**: its prompts, memory, internal tools and model choice stay behind its endpoint. Clients integrate only through the protocol contract — the Agent Card, Message, Part, Artifact and Task objects. That is what lets a LangGraph orchestrator, a FastMCP-backed agent or a Python service collaborate without sharing internals.

| Object | SDK type | Purpose |
| --- | --- | --- |
| **Agent Card** | `AgentCard` | JSON metadata describing identity, endpoints, capabilities, skills and auth. Published at `/.well-known/agent-card.json` or fetched by other discovery means. |
| **Message** | `Message` | One turn of communication with a `role` (`ROLE_USER` or `ROLE_AGENT`), a `message_id`, optional `context_id`/`task_id` and one or more `Part`s. |
| **Part** | `Part` | Content container with a `oneof` holding exactly one of `text`, `raw`, `url` or `data`, plus `media_type`, `filename` and `metadata`. |
| **Artifact** | `Artifact` | A concrete deliverable produced during a task: `artifact_id`, `name`, `description` and `parts`. |
| **Task** | `Task` | A stateful unit of work with `id`, `context_id`, `status`, `artifacts` and `history`. |
| **contextId** | `Message.context_id`, `Task.context_id` | Identifier that groups related tasks and messages across a conversation. The server generates it; the client reuses it for follow-ups. |

An **Agent Card** is the machine-readable contract a client reads before talking to an agent. Its fields and discovery patterns are the whole subject of [Agent cards and discovery](/a2a/02-agent-cards-and-discovery/); for now, think of it as the document that tells a client where the agent lives, which protocol versions and transports it supports, whether streaming or push notifications are available, which skills it offers and how to authenticate.

A2A runs over **HTTP(S)**. The default binding is **JSON-RPC 2.0**: clients POST method calls such as `SendMessage`, `GetTask`, `ListTasks`, `CancelTask` and `SubscribeToTask` to the agent endpoint. v1.0 also standardizes HTTP+JSON (REST) and gRPC bindings listed in the Agent Card's `supported_interfaces`, each with its own `protocol_version`. In v1.0 all resource IDs are simple literals (UUIDs), not compound paths like `tasks/{id}`.

---

## 3. How agents talk: sync, streaming and push

When a client sends a message, the agent chooses the response shape from the work involved:

| Aspect | Stateless `Message` response | Stateful `Task` response |
| --- | --- | --- |
| When to use | Immediate, self-contained reply; nothing to track | Long-running or multi-step work that needs status tracking or follow-ups |
| Returned object | `Message` | `Task` with `id`, `context_id`, `status`, `artifacts`, `history` |
| Lifecycle | None — the exchange is complete | Explicit states (`TASK_STATE_SUBMITTED`, `TASK_STATE_WORKING`, `TASK_STATE_INPUT_REQUIRED`, terminal states, …) |
| Follow-up | Send a new message with the same `context_id` | Continue the task with the same `context_id`/`task_id` until terminal; refinements start a new task in the same context |
| How to detect in the SDK | `SendMessageResponse.WhichOneof("payload") == "message"` | `SendMessageResponse.WhichOneof("payload") == "task"` |

For long-running work, clients have two ways to receive updates:

| Aspect | Streaming (SSE) | Push notifications (webhook) |
| --- | --- | --- |
| Connection | Client keeps an open HTTP response with `text/event-stream` | Server POSTs to a client-provided webhook URL |
| Capability flag | `capabilities.streaming = True` | `capabilities.push_notifications = True` |
| Start / configure | `SendStreamingMessage` or `SubscribeToTask` | Supply `TaskPushNotificationConfig` in `SendMessage`/`SendStreamingMessage`, or call `CreateTaskPushNotificationConfig` |
| Event shape | `StreamResponse` payloads (`task`, `message`, `status_update`, `artifact_update`) | The same `StreamResponse` payload shape, delivered by HTTP POST |
| Best for | Live progress, incremental artifacts, interactive chats | Very long-running tasks and disconnected clients (mobile, serverless) |
| Ends when | Task reaches a terminal or interrupted state and the server closes the stream | Server notifies on significant changes; client calls `GetTask` for full state |

Push notifications are server-initiated outbound HTTP: servers should validate webhook URLs against SSRF and authenticate to the webhook (for example with a signed JWT or token), while webhook receivers must verify authenticity before trusting the payload. Streaming and push are covered in depth in [Streaming and push notifications](/a2a/07-streaming-and-push-notifications/).

---

## 4. Messages and Parts

A `Message` carries one conversational turn. Its `parts` list can mix content types in the same message: text, inline bytes (`raw`), a URL, or structured JSON data (`data`). The SDK's helpers create valid UUIDs and wrap structured data in a protobuf `Value`, which means whole numbers read back as floats (`42.0` below).

`01_message_and_parts.py` — focus on building a multi-part message and reading it with helpers:

```python
report_message = new_message(
    parts=[
        new_text_part("Order 42 is ready.", media_type="text/plain"),
        new_data_part(
            {"order_id": 42, "status": "ready"}, media_type="application/json"
        ),
    ],
    context_id="ctx-1",
    role=Role.ROLE_AGENT,
)
report_message.message_id = "msg-002"

print(get_message_text(report_message))       # Order 42 is ready.
print([dict(sorted(d.items())) for d in get_data_parts(report_message.parts)])  # [{'order_id': 42.0, 'status': 'ready'}]
```

Expected output (`uv run 01_message_and_parts.py`, no API key needed, deterministic, full script below):

```text
role: ROLE_USER
context id: ctx-1
user text: Check order 42
report parts: text, data
report text: Order 42 is ready.
report data: [{'order_id': 42.0, 'status': 'ready'}]
```

What to notice:

- **A `Message` is a role plus parts.** The user message has `role == Role.ROLE_USER`; the report has `Role.ROLE_AGENT`. Print the enum name with `Role.Name(message.role)` — printing the raw enum gives the integer `1` or `2`.
- **`Part` content is a `oneof`.** `part.WhichOneof("content")` returns `"text"`, `"data"`, `"url"` or `"raw"` (the same member-presence rule JSON uses in v1.0 instead of the old `kind` field). There is no `Message.WhichOneof`; inspect the parts instead.
- **Helpers do the boilerplate.** `new_text_message`, `new_text_part`, `new_data_part` and `new_message` generate UUIDs for IDs, so the script overwrites `message_id` with fixed values to make its output reproducible.
- **Text and data parts are read differently.** `get_message_text()` joins only text parts; `get_data_parts()` returns the structured values. A data part's integer `42` comes back as `42.0` because it is stored in `google.protobuf.Value`, whose numbers are doubles — plan for it when parsing structured parts.
- **`context_id` groups the exchange.** Both messages share `ctx-1`; later turns sent with the same `context_id` belong to the same conversation and can reference previous tasks. See [Messages, parts and artifacts](/a2a/05-messages-parts-and-artifacts/) for file and binary parts.

<details>
<summary>Full runnable script: <code>01_message_and_parts.py</code></summary>

```python
from a2a.helpers import (
    get_data_parts,
    get_message_text,
    new_data_part,
    new_message,
    new_text_message,
    new_text_part,
)
from a2a.types import Role

user_message = new_text_message(
    "Check order 42", role=Role.ROLE_USER, context_id="ctx-1"
)
user_message.message_id = "msg-001"

report_message = new_message(
    parts=[
        new_text_part("Order 42 is ready.", media_type="text/plain"),
        new_data_part(
            {"order_id": 42, "status": "ready"}, media_type="application/json"
        ),
    ],
    context_id="ctx-1",
    role=Role.ROLE_AGENT,
)
report_message.message_id = "msg-002"

print("role:", Role.Name(user_message.role))
print("context id:", user_message.context_id)
print("user text:", get_message_text(user_message))
print("report parts:", ", ".join(p.WhichOneof("content") for p in report_message.parts))
print("report text:", get_message_text(report_message))
print("report data:", [dict(sorted(d.items())) for d in get_data_parts(report_message.parts)])

assert user_message.role == Role.ROLE_USER
assert len(user_message.parts) == 1
assert user_message.parts[0].WhichOneof("content") == "text"
assert report_message.role == Role.ROLE_AGENT
assert report_message.parts[0].WhichOneof("content") == "text"
assert report_message.parts[1].WhichOneof("content") == "data"
assert report_message.parts[1].media_type == "application/json"
assert get_message_text(report_message) == "Order 42 is ready."
assert get_data_parts(report_message.parts) == [
    {"order_id": 42.0, "status": "ready"}
]
```

</details>

---

## 5. Tasks, statuses and Artifacts

A `Task` is how an agent tracks work that outlives a single reply. It has a unique `id`, a `context_id`, a `status` (`TaskStatus` with a `state`, optional message and timestamp), a `history` of messages and one or more `artifacts`. The lifecycle starts at `TASK_STATE_SUBMITTED`, moves through `TASK_STATE_WORKING` (and possibly `TASK_STATE_INPUT_REQUIRED` or `TASK_STATE_AUTH_REQUIRED`), and ends in a terminal state: `TASK_STATE_COMPLETED`, `TASK_STATE_FAILED`, `TASK_STATE_CANCELED` or `TASK_STATE_REJECTED`.

`02_task_and_artifact.py` — focus on a task lifecycle transition and its artifact:

```python
task = new_task_from_user_message(user_message)
initial_state = TaskState.Name(task.status.state)

artifact = new_text_artifact(
    name="summary", text="Three key points.", artifact_id="art-1"
)
task.artifacts.append(artifact)
task.status.state = TaskState.TASK_STATE_COMPLETED

print(initial_state)                                  # TASK_STATE_SUBMITTED
print(TaskState.Name(task.status.state))              # TASK_STATE_COMPLETED
print(task.status.state in TERMINAL_TASK_STATES)      # True
print(get_artifact_text(artifact))                    # Three key points.
```

Expected output (`uv run 02_task_and_artifact.py`, no API key needed, deterministic, full script below):

```text
task id: task_7
context id: ctx-7
initial state: TASK_STATE_SUBMITTED
final state: TASK_STATE_COMPLETED
terminal: True
history length: 2
artifact id: art-1
artifact text: Three key points.
```

What to notice:

- **`new_task_from_user_message()` enforces the basics.** It requires a `ROLE_USER` message with non-empty parts, uses the message's `task_id`/`context_id` when set (otherwise it generates UUIDs), starts in `TASK_STATE_SUBMITTED` and seeds `history` with the user message.
- **Enums are values, not strings.** `TaskState.TASK_STATE_COMPLETED` is the v1.0 name; pass it through `TaskState.Name(...)` for display. `TERMINAL_TASK_STATES` from `a2a.utils.constants` contains `COMPLETED`, `CANCELED`, `FAILED` and `REJECTED`; `INTERRUPTED_TASK_STATES` contains `INPUT_REQUIRED` and `AUTH_REQUIRED`.
- **Protobuf message fields are not reassignable.** `task.status = TaskStatus(...)` raises `AttributeError`; mutate `task.status.state` directly (as the script does) or call `task.status.CopyFrom(...)`.
- **Artifacts are the deliverables.** They carry their own `artifact_id`, `name` and `parts`; `task.artifacts.append(...)` attaches the result to the task, while `history` records the conversation.
- **Terminal tasks are immutable.** Once a task reaches a terminal state it cannot restart. A refinement is a new task in the same `context_id`, optionally referencing earlier tasks with `reference_task_ids`. Later lessons cover task lifecycle and multi-turn refinements.

<details>
<summary>Full runnable script: <code>02_task_and_artifact.py</code></summary>

```python
from a2a.helpers import (
    get_artifact_text,
    new_text_artifact,
    new_text_message,
    new_task_from_user_message,
)
from a2a.types import Role, TaskState, TaskStatus
from a2a.utils.constants import TERMINAL_TASK_STATES

user_message = new_text_message(
    "Summarize these notes", role=Role.ROLE_USER, context_id="ctx-7"
)
user_message.message_id = "msg-100"
user_message.task_id = "task_7"

task = new_task_from_user_message(user_message)
initial_state = TaskState.Name(task.status.state)

artifact = new_text_artifact(
    name="summary", text="Three key points.", artifact_id="art-1"
)
task.artifacts.append(artifact)

task.status.state = TaskState.TASK_STATE_COMPLETED
agent_message = new_text_message(
    "Done.", role=Role.ROLE_AGENT, context_id=task.context_id, task_id=task.id
)
agent_message.message_id = "msg-101"
task.history.append(agent_message)

print("task id:", task.id)
print("context id:", task.context_id)
print("initial state:", initial_state)
print("final state:", TaskState.Name(task.status.state))
print("terminal:", task.status.state in TERMINAL_TASK_STATES)
print("history length:", len(task.history))
print("artifact id:", artifact.artifact_id)
print("artifact text:", get_artifact_text(artifact))

assert task.id == "task_7"
assert task.context_id == "ctx-7"
assert initial_state == "TASK_STATE_SUBMITTED"
assert task.status.state == TaskState.TASK_STATE_COMPLETED
assert task.status.state in TERMINAL_TASK_STATES
assert len(task.history) == 2
assert get_artifact_text(artifact) == "Three key points."
```

</details>

---

## 6. Response shapes: Messages, Tasks and stream events

The SDK models responses as protobuf `oneof`s, so a client always knows which shape it received by checking the populated member instead of inspecting ad-hoc `kind` strings. A non-streaming `SendMessage` returns a `SendMessageResponse` whose payload is either `message` or `task`. Streaming wraps each event in a `StreamResponse` whose payload is `task`, `message`, `status_update` or `artifact_update`.

`03_response_shapes.py` — focus on the payload discriminator on sync and streaming responses:

```python
sync_reply = SendMessageResponse(message=reply_message)
task_reply = SendMessageResponse(task=task)
status_update = StreamResponse(
    status_update=new_text_status_update_event(
        task.id, task.context_id, TaskState.TASK_STATE_WORKING, "Working on it"
    )
)

print(sync_reply.WhichOneof("payload"))     # message
print(task_reply.WhichOneof("payload"))     # task
print(status_update.WhichOneof("payload"))  # status_update
```

Expected output (`uv run 03_response_shapes.py`, no API key needed, deterministic, full script below):

```text
sync reply payload: message
task reply payload: task
status event payload: status_update
artifact event payload: artifact_update
```

What to notice:

- **`WhichOneof("payload")` is the branch point.** Given a response, clients dispatch on `"message"` versus `"task"`; given a stream update, they dispatch on `"task"`, `"message"`, `"status_update"` or `"artifact_update"`.
- **The JSON wire format uses member presence.** On the wire the same object is `{"message": {...}}`, `{"task": {...}}`, `{"statusUpdate": {...}}` or `{"artifactUpdate": {...}}` — there is no `kind` field in v1.0 streaming events.
- **`TaskStatusUpdateEvent` has no `final` flag in v1.0.** The server closes the stream when the task reaches a terminal or interrupted state instead; `TaskArtifactUpdateEvent` uses `append` and `last_chunk` for chunked artifacts.
- **Status updates can carry a message.** `new_text_status_update_event()` attaches an agent `Message` under `status.message` (the `"Working on it"` text above) so a stream can report progress without creating an artifact.
- **Push notifications reuse `StreamResponse`.** Webhook payloads have the same union shape, so one parser handles both streams and webhooks.

<details>
<summary>Full runnable script: <code>03_response_shapes.py</code></summary>

```python
from a2a.helpers import (
    new_text_artifact_update_event,
    new_text_message,
    new_text_status_update_event,
)
from a2a.types import (
    Role,
    SendMessageResponse,
    StreamResponse,
    Task,
    TaskState,
    TaskStatus,
)

reply_message = new_text_message(
    "Immediate answer", role=Role.ROLE_AGENT, context_id="ctx-1"
)
reply_message.message_id = "msg-201"
task = Task(
    id="task_1",
    context_id="ctx-1",
    status=TaskStatus(state=TaskState.TASK_STATE_WORKING),
)

sync_reply = SendMessageResponse(message=reply_message)
task_reply = SendMessageResponse(task=task)
status_event = new_text_status_update_event(
    task.id, task.context_id, TaskState.TASK_STATE_WORKING, "Working on it"
)
artifact_event = new_text_artifact_update_event(
    task.id, task.context_id, "result", "Partial result", last_chunk=True
)
status_update = StreamResponse(status_update=status_event)
artifact_update = StreamResponse(artifact_update=artifact_event)

print("sync reply payload:", sync_reply.WhichOneof("payload"))
print("task reply payload:", task_reply.WhichOneof("payload"))
print("status event payload:", status_update.WhichOneof("payload"))
print("artifact event payload:", artifact_update.WhichOneof("payload"))

assert sync_reply.WhichOneof("payload") == "message"
assert task_reply.WhichOneof("payload") == "task"
assert status_update.WhichOneof("payload") == "status_update"
assert artifact_update.WhichOneof("payload") == "artifact_update"
assert status_event.status.message.parts[0].text == "Working on it"
assert artifact_event.artifact.name == "result"
assert artifact_event.last_chunk is True
```

</details>

---

## 7. A minimal SendMessage round trip

The pieces above become a working A2A interaction once an `AgentExecutor` is wired to `DefaultRequestHandler` and served over HTTP. The handler receives a `SendMessageRequest`, builds a `RequestContext`, runs the executor and turns the events the executor enqueues into the response. The executor below enqueues a single `Message`, so the interaction is stateless and the handler returns a `Message` directly — no task is created. Run `04_roundtrip_server.py` in one terminal and `04_roundtrip_client.py` in another: the client resolves the Agent Card and sends one JSON-RPC `SendMessage` request to the server over localhost. In production the server and client are independent services and can live in separate projects.

`04_roundtrip_server.py` — focus on an executor that answers with a stateless `Message`:

```python
class EchoExecutor(AgentExecutor):
    async def execute(self, context: RequestContext, event_queue: EventQueue) -> None:
        reply = new_text_message(
            f"echo: {get_message_text(context.message)}",
            role=Role.ROLE_AGENT,
            task_id=context.task_id,
            context_id=context.context_id,
        )
        await event_queue.enqueue_event(reply)

    async def cancel(self, context: RequestContext, event_queue: EventQueue) -> None:
        return
```

Expected output (terminal 1: uv run 04_roundtrip_server.py; terminal 2: uv run 04_roundtrip_client.py — no API key needed, deterministic except generated IDs which are not printed, full scripts below):

```text
result type: Message
result role: ROLE_AGENT
result text: echo: ping
context id present: True
```

What to notice:

- **`AgentExecutor` has two methods.** `execute()` reads the incoming request from `RequestContext` and publishes events with `event_queue.enqueue_event(...)`; `cancel()` handles cancellation requests. The snippet shows the executor class, while the full server script wires it to `DefaultRequestHandler`, Starlette routes and a `uvicorn` entrypoint, and the client script sends the request over HTTP.
- **`DefaultRequestHandler` orchestrates the protocol.** In `a2a-sdk 1.4.1`, `a2a.server.request_handlers.DefaultRequestHandler` is the v2 handler. It needs an executor, a task store (`InMemoryTaskStore` here) and the agent's `AgentCard`. The card must include its required fields and at least one skill, or the SDK logs a spec-compliance warning.
- **A single `Message` event means a stateless reply.** Because `execute()` enqueues only a `Message`, the handler returns that `Message` (not a `Task`), preserving the `context_id` from the request. To run stateful work you enqueue a `Task` first and then status/artifact events; that path is built and served over HTTP in [Your first A2A server](/a2a/03-first-a2a-server/).
- **`context.message` is the user's `Message`.** `get_message_text()` extracts its text, and `context.context_id`/`context.task_id` are populated by the handler (with generated UUIDs when the client omitted them). The client asserts only stable fields and never prints generated IDs.
- **This is the core of every A2A server.** The server script exposes the card route and the JSON-RPC route at `/`; lesson 3 breaks down the same Starlette route wiring and adds task-mode execution, and [Client and tasks](/a2a/04-a2a-client-and-tasks/) adds task operations over the same client API.

<details>
<summary>Full runnable script: <code>04_roundtrip_server.py</code></summary>

```python
import os

import uvicorn
from starlette.applications import Starlette

from a2a.helpers import get_message_text, new_text_message
from a2a.server.agent_execution import AgentExecutor, RequestContext
from a2a.server.events import EventQueue
from a2a.server.request_handlers import DefaultRequestHandler
from a2a.server.routes import create_agent_card_routes, create_jsonrpc_routes
from a2a.server.tasks import InMemoryTaskStore
from a2a.types import AgentCapabilities, AgentCard, AgentInterface, AgentSkill, Role

PORT = int(os.environ.get("PORT", "8000"))
BASE_URL = f"http://127.0.0.1:{PORT}"


class EchoExecutor(AgentExecutor):
    async def execute(self, context: RequestContext, event_queue: EventQueue) -> None:
        reply = new_text_message(
            f"echo: {get_message_text(context.message)}",
            role=Role.ROLE_AGENT,
            task_id=context.task_id,
            context_id=context.context_id,
        )
        await event_queue.enqueue_event(reply)

    async def cancel(self, context: RequestContext, event_queue: EventQueue) -> None:
        return


card = AgentCard(
    name="Echo Agent", description="Echoes text back.", version="1.0.0",
    supported_interfaces=[AgentInterface(
        url=BASE_URL, protocol_binding="JSONRPC", protocol_version="1.0"
    )],
    capabilities=AgentCapabilities(streaming=False),
    default_input_modes=["text/plain"], default_output_modes=["text/plain"],
    skills=[AgentSkill(
        id="echo", name="Echo", description="Echo the user text.", tags=["demo"],
        input_modes=["text/plain"], output_modes=["text/plain"],
    )],
)
handler = DefaultRequestHandler(
    agent_executor=EchoExecutor(), task_store=InMemoryTaskStore(), agent_card=card
)
app = Starlette(
    routes=create_agent_card_routes(card) + create_jsonrpc_routes(handler, "/")
)

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=int(os.environ.get("PORT", "8000")))
```

</details>

<details>
<summary>Full runnable script: <code>04_roundtrip_client.py</code></summary>

```python
import asyncio
import os

import httpx
from a2a.client import A2ACardResolver, ClientConfig, create_client
from a2a.helpers import get_message_text, new_text_message
from a2a.types import Message, Role, SendMessageRequest

BASE_URL = os.environ.get("A2A_BASE_URL", "http://127.0.0.1:8000")


async def main() -> None:
    async with httpx.AsyncClient(base_url=BASE_URL, timeout=10) as http:
        card = await A2ACardResolver(http, BASE_URL).get_agent_card()
        client = await create_client(
            agent=card,
            client_config=ClientConfig(streaming=False, httpx_client=http),
        )
        request = SendMessageRequest(
            message=new_text_message("ping", role=Role.ROLE_USER)
        )
        async for chunk in client.send_message(request):
            assert chunk.HasField("message")
            reply = chunk.message
            print("result type:", type(reply).__name__)
            print("result role:", Role.Name(reply.role))
            print("result text:", get_message_text(reply))
            print("context id present:", bool(reply.context_id))
            assert isinstance(reply, Message)
            assert reply.role == Role.ROLE_AGENT
            assert get_message_text(reply) == "echo: ping"
            assert reply.context_id
        await client.close()


asyncio.run(main())
```

</details>

---

## 8. A2A vs MCP and v1.0 changes

A2A and MCP solve different integration problems and are complementary. MCP (and [FastMCP](/fastmcp/00-course-map/)) connects an agent to its tools, resources and prompts — usually inside one agent's boundary. A2A connects independent agents to each other across teams, services and organizations.

| Aspect | MCP | A2A |
| --- | --- | --- |
| Connects | An agent to tools, resources and prompts | Two or more agents as peers |
| Direction | Vertical: deepens one agent's capabilities | Horizontal: gives a system reach across agent boundaries |
| Typical primitives | Tools, resources, prompts | Agent Cards, Messages, Parts, Tasks, Artifacts |
| State | Usually stateless tool calls; server may hold resources | Explicit task lifecycle, `context_id`, multi-turn history |
| Discovery | Client is configured with server connection details or lists tools after connecting | Agent Card discovery via well-known URI, registries or direct configuration |
| Best for | Calculator, database query, file search, API wrapper | Delegating a multi-step task to a specialist agent in another service |
| In one sentence | "Give this agent more abilities." | "Let this agent collaborate with another agent." |

An agentic system typically uses both: an orchestrator receives a goal via A2A, uses its own MCP tools internally, and delegates a specialist subtask via A2A to another agent that has its own tools. The official [A2A and MCP comparison](https://a2a-protocol.org/latest/topics/a2a-and-mcp/) describes this as MCP giving each agent depth and A2A giving the system reach.

A2A v1.0 is a breaking cleanup of v0.3. The table below summarizes the changes most likely to break code copied from older tutorials:

| Area | v0.3 | v1.0 (SDK 1.4.1) |
| --- | --- | --- |
| Operation names | `message/send`, `message/stream`, `tasks/get`, `tasks/cancel`, `tasks/resubscribe`, `agent/getAuthenticatedExtendedCard` | `SendMessage`, `SendStreamingMessage`, `GetTask`, `CancelTask`, `SubscribeToTask`, `GetExtendedAgentCard`; `ListTasks` is new |
| Part model | Separate `TextPart`/`FilePart`/`DataPart` types with `kind` and nested `file` | One `Part` message with oneof `text`/`raw`/`url`/`data`, plus `media_type`, `filename` — no `kind` |
| Agent Card | Top-level `url`, `protocolVersion`, `preferredTransport`, `additionalInterfaces`, `supportsAuthenticatedExtendedCard` | `supportedInterfaces` (each interface has `url`, `protocolBinding`, `protocolVersion`), `capabilities.extendedAgentCard` |
| Enum values | Lowercase/kebab strings (`completed`, `user`, `input-required`) | Prefixed `SCREAMING_SNAKE_CASE` (`TASK_STATE_COMPLETED`, `ROLE_USER`, `TASK_STATE_INPUT_REQUIRED`) |
| Stream events | `kind` discriminator and `final` boolean | Payload member presence (`statusUpdate`, `artifactUpdate`); stream closure; no `final` |
| JSON naming | Mixed | ProtoJSON `camelCase` on the wire, generated `snake_case` attributes in Python |
| IDs and transport | Some compound IDs like `tasks/{id}`; HTTP+JSON used `/v1` prefix | Simple literal IDs; HTTP+JSON has no `/v1` prefix; per-interface protocol version; `ListTasks` with cursor pagination |
| Security and extensions | Basic OAuth flows | JWS Agent Card signatures using RFC 8785 canonicalization, OAuth 2.0 device code flow and PKCE support, extensions with `uri`/`required`/`params`, multi-tenant `tenant` fields |

These changes are also summarized in the official [What's new in A2A v1.0](https://a2a-protocol.org/latest/whats-new-v1/) and the [protocol specification](https://a2a-protocol.org/latest/specification/). The SDK's `a2a.compat.v0_3` modules exist for migrating older peers, but new code should use the v1.0 types and routes shown in this course.

---

## 9. What to take away

- **A2A connects opaque agents.** A user sets a goal for a client agent, which calls a remote agent over HTTP using the Agent Card as the contract.
- **The core objects are small and typed.** `AgentCard` advertises capabilities; `Message` carries `Part`s for one turn; `Artifact`s are deliverables; `Task` adds IDs, status, history and lifecycle.
- **`contextId` groups related work.** A task's `id` is a simple literal in v1.0; reuse `context_id` for follow-ups, and start a new task to refine a terminal one.
- **Message vs Task is a response-shape choice.** Immediate replies are `Message`; tracked work is `Task`. `SendMessageResponse.WhichOneof("payload")` tells you which one arrived.
- **Streaming and push carry the same update shapes.** SSE keeps a connection open with `StreamResponse` events; push notifications POST the same `StreamResponse` to a webhook for disconnected clients.
- **MCP gives an agent tools; A2A gives agents reach.** Use them together, and keep remote agent output untrusted until validated.
- **v1.0 changes names and shapes.** Use `SendMessage` and the other v1.0 operation names, unified `Part`, `supported_interfaces`, and `TASK_STATE_*`/`ROLE_*` enum names. Next, [Agent cards and discovery](/a2a/02-agent-cards-and-discovery/) covers the discovery document in detail.

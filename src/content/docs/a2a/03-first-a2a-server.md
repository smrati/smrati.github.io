---
title: "A2A: Your first server"
description: "Build your first A2A v1.0 server: implement an AgentExecutor, wire an Agent Card, DefaultRequestHandler, InMemoryTaskStore and Starlette routes, and return a Task stored in the task store"
date: 2026-12-29
sidebar:
  order: 4
---

# A2A: Your first server

> **Audience:** AI engineers who have read the protocol and Agent Card lessons and are ready to implement their first A2A server.

Part of the [A2A Protocol course](/a2a/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable scripts are in the collapsible **Full runnable script** blocks in the same section — copy them into files, run them, and compare the output with the expected output shown above it.

This tutorial builds one tiny echo agent in three steps: implement an `AgentExecutor` and call it from a separate SDK client, wire an Agent Card plus `DefaultRequestHandler`, `InMemoryTaskStore` and Starlette routes into a real `uvicorn` server, then make the executor publish a `Task` lifecycle and read the stored task back through `GetTask`. No model, no API key and no `.env` file are needed.

---

## Table of Contents

1. [Setup](#1-setup)
2. [Implement an AgentExecutor](#2-implement-an-agentexecutor)
3. [Wire an A2A server on Starlette](#3-wire-an-a2a-server-on-starlette)
4. [Return a Task and read it from the store](#4-return-a-task-and-read-it-from-the-store)
5. [What to take away](#5-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.10 or newer (`a2a-sdk==1.4.1` requires `>=3.10`)
- [uv](https://docs.astral.sh/uv/) (or pip/venv — the imports are the same)
- **No API key, model endpoint or `.env` file is needed.** These scripts define a local echo agent and exercise it over HTTP between two separate local processes; no model and no external network are used.

### Install dependencies

```bash
uv init a2a-first-server
cd a2a-first-server
uv add "a2a-sdk[all]"
```

The `[all]` extra brings in the HTTP server and client dependencies used by these lessons, including `starlette` and `httpx`.

:::caution
These lessons need no `.env` file and no API key. If you extend an example to call a model, keep credentials in `.env`, add it to `.gitignore`, and never commit that file or paste a real key into code.
:::

:::note
The expected outputs below were captured from actual runs of the full scripts with `a2a-sdk==1.4.1` on Python 3.14. Every serving example is a pair of files run as separate processes: start `01_executor_server.py` (and likewise `02_starlette_server.py` or `03_task_executor_server.py`) in terminal 1 and the matching `*_client.py` in terminal 2. A real A2A server and client are separate services and often separate projects; for these tutorials both files live in the same demo project so you do not need two `uv` projects. The server reads `PORT` (default `8000`), binds `127.0.0.1`, and serves the Agent Card at `/.well-known/agent-card.json` and JSON-RPC at `/`. The client reads `A2A_BASE_URL` (default `http://127.0.0.1:8000`), resolves the card and calls the server over HTTP. Each full script includes `assert` lines for deterministic verification. Task IDs, context IDs, message IDs and timestamps are randomly generated; they are never printed, and assertions check only stable fields. `InMemoryTaskStore` stores tasks in process memory only, so they disappear when the server process exits, and server startup/access logs stay in the server terminal. Focus snippets are excerpts from the same section's full server script and assume its imports and helper definitions.
:::

---

## 2. Implement an AgentExecutor

The `AgentExecutor` is where your agent logic lives. The SDK's request handler does the protocol work — parsing JSON-RPC, finding tasks, persisting state — and calls your executor with two objects:

- `context: RequestContext` — the incoming user `message`, the resolved `task_id` and `context_id`, `current_task` for follow-ups, and helpers such as `get_user_input()`.
- `event_queue: EventQueue` — a write-only queue. Call `await event_queue.enqueue_event(...)` with a `Message`, `Task`, `TaskStatusUpdateEvent` or `TaskArtifactUpdateEvent`.

An executor has two async methods: `execute(context, event_queue)` runs the request, and `cancel(context, event_queue)` handles a cancellation request. For an immediate answer, enqueue a single `Message`; for tracked work, enqueue a `Task` first and then publish task updates. Do not mix the two modes in one execution — the framework rejects a `Message` after task mode has started.

The official [Agent Executor tutorial](https://a2a-protocol.org/latest/tutorials/python/4-agent-executor/) shows the same two-method shape. The full example below runs the executor inside a real A2A server: `01_executor_server.py` builds the Agent Card, request handler, routes and `uvicorn` app, while `01_executor_client.py` resolves the card and sends `ping` from a separate terminal. In a real server the request handler creates the queue, populates `RequestContext` from the incoming request and consumes the events.

`01_executor_server.py` — focus on implementing `execute` and `cancel` on `AgentExecutor`:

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

Expected output (terminal 1: uv run 01_executor_server.py; terminal 2: uv run 01_executor_client.py — no API key needed, deterministic except generated IDs which are not printed, full scripts below):

```text
result type: Message
result role: ROLE_AGENT
result text: echo: ping
ids_present: True
```

What to notice:

- **`execute()` publishes events; it returns `None`.** The reply is the `Message` passed to `event_queue.enqueue_event()`, not a return value. The handler waits for that first event before answering the client.
- **An immediate reply is one `Message`.** `new_text_message()` creates a `Message` with a fresh `message_id` and a single text `Part`. We copy `task_id` and `context_id` from the `RequestContext` so the reply stays correlated with the request.
- **`RequestContext` fills in missing IDs.** The handler builds it from the incoming `SendMessageRequest` and generates `task_id` and `context_id` if the user message did not carry them; the printed values are never shown because they are random UUIDs.
- **`get_message_text()` reads user text safely.** It joins all text parts of the message, which is the usual entry point for an executor.
- **`cancel()` is required.** A message-only executor can simply return; a task executor should enqueue a `TaskStatusUpdateEvent` with `TASK_STATE_CANCELED` so the cancellation is visible to the client.
- **Server and client are separate processes.** `01_executor_server.py` is a complete, long-running `uvicorn` server; `01_executor_client.py` only knows the HTTP URL, resolves the Agent Card and sends a `SendMessageRequest` through `create_client`. It never imports the server app or uses an in-process transport.

<details>
<summary>Full runnable script: <code>01_executor_server.py</code></summary>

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
    name="Echo Agent", description="Repeats your text.", version="1.0.0",
    supported_interfaces=[AgentInterface(
        url=BASE_URL, protocol_binding="JSONRPC", protocol_version="1.0"
    )],
    capabilities=AgentCapabilities(streaming=False),
    default_input_modes=["text/plain"], default_output_modes=["text/plain"],
    skills=[AgentSkill(
        id="echo", name="Echo", description="Echo the user's text.", tags=["demo"]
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
<summary>Full runnable script: <code>01_executor_client.py</code></summary>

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
            print(
                "ids_present:",
                bool(reply.task_id and reply.context_id and reply.message_id),
            )
            assert isinstance(reply, Message)
            assert reply.role == Role.ROLE_AGENT
            assert get_message_text(reply) == "echo: ping"
            assert reply.task_id and reply.context_id and reply.message_id
        await client.close()


asyncio.run(main())
```

</details>

---

## 3. Wire an A2A server on Starlette

An A2A server is three SDK pieces plus a web framework:

| Piece | SDK class / function | Job |
| --- | --- | --- |
| Capabilities | `AgentCard` (with `AgentSkill`, `AgentInterface`, `AgentCapabilities`) | Public description served at `/.well-known/agent-card.json` |
| Protocol handler | `DefaultRequestHandler(agent_executor, task_store, agent_card)` | Validates requests, runs the executor, returns `Message`/`Task`, maps errors |
| Task store | `InMemoryTaskStore()` | Saves and retrieves `Task` records (memory only, for demos and tests) |
| Transport routes | `create_agent_card_routes(card)` and `create_jsonrpc_routes(handler, "/")` | Starlette routes for the card and the JSON-RPC endpoint |

`create_agent_card_routes(card)` adds one `GET` route at the well-known path. `create_jsonrpc_routes(handler, "/")` adds a `POST` route at the JSON-RPC URL you choose; official examples use `/`. Mount both lists on a `Starlette(routes=...)` application. The `AgentInterface` inside the card should advertise the same URL and the `JSONRPC` binding with `protocol_version="1.0"`.

A2A v1 JSON-RPC requests carry an `A2A-Version: 1.0` header. The SDK client sets it automatically; when you post raw JSON-RPC (as the client script does to show the envelope) you must add it yourself, because a missing header is treated as v0.3 and rejected with `VersionNotSupportedError` (`-32009`).

`02_starlette_server.py` — focus on assembling the handler, routes and ASGI app:

```python
handler = DefaultRequestHandler(
    agent_executor=EchoExecutor(),
    task_store=InMemoryTaskStore(),
    agent_card=card,
)
app = Starlette(
    routes=create_agent_card_routes(card) + create_jsonrpc_routes(handler, "/")
)
```

`02_starlette_client.py` — focus on resolving the card and calling the server with the SDK client (assumes `http`, `BASE_URL` and the imports from the full client script):

```python
async def main() -> None:
    async with httpx.AsyncClient(base_url=BASE_URL) as http:
        card = await A2ACardResolver(http, BASE_URL).get_agent_card()
        client = await create_client(
            agent=card,
            client_config=ClientConfig(streaming=False, httpx_client=http),
        )
        async for chunk in client.send_message(
            SendMessageRequest(message=new_text_message("ping", role=Role.ROLE_USER))
        ):
            print(Role.Name(chunk.message.role), get_message_text(chunk.message))
```

Expected output (terminal 1: uv run 02_starlette_server.py; terminal 2: uv run 02_starlette_client.py — no API key needed, deterministic except generated IDs which are not printed, full scripts below):

```text
card: Echo Agent | 1.0.0
interfaces: [('JSONRPC', '1.0')]
skills: ['echo']
jsonrpc: 2.0 | id: SendMessage
result keys: ['message']
role: ROLE_AGENT | text: echo: ping
```

What to notice:

- **The same `card` object drives discovery and the handler.** `create_agent_card_routes(card)` serves it as JSON, and `DefaultRequestHandler` reads it for capability checks. The skill `echo` and the `JSONRPC` `1.0` interface survive the round trip unchanged.
- **The JSON-RPC envelope uses v1 method names.** The client posts `{"jsonrpc": "2.0", "id": "SendMessage", "method": "SendMessage", "params": {"message": {...}}}` with the `A2A-Version: 1.0` header, and also sends the same request through `create_client`. The v1 method is `SendMessage`, not the v0.3 `message/send`.
- **The response is a result wrapper, not a bare message.** `result` contains exactly one of `message` or `task`; here `result.message` holds the executor's reply with role `ROLE_AGENT` and text `echo: ping`. The server generated a task ID and context ID for the request, but we do not print them.
- **A `Message` reply writes nothing to the task store.** `InMemoryTaskStore` is still required by `DefaultRequestHandler`, but a message-only execution finishes without creating a stored task. The next lesson returns a `Task` instead.
- **The server runs as a separate process.** `02_starlette_server.py` binds `127.0.0.1:PORT` with `uvicorn`; `02_starlette_client.py` connects to `A2A_BASE_URL`, validates the card and calls the routes over real HTTP. No in-process ASGI transport is involved.
- **Errors also travel as JSON-RPC envelopes with HTTP 200.** Malformed params, unknown methods and unknown tasks return a standard error object; [Client and tasks](/a2a/04-a2a-client-and-tasks/) shows how to inspect and handle them.

<details>
<summary>Full runnable script: <code>02_starlette_server.py</code></summary>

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
    name="Echo Agent", description="Repeats your text.", version="1.0.0",
    supported_interfaces=[AgentInterface(
        url=BASE_URL, protocol_binding="JSONRPC", protocol_version="1.0"
    )],
    capabilities=AgentCapabilities(streaming=False),
    default_input_modes=["text/plain"], default_output_modes=["text/plain"],
    skills=[AgentSkill(
        id="echo", name="Echo", description="Echo the user's text.", tags=["demo"]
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
<summary>Full runnable script: <code>02_starlette_client.py</code></summary>

```python
import asyncio
import os

import httpx
from a2a.client import A2ACardResolver, ClientConfig, create_client
from a2a.helpers import get_message_text, new_text_message
from a2a.types import Role, SendMessageRequest

BASE_URL = os.environ.get("A2A_BASE_URL", "http://127.0.0.1:8000")


async def main() -> None:
    async with httpx.AsyncClient(base_url=BASE_URL, timeout=10) as http:
        card = await A2ACardResolver(http, BASE_URL).get_agent_card()
        print("card:", card.name, "|", card.version)
        print("interfaces:", [
            (i.protocol_binding, i.protocol_version)
            for i in card.supported_interfaces
        ])
        print("skills:", [s.id for s in card.skills])
        assert card.name == "Echo Agent"
        assert [s.id for s in card.skills] == ["echo"]

        raw = await http.post("/", headers={"A2A-Version": "1.0"}, json={
            "jsonrpc": "2.0", "id": "SendMessage", "method": "SendMessage",
            "params": {"message": {
                "messageId": "msg-1", "role": "ROLE_USER",
                "parts": [{"text": "ping"}],
            }},
        })
        body = raw.json()
        print("jsonrpc:", body["jsonrpc"], "| id:", body["id"])
        print("result keys:", sorted(body["result"]))
        assert raw.status_code == 200
        assert body["result"]["message"]["role"] == "ROLE_AGENT"
        assert body["result"]["message"]["parts"][0]["text"] == "echo: ping"

        client = await create_client(
            agent=card,
            client_config=ClientConfig(streaming=False, httpx_client=http),
        )
        request = SendMessageRequest(
            message=new_text_message("ping", role=Role.ROLE_USER)
        )
        async for chunk in client.send_message(request):
            assert chunk.WhichOneof("payload") == "message"
            message = chunk.message
            print("role:", Role.Name(message.role), "| text:", get_message_text(message))
            assert message.role == Role.ROLE_AGENT
            assert get_message_text(message) == "echo: ping"
        await client.close()


asyncio.run(main())
```

</details>

---

## 4. Return a Task and read it from the store

For work that needs progress, artifacts or follow-up turns, the executor switches from a single `Message` to a `Task`. The pattern in the official [server tutorial](https://a2a-protocol.org/latest/tutorials/python/5-start-server/) is:

1. Reuse `context.current_task` if this request continues an existing task, otherwise create one with `new_task_from_user_message(context.message)`.
2. Enqueue that `Task` as the first event.
3. Create a `TaskUpdater(event_queue, task.id, task.context_id)` and call its helpers: `start_work()` publishes `TASK_STATE_WORKING`, `add_artifact(...)` publishes an artifact update, and `complete()` publishes the terminal `TASK_STATE_COMPLETED` state.

The request handler folds those events into the stored task and resolves the client's `SendMessage` with the final `Task`. Because the task is saved in `InMemoryTaskStore`, a follow-up `GetTask` with the same ID returns the same record from the store. In this pair, `03_task_executor_server.py` serves the task-mode executor over HTTP and `03_task_executor_client.py` runs in a separate terminal, sends `hello task`, asserts the result and artifact, then calls `client.get_task(...)` over JSON-RPC.

`03_task_executor_server.py` — focus on publishing a task lifecycle with `TaskUpdater`:

```python
class EchoTaskExecutor(AgentExecutor):
    async def execute(self, context: RequestContext, event_queue: EventQueue) -> None:
        task = context.current_task or new_task_from_user_message(context.message)
        await event_queue.enqueue_event(task)
        updater = TaskUpdater(event_queue, task.id, task.context_id)
        await updater.start_work()
        await updater.add_artifact(
            [new_text_part(f"echo: {get_message_text(context.message)}")], name="echo"
        )
        await updater.complete()
```

Expected output (terminal 1: uv run 03_task_executor_server.py; terminal 2: uv run 03_task_executor_client.py — no API key needed, deterministic except generated IDs and timestamps which are not printed, full scripts below):

```text
result: task
state: TASK_STATE_COMPLETED
artifact: echo | echo: hello task
stored: TASK_STATE_COMPLETED | same_id: True
```

What to notice:

- **`new_task_from_user_message()` validates and builds the initial Task.** It requires a `ROLE_USER` message with non-empty parts and starts the task in `TASK_STATE_SUBMITTED`, with the user message in `history`. It reuses the message's `task_id` and `context_id`, which the request context already generated for this request.
- **Task mode starts with the `Task` event.** Enqueue the task before any `TaskUpdater` calls. From then on, publish only status and artifact events — enqueuing a `Message` in task mode raises `InvalidAgentResponseError`.
- **`TaskUpdater` emits protocol events, not direct mutations.** `start_work()` → `TASK_STATE_WORKING`, `add_artifact(parts, name=...)` → `TaskArtifactUpdateEvent`, `complete()` → `TASK_STATE_COMPLETED`. Terminal states are final; the updater refuses later updates.
- **The handler returns the completed Task to the caller.** In the JSON-RPC response `result` has a `task` key instead of `message`; `task.status.state` is `TASK_STATE_COMPLETED` and the artifact named `echo` carries the text `echo: hello task`.
- **`GetTask` reads the saved task back from `InMemoryTaskStore`.** The client's second call uses `client.get_task(GetTaskRequest(id=...))`; the returned ID matches the task created by `SendMessage`, and the state is still `TASK_STATE_COMPLETED`.
- **The store is deliberately simple.** `InMemoryTaskStore` is single-process and non-persistent, and it scopes tasks by the resolved owner. That is perfect for local demos and tests; production deployments swap in a persistent task store and authenticated owner resolution.
- **Server and client are separate processes.** `03_task_executor_server.py` is the long-running HTTP server; `03_task_executor_client.py` resolves the card and drives the task workflow over `A2A_BASE_URL` without importing server code.

<details>
<summary>Full runnable script: <code>03_task_executor_server.py</code></summary>

```python
import os

import uvicorn
from starlette.applications import Starlette

from a2a.helpers import get_message_text, new_task_from_user_message, new_text_part
from a2a.server.agent_execution import AgentExecutor, RequestContext
from a2a.server.events import EventQueue
from a2a.server.request_handlers import DefaultRequestHandler
from a2a.server.routes import create_agent_card_routes, create_jsonrpc_routes
from a2a.server.tasks import InMemoryTaskStore, TaskUpdater
from a2a.types import AgentCapabilities, AgentCard, AgentInterface, AgentSkill

PORT = int(os.environ.get("PORT", "8000"))
BASE_URL = f"http://127.0.0.1:{PORT}"


class EchoTaskExecutor(AgentExecutor):
    async def execute(self, context: RequestContext, event_queue: EventQueue) -> None:
        task = context.current_task or new_task_from_user_message(context.message)
        await event_queue.enqueue_event(task)
        updater = TaskUpdater(event_queue, task.id, task.context_id)
        await updater.start_work()
        await updater.add_artifact(
            [new_text_part(f"echo: {get_message_text(context.message)}")], name="echo"
        )
        await updater.complete()

    async def cancel(self, context: RequestContext, event_queue: EventQueue) -> None:
        return


card = AgentCard(
    name="Echo Task Agent", description="Echoes text as a task.", version="1.0.0",
    supported_interfaces=[AgentInterface(
        url=BASE_URL, protocol_binding="JSONRPC", protocol_version="1.0"
    )],
    capabilities=AgentCapabilities(streaming=False),
    default_input_modes=["text/plain"], default_output_modes=["text/plain"],
    skills=[AgentSkill(
        id="echo", name="Echo", description="Echo the user's text.", tags=["demo"]
    )],
)
handler = DefaultRequestHandler(
    agent_executor=EchoTaskExecutor(), task_store=InMemoryTaskStore(), agent_card=card
)
app = Starlette(
    routes=create_agent_card_routes(card) + create_jsonrpc_routes(handler, "/")
)

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=int(os.environ.get("PORT", "8000")))
```

</details>

<details>
<summary>Full runnable script: <code>03_task_executor_client.py</code></summary>

```python
import asyncio
import os

import httpx
from a2a.client import A2ACardResolver, ClientConfig, create_client
from a2a.helpers import get_artifact_text, new_text_message
from a2a.types import GetTaskRequest, Role, SendMessageRequest, TaskState

BASE_URL = os.environ.get("A2A_BASE_URL", "http://127.0.0.1:8000")


async def main() -> None:
    async with httpx.AsyncClient(base_url=BASE_URL, timeout=10) as http:
        card = await A2ACardResolver(http, BASE_URL).get_agent_card()
        client = await create_client(
            agent=card,
            client_config=ClientConfig(streaming=False, httpx_client=http),
        )
        request = SendMessageRequest(
            message=new_text_message("hello task", role=Role.ROLE_USER)
        )
        task = None
        async for chunk in client.send_message(request):
            assert chunk.HasField("task")
            task = chunk.task
        assert task is not None
        artifact = task.artifacts[0]
        print("result: task")
        print("state:", TaskState.Name(task.status.state))
        print("artifact:", artifact.name, "|", get_artifact_text(artifact))
        assert task.status.state == TaskState.TASK_STATE_COMPLETED
        assert get_artifact_text(artifact) == "echo: hello task"
        stored = await client.get_task(GetTaskRequest(id=task.id))
        print(
            "stored:",
            TaskState.Name(stored.status.state),
            "| same_id:",
            stored.id == task.id,
        )
        assert stored.id == task.id
        assert stored.status.state == TaskState.TASK_STATE_COMPLETED
        await client.close()


asyncio.run(main())
```

</details>

---

## 5. What to take away

- **An `AgentExecutor` is the application boundary.** The SDK turns `execute(context, event_queue)` events into protocol responses; the executor only publishes `Message`, `Task`, status and artifact events.
- **Immediate answers are one `Message`; tracked work is a `Task`.** Never mix message mode and task mode in a single execution.
- **A server is Agent Card routes + JSON-RPC routes on an ASGI app.** `DefaultRequestHandler` connects the card, the executor and a `TaskStore`; `Starlette` mounts both route collections.
- **`TaskUpdater` drives the task lifecycle.** Start with `new_task_from_user_message()`, enqueue the task, then publish `start_work()`, artifacts and `complete()`.
- **Use `InMemoryTaskStore` for tests, not production.** It is process-local; swap in persistent storage and real authentication before deployment.
- **Next:** [Client and tasks](/a2a/04-a2a-client-and-tasks/) calls this server with `A2ACardResolver` and `create_client`, exercises `GetTask`, `ListTasks` and `CancelTask`, and maps standard JSON-RPC errors to typed exceptions. For card design details, revisit [Agent cards and discovery](/a2a/02-agent-cards-and-discovery/).

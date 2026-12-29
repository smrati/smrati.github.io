---
title: "A2A: Streaming and push notifications"
description: "Stream task updates over SSE, resubscribe to running tasks, and deliver push notifications to webhooks with the A2A Python SDK"
date: 2026-12-29
sidebar:
  order: 8
---

# A2A: Streaming and push notifications

> **Audience:** Anyone who has sent A2A messages and tasks and needs progress updates while a task runs, or delivery after the client disconnects.

Part of the [A2A Protocol course](/a2a/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output shown above it.

A long-running A2A task should not force the caller to hold one request open or poll in a loop. The protocol offers two complementary update channels: **Server-Sent Events (SSE) streaming**, where the client keeps a connection open and receives task, status and artifact events as they happen, and **push notifications**, where the agent POSTs updates to a client-provided webhook when the client is offline or cannot keep a connection open. This tutorial verifies both channels against `a2a-sdk==1.4.1`, including resubscribing to a running task with `SubscribeToTask`. Every lesson uses a separate server and client process and runs offline and deterministically with no API key.

---

## Table of Contents

1. [Setup](#1-setup)
2. [Stream updates with SSE](#2-stream-updates-with-sse)
3. [Resubscribe to a running task](#3-resubscribe-to-a-running-task)
4. [Push notifications for disconnected clients](#4-push-notifications-for-disconnected-clients)
5. [What to take away](#5-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.10 or newer (`a2a-sdk` 1.4.1 requires 3.10+)
- [uv](https://docs.astral.sh/uv/)
- No API key, model endpoint or `.env` file. Every lesson in this tutorial is deterministic and offline.

### Install dependencies

```bash
uv init a2a-streaming-demo
cd a2a-streaming-demo
uv add "a2a-sdk[all]"
```

The `[all]` extra includes Starlette, uvicorn, `sse-starlette` and httpx, which the scripts use for the ASGI app, the localhost server, SSE responses and HTTP clients.

:::note
Every lesson uses two files in the same demo project — `NN_topic_server.py` and `NN_topic_client.py` — run in two terminals. The server reads `PORT` (default `8000`) and serves the A2A app with `uvicorn` bound to `127.0.0.1`; the client reads `A2A_BASE_URL` (default `http://127.0.0.1:8000`), resolves the Agent Card with `A2ACardResolver` and connects with `create_client`. In production the server and client are independent services and often separate repositories.

All servers use `InMemoryTaskStore`, so tasks live only for the server process lifetime. Section 3 adds a plain `POST /control/release` route to the server so the client can release the paused executor over HTTP deterministically; it is a teaching gate, not part of A2A. Section 4 starts a temporary local webhook receiver **inside the client process** — a client-side callback endpoint, not an A2A server — on a free loopback port; the A2A server delivers push notifications to it over real HTTP. Task IDs, context IDs, timestamps, generated config IDs and the ephemeral webhook port are never printed; the assertions check stable facts only.
:::

:::caution
Push notification URLs are supplied by clients. The push demo deliberately leaves `push_url_validator` unset so the server can deliver to the client's local `127.0.0.1` webhook. In production, never let a client point your server at arbitrary internal addresses: pass a URL validator such as `a2a.utils.push_url_validator.validate_push_notification_url` to the request handler and sender, require HTTPS, and authenticate webhook deliveries. More on this in section 4.
:::

---

## 2. Stream updates with SSE

A streaming server sets `capabilities.streaming=True` on its Agent Card. For a task workflow, the executor first enqueues an initial `Task` in `TASK_STATE_SUBMITTED`, then publishes `TaskStatusUpdateEvent` and `TaskArtifactUpdateEvent` objects through the `EventQueue`. The SDK's `TaskUpdater` builds both event types for you: `start_work()` and `complete()` emit status updates, and `add_artifact(..., append=..., last_chunk=...)` emits artifact chunks. Over the JSON-RPC binding, the client's streaming call uses the `SendStreamingMessage` SSE response; the Python client exposes it as `client.send_message(...)` when `ClientConfig(streaming=True)` and the card's streaming capability are both true. Each yielded `StreamResponse` has exactly one payload: `task`, `status_update`, `artifact_update` or `message`.

`01_stream_task_updates_server.py` — focus on emitting an initial Task followed by status and artifact chunk events (assumes the imports and SDK objects from the full script):

```python
class StreamExecutor(AgentExecutor):
    async def execute(self, context: RequestContext, event_queue: EventQueue) -> None:
        task = new_task_from_user_message(context.message)
        await event_queue.enqueue_event(task)
        updater = TaskUpdater(event_queue, task.id, task.context_id)
        await updater.start_work()
        await updater.add_artifact(parts=[new_text_part("Hello ")], artifact_id="a1",
                                   name="reply", append=False, last_chunk=False)
        await updater.add_artifact(parts=[new_text_part("A2A")], artifact_id="a1",
                                   name="reply", append=True, last_chunk=True)
        await updater.complete()
```

Expected output (terminal 1: `uv run 01_stream_task_updates_server.py`; terminal 2: `uv run 01_stream_task_updates_client.py` — full scripts below; deterministic, generated IDs are not printed):

```text
card: Streamer | streaming: True
task TASK_STATE_SUBMITTED
status TASK_STATE_WORKING
artifact 'Hello ' append=False last_chunk=False
artifact 'A2A' append=True last_chunk=True
status TASK_STATE_COMPLETED
PASS: 5 ordered stream events
```

What to notice:

- **Task mode starts with a `Task`.** `new_task_from_user_message(context.message)` builds the initial `Task` in `TASK_STATE_SUBMITTED`, and the executor enqueues it before any other event. The handler rejects a `TaskStatusUpdateEvent` that arrives before a task exists, so enqueueing the `Task` up front is the reliable pattern. `TaskUpdater` fills in `task_id` and `context_id` on every event. If the executor instead enqueues a single `Message`, the interaction is message-only and cannot be mixed with task events.
- **Status updates are a state machine.** The stream here is `SUBMITTED → WORKING → COMPLETED`. The terminal `COMPLETED` status is what closes the stream; an interrupted state such as `TASK_STATE_INPUT_REQUIRED` also ends the current stream while keeping the task alive for a follow-up.
- **Artifacts arrive in chunks.** The first `add_artifact` call sends `append=False, last_chunk=False`; the second appends the rest with `append=True, last_chunk=True`. A real consumer concatenates chunks with the same `artifact_id`, or relies on the SDK task store to keep the ordered parts.
- **The client reads the oneof payload.** After resolving the card with `A2ACardResolver`, the client opens the stream over HTTP and uses `event.WhichOneof("payload")` to tell whether it has a `task`, `status_update`, `artifact_update` or `message`; `get_artifact_text` extracts text from artifact parts. The script asserts the exact event order and prints normalized event kinds and states.
- **The server and client are separate processes.** The server runs `uvicorn` on `127.0.0.1:$PORT`; the client connects to `A2A_BASE_URL` over real HTTP and consumes SSE events as they arrive. The server also serves `/.well-known/agent-card.json`, which the client resolves first and checks for `streaming=True`. Run the server in terminal 1 and the client in terminal 2; when you stop the server, restart it before running the client again because `InMemoryTaskStore` starts empty per process.
- **Streaming complements tasks, it does not replace them.** The same task events are persisted by the handler; follow-up messages and cancellation are covered in [Task lifecycle and multi-turn](/a2a/06-task-lifecycle-and-multiturn/).

<details>
<summary>Full runnable script: <code>01_stream_task_updates_server.py</code></summary>

```python
import os

import uvicorn
from starlette.applications import Starlette

from a2a.helpers import new_task_from_user_message, new_text_part
from a2a.server.agent_execution import AgentExecutor, RequestContext
from a2a.server.events import EventQueue
from a2a.server.request_handlers import DefaultRequestHandler
from a2a.server.routes import create_agent_card_routes, create_jsonrpc_routes
from a2a.server.tasks import InMemoryTaskStore, TaskUpdater
from a2a.types import (
    AgentCapabilities, AgentCard, AgentInterface, AgentSkill,
)

PORT = int(os.environ.get("PORT", "8000"))


class StreamExecutor(AgentExecutor):
    async def execute(self, context: RequestContext, event_queue: EventQueue) -> None:
        task = new_task_from_user_message(context.message)
        await event_queue.enqueue_event(task)
        updater = TaskUpdater(event_queue, task.id, task.context_id)
        await updater.start_work()
        await updater.add_artifact(
            parts=[new_text_part("Hello ")], artifact_id="a1", name="reply",
            append=False, last_chunk=False,
        )
        await updater.add_artifact(
            parts=[new_text_part("A2A")], artifact_id="a1", name="reply",
            append=True, last_chunk=True,
        )
        await updater.complete()

    async def cancel(self, context: RequestContext, event_queue: EventQueue) -> None:
        await TaskUpdater(event_queue, context.task_id, context.context_id).cancel()


card = AgentCard(
    name="Streamer", description="Streams a greeting.", version="1.0.0",
    supported_interfaces=[AgentInterface(
        url=f"http://127.0.0.1:{PORT}/", protocol_binding="JSONRPC", protocol_version="1.0",
    )],
    capabilities=AgentCapabilities(streaming=True),
    default_input_modes=["text/plain"], default_output_modes=["text/plain"],
    skills=[AgentSkill(id="greet", name="Greet", description="Say hello.", tags=["demo"])],
)
handler = DefaultRequestHandler(
    agent_executor=StreamExecutor(), task_store=InMemoryTaskStore(), agent_card=card,
)
app = Starlette(routes=create_agent_card_routes(card) + create_jsonrpc_routes(handler, "/"))

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=PORT)
```

</details>

<details>
<summary>Full runnable script: <code>01_stream_task_updates_client.py</code></summary>

```python
import asyncio
import os

import httpx

from a2a.client import A2ACardResolver, ClientConfig, create_client
from a2a.helpers import get_artifact_text, new_text_message
from a2a.types import Role, SendMessageRequest, TaskState

BASE_URL = os.environ.get("A2A_BASE_URL", "http://127.0.0.1:8000")


async def main() -> None:
    async with httpx.AsyncClient(base_url=BASE_URL) as http:
        card = await A2ACardResolver(http, BASE_URL).get_agent_card()
        print("card:", card.name, "| streaming:", card.capabilities.streaming)
        assert card.name == "Streamer" and card.capabilities.streaming
        client = await create_client(
            agent=card, client_config=ClientConfig(streaming=True, httpx_client=http)
        )
        try:
            request = SendMessageRequest(
                message=new_text_message("hi", role=Role.ROLE_USER)
            )
            kinds = []
            async for event in client.send_message(request):
                kind = event.WhichOneof("payload")
                kinds.append(kind)
                if kind == "task":
                    print("task", TaskState.Name(event.task.status.state))
                elif kind == "status_update":
                    print("status", TaskState.Name(event.status_update.status.state))
                elif kind == "artifact_update":
                    update = event.artifact_update
                    text = get_artifact_text(update.artifact)
                    print(f"artifact {text!r} append={update.append} last_chunk={update.last_chunk}")
            assert kinds == [
                "task", "status_update", "artifact_update", "artifact_update", "status_update",
            ]
            print("PASS: 5 ordered stream events")
        finally:
            await client.close()


asyncio.run(main())
```

</details>

---

## 3. Resubscribe to a running task

If the SSE connection drops while a task is still active, the client can reconnect without resending the original message by calling `SubscribeToTask` with the task ID. In the Python SDK that is `client.subscribe(SubscribeToTaskRequest(id=task_id))`, which yields the same `StreamResponse` events as `send_message`. The server streams an initial snapshot of the current `Task` and then fans out future events to the subscriber. A subscription to a task that has already reached a terminal state raises `UnsupportedOperationError`; there is nothing left to stream.

`02_resubscribe_to_task_client.py` — focus on subscribing while the task is mid-flight, releasing the server gate and reading the remaining events (assumes `client`, `http`, `stream`, `send_events`, `task_id`, `sub_events` and `describe` from the full script; the snippet wraps the calls in `resubscribe()` so it is valid standalone Python):

```python
async def resubscribe() -> None:
    sub = client.subscribe(SubscribeToTaskRequest(id=task_id))
    first = await anext(sub)
    sub_events = [describe(first)]
    print("subscribe initial:", sub_events)

    response = await http.post("/control/release")
    response.raise_for_status()
    async for event in sub:
        sub_events.append(describe(event))
    async for event in stream:
        send_events.append(describe(event))
```

Expected output (terminal 1: `uv run 02_resubscribe_to_task_server.py`; terminal 2: `uv run 02_resubscribe_to_task_client.py` — full scripts below; deterministic because the executor waits for the release route, generated IDs are not printed):

```text
send before subscribe: ['task:TASK_STATE_SUBMITTED', 'status:TASK_STATE_WORKING', 'artifact:part-1 :last=False']
subscribe initial: ['task:TASK_STATE_WORKING']
send complete: ['task:TASK_STATE_SUBMITTED', 'status:TASK_STATE_WORKING', 'artifact:part-1 :last=False', 'artifact:part-2:last=True', 'status:TASK_STATE_COMPLETED']
subscribe complete: ['task:TASK_STATE_WORKING', 'artifact:part-2:last=True', 'status:TASK_STATE_COMPLETED']
final task: TASK_STATE_COMPLETED parts: 2
PASS: resubscription saw the remaining events
```

What to notice:

- **The task is paused on purpose.** The executor emits the initial `Task`, `WORKING` status and the first artifact chunk, then polls a `threading.Event` named `release`. The client only sends `POST /control/release` after its subscription has received the snapshot, so there is no timing race between the two streams.
- **Resubscription starts with a snapshot.** `on_subscribe_to_task` yields the current `Task` first (`TASK_STATE_WORKING` here), then every subsequent status and artifact event. The original send stream and the new subscriber both receive `part-2` and `COMPLETED`.
- **Both streams carry the same typed events.** `describe` normalizes `Task`, `TaskStatusUpdateEvent` and `TaskArtifactUpdateEvent` payloads so the script can assert the full sequences. The stored task ends `COMPLETED` with two artifact parts.
- **Subscription is for active tasks only.** `client.subscribe(...)` requires both client and server streaming support. Once a task is terminal, call `GetTask` instead; see [Task lifecycle and multi-turn](/a2a/06-task-lifecycle-and-multiturn/) for the state rules.
- **The server runs as its own process.** `uvicorn` serves the A2A routes plus the demo-only `/control/release` route; the client reaches both over HTTP using `A2A_BASE_URL`. The release route is just a teaching gate — a real agent would finish on its own or wait on an external event — and the server must be restarted between runs because the gate stays set. See [Testing and observability](/a2a/11-testing-and-observability/) for test patterns that start servers on free ports and clean them up.
- **Multi-replica deployments differ.** This lesson uses the default in-memory handler where active tasks live in one process. When tasks can run on another replica, you need a shared event stream or sticky routing; the SDK's `event_stream` hook exists for that, but it is beyond an in-memory lesson.

<details>
<summary>Full runnable script: <code>02_resubscribe_to_task_server.py</code></summary>

```python
import asyncio
import os
import threading

import uvicorn
from starlette.applications import Starlette
from starlette.responses import JSONResponse
from starlette.routing import Route

from a2a.helpers import new_task_from_user_message, new_text_part
from a2a.server.agent_execution import AgentExecutor, RequestContext
from a2a.server.events import EventQueue
from a2a.server.request_handlers import DefaultRequestHandler
from a2a.server.routes import create_agent_card_routes, create_jsonrpc_routes
from a2a.server.tasks import InMemoryTaskStore, TaskUpdater
from a2a.types import (
    AgentCapabilities, AgentCard, AgentInterface, AgentSkill,
)

PORT = int(os.environ.get("PORT", "8000"))
release = threading.Event()


class GatedExecutor(AgentExecutor):
    async def execute(self, context: RequestContext, event_queue: EventQueue) -> None:
        task = new_task_from_user_message(context.message)
        await event_queue.enqueue_event(task)
        updater = TaskUpdater(event_queue, task.id, task.context_id)
        await updater.start_work()
        await updater.add_artifact(
            parts=[new_text_part("part-1 ")], artifact_id="a1", name="report",
            append=False, last_chunk=False,
        )
        while not release.is_set():
            await asyncio.sleep(0.01)
        await updater.add_artifact(
            parts=[new_text_part("part-2")], artifact_id="a1", name="report",
            append=True, last_chunk=True,
        )
        await updater.complete()

    async def cancel(self, context: RequestContext, event_queue: EventQueue) -> None:
        await TaskUpdater(event_queue, context.task_id, context.context_id).cancel()


async def release_task(request):
    release.set()
    return JSONResponse({"released": True})


card = AgentCard(
    name="Streamer", description="Streams a report.", version="1.0.0",
    supported_interfaces=[AgentInterface(
        url=f"http://127.0.0.1:{PORT}/", protocol_binding="JSONRPC", protocol_version="1.0",
    )],
    capabilities=AgentCapabilities(streaming=True),
    default_input_modes=["text/plain"], default_output_modes=["text/plain"],
    skills=[AgentSkill(id="report", name="Report", description="Write a report.", tags=["demo"])],
)
handler = DefaultRequestHandler(
    agent_executor=GatedExecutor(), task_store=InMemoryTaskStore(), agent_card=card,
)
app = Starlette(
    routes=create_agent_card_routes(card)
    + create_jsonrpc_routes(handler, "/")
    + [Route("/control/release", release_task, methods=["POST"])]
)

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=PORT)
```

</details>

<details>
<summary>Full runnable script: <code>02_resubscribe_to_task_client.py</code></summary>

```python
import asyncio
import os

import httpx

from a2a.client import A2ACardResolver, ClientConfig, create_client
from a2a.helpers import get_artifact_text, new_text_message
from a2a.types import (
    GetTaskRequest, Role, SendMessageRequest, SubscribeToTaskRequest, TaskState,
)

BASE_URL = os.environ.get("A2A_BASE_URL", "http://127.0.0.1:8000")


def describe(event) -> str:
    kind = event.WhichOneof("payload")
    if kind == "task":
        return f"task:{TaskState.Name(event.task.status.state)}"
    if kind == "status_update":
        return f"status:{TaskState.Name(event.status_update.status.state)}"
    if kind == "artifact_update":
        update = event.artifact_update
        return f"artifact:{get_artifact_text(update.artifact)}:last={update.last_chunk}"
    return kind


async def main() -> None:
    async with httpx.AsyncClient(base_url=BASE_URL) as http:
        card = await A2ACardResolver(http, BASE_URL).get_agent_card()
        assert card.capabilities.streaming
        client = await create_client(
            agent=card, client_config=ClientConfig(streaming=True, httpx_client=http)
        )
        try:
            request = SendMessageRequest(message=new_text_message("report", role=Role.ROLE_USER))
            stream = client.send_message(request)
            send_events, task_id = [], None
            async for event in stream:
                send_events.append(describe(event))
                if event.WhichOneof("payload") == "task":
                    task_id = event.task.id
                if event.WhichOneof("payload") == "artifact_update":
                    break
            print("send before subscribe:", send_events)

            sub = client.subscribe(SubscribeToTaskRequest(id=task_id))
            first = await anext(sub)
            sub_events = [describe(first)]
            print("subscribe initial:", sub_events)

            response = await http.post("/control/release")
            response.raise_for_status()
            async for event in sub:
                sub_events.append(describe(event))
            async for event in stream:
                send_events.append(describe(event))
            print("send complete:", send_events)
            print("subscribe complete:", sub_events)

            task = await client.get_task(GetTaskRequest(id=task_id))
            print("final task:", TaskState.Name(task.status.state),
                  "parts:", len(task.artifacts[0].parts))
            tail = ["artifact:part-2:last=True", "status:TASK_STATE_COMPLETED"]
            assert send_events == [
                "task:TASK_STATE_SUBMITTED", "status:TASK_STATE_WORKING",
                "artifact:part-1 :last=False", *tail,
            ]
            assert sub_events == ["task:TASK_STATE_WORKING", *tail]
            assert task.status.state == TaskState.TASK_STATE_COMPLETED
            print("PASS: resubscription saw the remaining events")
        finally:
            await client.close()


asyncio.run(main())
```

</details>

---

## 4. Push notifications for disconnected clients

SSE only works while the client can keep an HTTP connection open. For tasks that run for minutes or hours — or for mobile and serverless clients that cannot hold a connection — A2A lets the client register a webhook URL and lets the agent POST updates to it. The Agent Card must set `capabilities.push_notifications=True`. On the server, wire a `PushNotificationConfigStore` (the SDK ships `InMemoryPushNotificationConfigStore`) and a `PushNotificationSender` (`BasePushNotificationSender`) into `DefaultRequestHandler`. On the client, either send a `TaskPushNotificationConfig` in `SendMessageConfiguration.task_push_notification_config` or call the client `create_task_push_notification_config` method for an existing task. This lesson's client also starts a temporary local webhook receiver on a free loopback port so you can watch real HTTP deliveries; the A2A server itself stays a separate process.

| Aspect | SSE streaming | Push notifications |
| --- | --- | --- |
| Connection | Client keeps one HTTP response open | Agent makes a new HTTP POST per update |
| Best for | Live progress, interactive UIs, incremental artifacts | Long-running or disconnected clients, webhooks, mobile/serverless |
| Initiator | Client sends `SendMessage` / `SendStreamingMessage` | Client registers a webhook config; server delivers asynchronously |
| Capability flag | `capabilities.streaming` | `capabilities.push_notifications` |
| Transport | `text/event-stream` response | HTTPS POST from the server to the client's URL |
| Main security risk | Unauthorized stream access, dropped connections | SSRF via webhook URLs, forged or replayed callbacks |

`03_push_notifications_client.py` — focus on registering the client's local webhook config with the initial message (assumes `webhook_url`, `new_text_message` and the A2A types from the full script):

```python
config = TaskPushNotificationConfig(
    url=webhook_url,
    token="webhook-token-123",
)
request = SendMessageRequest(
    message=new_text_message("work", role=Role.ROLE_USER),
    configuration=SendMessageConfiguration(
        task_push_notification_config=config
    ),
)
```

Expected output (terminal 1: `uv run 03_push_notifications_server.py`; terminal 2: `uv run 03_push_notifications_client.py` — full scripts below; deterministic, the client's ephemeral webhook port and generated IDs are not printed):

```text
task: TASK_STATE_COMPLETED
deliveries: ['task:TASK_STATE_SUBMITTED', 'statusUpdate:TASK_STATE_WORKING', 'artifactUpdate', 'statusUpdate:TASK_STATE_COMPLETED']
webhook path: /webhook
token header: webhook-token-123
configs: 1 url_match: True
configs after delete: 0
PASS: push config delivered 4 notifications and was removed
```

What to notice:

- **The server needs both pieces.** `DefaultRequestHandler` receives `push_config_store` and `push_sender`; the card advertises `push_notifications=True`. The sender resolves configs for the task and POSTs a JSON body for every push event: the initial `Task`, each `TaskStatusUpdateEvent` and each `TaskArtifactUpdateEvent`. That is the four deliveries printed above, arriving at the client's local webhook receiver over real HTTP.
- **The token travels in a header.** `task_push_notification_config.token` is sent as `X-A2A-Notification-Token` (verified as `webhook-token-123` here). If the config sets `authentication` with a scheme and credentials, the sender adds an `Authorization` header; it does not sign anything for you.
- **Push delivery is best effort.** `BasePushNotificationSender` logs failures and never fails the task or the stream. A webhook receiver should respond with a 2xx quickly, be idempotent, and tolerate retries and duplicate events.
- **Configs have a lifecycle.** The script lists the task's configs, checks the URL and token, deletes the config and confirms the list is empty. In production, configs belong in a persistent store so a restart does not lose pending webhooks.
- **Forge-proof callbacks need your own signing layer.** The built-in sender sends a shared token, which is only as strong as its secrecy. For stronger guarantees, implement a custom `PushNotificationSender` (or a push plugin) that signs a short-lived JWT with your private key and publishes the public keys at a JWKS endpoint. The receiver must verify the signature against the JWKS key selected by `kid`, check `iss`, `aud`, `exp` and `iat`, and reject replays by tracking the token/JWT ID or the task event identifier in a short-lived cache. Use HTTPS and rotate keys.
- **Block SSRF at registration time.** In production, pass `validate_push_notification_url` (or your own allowlist) as `push_url_validator` to the handler and sender so clients cannot register URLs that resolve to loopback, private or link-local addresses such as cloud metadata endpoints. The demo leaves it unset only because the throwaway webhook receiver listens on `127.0.0.1`; never disable URL validation on a public server.
- **The webhook receiver is client-side, not an A2A server.** The client starts a temporary `ThreadingHTTPServer` on a free loopback port, records the posted body, path and token header, returns `200`, and shuts the receiver down in `finally`. A production webhook receiver is an HTTP endpoint with its own authentication, replay protection and monitoring; see [Testing and observability](/a2a/11-testing-and-observability/) for testing those boundaries.

<details>
<summary>Full runnable script: <code>03_push_notifications_server.py</code></summary>

```python
import os

import httpx
import uvicorn
from starlette.applications import Starlette

from a2a.helpers import new_task_from_user_message, new_text_part
from a2a.server.agent_execution import AgentExecutor, RequestContext
from a2a.server.events import EventQueue
from a2a.server.request_handlers import DefaultRequestHandler
from a2a.server.routes import create_agent_card_routes, create_jsonrpc_routes
from a2a.server.tasks import (
    BasePushNotificationSender, InMemoryPushNotificationConfigStore,
    InMemoryTaskStore, TaskUpdater,
)
from a2a.types import (
    AgentCapabilities, AgentCard, AgentInterface, AgentSkill,
)

PORT = int(os.environ.get("PORT", "8000"))


class WorkExecutor(AgentExecutor):
    async def execute(self, context: RequestContext, event_queue: EventQueue) -> None:
        task = new_task_from_user_message(context.message)
        await event_queue.enqueue_event(task)
        updater = TaskUpdater(event_queue, task.id, task.context_id)
        await updater.start_work()
        await updater.add_artifact(
            parts=[new_text_part("done")], artifact_id="a1", name="result",
            last_chunk=True,
        )
        await updater.complete()

    async def cancel(self, context: RequestContext, event_queue: EventQueue) -> None:
        await TaskUpdater(event_queue, context.task_id, context.context_id).cancel()


card = AgentCard(
    name="Worker", description="Runs a short job.", version="1.0.0",
    supported_interfaces=[AgentInterface(
        url=f"http://127.0.0.1:{PORT}/", protocol_binding="JSONRPC", protocol_version="1.0",
    )],
    capabilities=AgentCapabilities(streaming=False, push_notifications=True),
    default_input_modes=["text/plain"], default_output_modes=["text/plain"],
    skills=[AgentSkill(id="work", name="Work", description="Do work.", tags=["demo"])],
)
store = InMemoryPushNotificationConfigStore()
push_http = httpx.AsyncClient()
handler = DefaultRequestHandler(
    agent_executor=WorkExecutor(), task_store=InMemoryTaskStore(), agent_card=card,
    push_config_store=store,
    push_sender=BasePushNotificationSender(httpx_client=push_http, config_store=store),
)
app = Starlette(routes=create_agent_card_routes(card) + create_jsonrpc_routes(handler, "/"))

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=PORT)
```

</details>

<details>
<summary>Full runnable script: <code>03_push_notifications_client.py</code></summary>

```python
import asyncio
import json
import os
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import httpx

from a2a.client import A2ACardResolver, ClientConfig, create_client
from a2a.helpers import new_text_message
from a2a.types import (
    DeleteTaskPushNotificationConfigRequest, ListTaskPushNotificationConfigsRequest, Role,
    SendMessageConfiguration, SendMessageRequest, TaskPushNotificationConfig, TaskState,
)

BASE_URL = os.environ.get("A2A_BASE_URL", "http://127.0.0.1:8000")
deliveries = []


class WebhookReceiver(BaseHTTPRequestHandler):
    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        deliveries.append({
            "path": self.path,
            "url": f"http://127.0.0.1:{self.server.server_port}{self.path}",
            "token": self.headers.get("X-A2A-Notification-Token"),
            "body": body,
        })
        self.send_response(200)
        self.end_headers()
        self.wfile.write(b"ok")

    def log_message(self, format, *args):
        return


def event_label(body: dict) -> str:
    kind = next(k for k in body if k in ("task", "statusUpdate", "artifactUpdate"))
    return kind if kind == "artifactUpdate" else f"{kind}:{body[kind]['status']['state']}"


async def main() -> None:
    webhook = ThreadingHTTPServer(("127.0.0.1", 0), WebhookReceiver)
    thread = threading.Thread(target=webhook.serve_forever, daemon=True)
    thread.start()
    webhook_url = f"http://127.0.0.1:{webhook.server_port}/webhook"
    try:
        async with httpx.AsyncClient(base_url=BASE_URL) as http:
            card = await A2ACardResolver(http, BASE_URL).get_agent_card()
            assert card.capabilities.push_notifications
            client = await create_client(
                agent=card, client_config=ClientConfig(streaming=False, httpx_client=http)
            )
            try:
                config = TaskPushNotificationConfig(url=webhook_url, token="webhook-token-123")
                request = SendMessageRequest(
                    message=new_text_message("work", role=Role.ROLE_USER),
                    configuration=SendMessageConfiguration(task_push_notification_config=config),
                )
                task = None
                async for response in client.send_message(request):
                    task = response.task
                assert task is not None and task.status.state == TaskState.TASK_STATE_COMPLETED
                deadline = time.monotonic() + 5
                while len(deliveries) < 4 and time.monotonic() < deadline:
                    await asyncio.sleep(0.05)
                labels = [event_label(d["body"]) for d in deliveries]
                print("task:", TaskState.Name(task.status.state))
                print("deliveries:", labels)
                print("webhook path:", deliveries[0]["path"])
                print("token header:", deliveries[0]["token"])
                assert labels == [
                    "task:TASK_STATE_SUBMITTED", "statusUpdate:TASK_STATE_WORKING",
                    "artifactUpdate", "statusUpdate:TASK_STATE_COMPLETED",
                ]
                assert all(d["url"] == webhook_url and d["token"] == "webhook-token-123" for d in deliveries)

                listed = await client.list_task_push_notification_configs(
                    ListTaskPushNotificationConfigsRequest(task_id=task.id)
                )
                print("configs:", len(listed.configs), "url_match:", listed.configs[0].url == webhook_url)
                assert len(listed.configs) == 1 and listed.configs[0].url == webhook_url
                assert listed.configs[0].token == "webhook-token-123"
                await client.delete_task_push_notification_config(
                    DeleteTaskPushNotificationConfigRequest(task_id=task.id, id=listed.configs[0].id)
                )
                after = await client.list_task_push_notification_configs(
                    ListTaskPushNotificationConfigsRequest(task_id=task.id)
                )
                print("configs after delete:", len(after.configs))
                assert len(after.configs) == 0
                print("PASS: push config delivered 4 notifications and was removed")
            finally:
                await client.close()
    finally:
        webhook.shutdown()
        webhook.server_close()
        thread.join(timeout=5)


asyncio.run(main())
```

</details>

---

## 5. What to take away

- **SSE streams typed events while the client stays connected.** Set `capabilities.streaming=True`; enqueue a `Task` first, then `TaskStatusUpdateEvent` and `TaskArtifactUpdateEvent` updates via `TaskUpdater`.
- **`SubscribeToTask` reconnects to a live task.** It yields a snapshot and then future events, and fails once the task is terminal.
- **Push notifications decouple delivery from the connection.** Register a `TaskPushNotificationConfig`; the server's `BasePushNotificationSender` POSTs updates to the webhook with the configured token.
- **Treat webhook URLs and payloads as untrusted.** Validate URLs against SSRF, use HTTPS, sign callbacks with JWT/JWKS for strong authentication, and deduplicate or reject replays.
- **Servers and clients are separate processes.** Run the `uvicorn` server with `PORT` in one terminal and the HTTP client with `A2A_BASE_URL` in another; task IDs and timestamps vary, so assert event kinds, states, artifact text and ordered transitions, not generated identifiers.

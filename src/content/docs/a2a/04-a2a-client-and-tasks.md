---
title: "A2A: Client and tasks"
description: "Call an A2A v1.0 agent from Python with A2ACardResolver and create_client: send messages, create and manage tasks with SendMessage, GetTask, ListTasks and CancelTask, and handle standard JSON-RPC errors"
date: 2026-12-29
sidebar:
  order: 5
---

# A2A: Client and tasks

> **Audience:** AI engineers ready to call an A2A agent and manage its tasks from Python.

Part of the [A2A Protocol course](/a2a/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable scripts are in the collapsible **Full runnable script** blocks in the same section — copy them into new files, run them, and compare the output with the expected output shown above them.

This tutorial turns the server from [Your first A2A server](/a2a/03-first-a2a-server/) into a client workflow: resolve the Agent Card with `A2ACardResolver`, create an SDK client with `create_client` and `ClientConfig`, send a non-streaming message, create and manage a `Task` with `GetTask`, `ListTasks` and `CancelTask`, and read standardized JSON-RPC errors as typed exceptions. No model, no API key and no `.env` file are needed.

---

## Table of Contents

1. [Setup](#1-setup)
2. [Resolve the card and send a message](#2-resolve-the-card-and-send-a-message)
3. [Create and manage tasks](#3-create-and-manage-tasks)
4. [Handle standard errors](#4-handle-standard-errors)
5. [What to take away](#5-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.10 or newer (`a2a-sdk==1.4.1` requires `>=3.10`)
- [uv](https://docs.astral.sh/uv/) (or pip/venv — the imports are the same)
- **No API key, model endpoint or `.env` file is needed.** Each lesson runs a tiny local echo or booking server and a separate client over HTTP, with no model calls.

### Install dependencies

```bash
uv init a2a-client-tasks
cd a2a-client-tasks
uv add "a2a-sdk[all]"
```

The `[all]` extra installs the SDK with the HTTP server and client dependencies used here (`starlette`, `httpx`, `uvicorn`).

:::caution
These lessons need no `.env` file and no API key. If you extend an example to call a model or a remote agent, keep credentials in `.env`, add it to `.gitignore`, and never commit that file or paste a real key into code.
:::

:::note
A real A2A server and client are separate services and processes, and in production they are often separate projects or repositories. For runnable tutorials, each lesson uses two files in the same demo project — `NN_topic_server.py` and `NN_topic_client.py` — so you can run the server in one terminal and the client in another without creating two `uv` projects. The server binds `127.0.0.1` and reads `PORT` (default `8000`); the client reads `A2A_BASE_URL` (default `http://127.0.0.1:8000`) and connects over real HTTP via `A2ACardResolver` and `create_client`, never by importing the server module.

The expected outputs below were captured from actual paired runs of the full scripts with `a2a-sdk==1.4.1` on Python 3.14. Each client script includes `assert` lines for deterministic verification. Task IDs, context IDs, message IDs and timestamps are randomly generated; they are never printed, and assertions compare only stable fields or IDs returned by the server itself. `InMemoryTaskStore` lives only for the lifetime of the server process, so each fresh server starts with an empty store. The Agent Card advertises the localhost URL built from `PORT`, matching `A2A_BASE_URL` when you run the pair as shown.
:::

---

## 2. Resolve the card and send a message

Client work starts with discovery. `A2ACardResolver` takes an `httpx.AsyncClient` and a base URL, fetches `/.well-known/agent-card.json` over HTTP by default, validates the JSON and returns a typed `AgentCard`. That card tells `create_client` which interfaces the agent supports; with `ClientConfig(streaming=False)` the client uses the non-streaming JSON-RPC `SendMessage` call and parses the reply into a `StreamResponse`.

The [official client tutorial](https://a2a-protocol.org/latest/tutorials/python/6-interact-with-server/) uses the same sequence: `A2ACardResolver.get_agent_card()`, `create_client(agent=card, client_config=ClientConfig(streaming=False))`, build a `SendMessageRequest` with `new_text_message(..., role=Role.ROLE_USER)`, then iterate `async for chunk in client.send_message(request)`. Even in non-streaming mode `send_message()` is an async iterator; it yields exactly one `StreamResponse` holding either `message` or `task`.

Passing our `httpx.AsyncClient` as `ClientConfig.httpx_client` shares that client between card resolution and JSON-RPC calls, and makes the SDK set the `A2A-Version: 1.0` header on it. The client does not own a shared HTTP client, so `async with httpx.AsyncClient(...)` is responsible for closing the connection. The server script runs a Starlette app under `uvicorn` and serves the Agent Card and JSON-RPC endpoint at `/`; keep it running in terminal 1 while the client runs in terminal 2.

`01_resolve_and_send_client.py` — focus on resolving the card, creating the client and sending one non-streaming message:

```python
async def main() -> None:
    async with httpx.AsyncClient() as http:
        card = await A2ACardResolver(http, BASE_URL).get_agent_card()
        print("card:", card.name, "| skills:", [s.id for s in card.skills])
        client = await create_client(agent=card, client_config=ClientConfig(streaming=False, httpx_client=http))
        try:
            request = SendMessageRequest(message=new_text_message("ping", role=Role.ROLE_USER))
            async for chunk in client.send_message(request):
                print("kind:", "message" if chunk.HasField("message") else "task")
                print("role:", Role.Name(chunk.message.role))
                print("text:", get_message_text(chunk.message))
        finally:
            await client.close()
```

Expected output (terminal 1: uv run 01_resolve_and_send_server.py; terminal 2: uv run 01_resolve_and_send_client.py — full scripts below):

```text
card: Echo Agent | skills: ['echo']
kind: message
role: ROLE_AGENT
text: echo: ping
```

What to notice:

- **The resolver only fetches and validates the card over HTTP.** `get_agent_card()` requests `/.well-known/agent-card.json` from the running server and returns a typed `AgentCard`; stable assertions on `card.name` and the skill IDs confirm the client is talking to the expected agent before any message is sent.
- **`ClientConfig(streaming=False, httpx_client=http)` selects non-streaming JSON-RPC.** `create_client()` picks the `JSONRPC` interface advertised by the card and reuses our HTTP client; the `A2A-Version` header is added automatically. Because the server builds its `AgentInterface` URL from `PORT`, the card and `A2A_BASE_URL` agree when you run the pair on the same port.
- **`send_message()` always yields a stream of responses.** In non-streaming mode the loop runs once. The chunk is a `StreamResponse` oneof: check `chunk.HasField("message")` versus `chunk.HasField("task")`, and read the text with `get_message_text(chunk.message)`.
- **This executor answers with a `Message`.** The chunk has `message` set, its role is `ROLE_AGENT`, and its text is the deterministic `echo: ping`. No task record is stored for a message-only reply.
- **Do not print generated identifiers.** The response contains generated task, context and message IDs; the script asserts only stable facts and prints the reply text. Lesson 3 uses the IDs programmatically without printing them.

Immediate `Message` replies and tracked `Task` replies are the two shapes a client must handle:

| | Immediate `Message` reply | `Task` reply |
| --- | --- | --- |
| Executor publishes | One `Message` | `Task` plus status/artifact update events |
| `SendMessage` result | `result.message` | `result.task` |
| Stored in the task store | No | Yes |
| Good for | Quick stateless answers | Progress, artifacts, multi-turn work |
| Client check | `chunk.HasField("message")` | `chunk.HasField("task")` |

<details>
<summary>Full runnable script: <code>01_resolve_and_send_server.py</code></summary>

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
            f"echo: {get_message_text(context.message)}", role=Role.ROLE_AGENT,
            task_id=context.task_id, context_id=context.context_id,
        )
        await event_queue.enqueue_event(reply)

    async def cancel(self, context: RequestContext, event_queue: EventQueue) -> None:
        return


card = AgentCard(
    name="Echo Agent", description="Repeats your text.", version="1.0.0",
    supported_interfaces=[AgentInterface(url=BASE_URL, protocol_binding="JSONRPC", protocol_version="1.0")],
    capabilities=AgentCapabilities(streaming=False),
    default_input_modes=["text/plain"], default_output_modes=["text/plain"],
    skills=[AgentSkill(id="echo", name="Echo", description="Echo the user's text.", tags=["demo"])],
)
handler = DefaultRequestHandler(agent_executor=EchoExecutor(), task_store=InMemoryTaskStore(), agent_card=card)
app = Starlette(routes=create_agent_card_routes(card) + create_jsonrpc_routes(handler, "/"))

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=PORT, log_level="warning", access_log=False)
```

</details>

<details>
<summary>Full runnable script: <code>01_resolve_and_send_client.py</code></summary>

```python
import asyncio
import os

import httpx

from a2a.client import A2ACardResolver, ClientConfig, create_client
from a2a.helpers import get_message_text, new_text_message
from a2a.types import Role, SendMessageRequest

BASE_URL = os.environ.get("A2A_BASE_URL", "http://127.0.0.1:8000")


async def main() -> None:
    async with httpx.AsyncClient() as http:
        card = await A2ACardResolver(http, BASE_URL).get_agent_card()
        print("card:", card.name, "| skills:", [s.id for s in card.skills])
        assert card.name == "Echo Agent"
        assert [s.id for s in card.skills] == ["echo"]
        client = await create_client(agent=card, client_config=ClientConfig(streaming=False, httpx_client=http))
        try:
            request = SendMessageRequest(message=new_text_message("ping", role=Role.ROLE_USER))
            async for chunk in client.send_message(request):
                print("kind:", "message" if chunk.HasField("message") else "task")
                assert chunk.HasField("message")
                print("role:", Role.Name(chunk.message.role))
                print("text:", get_message_text(chunk.message))
                assert get_message_text(chunk.message) == "echo: ping"
        finally:
            await client.close()


asyncio.run(main())
```

</details>

---

## 3. Create and manage tasks

When the executor enters task mode, the same `SendMessage` call returns a `Task`. The server in this lesson models a booking request that needs confirmation: the executor creates a task with `new_task_from_user_message()`, enqueues it, adds a question message and calls `TaskUpdater.requires_input()`. That moves the task to `TASK_STATE_INPUT_REQUIRED`, an **interrupted** (non-terminal) state, so the handler keeps the active task parked and returns the task in `result.task`.

The client then uses the task-management methods on the SDK `Client`:

| Client method | Request type | What it does |
| --- | --- | --- |
| `send_message()` | `SendMessageRequest` | Starts a task or continues one; yields one `StreamResponse` with `task` in non-streaming mode |
| `get_task()` | `GetTaskRequest(id=...)` | Fetches the latest stored `Task` by ID |
| `list_tasks()` | `ListTasksRequest()` | Returns a `ListTasksResponse` page (`tasks`, `total_size`, `page_size`, `next_page_token`) |
| `cancel_task()` | `CancelTaskRequest(id=...)` | Asks the server to cancel a non-terminal task and returns the updated `Task` |

Cancelling an interrupted task makes the handler call the executor's `cancel()` hook. Our `BookingExecutor.cancel()` publishes `TaskStatusUpdateEvent` with state `TASK_STATE_CANCELED` using `new_text_status_update_event()`, and the handler saves the canceled task. That is why the state moves `TASK_STATE_INPUT_REQUIRED` → `TASK_STATE_CANCELED` and a follow-up `get_task()` still reports `TASK_STATE_CANCELED`. Cancelling a task that is already in a terminal state (completed or canceled) is rejected with `TaskNotCancelableError` (`-32002`).

`02_task_operations_client.py` — focus on sending a message that creates a task, then reading, listing and cancelling it (assumes `client` created as in the full script):

```python
async def task_round_trip(client) -> None:
    request = SendMessageRequest(message=new_text_message("book room 7", role=Role.ROLE_USER))
    task = None
    async for chunk in client.send_message(request):
        if chunk.HasField("task"):
            task = chunk.task
    print("send_message:", TaskState.Name(task.status.state))
    current = await client.get_task(GetTaskRequest(id=task.id))
    print("get_task:", TaskState.Name(current.status.state))
    page = await client.list_tasks(ListTasksRequest())
    print("list_tasks:", [TaskState.Name(t.status.state) for t in page.tasks])
    cancelled = await client.cancel_task(CancelTaskRequest(id=task.id))
    print("cancel_task:", TaskState.Name(cancelled.status.state))
    after = await client.get_task(GetTaskRequest(id=task.id))
    print("after cancel:", TaskState.Name(after.status.state))
```

Expected output (terminal 1: uv run 02_task_operations_server.py; terminal 2: uv run 02_task_operations_client.py — full scripts below):

```text
send_message: TASK_STATE_INPUT_REQUIRED
get_task: TASK_STATE_INPUT_REQUIRED
list_tasks: ['TASK_STATE_INPUT_REQUIRED']
cancel_task: TASK_STATE_CANCELED
after cancel: TASK_STATE_CANCELED
```

What to notice:

- **`send_message()` creates a task when the executor enters task mode.** Check `chunk.HasField("task")` and take `chunk.task`. The returned task is in `TASK_STATE_INPUT_REQUIRED` because the server stops at an interrupted state and waits for input.
- **`get_task()` reads the same record from the server's store.** The returned `Task` has the same ID as the one from `send_message()` and is still `TASK_STATE_INPUT_REQUIRED`; IDs are compared, never printed.
- **`list_tasks()` returns a page object, not a list.** `page.tasks` holds the tasks for this owner (`total_size == 1`, only this task) and their states; artifacts are omitted here because `include_artifacts` defaults to false — [Messages, parts and artifacts](/a2a/05-messages-parts-and-artifacts/) covers them.
- **`cancel_task()` triggers the executor's `cancel()` hook and persists the result.** The returned task is `TASK_STATE_CANCELED`; calling `get_task()` afterwards confirms the change was stored on the server, not just returned.
- **States are protobuf enums.** `TaskState.Name(...)` converts `TaskState.TASK_STATE_CANCELED` to the stable string `TASK_STATE_CANCELED` for printing and assertions. Terminal tasks are not cancelable and raise `TaskNotCancelableError`.
- **The store is process-local and owner-scoped.** The fresh server's `InMemoryTaskStore` starts empty, and unauthenticated local requests resolve to the same owner. Task state lives in the server process, not in the client. Multi-turn continuation is covered in [Task lifecycle and multi-turn](/a2a/06-task-lifecycle-and-multiturn/).

<details>
<summary>Full runnable script: <code>02_task_operations_server.py</code></summary>

```python
import os

import uvicorn
from starlette.applications import Starlette

from a2a.helpers import new_task_from_user_message, new_text_message, new_text_status_update_event
from a2a.server.agent_execution import AgentExecutor, RequestContext
from a2a.server.events import EventQueue
from a2a.server.request_handlers import DefaultRequestHandler
from a2a.server.routes import create_agent_card_routes, create_jsonrpc_routes
from a2a.server.tasks import InMemoryTaskStore, TaskUpdater
from a2a.types import AgentCapabilities, AgentCard, AgentInterface, AgentSkill, Role, TaskState

PORT = int(os.environ.get("PORT", "8000"))
BASE_URL = f"http://127.0.0.1:{PORT}"


class BookingExecutor(AgentExecutor):
    async def execute(self, context: RequestContext, event_queue: EventQueue) -> None:
        task = context.current_task or new_task_from_user_message(context.message)
        await event_queue.enqueue_event(task)
        updater = TaskUpdater(event_queue, task.id, task.context_id)
        message = new_text_message(
            "Confirm with yes.", role=Role.ROLE_AGENT, task_id=task.id, context_id=task.context_id
        )
        await updater.requires_input(message=message)

    async def cancel(self, context: RequestContext, event_queue: EventQueue) -> None:
        event = new_text_status_update_event(
            context.task_id or "", context.context_id or "", TaskState.TASK_STATE_CANCELED, "Cancelled."
        )
        await event_queue.enqueue_event(event)


card = AgentCard(
    name="Booking Agent", description="Needs confirmation before booking.", version="1.0.0",
    supported_interfaces=[AgentInterface(url=BASE_URL, protocol_binding="JSONRPC", protocol_version="1.0")],
    capabilities=AgentCapabilities(streaming=False),
    default_input_modes=["text/plain"], default_output_modes=["text/plain"],
    skills=[AgentSkill(id="book", name="Book", description="Book a room.", tags=["demo"])],
)
handler = DefaultRequestHandler(agent_executor=BookingExecutor(), task_store=InMemoryTaskStore(), agent_card=card)
app = Starlette(routes=create_agent_card_routes(card) + create_jsonrpc_routes(handler, "/"))

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=PORT, log_level="warning", access_log=False)
```

</details>

<details>
<summary>Full runnable script: <code>02_task_operations_client.py</code></summary>

```python
import asyncio
import os

import httpx

from a2a.client import A2ACardResolver, ClientConfig, create_client
from a2a.helpers import new_text_message
from a2a.types import (
    CancelTaskRequest, GetTaskRequest, ListTasksRequest, Role, SendMessageRequest, TaskState,
)

BASE_URL = os.environ.get("A2A_BASE_URL", "http://127.0.0.1:8000")


async def main() -> None:
    async with httpx.AsyncClient() as http:
        card = await A2ACardResolver(http, BASE_URL).get_agent_card()
        client = await create_client(agent=card, client_config=ClientConfig(streaming=False, httpx_client=http))
        try:
            request = SendMessageRequest(message=new_text_message("book room 7", role=Role.ROLE_USER))
            task = None
            async for chunk in client.send_message(request):
                if chunk.HasField("task"):
                    task = chunk.task
            assert task is not None
            print("send_message:", TaskState.Name(task.status.state))
            assert task.status.state == TaskState.TASK_STATE_INPUT_REQUIRED
            current = await client.get_task(GetTaskRequest(id=task.id))
            print("get_task:", TaskState.Name(current.status.state))
            assert current.id == task.id and current.status.state == TaskState.TASK_STATE_INPUT_REQUIRED
            page = await client.list_tasks(ListTasksRequest())
            print("list_tasks:", [TaskState.Name(t.status.state) for t in page.tasks])
            assert [t.id for t in page.tasks] == [task.id] and page.total_size == 1
            cancelled = await client.cancel_task(CancelTaskRequest(id=task.id))
            print("cancel_task:", TaskState.Name(cancelled.status.state))
            assert cancelled.id == task.id and cancelled.status.state == TaskState.TASK_STATE_CANCELED
            after = await client.get_task(GetTaskRequest(id=task.id))
            print("after cancel:", TaskState.Name(after.status.state))
            assert after.status.state == TaskState.TASK_STATE_CANCELED
        finally:
            await client.close()


asyncio.run(main())
```

</details>

---

## 4. Handle standard errors

A2A v1 keeps JSON-RPC error reporting: a failed protocol call returns **HTTP 200** with a JSON-RPC error object such as `{"jsonrpc": "2.0", "id": "...", "error": {"code": -32001, "message": "Task not found", ...}}`. The server maps SDK exceptions to stable codes, and the SDK client's JSON-RPC transport maps those codes back to typed exceptions before raising them in Python.

| JSON-RPC code | SDK exception | Typical cause |
| --- | --- | --- |
| `-32001` | `TaskNotFoundError` | `GetTask`, `CancelTask` or a follow-up names an unknown task |
| `-32002` | `TaskNotCancelableError` | `CancelTask` on an already terminal task |
| `-32004` | `UnsupportedOperationError` | Operation not supported by this agent |
| `-32009` | `VersionNotSupportedError` | Missing or unsupported `A2A-Version` header |
| `-32600` | `InvalidRequestError` | Malformed JSON-RPC envelope or batch request |
| `-32601` | `MethodNotFoundError` | Unknown JSON-RPC method name |
| `-32602` | `InvalidParamsError` | Missing or invalid params for a known method |
| `-32603` | `InternalError` | Unhandled server error |
| `-32700` | `JSONParseError` | Request body is not valid JSON |

Raw JSON-RPC callers must include the `A2A-Version: 1.0` header; the SDK client adds it automatically. On the server, missing or mismatched versions on version-checked methods return `-32009`, and malformed params fail validation with `-32602` before your executor runs. For an unknown task, a fresh `InMemoryTaskStore` lets us use the deterministic ID `missing-task`: the client call raises `TaskNotFoundError` with message `Task not found`, while a raw JSON-RPC `GetTask` posted to the server shows the wire error code `-32001` and the same message. Note that a real deployment should not reveal whether a task exists for another owner — owner scoping and authentication handle that boundary.

`03_errors_client.py` — focus on the typed client exception and the underlying JSON-RPC error object returned over HTTP:

```python
async def main() -> None:
    async with httpx.AsyncClient() as http:
        card = await A2ACardResolver(http, BASE_URL).get_agent_card()
        client = await create_client(agent=card, client_config=ClientConfig(streaming=False, httpx_client=http))
        try:
            await client.get_task(GetTaskRequest(id="missing-task"))
        except TaskNotFoundError as exc:
            print("client error:", type(exc).__name__, "|", exc.message)
        body = {"jsonrpc": "2.0", "id": "req-1", "method": "GetTask", "params": {"id": "missing-task"}}
        response = await http.post(f"{BASE_URL}/", headers={"A2A-Version": "1.0"}, json=body)
        print("jsonrpc error:", response.json()["error"]["code"])  # -32001
        await client.close()
```

Expected output (terminal 1: uv run 03_errors_server.py; terminal 2: uv run 03_errors_client.py — full scripts below):

```text
client error: TaskNotFoundError | Task not found
http: 200
jsonrpc error: -32001 | Task not found
```

What to notice:

- **One failure, two views.** The SDK client converts the server's JSON-RPC error into `TaskNotFoundError` with `.message == "Task not found"`, while the raw POST to the same endpoint shows the same failure as `error.code == -32001` and `error.message == "Task not found"`.
- **JSON-RPC errors use HTTP 200.** The transport succeeded; the protocol-level failure lives in the JSON-RPC `error` object. Transport failures (connection errors, non-2xx HTTP) surface separately as `A2AClientError` or `AgentCardResolutionError`.
- **Catch the specific exception you expect.** The client maps known A2A codes to subclasses such as `TaskNotFoundError`, `TaskNotCancelableError`, `InvalidParamsError` and `MethodNotFoundError`; unknown codes fall back to `A2AClientError`. Assert stable `.message` values rather than generated IDs.
- **Raw requests need `A2A-Version: 1.0`.** The SDK client sets the header on its HTTP client automatically; our raw `http.post` to `A2A_BASE_URL` passes it explicitly. Without it, version-checked calls are treated as v0.3 and rejected with `-32009`.
- **Error handling is part of the contract.** Validate untrusted remote responses and inputs, never treat client-supplied task or context IDs as proof of ownership, and rely on authenticated owner scoping in persistent stores.

<details>
<summary>Full runnable script: <code>03_errors_server.py</code></summary>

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
            f"echo: {get_message_text(context.message)}", role=Role.ROLE_AGENT,
            task_id=context.task_id, context_id=context.context_id,
        )
        await event_queue.enqueue_event(reply)

    async def cancel(self, context: RequestContext, event_queue: EventQueue) -> None:
        return


card = AgentCard(
    name="Echo Agent", description="Repeats your text.", version="1.0.0",
    supported_interfaces=[AgentInterface(url=BASE_URL, protocol_binding="JSONRPC", protocol_version="1.0")],
    capabilities=AgentCapabilities(streaming=False),
    default_input_modes=["text/plain"], default_output_modes=["text/plain"],
    skills=[AgentSkill(id="echo", name="Echo", description="Echo the user's text.", tags=["demo"])],
)
handler = DefaultRequestHandler(agent_executor=EchoExecutor(), task_store=InMemoryTaskStore(), agent_card=card)
app = Starlette(routes=create_agent_card_routes(card) + create_jsonrpc_routes(handler, "/"))

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=PORT, log_level="warning", access_log=False)
```

</details>

<details>
<summary>Full runnable script: <code>03_errors_client.py</code></summary>

```python
import asyncio
import os

import httpx

from a2a.client import A2ACardResolver, ClientConfig, create_client
from a2a.types import GetTaskRequest, TaskNotFoundError

BASE_URL = os.environ.get("A2A_BASE_URL", "http://127.0.0.1:8000")


async def main() -> None:
    async with httpx.AsyncClient() as http:
        card = await A2ACardResolver(http, BASE_URL).get_agent_card()
        client = await create_client(agent=card, client_config=ClientConfig(streaming=False, httpx_client=http))
        try:
            try:
                await client.get_task(GetTaskRequest(id="missing-task"))
            except TaskNotFoundError as exc:
                print("client error:", type(exc).__name__, "|", exc.message)
                assert exc.message == "Task not found"
            else:
                raise AssertionError("expected TaskNotFoundError")
            body = {"jsonrpc": "2.0", "id": "req-1", "method": "GetTask", "params": {"id": "missing-task"}}
            response = await http.post(f"{BASE_URL}/", headers={"A2A-Version": "1.0"}, json=body)
            error = response.json()["error"]
            print("http:", response.status_code)
            print("jsonrpc error:", error["code"], "|", error["message"])
            assert response.status_code == 200
            assert error["code"] == -32001 and error["message"] == "Task not found"
        finally:
            await client.close()


asyncio.run(main())
```

</details>

---

## 5. What to take away

- **`A2ACardResolver` discovers, `create_client` connects.** Resolve the card from `/.well-known/agent-card.json`, then let `ClientConfig` and the card's interfaces choose the transport.
- **`send_message()` is one API for both reply shapes.** It yields `StreamResponse` chunks; check `message` versus `task` with `HasField()` and handle each explicitly.
- **Tasks are managed by ID through the client.** `send_message()` creates or continues a task, `get_task()` reads it, `list_tasks()` pages through them, and `cancel_task()` cancels non-terminal tasks.
- **`TaskState` transitions are the stable contract.** A task parked in `TASK_STATE_INPUT_REQUIRED` can be canceled to `TASK_STATE_CANCELED`; terminal tasks cannot be canceled. Compare IDs and assert states, never print generated IDs or timestamps.
- **Errors are typed on the client and coded on the wire.** JSON-RPC errors use HTTP 200 with codes such as `-32001`; the SDK raises `TaskNotFoundError` and friends, so catch specific exceptions and send `A2A-Version: 1.0` on raw calls.
- **Next:** [Messages, parts and artifacts](/a2a/05-messages-parts-and-artifacts/) covers text, file and data parts; [Task lifecycle and multi-turn](/a2a/06-task-lifecycle-and-multiturn/) continues interrupted tasks using `contextId` and `taskId`. Revisit [Your first A2A server](/a2a/03-first-a2a-server/) for the server-side wiring.

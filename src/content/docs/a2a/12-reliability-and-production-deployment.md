---
title: "A2A: Reliability and production deployment"
description: "Persist A2A tasks across server restarts with a file-backed SQLAlchemy store, add idempotent retries and timeouts over real HTTP, and run a server with health checks for production deployment"
date: 2026-12-29
sidebar:
  order: 13
---

# A2A: Reliability and production deployment

> **Audience:** Anyone moving an A2A agent from a single-process demo to a service that survives restarts, retries, timeouts, multiple workers and a reverse proxy.

Part of the [A2A Protocol course](/a2a/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output shown above it.

Reliability for an A2A server comes down to three things: tasks that outlive the process that created them, clients that retry safely without duplicating side effects or hanging forever, and a deployable app shape with health endpoints, graceful shutdown and clear operational checklists. Every lesson here runs offline with a real `*_server.py` process and a separate `*_client.py` process in the same demo project, using a file-backed SQLite database for persistence and localhost HTTP for every call — no model, API key or external network is involved.

---

## Table of Contents

1. [Setup](#1-setup)
2. [Persist tasks across restarts](#2-persist-tasks-across-restarts)
3. [Retries, idempotency and timeouts](#3-retries-idempotency-and-timeouts)
4. [Production app shape and health checks](#4-production-app-shape-and-health-checks)
5. [Production checklist](#5-production-checklist)
6. [What to take away](#6-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.10 or newer (`a2a-sdk==1.4.1` requires Python 3.10+)
- [uv](https://docs.astral.sh/uv/)
- **No API key or `.env` file is needed** — every lesson runs offline and deterministically. Each lesson runs two scripts in the same demo project: `NN_topic_server.py` starts a real uvicorn server on localhost `PORT` (default `8000`) and `NN_topic_client.py` connects to it over HTTP using `A2A_BASE_URL` (default `http://127.0.0.1:8000`). The persistence lesson uses a file-backed SQLite database through SQLAlchemy's async engine, controlled by `TASK_DB` (default `tasks.db`).

### Install dependencies

```bash
uv init a2a-reliability-demo
cd a2a-reliability-demo
uv add "a2a-sdk[all]"
```

The `all` extra includes Starlette, uvicorn, httpx, SQLAlchemy with the SQLite asyncio driver (`aiosqlite`) and the OpenTelemetry packages. No database server, Redis or container runtime is required for the lessons; production equivalents are noted in the last section.

:::caution
Never put credentials, tokens, private webhook URLs or tenant secrets in Agent Cards, task metadata, artifacts or logs. The Agent Cards in these lessons use localhost URLs by default and the placeholder public URL `https://agents.example.com/` in the production example; production configuration such as `PUBLIC_URL`, database URLs, OTLP endpoints and push webhook secrets belongs in environment variables or a secret manager, never in source or a committed `.env`.
:::

:::note
Expected outputs below are deterministic and were captured from actual runs of the full scripts. Task IDs, context IDs, message IDs and timestamps are generated at runtime and never printed; scripts assert stable states, artifact text and counts instead. Focus snippets assume the imports, `card`, executors and helpers defined in the full script of their section. Server startup/access logs are omitted from expected output because uvicorn lines include a process ID and port; only client stdout is shown. `a2a-sdk==1.4.1` exposes the v1.0 protobuf types and the `DatabaseTaskStore` used here. The timeout lesson compares a 0.3 second executor sleep with a 0.05 second client timeout and disables logging on both processes to keep output clean.

A real A2A **server and client are separate services/processes and often separate projects**. For runnable tutorials each lesson uses two files in the same demo project — `NN_topic_server.py` and `NN_topic_client.py` — so you can run them in two terminals without creating two `uv` projects. In production the server can be deployed independently and the client can live in another repository.
:::

---

## 2. Persist tasks across restarts

`InMemoryTaskStore` is fine for a single process, but a restart — or a second uvicorn worker — starts with an empty dictionary. The SDK's `DatabaseTaskStore` stores tasks through a SQLAlchemy async engine, so the same task ID, status, history and artifacts can be read by a new process pointing at the same database. In this lesson `01_task_persistence_server.py` opens a file-backed SQLite database at `TASK_DB` (default `tasks.db`) and serves the A2A routes plus `/healthz` with uvicorn. The separate `01_task_persistence_client.py` takes a phase argument: `create` sends a message through the real request handler and executor to create a completed task, then you stop and restart the server process with the same `TASK_DB`, and `read` calls `ListTasks` and `GetTask` from the new process to verify the task survived.

`01_task_persistence_server.py` — focus on wiring a file-backed `DatabaseTaskStore` from `TASK_DB` into the request handler and ASGI app (assumes imports, `WorkExecutor`, `card` and `healthz` from the full script):

```python
DB_PATH = os.environ.get("TASK_DB", "tasks.db")
engine = create_async_engine(f"sqlite+aiosqlite:///{os.path.abspath(DB_PATH)}")
handler = DefaultRequestHandler(
    agent_executor=WorkExecutor(), task_store=DatabaseTaskStore(engine), agent_card=card
)
app = Starlette(routes=[
    Route("/healthz", healthz, methods=["GET"]),
    *create_agent_card_routes(card),
    *create_jsonrpc_routes(handler, rpc_url="/"),
])
```

Expected output (terminal 1: `uv run 01_task_persistence_server.py`; terminal 2 phase 1: `uv run 01_task_persistence_client.py create`; stop terminal 1, restart it with the same `TASK_DB` (default `tasks.db`), then terminal 2 phase 2: `uv run 01_task_persistence_client.py read` — full scripts below; server startup logs omitted, generated task IDs never printed):

```text
created: TASK_STATE_COMPLETED
artifact: done: write report
after restart: TASK_STATE_COMPLETED
artifact: done: write report
total tasks: 1
PASS: task survived restart
```

What to notice:

- **The task store is what survives a restart, not the executor or handler.** The first server process builds a handler with `DatabaseTaskStore(engine)`, runs `WorkExecutor` (which creates a task with `new_task_from_user_message`, publishes `WORKING`, adds an artifact through `TaskUpdater`, then marks it `COMPLETED`), and writes it to the SQLite file. After you stop that process and start a new `01_task_persistence_server.py` with the same `TASK_DB`, a brand-new engine, store, handler and Starlette app serve the task; the `read` phase's `ListTasks` reports one task, and `GetTask` returns it in `TASK_STATE_COMPLETED` with the artifact text `done: write report`. Because task IDs are random, the client discovers the ID from `ListTasks` instead of printing it.
- **Two phases, two commands.** `uv run 01_task_persistence_client.py create` writes the task; `uv run 01_task_persistence_client.py read` checks persistence after the restart. Run both from the demo project directory (or point `TASK_DB` at the same absolute path in both server starts) so the second server process opens the same SQLite file. Delete the local `tasks.db` when you want a clean run.
- **Swap `InMemoryTaskStore` for a shared database in any multi-process deployment.** SQLite is enough to demonstrate persistence in a local file, but multiple uvicorn workers or containers need PostgreSQL or MySQL (SQLAlchemy asyncio drivers are included in `a2a-sdk[all]`). With an in-memory store, a request that lands on a different worker after a restart or load-balancer retry returns `TASK_NOT_FOUND`.
- **Owner scoping is built in.** `DatabaseTaskStore` keys rows by an owner derived from `ServerCallContext` (by default `resolve_user_scope` reads the authenticated user name). All calls in this unauthenticated lesson share the same owner across both server processes, but in production your auth layer must set the user identically on every replica and across restarts, or tasks will appear missing or leak across tenants; see [Auth, security and multi-tenancy](/a2a/10-auth-security-and-multitenancy/).
- **Create tables through migrations in production.** `DatabaseTaskStore` creates its `tasks` table lazily on first use when `create_table=True` (the default), which keeps this lesson short; real deployments should run the SDK's bundled Alembic migrations or their own migration pipeline before starting workers.
- **Streaming subscriptions are separate from stored tasks.** Persisting a task lets any replica answer `GetTask` and `ListTasks`, but live event streams for a task in progress are held in process memory by the v1 `DefaultRequestHandler`; for cross-replica streaming or `SubscribeToTask` see [Streaming and push notifications](/a2a/07-streaming-and-push-notifications/) and the checklist below.

<details>
<summary>Full runnable script: <code>01_task_persistence_server.py</code> (server)</summary>

```python
import os

import uvicorn
from sqlalchemy.ext.asyncio import create_async_engine
from starlette.applications import Starlette
from starlette.responses import JSONResponse
from starlette.routing import Route

from a2a.helpers import get_message_text, new_task_from_user_message, new_text_part
from a2a.server.agent_execution import AgentExecutor, RequestContext
from a2a.server.events import EventQueue
from a2a.server.request_handlers import DefaultRequestHandler
from a2a.server.routes import create_agent_card_routes, create_jsonrpc_routes
from a2a.server.tasks import TaskUpdater
from a2a.server.tasks.database_task_store import DatabaseTaskStore
from a2a.types import AgentCapabilities, AgentCard, AgentInterface, AgentSkill, TaskState
from a2a.utils.errors import UnsupportedOperationError

PORT = int(os.environ.get("PORT", "8000"))
DB_PATH = os.environ.get("TASK_DB", "tasks.db")

class WorkExecutor(AgentExecutor):
    async def execute(self, context: RequestContext, event_queue: EventQueue) -> None:
        task = context.current_task or new_task_from_user_message(context.message)
        if not context.current_task:
            await event_queue.enqueue_event(task)
        updater = TaskUpdater(event_queue, task.id, task.context_id)
        await updater.update_status(TaskState.TASK_STATE_WORKING)
        await updater.add_artifact([new_text_part("done: " + get_message_text(context.message))])
        await updater.complete()

    async def cancel(self, context: RequestContext, event_queue: EventQueue) -> None:
        raise UnsupportedOperationError()

card = AgentCard(
    name="Work Agent", description="Does work.", version="1.0.0",
    supported_interfaces=[AgentInterface(url=f"http://127.0.0.1:{PORT}/", protocol_binding="JSONRPC", protocol_version="1.0")],
    capabilities=AgentCapabilities(streaming=False),
    default_input_modes=["text/plain"], default_output_modes=["text/plain"],
    skills=[AgentSkill(id="work", name="Work", description="Do work.", tags=["demo"])],
)

async def healthz(request):
    return JSONResponse({"status": "ok"})

engine = create_async_engine(f"sqlite+aiosqlite:///{os.path.abspath(DB_PATH)}")
handler = DefaultRequestHandler(
    agent_executor=WorkExecutor(), task_store=DatabaseTaskStore(engine), agent_card=card
)
app = Starlette(routes=[
    Route("/healthz", healthz, methods=["GET"]),
    *create_agent_card_routes(card),
    *create_jsonrpc_routes(handler, rpc_url="/"),
])

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=PORT)
```

</details>

<details>
<summary>Full runnable script: <code>01_task_persistence_client.py</code> (client)</summary>

```python
import asyncio
import os
import sys

import httpx
from a2a.client import A2ACardResolver, ClientConfig, create_client
from a2a.helpers import get_artifact_text, new_text_message
from a2a.types import GetTaskRequest, ListTasksRequest, Role, SendMessageRequest, TaskState

BASE_URL = os.environ.get("A2A_BASE_URL", "http://127.0.0.1:8000")
PHASE = sys.argv[1] if len(sys.argv) > 1 else "create"


async def main() -> None:
    async with httpx.AsyncClient(base_url=BASE_URL) as http:
        card = await A2ACardResolver(httpx_client=http, base_url=BASE_URL).get_agent_card()
        assert card.name == "Work Agent"
        client = await create_client(agent=card, client_config=ClientConfig(streaming=False, httpx_client=http))
        try:
            if PHASE == "create":
                request = SendMessageRequest(message=new_text_message("write report", role=Role.ROLE_USER))
                task = None
                async for chunk in client.send_message(request):
                    task = chunk.task
                assert task.status.state == TaskState.TASK_STATE_COMPLETED
                text = get_artifact_text(task.artifacts[0])
                assert text == "done: write report"
                print("created:", TaskState.Name(task.status.state))
                print("artifact:", text)
            elif PHASE == "read":
                listed = await client.list_tasks(ListTasksRequest())
                assert len(listed.tasks) == 1
                restored = await client.get_task(GetTaskRequest(id=listed.tasks[0].id))
                assert restored.status.state == TaskState.TASK_STATE_COMPLETED
                text = get_artifact_text(restored.artifacts[0])
                assert text == "done: write report"
                print("after restart:", TaskState.Name(restored.status.state))
                print("artifact:", text)
                print("total tasks:", len(listed.tasks))
                print("PASS: task survived restart")
            else:
                raise SystemExit(f"usage: {sys.argv[0]} [create|read]")
        finally:
            await client.close()


asyncio.run(main())
```

</details>

---

## 3. Retries, idempotency and timeouts

Distributed calls fail in three ordinary ways: the server raises a transient error, the response is lost after the server already did the work, or the server takes longer than the client is willing to wait. A2A leaves SendMessage retry semantics to the agent and recommends using the message ID to detect duplicates (spec section 3.3.1): make the server deduplicate on `messageId`, make the client retry the *same* request object with a bounded attempt count, and fail fast with a timeout instead of hanging. Here the server is a real `02_retry_idempotency_timeout_server.py` process running the `FlakyExecutor` behind uvicorn, and the separate client uses the SDK's HTTP client over `A2A_BASE_URL`.

`02_retry_idempotency_timeout_client.py` — focus on the bounded client retry wrapper that resends the identical request after an A2A error (assumes `client`, `send_once`, `SendMessageRequest` and `A2AError` from the full script):

```python
async def send_with_retry(client, request: SendMessageRequest, attempts: int = 3):
    for attempt in range(1, attempts + 1):
        try:
            return await send_once(client, request), attempt
        except A2AError:
            if attempt == attempts:
                raise
```

Expected output (terminal 1: `uv run 02_retry_idempotency_timeout_server.py`; terminal 2: `uv run 02_retry_idempotency_timeout_client.py` — full scripts below; server startup logs omitted, deterministic, no task IDs or timings printed):

```text
idempotent replay: ok: charge side_effects=1
retry result: ok: flaky attempts: 2
timeout raised: True
PASS: idempotency, retry and timeout
```

What to notice:

- **Idempotency is keyed on the request's message ID.** `FlakyExecutor` caches successful replies in `self.seen[context.message.message_id]` and increments `self.side_effects` only for the first `charge`. The reply text includes the side-effect count (`ok: charge side_effects=1`), so the real HTTP client can assert that sending the same `SendMessageRequest` twice (`msg-charge-1`) returns the cached result both times and increments `side_effects` only once. A real service must keep that deduplication map in a shared store (database or Redis) with a TTL, scoped by authenticated tenant; message IDs are client-supplied, so never use them for authorization. Here the executor's map and counters live in the single server process — a restart or a second worker would forget them.
- **Retry the same request, not a freshly built one.** `send_with_retry` calls `send_once` again with the identical `SendMessageRequest`, preserving the message ID. The executor's first call for `msg-flaky-1` raises `InternalError("Temporary overload")`, the JSON-RPC layer returns `-32603`, the SDK client raises `InternalError`, and the wrapper catches the base `A2AError` and retries; attempt 2 succeeds, so the client prints `attempts: 2`. In production add exponential backoff with jitter, retry only transient failures (timeouts, internal/unavailable), never retry validation, auth or not-found errors, and bound both attempts and total deadline.
- **Timeouts are a client responsibility; cancellation is a server responsibility.** `asyncio.wait_for(send_once(...), timeout=0.05)` against a server executor that sleeps 0.3 seconds raises `asyncio.TimeoutError` (`timeout raised: True`). In production also set connect/read/write timeouts on the `httpx.AsyncClient` you pass to `ClientConfig`; the SDK client raises `A2AClientTimeoutError` when its HTTP transport times out. A timeout does not mean the server did no work: pair timeouts with idempotent retries and `GetTask` polling rather than assuming failure. On the server, a cancelled request cancels the executor's asyncio task and the framework calls `cancel()`; the spec makes `CancelTask` idempotent, and an executor should publish `TASK_STATE_CANCELED` for a running task. Here the executor returns immediate messages rather than tasks, so `cancel()` simply rejects cancellation with `UnsupportedOperationError`.
- **Keep the run deterministic.** `logging.disable(logging.CRITICAL)` hides the server-side traceback logging for the intentionally failing call and keeps uvicorn access logs quiet; the only random value (the reply's message ID) is never printed. The fixed message IDs `msg-charge-1`, `msg-flaky-1` and `msg-slow-1` are sent by the client; no real clock, external network or model is involved.

<details>
<summary>Full runnable script: <code>02_retry_idempotency_timeout_server.py</code> (server)</summary>

```python
import asyncio
import logging
import os

import uvicorn
from starlette.applications import Starlette
from starlette.responses import JSONResponse
from starlette.routing import Route

from a2a.helpers import new_text_message
from a2a.server.agent_execution import AgentExecutor, RequestContext
from a2a.server.events import EventQueue
from a2a.server.request_handlers import DefaultRequestHandler
from a2a.server.routes import create_agent_card_routes, create_jsonrpc_routes
from a2a.server.tasks import InMemoryTaskStore
from a2a.types import AgentCapabilities, AgentCard, AgentInterface, AgentSkill
from a2a.utils.errors import InternalError, UnsupportedOperationError

logging.disable(logging.CRITICAL)
PORT = int(os.environ.get("PORT", "8000"))

class FlakyExecutor(AgentExecutor):
    def __init__(self) -> None:
        self.failed_once: set[str] = set()
        self.side_effects = 0
        self.seen: dict[str, str] = {}

    async def execute(self, context: RequestContext, event_queue: EventQueue) -> None:
        text, key = context.get_user_input(), context.message.message_id
        if key in self.seen:
            await event_queue.enqueue_event(new_text_message(self.seen[key]))
            return
        if text == "slow":
            await asyncio.sleep(0.3)
        if text == "flaky" and key not in self.failed_once:
            self.failed_once.add(key)
            raise InternalError("Temporary overload")
        if text == "charge":
            self.side_effects += 1
        self.seen[key] = f"ok: {text}" + (f" side_effects={self.side_effects}" if text == "charge" else "")
        await event_queue.enqueue_event(new_text_message(self.seen[key]))

    async def cancel(self, context: RequestContext, event_queue: EventQueue) -> None:
        raise UnsupportedOperationError()
card = AgentCard(
    name="Reliable Agent", description="Simulates flaky and slow work.", version="1.0.0",
    supported_interfaces=[AgentInterface(url=f"http://127.0.0.1:{PORT}/", protocol_binding="JSONRPC", protocol_version="1.0")],
    capabilities=AgentCapabilities(streaming=False), default_input_modes=["text/plain"], default_output_modes=["text/plain"],
    skills=[AgentSkill(id="work", name="Work", description="Do work.", tags=["demo"])],
)
async def healthz(request):
    return JSONResponse({"status": "ok"})
handler = DefaultRequestHandler(agent_executor=FlakyExecutor(), task_store=InMemoryTaskStore(), agent_card=card)
app = Starlette(routes=[
    Route("/healthz", healthz, methods=["GET"]),
    *create_agent_card_routes(card),
    *create_jsonrpc_routes(handler, rpc_url="/"),
])
if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=PORT)
```

</details>

<details>
<summary>Full runnable script: <code>02_retry_idempotency_timeout_client.py</code> (client)</summary>

```python
import asyncio
import logging
import os

import httpx
from a2a.client import A2ACardResolver, ClientConfig, create_client
from a2a.helpers import new_text_message
from a2a.types import Role, SendMessageRequest
from a2a.utils.errors import A2AError

logging.disable(logging.CRITICAL)
BASE_URL = os.environ.get("A2A_BASE_URL", "http://127.0.0.1:8000")

async def send_once(client, request: SendMessageRequest):
    replies = [chunk.message async for chunk in client.send_message(request)]
    return replies[-1]

async def send_with_retry(client, request: SendMessageRequest, attempts: int = 3):
    for attempt in range(1, attempts + 1):
        try:
            return await send_once(client, request), attempt
        except A2AError:
            if attempt == attempts:
                raise

def user_request(text: str, message_id: str) -> SendMessageRequest:
    message = new_text_message(text, role=Role.ROLE_USER)
    message.message_id = message_id
    return SendMessageRequest(message=message)

async def main() -> None:
    async with httpx.AsyncClient(base_url=BASE_URL) as http:
        card = await A2ACardResolver(httpx_client=http, base_url=BASE_URL).get_agent_card()
        client = await create_client(agent=card, client_config=ClientConfig(streaming=False, httpx_client=http))
        try:
            charge = user_request("charge", "msg-charge-1")
            first, second = await send_once(client, charge), await send_once(client, charge)
            assert first.parts[0].text == second.parts[0].text == "ok: charge side_effects=1"
            print("idempotent replay:", first.parts[0].text)

            reply, tries = await send_with_retry(client, user_request("flaky", "msg-flaky-1"))
            assert reply.parts[0].text == "ok: flaky" and tries == 2
            print("retry result:", reply.parts[0].text, "attempts:", tries)

            timed_out = False
            try:
                await asyncio.wait_for(send_once(client, user_request("slow", "msg-slow-1")), timeout=0.05)
            except asyncio.TimeoutError:
                timed_out = True
            assert timed_out
            print("timeout raised:", timed_out)
            print("PASS: idempotency, retry and timeout")
        finally:
            await client.close()

asyncio.run(main())
```

</details>

---

## 4. Production app shape and health checks

A production A2A service is still one ASGI app: a liveness endpoint, a readiness endpoint, the Agent Card route and the JSON-RPC route in a single Starlette (or FastAPI) application. Build it with a factory or module-level app, point the Agent Card at the public URL clients will use (not an internal container hostname), and run it with uvicorn on localhost `PORT`. The separate `03_production_app_client.py` checks health, discovery, conditional card revalidation, a protocol call and a 404 over real HTTP against `A2A_BASE_URL`.

`03_production_app_server.py` — focus on composing health routes, the Agent Card and JSON-RPC into one ASGI app with a real uvicorn entrypoint (assumes `card`, `EchoExecutor`, `handler`, `healthz`, `readyz` and `PORT` from the full script):

```python
app = Starlette(routes=[
    Route("/healthz", healthz, methods=["GET"]),
    Route("/readyz", readyz, methods=["GET"]),
    *create_agent_card_routes(card),
    *create_jsonrpc_routes(handler, rpc_url="/"),
])

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=PORT)
```

Expected output (terminal 1: `uv run 03_production_app_server.py`; terminal 2: `uv run 03_production_app_client.py` — full scripts below; server startup logs omitted, no API key needed):

```text
healthz: 200 ok
readyz: 200 ready
card: 200 Production Echo Agent 1.0
card url matches base: True
card revalidate: 304
rpc reply: echo: ping
missing route: 404
PASS: production app shape
```

What to notice:

- **One app, four responsibilities.** `/healthz` is a cheap liveness probe, `/readyz` reports readiness (a minimal `ready` response here; in a real service it should check the task database and any required downstream dependency and return 503 when not ready), `/.well-known/agent-card.json` serves discovery, and `/` serves JSON-RPC over POST. `03_production_app_server.py` is a real uvicorn entrypoint reading `PORT` (default `8000`) and binding `127.0.0.1`; the client reaches all routes over HTTP.
- **The Agent Card advertises the public URL and protocol version.** `PUBLIC_URL` defaults to `http://127.0.0.1:{PORT}/` so the local run works without configuration; in production set `PUBLIC_URL=https://agents.example.com/` (the address behind your reverse proxy) and point clients' `A2A_BASE_URL` at that same public URL. The client asserts the card URL matches its `A2A_BASE_URL` with a trailing slash, so a mismatch fails loudly. The proxy must forward the `Host`/forwarded headers if you generate URLs dynamically, and the card must match the externally reachable URL clients resolve.
- **Card caching works out of the box.** The card route returns a weak `ETag`; sending it back as `If-None-Match` yields `304`, so clients and proxies can revalidate cheaply. Use the route's `cache_control` option when your card changes rarely, and remember that signed cards or per-tenant modifiers can change the response.
- **Unknown routes return 404; A2A method errors stay inside the JSON-RPC envelope.** Routing mistakes and contract errors are different failure classes, so test both. `A2A-Version: 1.0` is required on JSON-RPC calls; a reverse proxy must forward that header (and any auth headers) unchanged.
- **What the paired run does not cover.** TLS termination, multiple workers, an external database and reverse-proxy buffering are deployment concerns; they are listed in the checklist below. For fast in-process tests of the same routes, see [Testing and observability](/a2a/11-testing-and-observability/).

<details>
<summary>Full runnable script: <code>03_production_app_server.py</code> (server)</summary>

```python
import os

import uvicorn
from starlette.applications import Starlette
from starlette.responses import JSONResponse
from starlette.routing import Route

from a2a.helpers import new_text_message
from a2a.server.agent_execution import AgentExecutor, RequestContext
from a2a.server.events import EventQueue
from a2a.server.request_handlers import DefaultRequestHandler
from a2a.server.routes import create_agent_card_routes, create_jsonrpc_routes
from a2a.server.tasks import InMemoryTaskStore
from a2a.types import AgentCapabilities, AgentCard, AgentInterface, AgentSkill
from a2a.utils.errors import UnsupportedOperationError

PORT = int(os.environ.get("PORT", "8000"))
PUBLIC_URL = os.environ.get("PUBLIC_URL", f"http://127.0.0.1:{PORT}/")


class EchoExecutor(AgentExecutor):
    async def execute(self, context: RequestContext, event_queue: EventQueue) -> None:
        await event_queue.enqueue_event(new_text_message(f"echo: {context.get_user_input()}"))

    async def cancel(self, context: RequestContext, event_queue: EventQueue) -> None:
        raise UnsupportedOperationError()


card = AgentCard(
    name="Production Echo Agent", description="Echoes text behind a reverse proxy.", version="1.0.0",
    supported_interfaces=[AgentInterface(url=PUBLIC_URL, protocol_binding="JSONRPC", protocol_version="1.0")],
    capabilities=AgentCapabilities(streaming=False),
    default_input_modes=["text/plain"], default_output_modes=["text/plain"],
    skills=[AgentSkill(id="echo", name="Echo", description="Echo text.", tags=["demo"])],
)


async def healthz(request):
    return JSONResponse({"status": "ok"})


async def readyz(request):
    return JSONResponse({"status": "ready", "service": card.name})


handler = DefaultRequestHandler(agent_executor=EchoExecutor(), task_store=InMemoryTaskStore(), agent_card=card)
app = Starlette(routes=[
    Route("/healthz", healthz, methods=["GET"]),
    Route("/readyz", readyz, methods=["GET"]),
    *create_agent_card_routes(card),
    *create_jsonrpc_routes(handler, rpc_url="/"),
])

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=PORT)
```

</details>

<details>
<summary>Full runnable script: <code>03_production_app_client.py</code> (client)</summary>

```python
import asyncio
import os

import httpx
from a2a.client import A2ACardResolver, ClientConfig, create_client
from a2a.helpers import get_message_text, new_text_message
from a2a.types import Role, SendMessageRequest

BASE_URL = os.environ.get("A2A_BASE_URL", "http://127.0.0.1:8000")


async def main() -> None:
    async with httpx.AsyncClient(base_url=BASE_URL) as http:
        live = await http.get("/healthz")
        ready = await http.get("/readyz")
        card_response = await http.get("/.well-known/agent-card.json")
        etag = card_response.headers["etag"]
        revalidate = await http.get("/.well-known/agent-card.json", headers={"If-None-Match": etag})
        missing = await http.get("/no-such-route")
        card = await A2ACardResolver(httpx_client=http, base_url=BASE_URL).get_agent_card()
        client = await create_client(agent=card, client_config=ClientConfig(streaming=False, httpx_client=http))
        try:
            request = SendMessageRequest(message=new_text_message("ping", role=Role.ROLE_USER))
            chunks = [chunk async for chunk in client.send_message(request)]
            reply_text = get_message_text(chunks[-1].message)
        finally:
            await client.close()

    interface = card.supported_interfaces[0]
    assert live.status_code == 200 and live.json() == {"status": "ok"}
    assert ready.status_code == 200 and ready.json()["status"] == "ready"
    assert card_response.status_code == 200 and card.name == "Production Echo Agent"
    assert interface.url == BASE_URL.rstrip("/") + "/" and interface.protocol_version == "1.0"
    assert revalidate.status_code == 304 and missing.status_code == 404
    assert reply_text == "echo: ping"
    print("healthz:", live.status_code, live.json()["status"])
    print("readyz:", ready.status_code, ready.json()["status"])
    print("card:", card_response.status_code, card.name, interface.protocol_version)
    print("card url matches base:", interface.url == BASE_URL.rstrip("/") + "/")
    print("card revalidate:", revalidate.status_code)
    print("rpc reply:", reply_text)
    print("missing route:", missing.status_code)
    print("PASS: production app shape")


asyncio.run(main())
```

</details>

---

## 5. Production checklist

The official A2A [Enterprise Features](https://a2a-protocol.org/latest/topics/enterprise-ready/) page frames agents as ordinary HTTP services that reuse existing TLS, identity, tracing and API-management infrastructure; the [Streaming & Asynchronous Operations](https://a2a-protocol.org/latest/topics/streaming-and-async/) page adds the long-running and webhook concerns. Use this checklist when turning the app above into a deployment:

| Area | What to do | A2A-specific reason |
| --- | --- | --- |
| Process model | Run the app as `module:app` with uvicorn, for example `uvicorn app:app --host 0.0.0.0 --port 8080 --workers 4 --proxy-headers --forwarded-allow-ips=...`. Keep workers stateless; the lesson servers bind `127.0.0.1` via `PORT` for local runs, while production binds the container interface behind a proxy. | Each worker has its own memory: `InMemoryTaskStore`, in-memory deduplication maps and live event streams are not shared. With multiple workers, persistent task storage is mandatory, and tasks in flight on one worker are invisible to `GetTask` on another unless they use a shared store. |
| Task storage and streaming | Use `DatabaseTaskStore` on PostgreSQL/MySQL for tasks (point `TASK_DB`/the database URL at durable storage, not a container-local file), run schema migrations before rollout, and share push-notification configs. For cross-replica streaming/subscriptions, use the SDK cluster building blocks (`VersionedDatabaseTaskStore` + `DatabaseTaskEventStream` in `a2a.server.cluster`) or route `SubscribeToTask` to the replica that owns the active task. | v1.4.1 `DefaultRequestHandler` keeps active task event streams in an in-memory registry per process; `SubscribeToTask` and `SendStreamingMessage` cannot follow a task across replicas without shared event transport or affinity. Verify with `--workers 2` before production. |
| Container and image | Use a slim Python 3.10+ image, install dependencies from the uv lockfile at build time, run as a non-root user, expose the app port, and keep secrets out of image layers and build args. Add a container health check that calls `/healthz` (and readiness where appropriate). | Agent Cards and logs must not leak credentials or internal hostnames; the runtime needs outbound access only to the task database and push webhook targets. |
| Reverse proxy and TLS | Terminate TLS 1.2+ at the proxy or ingress, redirect HTTP to HTTPS, forward `Authorization`, `A2A-Version`, `X-Request-ID` and trace headers, and advertise only `https://` URLs in the Agent Card's `supportedInterfaces` (set `PUBLIC_URL` accordingly). | The spec requires HTTPS in production and keeps identity at the HTTP layer, never in the payload. A missing or rewritten `A2A-Version` header breaks v1.0 calls (`-32009`). |
| Streaming through proxies | Disable response buffering for SSE, allow long-lived responses, use HTTP/1.1 keep-alive or HTTP/2 as supported, and set proxy read timeouts longer than your longest task stream. | Streaming and `SubscribeToTask` use Server-Sent Events; a buffering proxy turns live progress into one delayed chunk or times the connection out. |
| Load balancing | Spread ordinary JSON-RPC requests across healthy replicas; for SSE streams and `SubscribeToTask`, use session affinity or a shared event stream. Health-check `/healthz` for liveness and `/readyz` for traffic. | A retried POST or a resubscribe can land on another replica; idempotent message IDs plus persistent task storage make that safe, while event delivery still needs affinity or shared transport. |
| Push webhook reachability | Ensure egress firewalls/DNS allow the server to reach client webhook URLs, validate webhook URLs against allowlists to prevent SSRF (the request handler accepts a `push_url_validator` hook), use HTTPS, and sign/authenticate notifications. | Push notifications are server-initiated callbacks for disconnected clients; the client may be behind NAT while the agent is not, or vice versa. Treat webhook URLs, tokens and payloads as untrusted input. |
| Configuration | Read bind address/port, public base URL, database URL, auth issuer/audience, OTLP endpoint and feature flags from environment variables or a secret manager; validate them at startup and fail loudly when missing. Never commit `.env`. | Agent Card URLs and OAuth metadata must match the environment; a card pointing at localhost or an internal host is unusable by external agents. |
| Graceful shutdown | Handle SIGTERM, stop accepting new requests, drain in-flight calls and SSE streams, persist task updates, dispose the SQLAlchemy engine and flush telemetry. Set uvicorn's `--timeout-graceful-shutdown` and the SDK route's `shutdown_grace_period` below the orchestrator's termination grace period. | Rolling deploys and autoscaling terminate pods routinely; interrupting a task mid-update loses progress if it is not persisted and leaves clients polling a task that never settles. |
| Versioning and rolling upgrades | Deploy protocol-compatible versions side by side, keep `A2A-Version: 1.0` on new calls, advertise supported interfaces and versions in the card, and keep database migrations backward compatible (expand, migrate, contract). Use the SDK's opt-in v0.3 compatibility only as a deliberate migration bridge. | A2A v1.0 has breaking changes from v0.3; clients negotiate by interface/version. Old clients and new replicas can overlap during a rollout, so both versions of the card and task schema must work until the rollout completes. See [Extensions and interoperability](/a2a/13-extensions-and-interoperability/). |
| Observability and security | Emit structured logs, spans and low-cardinality metrics correlated by `X-Request-ID`/trace ID; authenticate and authorize at the HTTP edge, scope task ownership by tenant, and audit push config changes. | Opaque agents still need per-tenant isolation and incident forensics; follow [Testing and observability](/a2a/11-testing-and-observability/) and [Auth, security and multi-tenancy](/a2a/10-auth-security-and-multitenancy/). |

---

## 6. What to take away

- **Persist tasks before scaling or restarting.** `InMemoryTaskStore` is a single-process convenience; `DatabaseTaskStore` over SQLAlchemy with a file-backed or server database survives restarts and lets any replica serve `GetTask`/`ListTasks`, while ownership scoping must match your auth model.
- **Reliability is a client and server contract.** Deduplicate SendMessage on the message ID in shared storage, retry the same request with bounded backoff only on transient errors, and enforce timeouts with `asyncio.wait_for` or httpx client timeouts; a timed-out request may still have run, so pair timeouts with idempotency and task polling.
- **Ship one ASGI app with health, discovery and JSON-RPC routes**, run it as a real uvicorn server reading `PORT`, and connect with a separate HTTP client using `A2A_BASE_URL`; in production run it behind TLS with persistent storage, graceful shutdown, shared streaming support for multiple workers, and reachable, validated push webhooks.
- **Review the operational edges in the checklist** when you adopt streaming and push notifications ([Streaming and push notifications](/a2a/07-streaming-and-push-notifications/)), per-tenant auth ([Auth, security and multi-tenancy](/a2a/10-auth-security-and-multitenancy/)) and version negotiation or extensions ([Extensions and interoperability](/a2a/13-extensions-and-interoperability/)).

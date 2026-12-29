---
title: "A2A: Reliability and production deployment"
description: "Persist A2A tasks across restarts with SQLAlchemy, add idempotent retries and timeouts, and shape an ASGI app with health checks for production deployment"
date: 2026-12-29
sidebar:
  order: 13
---

# A2A: Reliability and production deployment

> **Audience:** Anyone moving an A2A agent from a single-process demo to a service that survives restarts, retries, timeouts, multiple workers and a reverse proxy.

Part of the [A2A Protocol course](/a2a/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output shown above it.

Reliability for an A2A server comes down to three things: tasks that outlive the process that created them, clients that retry safely without duplicating side effects or hanging forever, and a deployable app shape with health endpoints, graceful shutdown and clear operational checklists. Every lesson here runs offline against an in-process ASGI app or a temporary SQLite file, so you can verify the behavior before adding uvicorn, Docker or a cloud load balancer.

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
- **No API key or `.env` file is needed** — every lesson runs offline and deterministically. The persistence lesson uses a temporary SQLite file through SQLAlchemy's async engine; the other two drive an in-process ASGI app and open no port.

### Install dependencies

```bash
uv init a2a-reliability-demo
cd a2a-reliability-demo
uv add "a2a-sdk[all]"
```

The `all` extra includes Starlette, httpx, SQLAlchemy with the SQLite asyncio driver (`aiosqlite`) and the OpenTelemetry packages. No database server, Redis or container runtime is required for the lessons; production equivalents are noted in the last section.

:::caution
Never put credentials, tokens, private webhook URLs or tenant secrets in Agent Cards, task metadata, artifacts or logs. The Agent Card in these lessons uses the example host `https://agents.example.com/`; production configuration such as database URLs, OTLP endpoints and push webhook secrets belongs in environment variables or a secret manager, never in source or a committed `.env`.
:::

:::note
Expected outputs below are deterministic and captured from actual runs of the full scripts. Task IDs, context IDs, message IDs and timestamps are generated at runtime and never printed; scripts assert stable states, artifact text and counts instead. Focus snippets assume the imports, `card`, executors and helpers defined in the full script of their section. Raw JSON-RPC requests carry `A2A-Version: 1.0` (the SDK client adds it automatically); `a2a-sdk==1.4.1` exposes the v1.0 protobuf types and the `DatabaseTaskStore` used here. The timeout lesson compares a 0.3 second executor sleep with a 0.05 second client timeout and disables logging to keep output clean.
:::

---

## 2. Persist tasks across restarts

`InMemoryTaskStore` is fine for a single process, but a restart — or a second uvicorn worker — starts with an empty dictionary. The SDK's `DatabaseTaskStore` stores tasks through a SQLAlchemy async engine, so the same task ID, status, history and artifacts can be read by a new process pointing at the same database. This lesson creates a completed task through the real request handler and executor, disposes the engine to simulate shutdown, then builds a fresh engine, store, handler and app over the same SQLite file and reads the task back with `GetTask` and `ListTasks`.

`01_task_persistence.py` — focus on reading a task from a brand-new store and app after the first process shut down (assumes `url`, `task_id`, `build_app` and `rpc` from the full script):

```python
async def after_restart(url, task_id) -> None:
    engine = create_async_engine(url)
    app = build_app(DatabaseTaskStore(engine))
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://testserver"
    ) as http:
        restored = await rpc(http, "GetTask", {"id": task_id})
        listed = await rpc(http, "ListTasks", {})
    await engine.dispose()
    assert restored["status"]["state"] == "TASK_STATE_COMPLETED"
    assert listed["totalSize"] == 1
    print("after restart:", restored["status"]["state"])
```

Expected output (`uv run 01_task_persistence.py`, full script below; deterministic, generated IDs are not printed):

```text
created: TASK_STATE_COMPLETED
after restart: TASK_STATE_COMPLETED
artifact: done: write report
total tasks: 1
PASS: task survived restart
```

What to notice:

- **The task store is what survives a restart, not the executor or handler.** The first block builds a handler with `DatabaseTaskStore(engine)`, runs `WorkExecutor` (which creates a task with `new_task_from_user_message`, publishes `WORKING`, adds an artifact through `TaskUpdater`, then marks it `COMPLETED`), and disposes the engine. The second block creates a new engine, store, handler and Starlette app on the same `sqlite+aiosqlite` URL; `GetTask` returns the same task ID in `TASK_STATE_COMPLETED` with the artifact text, and `ListTasks` reports `totalSize: 1`.
- **Swap `InMemoryTaskStore` for a shared database in any multi-process deployment.** SQLite is enough to demonstrate persistence in a temp directory, but multiple uvicorn workers or containers need PostgreSQL or MySQL (SQLAlchemy asyncio drivers are included in `a2a-sdk[all]`). With an in-memory store, a request that lands on a different worker after a restart or load-balancer retry returns `TASK_NOT_FOUND`.
- **Owner scoping is built in.** `DatabaseTaskStore` keys rows by an owner derived from `ServerCallContext` (by default `resolve_user_scope` reads the authenticated user name). All calls in this unauthenticated test share the same owner, but in production your auth layer must set the user identically on every replica and across restarts, or tasks will appear missing or leak across tenants; see [Auth, security and multi-tenancy](/a2a/10-auth-security-and-multitenancy/).
- **Create tables through migrations in production.** `DatabaseTaskStore` creates its `tasks` table lazily on first use when `create_table=True` (the default), which keeps this lesson short; real deployments should run the SDK's bundled Alembic migrations or their own migration pipeline before starting workers.
- **Streaming subscriptions are separate from stored tasks.** Persisting a task lets any replica answer `GetTask` and `ListTasks`, but live event streams for a task in progress are held in process memory by the v1 `DefaultRequestHandler`; for cross-replica streaming or `SubscribeToTask` see [Streaming and push notifications](/a2a/07-streaming-and-push-notifications/) and the checklist below.

<details>
<summary>Full runnable script: <code>01_task_persistence.py</code></summary>

```python
import asyncio
import os
import tempfile

import httpx
from google.protobuf.json_format import MessageToDict
from sqlalchemy.ext.asyncio import create_async_engine
from starlette.applications import Starlette

from a2a.helpers import get_message_text, new_task_from_user_message, new_text_message, new_text_part
from a2a.server.agent_execution import AgentExecutor, RequestContext
from a2a.server.events import EventQueue
from a2a.server.request_handlers import DefaultRequestHandler
from a2a.server.routes import create_agent_card_routes, create_jsonrpc_routes
from a2a.server.tasks import TaskUpdater
from a2a.server.tasks.database_task_store import DatabaseTaskStore
from a2a.types import AgentCapabilities, AgentCard, AgentInterface, AgentSkill, Role, TaskState
from a2a.utils.errors import UnsupportedOperationError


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
    supported_interfaces=[AgentInterface(url="http://testserver/", protocol_binding="JSONRPC", protocol_version="1.0")],
    capabilities=AgentCapabilities(streaming=False),
    default_input_modes=["text/plain"], default_output_modes=["text/plain"],
    skills=[AgentSkill(id="work", name="Work", description="Do work.", tags=["demo"])],
)


def build_app(store: DatabaseTaskStore) -> Starlette:
    handler = DefaultRequestHandler(agent_executor=WorkExecutor(), task_store=store, agent_card=card)
    return Starlette(routes=create_agent_card_routes(card) + create_jsonrpc_routes(handler, rpc_url="/"))


async def rpc(http: httpx.AsyncClient, method: str, params: dict) -> dict:
    response = await http.post(
        "/", json={"jsonrpc": "2.0", "id": 1, "method": method, "params": params},
        headers={"A2A-Version": "1.0"},
    )
    assert response.status_code == 200
    return response.json()["result"]


async def main() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        url = f"sqlite+aiosqlite:///{os.path.join(tmp, 'tasks.db')}"
        engine = create_async_engine(url)
        app = build_app(DatabaseTaskStore(engine))
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://testserver") as http:
            message = MessageToDict(new_text_message("write report", role=Role.ROLE_USER))
            task = (await rpc(http, "SendMessage", {"message": message}))["task"]
            task_id = task["id"]
        await engine.dispose()  # process shutdown
        assert task["status"]["state"] == "TASK_STATE_COMPLETED"
        print("created:", task["status"]["state"])

        engine = create_async_engine(url)
        app = build_app(DatabaseTaskStore(engine))
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://testserver") as http:
            restored = await rpc(http, "GetTask", {"id": task_id})
            listed = await rpc(http, "ListTasks", {})
        await engine.dispose()  # process shutdown

        assert restored["id"] == task_id and restored["status"]["state"] == "TASK_STATE_COMPLETED"
        assert restored["artifacts"][0]["parts"][0]["text"] == "done: write report"
        assert listed["totalSize"] == 1
        print("after restart:", restored["status"]["state"])
        print("artifact:", restored["artifacts"][0]["parts"][0]["text"])
        print("total tasks:", listed["totalSize"])
    print("PASS: task survived restart")


asyncio.run(main())
```

</details>

---

## 3. Retries, idempotency and timeouts

Distributed calls fail in three ordinary ways: the server raises a transient error, the response is lost after the server already did the work, or the server takes longer than the client is willing to wait. A2A leaves SendMessage retry semantics to the agent and recommends using the message ID to detect duplicates (spec section 3.3.1): make the server deduplicate on `messageId`, make the client retry the *same* request object with a bounded attempt count, and fail fast with a timeout instead of hanging.

`02_retry_idempotency_timeout.py` — focus on the bounded client retry wrapper that resends the identical request after an A2A error (assumes `client`, `send_once`, `SendMessageRequest` and `A2AError` from the full script):

```python
async def send_with_retry(client, request: SendMessageRequest, attempts: int = 3):
    for attempt in range(1, attempts + 1):
        try:
            return await send_once(client, request), attempt
        except A2AError:
            if attempt == attempts:
                raise
```

Expected output (`uv run 02_retry_idempotency_timeout.py`, full script below; deterministic, no task IDs or timings printed):

```text
idempotent replay: ok: charge side_effects: 1
retry result: ok: flaky attempts: 2
timeout raised: True
PASS: idempotency, retry and timeout
```

What to notice:

- **Idempotency is keyed on the request's message ID.** `FlakyExecutor` caches successful replies in `self.seen[context.message.message_id]`. Sending the same `SendMessageRequest` twice (`msg-charge-1`) returns the cached result both times and increments `side_effects` only once. A real service must keep that deduplication map in a shared store (database or Redis) with a TTL, scoped by authenticated tenant; message IDs are client-supplied, so never use them for authorization.
- **Retry the same request, not a freshly built one.** `send_with_retry` calls `send_once` again with the identical `SendMessageRequest`, preserving the message ID. The executor's first call for `msg-flaky-1` raises `InternalError("Temporary overload")`, the JSON-RPC layer returns `-32603`, the SDK client raises `InternalError`, and the wrapper catches the base `A2AError` and retries; attempt 2 succeeds, so the script prints `attempts: 2`. In production add exponential backoff with jitter, retry only transient failures (timeouts, internal/unavailable), never retry validation, auth or not-found errors, and bound both attempts and total deadline.
- **Timeouts are a client responsibility; cancellation is a server responsibility.** `asyncio.wait_for(send_once(...), timeout=0.05)` against an executor that sleeps 0.3 seconds raises `asyncio.TimeoutError` (`timeout raised: True`). In production also set connect/read/write timeouts on the `httpx.AsyncClient` you pass to `ClientConfig`; the SDK client raises `A2AClientTimeoutError` when its HTTP transport times out. A timeout does not mean the server did no work: pair timeouts with idempotent retries and `GetTask` polling rather than assuming failure. On the server, a cancelled request cancels the executor's asyncio task and the framework calls `cancel()`; the spec makes `CancelTask` idempotent, and an executor should publish `TASK_STATE_CANCELED` for a running task. Here the executor returns immediate messages rather than tasks, so `cancel()` simply rejects cancellation with `UnsupportedOperationError`.
- **Keep the test deterministic.** `logging.disable(logging.CRITICAL)` hides the SDK's server-side traceback logging for the intentionally failing call, and the only random value (the reply's message ID) is never printed. No real clock, network or model is involved.

<details>
<summary>Full runnable script: <code>02_retry_idempotency_timeout.py</code></summary>

```python
import asyncio
import logging

import httpx
from starlette.applications import Starlette

from a2a.client import ClientConfig, ClientFactory
from a2a.helpers import new_text_message
from a2a.server.agent_execution import AgentExecutor, RequestContext
from a2a.server.events import EventQueue
from a2a.server.request_handlers import DefaultRequestHandler
from a2a.server.routes import create_agent_card_routes, create_jsonrpc_routes
from a2a.server.tasks import InMemoryTaskStore
from a2a.types import AgentCapabilities, AgentCard, AgentInterface, AgentSkill, Role, SendMessageRequest
from a2a.utils.errors import A2AError, InternalError, UnsupportedOperationError

logging.disable(logging.CRITICAL)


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
        self.seen[key] = f"ok: {text}"
        await event_queue.enqueue_event(new_text_message(self.seen[key]))

    async def cancel(self, context: RequestContext, event_queue: EventQueue) -> None:
        raise UnsupportedOperationError()


card = AgentCard(
    name="Reliable Agent", description="Simulates flaky and slow work.", version="1.0.0",
    supported_interfaces=[AgentInterface(url="http://testserver/", protocol_binding="JSONRPC", protocol_version="1.0")],
    capabilities=AgentCapabilities(streaming=False),
    default_input_modes=["text/plain"], default_output_modes=["text/plain"],
    skills=[AgentSkill(id="work", name="Work", description="Do work.", tags=["demo"])],
)


async def send_once(client, request: SendMessageRequest):
    replies = [response.message async for response in client.send_message(request)]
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
    executor = FlakyExecutor()
    handler = DefaultRequestHandler(agent_executor=executor, task_store=InMemoryTaskStore(), agent_card=card)
    app = Starlette(routes=create_agent_card_routes(card) + create_jsonrpc_routes(handler, rpc_url="/"))
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://testserver") as http:
        client = ClientFactory(ClientConfig(httpx_client=http, streaming=False)).create(card)
        async with client:
            charge = user_request("charge", "msg-charge-1")
            first, second = await send_once(client, charge), await send_once(client, charge)
            assert first.parts[0].text == second.parts[0].text == "ok: charge"
            assert executor.side_effects == 1
            print("idempotent replay:", first.parts[0].text, "side_effects:", executor.side_effects)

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


asyncio.run(main())
```

</details>

---

## 4. Production app shape and health checks

A production A2A service is still one ASGI app: a liveness endpoint, a readiness endpoint, the Agent Card route and the JSON-RPC route in a single Starlette (or FastAPI) application. Build it with a factory, point the Agent Card at the public URL clients will use (not an internal container hostname), and test health, discovery, protocol calls and 404s through `httpx.ASGITransport` before packaging it with uvicorn.

`03_production_app.py` — focus on composing health routes, the Agent Card and JSON-RPC into one ASGI app (assumes `card`, `EchoExecutor`, `healthz` and `readyz` from the full script):

```python
def build_app() -> Starlette:
    handler = DefaultRequestHandler(agent_executor=EchoExecutor(), task_store=InMemoryTaskStore(), agent_card=card)
    routes = [
        Route("/healthz", healthz, methods=["GET"]),
        Route("/readyz", readyz, methods=["GET"]),
        *create_agent_card_routes(card),
        *create_jsonrpc_routes(handler, rpc_url="/"),
    ]
    return Starlette(routes=routes)
```

Expected output (`uv run 03_production_app.py`, full script below; deterministic, no port or API key needed):

```text
healthz: 200 ok
readyz: 200 ready
card: 200 https://agents.example.com/ 1.0
card revalidate: 304
rpc: 200 echo: ping
missing route: 404
PASS: production app shape
```

What to notice:

- **One app, four responsibilities.** `/healthz` is a cheap liveness probe, `/readyz` reports readiness (a minimal `ready` response here; in a real service it should check the task database and any required downstream dependency and return 503 when not ready), `/.well-known/agent-card.json` serves discovery, and `/` serves JSON-RPC over POST. The test drives all of them in-process; no uvicorn process is started.
- **The Agent Card advertises the public URL and protocol version.** `supportedInterfaces[0].url` is `https://agents.example.com/`, the address behind your reverse proxy, and `protocolVersion` is `1.0`. The app receives the same public origin in the test; in production the proxy must forward the `Host`/forwarded headers if you generate URLs dynamically, and the card must match the externally reachable URL clients resolve.
- **Card caching works out of the box.** The card route returns a weak `ETag`; sending it back as `If-None-Match` yields `304`, so clients and proxies can revalidate cheaply. Use the route's `cache_control` option when your card changes rarely, and remember that signed cards or per-tenant modifiers can change the response.
- **Unknown routes return 404; A2A method errors stay inside the JSON-RPC envelope.** Routing mistakes and contract errors are different failure classes, so test both. `A2A-Version: 1.0` is required on JSON-RPC calls; a reverse proxy must forward that header (and any auth headers) unchanged.
- **What the test does not cover.** Running uvicorn, TLS termination, multiple workers and an external database are deployment concerns; they are listed in the checklist below. The script closes its in-process client and exits cleanly, so it is safe to run in CI.

<details>
<summary>Full runnable script: <code>03_production_app.py</code></summary>

```python
import asyncio

import httpx
from google.protobuf.json_format import MessageToDict
from starlette.applications import Starlette
from starlette.responses import JSONResponse
from starlette.routing import Route

from a2a.helpers import new_text_message
from a2a.server.agent_execution import AgentExecutor, RequestContext
from a2a.server.events import EventQueue
from a2a.server.request_handlers import DefaultRequestHandler
from a2a.server.routes import create_agent_card_routes, create_jsonrpc_routes
from a2a.server.tasks import InMemoryTaskStore
from a2a.types import AgentCapabilities, AgentCard, AgentInterface, AgentSkill, Role
from a2a.utils.errors import UnsupportedOperationError

PUBLIC_URL = "https://agents.example.com/"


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


def build_app() -> Starlette:
    handler = DefaultRequestHandler(agent_executor=EchoExecutor(), task_store=InMemoryTaskStore(), agent_card=card)
    routes = [
        Route("/healthz", healthz, methods=["GET"]),
        Route("/readyz", readyz, methods=["GET"]),
        *create_agent_card_routes(card),
        *create_jsonrpc_routes(handler, rpc_url="/"),
    ]
    return Starlette(routes=routes)


async def main() -> None:
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=build_app()), base_url=PUBLIC_URL.rstrip("/")
    ) as http:
        live = await http.get("/healthz")
        ready = await http.get("/readyz")
        card_response = await http.get("/.well-known/agent-card.json")
        etag = card_response.headers["etag"]
        revalidate = await http.get("/.well-known/agent-card.json", headers={"If-None-Match": etag})
        message = MessageToDict(new_text_message("ping", role=Role.ROLE_USER))
        rpc_response = await http.post(
            "/",
            json={"jsonrpc": "2.0", "id": 1, "method": "SendMessage", "params": {"message": message}},
            headers={"A2A-Version": "1.0"},
        )
        missing = await http.get("/no-such-route")

    body = card_response.json()
    interface = body["supportedInterfaces"][0]
    reply_text = rpc_response.json()["result"]["message"]["parts"][0]["text"]
    assert live.status_code == 200 and live.json() == {"status": "ok"}
    assert ready.status_code == 200 and ready.json()["status"] == "ready"
    assert card_response.status_code == 200 and body["name"] == "Production Echo Agent"
    assert interface["url"] == PUBLIC_URL and interface["protocolVersion"] == "1.0"
    assert revalidate.status_code == 304
    assert rpc_response.status_code == 200 and reply_text == "echo: ping"
    assert missing.status_code == 404
    print("healthz:", live.status_code, live.json()["status"])
    print("readyz:", ready.status_code, ready.json()["status"])
    print("card:", card_response.status_code, interface["url"], interface["protocolVersion"])
    print("card revalidate:", revalidate.status_code)
    print("rpc:", rpc_response.status_code, reply_text)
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
| Process model | Run the app as `module:app` with uvicorn, for example `uvicorn app:app --host 0.0.0.0 --port 8080 --workers 4 --proxy-headers --forwarded-allow-ips=...`. Keep workers stateless. | Each worker has its own memory: `InMemoryTaskStore`, in-memory deduplication maps and live event streams are not shared. With multiple workers, persistent task storage is mandatory, and tasks in flight on one worker are invisible to `GetTask` on another unless they use a shared store. |
| Task storage and streaming | Use `DatabaseTaskStore` on PostgreSQL/MySQL for tasks, run schema migrations before rollout, and share push-notification configs. For cross-replica streaming/subscriptions, use the SDK cluster building blocks (`VersionedDatabaseTaskStore` + `DatabaseTaskEventStream` in `a2a.server.cluster`) or route `SubscribeToTask` to the replica that owns the active task. | v1.4.1 `DefaultRequestHandler` keeps active task event streams in an in-memory registry per process; `SubscribeToTask` and `SendStreamingMessage` cannot follow a task across replicas without shared event transport or affinity. Verify with `--workers 2` before production. |
| Container and image | Use a slim Python 3.10+ image, install dependencies from the uv lockfile at build time, run as a non-root user, expose the app port, and keep secrets out of image layers and build args. Add a container health check that calls `/healthz` (and readiness where appropriate). | Agent Cards and logs must not leak credentials or internal hostnames; the runtime needs outbound access only to the task database and push webhook targets. |
| Reverse proxy and TLS | Terminate TLS 1.2+ at the proxy or ingress, redirect HTTP to HTTPS, forward `Authorization`, `A2A-Version`, `X-Request-ID` and trace headers, and advertise only `https://` URLs in the Agent Card's `supportedInterfaces`. | The spec requires HTTPS in production and keeps identity at the HTTP layer, never in the payload. A missing or rewritten `A2A-Version` header breaks v1.0 calls (`-32009`). |
| Streaming through proxies | Disable response buffering for SSE, allow long-lived responses, use HTTP/1.1 keep-alive or HTTP/2 as supported, and set proxy read timeouts longer than your longest task stream. | Streaming and `SubscribeToTask` use Server-Sent Events; a buffering proxy turns live progress into one delayed chunk or times the connection out. |
| Load balancing | Spread ordinary JSON-RPC requests across healthy replicas; for SSE streams and `SubscribeToTask`, use session affinity or a shared event stream. Health-check `/healthz` for liveness and `/readyz` for traffic. | A retried POST or a resubscribe can land on another replica; idempotent message IDs plus persistent task storage make that safe, while event delivery still needs affinity or shared transport. |
| Push webhook reachability | Ensure egress firewalls/DNS allow the server to reach client webhook URLs, validate webhook URLs against allowlists to prevent SSRF (the request handler accepts a `push_url_validator` hook), use HTTPS, and sign/authenticate notifications. | Push notifications are server-initiated callbacks for disconnected clients; the client may be behind NAT while the agent is not, or vice versa. Treat webhook URLs, tokens and payloads as untrusted input. |
| Configuration | Read bind address/port, public base URL, database URL, auth issuer/audience, OTLP endpoint and feature flags from environment variables or a secret manager; validate them at startup and fail loudly when missing. Never commit `.env`. | Agent Card URLs and OAuth metadata must match the environment; a card pointing at localhost or an internal host is unusable by external agents. |
| Graceful shutdown | Handle SIGTERM, stop accepting new requests, drain in-flight calls and SSE streams, persist task updates, dispose the SQLAlchemy engine and flush telemetry. Set uvicorn's `--timeout-graceful-shutdown` and the SDK route's `shutdown_grace_period` below the orchestrator's termination grace period. | Rolling deploys and autoscaling terminate pods routinely; interrupting a task mid-update loses progress if it is not persisted and leaves clients polling a task that never settles. |
| Versioning and rolling upgrades | Deploy protocol-compatible versions side by side, keep `A2A-Version: 1.0` on new calls, advertise supported interfaces and versions in the card, and keep database migrations backward compatible (expand, migrate, contract). Use the SDK's opt-in v0.3 compatibility only as a deliberate migration bridge. | A2A v1.0 has breaking changes from v0.3; clients negotiate by interface/version. Old clients and new replicas can overlap during a rollout, so both versions of the card and task schema must work until the rollout completes. See [Extensions and interoperability](/a2a/13-extensions-and-interoperability/). |
| Observability and security | Emit structured logs, spans and low-cardinality metrics correlated by `X-Request-ID`/trace ID; authenticate and authorize at the HTTP edge, scope task ownership by tenant, and audit push config changes. | Opaque agents still need per-tenant isolation and incident forensics; follow [Testing and observability](/a2a/11-testing-and-observability/) and [Auth, security and multi-tenancy](/a2a/10-auth-security-and-multitenancy/). |

---

## 6. What to take away

- **Persist tasks before scaling or restarting.** `InMemoryTaskStore` is a single-process convenience; `DatabaseTaskStore` over SQLAlchemy survives restarts and lets any replica serve `GetTask`/`ListTasks`, while ownership scoping must match your auth model.
- **Reliability is a client and server contract.** Deduplicate SendMessage on the message ID in shared storage, retry the same request with bounded backoff only on transient errors, and enforce timeouts with `asyncio.wait_for` or httpx client timeouts; a timed-out request may still have run, so pair timeouts with idempotency and task polling.
- **Ship one ASGI app with health, discovery and JSON-RPC routes**, test its shape with `httpx.ASGITransport`, and run it behind TLS with persistent storage, graceful shutdown, shared streaming support for multiple workers, and reachable, validated push webhooks.
- **Review the operational edges in the checklist** when you adopt streaming and push notifications ([Streaming and push notifications](/a2a/07-streaming-and-push-notifications/)), per-tenant auth ([Auth, security and multi-tenancy](/a2a/10-auth-security-and-multitenancy/)) and version negotiation or extensions ([Extensions and interoperability](/a2a/13-extensions-and-interoperability/)).

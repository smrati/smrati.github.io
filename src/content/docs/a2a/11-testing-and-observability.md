---
title: "A2A: Testing and observability"
description: "Test A2A v1.0 servers with fast in-process ASGI contract tests and a real server-process smoke test, assert standardized JSON-RPC errors and client exceptions, and correlate structured logs with OpenTelemetry spans"
date: 2026-12-29
sidebar:
  order: 12
---

# A2A: Testing and observability

> **Audience:** Anyone who has an A2A server or client and wants fast, deterministic tests for the Agent Card, JSON-RPC contract and error model, plus logs and traces that explain production failures.

Part of the [A2A Protocol course](/a2a/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output shown above it.

An A2A agent is an HTTP/JSON-RPC service with a discovery document and a task store, so most of its contract can be tested without a model, a port or uvicorn. Talk to the real Starlette app in-process with `httpx.ASGITransport`, assert the JSON-RPC success and error envelopes defined by A2A v1.0, then wrap the same app in middleware that emits structured request logs and OpenTelemetry spans sharing one request ID. Finish with a real `*_server.py` and `*_client.py` smoke test over a localhost socket so you also catch startup, import and transport problems that an in-process test cannot see.

---

## Table of Contents

1. [Setup](#1-setup)
2. [In-process ASGI contract test](#2-in-process-asgi-contract-test)
3. [Error and edge-case contracts](#3-error-and-edge-case-contracts)
4. [Structured logs and tracing](#4-structured-logs-and-tracing)
5. [Real server-process smoke test](#5-real-server-process-smoke-test)
6. [What to take away](#6-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.10 or newer (`a2a-sdk==1.4.1` requires Python 3.10+)
- [uv](https://docs.astral.sh/uv/)
- **No API key or `.env` file is needed** — every lesson runs offline and deterministically. The first three scripts are **fast in-process test patterns** that drive a Starlette app over `httpx.ASGITransport` without opening a port. The last lesson is a real server-process smoke test: `04_smoke_server.py` runs uvicorn and `04_smoke_client.py` connects to it over localhost HTTP.

### Install dependencies

```bash
uv init a2a-testing-demo
cd a2a-testing-demo
uv add "a2a-sdk[all]"
```

The `all` extra installs Starlette, httpx, uvicorn and the OpenTelemetry SDK alongside the core SDK, which covers every import in the scripts below. No test framework is required: the full scripts use `asyncio.run`, plain `assert` statements and a `PASS:` line. If your project uses pytest, the same `build_app()` factory and `httpx.ASGITransport` pattern work inside async tests; add pytest and pytest-asyncio in your own project when you want fixtures and test discovery.

| Test layer | Transport | Catches |
| --- | --- | --- |
| In-process ASGI (`httpx.ASGITransport`) | Direct ASGI calls, no port | Card, JSON-RPC envelope, status/role/text, routing, middleware, error mapping |
| Local server (`uvicorn` on a localhost port) | Real HTTP socket | Startup/import errors, proxy headers, TLS/termination, streaming over the network |
| SDK client against ASGI app | SDK transport + `httpx.ASGITransport` | Client/server contract mismatches and client-side exception mapping |
| Real server + client pair (`04_smoke_*`) | Separate processes over HTTP | The whole path: `PORT`/`A2A_BASE_URL`, card resolution, health route, JSON-RPC round trip |

:::caution
These lessons never call a model and never need credentials. Keep real keys, tokens and private URLs out of test fixtures, Agent Cards, error messages and logs; the `A2A-Version` and `X-Request-ID` headers used here are not secrets.
:::

:::note
Expected outputs below are deterministic and were captured from actual runs of the full scripts. Task IDs, message IDs, timestamps and generated event IDs are either asserted or ignored, never printed. Focus snippets assume the imports, `card`, executors and helpers defined in the full script of their section, and the installed version is `a2a-sdk==1.4.1` with protocol version 1.0. Raw JSON-RPC requests must send `A2A-Version: 1.0`: the SDK treats a missing header as protocol 0.3 and returns `-32009 VERSION_NOT_SUPPORTED` (the SDK client adds the header automatically).

The first three scripts are explicitly **in-process tests** (`httpx.ASGITransport`, no port, no server process) and are the only scripts in this course that may import their Starlette app directly. The smoke test follows the normal separate-process convention: `04_smoke_server.py` is a real uvicorn server entrypoint reading `PORT` (default `8000`) and `04_smoke_client.py` is a separate HTTP client reading `A2A_BASE_URL` (default `http://127.0.0.1:8000`). In production the server and client are separate services, often in separate repositories.
:::

---

## 2. In-process ASGI contract test

`httpx.ASGITransport` lets an `httpx.AsyncClient` call your Starlette app directly in the same event loop. Build the app with a factory so every test gets a fresh handler and `InMemoryTaskStore`, then assert the two contracts every A2A client depends on: the Agent Card at `/.well-known/agent-card.json` and the `SendMessage` JSON-RPC response. This is a fast test pattern, not a substitute for talking to a real server process.

`01_asgi_contract_test.py` — focus on the in-process contract assertions against the Agent Card and `SendMessage` (assumes `build_app()`, `card` and `EchoExecutor` from the full script; explicitly an in-process test on `httpx.ASGITransport`):

```python
async def contract(http) -> None:
    card_response = await http.get("/.well-known/agent-card.json")
    body = card_response.json()
    skills = [skill["id"] for skill in body["skills"]]
    assert card_response.status_code == 200 and body["name"] == "Echo Agent" and skills == ["echo"]
    message = MessageToDict(new_text_message("hello", role=Role.ROLE_USER))
    rpc_response = await http.post(
        "/",
        json={"jsonrpc": "2.0", "id": 1, "method": "SendMessage", "params": {"message": message}},
        headers={"A2A-Version": "1.0"},
    )
    data = rpc_response.json()
    assert rpc_response.status_code == 200 and data["jsonrpc"] == "2.0" and data["id"] == 1
```

Expected output (`uv run 01_asgi_contract_test.py` — in-process ASGI test, no server process or API key needed; full script below):

```text
card: 200 Echo Agent ['echo']
rpc: 200 role: ROLE_AGENT text: echo: hello
PASS: ASGI contract test
```

What to notice:

- **This is a fast in-process test, not a running server.** `ASGITransport` exercises the real ASGI stack without a socket. The Agent Card route, JSON-RPC route, request handler and executor all run; server exceptions surface in the test instead of disappearing behind a subprocess.
- **`build_app()` is the reusable test pattern.** Each call creates a new `InMemoryTaskStore` and `DefaultRequestHandler`, so tests do not leak tasks into each other. Keep app construction in a factory like this rather than reusing one module-level app across tests.
- **Assert the public contract, not incidental IDs.** The card must expose `name` and the `skills` IDs; the JSON-RPC envelope must echo `jsonrpc`/`id`, contain either `result` or `error`, and return an agent-role reply with the expected text. `messageId` is present but generated, so assert it exists without printing it.
- **The `A2A-Version: 1.0` header is part of the v1.0 contract.** The SDK client adds it from `a2a.utils.constants.VERSION_HEADER`; raw `httpx` tests must set it explicitly or the server rejects the call with `-32009`.
- **No process to stop.** The `async with` block closes the client and the script exits cleanly. For the app wiring behind these routes see [Your first A2A server](/a2a/03-first-a2a-server/); the last section of this page adds a real server-process smoke test, and [Reliability and production deployment](/a2a/12-reliability-and-production-deployment/) builds the production server shape.

<details>
<summary>Full runnable script: <code>01_asgi_contract_test.py</code> (in-process test)</summary>

```python
import asyncio

import httpx
from google.protobuf.json_format import MessageToDict
from starlette.applications import Starlette

from a2a.helpers import new_text_message
from a2a.server.agent_execution import AgentExecutor, RequestContext
from a2a.server.events import EventQueue
from a2a.server.request_handlers import DefaultRequestHandler
from a2a.server.routes import create_agent_card_routes, create_jsonrpc_routes
from a2a.server.tasks import InMemoryTaskStore
from a2a.types import AgentCapabilities, AgentCard, AgentInterface, AgentSkill, Role
from a2a.utils.errors import UnsupportedOperationError

class EchoExecutor(AgentExecutor):
    async def execute(self, context: RequestContext, event_queue: EventQueue) -> None:
        await event_queue.enqueue_event(new_text_message(f"echo: {context.get_user_input()}"))

    async def cancel(self, context: RequestContext, event_queue: EventQueue) -> None:
        raise UnsupportedOperationError()

card = AgentCard(
    name="Echo Agent", description="Echoes text.", version="1.0.0",
    supported_interfaces=[AgentInterface(url="http://testserver/", protocol_binding="JSONRPC", protocol_version="1.0")],
    capabilities=AgentCapabilities(streaming=False),
    default_input_modes=["text/plain"], default_output_modes=["text/plain"],
    skills=[AgentSkill(id="echo", name="Echo", description="Echo text.", tags=["demo"])],
)

def build_app() -> Starlette:
    handler = DefaultRequestHandler(agent_executor=EchoExecutor(), task_store=InMemoryTaskStore(), agent_card=card)
    return Starlette(routes=create_agent_card_routes(card) + create_jsonrpc_routes(handler, rpc_url="/"))

async def main() -> None:
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=build_app()), base_url="http://testserver") as http:
        card_response = await http.get("/.well-known/agent-card.json")
        body = card_response.json()
        skills = [skill["id"] for skill in body["skills"]]
        assert card_response.status_code == 200 and body["name"] == "Echo Agent" and skills == ["echo"]
        print("card:", card_response.status_code, body["name"], skills)

        message = MessageToDict(new_text_message("hello", role=Role.ROLE_USER))
        rpc_response = await http.post(
            "/",
            json={"jsonrpc": "2.0", "id": 1, "method": "SendMessage", "params": {"message": message}},
            headers={"A2A-Version": "1.0"},
        )
        data = rpc_response.json()
        reply = data["result"]["message"]
        assert rpc_response.status_code == 200 and data["jsonrpc"] == "2.0" and data["id"] == 1
        assert "error" not in data and reply["role"] == "ROLE_AGENT" and reply["messageId"]
        assert reply["parts"][0]["text"] == "echo: hello"
        print("rpc:", rpc_response.status_code, "role:", reply["role"], "text:", reply["parts"][0]["text"])
    print("PASS: ASGI contract test")

asyncio.run(main())
```

</details>

---

## 3. Error and edge-case contracts

Happy-path tests miss the behavior clients rely on when something goes wrong. A2A v1.0 standardizes errors across bindings: in JSON-RPC they are HTTP 200 responses with a JSON-RPC `error` object whose `code` maps to an A2A error type and whose `data` array carries ProtoJSON `google.rpc.ErrorInfo` details (`reason` and `domain`). Test the wire shape and the SDK client's exception mapping together so neither side drifts. Like the previous lesson, this is an in-process ASGI test pattern.

`02_error_contracts.py` — focus on asserting stable error codes, messages and `ErrorInfo` reasons on the wire (assumes `rpc`, `http` and `HEADERS` from the full script; in-process test):

```python
async def error_cases(http) -> None:
    cases = [
        ("GetTask", {"id": "missing-task"}, -32001, "Task not found", "TASK_NOT_FOUND"),
        ("SendMessage", {}, -32602, "Validation failed", "INVALID_PARAMS"),
        ("NoSuchMethod", {}, -32601, "Method not found", None),
    ]
    for method, params, code, message, reason in cases:
        error = (await rpc(http, method, params))["error"]
        assert error["code"] == code and error["message"] == message
        if reason:
            assert error["data"][0]["@type"] == "type.googleapis.com/google.rpc.ErrorInfo"
            assert error["data"][0]["reason"] == reason
        print("wire error:", code, message, reason or "-")
```

Expected output (`uv run 02_error_contracts.py` — in-process ASGI test, no server process or API key needed; full script below):

```text
wire error: -32001 Task not found TASK_NOT_FOUND
wire error: -32602 Validation failed INVALID_PARAMS
wire error: -32601 Method not found -
wire error: -32600 Invalid Request INVALID_REQUEST
client unknown task: Task not found
client executor failure: Capacity exhausted
PASS: standardized errors on wire and in client
```

What to notice:

- **JSON-RPC errors still use HTTP 200.** The failure is in the body: `error.code`, `error.message` and optional `error.data`. Check the envelope and code, not the HTTP status.
- **Codes and reasons come from the spec, not from your handlers.** `-32001` (`TaskNotFoundError`, `TASK_NOT_FOUND`), `-32602` (`InvalidParamsError`, `INVALID_PARAMS`), `-32601` (`MethodNotFoundError`) and `-32600` (`InvalidRequestError`, `INVALID_REQUEST`) match the A2A error-code mapping (spec sections 5.4 and 9.5). Details use `@type: type.googleapis.com/google.rpc.ErrorInfo` with `domain: a2a-protocol.org`; note `-32601` carried no `data` in this SDK.
- **Malformed input is a test case too.** Sending the JSON array `[]` as the body produces `-32600 INVALID_REQUEST` with an `ErrorInfo` reason. Invalid JSON produces `-32700 JSONParseError`; its message includes parser wording that can change between Python versions, so assert the code and reason rather than the full parse message. The response `id` is `null` when the request id cannot be parsed.
- **The SDK client maps JSON-RPC errors back to typed exceptions.** `client.get_task(...)` on a missing task raises `TaskNotFoundError`; an executor that raises `InternalError("Capacity exhausted")` becomes `-32603` on the wire and raises `InternalError` again in the client, with the message preserved. The script asserts the stable message, never the random IDs in the request.
- **Do not leak unexpected internals.** An unhandled non-A2A exception raised inside `execute()` is also mapped to `-32603` and its text is sent to the client; raise a controlled `InternalError` (or `InvalidParamsError`, etc.) with a safe message instead of letting raw exception text escape. `logging.disable(logging.CRITICAL)` keeps the server's error tracebacks out of the test output; remove it when debugging.

<details>
<summary>Full runnable script: <code>02_error_contracts.py</code> (in-process test)</summary>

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
from a2a.types import AgentCapabilities, AgentCard, AgentInterface, AgentSkill, GetTaskRequest, Role, SendMessageRequest
from a2a.utils.errors import InternalError, TaskNotFoundError, UnsupportedOperationError

logging.disable(logging.CRITICAL)


class PickyExecutor(AgentExecutor):
    async def execute(self, context: RequestContext, event_queue: EventQueue) -> None:
        text = context.get_user_input()
        if text == "boom":
            raise InternalError("Capacity exhausted")
        await event_queue.enqueue_event(new_text_message(f"ok: {text}"))

    async def cancel(self, context: RequestContext, event_queue: EventQueue) -> None:
        raise UnsupportedOperationError()


card = AgentCard(
    name="Error Agent", description="Returns controlled errors.", version="1.0.0",
    supported_interfaces=[AgentInterface(url="http://testserver/", protocol_binding="JSONRPC", protocol_version="1.0")],
    capabilities=AgentCapabilities(streaming=False),
    default_input_modes=["text/plain"], default_output_modes=["text/plain"],
    skills=[AgentSkill(id="echo", name="Echo", description="Echo text.", tags=["demo"])],
)
HEADERS = {"A2A-Version": "1.0"}


async def rpc(http: httpx.AsyncClient, method: str, params: dict) -> dict:
    response = await http.post(
        "/",
        json={"jsonrpc": "2.0", "id": 1, "method": method, "params": params},
        headers=HEADERS,
    )
    assert response.status_code == 200
    return response.json()


async def main() -> None:
    handler = DefaultRequestHandler(agent_executor=PickyExecutor(), task_store=InMemoryTaskStore(), agent_card=card)
    app = Starlette(routes=create_agent_card_routes(card) + create_jsonrpc_routes(handler, rpc_url="/"))
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://testserver") as http:
        cases = [
            ("GetTask", {"id": "missing-task"}, -32001, "Task not found", "TASK_NOT_FOUND"),
            ("SendMessage", {}, -32602, "Validation failed", "INVALID_PARAMS"),
            ("NoSuchMethod", {}, -32601, "Method not found", None),
        ]
        for method, params, code, message, reason in cases:
            error = (await rpc(http, method, params))["error"]
            assert error["code"] == code and error["message"] == message
            if reason:
                assert error["data"][0]["@type"] == "type.googleapis.com/google.rpc.ErrorInfo"
                assert error["data"][0]["reason"] == reason
            print("wire error:", code, message, reason or "-")

        malformed = await http.post("/", content="[]", headers={**HEADERS, "content-type": "application/json"})
        error = malformed.json()["error"]
        assert error["code"] == -32600 and error["data"][0]["reason"] == "INVALID_REQUEST"
        print("wire error:", error["code"], error["message"], error["data"][0]["reason"])

        client = ClientFactory(ClientConfig(httpx_client=http, streaming=False)).create(card)
        async with client:
            try:
                await client.get_task(GetTaskRequest(id="missing-task"))
                raise AssertionError("expected TaskNotFoundError")
            except TaskNotFoundError as exc:
                assert str(exc) == "Task not found"
                print("client unknown task:", str(exc))
            try:
                request = SendMessageRequest(message=new_text_message("boom", role=Role.ROLE_USER))
                async for _ in client.send_message(request):
                    pass
                raise AssertionError("expected InternalError")
            except InternalError as exc:
                assert str(exc) == "Capacity exhausted"
                print("client executor failure:", str(exc))
    print("PASS: standardized errors on wire and in client")


asyncio.run(main())
```

</details>

---

## 4. Structured logs and tracing

When one user request fans out across several agents, you need to correlate HTTP access logs, A2A method spans and executor logs from different services. The minimum is a request ID that every log line and span carries. Wrap the ASGI app in Starlette middleware that accepts or creates an `X-Request-ID`, opens an OpenTelemetry span, records the HTTP outcome, and writes one structured log record; tests assert the record keys and span attributes instead of scraping free-form text. This lesson keeps the same in-process test pattern so you can assert exact log and span correlation deterministically.

`03_observability.py` — focus on the middleware that emits one structured log record and one span per request (assumes `logs`, `tracer` and `BaseHTTPMiddleware` from the full script; in-process test):

```python
class ObserveMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request, call_next):
        request_id = request.headers.get("x-request-id", "missing")
        with tracer.start_as_current_span("a2a.request") as span:
            span.set_attribute("a2a.request_id", request_id)
            span.set_attribute("http.request.method", request.method)
            span.set_attribute("url.path", request.url.path)
            response = await call_next(request)
            span.set_attribute("http.response.status_code", response.status_code)
        response.headers["X-Request-ID"] = request_id
        logs.append({"event": "http_request", "request_id": request_id, "method": request.method,
                     "path": request.url.path, "status": response.status_code})
        return response
```

Expected output (`uv run 03_observability.py` — in-process ASGI test with deterministic fixed request IDs; full script below):

```text
log: {'event': 'http_request', 'request_id': 'req-card-1', 'method': 'GET', 'path': '/.well-known/agent-card.json', 'status': 200}
log: {'event': 'http_request', 'request_id': 'req-send-1', 'method': 'POST', 'path': '/', 'status': 200}
span: a2a.request {'a2a.request_id': 'req-card-1', 'http.request.method': 'GET', 'url.path': '/.well-known/agent-card.json', 'http.response.status_code': 200}
span: a2a.request {'a2a.request_id': 'req-send-1', 'http.request.method': 'POST', 'url.path': '/', 'http.response.status_code': 200}
PASS: structured logs and traces correlate by request ID
```

What to notice:

- **Middleware sees every route, not just JSON-RPC.** The card fetch and the `SendMessage` POST both produce a log record and a span. The middleware echoes `X-Request-ID` on the response so a caller can quote it in a bug report.
- **Logs are structured data.** Keeping stable keys (`event`, `request_id`, `method`, `path`, `status`) makes records filterable in any log backend. In production, validate and bound a caller-supplied request ID (or generate one with `uuid4`), and never log message bodies, artifacts, tokens or personal data. Timing can be added as a field, but tests should not assert its exact value.
- **The span carries correlation plus HTTP semantic attributes.** `a2a.request_id` links the trace to the log; `http.request.method`, `url.path` and `http.response.status_code` follow OpenTelemetry HTTP conventions. The test exporter is in-memory (`SimpleSpanProcessor` + `InMemorySpanExporter`); production swaps in an OTLP exporter and a `BatchSpanProcessor`, configured once at process startup.
- **A2A trace propagation across agents.** A distributed trace spans multiple A2A hops: the client starts a span, injects W3C trace context (`traceparent`) into the outbound call, and the remote agent's server span becomes its child; that agent's own A2A client calls inject context again for the next hop. All hops share one trace ID, while each hop has its own span ID and `a2a.request_id`. In `a2a-sdk==1.4.1` the experimental `a2a.plugins.otel.OpenTelemetryPlugin` (registered with `a2a.plugins.set_global(...)`) creates client/server spans for A2A calls, injects trace context on outbound calls and extracts it from incoming headers; set `A2A_OTEL_PLUGIN_ENABLED=false` to turn it into a no-op. Verify its behavior in your environment before relying on it, and keep span attributes low-cardinality: method, task state, error reason, never task IDs, message text or tokens.
- **Metrics complete the picture.** Count requests and errors by A2A method and error reason, histogram latency, and gauge in-flight requests; avoid task/message IDs and user input as metric labels because they explode cardinality. For the task lifecycle and streaming events you will want to observe, see [Streaming and push notifications](/a2a/07-streaming-and-push-notifications/); for retries and timeouts, see [Reliability and production deployment](/a2a/12-reliability-and-production-deployment/).

<details>
<summary>Full runnable script: <code>03_observability.py</code> (in-process test)</summary>

```python
import asyncio

import httpx
from google.protobuf.json_format import MessageToDict
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import SimpleSpanProcessor
from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter
from starlette.applications import Starlette
from starlette.middleware import Middleware
from starlette.middleware.base import BaseHTTPMiddleware

from a2a.helpers import new_text_message
from a2a.server.agent_execution import AgentExecutor, RequestContext
from a2a.server.events import EventQueue
from a2a.server.request_handlers import DefaultRequestHandler
from a2a.server.routes import create_agent_card_routes, create_jsonrpc_routes
from a2a.server.tasks import InMemoryTaskStore
from a2a.types import AgentCapabilities, AgentCard, AgentInterface, AgentSkill, Role
from a2a.utils.errors import UnsupportedOperationError

logs: list[dict] = []
exporter = InMemorySpanExporter()
provider = TracerProvider()
provider.add_span_processor(SimpleSpanProcessor(exporter))
tracer = provider.get_tracer("a2a-course")


class ObserveMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request, call_next):
        request_id = request.headers.get("x-request-id", "missing")
        with tracer.start_as_current_span("a2a.request") as span:
            span.set_attribute("a2a.request_id", request_id)
            span.set_attribute("http.request.method", request.method)
            span.set_attribute("url.path", request.url.path)
            response = await call_next(request)
            span.set_attribute("http.response.status_code", response.status_code)
        response.headers["X-Request-ID"] = request_id
        logs.append({"event": "http_request", "request_id": request_id, "method": request.method,
                     "path": request.url.path, "status": response.status_code})
        return response


class EchoExecutor(AgentExecutor):
    async def execute(self, context: RequestContext, event_queue: EventQueue) -> None:
        await event_queue.enqueue_event(new_text_message(f"echo: {context.get_user_input()}"))

    async def cancel(self, context: RequestContext, event_queue: EventQueue) -> None:
        raise UnsupportedOperationError()


card = AgentCard(
    name="Echo Agent", description="Echoes text.", version="1.0.0",
    supported_interfaces=[AgentInterface(url="http://testserver/", protocol_binding="JSONRPC", protocol_version="1.0")],
    capabilities=AgentCapabilities(streaming=False),
    default_input_modes=["text/plain"], default_output_modes=["text/plain"],
    skills=[AgentSkill(id="echo", name="Echo", description="Echo text.", tags=["demo"])],
)


async def main() -> None:
    handler = DefaultRequestHandler(agent_executor=EchoExecutor(), task_store=InMemoryTaskStore(), agent_card=card)
    app = Starlette(
        routes=create_agent_card_routes(card) + create_jsonrpc_routes(handler, rpc_url="/"),
        middleware=[Middleware(ObserveMiddleware)],
    )
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://testserver") as http:
        card_response = await http.get("/.well-known/agent-card.json", headers={"X-Request-ID": "req-card-1"})
        assert card_response.status_code == 200
        assert card_response.headers["x-request-id"] == "req-card-1"
        message = MessageToDict(new_text_message("hello", role=Role.ROLE_USER))
        reply = await http.post(
            "/",
            json={"jsonrpc": "2.0", "id": 1, "method": "SendMessage", "params": {"message": message}},
            headers={"A2A-Version": "1.0", "X-Request-ID": "req-send-1"},
        )
        assert reply.status_code == 200
        assert reply.json()["result"]["message"]["parts"][0]["text"] == "echo: hello"

    for entry in logs:
        print("log:", entry)
    spans = [span for span in exporter.get_finished_spans() if span.name == "a2a.request"]
    for span in spans:
        print("span:", span.name, dict(span.attributes))
    assert [entry["request_id"] for entry in logs] == ["req-card-1", "req-send-1"]
    assert [entry["status"] for entry in logs] == [200, 200]
    assert len(spans) == 2 and spans[1].attributes["a2a.request_id"] == "req-send-1"
    assert spans[1].attributes["http.response.status_code"] == 200
    print("PASS: structured logs and traces correlate by request ID")


asyncio.run(main())
```

</details>

---

## 5. Real server-process smoke test

In-process tests are fast, but they skip uvicorn startup, the real HTTP socket, `PORT`/`A2A_BASE_URL` wiring and the health route your orchestrator probes. Keep one tiny smoke test for those concerns: the server is a normal `A2A` entrypoint with `healthz` and a real uvicorn `main`, and the client is a separate script that only knows `A2A_BASE_URL`. It follows the same separate-process convention as the rest of the course: `04_smoke_server.py` and `04_smoke_client.py` live in the same demo project but run in two terminals, and in production they are separate services.

`04_smoke_server.py` — focus on the real server entrypoint: health route, routes and uvicorn bound to localhost `PORT` (assumes the full script's `card`, `EchoExecutor` and `handler`):

```python
async def healthz(request):
    return JSONResponse({"status": "ok"})


app = Starlette(routes=[
    Route("/healthz", healthz, methods=["GET"]),
    *create_agent_card_routes(card),
    *create_jsonrpc_routes(handler, rpc_url="/"),
])

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=PORT)
```

Expected output (terminal 1: `uv run 04_smoke_server.py`; terminal 2: `uv run 04_smoke_client.py` — full scripts below; server startup/access logs are omitted because they vary, no API key needed):

```text
health: 200 ok
card: Smoke Echo Agent skills: ['echo']
reply: echo: ping
PASS: real server-process smoke test
```

What to notice:

- **The client never imports the server.** `04_smoke_client.py` reads `A2A_BASE_URL` (default `http://127.0.0.1:8000`) and talks to the server only over HTTP: `GET /healthz`, `A2ACardResolver.get_agent_card()`, then `create_client(..., ClientConfig(streaming=False))`.
- **The server is a standalone process.** `04_smoke_server.py` reads `PORT` (default `8000`), binds `127.0.0.1`, builds its own card with the matching localhost URL and blocks in `uvicorn.run`. Stop it with `Ctrl+C`; the client exits on its own after its `assert`s.
- **Card URL and base URL must agree.** The card advertises `http://127.0.0.1:{PORT}/`; the client resolves the card from `A2A_BASE_URL` and the SDK sends JSON-RPC to the interface URL from the card. When you run on another port, set `PORT` for terminal 1 and `A2A_BASE_URL=http://127.0.0.1:<port>` for terminal 2.
- **A smoke test catches what ASGI tests cannot.** Missing `uvicorn` dependency, an import error in the entrypoint, wrong bind address or `A2A-Version` header handling only show up over a real socket. Keep the smoke pair small and deterministic; leave detailed contract cases in the in-process tests above.
- **In production these are separate deployments.** The server runs behind a reverse proxy with health probes; the client lives in another service or repository and points `A2A_BASE_URL` at the public HTTPS endpoint. See [Reliability and production deployment](/a2a/12-reliability-and-production-deployment/) for the production app shape and health checks.

<details>
<summary>Full runnable script: <code>04_smoke_server.py</code> (server)</summary>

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


class EchoExecutor(AgentExecutor):
    async def execute(self, context: RequestContext, event_queue: EventQueue) -> None:
        await event_queue.enqueue_event(new_text_message(f"echo: {context.get_user_input()}"))

    async def cancel(self, context: RequestContext, event_queue: EventQueue) -> None:
        raise UnsupportedOperationError()


card = AgentCard(
    name="Smoke Echo Agent", description="Echoes text for a smoke test.", version="1.0.0",
    supported_interfaces=[AgentInterface(url=f"http://127.0.0.1:{PORT}/", protocol_binding="JSONRPC", protocol_version="1.0")],
    capabilities=AgentCapabilities(streaming=False),
    default_input_modes=["text/plain"], default_output_modes=["text/plain"],
    skills=[AgentSkill(id="echo", name="Echo", description="Echo text.", tags=["demo"])],
)


async def healthz(request):
    return JSONResponse({"status": "ok"})


handler = DefaultRequestHandler(agent_executor=EchoExecutor(), task_store=InMemoryTaskStore(), agent_card=card)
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
<summary>Full runnable script: <code>04_smoke_client.py</code> (client)</summary>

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
        health = await http.get("/healthz")
        assert health.status_code == 200 and health.json() == {"status": "ok"}
        resolver = A2ACardResolver(httpx_client=http, base_url=BASE_URL)
        card = await resolver.get_agent_card()
        assert card.name == "Smoke Echo Agent" and [s.id for s in card.skills] == ["echo"]
        client = await create_client(agent=card, client_config=ClientConfig(streaming=False, httpx_client=http))
        try:
            request = SendMessageRequest(message=new_text_message("ping", role=Role.ROLE_USER))
            chunks = [chunk async for chunk in client.send_message(request)]
            text = get_message_text(chunks[-1].message)
        finally:
            await client.close()
    assert text == "echo: ping"
    print("health:", health.status_code, health.json()["status"])
    print("card:", card.name, "skills:", [s.id for s in card.skills])
    print("reply:", text)
    print("PASS: real server-process smoke test")


asyncio.run(main())
```

</details>

---

## 6. What to take away

- **Test A2A servers in-process with `httpx.ASGITransport`** and a `build_app()` factory as fast tests: deterministic coverage of Agent Card, JSON-RPC envelope and handler wiring without opening a port.
- **Keep one real server-process smoke test** with separate `*_server.py` and `*_client.py` files over `PORT`/`A2A_BASE_URL` so uvicorn startup, health checks and HTTP transport are covered too.
- **Assert the A2A v1.0 error contract at the wire and client layers**: JSON-RPC error codes, `ErrorInfo` reasons and the SDK's typed exceptions (`TaskNotFoundError`, `InternalError`); raise controlled A2A errors so internal details do not leak.
- **Correlate logs, traces and metrics with one request ID** and propagate W3C trace context across agent hops; keep identifiers and payloads out of span attributes and metric labels.
- **Run the same app through a local server or reverse proxy when you change transport concerns** such as TLS, proxies, SSE buffering or streaming; see [Your first A2A server](/a2a/03-first-a2a-server/), [Streaming and push notifications](/a2a/07-streaming-and-push-notifications/) and [Reliability and production deployment](/a2a/12-reliability-and-production-deployment/).

---
title: "FastMCP: Deployment and production"
description: "Production shapes for FastMCP servers: validated environment configuration, an injectable server factory, an ASGI/HTTP app, multi-client session behavior, masked errors and health checks"
date: 2026-12-29
sidebar:
  order: 14
---

# FastMCP: Deployment and production

> **Audience:** Anyone moving a FastMCP server from a local script or notebook into a shared, long-running service.

Part of the [FastMCP course](/fastmcp/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output shown above it.

Deployment does not change what a tool, resource or prompt is. What changes is where settings come from, how the server is constructed and served, what is shared between clients and what is request-scoped, and what a client sees when something fails. This tutorial covers those production shapes with local, deterministic scripts. The ASGI test runs entirely in process, so no port, container, model or external service is needed to follow along.

---

## Table of Contents

1. [Setup](#1-setup)
2. [Configuration and the server factory](#2-configuration-and-the-server-factory)
3. [Deployment shape: ASGI and HTTP transport](#3-deployment-shape-asgi-and-http-transport)
4. [Shared state and per-request context across clients](#4-shared-state-and-per-request-context-across-clients)
5. [Production readiness: masked errors and health checks](#5-production-readiness-masked-errors-and-health-checks)
6. [What to take away](#6-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.10 or newer
- [uv](https://docs.astral.sh/uv/) (or pip/venv — the imports are the same)
- **No API key or model endpoint is needed.** Every lesson is deterministic and runs offline; no `.env` file is required.

### Install dependencies

```bash
uv init fastmcp-production-demo
cd fastmcp-production-demo
uv add fastmcp
```

The scripts were verified with `fastmcp==4.2.12` and `mcp==2.4.1`. The default install already includes the HTTP/ASGI stack (`starlette`, `uvicorn`) and `httpx2`, which lesson 2 uses for an in-process ASGI request. No extra web or test packages are needed.

:::caution
No `.env` file is needed for these lessons. In a real deployment, read settings and secrets from the environment or a secret store and never commit them to the repository or bake them into a container image.
:::

:::note
All outputs below are deterministic and were captured from actual runs of the full scripts. The scripts set the environment variables they need to simulate a platform-injected configuration. Focus snippets assume the imports and helpers defined in the full script in the same section. Lesson 4 deliberately triggers tool errors: FastMCP logs the server-side tracebacks to stderr, while the expected output shows stdout only.
:::

---

## 2. Configuration and the server factory

Two habits separate a production server from a prototype. First, every environment-dependent value is read and validated once at startup, not hard-coded and not read ad hoc inside each tool. Second, the server is built by a factory that receives its configuration, so tests can inject a different config without mutating the process environment and production can build the same wiring from real environment variables.

`01_config_and_factory.py` — focus on building the server with an injected `config` (assumes `ServerConfig` and imports from the full script):

```python
def build_server(config: ServerConfig) -> FastMCP:
    mcp = FastMCP(config.name, instructions=f"Notes service running in {config.env}.")

    @mcp.tool
    def service_info() -> dict:
        """Return the running service configuration."""
        return {"env": config.env, "name": config.name, "max_note_length": config.max_note_length}

    return mcp
```

Expected output (`uv run 01_config_and_factory.py`, deterministic, no API key needed, full script below):

```text
config: ServerConfig(env='production', name='notes-service', max_note_length=12)
tools: ['add_note', 'service_info']
service_info: {'env': 'production', 'name': 'notes-service', 'max_note_length': 12}
short note: {'accepted': True, 'length': 10}
long note: {'accepted': False, 'reason': 'note exceeds 12 characters'}
rebuilt service_info: {'env': 'staging', 'name': 'notes-staging', 'max_note_length': 5}
```

What to notice:

- **Settings are read once, at startup.** `ServerConfig.from_env()` reads `APP_ENV`, optional `SERVER_NAME` and optional `MAX_NOTE_LENGTH`, then validates them. An unsupported environment or a non-positive limit raises a clear `ValueError` immediately instead of surfacing as a strange error on the first request.
- **The factory receives its configuration.** `build_server(config)` closes over the passed `config`; nothing inside the tool calls `os.environ` again. Tests can pass a hand-built `ServerConfig` (the staging server in the script), while production passes `ServerConfig.from_env()`.
- **The in-process client verifies the wiring before deployment.** Sorting tool names and asserting the exact list catches accidental tool removal or renaming; calling `service_info` proves the configuration reached the registered tool.
- **The script simulates the platform.** Setting `os.environ[...]` at the top stands in for variables injected by your container platform or process manager. In real code those variables already exist when the process starts.

<details>
<summary>Full runnable script: <code>01_config_and_factory.py</code></summary>

```python
import asyncio
import os
from dataclasses import dataclass

from fastmcp import Client, FastMCP

@dataclass(frozen=True)
class ServerConfig:
    env: str
    name: str
    max_note_length: int

    @classmethod
    def from_env(cls) -> "ServerConfig":
        env = os.environ["APP_ENV"]
        if env not in {"development", "staging", "production"}:
            raise ValueError(f"unsupported APP_ENV: {env}")
        max_len = int(os.environ.get("MAX_NOTE_LENGTH", "200"))
        if max_len <= 0:
            raise ValueError("MAX_NOTE_LENGTH must be positive")
        return cls(env=env, name=os.environ.get("SERVER_NAME", "notes-service"), max_note_length=max_len)

def build_server(config: ServerConfig) -> FastMCP:
    mcp = FastMCP(config.name, instructions=f"Notes service running in {config.env}.")

    @mcp.tool
    def service_info() -> dict:
        """Return the running service configuration."""
        return {"env": config.env, "name": config.name, "max_note_length": config.max_note_length}

    @mcp.tool
    def add_note(text: str) -> dict:
        """Validate a note against the configured length limit."""
        if len(text) > config.max_note_length:
            return {"accepted": False, "reason": f"note exceeds {config.max_note_length} characters"}
        return {"accepted": True, "length": len(text)}

    return mcp

os.environ["APP_ENV"] = "production"
os.environ["MAX_NOTE_LENGTH"] = "12"
os.environ.pop("SERVER_NAME", None)

async def main() -> None:
    config = ServerConfig.from_env()
    mcp = build_server(config)
    async with Client(mcp) as client:
        names = sorted(tool.name for tool in await client.list_tools())
        info = (await client.call_tool("service_info", {})).data
        short = (await client.call_tool("add_note", {"text": "short note"})).data
        long = (await client.call_tool("add_note", {"text": "x" * 13})).data
        assert names == ["add_note", "service_info"]
        assert info == {"env": "production", "name": "notes-service", "max_note_length": 12}
        assert short["accepted"] and not long["accepted"]
        print("config:", config)
        print("tools:", names)
        print("service_info:", info)
        print("short note:", short)
        print("long note:", long)
    staging = build_server(ServerConfig(env="staging", name="notes-staging", max_note_length=5))
    async with Client(staging) as staging_client:
        staging_info = (await staging_client.call_tool("service_info", {})).data
    assert staging_info["max_note_length"] == 5
    print("rebuilt service_info:", staging_info)

asyncio.run(main())
```

</details>

---

## 3. Deployment shape: ASGI and HTTP transport

An MCP server is normally reached in one of two ways: a local client launches it over **stdio**, or a remote client connects over **streamable HTTP**. FastMCP's `mcp.run(transport=...)` covers the simple direct cases, while `mcp.http_app()` returns a Starlette-compatible ASGI application that you can serve with any ASGI server, place behind a reverse proxy, or embed in an existing web deployment. `create_app()` is the deployment factory for that shape.

`02_http_app.py` — focus on returning the ASGI app from a factory (assumes `FastMCP` and `Starlette` are imported):

```python
def create_app() -> Starlette:
    mcp = FastMCP("http-demo")

    @mcp.tool
    def ping() -> str:
        """Return pong, proving the MCP endpoint is alive."""
        return "pong"

    return mcp.http_app()
```

Expected output (`uv run 02_http_app.py`, deterministic, verified with `fastmcp==4.2.12`, no port or API key needed, full script below):

```text
asgi_app: StarletteWithLifespan
routes: ['/mcp']
initialize_status: 200
session_header: True
server_info_present: True
```

What to notice:

- **`http_app()` is the deployable object.** It returns a Starlette ASGI app (`StarletteWithLifespan` in this version) with the streamable HTTP endpoint mounted at `/mcp` by default. The script asserts both the Starlette base class and the route before making a request.
- **The ASGI lifespan must run.** The script enters `async with app.lifespan(app):`; a real server such as uvicorn manages this for you. Skipping lifespan leaves the HTTP session manager uninitialized.
- **The HTTP test stays in process.** `httpx2.ASGITransport(app=app)` dispatches the JSON-RPC `initialize` request straight into the app, with no socket and no uvicorn process. The response is a 200 event stream carrying `serverInfo` and an `mcp-session-id` header, so the script exits cleanly.
- **`/mcp` is an MCP endpoint, not a liveness probe.** A plain `GET /mcp` without a session is rejected as a bad request; health checks need a dedicated route or an MCP-level health tool (see lesson 5 and the checklist below).
- **Deployment options differ by shape:**

  | Shape | How it is run | Use it for |
  | --- | --- | --- |
  | stdio | An MCP client launches the server process (for example via an MCP client config or `fastmcp run server.py:mcp`) | Local desktop/IDE clients, one client process, no network listener |
  | Streamable HTTP (direct) | `mcp.run(transport="http", host="0.0.0.0", port=8000)` | A shared remote server in a container or VM |
  | ASGI app | `app = mcp.http_app()` served by uvicorn or another ASGI server, for example `uvicorn server:app --host 0.0.0.0 --port 8000` | Reverse proxies, custom routes/middleware, platform deployments |

- **Containers and proxies.** Build an image that installs the locked project dependencies and runs the server on `0.0.0.0` inside the container; terminate TLS and enforce authentication at the reverse proxy or with FastMCP's auth providers. When serving a public hostname through `http_app()`, enable host/origin protection with `host_origin_protection=True` and list the client-facing hostname in `allowed_hosts` (plus `allowed_origins` for browser clients); see the [FastMCP HTTP deployment docs](https://gofastmcp.com/docs/deployment/http).
- **stdio isolation.** An MCP client that launches a stdio server may run it in its own environment, so that environment must have the server's dependencies installed (`uv sync --frozen`, an environment spec, or `fastmcp install`). Never run a stdio server with extra prints on stdout — the protocol owns it.
- **Client rollout.** Add new tools and optional parameters first, keep old names and output shapes working, deploy the server, then roll clients forward. A client using a previous schema should keep working while the new capability is tested.
- Related lessons: [clients and transports](/fastmcp/06-clients-and-transports/), [testing MCP servers](/fastmcp/07-testing-mcp-servers/), [middleware, observability and versioning](/fastmcp/10-middleware-observability-versioning/), and [auth and security](/fastmcp/11-auth-and-security/).

<details>
<summary>Full runnable script: <code>02_http_app.py</code></summary>

```python
import asyncio

import httpx2
from fastmcp import FastMCP
from starlette.applications import Starlette

def create_app() -> Starlette:
    mcp = FastMCP("http-demo")

    @mcp.tool
    def ping() -> str:
        """Return pong, proving the MCP endpoint is alive."""
        return "pong"

    return mcp.http_app()

app = create_app()

async def main() -> None:
    paths = [route.path for route in app.routes if hasattr(route, "path")]
    assert isinstance(app, Starlette)
    assert "/mcp" in paths
    print("asgi_app:", type(app).__name__)
    print("routes:", paths)

    async with app.lifespan(app):
        transport = httpx2.ASGITransport(app=app)
        async with httpx2.AsyncClient(transport=transport, base_url="http://testserver") as http:
            init_request = {
                "jsonrpc": "2.0",
                "id": 1,
                "method": "initialize",
                "params": {
                    "protocolVersion": "2025-06-18",
                    "capabilities": {},
                    "clientInfo": {"name": "probe", "version": "1.0"},
                },
            }
            response = await http.post(
                "/mcp",
                json=init_request,
                headers={"Accept": "application/json, text/event-stream"},
            )
    assert response.status_code == 200
    assert "mcp-session-id" in response.headers
    assert '"serverInfo"' in response.text
    print("initialize_status:", response.status_code)
    print("session_header:", "mcp-session-id" in response.headers)
    print("server_info_present:", '"serverInfo"' in response.text)

if __name__ == "__main__":
    asyncio.run(main())
```

</details>

---

## 4. Shared state and per-request context across clients

A production server process serves many clients at once. Each `Client(mcp)` connection is an independent session with its own request context, but all of them hit the same server object. Application data that is meant to be shared — notes, orders, tickets — must live in an explicit store that all sessions read and write, not in request-scoped context. FastMCP's `Context` is for per-request work: progress, logging, and request state that should not leak to another call.

`03_sessions_and_clients.py` — focus on two independent clients sharing one server's application store (assumes the tools and `NOTES` from the full script):

```python
async def main() -> None:
    async with Client(mcp) as client_a, Client(mcp) as client_b:
        added_a = (await client_a.call_tool("add_note", {"text": "alpha"})).data
        added_b = (await client_b.call_tool("add_note", {"text": "beta"})).data
        listed_a = (await client_a.call_tool("list_notes", {})).data
        assert added_a == ["alpha"]
        assert added_b == ["alpha", "beta"]
        assert listed_a == ["alpha", "beta"]
```

Expected output (`uv run 03_sessions_and_clients.py`, deterministic, no API key needed, full script below):

```text
client A add: ['alpha']
client B add: ['alpha', 'beta']
client A list: ['alpha', 'beta']
request-scoped draft: draft=hello
draft on next call: draft=None
```

What to notice:

- **Sessions share the server, not their context.** Two separate `Client(mcp)` objects list the same tools. A note added through client A is visible when client B adds and lists; the shared `NOTES` list is application state that belongs to the server process.
- **Request-scoped state is per call.** `draft_preview` stores `"draft"` with `serializable=False`, reads it back in the same call, and returns `"draft=hello"`. The next call, `read_draft`, sees `None`; nothing leaked from the previous request or from the other client.
- **Do not use session context as a database.** `serializable=False` state is only for resources needed during one request (for example a database handle). For state that must survive across calls, use an explicit store or the session-state features covered in [Sessions, state and tasks](/fastmcp/12-sessions-state-and-tasks/). In production, the in-memory `NOTES` list is per worker process: it is lost on restart and not shared across replicas, so back it with a real database or cache.
- **Stateless HTTP scales more simply.** If your tools keep no per-session state, `http_app(stateless_http=True)` avoids sticky-session requirements; if you need session state across HTTP requests, configure a shared store and session idle timeouts deliberately.

<details>
<summary>Full runnable script: <code>03_sessions_and_clients.py</code></summary>

```python
import asyncio

from fastmcp import Client, Context, FastMCP

mcp = FastMCP("session-demo")
NOTES: list[str] = []

@mcp.tool
def add_note(text: str) -> list[str]:
    """Add a note to the shared server store and return all notes."""
    NOTES.append(text)
    return list(NOTES)

@mcp.tool
def list_notes() -> list[str]:
    """Return every note currently held by the server process."""
    return list(NOTES)

@mcp.tool
async def draft_preview(text: str, ctx: Context) -> str:
    """Store a request-scoped draft and read it back within the same call."""
    await ctx.set_state("draft", text, serializable=False)
    return f"draft={await ctx.get_state('draft')}"

@mcp.tool
async def read_draft(ctx: Context) -> str:
    """Return the request-scoped draft, which is empty on a new call."""
    return f"draft={await ctx.get_state('draft')}"

async def main() -> None:
    async with Client(mcp) as client_a, Client(mcp) as client_b:
        tools_a = sorted(tool.name for tool in await client_a.list_tools())
        tools_b = sorted(tool.name for tool in await client_b.list_tools())
        assert tools_a == tools_b

        added_a = (await client_a.call_tool("add_note", {"text": "alpha"})).data
        added_b = (await client_b.call_tool("add_note", {"text": "beta"})).data
        listed_a = (await client_a.call_tool("list_notes", {})).data
        assert added_a == ["alpha"]
        assert added_b == ["alpha", "beta"]
        assert listed_a == ["alpha", "beta"]
        print("client A add:", added_a)
        print("client B add:", added_b)
        print("client A list:", listed_a)

        draft = (await client_a.call_tool("draft_preview", {"text": "hello"})).data
        after = (await client_a.call_tool("read_draft", {})).data
        assert draft == "draft=hello"
        assert after == "draft=None"
        print("request-scoped draft:", draft)
        print("draft on next call:", after)

if __name__ == "__main__":
    asyncio.run(main())
```

</details>

---

## 5. Production readiness: masked errors and health checks

Clients — especially model-driven agents — need failures they can reason about, and operators need failures they can diagnose. FastMCP separates the two with `mask_error_details=True`: unexpected exceptions become a generic tool error on the wire while the traceback stays in server logs, and explicit `ToolError` messages (intended for the caller) pass through unchanged. A small health tool gives MCP-aware monitors a stable readiness check.

`04_production_readiness.py` — focus on a server that masks unexpected exceptions and raises explicit `ToolError` messages (assumes `FastMCP` and `ToolError` are imported):

```python
def build_server() -> FastMCP:
    mcp = FastMCP("inventory", version="1.0.0", mask_error_details=True)

    @mcp.tool
    def reserve(item: str, qty: int) -> dict:
        """Reserve stock for an item; qty must be positive."""
        if qty <= 0:
            raise ToolError("qty must be positive")
        return {"item": item, "qty": qty, "reserved": True}

    return mcp
```

Expected output (`uv run 04_production_readiness.py`, deterministic, no API key needed; stdout only — server-side tracebacks are logged to stderr, full script below):

```text
validation error: qty must be positive
masked internal error: Error calling tool 'crash'
internal detail leaked: False
reserve: {'item': 'bolt', 'qty': 2, 'reserved': True}
health: {'status': 'ok', 'version': '1.0.0', 'tools': 3}
```

What to notice:

- **Unexpected exceptions are masked; `ToolError` is not.** `crash()` raises a `ValueError` mentioning an internal hostname. With `mask_error_details=True`, the client receives only `Error calling tool 'crash'`, and the assert proves the internal detail did not leak. The full traceback is still logged on the server (stderr) for operators.
- **`ToolError` is the client-safe failure channel.** `reserve` raises `ToolError("qty must be positive")` for invalid input; that message is intended for the caller and passes through even with masking. Keep these messages actionable and free of secrets, file paths, SQL or stack details.
- **`raise_on_error=False` returns a result instead of raising.** The script inspects `is_error` and `content[0].text` for both failures, so an agent or caller can recover deterministically. With the default `raise_on_error=True`, FastMCP raises `ToolError` on the client side.
- **Health is an explicit contract.** `health()` returns a stable dictionary with status, version and tool count. Use it for MCP-aware checks; for HTTP load balancers put a separate health route in front of the MCP endpoint, because `GET /mcp` without a session is not a health check.
- **The rest of the production checklist lives outside the tool functions:**

  - **Versions and builds:** pin `fastmcp`, `mcp` and other dependencies in `pyproject.toml`/`uv.lock`; test upgrades in CI before rolling out.
  - **Configuration and secrets:** validate environment settings at startup, keep secrets in a secret manager, never in images, logs or tool error messages; use `mask_error_details=True` on the server (see the [FastMCP error-handling docs](https://gofastmcp.com/docs/servers/resources#error-handling)).
  - **Auth and transport security:** terminate TLS at the proxy or ASGI server, enable FastMCP auth providers and authorization checks, and configure host/origin protection for public hostnames; see [auth and security](/fastmcp/11-auth-and-security/).
  - **Observability:** emit structured logs, metrics and traces through middleware; correlate requests with request IDs and never log credentials or full user payloads; see [middleware, observability and versioning](/fastmcp/10-middleware-observability-versioning/).
  - **Limits and failure handling:** set request body size, timeouts, session idle timeouts, rate limits and retry policies for idempotent work; return clean errors instead of hanging calls.
  - **Health, shutdown and monitoring:** expose readiness/liveness checks, handle graceful shutdown, alert on error rate, latency and active sessions, and run rolling upgrades that add backward-compatible tools before removing old ones.
  - **Packaging and tests:** run a non-root container with locked dependencies; test in-process with the FastMCP `Client` and over HTTP with an ASGI smoke test before release; see [testing MCP servers](/fastmcp/07-testing-mcp-servers/).

<details>
<summary>Full runnable script: <code>04_production_readiness.py</code></summary>

```python
import asyncio

from fastmcp import Client, FastMCP
from fastmcp.exceptions import ToolError

def build_server() -> FastMCP:
    mcp = FastMCP("inventory", version="1.0.0", mask_error_details=True)

    @mcp.tool
    def reserve(item: str, qty: int) -> dict:
        """Reserve stock for an item; qty must be positive."""
        if qty <= 0:
            raise ToolError("qty must be positive")
        return {"item": item, "qty": qty, "reserved": True}

    @mcp.tool
    def crash() -> str:
        """Raise an unexpected error that should not leak internals."""
        raise ValueError("db.internal:5432 connection refused")

    @mcp.tool
    def health() -> dict:
        """Return a stable liveness/readiness payload."""
        return {"status": "ok", "version": "1.0.0", "tools": 3}

    return mcp

async def main() -> None:
    mcp = build_server()
    async with Client(mcp) as client:
        invalid = await client.call_tool("reserve", {"item": "bolt", "qty": 0}, raise_on_error=False)
        broken = await client.call_tool("crash", {}, raise_on_error=False)
        ok = await client.call_tool("reserve", {"item": "bolt", "qty": 2})
        health = (await client.call_tool("health", {})).data

        assert invalid.is_error and invalid.content[0].text == "qty must be positive"
        assert broken.is_error and broken.content[0].text == "Error calling tool 'crash'"
        assert "db.internal" not in broken.content[0].text
        assert ok.data == {"item": "bolt", "qty": 2, "reserved": True}
        assert health == {"status": "ok", "version": "1.0.0", "tools": 3}

        print("validation error:", invalid.content[0].text)
        print("masked internal error:", broken.content[0].text)
        print("internal detail leaked:", "db.internal" in broken.content[0].text)
        print("reserve:", ok.data)
        print("health:", health)

if __name__ == "__main__":
    asyncio.run(main())
```

</details>

---

## 6. What to take away

- **Read configuration once at startup and inject it into a server factory** — `from_env()` plus `build_server(config)` keeps tests and production on the same wiring.
- **`mcp.http_app()` gives you a Starlette ASGI app** at `/mcp`; run its lifespan, test it in process when you can, and deploy it behind a real ASGI server and reverse proxy when you cannot.
- **Sessions are not storage.** Multiple clients share the server's application store, request-scoped state stays in one call, and production data belongs in an explicit shared store that survives restarts and multiple workers.
- **Mask unexpected errors, keep `ToolError` messages client-safe, and add an explicit health check**; logs on stderr are for operators, not for the model.
- **Production is a checklist:** pinned versions, env-based config, auth, structured observability, limits, health checks, isolated dependencies, containers, monitoring and backward-compatible client rollout.

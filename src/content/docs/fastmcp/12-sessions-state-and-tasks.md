---
title: "FastMCP: Sessions, state and tasks"
description: "Understand request-scoped context state, durable session state with SessionProvider and SessionId, shared application stores, and runnable FastMCP background tasks"
date: 2026-12-29
sidebar:
  order: 13
---

# FastMCP: Sessions, state and tasks

> **Audience:** Anyone building a FastMCP server that must remember something between tool calls, isolate callers from each other, or reason about long-running work without mixing up state.

Part of the [FastMCP course](/fastmcp/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output shown above it.

FastMCP 4's default client negotiates the modern MCP protocol (`2026-07-28`), where every request stands alone and in-memory connection state disappears when the call returns. Remembering anything across calls is therefore an explicit choice: request-scoped context state for one call, server-side session state keyed to a session ID or authenticated user for cross-call state, or an application store for data shared by everyone. This tutorial verifies each option with a real server and client running as separate local HTTP processes, including runnable background tasks from the `fastmcp[tasks]` extension, then explains per-user sessions and storage backends.

---

## Table of Contents

1. [Setup](#1-setup)
2. [Context state is request-scoped](#2-context-state-is-request-scoped)
3. [Durable session state with SessionProvider](#3-durable-session-state-with-sessionprovider)
4. [Session state vs an application-wide store](#4-session-state-vs-an-application-wide-store)
5. [Per-user sessions and storage backends](#5-per-user-sessions-and-storage-backends)
6. [Task-enabled tools](#6-task-enabled-tools)
7. [Task handles and status](#7-task-handles-and-status)
8. [Cancelling a task](#8-cancelling-a-task)
9. [Tasks in production](#9-tasks-in-production)
10. [What to take away](#10-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.11 or newer (`fastmcp==4.2.12` requires Python 3.11+)
- [uv](https://docs.astral.sh/uv/)
- **No API key and no `.env` file.** Every runnable lesson runs a separate server and client over local HTTP; background-task lessons use the `fastmcp[tasks]` extra.

### Install dependencies

```bash
uv init fastmcp-sessions-demo
cd fastmcp-sessions-demo
uv add fastmcp "fastmcp[tasks]"
```

The lessons were verified with `fastmcp==4.2.12` and `mcp==2.4.1`.

Each lesson has two files in the same demo project: `NN_topic_server.py` and `NN_topic_client.py`. The server reads `PORT` (default `8000`) and binds `127.0.0.1`; the client reads `MCP_URL` (default `http://127.0.0.1:<PORT>/mcp`). Run the server in terminal 1 and the client in terminal 2, as shown in each expected-output caption. A real MCP server and client are separate processes and usually separate projects; the two files share one `uv` project here for convenience, while production can package and deploy the server independently (stdio executable or HTTP service) from any client repository.

:::caution
FastMCP's default session state store is in memory and process-local: state is lost when the server restarts and is not shared between replicas unless you configure a shared store. On an unauthenticated server, a `SessionId` is a bearer handle — anyone holding the ID can read and write that session. Do not treat unauthenticated session state as a boundary between tenants; use authentication with per-user sessions instead (see [Auth and security](/fastmcp/11-auth-and-security/)).
:::

:::note
Expected outputs below were captured by running each server script in one process and its client script in another over real HTTP, and show deterministic client stdout. Server startup and request logs are omitted, and random session IDs and task IDs are never printed. Focus snippets assume the imports, server definitions and client helpers from the full scripts in the same section. FastMCP 4's `Client` negotiates protocol `2026-07-28` by default, so context state is scoped to one request; the first lesson demonstrates that behavior and the second shows the durable session API. The task lessons require the `fastmcp[tasks]` extra and use a deterministic short sleep so scripts exit quickly; task IDs are random and are never printed.
:::

---

## 2. Context state is request-scoped

FastMCP injects a `Context` when a tool declares a `ctx: Context` parameter. `await ctx.set_state(key, value)` and `await ctx.get_state(key)` read and write state for the current MCP request. On FastMCP 4's default modern connection, each request is a new connection and a new `session_id`, so **two calls from the same `Client` do not share `ctx` state**: the first call writes `count=1`, and the second call starts again from nothing and also returns `1`. That is the intended model — use `ctx` state for values a middleware or helper sets and a handler reads within the same request, not for cross-call memory.

Values are JSON-serializable by default (`dict`, `list`, `str`, `int`, and so on). For a non-serializable object such as a client or connection handle, pass `serializable=False`; those values go into a request-scoped dictionary and are available only for the current MCP request. Older handshake-era connections (a `Client` created with `mode="legacy"`) do persist `ctx` state across calls, but modern clients do not, so do not build cross-call behavior on it. For durable state, continue to lesson 3. See [Session state](https://gofastmcp.com/docs/servers/sessions) and [Context state](https://gofastmcp.com/docs/python-sdk/fastmcp-server-context).

The server below registers both tools; the client calls them over HTTP while the server process keeps running.

`01_context_state_server.py` — focus on reading and writing request-scoped context state inside one tool call (assumes `mcp` and `Context` from the full server script):

```python
@mcp.tool
async def bump(ctx: Context) -> int:
    """Increment a counter stored in request-scoped context state."""
    count = (await ctx.get_state("count")) or 0
    count += 1
    await ctx.set_state("count", count)
    return count
```

Expected output (terminal 1: `uv run 01_context_state_server.py`; terminal 2: `uv run 01_context_state_client.py` — full scripts below; server logs are omitted):

```text
first bump: 1
second bump: 1
same-call object: object
```

What to notice:

- **Two calls from one HTTP `Client` both return `1`.** Each request starts with fresh context state on the default modern protocol; the client staying connected does not make `ctx` state persistent.
- **`set_state` and `get_state` do work within a request.** `bump` increments and returns `1` during its call, and `scratch` stores and reads a non-serializable `object()` inside its own call using `serializable=False`.
- **Request-scoped non-serializable state is not a cache.** A value stored with `serializable=False` is gone after the tool returns; JSON-compatible values stored normally also live only with the request on modern connections.
- **Request state and session state solve different problems.** Use `ctx` state for middleware-to-handler handoff inside one call, covered in [Context and interactions](/fastmcp/05-context-and-interactions/) and [Middleware, observability and versioning](/fastmcp/10-middleware-observability-versioning/); use `SessionId` or `UserSession` for values that must survive to the next call.

<details>
<summary>Full runnable script: <code>01_context_state_server.py</code></summary>

```python
import os

from fastmcp import Context, FastMCP

mcp = FastMCP("context-state-demo")


@mcp.tool
async def bump(ctx: Context) -> int:
    """Increment a counter stored in request-scoped context state."""
    count = (await ctx.get_state("count")) or 0
    count += 1
    await ctx.set_state("count", count)
    return count


@mcp.tool
async def scratch(ctx: Context) -> str:
    """Store a non-serializable object for the current request only."""
    await ctx.set_state("handle", object(), serializable=False)
    handle = await ctx.get_state("handle")
    return f"same-call object: {type(handle).__name__}"


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "8000"))
    mcp.run(transport="http", host="127.0.0.1", port=port, show_banner=False)
```

</details>

<details>
<summary>Full runnable script: <code>01_context_state_client.py</code></summary>

```python
import asyncio
import os

from fastmcp import Client


async def main() -> None:
    url = os.environ.get("MCP_URL", f"http://127.0.0.1:{os.environ.get('PORT', '8000')}/mcp")
    async with Client(url) as client:
        first = (await client.call_tool("bump", {})).data
        second = (await client.call_tool("bump", {})).data
        scratch_result = (await client.call_tool("scratch", {})).data

    print("first bump:", first)
    print("second bump:", second)
    print(scratch_result)
    assert (first, second) == (1, 1)  # each request starts fresh
    assert scratch_result == "same-call object: object"


if __name__ == "__main__":
    asyncio.run(main())
```

</details>

---

## 3. Durable session state with SessionProvider

For state that must survive across tool calls, FastMCP 4 provides **session state**: a server-side bucket of JSON values addressed by a session ID. Add `SessionProvider()` to the server so it contributes two lifecycle tools, `create_session` (mints an unguessable UUID4 and records it) and `end_session` (invalidates the ID and deletes its state). Declare a tool parameter as `session_id: SessionId`; FastMCP fills in its schema description and passes the caller's ID through. Inside the tool, `await get_session(session_id)` returns a `Session` object with async `get(key, default=None)`, `set(key, value)`, `delete(key)` and `clear()` methods, plus `session.id`.

The ID is real and owned: passing an ID that was never created, or one that has ended, raises `Invalid or unknown session` rather than quietly starting a fresh bucket. `session.clear()` empties a session while keeping its ID valid; `end_session` retires the ID entirely. The bucket is stored in the server's `session_state_store` (in memory by default), so values must be JSON-serializable. On an unauthenticated server every caller shares one anonymous namespace, which makes the ID a bearer capability — fine for a single trusted client, not a multi-tenant boundary. Under authentication the principal is part of the storage key, as section 5 explains; see [Auth and security](/fastmcp/11-auth-and-security/) for the token side.

`02_session_state_server.py` — focus on adding a provider and reading or writing a session bucket resolved from the caller's `session_id` (assumes `mcp`, `SessionId`, `get_session` from the full server script):

```python
mcp.add_provider(SessionProvider())


@mcp.tool
async def add_to_cart(item: str, session_id: SessionId) -> int:
    """Add an item to the cart for this session id and return the cart size."""
    session = await get_session(session_id)
    cart = await session.get("cart", default=[])
    cart.append(item)
    await session.set("cart", cart)
    return len(cart)
```

Expected output (terminal 1: `uv run 02_session_state_server.py`; terminal 2: `uv run 02_session_state_client.py` — full scripts below; session IDs are random and not printed):

```text
tools: ['add_to_cart', 'cart_size', 'create_session', 'end_session']
ids differ: True
A adds: 1 2 size: 2
B adds: 1 size: 1
end A: session ended
A after end: Invalid or unknown session.
```

What to notice:

- **Session state persists across calls when the same ID is passed.** Session A adds `apple` then `pear` over separate HTTP requests and its size is `2`; each request reaches the same server process and store.
- **Different session IDs are isolated buckets.** Session B adds only `plum` and reports size `1`, even though A has two items. `create_session` returned two different IDs, and the script never prints the random values.
- **Ending a session makes its ID stop resolving.** After `end_session` on A, the next `cart_size` call raises `Invalid or unknown session.`; the tool never runs on a vanished bucket.
- **`SessionProvider` is what makes IDs mintable.** Without it there are no `create_session` or `end_session` tools, so IDs cannot be created and `get_session` rejects calls. Use `session.clear()` when you want to reset contents but keep the session usable.

<details>
<summary>Full runnable script: <code>02_session_state_server.py</code></summary>

```python
import os

from fastmcp import FastMCP
from fastmcp.server.dependencies import get_session
from fastmcp.server.sessions import SessionId, SessionProvider

mcp = FastMCP("session-cart")
mcp.add_provider(SessionProvider())


@mcp.tool
async def add_to_cart(item: str, session_id: SessionId) -> int:
    """Add an item to the cart for this session id and return the cart size."""
    session = await get_session(session_id)
    cart = await session.get("cart", default=[])
    cart.append(item)
    await session.set("cart", cart)
    return len(cart)


@mcp.tool
async def cart_size(session_id: SessionId) -> int:
    """Return how many items are in the cart for this session id."""
    session = await get_session(session_id)
    return len(await session.get("cart", default=[]))


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "8000"))
    mcp.run(transport="http", host="127.0.0.1", port=port, show_banner=False)
```

</details>

<details>
<summary>Full runnable script: <code>02_session_state_client.py</code></summary>

```python
import asyncio
import os

from fastmcp import Client
from fastmcp.exceptions import ToolError


async def main() -> None:
    url = os.environ.get("MCP_URL", f"http://127.0.0.1:{os.environ.get('PORT', '8000')}/mcp")
    async with Client(url) as client:
        names = sorted(tool.name for tool in await client.list_tools())
        id_a = (await client.call_tool("create_session", {})).data
        id_b = (await client.call_tool("create_session", {})).data
        a1 = (await client.call_tool("add_to_cart", {"item": "apple", "session_id": id_a})).data
        a2 = (await client.call_tool("add_to_cart", {"item": "pear", "session_id": id_a})).data
        b1 = (await client.call_tool("add_to_cart", {"item": "plum", "session_id": id_b})).data
        a_size = (await client.call_tool("cart_size", {"session_id": id_a})).data
        b_size = (await client.call_tool("cart_size", {"session_id": id_b})).data
        ended = (await client.call_tool("end_session", {"session_id": id_a})).data
        try:
            await client.call_tool("cart_size", {"session_id": id_a})
            after_end = "resolved"
        except ToolError as exc:
            after_end = str(exc)

    print("tools:", names)
    print("ids differ:", id_a != id_b)
    print("A adds:", a1, a2, "size:", a_size)
    print("B adds:", b1, "size:", b_size)
    print("end A:", ended)
    print("A after end:", after_end)
    assert id_a != id_b
    assert (a1, a2, a_size) == (1, 2, 2)
    assert (b1, b_size) == (1, 1)
    assert ended == "session ended"
    assert after_end == "Invalid or unknown session."


if __name__ == "__main__":
    asyncio.run(main())
```

</details>

---

## 4. Session state vs an application-wide store

Session state is deliberately per session ID. Some data should instead be shared by every caller: a global rate counter, a feature flag cache, a job queue or a shared inventory. In Python, a module-level dictionary is the simplest application-wide store — every request handled by that server process sees it. The example increments both a per-session cart and a module-level `ACTIVITY["adds"]` counter, then opens a second HTTP `Client` for session B while keeping session A's client alive; every request reaches the same running server process.

The contrast is the lesson: session state follows the session ID, while application memory follows the server process. That module-level dictionary is honest but limited — it is not durable, resets on restart and is not shared between multiple workers or replicas. For real cross-replica application data, use a database, cache or queue; for cross-replica session state, configure FastMCP's `session_state_store` (section 5). Also note that in this unauthenticated demo both anonymous clients share one namespace; with authentication, session state is walled off per principal while a module-level store would still be visible to everyone.

`03_shared_vs_session_server.py` — focus on mixing a module-level application counter with session-scoped cart state (assumes `mcp`, `SessionId`, `get_session` and `ACTIVITY` from the full server script):

```python
ACTIVITY = {"adds": 0}


@mcp.tool
async def add_item(item: str, session_id: SessionId) -> str:
    """Add to one session's cart and increment the shared application counter."""
    session = await get_session(session_id)
    cart = await session.get("cart", default=[])
    cart.append(item)
    await session.set("cart", cart)
    ACTIVITY["adds"] += 1
    return f"session_items={len(cart)} shared_adds={ACTIVITY['adds']}"
```

Expected output (terminal 1: `uv run 03_shared_vs_session_server.py`; terminal 2: `uv run 03_shared_vs_session_client.py` — full scripts below; session IDs are random and not printed):

```text
A add: session_items=1 shared_adds=1
B add: session_items=1 shared_adds=2
A view: session_items=1 shared_adds=2
B view: session_items=1 shared_adds=2
```

What to notice:

- **The shared counter increments across different session IDs and clients.** Session A adds first (`shared_adds=1`), session B adds second (`shared_adds=2`), yet each session's own `session_items` stays `1`.
- **A's later snapshot still sees its own cart size of `1`.** Session state stays isolated per ID while the module-level counter is visible to both clients.
- **Application memory is process-local.** `ACTIVITY` is a plain Python dict: restart the server and it resets; run two workers and they each have their own copy. Do not mistake it for a durable shared store.
- **Choose the scope explicitly.** If every caller should see a value, put it in a real shared service or database (and scope it per tenant under auth); if it belongs to one conversation or customer, keep it in session state with `SessionId` or `UserSession`.

<details>
<summary>Full runnable script: <code>03_shared_vs_session_server.py</code></summary>

```python
import os

from fastmcp import FastMCP
from fastmcp.server.dependencies import get_session
from fastmcp.server.sessions import SessionId, SessionProvider

# Application-wide process memory: shared by every caller and lost on restart.
ACTIVITY = {"adds": 0}

mcp = FastMCP("state-compare")
mcp.add_provider(SessionProvider())


@mcp.tool
async def add_item(item: str, session_id: SessionId) -> str:
    """Add to one session's cart and increment the shared application counter."""
    session = await get_session(session_id)
    cart = await session.get("cart", default=[])
    cart.append(item)
    await session.set("cart", cart)
    ACTIVITY["adds"] += 1
    return f"session_items={len(cart)} shared_adds={ACTIVITY['adds']}"


@mcp.tool
async def snapshot(session_id: SessionId) -> str:
    """Report one session's cart size next to the shared application counter."""
    session = await get_session(session_id)
    cart = await session.get("cart", default=[])
    return f"session_items={len(cart)} shared_adds={ACTIVITY['adds']}"


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "8000"))
    mcp.run(transport="http", host="127.0.0.1", port=port, show_banner=False)
```

</details>

<details>
<summary>Full runnable script: <code>03_shared_vs_session_client.py</code></summary>

```python
import asyncio
import os

from fastmcp import Client


async def main() -> None:
    url = os.environ.get("MCP_URL", f"http://127.0.0.1:{os.environ.get('PORT', '8000')}/mcp")
    async with Client(url) as client_a:
        session_a = (await client_a.call_tool("create_session", {})).data
        a_add = (await client_a.call_tool("add_item", {"item": "apple", "session_id": session_a})).data
        async with Client(url) as client_b:
            session_b = (await client_b.call_tool("create_session", {})).data
            b_add = (await client_b.call_tool("add_item", {"item": "pear", "session_id": session_b})).data
            b_view = (await client_b.call_tool("snapshot", {"session_id": session_b})).data
        a_view = (await client_a.call_tool("snapshot", {"session_id": session_a})).data

    print("A add:", a_add)
    print("B add:", b_add)
    print("A view:", a_view)
    print("B view:", b_view)
    assert a_add == "session_items=1 shared_adds=1"
    assert b_add == "session_items=1 shared_adds=2"
    assert a_view == "session_items=1 shared_adds=2"
    assert b_view == "session_items=1 shared_adds=2"


if __name__ == "__main__":
    asyncio.run(main())
```

</details>

---

## 5. Per-user sessions and storage backends

The `SessionId` pattern is for when the caller must choose among several buckets. When every authenticated user simply gets one bucket, declare a `session: UserSession` parameter from `fastmcp.server.sessions`. FastMCP injects it like `Context`: it never appears in the tool schema, the caller passes nothing, and the bucket is selected from the validated token's principal (client ID, issuer and subject; a token without a subject is keyed to the token's digest instead). `UserSession` requires authentication — on an unauthenticated request it raises an error rather than guessing a bucket — and the injected value is the same `Session` object with async `get`/`set`/`delete`/`clear`. Use `UserSession` when one user has one state bucket, and `SessionId` + `SessionProvider` when one user needs many independent sessions. Under auth, FastMCP keys state by `(principal, session_id)`, so a handle copied from another user resolves to nothing.

| State mechanism | Scope | Survives across calls | Isolation | Auth required |
| --- | --- | --- | --- | --- |
| `ctx.set_state` / `get_state` | One MCP request | No on default `2026-07-28` connections (yes on legacy connections) | Request | No |
| `SessionId` + `SessionProvider` | One session ID | Yes, in `session_state_store` | Session ID; principal when authenticated | No (single-tenant only) |
| `UserSession` injection | One bucket per user | Yes, in `session_state_store` | Authenticated principal | Yes |
| Module-level dict / external store | Server process or external service | Process lifetime (dict) or store-defined | Whatever your code enforces | No (not tenant-safe by itself) |

Session state lives in the server's storage backend: the `session_state_store` argument of `FastMCP` accepts a shared key-value store such as a Redis store when several server replicas must see the same sessions. The default is in-memory and process-local. FastMCP writes session state without a TTL of its own, so retention is whatever the store applies; wrap the store with a TTL-clamp wrapper if sessions should expire after a default idle time, and call `end_session` when a session should disappear immediately. `ctx.set_state()` values, by contrast, carry a one-day TTL. See [Session state](https://gofastmcp.com/docs/servers/sessions) and [Storage backends](https://gofastmcp.com/docs/servers/storage-backends).

---

## 6. Task-enabled tools

FastMCP 4.2.12 implements the MCP background tasks extension (`io.modelcontextprotocol/tasks`, SEP-2663) through the optional `fastmcp-tasks` package, installed with the extra `fastmcp[tasks]`. Register `TasksExtension()` on the server with `add_extension`, then mark an async tool with `task=True`. `task=True` marks the tool as capable of background execution; the extension does the work. In FastMCP 4, `task=` is a tool-only keyword and must be used on async functions.

On the client side, importing `fastmcp_tasks` in the client process enables task support for FastMCP's `Client`. Once enabled, an ordinary `call_tool` over HTTP transparently handles a tasked call: the server runs the work in the background while the client polls and returns the same result a synchronous call would have produced. Tasks are negotiated only over the modern `2026-07-28` protocol; a `mode="legacy"` client never triggers background execution.

The server registers the extension and the tasked tool; the client only needs to enable tasks and connect to the URL.

`04_task_tool_server.py` — focus on registering the tasks extension and marking a tool with `task=True` (assumes `mcp` and `TasksExtension` imports from the full server script):

```python
mcp = FastMCP("background-demo")
mcp.add_extension(TasksExtension())


@mcp.tool(task=True)
async def slow_sum(limit: int) -> str:
    """Sum 1..limit in the background."""
    await asyncio.sleep(0.05)
    return f"sum={sum(range(1, limit + 1))}"
```

Expected output (terminal 1: `uv run 04_task_tool_server.py`; terminal 2: `uv run 04_task_tool_client.py` — full scripts below; no API key needed, deterministic, task IDs are random and not printed):

```text
result: sum=10
```

What to notice:

- **The extension must be registered.** `mcp.add_extension(TasksExtension())` supplies the task worker; a `task=True` tool on a server without the extension fails at startup.
- **The tool must be `async def`.** FastMCP rejects `task=True` on a synchronous function at registration time.
- **`call_tool` hides the polling.** Because the client imports `fastmcp_tasks`, `Client` advertises task support over HTTP, the server accepts the call as a task, and `call_tool` polls until the result is ready — the caller sees the same `result.data` as a synchronous call.
- **The default backend is in-memory and single-process.** `TasksExtension()` uses an in-memory backend by default; durable work across restarts or multiple workers needs a Redis/Valkey-backed configuration, covered in section 9.

<details>
<summary>Full runnable script: <code>04_task_tool_server.py</code></summary>

```python
import asyncio
import os

from fastmcp import FastMCP
from fastmcp_tasks import TasksExtension

mcp = FastMCP("background-demo")
mcp.add_extension(TasksExtension())


@mcp.tool(task=True)
async def slow_sum(limit: int) -> str:
    """Sum 1..limit in the background."""
    await asyncio.sleep(0.05)
    return f"sum={sum(range(1, limit + 1))}"


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "8000"))
    mcp.run(transport="http", host="127.0.0.1", port=port, show_banner=False)
```

</details>

<details>
<summary>Full runnable script: <code>04_task_tool_client.py</code></summary>

```python
import asyncio
import os

import fastmcp_tasks  # importing fastmcp_tasks enables task support in Client
from fastmcp import Client


async def main() -> None:
    url = os.environ.get("MCP_URL", f"http://127.0.0.1:{os.environ.get('PORT', '8000')}/mcp")
    async with Client(url) as client:
        result = await client.call_tool("slow_sum", {"limit": 4})

    print("result:", result.data)
    assert result.data == "sum=10"


if __name__ == "__main__":
    asyncio.run(main())
```

</details>

---

## 7. Task handles and status

When you need to return immediately, keep working, or inspect progress, call the tool with `call_tool_task(client, ...)` from `fastmcp_tasks`. It returns a `ToolTask` handle as soon as the server accepts the task. The handle exposes `task_id`, `status()`, `wait()`, `result()`, and `cancel()`. The client script starts a task over HTTP, checks its status, then waits for the final result.

`05_task_handle_client.py` — focus on getting a task handle and retrieving its result (assumes `os`, `Client`, and `call_tool_task` imports from the full client script):

```python
async def main() -> None:
    url = os.environ.get("MCP_URL", f"http://127.0.0.1:{os.environ.get('PORT', '8000')}/mcp")
    async with Client(url) as client:
        task = await call_tool_task(client, "slow_add", {"a": 2, "b": 3})
        status = await task.status()
        final = await task.result()
    print("accepted:", bool(task.task_id))
    print("status reasonable:", status.status in {"working", "completed"})
    print("result:", final.data)
```

Expected output (terminal 1: `uv run 05_task_handle_server.py`; terminal 2: `uv run 05_task_handle_client.py` — full scripts below; no API key needed, deterministic, task IDs are random and not printed):

```text
accepted: True
status reasonable: True
result: 5
```

What to notice:

- **`call_tool_task` returns immediately** with a handle instead of polling to completion like `call_tool`.
- **`status()` reads the current task state** — `working`, `completed`, `failed`, `cancelled`, or `input_required` — while `wait()` polls until a requested/terminal state.
- **`result()` drives the task to completion** and returns the same parsed `CallToolResult` shape; awaiting the handle (`await task`) is shorthand for `await task.result()`.
- **Task IDs are server-generated** and random, so print only stable booleans or counts around them.

<details>
<summary>Full runnable script: <code>05_task_handle_server.py</code></summary>

```python
import asyncio
import os

from fastmcp import FastMCP
from fastmcp_tasks import TasksExtension

mcp = FastMCP("jobs-handle-demo")
mcp.add_extension(TasksExtension())


@mcp.tool(task=True)
async def slow_add(a: int, b: int) -> int:
    """Add two numbers after a short delay in the background."""
    await asyncio.sleep(0.2)
    return a + b


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "8000"))
    mcp.run(transport="http", host="127.0.0.1", port=port, show_banner=False)
```

</details>

<details>
<summary>Full runnable script: <code>05_task_handle_client.py</code></summary>

```python
import asyncio
import os

from fastmcp import Client
from fastmcp_tasks import call_tool_task


async def main() -> None:
    url = os.environ.get("MCP_URL", f"http://127.0.0.1:{os.environ.get('PORT', '8000')}/mcp")
    async with Client(url) as client:
        task = await call_tool_task(client, "slow_add", {"a": 2, "b": 3})
        status = await task.status()
        final = await task.result()

    print("accepted:", bool(task.task_id))
    print("status reasonable:", status.status in {"working", "completed"})
    print("result:", final.data)
    assert task.task_id
    assert status.status in {"working", "completed"}
    assert final.data == 5


if __name__ == "__main__":
    asyncio.run(main())
```

</details>

---

## 8. Cancelling a task

`await task.cancel()` requests cooperative cancellation of a background task. `task.wait()` returns the terminal `cancelled` status once the worker stops, and `task.result()` raises `ToolError` when the task was cancelled (or fails). This is useful when a user closes a request or a job is no longer needed.

`06_task_cancel_client.py` — focus on cancelling a task and handling the terminal result (assumes `asyncio`, `os`, `Client`, `ToolError`, and `call_tool_task` from the full client script):

```python
async def main() -> None:
    url = os.environ.get("MCP_URL", f"http://127.0.0.1:{os.environ.get('PORT', '8000')}/mcp")
    async with Client(url) as client:
        task = await call_tool_task(client, "wait_for", {"seconds": 5})
        await asyncio.sleep(0.05)
        await task.cancel()
        status = await task.wait(timeout=2)
    print("cancelled status:", status.status)
```

Expected output (terminal 1: `uv run 06_task_cancel_server.py`; terminal 2: `uv run 06_task_cancel_client.py` — full scripts below; no API key needed, deterministic, task IDs are random and not printed):

```text
cancelled status: cancelled
result raised ToolError: True
```

What to notice:

- **Cancellation is cooperative.** The client sends `tasks/cancel` over HTTP; the worker stops at a cancellation point such as `asyncio.sleep()`, so design long-running tools to be cancellation-safe and idempotent.
- **The terminal status is `cancelled`.** `wait()` returns the task status object; `result()` then raises `ToolError` because the task did not complete.
- **Do not print raw task IDs or error messages containing them.** The random task ID is not useful in expected output; assert stable booleans instead.

<details>
<summary>Full runnable script: <code>06_task_cancel_server.py</code></summary>

```python
import asyncio
import os

from fastmcp import FastMCP
from fastmcp_tasks import TasksExtension

mcp = FastMCP("jobs-cancel-demo")
mcp.add_extension(TasksExtension())


@mcp.tool(task=True)
async def wait_for(seconds: float) -> str:
    """Wait for a number of seconds in the background."""
    await asyncio.sleep(seconds)
    return "done"


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "8000"))
    mcp.run(transport="http", host="127.0.0.1", port=port, show_banner=False)
```

</details>

<details>
<summary>Full runnable script: <code>06_task_cancel_client.py</code></summary>

```python
import asyncio
import os

from fastmcp import Client
from fastmcp.exceptions import ToolError
from fastmcp_tasks import call_tool_task


async def main() -> None:
    url = os.environ.get("MCP_URL", f"http://127.0.0.1:{os.environ.get('PORT', '8000')}/mcp")
    async with Client(url) as client:
        task = await call_tool_task(client, "wait_for", {"seconds": 5})
        await asyncio.sleep(0.05)
        await task.cancel()
        status = await task.wait(timeout=2)
        try:
            await task.result()
            raised = False
        except ToolError:
            raised = True

    print("cancelled status:", status.status)
    print("result raised ToolError:", raised)
    assert status.status == "cancelled"
    assert raised is True


if __name__ == "__main__":
    asyncio.run(main())
```

</details>

---

## 9. Tasks in production

Background tasks behave like any queue-backed job. The default `TasksExtension()` backend is in-memory and single-process, so results and running work disappear when the server restarts. For durable work that survives restarts or runs across multiple workers, configure `TasksExtension` with a Redis or Valkey backend. See [Background Tasks](https://gofastmcp.com/docs/servers/tasks), [Client tasks](https://gofastmcp.com/docs/clients/tasks), and the task version in the FastMCP docs.

Operational rules that matter in day-to-day agent systems:

- **Make work idempotent.** A client may retry or reconnect after a timeout; duplicate submissions should not duplicate side effects.
- **Bound timeouts and retries.** Give tasks explicit deadlines and avoid infinite retry loops; `wait(timeout=...)` stops waiting but does not cancel the server-side task.
- **Propagate identity and authorization into workers.** Task execution happens outside the original request lifecycle; do not assume request-scoped context is available unless you pass it explicitly. Session helpers such as `get_session` work in task workers.
- **Store results durably for long-lived clients.** In-memory results are fine for demos; use a persistent task backend if clients can reconnect after a restart.
- **Exercise both paths.** Test synchronous fallback (legacy clients or `task=False`) and the tasked path, including cancellation and failures.
- **Protect destructive tasks.** Approval gates and authorization still belong around the tool; `task=True` changes timing, not trust.

---

## 10. What to take away

- **Modern MCP requests are stateless.** On FastMCP 4's default `2026-07-28` connections, `ctx.set_state` lives for one request; two calls from the same HTTP `Client` do not share it. Use `serializable=False` only for non-serializable objects needed during that one request.
- **Use `SessionId` + `SessionProvider` for cross-call state.** `create_session` mints an owned ID, `get_session(id)` returns the session bucket, tools pass the ID back, and `end_session` retires it; `session.clear()` resets contents without ending the ID.
- **Keep per-session state separate from application state.** Session state is isolated per ID (and per authenticated principal); a module-level dict is shared process memory that resets on restart and is not multi-worker safe.
- **`UserSession` gives one bucket per authenticated user** and requires auth; production session state can use a shared `session_state_store`, while the default in-memory store is process-local and loses state on restart.
- **Background tasks are an optional extension in FastMCP 4.** Install `fastmcp[tasks]`, register `TasksExtension`, and mark async tools with `task=True`. `client.call_tool` transparently polls; `call_tool_task` returns a `ToolTask` handle with `status()`, `wait()`, `result()`, and `cancel()`. The default backend is in-memory and single-process.
- **Continue with** [Context and interactions](/fastmcp/05-context-and-interactions/) for request-scoped features, [Clients and transports](/fastmcp/06-clients-and-transports/) for connection modes, and [Auth and security](/fastmcp/11-auth-and-security/) for isolating sessions by authenticated user.

---
title: "FastMCP: Middleware, observability and versioning"
description: "Add cross-cutting FastMCP middleware, capture progress and client logs, control visible tools with tags, and serve versioned tools without breaking clients"
date: 2026-12-29
sidebar:
  order: 11
---

# FastMCP: Middleware, observability and versioning

> **Audience:** Anyone taking a FastMCP server toward production who needs cross-cutting middleware, observable tool calls, feature flags and safe API evolution.

Part of the [FastMCP course](/fastmcp/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output shown above it.

Once a server is used by more than one caller, the concerns move outward from individual tools: middleware that wraps every request, progress and logs that tell a client what a tool is doing, visibility controls that decide which tools a caller sees, and versioning so a tool can change without breaking existing clients. Each lesson below runs in-process with a deterministic client and needs no API key.

---

## Table of Contents

1. [Setup](#1-setup)
2. [Custom middleware](#2-custom-middleware)
3. [Observability with progress and client logs](#3-observability-with-progress-and-client-logs)
4. [Visibility with tags](#4-visibility-with-tags)
5. [Versioning tools](#5-versioning-tools)
6. [What to take away](#6-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.11 or newer (`fastmcp==4.2.12` requires Python 3.11+)
- [uv](https://docs.astral.sh/uv/)
- No API key and no `.env` file — all lessons use in-process FastMCP servers and clients

### Install dependencies

```bash
uv init fastmcp-middleware-demo
cd fastmcp-middleware-demo
uv add fastmcp
```

:::caution
No `.env` file or API key is needed here. If you later add telemetry exporters or auth middleware, keep their endpoints and credentials in environment variables and never commit a real `.env`.
:::

:::note
The expected outputs below were captured from actual runs of the full scripts and are deterministic: the scripts assert hook order, message text, visible tool names, version metadata and results. Focus snippets assume the imports, `mcp` server and helpers defined in the full script for their section. Run the scripts with `fastmcp==4.2.12` and `mcp==2.4.1`. MCP SDK v2 emits a benign `MCPDeprecationWarning` on stderr when `ctx.info` is called because the logging capability declaration is deprecated as of 2026-07-28 (SEP-2577); the message still reaches the client and it is not part of the stdout shown below. OpenTelemetry is not required for any lesson.
:::

---

## 2. Custom middleware

Middleware wraps every MCP message a server handles. Subclass `Middleware` and override the hooks you need: `on_message` sees all traffic, `on_request` sees requests, and `on_call_tool` sees tool calls with `context.message.name` and `context.message.arguments`. Hooks run from general to specific on the way in — `on_message` → `on_request` → `on_call_tool` — and unwind in reverse on the way out. Register middleware with `mcp.add_middleware(...)`; the first middleware added runs first inbound and last outbound. Calling `await call_next(context)` continues the chain, and skipping it short-circuits the request.

FastMCP ships ready-made middleware in `fastmcp.server.middleware.*` for common cross-cutting needs:

| Middleware | Module | What it does |
| --- | --- | --- |
| `TimingMiddleware`, `DetailedTimingMiddleware` | `timing` | Log request or per-operation durations |
| `LoggingMiddleware` | `logging` | Log request/response starts, successes and errors, optionally with payload sizes |
| `ErrorHandlingMiddleware` | `error_handling` | Catch and transform errors with consistent logging |
| `RateLimitingMiddleware` | `rate_limiting` | Limit requests per second per client or globally |
| `ResponseCachingMiddleware` | `caching` | Cache list and read/call responses with TTL settings |
| `ResponseLimitingMiddleware` | `response_limiting` | Truncate oversized tool responses with a suffix and optional tool filter |

For this lesson a small custom middleware records the hook order around one tool call. Because the FastMCP client may also issue `tools/list` on the same connection (for example while validating results), the middleware records only `tools/call` messages, which keeps the trace focused and the output stable.

`01_audit_middleware.py` — focus on the two hooks recording before/after order around one tool call (assumes `self.events`, `mcp` and `Client` from the full script):

```python
class AuditMiddleware(Middleware):
    async def on_message(self, context, call_next):
        if context.method != "tools/call":
            return await call_next(context)
        self.events.append(f"message:{context.method}:before")
        result = await call_next(context)
        self.events.append(f"message:{context.method}:after")
        return result

    async def on_call_tool(self, context, call_next):
        self.events.append(f"tool:{context.message.name}:before")
        result = await call_next(context)
        self.events.append(f"tool:{context.message.name}:after")
        return result
```

Expected output (`uv run 01_audit_middleware.py`, full script below):

```text
result: 5
message:tools/call:before
tool:add:before
tool:add:after
message:tools/call:after
```

What to notice:

- The nesting is visible in the order: `message:tools/call:before` → `tool:add:before` → `tool:add:after` → `message:tools/call:after`. Each hook runs its code before `call_next`, then resumes after the inner handler returns.
- `on_message` filters out methods other than `tools/call` and passes them straight through with `call_next`, so connection setup and `tools/list` do not pollute the audit trail.
- `audit.events.clear()` runs after the client connects so initialization traffic is discarded; the assertion then locks down the exact four events produced by the single `add` call.
- The tool itself is untouched: middleware is server-wide and reusable, and the same `call_next` pattern is where you add authentication, rate limits, metrics or response transforms. Test such behavior in-process as shown in [Testing MCP servers](/fastmcp/07-testing-mcp-servers/).

<details>
<summary>Full runnable script: <code>01_audit_middleware.py</code></summary>

```python
import asyncio

from fastmcp import Client, FastMCP
from fastmcp.server.middleware import Middleware, MiddlewareContext


class AuditMiddleware(Middleware):
    """Record the order of hooks around tool calls."""

    def __init__(self) -> None:
        self.events: list[str] = []

    async def on_message(self, context: MiddlewareContext, call_next):
        if context.method != "tools/call":
            return await call_next(context)
        self.events.append(f"message:{context.method}:before")
        result = await call_next(context)
        self.events.append(f"message:{context.method}:after")
        return result

    async def on_call_tool(self, context: MiddlewareContext, call_next):
        self.events.append(f"tool:{context.message.name}:before")
        result = await call_next(context)
        self.events.append(f"tool:{context.message.name}:after")
        return result


mcp = FastMCP("Audited")
audit = AuditMiddleware()
mcp.add_middleware(audit)


@mcp.tool
def add(a: int, b: int) -> int:
    """Add two integers."""
    return a + b


async def main() -> None:
    async with Client(mcp) as client:
        audit.events.clear()
        result = await client.call_tool("add", {"a": 2, "b": 3})

    print("result:", result.data)
    for event in audit.events:
        print(event)

    assert result.data == 5
    assert audit.events == [
        "message:tools/call:before",
        "tool:add:before",
        "tool:add:after",
        "message:tools/call:after",
    ]


if __name__ == "__main__":
    asyncio.run(main())
```

</details>

---

## 3. Observability with progress and client logs

A tool can report what it is doing through `Context`. `await ctx.info(...)` sends a log notification to the client's `log_handler`, and `await ctx.report_progress(progress=..., total=..., message=...)` sends progress notifications to the client's `progress_handler`. Pass both handlers to `Client(...)`. In `mcp==2.4.1` the log handler receives a message whose `.data` is a dict containing `"msg"` and `"extra"`, while progress values arrive as floats. The handlers run on the client side, so the same notifications work over stdio or HTTP transports as well as in-process — see [Clients and transports](/fastmcp/06-clients-and-transports/).

For distributed tracing, `fastmcp.telemetry` emits OpenTelemetry spans for client and server operations when an OpenTelemetry SDK and exporter are configured; with only the API present it is a no-op. The `FASTMCP_TELEMETRY_MODE` setting controls this (`native`, `propagation_only` or `off`). No OpenTelemetry setup is needed for the exercise below: client log and progress handlers already give you deterministic, call-level visibility.

`02_progress_and_logs.py` — focus on a tool reporting progress and logs through `ctx`, and a client collecting them with handlers (assumes `mcp`, `Context`, `Client`, `on_log` and `on_progress` from the full script):

```python
@mcp.tool
async def import_rows(rows: int, ctx: Context) -> str:
    """Import a number of rows, reporting progress and logs."""
    await ctx.info(f"starting import of {rows} rows")
    for row in range(1, rows + 1):
        await ctx.report_progress(progress=row, total=rows, message=f"row {row}")
    await ctx.info("import finished")
    return f"imported {rows} rows"

async def main() -> None:
    async with Client(mcp, log_handler=on_log, progress_handler=on_progress) as client:
        result = await client.call_tool("import_rows", {"rows": 3})
```

Expected output (`uv run 02_progress_and_logs.py`, full script below; the benign SDK logging deprecation warning goes to stderr and is not shown):

```text
result: imported 3 rows
log: info: starting import of 3 rows
log: info: import finished
progress: 1.0/3.0 row 1
progress: 2.0/3.0 row 2
progress: 3.0/3.0 row 3
```

What to notice:

- `import_rows` is `async` and declares `ctx: Context`; FastMCP injects the context object, so the client only supplies `rows`.
- Log values are extracted from `message.data["msg"]` and printed with their level. Without normalizing that payload, the handler would print the raw `{'msg': ..., 'extra': None}` dict.
- Progress arrives as `1.0/3.0`, `2.0/3.0`, `3.0/3.0` because the numeric values are floats. Supplying `total` lets a client render a percentage, and the `message` becomes the status label.
- The log and progress notifications are delivered before the tool returns; the script asserts both exact lists after the call, so a dropped or reordered notification fails loudly.
- `ctx.info` still works on every protocol era, but MCP SDK v2 prints an `MCPDeprecationWarning` about the logging capability declaration. Progress notifications carry no such warning.

<details>
<summary>Full runnable script: <code>02_progress_and_logs.py</code></summary>

```python
import asyncio

from fastmcp import Client, Context, FastMCP

mcp = FastMCP("Observable")


@mcp.tool
async def import_rows(rows: int, ctx: Context) -> str:
    """Import a number of rows, reporting progress and logs."""
    await ctx.info(f"starting import of {rows} rows")
    for row in range(1, rows + 1):
        await ctx.report_progress(progress=row, total=rows, message=f"row {row}")
    await ctx.info("import finished")
    return f"imported {rows} rows"


async def main() -> None:
    logs: list[str] = []
    progress: list[str] = []

    async def on_log(message) -> None:
        text = message.data["msg"] if isinstance(message.data, dict) else message.data
        logs.append(f"{message.level}: {text}")

    async def on_progress(step: float, total: float | None, message: str | None) -> None:
        progress.append(f"{step}/{total} {message}")

    async with Client(mcp, log_handler=on_log, progress_handler=on_progress) as client:
        result = await client.call_tool("import_rows", {"rows": 3})

    print("result:", result.data)
    for line in logs:
        print("log:", line)
    for line in progress:
        print("progress:", line)

    assert result.data == "imported 3 rows"
    assert logs == ["info: starting import of 3 rows", "info: import finished"]
    assert progress == ["1.0/3.0 row 1", "2.0/3.0 row 2", "3.0/3.0 row 3"]


if __name__ == "__main__":
    asyncio.run(main())
```

</details>

---

## 4. Visibility with tags

Every component can carry tags, and a server can enable or disable components at runtime with `mcp.disable(...)` and `mcp.enable(...)`. A disabled tool disappears from listings and cannot be called. Both methods accept `names`, `keys`, `tags`, `components` (`"tool"`, `"resource"`, `"template"`, `"prompt"`) and `version`. Criteria passed in one call narrow each other — a component must match all of them — while separate calls accumulate. Passing `only=True` to `enable(...)` switches to allowlist mode, where only matching components stay visible, and later `enable`/`disable` calls override earlier ones where they overlap.

Tags are the simplest way to group tools for feature flags: `mcp.disable(tags={"admin"})` hides every tool tagged `admin`, and `mcp.enable(tags={"admin"})` brings them back. This is visibility, not authorization — a client that can reach the server at all should still be protected by real auth and permission checks, covered in [Auth and security](/fastmcp/11-auth-and-security/).

`03_visibility_tags.py` — focus on tagging tools and hiding the admin group at runtime (assumes `mcp` and `Client` from the full script):

```python
@mcp.tool(tags={"public"})
def status() -> str:
    """Return the service status."""
    return "ok"

@mcp.tool(tags={"admin"})
def reset_data() -> str:
    """Reset all stored data."""
    return "reset"

mcp.disable(tags={"admin"})  # clients now see only status
```

Expected output (`uv run 03_visibility_tags.py`, full script below):

```text
before: ['reset_data', 'status']
admin disabled: ['status']
blocked call is_error: True
admin enabled: ['reset_data', 'status']
allowed call: reset
```

What to notice:

- `before` lists both tools. After `mcp.disable(tags={"admin"})`, the same open client connection sees only `status`; visibility is evaluated per request, not cached at connect time.
- The blocked call uses `raise_on_error=False`, so instead of raising it returns a result with `is_error` set to `True`. With the default `raise_on_error=True`, the client raises `ToolError` for the disabled tool.
- `mcp.enable(tags={"admin"})` restores `reset_data`, and the call succeeds on the same connection. The script asserts every step, so a stale visibility cache would fail the run.
- Tags are set at decoration time and are also available for allowlists: `mcp.enable(tags={"public"}, only=True)` keeps only the public tool. Namespaces from [Composition and proxies](/fastmcp/09-composition-and-proxies/) still apply, so disable rules must use the names the parent exposes.

<details>
<summary>Full runnable script: <code>03_visibility_tags.py</code></summary>

```python
import asyncio

from fastmcp import Client, FastMCP

mcp = FastMCP("FeatureFlags")


@mcp.tool(tags={"public"})
def status() -> str:
    """Return the service status."""
    return "ok"


@mcp.tool(tags={"admin"})
def reset_data() -> str:
    """Reset all stored data."""
    return "reset"


def names(tools) -> list[str]:
    return sorted(tool.name for tool in tools)


async def main() -> None:
    async with Client(mcp) as client:
        before = names(await client.list_tools())

        mcp.disable(tags={"admin"})
        while_admin_off = names(await client.list_tools())
        blocked = await client.call_tool("reset_data", {}, raise_on_error=False)

        mcp.enable(tags={"admin"})
        after = names(await client.list_tools())
        allowed = await client.call_tool("reset_data", {})

    print("before:", before)
    print("admin disabled:", while_admin_off)
    print("blocked call is_error:", blocked.is_error)
    print("admin enabled:", after)
    print("allowed call:", allowed.data)

    assert before == ["reset_data", "status"]
    assert while_admin_off == ["status"]
    assert blocked.is_error is True
    assert after == ["reset_data", "status"]
    assert allowed.data == "reset"


if __name__ == "__main__":
    asyncio.run(main())
```

</details>

---

## 5. Versioning tools

Component versioning lets multiple implementations share one identifier — a name for tools and prompts, a URI for resources. Decorate each implementation with `version="..."`; FastMCP stores every version and clients see the highest by default. A client listing receives one entry with metadata: `meta["fastmcp"]["version"]` is the version being served and `meta["fastmcp"]["versions"]` lists all available versions from highest to lowest. Calling without a version runs the highest; `client.call_tool(..., version="1.0")` pins an exact version. FastMCP clients pass the pin in request `_meta.fastmcp.version`, so any MCP client can select a version, and an unknown pinned version fails rather than silently falling back. Within one server, either version every implementation of a name or version none of them — mixing raises `ValueError` at registration.

| Approach | What the client sees | Use when |
| --- | --- | --- |
| List and call without a version | Highest registered version | New clients that can use the latest contract |
| `call_tool(..., version="1.0")` | That exact registered version | An existing client pinned to an older contract |
| `VersionFilter(version_gte=..., version_lt=...)` on a server | Only versions in the range | Serving separate v1 and v2 surfaces from shared definitions |

To build separate API surfaces, define the versioned components once on a shared `LocalProvider` (`fastmcp.server.providers`), construct servers with `providers=[components]`, and add a `VersionFilter` from `fastmcp.server.transforms` to each. Unversioned components pass through a filter unless you set `include_unversioned=False`, and a parent's filter also applies to components from mounted servers.

`04_tool_versions.py` — focus on registering two versions of one tool and letting the client choose (assumes `mcp` and `Client` from the full script):

```python
@mcp.tool(version="1.0")
def convert(value: int) -> int:
    """Convert a value (v1: add one)."""
    return value + 1

@mcp.tool(version="2.0")
def convert(value: int, scale: int = 1) -> int:
    """Convert a value (v2: multiply by scale)."""
    return value * scale

async def main() -> None:
    async with Client(mcp) as client:
        default = await client.call_tool("convert", {"value": 5, "scale": 3})
        pinned = await client.call_tool("convert", {"value": 5}, version="1.0")
```

Expected output (`uv run 04_tool_versions.py`, full script below):

```text
tool: convert
current version: 2.0
available versions: ['2.0', '1.0']
default call: 15
v1 call: 6
```

What to notice:

- The client's `list_tools()` returns a single `convert` entry, not two. Its metadata reports the current version as `2.0` and all available versions as `['2.0', '1.0']`, so a client can discover what exists before choosing.
- The default call runs version `2.0` (`5 * 3 = 15`). The pinned call passes only `value` and selects `1.0`, yielding `5 + 1 = 6` — the older implementation keeps its original schema.
- Version selection does not change the tool name, so existing callers keep calling `convert`; pinning is opt-in. Test pinned and default paths together as part of the checks described in [Testing MCP servers](/fastmcp/07-testing-mcp-servers/).
- Version metadata and filtering are built in; you do not need to rename tools to `convert_v2`. Use `version` when clients must coexist, and `VersionFilter` when each deployment should expose only one surface.

<details>
<summary>Full runnable script: <code>04_tool_versions.py</code></summary>

```python
import asyncio

from fastmcp import Client, FastMCP

mcp = FastMCP("Converter")


@mcp.tool(version="1.0")
def convert(value: int) -> int:
    """Convert a value (v1: add one)."""
    return value + 1


@mcp.tool(version="2.0")
def convert(value: int, scale: int = 1) -> int:
    """Convert a value (v2: multiply by scale)."""
    return value * scale


async def main() -> None:
    async with Client(mcp) as client:
        tools = await client.list_tools()
        default = await client.call_tool("convert", {"value": 5, "scale": 3})
        pinned = await client.call_tool("convert", {"value": 5}, version="1.0")

    tool = tools[0]
    meta = tool.meta["fastmcp"]

    print("tool:", tool.name)
    print("current version:", meta["version"])
    print("available versions:", meta["versions"])
    print("default call:", default.data)
    print("v1 call:", pinned.data)

    assert len(tools) == 1
    assert meta["version"] == "2.0"
    assert meta["versions"] == ["2.0", "1.0"]
    assert default.data == 15
    assert pinned.data == 6


if __name__ == "__main__":
    asyncio.run(main())
```

</details>

---

## 6. What to take away

- **Middleware wraps the whole server:** `on_message` → `on_call_tool` inbound and in reverse outbound; call `call_next` to continue the chain and short-circuit otherwise.
- **Use built-in middleware before writing your own:** timing, logging, error handling, rate limiting, caching and response limiting are already available under `fastmcp.server.middleware`.
- **Observability is a two-sided contract:** tools emit progress and logs through `Context`, and clients collect them with `progress_handler` and `log_handler`; OpenTelemetry tracing is optional and activates only when an SDK and exporter are configured.
- **Visibility is a feature flag, not security:** tags plus `enable`/`disable` (or `only=True` allowlists) change what clients see at runtime; enforce real permissions with auth.
- **Version tools instead of renaming them:** register each version, let clients default to the highest or pin with `version="..."`, and use `VersionFilter` to expose a single API surface when needed.

---
title: "FastMCP: Context and interactions"
description: Logging, request metadata, progress reporting, lifespan dependencies, elicitation and sampling with the FastMCP Context
date: 2026-12-29
sidebar:
  order: 6
---

# FastMCP: Context and interactions

> **Audience:** Anyone building FastMCP tools who wants them to report progress, log to the client, reuse server-scoped resources, ask the client for input, or borrow the client's model.

Part of the [FastMCP course](/fastmcp/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable server and client scripts are in the collapsible **Full runnable script** blocks in the same section — copy both into files in the same project, run them in separate terminals, and compare the output with the expected output shown above it.

A tool's return value is only half of its interface. FastMCP's `Context` object lets a tool talk to the client during a call: emit log messages, report progress, read request metadata, reuse objects created by the server lifespan, and ask the client for user input or a model completion. All of these work with tools like the ones built in [Tools in depth](/fastmcp/04-tools-in-depth/), and every client-side handler you meet here is configured on the `Client` in the separate client script, as covered in [Clients and transports](/fastmcp/06-clients-and-transports/).

FastMCP 4 changed how some of these interactions travel. The table below is the mental model for the whole lesson:

| Interaction | Server API | Default `2026-07-28` connection | Client hook |
| --- | --- | --- | --- |
| Logging | `ctx.debug()` / `ctx.info()` | Notification on the response stream | `log_handler` |
| Progress | `ctx.report_progress()` | Notification on the response stream | `progress_handler` |
| Elicitation | `InputRequiredResult` + `ctx.input_responses` | Input-required rounds | `elicitation_handler` |
| Sampling | `InputRequiredResult` + `ctx.input_responses` | Input-required rounds | `sampling_handler` |

---

## Table of Contents

1. [Setup](#1-setup)
2. [Logging and request metadata](#2-logging-and-request-metadata)
3. [Progress reporting](#3-progress-reporting)
4. [Lifespan and injected dependencies](#4-lifespan-and-injected-dependencies)
5. [Elicitation: asking the client](#5-elicitation-asking-the-client)
6. [Sampling: borrowing a model from the caller](#6-sampling-borrowing-a-model-from-the-caller)
7. [What to take away](#7-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.11 or newer (FastMCP 4.2.12 requires it) and [uv](https://docs.astral.sh/uv/).
- **No API key or model endpoint is needed.** Every lesson runs a local HTTP server and a separate client with deterministic mock handlers. The sampling lesson simulates the model in a local client handler; it never calls a real model.

### Install dependencies

```bash
uv init fastmcp-context-demo
cd fastmcp-context-demo
uv add fastmcp
```

The lessons were verified with `fastmcp==4.2.12` and `mcp==2.4.1`.

:::caution
No `.env` file is needed for these lessons. If you later connect a handler to a real model, keep credentials in `.env` and never commit it; only the placeholder `your-key-here` may appear in an article.
:::

:::note
A real MCP server and client are separate processes and usually separate projects; for these lessons, put both files in the same demo project. Each `NN_topic_server.py` defines the tools and serves HTTP on `127.0.0.1:PORT` (default `8000`); each `NN_topic_client.py` connects to `MCP_URL` (default `http://127.0.0.1:<PORT>/mcp`), registers any client handlers, and exits cleanly. Run the server in terminal 1 and the client in terminal 2. Server logs and warnings stay on terminal 1; expected outputs show client stdout only. Expected outputs below were captured from actual paired runs of the full scripts. FastMCP 4's `Client` negotiates protocol `2026-07-28` by default, so server-initiated requests use input-required rounds instead of a pushed back-channel. Everything in these lessons works on that default connection; where an older handshake-era API still exists (such as `ctx.elicit()`), it is called out in prose. Focus snippets assume the imports, server and client setup from the full scripts in the same section.
:::

---

## 2. Logging and request metadata

A tool can send log messages to the connected client and inspect who is calling. FastMCP injects `ctx` because of its `Context` type hint, and the client collects log notifications with a `log_handler`.

`01_logging_and_metadata_server.py` — focus on logging through `ctx` and reading the client identity from request metadata:

```python
@mcp.tool
async def audit(note: str, ctx: Context) -> dict:
    """Log a note and describe the current request."""
    await ctx.debug(f"audit debug: {note}")
    await ctx.info(f"audit info: {note}")
    meta = ctx.request_context.meta or {}
    client = meta.get("io.modelcontextprotocol/clientInfo", {})
    return {
        "note": note,
        "request_id": ctx.request_id,
        "client": f"{client.get('name')} {client.get('version')}",
    }
```

No API key is needed. FastMCP 4.2.12 also prints an `MCPDeprecationWarning` on terminal 1 stderr because MCP 2026-07-28 deprecates the logging capability; the log notifications still arrive. Client stdout is deterministic:

Expected output (terminal 1: uv run 01_logging_and_metadata_server.py; terminal 2: uv run 01_logging_and_metadata_client.py — full scripts below):

```text
protocol: 2026-07-28
note: hello
client: course-client 1.0
request_id present: True
logs: [('debug', 'audit debug: hello'), ('info', 'audit info: hello')]
```

What to notice:

- **`ctx` is injected and invisible to the client.** The tool schema contains only `note`; the `Context` annotation is stripped from the schema.
- **Server logs arrive as `LogMessage` objects.** The client's `log_handler` receives each message; `message.level` is the MCP level (`debug`, `info`, ...) and `message.data` is FastMCP's structured payload with `msg` and `extra` keys in this example.
- **Logging is a notification, not a request.** It works on both protocol eras over HTTP, which is why the client's `log_handler` is enough.
- **Request metadata is protocol-shaped.** On the default `2026-07-28` connection, `client_info=Implementation(name="course-client", version="1.0")` from the client script appears under `io.modelcontextprotocol/clientInfo` in `ctx.request_context.meta`. Read `meta` defensively: a legacy `2025-11-25` connection carries different keys.
- **Request IDs are per call.** The client asserts `request_id` is present rather than comparing it to a fixed value.

<details>
<summary>Full runnable script: <code>01_logging_and_metadata_server.py</code></summary>

```python
import os

from fastmcp import Context, FastMCP

mcp = FastMCP("AuditDemo")


@mcp.tool
async def audit(note: str, ctx: Context) -> dict:
    """Log a note and describe the current request."""
    await ctx.debug(f"audit debug: {note}")
    await ctx.info(f"audit info: {note}")
    meta = ctx.request_context.meta or {}
    client = meta.get("io.modelcontextprotocol/clientInfo", {})
    return {
        "note": note,
        "request_id": ctx.request_id,
        "client": f"{client.get('name')} {client.get('version')}",
    }


if __name__ == "__main__":
    PORT = int(os.environ.get("PORT", "8000"))
    mcp.run(transport="http", host="127.0.0.1", port=PORT, show_banner=False)
```

</details>

<details>
<summary>Full runnable script: <code>01_logging_and_metadata_client.py</code></summary>

```python
import asyncio
import os

from fastmcp import Client
from mcp.types import Implementation


async def main() -> None:
    logs = []

    async def log_handler(message):
        logs.append((message.level, message.data["msg"]))

    url = os.environ.get(
        "MCP_URL", f"http://127.0.0.1:{os.environ.get('PORT', '8000')}/mcp"
    )
    client = Client(
        url,
        log_handler=log_handler,
        client_info=Implementation(name="course-client", version="1.0"),
    )
    async with client:
        result = await client.call_tool("audit", {"note": "hello"})
        print("protocol:", client.protocol_version)
        print("note:", result.data["note"])
        print("client:", result.data["client"])
        print("request_id present:", bool(result.data["request_id"]))
        print("logs:", logs)
        assert result.data["note"] == "hello"
        assert result.data["client"] == "course-client 1.0"
        assert result.data["request_id"]
        assert logs == [("debug", "audit debug: hello"), ("info", "audit info: hello")]


asyncio.run(main())
```

</details>

---

## 3. Progress reporting

Long-running tools can tell the client how far along they are. The tool calls `ctx.report_progress()`, and the client's `progress_handler` receives each update.

`02_progress_server.py` — focus on reporting progress inside a loop:

```python
@mcp.tool
async def process(count: int, ctx: Context) -> str:
    """Process items and report progress after each one."""
    for step in range(1, count + 1):
        await ctx.report_progress(progress=step, total=count, message=f"item {step}")
    return f"processed {count} items"
```

No API key is needed and the client stdout is deterministic.

Expected output (terminal 1: uv run 02_progress_server.py; terminal 2: uv run 02_progress_client.py — full scripts below):

```text
result: processed 3 items
updates: [(1.0, 3.0, 'item 1'), (2.0, 3.0, 'item 2'), (3.0, 3.0, 'item 3')]
```

What to notice:

- **Registering a `progress_handler` makes progress flow.** The FastMCP client sends a progress token with the call over HTTP, and the handler in the client script is invoked as `(progress, total, message)` for each notification.
- **The numbers arrive as floats.** The script asserts `(1.0, 3.0, 'item 1')` and so on, in order.
- **`total` and `message` are optional.** A handler must accept `None` for either one; use `progress` alone when the total is unknown.
- **You can override the handler per call.** `client.call_tool(..., progress_handler=...)` is available when only one operation needs progress feedback.
- **No handler still works.** Without a progress handler, `report_progress` does not fail the tool call; the updates are simply handled at debug level by the default handler.

<details>
<summary>Full runnable script: <code>02_progress_server.py</code></summary>

```python
import os

from fastmcp import Context, FastMCP

mcp = FastMCP("ProgressDemo")


@mcp.tool
async def process(count: int, ctx: Context) -> str:
    """Process items and report progress after each one."""
    for step in range(1, count + 1):
        await ctx.report_progress(progress=step, total=count, message=f"item {step}")
    return f"processed {count} items"


if __name__ == "__main__":
    PORT = int(os.environ.get("PORT", "8000"))
    mcp.run(transport="http", host="127.0.0.1", port=PORT, show_banner=False)
```

</details>

<details>
<summary>Full runnable script: <code>02_progress_client.py</code></summary>

```python
import asyncio
import os

from fastmcp import Client


async def main() -> None:
    updates = []

    async def on_progress(progress, total, message):
        updates.append((progress, total, message))

    url = os.environ.get(
        "MCP_URL", f"http://127.0.0.1:{os.environ.get('PORT', '8000')}/mcp"
    )
    async with Client(url, progress_handler=on_progress) as client:
        result = await client.call_tool("process", {"count": 3})
        print("result:", result.data)
        print("updates:", updates)
        assert result.data == "processed 3 items"
        assert updates == [
            (1.0, 3.0, "item 1"),
            (2.0, 3.0, "item 2"),
            (3.0, 3.0, "item 3"),
        ]


asyncio.run(main())
```

</details>

---

## 4. Lifespan and injected dependencies

Some resources should be created once when the server starts and shared by every tool call. A FastMCP **lifespan** does that: it yields a dictionary that tools read through `ctx.lifespan_context`.

`03_lifespan_dependency_server.py` — focus on yielding a shared catalog and reading it from a tool:

```python
@lifespan
async def shop_lifespan(server):
    catalog = {"prices": {"apple": 2, "pear": 3}}
    try:
        yield catalog
    finally:
        catalog.clear()

mcp = FastMCP("Shop", lifespan=shop_lifespan)

@mcp.tool
async def price(item: str, ctx: Context) -> int:
    """Return the price of an item from the shared catalog."""
    return ctx.lifespan_context["prices"][item]
```

No API key is needed and the client stdout is deterministic.

Expected output (terminal 1: uv run 03_lifespan_dependency_server.py; terminal 2: uv run 03_lifespan_dependency_client.py — full scripts below):

```text
price: 2
client closed
```

What to notice:

- **Startup runs when the server process starts, teardown when it shuts down.** With separate HTTP processes, FastMCP enters the lifespan before serving requests and runs `finally` when the server is stopped (Ctrl+C or SIGTERM), not when an individual client disconnects. The client sees only the tool result and prints `client closed` when its own connection closes.
- **The yielded dict is the lifespan context.** `ctx.lifespan_context["prices"]` is available to every tool request for the lifetime of the server, not just one session.
- **Use `try/finally` for cleanup.** Anything you open at startup (a pool, a client, a file) closes in `finally`, even on cancellation; the example clears the catalog there as the cleanup hook.
- **Lifespan is server-scoped; `Depends` is request-scoped.** For function-style injection into individual tools, FastMCP also provides `fastmcp.dependencies.Depends`, `CurrentContext()` and `CurrentFastMCP()`; those dependency parameters stay out of the tool schema. Use lifespan for shared expensive objects, and `Depends` for per-request helpers.
- **`@asynccontextmanager` lifespans still work.** The `@lifespan` decorator from `fastmcp.server.lifespan` is the current style and composes with `|`.

<details>
<summary>Full runnable script: <code>03_lifespan_dependency_server.py</code></summary>

```python
import os

from fastmcp import Context, FastMCP
from fastmcp.server.lifespan import lifespan


@lifespan
async def shop_lifespan(server):
    catalog = {"prices": {"apple": 2, "pear": 3}}
    try:
        yield catalog
    finally:
        catalog.clear()


mcp = FastMCP("Shop", lifespan=shop_lifespan)


@mcp.tool
async def price(item: str, ctx: Context) -> int:
    """Return the price of an item from the shared catalog."""
    return ctx.lifespan_context["prices"][item]


if __name__ == "__main__":
    PORT = int(os.environ.get("PORT", "8000"))
    mcp.run(transport="http", host="127.0.0.1", port=PORT, show_banner=False)
```

</details>

<details>
<summary>Full runnable script: <code>03_lifespan_dependency_client.py</code></summary>

```python
import asyncio
import os

from fastmcp import Client


async def main() -> None:
    url = os.environ.get(
        "MCP_URL", f"http://127.0.0.1:{os.environ.get('PORT', '8000')}/mcp"
    )
    async with Client(url) as client:
        result = await client.call_tool("price", {"item": "apple"})
        print("price:", result.data)
        assert result.data == 2
    print("client closed")


asyncio.run(main())
```

</details>

---

## 5. Elicitation: asking the client

**Elicitation** lets a tool ask for input it did not receive as an argument — a confirmation, a missing field, or a choice. On FastMCP 4's default `2026-07-28` connection there is no back-channel for a tool to pause and push a question. Instead the tool **returns** an `InputRequiredResult` describing the request; the client answers and re-runs the tool with `ctx.input_responses` populated.

`04_elicitation_server.py` — focus on the guard pattern: ask on the first round, read the answer on the second:

```python
@mcp.tool
async def approve_refund(ctx: Context) -> str:
    """Ask the client to approve a $20 refund."""
    responses = ctx.input_responses
    if responses is None:
        return ASK
    answer = responses["approve"]
    if answer.action != "accept":
        return f"refund {answer.action}"
    return "refund approved" if answer.content["approve"] else "refund denied"
```

No API key is needed and the client stdout is deterministic.

Expected output (terminal 1: uv run 04_elicitation_server.py; terminal 2: uv run 04_elicitation_client.py — full scripts below):

```text
protocol: 2026-07-28
result: refund approved
```

What to notice:

- **Two rounds, one tool call.** On the first run `ctx.input_responses` is `None`, so the tool returns `ASK` (an `InputRequiredResult` built at module scope with an `ElicitRequest` and a boolean schema). The client calls its `elicitation_handler`, then calls `approve_refund` again with the answer attached.
- **The client owns the answer.** The `elicitation_handler` registered in the client script receives `(message, response_type, params, context)` and returns `ElicitResult(action="accept", content={"approve": True})`; returning the data directly also implicitly accepts.
- **Check `answer.action` before `answer.content`.** A client can `decline` or `cancel`; those results have no content, and the tool handles them as normal answers rather than errors.
- **Era matters.** `ctx.elicit(message, response_type=bool)` is the older imperative API and **only** works on handshake-era connections (`mode="legacy"`, protocol `2025-11-25`); calling it on `2026-07-28` raises an era error. The input-required pattern shown here is what the default client uses.
- **Rounds are capped.** `Client(..., input_required_max_rounds=...)` defaults to 10 so a tool that keeps asking cannot loop forever.

<details>
<summary>Full runnable script: <code>04_elicitation_server.py</code></summary>

```python
import os

from fastmcp import Context, FastMCP
from mcp.types import ElicitRequest, ElicitRequestFormParams, InputRequiredResult

mcp = FastMCP("Approvals")

ASK = InputRequiredResult(
    result_type="input_required",
    input_requests={
        "approve": ElicitRequest(
            method="elicitation/create",
            params=ElicitRequestFormParams(
                message="Approve the $20 refund?",
                requested_schema={
                    "type": "object",
                    "properties": {"approve": {"type": "boolean"}},
                    "required": ["approve"],
                },
            ),
        )
    },
)


@mcp.tool
async def approve_refund(ctx: Context) -> str:
    """Ask the client to approve a $20 refund."""
    responses = ctx.input_responses
    if responses is None:
        return ASK
    answer = responses["approve"]
    if answer.action != "accept":
        return f"refund {answer.action}"
    return "refund approved" if answer.content["approve"] else "refund denied"


if __name__ == "__main__":
    PORT = int(os.environ.get("PORT", "8000"))
    mcp.run(transport="http", host="127.0.0.1", port=PORT, show_banner=False)
```

</details>

<details>
<summary>Full runnable script: <code>04_elicitation_client.py</code></summary>

```python
import asyncio
import os

from fastmcp import Client
from fastmcp.client.elicitation import ElicitResult


async def elicitation_handler(message, response_type, params, context):
    return ElicitResult(action="accept", content={"approve": True})


async def main() -> None:
    url = os.environ.get(
        "MCP_URL", f"http://127.0.0.1:{os.environ.get('PORT', '8000')}/mcp"
    )
    async with Client(url, elicitation_handler=elicitation_handler) as client:
        result = await client.call_tool("approve_refund", {})
        print("protocol:", client.protocol_version)
        print("result:", result.data)
        assert result.data == "refund approved"


asyncio.run(main())
```

</details>

---

## 6. Sampling: borrowing a model from the caller

**Sampling** is the reverse of a normal tool call: the server asks the *client* to run a model completion on its behalf. The server does not need an API key; the client decides which model to use and pays for it. In FastMCP 4, `ctx.sample()` was removed — the server asks by returning an `InputRequiredResult` containing a `CreateMessageRequest`, and the client answers with its `sampling_handler`.

`05_sampling_server.py` — focus on the tool side of an input-required sampling round:

```python
@mcp.tool
async def ask_caller(question: str, ctx: Context) -> str:
    """Ask the caller's model a question and return its answer."""
    if ctx.input_responses is None:
        return completion_request(question)
    answer = ctx.input_responses["answer"]
    if isinstance(answer, CreateMessageResult) and isinstance(answer.content, TextContent):
        return answer.content.text
    return "no completion"
```

No API key is needed: the handler in the client script is a deterministic mock, so the client stdout is deterministic.

Expected output (terminal 1: uv run 05_sampling_server.py; terminal 2: uv run 05_sampling_client.py — full scripts below):

```text
protocol: 2026-07-28
result: mock answer: Is the sky green?
```

What to notice:

- **The server returns a request instead of a completion.** `completion_request(question)` (defined in the server script) builds the `InputRequiredResult` with a `CreateMessageRequest` and one user `SamplingMessage`.
- **The client's `sampling_handler` supplies the text.** The handler registered in the client script receives `(messages, params, context)` and returns a string; FastMCP wraps the string in a `CreateMessageResult`, and on the next round the tool reads it from `ctx.input_responses["answer"]`.
- **No model call here.** The handler returns `f"mock answer: {messages[0].content.text}"`, so the lesson is deterministic and offline. In a real client, the handler would call your provider or use `OpenAISamplingHandler` from `fastmcp.client.sampling.handlers.openai` (install `fastmcp[openai]`), with credentials from the client's own environment or `.env`.
- **Sampling is a request/response round, not a notification.** It costs a full round trip each time, so prefer a direct server-side LLM call for server-owned generation, and use sampling when borrowing the caller's model is the point.
- **Same handler, both eras.** A client configured with `sampling_handler` answers pushed requests on `mode="legacy"` connections and input-required rounds on `2026-07-28`; this lesson uses the default modern connection.

<details>
<summary>Full runnable script: <code>05_sampling_server.py</code></summary>

```python
import os

from fastmcp import Context, FastMCP
from mcp.types import (
    CreateMessageRequest,
    CreateMessageRequestParams,
    CreateMessageResult,
    InputRequiredResult,
    SamplingMessage,
    TextContent,
)

mcp = FastMCP("AskCaller")


def completion_request(question: str) -> InputRequiredResult:
    return InputRequiredResult(
        result_type="input_required",
        input_requests={
            "answer": CreateMessageRequest(
                method="sampling/createMessage",
                params=CreateMessageRequestParams(
                    messages=[
                        SamplingMessage(
                            role="user",
                            content=TextContent(type="text", text=question),
                        )
                    ],
                    max_tokens=20,
                ),
            )
        },
    )


@mcp.tool
async def ask_caller(question: str, ctx: Context) -> str:
    """Ask the caller's model a question and return its answer."""
    if ctx.input_responses is None:
        return completion_request(question)
    answer = ctx.input_responses["answer"]
    if isinstance(answer, CreateMessageResult) and isinstance(answer.content, TextContent):
        return answer.content.text
    return "no completion"


if __name__ == "__main__":
    PORT = int(os.environ.get("PORT", "8000"))
    mcp.run(transport="http", host="127.0.0.1", port=PORT, show_banner=False)
```

</details>

<details>
<summary>Full runnable script: <code>05_sampling_client.py</code></summary>

```python
import asyncio
import os

from fastmcp import Client


async def sampling_handler(messages, params, context):
    return f"mock answer: {messages[0].content.text}"


async def main() -> None:
    url = os.environ.get(
        "MCP_URL", f"http://127.0.0.1:{os.environ.get('PORT', '8000')}/mcp"
    )
    async with Client(url, sampling_handler=sampling_handler) as client:
        result = await client.call_tool("ask_caller", {"question": "Is the sky green?"})
        print("protocol:", client.protocol_version)
        print("result:", result.data)
        assert result.data == "mock answer: Is the sky green?"


asyncio.run(main())
```

</details>

---

## 7. What to take away

- **`Context` is injected by type hint** and gives a tool logging, progress, request metadata, lifespan state and client interaction without adding parameters to its schema.
- **Logging and progress are one-way notifications** collected by `log_handler` and `progress_handler` configured on the `Client` in the client process; progress values arrive as floats and handlers must accept optional `total` and `message`.
- **Lifespans are server-scoped setup/teardown.** Yield a dictionary from `@lifespan`, read it with `ctx.lifespan_context`, and clean up in `finally`. Use `Depends`/`CurrentContext` for request-scoped injection.
- **Elicitation and sampling are two-round conversations on FastMCP 4's default protocol.** The tool returns an `InputRequiredResult` on the first round and reads `ctx.input_responses` on the next; the client's `elicitation_handler` or `sampling_handler` supplies the answer.
- **`ctx.elicit()` is legacy-era only, and `ctx.sample()` is gone in FastMCP 4.** Write tools against `ctx.input_responses` for modern clients.
- **Context state is request-scoped by default.** For values that must persist across calls or sessions, see [Sessions, state and tasks](/fastmcp/12-sessions-state-and-tasks/); for client configuration and transports, continue with [Clients and transports](/fastmcp/06-clients-and-transports/).

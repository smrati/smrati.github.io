---
title: "FastMCP: MCP protocol fundamentals"
description: "The MCP wire model in practice - hosts, clients, servers, JSON-RPC 2.0, capability negotiation, tools, resources, prompts and stdio vs Streamable HTTP transports"
date: 2026-12-29
sidebar:
  order: 2
---

# FastMCP: MCP protocol fundamentals

> **Audience:** AI engineers who are new to MCP and want the wire model straight before writing a server.

Part of the [FastMCP course](/fastmcp/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output shown above it.

The Model Context Protocol is the contract between an AI application and the capabilities it can use. This tutorial covers the pieces that contract is made of: hosts, clients and servers, the JSON-RPC 2.0 lifecycle, capability negotiation, the three server primitives, notifications and progress, and the two transports you will use most — `stdio` and Streamable HTTP. Every example runs offline with a separate FastMCP server process over stdio or local HTTP, with no model and no API key.

---

## Table of Contents

1. [Setup](#1-setup)
2. [Hosts, clients, servers and capabilities](#2-hosts-clients-servers-and-capabilities)
3. [JSON-RPC 2.0 on the wire](#3-json-rpc-20-on-the-wire)
4. [Tools, resources and prompts](#4-tools-resources-and-prompts)
5. [Transports: stdio vs Streamable HTTP](#5-transports-stdio-vs-streamable-http)
6. [What to take away](#6-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.11 or newer (FastMCP 4.2.12 requires `>=3.11`)
- [uv](https://docs.astral.sh/uv/) (or pip/venv — the imports are the same)
- **No API key, model endpoint or `.env` file is needed.** Every script on this page runs locally with a separate FastMCP server process over stdio or local HTTP.

### Install dependencies

```bash
uv init fastmcp-protocol
cd fastmcp-protocol
uv add fastmcp
```

:::caution
These lessons need no `.env` file and no API key. If you extend an example to call a model, keep credentials in `.env`, add it to `.gitignore`, and never commit that file or paste a real key into code.
:::

:::note
The expected outputs below were captured from actual runs of the full scripts with `fastmcp==4.2.12`, `mcp==2.4.1` and Python 3.14. Each full script includes `assert` lines for deterministic verification. Focus snippets are excerpts from the same section's full script and assume its imports, `mcp` server object, client object and helpers.

A real MCP **server and client are separate processes and usually separate projects**. For runnable tutorials, each lesson keeps the server (`*_server.py`) and client (`*_client.py`) as two files in the same demo project so you can run them in separate terminals without creating two `uv` projects; in production the server can be packaged and deployed independently (stdio executable or HTTP service) and the client can live in another repo. HTTP lessons read `PORT` (default `8000`) on the server and `MCP_URL` (default `http://127.0.0.1:<PORT>/mcp`) on the client; stdio lessons have the client launch the server script automatically, so no `PORT` or `MCP_URL` is needed. The protocol revision and capability names printed in section 3 come from the installed SDK.
:::

---

## 2. Hosts, clients, servers and capabilities

Three roles do all the work in MCP:

- **Host** — the application the user runs: an IDE, a desktop chat app, or your agent. It decides which servers to connect to and what to do with their capabilities.
- **Client** — the protocol connection inside the host. A host creates one client per server connection. The client sends requests and handles the server's responses and notifications.
- **Server** — the process or service that exposes capabilities: tools, resources and prompts. It advertises what it supports and answers requests.

Before anyone calls a tool, the client and server **negotiate capabilities**. The client says which protocol revisions it speaks and which optional features it supports (sampling, elicitation, roots, and so on); the server replies with its identity, the agreed protocol revision, and the capabilities it offers. The client then only calls features the server said it has.

`01_capabilities_client.py` — focus on connecting to the server over HTTP and reading the negotiated metadata (assumes `MCP_URL` from the full client script):

```python
async def main() -> None:
    async with Client(MCP_URL) as client:
        caps = client.server_capabilities
        print("server:", client.server_info.name)
        print("protocol:", client.protocol_version)
        print("tools:", caps.tools is not None)
```

Expected output (terminal 1: uv run 01_capabilities_server.py; terminal 2: uv run 01_capabilities_client.py — full scripts below):

```text
server: notes
protocol: 2026-07-28
instructions: Small notes demo server.
tools: True
resources: True
prompts: True
```

What to notice:

- **The server and client are separate processes.** `01_capabilities_server.py` runs the `FastMCP` server over Streamable HTTP on `127.0.0.1:PORT` (default `8000`) at `/mcp`; `01_capabilities_client.py` connects to `MCP_URL` in another terminal. The client has no shared `mcp` object, and the server keeps running until you stop it.
- **`client.server_info` and `client.instructions` are server metadata.** The server name is `notes`; the `instructions` string is the server author's guidance to clients and their models.
- **Capabilities are feature flags.** Because this server registers a tool, a resource and a prompt, the negotiated `server_capabilities` has `tools`, `resources` and `prompts` all present. A server with no resources would leave `caps.resources` as `None`.
- **The negotiated revision is `2026-07-28`** with the installed `fastmcp==4.2.12` / `mcp==2.4.1`. FastMCP's client also falls back to the older `initialize` handshake for servers that do not speak the modern revision, which the next section shows directly.

<details>
<summary>Full runnable script: <code>01_capabilities_server.py</code></summary>

```python
import os

from fastmcp import FastMCP

mcp = FastMCP("notes", instructions="Small notes demo server.")


@mcp.tool
def add(a: int, b: int) -> int:
    """Add two integers."""
    return a + b


@mcp.resource("notes://welcome")
def welcome() -> str:
    """Welcome note."""
    return "hello"


@mcp.prompt
def review(topic: str) -> str:
    """Review a topic."""
    return f"Review {topic}"


if __name__ == "__main__":
    PORT = int(os.environ.get("PORT", "8000"))
    mcp.run(transport="http", host="127.0.0.1", port=PORT, show_banner=False)
```

</details>

<details>
<summary>Full runnable script: <code>01_capabilities_client.py</code></summary>

```python
import asyncio
import os

from fastmcp import Client

MCP_URL = os.environ.get(
    "MCP_URL", f"http://127.0.0.1:{os.environ.get('PORT', '8000')}/mcp"
)


async def main() -> None:
    async with Client(MCP_URL) as client:
        caps = client.server_capabilities
        print("server:", client.server_info.name)
        print("protocol:", client.protocol_version)
        print("instructions:", client.instructions)
        print("tools:", caps.tools is not None)
        print("resources:", caps.resources is not None)
        print("prompts:", caps.prompts is not None)
        assert client.server_info.name == "notes"
        assert client.instructions == "Small notes demo server."
        assert caps.tools is not None
        assert caps.resources is not None
        assert caps.prompts is not None


asyncio.run(main())
```

</details>

---

## 3. JSON-RPC 2.0 on the wire

MCP messages are **JSON-RPC 2.0** objects. There are three shapes:

| Shape | Has `id`? | Has a reply? | Example method |
| --- | --- | --- | --- |
| Request | Yes | Yes, with `result` or `error` | `tools/list`, `tools/call`, `resources/read`, `prompts/get` |
| Response | Yes (echoes the request `id`) | — | — |
| Notification | No | No | `notifications/initialized`, `notifications/progress` |

A request is `{"jsonrpc": "2.0", "id": 1, "method": "...", "params": {...}}`. The reply echoes the same `id` and carries either `result` or `error` (with a numeric code such as `-32601` for an unknown method or `-32602` for invalid parameters). A notification has no `id` and gets no response.

**Lifecycle.** On revisions from `2024-11-05` through `2025-11-25`, the client opens with an `initialize` request carrying `protocolVersion`, `capabilities` and `clientInfo`; the server answers with the agreed `protocolVersion`, its `capabilities` and `serverInfo`; the client then sends the `notifications/initialized` notification. The newer `2026-07-28` revision replaces that session handshake with a `server/discover` probe and per-request `_meta`, and MCP 2.4.1 supports both eras. The raw client below deliberately speaks the `initialize` handshake over stdio because that is the handshake FastMCP's stdio server accepts, so you can see the JSON-RPC messages line by line.

**Notifications and progress.** Notifications are one-way. A client can opt into progress by putting a `progressToken` in a request's `_meta`; while the request runs, the server may send `notifications/progress` messages carrying that token, a progress value and an optional total. No token means no progress messages — the server has no reply channel back to the caller for them. [Context and interactions](/fastmcp/05-context-and-interactions/) covers emitting progress from a tool.

`02_jsonrpc_wire_client.py` — focus on the lifecycle messages: one request/response pair followed by a notification with no `id` (the server is `02_jsonrpc_wire_server.py`):

```python
# 1. Lifecycle: initialize request, then initialized notification (no id).
send({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {
    "protocolVersion": "2025-11-25", "capabilities": {},
    "clientInfo": {"name": "raw-client", "version": "0.1"},
}})
init = recv()
send({"jsonrpc": "2.0", "method": "notifications/initialized", "params": {}})
```

Expected output (uv run 02_jsonrpc_wire_client.py — starts the server automatically; full scripts below):

```text
initialize <- protocol: 2025-11-25
initialize <- capabilities: ['extensions', 'logging', 'prompts', 'resources', 'tools']
tools/list <- tools: ['add']
tools/call <- text: 5
tools/call <- structured: {'result': 5}
tools/call <- isError: False
```

What to notice:

- **The client script speaks raw JSON-RPC, not FastMCP's client API.** `send()` writes one JSON object plus a newline to the server subprocess's stdin; `recv()` reads one JSON line from its stdout. Over stdio, MCP 2.4.1 uses newline-delimited JSON, not HTTP or WebSocket framing.
- **The server advertises its capabilities in the `initialize` reply.** The keys `extensions`, `logging`, `prompts`, `resources` and `tools` come straight from the server's `capabilities` object. The exact set is a FastMCP version detail; the pattern is what matters.
- **`notifications/initialized` has no `id` and expects no reply.** Requests `1`, `2` and `3` each get a matching response with the same `id`; the notification does not.
- **`tools/call` returns the tool's result as content and structured content.** The tool returned the integer `5`; FastMCP wrapped it as `structuredContent: {'result': 5}` and also put `"5"` in a text content block. `isError` is `False`.
- **Server and client are separate files.** `02_jsonrpc_wire_server.py` is a normal FastMCP stdio server with `if __name__ == "__main__": mcp.run(transport="stdio", show_banner=False)`; `02_jsonrpc_wire_client.py` starts it as a subprocess with `sys.executable` and speaks the protocol by hand. The client sends the server's stderr to `DEVNULL` so only protocol lines are read; in a real server, stderr is where logs belong so stdout stays a clean protocol channel. Because the client launches the server script automatically, no `PORT` or `MCP_URL` is needed.

<details>
<summary>Full runnable script: <code>02_jsonrpc_wire_server.py</code></summary>

```python
from fastmcp import FastMCP

mcp = FastMCP("notes")


@mcp.tool
def add(a: int, b: int) -> int:
    """Add two integers."""
    return a + b


if __name__ == "__main__":
    mcp.run(transport="stdio", show_banner=False)
```

</details>

<details>
<summary>Full runnable script: <code>02_jsonrpc_wire_client.py</code></summary>

```python
import json
import subprocess
import sys
from pathlib import Path

SERVER = Path(__file__).with_name("02_jsonrpc_wire_server.py")
proc = subprocess.Popen(
    [sys.executable, str(SERVER)],
    stdin=subprocess.PIPE, stdout=subprocess.PIPE,
    stderr=subprocess.DEVNULL, text=True,
)


def send(message: dict) -> None:
    proc.stdin.write(json.dumps(message) + "\n")
    proc.stdin.flush()


def recv() -> dict:
    return json.loads(proc.stdout.readline())


# 1. Lifecycle: initialize request, then initialized notification (no id).
send({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {
    "protocolVersion": "2025-11-25", "capabilities": {},
    "clientInfo": {"name": "raw-client", "version": "0.1"},
}})
init = recv()
send({"jsonrpc": "2.0", "method": "notifications/initialized", "params": {}})
print("initialize <- protocol:", init["result"]["protocolVersion"])
print("initialize <- capabilities:", sorted(init["result"]["capabilities"]))

# 2. Request/response: list tools, then call one.
send({"jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": {}})
tools = recv()["result"]["tools"]
print("tools/list <- tools:", [tool["name"] for tool in tools])
send({"jsonrpc": "2.0", "id": 3, "method": "tools/call",
      "params": {"name": "add", "arguments": {"a": 2, "b": 3}}})
call = recv()
print("tools/call <- text:", call["result"]["content"][0]["text"])
print("tools/call <- structured:", call["result"]["structuredContent"])
print("tools/call <- isError:", call["result"]["isError"])

assert init["result"]["protocolVersion"] == "2025-11-25"
assert "tools" in init["result"]["capabilities"]
assert [tool["name"] for tool in tools] == ["add"]
assert call["result"]["content"][0]["text"] == "5"
assert call["result"]["structuredContent"] == {"result": 5} and call["result"]["isError"] is False
proc.stdin.close()
proc.wait(timeout=10)
```

</details>

---

## 4. Tools, resources and prompts

MCP servers expose three kinds of primitives. They are not interchangeable: one performs an action, one provides context, and one is a reusable message template.

| Primitive | What it is | Protocol methods | FastMCP client | Typical use |
| --- | --- | --- | --- | --- |
| **Tool** | Callable function with typed arguments; may run code or cause side effects | `tools/list`, `tools/call` | `list_tools()`, `call_tool()` | actions, lookups, writes |
| **Resource** | Read-only data addressed by a URI | `resources/list`, `resources/templates/list`, `resources/read` | `list_resources()`, `read_resource()` | documents, config, records |
| **Prompt** | Reusable message template with arguments; returns messages, does not execute anything | `prompts/list`, `prompts/get` | `list_prompts()`, `get_prompt()` | shared workflows and instructions |

In FastMCP you declare them with `@mcp.tool`, `@mcp.resource("scheme://path")` and `@mcp.prompt`. The decorator turns a plain Python function into a protocol primitive; its type hints and docstring become the metadata the client sees.

`03_primitives_server.py` — focus on the three declarations:

```python
@mcp.tool
def add(a: int, b: int) -> int:
    """Add two integers."""
    return a + b

@mcp.resource("notes://welcome")
def welcome() -> str:
    """Welcome note."""
    return "hello"

@mcp.prompt
def review(topic: str) -> str:
    """Review a topic."""
    return f"Review {topic}"
```

Expected output (uv run 03_primitives_client.py — starts the server automatically; full scripts below):

```text
tool: add | Add two integers.
resource: notes://welcome | Welcome note.
resource text: hello
prompt: review | args: ['topic']
prompt text: Review mcp
```

What to notice:

- **Tools are listed with a name and description, and called with arguments.** `list_tools()` returns metadata; `call_tool()` is what actually runs `add`. The docstring becomes the description the model reads.
- **Resources are addressed by URI.** `notes://welcome` identifies the resource; `read_resource()` returns content blocks whose `.text` holds the string. The resource decorator's docstring also becomes its description.
- **Prompts declare arguments and render to messages.** `list_prompts()` shows one required argument, `topic`; `get_prompt("review", {"topic": "mcp"})` returns a user message with the rendered text `Review mcp`. Nothing is executed.
- **The same server advertises all three capabilities** you saw in section 2 — one tool, one resource, one prompt. The client is a separate file (`03_primitives_client.py`) that launches `03_primitives_server.py` over stdio with `PythonStdioTransport`; no `PORT` or `MCP_URL` is involved. See [Resources and prompts](/fastmcp/03-resources-and-prompts/) for templated resources, binary content and prompt details.

<details>
<summary>Full runnable script: <code>03_primitives_server.py</code></summary>

```python
from fastmcp import FastMCP

mcp = FastMCP("notes")


@mcp.tool
def add(a: int, b: int) -> int:
    """Add two integers."""
    return a + b


@mcp.resource("notes://welcome")
def welcome() -> str:
    """Welcome note."""
    return "hello"


@mcp.prompt
def review(topic: str) -> str:
    """Review a topic."""
    return f"Review {topic}"


if __name__ == "__main__":
    mcp.run(transport="stdio", show_banner=False)
```

</details>

<details>
<summary>Full runnable script: <code>03_primitives_client.py</code></summary>

```python
import asyncio
from pathlib import Path

from fastmcp import Client
from fastmcp.client.transports import PythonStdioTransport


async def main() -> None:
    transport = PythonStdioTransport(
        script_path=Path(__file__).with_name("03_primitives_server.py"),
        log_file=Path("/dev/null"),
    )
    async with Client(transport) as client:
        tools = await client.list_tools()
        print("tool:", tools[0].name, "|", tools[0].description)

        resources = await client.list_resources()
        print("resource:", resources[0].uri, "|", resources[0].description)
        content = await client.read_resource("notes://welcome")
        print("resource text:", content[0].text)

        prompts = await client.list_prompts()
        print("prompt:", prompts[0].name, "| args:", [a.name for a in prompts[0].arguments])
        rendered = await client.get_prompt("review", {"topic": "mcp"})
        print("prompt text:", rendered.messages[0].content.text)

        assert tools[0].name == "add"
        assert tools[0].description == "Add two integers."
        assert resources[0].uri == "notes://welcome"
        assert content[0].text == "hello"
        assert [a.name for a in prompts[0].arguments] == ["topic"]
        assert rendered.messages[0].content.text == "Review mcp"


asyncio.run(main())
```

</details>

---

## 5. Transports: stdio vs Streamable HTTP

A **transport** carries JSON-RPC messages between client and server. The primitives are the same regardless of transport; only the pipe changes.

| Aspect | `stdio` | Streamable HTTP |
| --- | --- | --- |
| Who starts the server | The client launches it as a subprocess | The server runs independently as a web service |
| Channel | Newline-delimited JSON on stdin/stdout; logs on stderr | HTTP requests to the `/mcp` endpoint, with streamed responses |
| Clients per server process | One client owns the process | Many clients can connect concurrently |
| Network and auth | Local process only; pass environment variables explicitly | Reachable over a network; auth and middleware sit at the HTTP layer |
| Best for | Desktop/IDE/CLI tools on your machine | Shared or remote services, teams, deployed agents |

FastMCP also has an **in-process test transport** — a third, testing-only option: no subprocess and no network. It is not an MCP wire transport; it is a convenience for exercising a server object directly in unit tests (see [Testing MCP servers](/fastmcp/07-testing-mcp-servers/)). Normal lessons connect a separate client process over a real transport. Run a server with `mcp.run(transport="stdio", show_banner=False)` or `mcp.run(transport="http", host="127.0.0.1", port=PORT, show_banner=False)`, or from the CLI with `fastmcp run server.py` / `fastmcp run server.py --transport http`. HTTP servers read `PORT` (default `8000`) and bind `127.0.0.1`; HTTP clients read `MCP_URL` (default `http://127.0.0.1:<PORT>/mcp`).

`04_transports_client.py` — focus on the stdio client launching the separate server script as a subprocess:

```python
async def main() -> None:
    transport = PythonStdioTransport(
        script_path=Path(__file__).with_name("04_transports_server.py"),
        log_file=Path("/dev/null"),
    )
    async with Client(transport) as client:
        print("server:", client.server_info.name)
        print("stdio transport:", type(client.transport).__name__)
        result = await client.call_tool("add", {"a": 2, "b": 3})
        print("stdio data:", result.data)  # 5
```

Expected output (uv run 04_transports_client.py — starts the server automatically; full scripts below):

```text
server: notes
stdio transport: PythonStdioTransport
stdio data: 5
```

What to notice:

- **The server code does not change between transports.** The same `mcp` object and the same `add` tool answer the call over stdio here and would answer over HTTP when started with `mcp.run(transport="http", ...)`; only how the server is launched and how the client connects change. Section 2 (`01_capabilities_server.py` and `01_capabilities_client.py`) is the HTTP counterpart.
- **`PythonStdioTransport` launches the server script as a subprocess.** The client points `script_path` at `04_transports_server.py`; the server file has `if __name__ == "__main__": mcp.run(transport="stdio", show_banner=False)` and runs as a real long-running process. You can also start a stdio server directly with `uv run 04_transports_server.py` or `fastmcp run 04_transports_server.py`; with this client you only run the client because it starts the server automatically.
- **`log_file=Path("/dev/null")` hides the server's stderr banner and logs.** On a real stdio server, stderr is the right place for logs because stdout must stay clean for JSON-RPC. The [FastMCP stdio transport docs](https://gofastmcp.com/docs/clients/transports) also warn that stdio servers inherit only a small allowlist of environment variables, so pass secrets explicitly with `env=...` if a server needs them.
- **Dependencies must exist in the server's environment.** A stdio client launches the server as a separate process; here `PythonStdioTransport` uses the current project's Python, so `fastmcp` is already installed. For HTTP, the server and client are independent processes started in separate terminals, sharing only the URL and the `PORT`/`MCP_URL` configuration. [Clients and transports](/fastmcp/06-clients-and-transports/) covers remote URLs, headers and client configuration; [Your first server](/fastmcp/02-first-fastmcp-server/) builds the server itself step by step.

<details>
<summary>Full runnable script: <code>04_transports_server.py</code></summary>

```python
from fastmcp import FastMCP

mcp = FastMCP("notes")


@mcp.tool
def add(a: int, b: int) -> int:
    """Add two integers."""
    return a + b


if __name__ == "__main__":
    mcp.run(transport="stdio", show_banner=False)
```

</details>

<details>
<summary>Full runnable script: <code>04_transports_client.py</code></summary>

```python
import asyncio
from pathlib import Path

from fastmcp import Client
from fastmcp.client.transports import PythonStdioTransport


async def main() -> None:
    transport = PythonStdioTransport(
        script_path=Path(__file__).with_name("04_transports_server.py"),
        log_file=Path("/dev/null"),
    )
    async with Client(transport) as client:
        print("server:", client.server_info.name)
        print("stdio transport:", type(client.transport).__name__)
        result = await client.call_tool("add", {"a": 2, "b": 3})
        print("stdio data:", result.data)
        assert client.server_info.name == "notes"
        assert result.data == 5


asyncio.run(main())
```

</details>

---

## 6. What to take away

- **Hosts contain clients; clients connect to servers.** The client speaks MCP to one server, and the server exposes capabilities.
- **Capability negotiation comes first.** The server advertises tools, resources, prompts and optional features; the client calls only what is offered.
- **MCP is JSON-RPC 2.0.** Requests have an `id` and get one response; notifications like `notifications/initialized` and `notifications/progress` have no `id` and get no reply.
- **Tools do work, resources provide URI-addressed context, prompts render reusable messages.** Type hints and docstrings become the metadata clients and models see.
- **`stdio` is a local subprocess pipe; Streamable HTTP is a network service.** Normal lessons run the server and client as separate processes over one of those real transports; the in-process test transport is only for unit tests. The same server object works with any transport — pick the transport for deployment, not for the server logic.

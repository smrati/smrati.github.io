---
title: "FastMCP: Clients and transports"
description: Using the FastMCP Client to call tools, read resources and prompts over in-process, stdio and Streamable HTTP transports
date: 2026-12-29
sidebar:
  order: 7
---

# FastMCP: Clients and transports

> **Audience:** Anyone who has built an MCP server and now wants a Python client to call it — in tests, from a desktop-style subprocess, or over HTTP.

Part of the [FastMCP course](/fastmcp/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output shown above it.

A FastMCP server is only half the conversation. The other half is a **client**: the component that discovers tools, resources and prompts, calls them, and manages the connection to the server. FastMCP ships its own `Client` with one operations API that works identically whether the server lives in the same Python process, in a subprocess speaking stdio, or behind an HTTP URL. This lesson uses a small toy server like the one from [Your first FastMCP server](/fastmcp/02-first-fastmcp-server/) and shows each connection style in turn.

---

## Table of Contents

1. [Setup](#1-setup)
2. [The in-process client lifecycle](#2-the-in-process-client-lifecycle)
3. [Tools, resources and prompts from a client](#3-tools-resources-and-prompts-from-a-client)
4. [stdio transport](#4-stdio-transport)
5. [Streamable HTTP transport](#5-streamable-http-transport)
6. [Choosing a transport and client configs](#6-choosing-a-transport-and-client-configs)
7. [What to take away](#7-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.11 or newer (FastMCP 4.2.12 requires it) and [uv](https://docs.astral.sh/uv/).
- **No API key or model endpoint is needed.** All examples use tiny local toy servers and no model calls.

### Install dependencies

```bash
uv init fastmcp-clients-demo
cd fastmcp-clients-demo
uv add fastmcp
```

The lessons were verified with `fastmcp==4.2.12` and `mcp==2.4.1`. The HTTP lesson imports `uvicorn`, which is already installed with FastMCP's server dependencies.

:::caution
No `.env` file is needed for these lessons. If you later connect to a remote server that needs a token, read it from the environment or `.env` at runtime and never commit it; only the placeholder `your-key-here` may appear in an article.
:::

:::note
Expected outputs below were captured from actual runs of the full scripts. Every script exits cleanly: the in-process examples stop the server with the client context, the stdio example launches `sys.executable` as a subprocess that `Client` terminates, and the HTTP example runs `uvicorn` in a daemon thread on a free port and shuts it down in `finally`. Focus snippets assume the imports, server and helpers from the full script in the same section.
:::

---

## 2. The in-process client lifecycle

The fastest way to talk to a FastMCP server is to pass the server object to `Client`. No subprocess or network is involved: the client uses FastMCP's in-memory transport and shares your process's memory and environment.

`01_in_process_client.py` — focus on entering the client context, reading server metadata, and making a call:

```python
async def main():
    async with Client(mcp) as client:
        print("connected:", client.is_connected())
        print("server:", client.server_info.name)
        tools = await client.list_tools()
        result = await client.call_tool("greet", {"name": "Ada"})
        print("tool names:", [tool.name for tool in tools])
        print("result:", result.data)
        assert result.data == "Hello, Ada!"
    print("connected after exit:", client.is_connected())
```

Expected output (`uv run 01_in_process_client.py`, full script below):

```text
connected: True
server: Greeter
instructions: Use greet to say hello.
tools capability: True
tool names: ['greet']
result: Hello, Ada!
connected after exit: False
```

What to notice:

- **`async with Client(mcp)` is the lifecycle.** Entering the context connects, negotiates the protocol and populates `server_info`, `instructions` and `server_capabilities`. Leaving it closes the connection, so `is_connected()` is `False` afterwards.
- **In-process is the default for local scripts and tests.** The server shares your process and environment, so no dependency or environment setup is needed for the subprocess.
- **The client is asyncio-only.** Run calls inside `asyncio.run(...)`; the docs note trio is not supported.
- **The same methods work on every transport.** `list_tools()` and `call_tool()` here are the same calls you will make over stdio and HTTP in the next lessons.
- **An in-process server is a real MCP connection.** The script confirms the negotiated protocol and server metadata instead of calling the Python function directly.

<details>
<summary>Full runnable script: <code>01_in_process_client.py</code></summary>

```python
import asyncio

from fastmcp import Client, FastMCP

mcp = FastMCP("Greeter", instructions="Use greet to say hello.")


@mcp.tool
def greet(name: str) -> str:
    """Greet a user by name."""
    return f"Hello, {name}!"


async def main():
    async with Client(mcp) as client:
        print("connected:", client.is_connected())
        print("server:", client.server_info.name)
        print("instructions:", client.instructions)
        print("tools capability:", client.server_capabilities.tools is not None)
        tools = await client.list_tools()
        print("tool names:", [tool.name for tool in tools])
        result = await client.call_tool("greet", {"name": "Ada"})
        print("result:", result.data)
        assert client.is_connected()
        assert [tool.name for tool in tools] == ["greet"]
        assert result.data == "Hello, Ada!"
    print("connected after exit:", client.is_connected())
    assert not client.is_connected()


asyncio.run(main())
```

</details>

---

## 3. Tools, resources and prompts from a client

A client can reach all three MCP component types. Tools are discovered with `list_tools()` and executed with `call_tool()`, resources are listed with `list_resources()` and read with `read_resource()`, and prompts are listed with `list_prompts()` and rendered with `get_prompt()`.

`02_client_operations.py` — focus on calling a tool and reading a resource and prompt:

```python
async def main():
    async with Client(mcp) as client:
        result = await client.call_tool("add", {"a": 2, "b": 3})
        print("data:", result.data)
        print("content text:", result.content[0].text)
        print("structured:", result.structured_content)

        contents = await client.read_resource("shop://catalog")
        prompt = await client.get_prompt("restock", {"item": "apples"})
        print("catalog:", repr(contents[0].text))
        print("message:", prompt.messages[0].content.text)
```

Expected output (`uv run 02_client_operations.py`, full script below):

```text
tools: ['add']
data: 5
content text: 5
structured: {'result': 5}
is_error: False
resources: ['shop://catalog']
catalog: 'apple=2\npear=3'
prompts: ['restock']
message: Please restock apples.
```

What to notice:

- **A tool result has several views of the same answer.** `result.data` is the decoded Python value (`5`), `result.content` holds MCP content blocks whose first text block is `'5'`, `result.structured_content` is `{'result': 5}` for this scalar return, and `result.is_error` is `False`.
- **Resources are addressed by URI.** `list_resources()` returns metadata including the URI; `read_resource("shop://catalog")` returns contents whose `.text` is the resource body. Templated resources are listed separately with `list_resource_templates()`.
- **Prompts are rendered server-side.** `get_prompt("restock", {"item": "apples"})` runs the prompt function and returns messages; the rendered text is `Please restock apples.`
- **Discovery tells you what to call.** `list_tools()` gives names, descriptions and schemas, which is exactly what an agent framework needs before deciding which tool to call.
- **The same three operations exist on every transport.** Only the constructor passed to `Client` changes in the next lessons.

<details>
<summary>Full runnable script: <code>02_client_operations.py</code></summary>

```python
import asyncio

from fastmcp import Client, FastMCP

mcp = FastMCP("Shop")


@mcp.tool
def add(a: int, b: int) -> int:
    """Add two integers."""
    return a + b


@mcp.resource("shop://catalog")
def catalog() -> str:
    """Return the shop catalog."""
    return "apple=2\npear=3"


@mcp.prompt
def restock(item: str) -> str:
    """Draft a restock request."""
    return f"Please restock {item}."


async def main():
    async with Client(mcp) as client:
        tools = await client.list_tools()
        result = await client.call_tool("add", {"a": 2, "b": 3})
        print("tools:", [tool.name for tool in tools])
        print("data:", result.data)
        print("content text:", result.content[0].text)
        print("structured:", result.structured_content)
        print("is_error:", result.is_error)

        resources = await client.list_resources()
        contents = await client.read_resource("shop://catalog")
        print("resources:", [str(resource.uri) for resource in resources])
        print("catalog:", repr(contents[0].text))

        prompts = await client.list_prompts()
        prompt = await client.get_prompt("restock", {"item": "apples"})
        print("prompts:", [p.name for p in prompts])
        print("message:", prompt.messages[0].content.text)

        assert [tool.name for tool in tools] == ["add"]
        assert result.data == 5
        assert result.content[0].text == "5"
        assert result.structured_content == {"result": 5}
        assert result.is_error is False
        assert [str(resource.uri) for resource in resources] == ["shop://catalog"]
        assert contents[0].text == "apple=2\npear=3"
        assert [p.name for p in prompts] == ["restock"]
        assert prompt.messages[0].content.text == "Please restock apples."


asyncio.run(main())
```

</details>

---

## 4. stdio transport

**stdio** is how most desktop MCP clients launch a local server: the client starts the server as a subprocess and speaks JSON-RPC over the subprocess's stdin and stdout. With FastMCP you construct a transport that describes the command, then pass it to `Client`.

`03_stdio_transport.py` — focus on launching a server subprocess and calling it through `StdioTransport`:

```python
async def main():
    transport = StdioTransport(command=sys.executable, args=["-c", SERVER_CODE])
    async with Client(transport) as client:
        print("server:", client.server_info.name)
        result = await client.call_tool("add", {"a": 2, "b": 3})
        print("result:", result.data)
        assert result.data == 5
```

Expected output (`uv run 03_stdio_transport.py`, full script below):

```text
server: StdioDemo
result: 5
```

What to notice:

- **The client owns the subprocess lifecycle.** Entering the `async with` block starts `sys.executable -c SERVER_CODE`; leaving it terminates the subprocess, so the script exits cleanly with no background server left running.
- **The server is a complete FastMCP app in a string.** `SERVER_CODE` defines `FastMCP("StdioDemo")`, registers `add`, then calls `server.run(show_banner=False)`. In a real project this code lives in its own file, and you can pass `Client(Path("server.py"))` for automatic stdio inference (a bare string path is deprecated as of 4.0) or `StdioTransport(command="uv", args=["run", "server.py"])`.
- **stdio servers inherit only an allowlist of environment variables.** FastMCP passes `HOME`, `LOGNAME`, `PATH`, `SHELL`, `TERM` and `USER` on POSIX; anything else, including API keys, must be passed explicitly through `StdioTransport(..., env={...})`. Passing only what the server needs is safer than forwarding your whole environment.
- **Isolated client environments need the server's dependencies.** The desktop client launching your server may not be your project's virtualenv. Use `uv`, `fastmcp install claude-code server.py` (or `cursor`), or an environment spec so the server's packages are available.
- **stdout is for the protocol.** The embedded server disables the banner and sets `FASTMCP_LOG_LEVEL=ERROR` so diagnostic output does not clutter the demo; FastMCP keeps server logs on stderr when running over stdio.

<details>
<summary>Full runnable script: <code>03_stdio_transport.py</code></summary>

```python
import asyncio
import sys

from fastmcp import Client
from fastmcp.client.transports import StdioTransport

SERVER_CODE = '''
import os

os.environ["FASTMCP_LOG_LEVEL"] = "ERROR"

from fastmcp import FastMCP

server = FastMCP("StdioDemo")


@server.tool
def add(a: int, b: int) -> int:
    """Add two integers."""
    return a + b


server.run(show_banner=False)
'''


async def main():
    transport = StdioTransport(command=sys.executable, args=["-c", SERVER_CODE])
    async with Client(transport) as client:
        print("server:", client.server_info.name)
        result = await client.call_tool("add", {"a": 2, "b": 3})
        print("result:", result.data)
        assert client.server_info.name == "StdioDemo"
        assert result.data == 5


asyncio.run(main())
```

</details>

---

## 5. Streamable HTTP transport

**Streamable HTTP** is the transport for a server that runs as its own web service. The server exposes an ASGI app at a path such as `/mcp`, and `Client` connects to its URL with the same operations API.

`04_http_transport.py` — focus on serving `mcp.http_app()` on a free local port and connecting `Client` to its URL:

```python
async def main():
    port = free_port()
    app = mcp.http_app(path="/mcp")
    config = uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning")
    server = uvicorn.Server(config)
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    while not server.started:
        await asyncio.sleep(0.05)
    async with Client(f"http://127.0.0.1:{port}/mcp") as client:
        result = await client.call_tool("ping", {})
        print("result:", result.data)
```

Expected output (`uv run 04_http_transport.py`, the free port varies between runs; full script below):

```text
server: HttpDemo
result: pong
```

What to notice:

- **`mcp.http_app(path="/mcp")` turns the server into an ASGI app.** The script runs it with `uvicorn` in a daemon thread so the whole demo stays in one file, then stops it in `finally` with `server.should_exit = True` and `thread.join(timeout=5)`.
- **The URL selects the transport.** Passing `"http://127.0.0.1:<port>/mcp"` makes `Client` use Streamable HTTP automatically; server and client still negotiate protocol and metadata just like the in-process example.
- **In production the server runs separately.** Start it with `fastmcp run server.py --transport http --host 127.0.0.1 --port 8000 --path /mcp`, or mount `mcp.http_app()` in your ASGI deployment; the client only needs the URL.
- **Use an explicit transport for connection options.** `StreamableHttpTransport(url=..., headers=..., auth=..., verify=...)` handles custom headers, bearer auth, TLS settings and the SSE event size limit (`max_sse_event_size`); a bare URL keeps the defaults.
- **Streamable HTTP is the recommended remote transport.** SSE transport (`SSETransport`) exists for backward compatibility and always negotiates the handshake-era protocol; new deployments should use Streamable HTTP.

<details>
<summary>Full runnable script: <code>04_http_transport.py</code></summary>

```python
import asyncio
import socket
import threading

import uvicorn
from fastmcp import Client, FastMCP

mcp = FastMCP("HttpDemo")


@mcp.tool
def ping() -> str:
    """Return pong."""
    return "pong"


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


async def main():
    port = free_port()
    app = mcp.http_app(path="/mcp")
    config = uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning")
    server = uvicorn.Server(config)
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    while not server.started:
        await asyncio.sleep(0.05)
    try:
        async with Client(f"http://127.0.0.1:{port}/mcp") as client:
            print("server:", client.server_info.name)
            result = await client.call_tool("ping", {})
            print("result:", result.data)
            assert client.server_info.name == "HttpDemo"
            assert result.data == "pong"
    finally:
        server.should_exit = True
        thread.join(timeout=5)


asyncio.run(main())
```

</details>

---

## 6. Choosing a transport and client configs

The client API does not change across transports; what changes is who owns the server process and how it is reached.

| Transport | How to pass it to `Client` | Server lifecycle | Best for |
| --- | --- | --- | --- |
| In-process | `Client(mcp)` (a `FastMCP` instance) | Started and stopped by the client context in the same process | Tests, local scripts, quick prototypes |
| stdio | `Client(StdioTransport(command=..., args=[...]))` or `Client(Path("server.py"))` | Client launches and terminates the subprocess | Desktop/local MCP clients that start servers on demand |
| Streamable HTTP | `Client("http://host:port/mcp")` or `Client(StreamableHttpTransport(url=...))` | Runs independently as a web service | Shared or remote servers, production deployments |

For desktop clients, FastMCP can generate MCP configuration JSON for you: `fastmcp install mcp-json server.py` prints a server entry mapping the server name to its `command` and `args`, and `fastmcp install claude-code server.py` or `fastmcp install cursor server.py` writes the server into that client's configuration. You can also pass a config dictionary directly to `Client`: under `mcpServers`, a local server has `command` and `args`, and a remote server has `url`; with multiple servers, tool and resource names are prefixed by the server name. The CLI can inspect and call a server without writing Python at all: `fastmcp list server.py` lists tools, and `fastmcp call server.py add a=2 b=3` calls `add` on a stdio server.

To go deeper on testing these connections, see [Testing MCP servers](/fastmcp/07-testing-mcp-servers/); for deploying the HTTP server beyond your laptop, see [Deployment and production](/fastmcp/13-deployment-production/).

---

## 7. What to take away

- **`async with Client(mcp)` wraps the whole connection lifecycle.** Metadata and capabilities exist only while connected; the client requires asyncio.
- **One operations API covers every transport.** `list_tools`, `call_tool`, `list_resources`, `read_resource`, `list_prompts` and `get_prompt` work the same in-process, over stdio and over Streamable HTTP.
- **Tool results expose raw content and decoded data.** Use `result.data` for Python values, `result.content` for MCP content blocks and `result.structured_content` for the structured payload; check `result.is_error` for errors.
- **Choose the transport for the deployment.** In-process for tests and scripts, stdio when a local client launches the server subprocess, and Streamable HTTP when the server is a shared web service. Remember stdio subprocesses only inherit an allowlisted environment unless you pass `env=`.
- **Context callbacks are client construction options.** The `log_handler`, `progress_handler`, `elicitation_handler` and `sampling_handler` hooks from [Context and interactions](/fastmcp/05-context-and-interactions/) attach to the same `Client`, whichever transport it uses.

---
title: "FastMCP: Clients and transports"
description: Using the FastMCP Client to call tools, read resources and prompts over stdio and Streamable HTTP transports
date: 2026-12-29
sidebar:
  order: 7
---

# FastMCP: Clients and transports

> **Audience:** Anyone who has built an MCP server and now wants a Python client to call it — from a desktop-style subprocess or over HTTP.

Part of the [FastMCP course](/fastmcp/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output shown above it.

A FastMCP server is only half the conversation. The other half is a **client**: the component that discovers tools, resources and prompts, calls them, and manages the connection to the server. In a real system the server and client are **separate processes and usually separate projects**: the server is an executable speaking stdio or an HTTP service, and the client lives wherever the agent or desktop app runs. FastMCP ships its own `Client` with one operations API that works identically over stdio and Streamable HTTP. Each lesson below therefore uses two files in the same demo project — `NN_topic_server.py` and `NN_topic_client.py` — so you can run them without creating two `uv` projects. In production the server can be packaged and deployed independently.

---

## Table of Contents

1. [Setup](#1-setup)
2. [The client lifecycle](#2-the-client-lifecycle)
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

The lessons were verified with `fastmcp==4.2.12` and `mcp==2.4.1`. The HTTP lesson uses FastMCP's built-in HTTP transport, which serves the ASGI app with `uvicorn` from FastMCP's server dependencies; you do not need to import `uvicorn` yourself.

:::caution
No `.env` file is needed for these lessons. If you later connect to a remote server that needs a token, read it from the environment or `.env` at runtime and never commit it; only the placeholder `your-key-here` may appear in an article.
:::

:::note
Expected outputs below were captured from actual runs of the full scripts and show the **client's stdout**. For stdio lessons, save the `*_server.py` and `*_client.py` files in the same directory and run only the client: it starts the server automatically. For the HTTP lesson, run the server in terminal 1 and the client in terminal 2 (both default to port `8000`; set `PORT` for the server and `MCP_URL` for the client if you choose another port). FastMCP may print startup logs on stderr; they do not affect stdout. Focus snippets assume the imports, path constants and setup from the full client script in the same section.
:::

---

## 2. The client lifecycle

A client connects to a separately running server and holds that connection open inside an async context. In this first stdio lesson, the server is a tiny `Greeter` app in its own file, and the client launches it as a subprocess with `PythonStdioTransport`.

`01_client_lifecycle_client.py` — focus on entering the client context, reading server metadata, and making a call (assumes `SERVER`, `Client` and `PythonStdioTransport` from the full script):

```python
async def main():
    transport = PythonStdioTransport(script_path=SERVER, python_cmd=sys.executable)
    async with Client(transport) as client:
        print("connected:", client.is_connected())
        print("server:", client.server_info.name)
        tools = await client.list_tools()
        result = await client.call_tool("greet", {"name": "Ada"})
        print("tool names:", [tool.name for tool in tools])
        print("result:", result.data)
        assert result.data == "Hello, Ada!"
    print("connected after exit:", client.is_connected())
```

Expected output (`uv run 01_client_lifecycle_client.py` — starts the server automatically; full scripts below):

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

- **The server and client are separate processes.** `01_client_lifecycle_server.py` is a complete FastMCP app with a stdio entrypoint; `01_client_lifecycle_client.py` never imports the server object and only knows the path to its script.
- **`async with Client(transport)` is the lifecycle.** Entering the context starts the subprocess, connects, negotiates the protocol and populates `server_info`, `instructions` and `server_capabilities`. Leaving it closes the connection and terminates the subprocess, so `is_connected()` is `False` afterwards.
- **`PythonStdioTransport` resolves the server relative to the client file.** `Path(__file__).with_name("01_client_lifecycle_server.py")` finds the sibling script regardless of your current working directory. `python_cmd=sys.executable` launches the server in the same `uv` environment as the client.
- **The client is asyncio-only.** Run calls inside `asyncio.run(...)`; the docs note trio is not supported.
- **The same methods work on every transport.** `list_tools()` and `call_tool()` here are the same calls you will make with the other transports in the next lessons.
- **An MCP connection is not a direct Python call.** `Client` still negotiates capabilities and exchanges MCP messages over the subprocess's stdin and stdout; it just does not share memory with the server.

<details>
<summary>Full runnable script: <code>01_client_lifecycle_server.py</code></summary>

```python
from fastmcp import FastMCP

mcp = FastMCP("Greeter", instructions="Use greet to say hello.")


@mcp.tool
def greet(name: str) -> str:
    """Greet a user by name."""
    return f"Hello, {name}!"


if __name__ == "__main__":
    mcp.run(transport="stdio", show_banner=False)
```

</details>

<details>
<summary>Full runnable script: <code>01_client_lifecycle_client.py</code></summary>

```python
import asyncio
import sys
from pathlib import Path

from fastmcp import Client
from fastmcp.client.transports import PythonStdioTransport

SERVER = Path(__file__).with_name("01_client_lifecycle_server.py")


async def main():
    transport = PythonStdioTransport(script_path=SERVER, python_cmd=sys.executable)
    async with Client(transport) as client:
        print("connected:", client.is_connected())
        print("server:", client.server_info.name)
        print("instructions:", client.instructions)
        print("tools capability:", client.server_capabilities.tools is not None)
        tools = await client.list_tools()
        print("tool names:", [tool.name for tool in tools])
        result = await client.call_tool("greet", {"name": "Ada"})
        print("result:", result.data)
        assert client.is_connected()
        assert client.server_info.name == "Greeter"
        assert [tool.name for tool in tools] == ["greet"]
        assert result.data == "Hello, Ada!"
    print("connected after exit:", client.is_connected())
    assert not client.is_connected()


asyncio.run(main())
```

</details>

---

## 3. Tools, resources and prompts from a client

A client can reach all three MCP component types. Tools are discovered with `list_tools()` and executed with `call_tool()`, resources are listed with `list_resources()` and read with `read_resource()`, and prompts are listed with `list_prompts()` and rendered with `get_prompt()`. The server file registers all three and runs over stdio; the client connects to it with `PythonStdioTransport`.

`02_client_operations_client.py` — focus on calling a tool and reading a resource and prompt (assumes `SERVER`, `Client` and `PythonStdioTransport` from the full script):

```python
async def main():
    transport = PythonStdioTransport(script_path=SERVER, python_cmd=sys.executable)
    async with Client(transport) as client:
        result = await client.call_tool("add", {"a": 2, "b": 3})
        print("data:", result.data)
        print("content text:", result.content[0].text)
        print("structured:", result.structured_content)

        contents = await client.read_resource("shop://catalog")
        prompt = await client.get_prompt("restock", {"item": "apples"})
        print("catalog:", repr(contents[0].text))
        print("message:", prompt.messages[0].content.text)
```

Expected output (`uv run 02_client_operations_client.py` — starts the server automatically; full scripts below):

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
- **Prompts are rendered server-side.** `get_prompt("restock", {"item": "apples"})` runs the prompt function in the server process and returns messages; the rendered text is `Please restock apples.`
- **Discovery tells you what to call.** `list_tools()` gives names, descriptions and schemas, which is exactly what an agent framework needs before deciding which tool to call.
- **The same three operations exist on every transport.** The server registered them once; only the transport passed to `Client` changes between stdio and HTTP.

<details>
<summary>Full runnable script: <code>02_client_operations_server.py</code></summary>

```python
from fastmcp import FastMCP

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


if __name__ == "__main__":
    mcp.run(transport="stdio", show_banner=False)
```

</details>

<details>
<summary>Full runnable script: <code>02_client_operations_client.py</code></summary>

```python
import asyncio
import sys
from pathlib import Path

from fastmcp import Client
from fastmcp.client.transports import PythonStdioTransport

SERVER = Path(__file__).with_name("02_client_operations_server.py")


async def main():
    transport = PythonStdioTransport(script_path=SERVER, python_cmd=sys.executable)
    async with Client(transport) as client:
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

**stdio** is how most desktop MCP clients launch a local server: the client starts the server as a subprocess and speaks JSON-RPC over the subprocess's stdin and stdout. Here the server is a real file, `03_stdio_transport_server.py`, and the client constructs `StdioTransport` from the command and arguments that launch it. `PythonStdioTransport` from the previous lessons is a convenience wrapper around the same idea for Python scripts.

`03_stdio_transport_client.py` — focus on launching the server file with `StdioTransport` and calling it through `Client` (assumes `SERVER`, `sys`, `Client` and `StdioTransport` from the full script):

```python
async def main():
    transport = StdioTransport(command=sys.executable, args=[str(SERVER)])
    async with Client(transport) as client:
        print("server:", client.server_info.name)
        result = await client.call_tool("add", {"a": 2, "b": 3})
        print("result:", result.data)
        assert client.server_info.name == "StdioDemo"
        assert result.data == 5
```

Expected output (`uv run 03_stdio_transport_client.py` — starts the server automatically; full scripts below):

```text
server: StdioDemo
result: 5
```

What to notice:

- **The client owns the subprocess lifecycle.** Entering the `async with` block starts `sys.executable <path>/03_stdio_transport_server.py`; leaving it terminates the subprocess, so the script exits cleanly with no background server left running.
- **The server is a complete standalone FastMCP app.** `03_stdio_transport_server.py` defines `FastMCP("StdioDemo")`, registers `add`, and calls `mcp.run(transport="stdio", show_banner=False)` under `if __name__ == "__main__":`. FastMCP 4.2.12 accepts `transport="stdio"` and `show_banner=False` on `mcp.run()`.
- **`PythonStdioTransport` is the Python-script shortcut.** Earlier lessons used `PythonStdioTransport(script_path=..., python_cmd=sys.executable)`; `StdioTransport(command=..., args=[...])` works for any executable, and `Client(Path("03_stdio_transport_server.py"))` infers stdio from a script path (a bare string path is deprecated as of FastMCP 4.0).
- **stdio servers inherit only an allowlist of environment variables.** FastMCP passes `HOME`, `LOGNAME`, `PATH`, `SHELL`, `TERM` and `USER` on POSIX; anything else, including API keys, must be passed explicitly through `StdioTransport(..., env={...})`. Passing only what the server needs is safer than forwarding your whole environment.
- **Isolated client environments need the server's dependencies.** The desktop client launching your server may not be your project's virtualenv. Use `uv`, `fastmcp install claude-code server.py` (or `cursor`), or an environment spec so the server's packages are available.
- **stdout is for the protocol.** Keep the banner off with `show_banner=False` and send diagnostics to stderr (FastMCP's startup log goes to stderr), never `print()` inside a stdio server.

<details>
<summary>Full runnable script: <code>03_stdio_transport_server.py</code></summary>

```python
from fastmcp import FastMCP

mcp = FastMCP("StdioDemo")


@mcp.tool
def add(a: int, b: int) -> int:
    """Add two integers."""
    return a + b


if __name__ == "__main__":
    mcp.run(transport="stdio", show_banner=False)
```

</details>

<details>
<summary>Full runnable script: <code>03_stdio_transport_client.py</code></summary>

```python
import asyncio
import sys
from pathlib import Path

from fastmcp import Client
from fastmcp.client.transports import StdioTransport

SERVER = Path(__file__).with_name("03_stdio_transport_server.py")


async def main():
    transport = StdioTransport(command=sys.executable, args=[str(SERVER)])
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

**Streamable HTTP** is the transport for a server that runs as its own web service. The server process binds a local port and exposes an MCP endpoint at `/mcp`; the client connects to its URL with the same operations API. Run the server in terminal 1 and the client in terminal 2.

`04_http_transport_client.py` — focus on connecting `Client` to the server URL from `MCP_URL` (assumes `os` and `Client` from the full script):

```python
async def main():
    url = os.environ.get(
        "MCP_URL", f"http://127.0.0.1:{os.environ.get('PORT', '8000')}/mcp"
    )
    async with Client(url) as client:
        print("server:", client.server_info.name)
        result = await client.call_tool("ping", {})
        print("result:", result.data)
        assert result.data == "pong"
```

Expected output (terminal 1: `uv run 04_http_transport_server.py`; terminal 2: `uv run 04_http_transport_client.py` — full scripts below):

```text
server: HttpDemo
result: pong
```

What to notice:

- **The server reads `PORT` and runs FastMCP's HTTP transport.** `04_http_transport_server.py` uses `PORT=int(os.environ.get("PORT", "8000"))`, binds `127.0.0.1`, and calls `mcp.run(transport="http", host="127.0.0.1", port=port, show_banner=False)`. In FastMCP 4.2.12 that serves Streamable HTTP at `http://127.0.0.1:<port>/mcp` (the `streamable-http` transport name is also accepted).
- **The URL selects the transport.** Passing `"http://127.0.0.1:<port>/mcp"` makes `Client` use Streamable HTTP automatically; server and client still negotiate protocol and metadata just like over stdio. The client reads `MCP_URL` if set, otherwise it builds the URL from `PORT` (default `8000`).
- **In production the server runs separately.** Start the same server with `fastmcp run 04_http_transport_server.py --transport http --host 127.0.0.1 --port 8000 --path /mcp`, or mount `mcp.http_app(path="/mcp")` in your ASGI deployment; the client only needs the URL.
- **Use an explicit transport for connection options.** `StreamableHttpTransport(url=..., headers=..., auth=..., verify=..., max_sse_event_size=...)` handles custom headers, bearer auth, TLS settings and the SSE event size limit; a bare URL keeps the defaults.
- **Streamable HTTP is the recommended remote transport.** SSE transport (`SSETransport`) exists for backward compatibility and always negotiates the handshake-era protocol; new deployments should use Streamable HTTP.
- **Server logs stay on the server terminal.** Startup and request logs from FastMCP/uvicorn appear on the server's stderr/stdout; the client's stdout contains only the lines shown above.

<details>
<summary>Full runnable script: <code>04_http_transport_server.py</code></summary>

```python
import os

from fastmcp import FastMCP

mcp = FastMCP("HttpDemo")


@mcp.tool
def ping() -> str:
    """Return pong."""
    return "pong"


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "8000"))
    mcp.run(transport="http", host="127.0.0.1", port=port, show_banner=False)
```

</details>

<details>
<summary>Full runnable script: <code>04_http_transport_client.py</code></summary>

```python
import asyncio
import os

from fastmcp import Client


async def main():
    url = os.environ.get(
        "MCP_URL", f"http://127.0.0.1:{os.environ.get('PORT', '8000')}/mcp"
    )
    async with Client(url) as client:
        print("server:", client.server_info.name)
        result = await client.call_tool("ping", {})
        print("result:", result.data)
        assert client.server_info.name == "HttpDemo"
        assert result.data == "pong"


asyncio.run(main())
```

</details>

---

## 6. Choosing a transport and client configs

The client API does not change across transports; what changes is who owns the server process and how it is reached.

| Transport | How to pass it to `Client` | Server lifecycle | Best for |
| --- | --- | --- | --- |
| In-process | `Client(mcp)` (a `FastMCP` instance) | Started and stopped by the client context in the same process | Fast unit tests only (see [Testing MCP servers](/fastmcp/07-testing-mcp-servers/)); not used in this lesson |
| stdio | `Client(PythonStdioTransport(script_path=Path(...), python_cmd=sys.executable))`, `Client(StdioTransport(command=..., args=[...]))` or `Client(Path("server.py"))` | Client launches and terminates the subprocess | Desktop/local MCP clients that start servers on demand |
| Streamable HTTP | `Client("http://host:port/mcp")` or `Client(StreamableHttpTransport(url=...))` | Runs independently as a web service | Shared or remote servers, production deployments |

For desktop clients, FastMCP can generate MCP configuration JSON for you. Running `fastmcp install mcp-json 01_client_lifecycle_server.py` prints a server entry for the `Greeter` server with the shape `{"command": "uv", "args": ["run", "--with", "fastmcp", "fastmcp", "run", "<path>/01_client_lifecycle_server.py"]}` (verified with FastMCP 4.2.12), and `fastmcp install claude-code 01_client_lifecycle_server.py` or `fastmcp install cursor 01_client_lifecycle_server.py` writes the server into that client's configuration (`fastmcp install --help` also lists `claude-desktop`, `codex-cli`, `gemini-cli`, `goose` and `stdio`). You can also pass a config dictionary directly to `Client`: under `mcpServers`, a local server has `command` and `args`, and a remote server has `url`; with multiple servers, tool and resource names are prefixed by the server name. The CLI can inspect and call a server without writing Python at all: `fastmcp list 02_client_operations_server.py` lists the `add` tool, and `fastmcp call 02_client_operations_server.py add a=2 b=3` calls `add` on the stdio server and prints `{"result": 5}` (verified with FastMCP 4.2.12).

To go deeper on testing these connections, see [Testing MCP servers](/fastmcp/07-testing-mcp-servers/); for deploying the HTTP server beyond your laptop, see [Deployment and production](/fastmcp/13-deployment-production/).

---

## 7. What to take away

- **Servers and clients are separate processes.** Each lesson uses a complete `*_server.py` entrypoint and a `*_client.py` that connects over a real transport; production deployments can package and ship them independently.
- **`async with Client(transport)` wraps the whole connection lifecycle.** Metadata and capabilities exist only while connected; the client requires asyncio. For stdio, entering the context starts the server subprocess and leaving it terminates the subprocess.
- **One operations API covers every transport.** `list_tools`, `call_tool`, `list_resources`, `read_resource`, `list_prompts` and `get_prompt` work the same over stdio and Streamable HTTP.
- **Tool results expose raw content and decoded data.** Use `result.data` for Python values, `result.content` for MCP content blocks and `result.structured_content` for the structured payload; check `result.is_error` for errors.
- **Choose the transport for the deployment.** stdio when a local client launches the server subprocess, Streamable HTTP when the server is a shared web service, and in-process `Client(mcp)` only for fast unit tests. Remember stdio subprocesses only inherit an allowlisted environment unless you pass `env=`.
- **Context callbacks are client construction options.** The `log_handler`, `progress_handler`, `elicitation_handler` and `sampling_handler` hooks from [Context and interactions](/fastmcp/05-context-and-interactions/) attach to the same `Client`, whichever transport it uses.

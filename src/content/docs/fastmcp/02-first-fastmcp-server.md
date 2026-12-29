---
title: "FastMCP: Your first server"
description: "Build a first FastMCP server with a typed @mcp.tool, call it through the in-process client, inspect its generated schema and validation errors, and run it over stdio"
date: 2026-12-29
sidebar:
  order: 3
---

# FastMCP: Your first server

> **Audience:** AI engineers ready to build their first FastMCP server and call it from a client.

Part of the [FastMCP course](/fastmcp/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output shown above it.

This tutorial builds one tiny server in three steps: define a typed tool on a `FastMCP` object and call it in-process, look at the schema FastMCP generates and what happens when arguments are invalid, then run the same server as a real stdio subprocess and connect to it with FastMCP's client. No model, no API key and no `.env` file are needed.

---

## Table of Contents

1. [Setup](#1-setup)
2. [Define a server and a tool](#2-define-a-server-and-a-tool)
3. [Inspect the schema and validation errors](#3-inspect-the-schema-and-validation-errors)
4. [Run the server over stdio](#4-run-the-server-over-stdio)
5. [What to take away](#5-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.11 or newer (FastMCP 4.2.12 requires `>=3.11`)
- [uv](https://docs.astral.sh/uv/) (or pip/venv — the imports are the same)
- **No API key, model endpoint or `.env` file is needed.** These scripts define a local server and call it with no model and no network.

### Install dependencies

```bash
uv init fastmcp-first-server
cd fastmcp-first-server
uv add fastmcp
```

:::caution
These lessons need no `.env` file and no API key. If you extend an example to call a model, keep credentials in `.env`, add it to `.gitignore`, and never commit that file or paste a real key into code.
:::

:::note
The expected outputs below were captured from actual runs of the full scripts with `fastmcp==4.2.12`, `mcp==2.4.1` and Python 3.14. Each full script includes `assert` lines for deterministic verification. Focus snippets are excerpts from the same section's full script and assume the imports and `mcp` server object it defines. The scripts use FastMCP's in-process client and a local stdio subprocess, so they exit cleanly with no server left running.
:::

---

## 2. Define a server and a tool

`FastMCP("notes")` creates the server object. Everything a client can see hangs off it: `@mcp.tool` registers a Python function as a callable tool, and the client discovers it with `list_tools()` and runs it with `call_tool()`.

The tool's **type hints** become the input schema, and its **docstring** becomes the description shown to models and clients. Write both for the model: say what the tool does, what each argument means, and when to call it.

`01_first_tool.py` — focus on a typed tool and calling it through the in-process `Client`:

```python
@mcp.tool
def add(a: int, b: int) -> int:
    """Add two integers."""
    return a + b

async def main() -> None:
    async with Client(mcp) as client:
        result = await client.call_tool("add", {"a": 2, "b": 3})
        print(result.data)  # 5
```

Expected output (`uv run 01_first_tool.py`, no API key needed, deterministic, full script below):

```text
is_error: False
data: 5
structured_content: {'result': 5}
text: 5
```

What to notice:

- **`mcp = FastMCP("notes")` is the server.** The name is part of the server metadata clients see; every decorator below registers a primitive on this object.
- **`@mcp.tool` registers `add` by its function name.** The tool name is `add`; the parameter names `a` and `b` and their `int` hints become a JSON schema with two required integer fields.
- **The result is structured even for a plain `int` return.** FastMCP wraps the scalar `5` as `structured_content == {"result": 5}` (its `x-fastmcp-wrap-result` convention) and also puts `"5"` in a text content block. `result.data` is the convenient Python value `5`, and `result.is_error` is `False`.
- **`Client(mcp)` runs in-process.** No subprocess is launched and no server is started; the client exercises the server object directly, which makes this the fastest way to test a tool. Section 4 runs the same server as a real stdio process.
- **Requirement:** `async with Client(mcp)` and `call_tool()` are async, so the full script runs `main()` with `asyncio.run()`. The script asserts the flag, the data, the structured payload and the text block.

<details>
<summary>Full runnable script: <code>01_first_tool.py</code></summary>

```python
import asyncio

from fastmcp import Client, FastMCP

mcp = FastMCP("notes")


@mcp.tool
def add(a: int, b: int) -> int:
    """Add two integers."""
    return a + b


async def main() -> None:
    async with Client(mcp) as client:
        result = await client.call_tool("add", {"a": 2, "b": 3})
        print("is_error:", result.is_error)
        print("data:", result.data)
        print("structured_content:", result.structured_content)
        print("text:", result.content[0].text)
        assert result.is_error is False
        assert result.data == 5
        assert result.structured_content == {"result": 5}
        assert result.content[0].text == "5"


asyncio.run(main())
```

</details>

---

## 3. Inspect the schema and validation errors

A client never sees your function body. It sees the **tool schema** that FastMCP builds from the signature: the tool name, description and JSON schema for the arguments. When a caller sends arguments that do not match that schema, validation fails before the function runs.

`02_schema_validation.py` — focus on reading the schema and catching a validation failure:

```python
async def main() -> None:
    async with Client(mcp) as client:
        tool = (await client.list_tools())[0]
        print(tool.input_schema)
        try:
            await client.call_tool("add", {"a": "two", "b": 3})
        except ToolError as exc:
            lines = str(exc).splitlines()
            print(type(exc).__name__, lines[1].strip(), "|", lines[2].strip().split(" [type=")[0])
```

Expected output (`uv run 02_schema_validation.py`, no API key needed, deterministic, full script below):

```text
name: add
description: Add two integers.
input schema: {'type': 'object', 'additionalProperties': False, 'properties': {'a': {'type': 'integer'}, 'b': {'type': 'integer'}}, 'required': ['a', 'b']}
call ok: 5
error type: ToolError
error field: a
error reason: Input should be a valid integer, unable to parse string as an integer
```

What to notice:

- **The schema is generated from the type hints.** `input_schema` is a JSON Schema object: both `a` and `b` are `integer`, both are listed in `required`, and `additionalProperties` is `False`. Rename a parameter or change a type hint and this schema changes with it.
- **The docstring is the tool description.** `description: Add two integers.` is exactly what a model reads when deciding whether to call `add`.
- **Validation happens before your code runs.** Passing `"two"` for the `int` parameter raises `fastmcp.exceptions.ToolError` on the client; Pydantic reports the field `a` and the reason `Input should be a valid integer, unable to parse string as an integer`. Over the raw protocol this comes back as a tool result with `isError: true`, which FastMCP's client surfaces as `ToolError`.
- **Only stable lines are printed.** The full `ToolError` string also includes a Pydantic version and documentation URL; the script splits the message and prints just the error type, field and reason so the expected output stays readable and deterministic. The tool's own validation warning is suppressed with `logging.getLogger("fastmcp.server.server").setLevel(logging.CRITICAL)`.
- **The valid call still works.** Calling `add` with `2` and `3` returns `ok.data == 5`; the script asserts the schema fields and both calls. [Tools in depth](/fastmcp/04-tools-in-depth/) covers Pydantic models, custom error handling and async tools.

<details>
<summary>Full runnable script: <code>02_schema_validation.py</code></summary>

```python
import asyncio
import logging

from fastmcp import Client, FastMCP
from fastmcp.exceptions import ToolError

logging.getLogger("fastmcp.server.server").setLevel(logging.CRITICAL)

mcp = FastMCP("notes")


@mcp.tool
def add(a: int, b: int) -> int:
    """Add two integers."""
    return a + b


async def main() -> None:
    async with Client(mcp) as client:
        tool = (await client.list_tools())[0]
        print("name:", tool.name)
        print("description:", tool.description)
        print("input schema:", tool.input_schema)

        ok = await client.call_tool("add", {"a": 2, "b": 3})
        print("call ok:", ok.data)

        try:
            await client.call_tool("add", {"a": "two", "b": 3})
        except ToolError as exc:
            lines = str(exc).splitlines()
            print("error type:", type(exc).__name__)
            print("error field:", lines[1].strip())
            print("error reason:", lines[2].strip().split(" [type=")[0])

        assert tool.name == "add"
        assert tool.description == "Add two integers."
        assert tool.input_schema["properties"]["a"] == {"type": "integer"}
        assert tool.input_schema["required"] == ["a", "b"]
        assert ok.data == 5


asyncio.run(main())
```

</details>

---

## 4. Run the server over stdio

The in-process client is great for testing, but real MCP clients — IDEs, desktop apps, agents — usually launch your server as a subprocess and talk to it over **stdio**. Calling `mcp.run(transport="stdio")` starts the server on stdin/stdout; the client starts the process, performs the JSON-RPC handshake and calls tools over the pipe.

For a server-only file, the usual entry point is `if __name__ == "__main__": mcp.run(transport="stdio")`. Run it with `uv run server.py`, or launch it through the CLI with `fastmcp run server.py`; use `fastmcp run server.py --transport http` when you want the Streamable HTTP transport instead. The [FastMCP running-server docs](https://gofastmcp.com/docs/deployment/running-server) cover the transport options. The full script below puts the same call behind a `--serve` flag so one file can act as both the server subprocess and the client that connects to it, and exits cleanly when run with `uv run 03_run_stdio.py`.

`03_run_stdio.py` — focus on a FastMCP client launching the server over stdio:

```python
async def main() -> None:
    transport = PythonStdioTransport(
        Path(__file__), args=["--serve"], log_file=Path("/dev/null")
    )
    async with Client(transport) as client:
        result = await client.call_tool("add", {"a": 2, "b": 3})
        print(result.data)  # 5
```

Expected output (`uv run 03_run_stdio.py`, no API key needed, deterministic, full script below):

```text
server: notes
transport: PythonStdioTransport
data: 5
```

What to notice:

- **The server runs in a separate process.** `PythonStdioTransport` starts `python 03_run_stdio.py --serve`; that branch calls `mcp.run(transport="stdio")` and serves stdin/stdout until the client closes the connection. The client side of the file connects to it and gets `data: 5` from the same `add` tool.
- **The transport class tells you how you are connected.** `client.transport` is `PythonStdioTransport`; with `Client(mcp)` from section 2 it would be the in-process `FastMCPTransport`. The server's name, `notes`, still comes through the protocol handshake.
- **Server output must not pollute stdout.** `log_file=Path("/dev/null")` discards the server's stderr (the FastMCP banner and startup logs) so this script's stdout is clean; in a real server keep logs on stderr and never print them to stdout.
- **A stdio client needs the server's dependencies in the environment it launches.** Here `PythonStdioTransport` uses the current project's Python, so `fastmcp` is available. When another host launches your server, make sure FastMCP and your dependencies are installed in that environment (for example via a `uv` project).
- **Next steps:** [Resources and prompts](/fastmcp/03-resources-and-prompts/) adds the other two primitives to this server; [Clients and transports](/fastmcp/06-clients-and-transports/) covers HTTP URLs, headers and client configuration in detail.

<details>
<summary>Full runnable script: <code>03_run_stdio.py</code></summary>

```python
import asyncio
import sys
from pathlib import Path

from fastmcp import Client, FastMCP
from fastmcp.client.transports import PythonStdioTransport

mcp = FastMCP("notes")


@mcp.tool
def add(a: int, b: int) -> int:
    """Add two integers."""
    return a + b


if "--serve" in sys.argv:
    mcp.run(transport="stdio")
    raise SystemExit


async def main() -> None:
    transport = PythonStdioTransport(
        Path(__file__), args=["--serve"], log_file=Path("/dev/null")
    )
    async with Client(transport) as client:
        print("server:", client.server_info.name)
        print("transport:", type(client.transport).__name__)
        result = await client.call_tool("add", {"a": 2, "b": 3})
        print("data:", result.data)
        assert client.server_info.name == "notes"
        assert result.data == 5


asyncio.run(main())
```

</details>

---

## 5. What to take away

- **`FastMCP("name")` is the server object.** Decorators register primitives on it; type hints and docstrings describe them to clients and models.
- **A typed tool is a schema.** `@mcp.tool` turns a function signature into JSON Schema and its docstring into the description; design both for the model.
- **Validate through the client.** `call_tool()` returns structured content and `.data`; invalid arguments raise `ToolError` before the tool body runs.
- **Test in-process first, then connect over a transport.** `Client(mcp)` is fast and local; `mcp.run(transport="stdio")` with a stdio client runs the same server the way real MCP hosts do.
- **Keep stdout for protocol messages.** Logs belong on stderr, and a stdio server's environment must contain its dependencies.

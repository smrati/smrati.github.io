---
title: "FastMCP: Testing MCP servers"
description: "Testing FastMCP servers with fast in-process unit tests and a real stdio process smoke test, using plain Python asserts, error paths and test doubles"
date: 2026-12-29
sidebar:
  order: 8
---

# FastMCP: Testing MCP servers

> **Audience:** Anyone who has built a FastMCP server and wants fast, deterministic tests that catch schema, error and wiring bugs before deploying.

Part of the [FastMCP course](/fastmcp/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output shown above it.

MCP servers are ordinary Python objects, so most of your tests do not need a subprocess, a port or a model. FastMCP's `Client` can talk to your server over an in-memory transport using the same protocol methods real clients use. This tutorial labels those **fast in-process unit tests** clearly, then adds a **real process smoke test** with separate `04_stdio_smoke_test_server.py` and `04_stdio_smoke_test_client.py` files: the client launches the server as a subprocess over stdio. In production the server and client are separate processes and usually separate projects; the smoke test mirrors that boundary.

---

## Table of Contents

1. [Setup](#1-setup)
2. [Test a server in-process](#2-test-a-server-in-process)
3. [Test validation and error paths](#3-test-validation-and-error-paths)
4. [Test an LLM-backed tool with a fake](#4-test-an-llm-backed-tool-with-a-fake)
5. [Smoke-test the stdio transport](#5-smoke-test-the-stdio-transport)
6. [What to take away](#6-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.10 or newer (FastMCP 4.2.12 is used throughout the course)
- [uv](https://docs.astral.sh/uv/)
- **No API key or `.env` file is needed** — every lesson here runs offline and deterministically.

### Install dependencies

```bash
uv init fastmcp-testing-demo
cd fastmcp-testing-demo
uv add fastmcp
```

No test framework is required. The full scripts use `asyncio.run`, plain `assert` statements and a short `PASS:` line, so you can run them directly with `uv run`. If your project uses pytest, the same `Client(mcp)` pattern works inside async tests; install and configure pytest-asyncio in your own project when you want test-runner features such as discovery and fixtures. The testing patterns here match the [FastMCP testing documentation](https://gofastmcp.com/docs/servers/testing).

:::caution
These lessons never call a real model and never need credentials. Do not paste real API keys or secrets into test fixtures, mock data or tool definitions.
:::

:::note
All expected outputs below are deterministic and come from actual runs of the full scripts on this page; this page has no model calls, so there is no wording variation. Lessons 2–4 are **fast in-process unit tests**: passing the `FastMCP` server object directly to `Client(mcp)` uses FastMCP's in-memory transport, which starts the server lifespan when the client connects and shuts it down when the client exits. Lesson 5 is a **real process smoke test** with separate server and client files: the client spawns the server over stdio and exits cleanly.
:::

The table below summarizes where each test style fits:

| Test style | Transport | Relative speed | Catches |
| --- | --- | --- | --- |
| Fast in-process unit test: `Client(mcp)` | In-memory | Fastest | Tool, resource and prompt behavior; schemas; errors; lifespan |
| Fast in-process unit test: fake dependency + `Client(mcp)` | In-memory | Fastest | Prompt construction and wrapper logic without real LLM calls |
| Subprocess smoke test (separate server/client files) | stdio | Slower | Startup, imports, environment and wire-level stdio behavior |
| HTTP app test | ASGI / HTTP | Medium | Middleware, auth, headers and HTTP session behavior |

Lessons 2–4 run directly with `uv run <test>.py` and define their server fixture inline for brevity. Lesson 5 uses two files: save `04_stdio_smoke_test_server.py` and `04_stdio_smoke_test_client.py` in the same directory and run only the client; it starts the server automatically.

---

## 2. Test a server in-process

**Fast in-process unit test pattern.** Pass the server object straight to `Client`. Calls still go through the MCP protocol — `list_tools`, `call_tool`, `read_resource` and `get_prompt` — but there is no subprocess and no network port. Assert on the contracts clients depend on: tool names, result data, resource text and prompt messages. For brevity the test script defines the server fixture inline; in your project you can import the `mcp` object from a separate server module.

`01_in_process_test.py` — focus on connecting an in-process client and asserting on its protocol results (assumes the server objects defined in the full script):

```python
async def main():
    async with Client(mcp) as client:
        names = [t.name for t in await client.list_tools()]
        assert names == ["add"]

        result = await client.call_tool("add", {"a": 2, "b": 3})
        assert result.data == 5 and result.is_error is False

        text = (await client.read_resource("notes://welcome"))[0].text
        assert text == "Welcome to the library."

        prompt = await client.get_prompt("review", {"topic": "mcp"})
        message = prompt.messages[0].content.text
        assert message == "Review this topic: mcp"
```

Expected output (`uv run 01_in_process_test.py` — fast in-process unit test, run directly; full script below):

```text
tools: ['add']
call_tool: 5 is_error: False
resource: Welcome to the library.
prompt: Review this topic: mcp
PASS: in-process client test
```

What to notice:

- **`async with Client(mcp)` uses the in-memory transport.** There is no port, subprocess or extra dependency, so tests are fast and failures point straight at your server code.
- **`list_tools()` checks the public contract.** Tool names, descriptions and input schemas are what models and clients see; assert at least the names and key schema fields you rely on.
- **`call_tool()` returns a result object.** `.data` holds the unwrapped Python value for structured results (here `5`), `.is_error` is `False` on success, and `.structured_content` contains the raw structured payload.
- **Resources and prompts follow the same client pattern.** `read_resource` returns a list of contents (text is at `[0].text`), and `get_prompt` returns messages whose text is at `messages[0].content.text`.
- The `async with` block owns the connection. Keep assertions and dependent calls inside it so the server lifespan stays active.

<details>
<summary>Full runnable script: <code>01_in_process_test.py</code></summary>

```python
import asyncio
from fastmcp import FastMCP, Client

mcp = FastMCP("library")

@mcp.tool
def add(a: int, b: int) -> int:
    """Add two integers."""
    return a + b

@mcp.resource("notes://welcome")
def welcome() -> str:
    """Welcome note."""
    return "Welcome to the library."

@mcp.prompt
def review(topic: str) -> str:
    """Ask for a review of a topic."""
    return f"Review this topic: {topic}"

async def main():
    async with Client(mcp) as client:
        names = [t.name for t in await client.list_tools()]
        print("tools:", names)
        assert names == ["add"]

        result = await client.call_tool("add", {"a": 2, "b": 3})
        print("call_tool:", result.data, "is_error:", result.is_error)
        assert result.data == 5 and result.is_error is False

        text = (await client.read_resource("notes://welcome"))[0].text
        print("resource:", text)
        assert text == "Welcome to the library."

        prompt = await client.get_prompt("review", {"topic": "mcp"})
        message = prompt.messages[0].content.text
        print("prompt:", message)
        assert message == "Review this topic: mcp"

    print("PASS: in-process client test")

asyncio.run(main())
```

</details>

---

## 3. Test validation and error paths

**Fast in-process unit test pattern.** Happy-path tests are not enough: agents send wrong types, omit arguments and trigger business-rule failures. In FastMCP 4.2.12, both schema validation failures and exceptions raised inside a tool surface in the client as `ToolError`. Assert the exception type and a stable substring of the message rather than the full Pydantic formatting.

`02_error_paths.py` — focus on asserting both domain errors and schema validation errors via the client (assumes `divide`, `withdraw` and `ToolError` from the full script):

```python
async def check_errors(client):
    checks = [
        ("divide", {"a": 10, "b": 0}, "Cannot divide by zero"),
        ("withdraw", {"balance": 100, "amount": 150}, "Insufficient funds"),
        ("withdraw", {"balance": 100, "amount": "ten"}, "validation error"),
    ]
    for name, args, expected in checks:
        try:
            await client.call_tool(name, args)
            raise AssertionError(f"{name} should have failed")
        except ToolError as exc:
            assert expected in str(exc)
```

Expected output (`uv run 02_error_paths.py` — fast in-process unit test, run directly; full script below):

```text
ok: 70.0 is_error: False
divide -> Error calling tool 'divide': Cannot divide by zero
withdraw -> Error calling tool 'withdraw': Insufficient funds
withdraw -> 1 validation error for call[withdraw]
PASS: error paths raise ToolError
```

What to notice:

- **Validation happens before your function runs.** Sending `"ten"` for `amount` fails schema validation and returns a `ToolError` whose first line starts with `1 validation error for call[withdraw]`.
- **`ValueError` inside a tool becomes a `ToolError` for the client.** The message keeps the prefix `Error calling tool '<name>': ...` plus your error text, so assert on `"Insufficient funds"` or `"Cannot divide by zero"`, not the whole string.
- **Successful calls still return `is_error=False`.** The error tests raise on the client side, so wrap each expected failure in `try/except ToolError` and explicitly fail if the call unexpectedly succeeds.
- **Keep expected substrings stable.** Pydantic version changes can alter field URLs and formatting; assert the domain message or the `"validation error"` marker instead.
- `logging.disable(logging.CRITICAL)` at the top of the script silences server-side error tracebacks for clean test output; leave logging enabled when debugging a failure.

<details>
<summary>Full runnable script: <code>02_error_paths.py</code></summary>

```python
import asyncio
import logging
from fastmcp import FastMCP, Client
from fastmcp.exceptions import ToolError

logging.disable(logging.CRITICAL)

mcp = FastMCP("bank")

@mcp.tool
def divide(a: float, b: float) -> float:
    """Divide a by b."""
    if b == 0:
        raise ValueError("Cannot divide by zero")
    return a / b

@mcp.tool
def withdraw(balance: float, amount: float) -> float:
    """Withdraw a positive amount no larger than the balance."""
    if amount <= 0:
        raise ValueError("Amount must be positive")
    if amount > balance:
        raise ValueError("Insufficient funds")
    return balance - amount

async def check_errors(client):
    checks = [
        ("divide", {"a": 10, "b": 0}, "Cannot divide by zero"),
        ("withdraw", {"balance": 100, "amount": 150}, "Insufficient funds"),
        ("withdraw", {"balance": 100, "amount": "ten"}, "validation error"),
    ]
    for name, args, expected in checks:
        try:
            await client.call_tool(name, args)
            raise AssertionError(f"{name} should have failed")
        except ToolError as exc:
            message = str(exc)
            print(f"{name} -> {message.splitlines()[0]}")
            assert expected in message, message

async def main():
    async with Client(mcp) as client:
        ok = await client.call_tool("withdraw", {"balance": 100, "amount": 30})
        print("ok:", ok.data, "is_error:", ok.is_error)
        assert ok.data == 70 and ok.is_error is False
        await check_errors(client)

    print("PASS: error paths raise ToolError")

asyncio.run(main())
```

</details>

---

## 4. Test an LLM-backed tool with a fake

**Fast in-process unit test pattern.** When a tool calls a model or another external service, do not make the unit test depend on that service. Inject the dependency through a small server factory, then pass a deterministic test double from the test. The fake only needs the same method shape your tool uses (here `.invoke(prompt) -> str`).

`03_fake_llm_test.py` — focus on the server factory that takes the LLM dependency (assumes `Client` and `FakeLLM` from the full script):

```python
def build_server(llm):
    mcp = FastMCP("tickets")

    @mcp.tool
    def summarize_ticket(text: str) -> str:
        """Summarize a support ticket in one line."""
        return llm.invoke(f"Summarize: {text}").strip()

    return mcp
```

Expected output (`uv run 03_fake_llm_test.py` — fast in-process unit test, no API key needed and run directly; full script below):

```text
result: Printer needs a reboot.
prompt: Summarize: Printer is offline again
PASS: fake LLM keeps the tool test deterministic
```

What to notice:

- **Inject the model instead of importing a global one.** `build_server(llm)` lets production pass a real model client and tests pass `FakeLLM`; no monkeypatching required.
- **The fake records calls.** `FakeLLM.prompts` proves the tool built the exact prompt you expect, and its fixed return value makes the result slice and `.strip()` deterministic.
- **This tests your wrapper, schema and prompt construction — not model quality.** Keep model-backed checks separate and assert only stable facts there; see [Integrating with agents](/fastmcp/08-integrating-with-agents/).
- The test still goes through `Client(mcp)` and `call_tool`, so server-side validation and serialization are exercised as well.

<details>
<summary>Full runnable script: <code>03_fake_llm_test.py</code></summary>

```python
import asyncio
from fastmcp import FastMCP, Client

def build_server(llm):
    mcp = FastMCP("tickets")

    @mcp.tool
    def summarize_ticket(text: str) -> str:
        """Summarize a support ticket in one line."""
        return llm.invoke(f"Summarize: {text}").strip()

    return mcp

class FakeLLM:
    def __init__(self) -> None:
        self.prompts: list[str] = []

    def invoke(self, prompt: str) -> str:
        self.prompts.append(prompt)
        return "  Printer needs a reboot.  "

async def main():
    fake = FakeLLM()
    async with Client(build_server(fake)) as client:
        result = await client.call_tool(
            "summarize_ticket", {"text": "Printer is offline again"}
        )
        print("result:", result.data)
        print("prompt:", fake.prompts[0])
        assert result.data == "Printer needs a reboot."
        assert fake.prompts == ["Summarize: Printer is offline again"]

    print("PASS: fake LLM keeps the tool test deterministic")

asyncio.run(main())
```

</details>

---

## 5. Smoke-test the stdio transport

In-process tests prove behavior, not that the server starts as its own process. This lesson is a **real process smoke test** with two separate files: `04_stdio_smoke_test_server.py` is a complete standalone stdio server, and `04_stdio_smoke_test_client.py` launches it with `PythonStdioTransport` and makes one real call through `Client(transport)`. Save both files in the same directory and run only the client. Keep these tests small and few: they are slower than in-process tests and their job is to catch startup, import, argument and protocol-wiring failures.

`04_stdio_smoke_test_client.py` — focus on connecting to the separate server file over stdio (assumes `SERVER`, `sys`, `Client` and `PythonStdioTransport` from the full script):

```python
async def main():
    transport = PythonStdioTransport(script_path=SERVER, python_cmd=sys.executable)
    async with Client(transport) as client:
        names = [t.name for t in await client.list_tools()]
        result = await client.call_tool("add", {"a": 4, "b": 5})
        print("tools:", names)
        print("result:", result.data)
        assert names == ["add"]
        assert result.data == 9
```

Expected output (`uv run 04_stdio_smoke_test_client.py` — starts the server automatically; full scripts below):

```text
tools: ['add']
result: 9
PASS: stdio subprocess smoke test
```

What to notice:

- **This crosses a process boundary.** `PythonStdioTransport` launches `04_stdio_smoke_test_server.py` as a subprocess and talks MCP over stdin/stdout, so it catches failures an in-process `Client(mcp)` cannot. Unlike the unit tests above, the client does not import the server object.
- **`python_cmd=sys.executable` uses the current environment.** The server file is resolved relative to the client file with `Path(__file__).with_name("04_stdio_smoke_test_server.py")`, and it imports `fastmcp` from the same `uv` environment as the test. A real deployment may launch the server in an isolated environment, so its dependencies must be declared there; see [Clients and transports](/fastmcp/06-clients-and-transports/) and [Deployment and production](/fastmcp/13-deployment-production/).
- **The server is a complete entrypoint.** `04_stdio_smoke_test_server.py` calls `mcp.run(transport="stdio", show_banner=False)` under `if __name__ == "__main__":` and disables logging so the captured output stays clean. Leave logs and the banner on for real servers; they help diagnose startup problems.
- **Prefer `asgi_client` for the same check over HTTP.** `fastmcp.utilities.tests.asgi_client(mcp, transport="http")` builds the real Starlette app in-process and yields a connected `Client` without a port or uvicorn, so middleware, headers and HTTP session behavior are exercised quickly. Use `mcp.http_app()` directly when you need the ASGI app object for your own server or middleware tests.
- **Use transport tests as smoke tests, not your whole suite.** Keep the bulk of assertions in fast in-process unit tests (lessons 2–4) and add one stdio or HTTP test for the deployment boundary.

<details>
<summary>Full runnable script: <code>04_stdio_smoke_test_server.py</code></summary>

```python
import logging

logging.disable(logging.CRITICAL)

from fastmcp import FastMCP

mcp = FastMCP("stdio-demo")


@mcp.tool
def add(a: int, b: int) -> int:
    """Add two integers."""
    return a + b


if __name__ == "__main__":
    mcp.run(transport="stdio", show_banner=False)
```

</details>

<details>
<summary>Full runnable script: <code>04_stdio_smoke_test_client.py</code></summary>

```python
import asyncio
import sys
from pathlib import Path

from fastmcp import Client
from fastmcp.client.transports import PythonStdioTransport

SERVER = Path(__file__).with_name("04_stdio_smoke_test_server.py")


async def main():
    transport = PythonStdioTransport(script_path=SERVER, python_cmd=sys.executable)
    async with Client(transport) as client:
        names = [t.name for t in await client.list_tools()]
        result = await client.call_tool("add", {"a": 4, "b": 5})
        print("tools:", names)
        print("result:", result.data)
        assert names == ["add"]
        assert result.data == 9
    print("PASS: stdio subprocess smoke test")


asyncio.run(main())
```

</details>

---

## 6. What to take away

- **Use `Client(mcp)` for fast in-process unit tests** of tools, resources, prompts, schemas and lifespans; keep this pattern clearly labeled as a test fixture.
- **Test error paths explicitly:** validation failures and tool exceptions arrive as `ToolError`; assert stable substrings and fail if a call unexpectedly succeeds.
- **Inject dependencies and use fakes for LLM-backed tools** so unit tests stay offline and deterministic.
- **Add one real process smoke test** with separate `04_stdio_smoke_test_server.py` and `04_stdio_smoke_test_client.py` files (or HTTP with `asgi_client` / `mcp.http_app()`) to catch process and startup bugs.
- **Keep the in-process layer as your main test suite** and verify the transport layer against the same server before shipping; see [Clients and transports](/fastmcp/06-clients-and-transports/), [Integrating with agents](/fastmcp/08-integrating-with-agents/) and [Deployment and production](/fastmcp/13-deployment-production/).

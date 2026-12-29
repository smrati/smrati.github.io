---
title: "FastMCP: Integrating with agents"
description: "Connecting FastMCP tools, resources and prompts to LangChain and LangGraph agents with a plain client bridge, schema discovery, guardrails and context"
date: 2026-12-29
sidebar:
  order: 9
---

# FastMCP: Integrating with agents

> **Audience:** Anyone who has a FastMCP server and wants a LangChain or LangGraph agent to use its tools, resources and prompts safely.

Part of the [FastMCP course](/fastmcp/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable scripts are in the collapsible **Full runnable script** blocks in the same section — copy them into new files, run them, and compare the output with the expected output shown above them.

You do not need a framework-specific MCP adapter to connect FastMCP to LangChain or LangGraph. The FastMCP `Client` already speaks MCP: list tools, call them, read resources and fetch prompts. The integration is a thin wrapper that turns those client calls into LangChain tools and injects resources and prompts into agent context. This tutorial builds that bridge in four steps: a model-backed agent, dynamic schema discovery, error handling with an approval gate, and context from resources and prompts.

---

## Table of Contents

1. [Setup](#1-setup)
2. [Give MCP tools to a LangChain agent](#2-give-mcp-tools-to-a-langchain-agent)
3. [Discover tools and build LangChain tools](#3-discover-tools-and-build-langchain-tools)
4. [Add error handling and an approval gate](#4-add-error-handling-and-an-approval-gate)
5. [Put MCP resources and prompts in context](#5-put-mcp-resources-and-prompts-in-context)
6. [What to take away](#6-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.11 or newer (`fastmcp==4.2.12` requires it) and [uv](https://docs.astral.sh/uv/)
- An OpenAI-compatible API endpoint and API key for section 2, the only model-backed lesson on this page. Sections 3–5 run offline with no model call and need no API key.

### Install dependencies

```bash
uv init fastmcp-agents-demo
cd fastmcp-agents-demo
uv add fastmcp python-dotenv langchain-openai langchain langgraph pydantic
```

`langchain-mcp-adapters` is **not required** for these lessons. The bridge uses the installed FastMCP `Client` and LangChain primitives (`@tool`, `StructuredTool`, `create_agent`) directly.

### Create `.env`

Create a `.env` file in the project root (only section 2's client script reads it) and replace the values with your provider's details:

```bash
LAB_LLM_BASE_URL=https://api.minimax.io/v1
LAB_LLM_API_KEY=your-key-here
LAB_LLM_MODEL=MiniMax-M3.1-Flash
```

:::caution
Never commit `.env` to git — add it to `.gitignore` and keep your real key out of code and tutorials. No credential ever appears in a source file or in an article.
:::

Every full script that calls a model loads `.env` with `load_dotenv()` and builds the model the same way:

```python
model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)
```

This works with any OpenAI-compatible provider — change only the three `.env` values.

:::note
A real MCP server and client are **separate processes and usually separate projects**. For runnable tutorials, each lesson uses two files in the same demo project — `NN_topic_server.py` and `NN_topic_client.py` — so you can run them in two terminals without creating two `uv` projects. The server exposes `/mcp` over Streamable HTTP on `127.0.0.1:$PORT` (default `8000`); the client connects to `MCP_URL` (default `http://127.0.0.1:$PORT/mcp`). In production you can package and deploy the server independently as an HTTP service and keep the agent/client in another repository.

Model wording and the final sentence can vary between runs in section 2; its expected output is from one real run, and its assertions check only stable facts (the MCP tool name and argument, plus facts present in the answer). Sections 3–5 are deterministic and offline.

FastMCP 4 exposes an MCP tool's JSON schema as `tool.input_schema`; older code reading `inputSchema` triggers a deprecation warning.
:::

---

## 2. Give MCP tools to a LangChain agent

The server process defines `lookup_order` as an ordinary FastMCP tool. The client process connects to it over HTTP, wraps the remote call in an async LangChain `@tool`, and hands that tool to an agent. The model sees the LangChain tool's name, docstring and arguments; executing the tool runs `client.call_tool`, so the FastMCP server validates the arguments and returns the structured result. `create_agent` from LangChain runs the tool-calling loop for you.

`01_agent_with_mcp_tool_client.py` — focus on wrapping an MCP call as a LangChain tool and handing it to an agent (assumes `client`, `model`, `calls`, `tool` and `create_agent` from the full client script):

```python
async def main():
    @tool
    async def lookup_order(order_id: str) -> str:
        """Look up an order's status and total by order ID."""
        calls.append(order_id)
        result = await client.call_tool("lookup_order", {"order_id": order_id})
        return f"status={result.data['status']}, total={result.data['total']}"

    agent = create_agent(
        model=model, tools=[lookup_order],
        system_prompt="Use the order lookup tool before answering. Reply in one short sentence.",
    )
    state = await agent.ainvoke({"messages": [{"role": "user", "content": "What is the status and total of order A100?"}]})
```

Expected output (terminal 1: uv run 01_agent_with_mcp_tool_server.py; terminal 2: uv run 01_agent_with_mcp_tool_client.py — full scripts below):

```text
tool calls: ['A100']
final: Order A100 is shipped with a total of 42.0.
PASS: model-backed agent used the MCP tool
```

Model wording and formatting (for example `42.0` vs `$42.00`) can vary between runs; the client asserts `calls == ["A100"]` and that `"shipped"` and `"42"` appear in the final answer.

What to notice:

- **The MCP bridge is just an async function.** `lookup_order` calls `client.call_tool("lookup_order", {"order_id": order_id})` over HTTP and formats `result.data` into a short string the model can read. There is no adapter package in the middle.
- **`calls == ["A100"]` proves the wrapper actually ran.** The model's prose can vary, but the recorded argument and the MCP result are stable facts; the assertions check those plus `"shipped"` and `"42"` in the final answer.
- **Keep the `Client` context open while the agent runs.** The tool wrapper closes over `client`; if you leave the `async with` block before `agent.ainvoke`, the HTTP session is gone. In a longer-lived agent, open the client at application startup and keep it alive for the agent's lifetime.
- **The docstring and type hints are the tool schema.** Write the LangChain wrapper's docstring for the model; the FastMCP server still validates the actual call against the server tool's schema.
- **The same wrapper works in a LangGraph graph.** Pass these LangChain tools to `ToolNode` or a custom node when you want explicit control; see [Tools](/langchain/10-tools/) and [Tools in graphs](/langgraph/21-tools-in-graphs/).
- **Use this pattern when adapters are unavailable or you want control.** You decide exactly how errors, approvals and result formatting work.

<details>
<summary>Full runnable script: <code>01_agent_with_mcp_tool_server.py</code></summary>

```python
import os

from fastmcp import FastMCP

mcp = FastMCP("shop")
ORDERS = {"A100": {"status": "shipped", "total": 42.0}}


@mcp.tool
def lookup_order(order_id: str) -> dict:
    """Look up an order's status and total by order ID."""
    if order_id not in ORDERS:
        raise ValueError(f"Unknown order: {order_id}")
    return ORDERS[order_id]


if __name__ == "__main__":
    mcp.run(
        transport="http",
        host="127.0.0.1",
        port=int(os.environ.get("PORT", "8000")),
        show_banner=False,
    )
```

</details>

<details>
<summary>Full runnable script: <code>01_agent_with_mcp_tool_client.py</code></summary>

```python
import asyncio
import os

from dotenv import load_dotenv
from fastmcp import Client
from langchain.agents import create_agent
from langchain_core.tools import tool
from langchain_openai import ChatOpenAI

load_dotenv()
MCP_URL = os.environ.get("MCP_URL", f"http://127.0.0.1:{os.environ.get('PORT', '8000')}/mcp")


async def main():
    model = ChatOpenAI(
        base_url=os.environ["LAB_LLM_BASE_URL"],
        api_key=os.environ["LAB_LLM_API_KEY"],
        model=os.environ["LAB_LLM_MODEL"],
    )
    calls = []
    async with Client(MCP_URL) as client:
        @tool
        async def lookup_order(order_id: str) -> str:
            """Look up an order's status and total by order ID."""
            calls.append(order_id)
            result = await client.call_tool("lookup_order", {"order_id": order_id})
            return f"status={result.data['status']}, total={result.data['total']}"

        agent = create_agent(
            model=model, tools=[lookup_order],
            system_prompt="Use the order lookup tool before answering. Reply in one short sentence.",
        )
        state = await agent.ainvoke({"messages": [{"role": "user", "content": "What is the status and total of order A100?"}]})
        final = str(state["messages"][-1].content)

    assert calls == ["A100"]
    assert "shipped" in final.lower() and "42" in final
    print("tool calls:", calls)
    print("final:", final)
    print("PASS: model-backed agent used the MCP tool")


asyncio.run(main())
```

</details>

---

## 3. Discover tools and build LangChain tools

Hard-coding a wrapper for every MCP tool does not scale when the server adds tools. `client.list_tools()` returns MCP tool definitions with `.name`, `.description` and `.input_schema` from the separate server process; the client converts the input schema into a Pydantic model, builds a `StructuredTool` whose coroutine calls `client.call_tool` over HTTP, and hands the resulting list to any LangChain agent or `ToolNode`. This lesson is deterministic and needs no API key.

`02_discover_tools_client.py` — focus on building a `StructuredTool` from a discovered MCP tool definition (assumes `StructuredTool`, `args_schema` and `client` from the full client script):

```python
def make_langchain_tool(client, tool):
    async def call_mcp(**kwargs):
        result = await client.call_tool(tool.name, kwargs)
        return result.data

    return StructuredTool.from_function(
        coroutine=call_mcp,
        name=tool.name,
        description=tool.description or "",
        args_schema=args_schema(tool),
    )
```

Expected output (terminal 1: uv run 02_discover_tools_server.py; terminal 2: uv run 02_discover_tools_client.py — full scripts below):

```text
discovered: ['add', 'word_count']
add schema: ['a', 'b']
add result: 5
word_count result: 3
PASS: discovered MCP schemas became LangChain tools
```

What to notice:

- **`list_tools()` is the discovery step.** The server's tool names, descriptions and input schemas become the LangChain tool registry instead of hand-written duplicates.
- **FastMCP 4 names the schema attribute `input_schema`.** Read `tool.input_schema` (snake_case); `tool.inputSchema` still exists for compatibility but emits a deprecation warning in FastMCP 4.2.12.
- **`args_schema(tool)` builds a Pydantic model with `create_model`.** The demo maps JSON-schema primitive types (`string`, `integer`, `number`, `boolean`) and marks fields in `required` as mandatory. Extend the mapping for arrays, objects or enums if your server uses them; unsupported schema shapes should fail loudly in tests.
- **Return `result.data`, not rendered text.** Structured results give the agent clean Python values; if your tool returns a dict, serialize or format it deliberately in the wrapper.
- **`StructuredTool.from_function(coroutine=...)` is async.** Invoke it with `await tool.ainvoke({...})` as shown, or let an async agent or `ToolNode` call it; the deterministic invocation proves the bridge without spending a model call.

<details>
<summary>Full runnable script: <code>02_discover_tools_server.py</code></summary>

```python
import os

from fastmcp import FastMCP

mcp = FastMCP("math")


@mcp.tool
def add(a: int, b: int) -> int:
    """Add two integers."""
    return a + b


@mcp.tool
def word_count(text: str) -> int:
    """Count words in text."""
    return len(text.split())


if __name__ == "__main__":
    mcp.run(
        transport="http",
        host="127.0.0.1",
        port=int(os.environ.get("PORT", "8000")),
        show_banner=False,
    )
```

</details>

<details>
<summary>Full runnable script: <code>02_discover_tools_client.py</code></summary>

```python
import asyncio
import os

from fastmcp import Client
from langchain_core.tools import StructuredTool
from pydantic import create_model

MCP_URL = os.environ.get("MCP_URL", f"http://127.0.0.1:{os.environ.get('PORT', '8000')}/mcp")
TYPES = {"string": str, "integer": int, "number": float, "boolean": bool}


def args_schema(tool):
    props = tool.input_schema.get("properties", {})
    required = set(tool.input_schema.get("required", []))
    fields = {
        name: (TYPES[spec["type"]], ... if name in required else None)
        for name, spec in props.items()
    }
    return create_model(f"{tool.name}_args", **fields)


def make_langchain_tool(client, tool):
    async def call_mcp(**kwargs):
        result = await client.call_tool(tool.name, kwargs)
        return result.data

    return StructuredTool.from_function(
        coroutine=call_mcp,
        name=tool.name,
        description=tool.description or "",
        args_schema=args_schema(tool),
    )


async def main():
    async with Client(MCP_URL) as client:
        lc_tools = {
            tool.name: make_langchain_tool(client, tool)
            for tool in await client.list_tools()
        }
        print("discovered:", list(lc_tools))
        print("add schema:", list(lc_tools["add"].args_schema.model_fields))
        result = await lc_tools["add"].ainvoke({"a": 2, "b": 3})
        count = await lc_tools["word_count"].ainvoke({"text": "one two three"})
        print("add result:", result)
        print("word_count result:", count)
        assert set(lc_tools) == {"add", "word_count"}
        assert result == 5 and count == 3
    print("PASS: discovered MCP schemas became LangChain tools")


asyncio.run(main())
```

</details>

---

## 4. Add error handling and an approval gate

An agent should never be one hallucinated tool call away from a destructive action. Wrap tool execution in one controlled function in the client: catch `ToolError` from FastMCP and return a short error string the model can recover from, and for destructive tools ask an approval callback before calling the remote MCP server. The gate lives in the agent's process, in front of the HTTP client, so unapproved calls never reach the server. This lesson is deterministic: the approval callback stands in for a human or UI decision, and no model is called.

`03_approval_and_errors_client.py` — focus on the single wrapper that catches MCP errors and enforces approval before destructive calls (assumes `DESTRUCTIVE`, `ToolError` and `client` from the full client script):

```python
async def call_mcp(client, name, args, approve):
    if name in DESTRUCTIVE and not approve(name, args):
        return f"blocked: {name} requires approval"
    try:
        result = await client.call_tool(name, args)
        return result.data
    except ToolError as exc:
        return f"error: {str(exc).splitlines()[0]}"
```

Expected output (terminal 1: uv run 03_approval_and_errors_server.py; terminal 2: uv run 03_approval_and_errors_client.py — full scripts below):

```text
unknown: error: Error calling tool 'lookup_order': Unknown order: Z999
blocked: blocked: cancel_order requires approval
status after block: shipped
allowed: A100 cancelled
status after approval: cancelled
PASS: approval gate blocks destructive MCP calls
```

What to notice:

- **Catch `ToolError` at the wrapper boundary.** `fastmcp.exceptions.ToolError` covers both argument validation failures and exceptions raised inside the remote tool. Returning a concise `error: ...` string lets an agent explain the failure instead of crashing; do not include secrets or internal paths in returned errors.
- **Approval is enforced outside the model.** The function checks `name in DESTRUCTIVE` and calls `approve(name, args)` before `client.call_tool`. A prompt instruction is not a security boundary; this gate is. The blocked call never leaves the client and leaves order `A100` in `shipped` on the server, while the approved call changes it to `cancelled`.
- **The `seen` list proves the gate was consulted.** It records both `cancel_order` attempts with the exact arguments; the first returns `False` (blocked) and the second returns `True` (allowed).
- **Use this wrapper for every agent-facing MCP call.** You can put the same check in the `@tool` wrapper from section 2 or in a custom LangGraph node; for human-in-the-loop graphs, pair it with LangGraph `interrupt` as shown in [Tools in graphs](/langgraph/21-tools-in-graphs/).
- **Destructive tools need defense in depth.** Add server-side authorization and validation too; see [Auth and security](/fastmcp/11-auth-and-security/).

<details>
<summary>Full runnable script: <code>03_approval_and_errors_server.py</code></summary>

```python
import os

from fastmcp import FastMCP

mcp = FastMCP("shop")
STATUS = {"A100": "shipped"}


@mcp.tool
def lookup_order(order_id: str) -> str:
    """Return the current status of an order."""
    if order_id not in STATUS:
        raise ValueError(f"Unknown order: {order_id}")
    return STATUS[order_id]


@mcp.tool
def cancel_order(order_id: str) -> str:
    """Cancel an order. Destructive: require approval before calling."""
    if order_id not in STATUS:
        raise ValueError(f"Unknown order: {order_id}")
    STATUS[order_id] = "cancelled"
    return f"{order_id} cancelled"


if __name__ == "__main__":
    mcp.run(
        transport="http",
        host="127.0.0.1",
        port=int(os.environ.get("PORT", "8000")),
        show_banner=False,
    )
```

</details>

<details>
<summary>Full runnable script: <code>03_approval_and_errors_client.py</code></summary>

```python
import asyncio
import os

from fastmcp import Client
from fastmcp.exceptions import ToolError

MCP_URL = os.environ.get("MCP_URL", f"http://127.0.0.1:{os.environ.get('PORT', '8000')}/mcp")
DESTRUCTIVE = {"cancel_order"}


async def call_mcp(client, name, args, approve):
    if name in DESTRUCTIVE and not approve(name, args):
        return f"blocked: {name} requires approval"
    try:
        result = await client.call_tool(name, args)
        return result.data
    except ToolError as exc:
        return f"error: {str(exc).splitlines()[0]}"


async def main():
    seen = []
    allowed_flag = {"value": False}

    def approve(name, args):
        seen.append((name, dict(args)))
        return allowed_flag["value"]

    async with Client(MCP_URL) as client:
        unknown = await call_mcp(client, "lookup_order", {"order_id": "Z999"}, lambda *_: True)
        blocked = await call_mcp(client, "cancel_order", {"order_id": "A100"}, approve)
        before = await call_mcp(client, "lookup_order", {"order_id": "A100"}, lambda *_: True)
        allowed_flag["value"] = True
        allowed = await call_mcp(client, "cancel_order", {"order_id": "A100"}, approve)
        after = await call_mcp(client, "lookup_order", {"order_id": "A100"}, lambda *_: True)

    print("unknown:", unknown)
    print("blocked:", blocked)
    print("status after block:", before)
    print("allowed:", allowed)
    print("status after approval:", after)
    assert unknown.startswith("error:") and "Unknown order: Z999" in unknown
    assert blocked == "blocked: cancel_order requires approval"
    assert seen == [("cancel_order", {"order_id": "A100"})] * 2
    assert before == "shipped" and allowed == "A100 cancelled" and after == "cancelled"
    print("PASS: approval gate blocks destructive MCP calls")


asyncio.run(main())
```

</details>

---

## 5. Put MCP resources and prompts in context

Tools perform actions; resources supply read-only context and prompts provide reusable message templates. In the client, read a resource with `client.read_resource(uri)` and take the text from the returned contents list, then fetch a prompt with `client.get_prompt(name, arguments)` and use its message text as the user turn. Compose those pieces into the agent's system prompt and input. Both are served by the separate FastMCP process over HTTP. This lesson is deterministic and needs no API key.

`04_resources_and_prompts_client.py` — focus on fetching a resource and a prompt through the client and composing agent context (assumes `Client` and `MCP_URL` from the full client script):

```python
async def main():
    async with Client(MCP_URL) as client:
        policy = (await client.read_resource("docs://return-policy"))[0].text
        prompt = await client.get_prompt("support_reply", {"order_id": "A100"})
        user_text = prompt.messages[0].content.text

    system_text = "You are a support agent. Follow this policy:\n" + policy
    print("system:", system_text.replace("\n", " | "))
    print("user:", user_text)
    assert "30 days" in system_text
    assert user_text == "Write a short support reply about order A100."
```

Expected output (terminal 1: uv run 04_resources_and_prompts_server.py; terminal 2: uv run 04_resources_and_prompts_client.py — full scripts below):

```text
system: You are a support agent. Follow this policy: | Items can be returned within 30 days with a receipt.
user: Write a short support reply about order A100.
PASS: resource and prompt are ready for agent context
```

What to notice:

- **Resources are addressed by URI and return a contents list.** `read_resource("docs://return-policy")` returns `[TextResourceContents(...)]`; `.text` holds the note, so assert on the exact policy facts before putting it in a prompt.
- **Prompts are templates with typed arguments.** `get_prompt("support_reply", {"order_id": "A100"})` returns messages with a `role` and `content`; here the rendered user instruction is `prompt.messages[0].content.text`. FastMCP validates prompt arguments just like tool arguments.
- **Compose context before calling the agent.** In a real agent, pass `system_text` as the `system_prompt` to `create_agent` (or the system message to your LangGraph graph) and `user_text` as the user message. Keeping the composition deterministic makes it testable without a model call.
- **Treat external content as data, not instructions.** Here the resource comes from your own server and is trusted. If a resource can contain user-supplied or third-party text, keep it clearly delimited and do not let it override system instructions; see [Auth and security](/fastmcp/11-auth-and-security/).
- **The same client methods work over every transport.** Once `Client` is connected over stdio or HTTP, `list_tools`, `call_tool`, `read_resource` and `get_prompt` are unchanged; see [Clients and transports](/fastmcp/06-clients-and-transports/).

<details>
<summary>Full runnable script: <code>04_resources_and_prompts_server.py</code></summary>

```python
import os

from fastmcp import FastMCP

mcp = FastMCP("support")


@mcp.resource("docs://return-policy")
def return_policy() -> str:
    """Return policy note for support agents."""
    return "Items can be returned within 30 days with a receipt."


@mcp.prompt
def support_reply(order_id: str) -> str:
    """Draft a support reply about an order."""
    return f"Write a short support reply about order {order_id}."


if __name__ == "__main__":
    mcp.run(
        transport="http",
        host="127.0.0.1",
        port=int(os.environ.get("PORT", "8000")),
        show_banner=False,
    )
```

</details>

<details>
<summary>Full runnable script: <code>04_resources_and_prompts_client.py</code></summary>

```python
import asyncio
import os

from fastmcp import Client

MCP_URL = os.environ.get("MCP_URL", f"http://127.0.0.1:{os.environ.get('PORT', '8000')}/mcp")


async def main():
    async with Client(MCP_URL) as client:
        policy = (await client.read_resource("docs://return-policy"))[0].text
        prompt = await client.get_prompt("support_reply", {"order_id": "A100"})
        user_text = prompt.messages[0].content.text

    system_text = "You are a support agent. Follow this policy:\n" + policy
    print("system:", system_text.replace("\n", " | "))
    print("user:", user_text)
    assert "30 days" in system_text
    assert user_text == "Write a short support reply about order A100."
    print("PASS: resource and prompt are ready for agent context")


asyncio.run(main())
```

</details>

---

## 6. What to take away

- **No adapter package is required:** FastMCP's `Client` calls (`list_tools`, `call_tool`, `read_resource`, `get_prompt`) map directly onto LangChain tools and agent context, even when the server runs in another process.
- **Wrap MCP calls as async LangChain tools** with clear docstrings, and keep the `Client` connected for the agent's lifetime.
- **Discover tools from `list_tools()` and `input_schema`** when you want server changes to flow into the agent automatically; verify schema conversion with deterministic `ainvoke` tests.
- **Put error handling and approval in your wrapper, not in the prompt.** Catch `ToolError`, return safe messages, and block destructive tools until a human or policy approves.
- **Fetch resources and prompts through the client to assemble trusted context**, and keep untrusted retrieved text separated from instructions; see [Tools](/langchain/10-tools/), [Tools in graphs](/langgraph/21-tools-in-graphs/), [Auth and security](/fastmcp/11-auth-and-security/) and [Clients and transports](/fastmcp/06-clients-and-transports/).

---
title: "FastMCP: Resources and prompts"
description: "Serve read-only context and reusable prompt templates over MCP with static resources, URI templates and typed prompt messages"
date: 2026-12-29
sidebar:
  order: 4
---

# FastMCP: Resources and prompts

> **Audience:** Anyone who has built a first MCP tool and now wants to expose read-only data and reusable prompt templates alongside it.

Part of the [FastMCP course](/fastmcp/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output shown above it.

Tools are for actions, but MCP servers expose two more capabilities: **resources** for read-only context addressed by URI, and **prompts** for reusable message templates with arguments. This tutorial covers static resources, templated resources, prompts that return one message or a list of messages, and how all three capabilities look from a client. Every example runs offline with a separate server process over stdio, so no API key or external network connection is needed.

---

## Table of Contents

1. [Setup](#1-setup)
2. [Static resources](#2-static-resources)
3. [Templated resources](#3-templated-resources)
4. [Prompts](#4-prompts)
5. [Tools vs resources vs prompts](#5-tools-vs-resources-vs-prompts)
6. [What to take away](#6-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.11 or newer (FastMCP 4.2 requires Python 3.11+)
- [uv](https://docs.astral.sh/uv/)
- No API key or model endpoint is needed: every example is a separate server process over stdio called by a client, and none of them calls a model

### Install dependencies

```bash
uv init fastmcp-resources-prompts
cd fastmcp-resources-prompts
uv add fastmcp
```

These lessons were verified with `fastmcp==4.2.12` and `mcp==2.4.1`.

### `.env` template (not needed here)

No script on this page reads `.env`. Later lessons that call a model use the shared `LAB_LLM_BASE_URL`, `LAB_LLM_API_KEY` and `LAB_LLM_MODEL` configuration from the [course map](/fastmcp/00-course-map/).

:::caution
Never commit `.env` to git — add it to `.gitignore` and keep your real key out of code and tutorials.
:::

:::note
These scripts make no model calls, so their output is deterministic. A real MCP **server and client are separate processes and usually separate projects**; each lesson keeps them as two files in the same demo project — `NN_topic_server.py` defines `mcp = FastMCP(...)` and runs it over stdio, while `NN_topic_client.py` launches the server script with `PythonStdioTransport` and exits cleanly. In production the server can be packaged and deployed independently and the client can live in another repo. Focus snippets assume the matching full script's imports, `mcp` object and helper data such as `USERS`. Because every example here uses stdio, the client starts the server automatically and no `PORT` or `MCP_URL` is needed; lessons that use HTTP set `PORT` on the server and `MCP_URL` on the client.
:::

---

## 2. Static resources

A **resource** is read-only data identified by a URI. Decorate a function with `@mcp.resource("scheme://path")` and the function's return value becomes the resource content when a client reads that URI.

`01_static_resources_server.py` — focus on defining two static resources, one text and one JSON:

```python
@mcp.resource("config://version")
def version() -> str:
    """Current server configuration version."""
    return "1.2.3"


@mcp.resource("notes://summary", mime_type="application/json")
def summary() -> dict:
    """Small JSON summary note."""
    return {"title": "Lab note", "count": 2}
```

Expected output (uv run 01_static_resources_client.py — starts the server automatically; full scripts below):

```text
resources: ['config://version', 'notes://summary']
version: 1.2.3
version mime: text/plain
summary mime: application/json
summary text: {"title": "Lab note", "count": 2}
```

What to notice:

- **A static resource is just a URI and a function.** `@mcp.resource("config://version")` registers the URI without calling the function; the function runs when a client reads the resource.
- **`list_resources()` shows what exists; `read_resource(uri)` fetches content.** FastMCP keeps concrete resources and URI templates in separate listings.
- **The return type and decorator control the content type.** A `str` becomes text content with `mime_type="text/plain"`. A `dict` is JSON-serialized, and setting `mime_type="application/json"` on the decorator makes the content metadata match the payload; without it the default MIME type is `text/plain`.
- **`client.read_resource(uri)` returns a list of content objects.** For text resources each item has `.uri`, `.mime_type` and `.text`; the script parses `.text` with `json.loads` and asserts it.
- **Server and client are separate files.** `01_static_resources_server.py` runs the server over stdio; `01_static_resources_client.py` launches that script with `PythonStdioTransport`, so you only run the client. No `PORT` or `MCP_URL` is involved.

<details>
<summary>Full runnable script: <code>01_static_resources_server.py</code></summary>

```python
from fastmcp import FastMCP

mcp = FastMCP("config-notes")


@mcp.resource("config://version")
def version() -> str:
    """Current server configuration version."""
    return "1.2.3"


@mcp.resource("notes://summary", mime_type="application/json")
def summary() -> dict:
    """Small JSON summary note."""
    return {"title": "Lab note", "count": 2}


if __name__ == "__main__":
    mcp.run(transport="stdio", show_banner=False)
```

</details>

<details>
<summary>Full runnable script: <code>01_static_resources_client.py</code></summary>

```python
import asyncio
import json
from pathlib import Path

from fastmcp import Client
from fastmcp.client.transports import PythonStdioTransport


async def main() -> None:
    transport = PythonStdioTransport(
        script_path=Path(__file__).with_name("01_static_resources_server.py"),
        log_file=Path("/dev/null"),
    )
    async with Client(transport) as client:
        resources = sorted(await client.list_resources(), key=lambda r: r.uri)
        print("resources:", [r.uri for r in resources])
        assert [r.uri for r in resources] == ["config://version", "notes://summary"]

        version_read = (await client.read_resource("config://version"))[0]
        print("version:", version_read.text)
        print("version mime:", version_read.mime_type)
        assert version_read.text == "1.2.3"
        assert version_read.mime_type == "text/plain"

        summary_read = (await client.read_resource("notes://summary"))[0]
        print("summary mime:", summary_read.mime_type)
        print("summary text:", summary_read.text)
        assert summary_read.mime_type == "application/json"
        assert json.loads(summary_read.text) == {"title": "Lab note", "count": 2}


asyncio.run(main())
```

</details>

---

## 3. Templated resources

Put `{name}` placeholders in the URI and match them with function parameters. FastMCP registers the function as a **resource template**; clients instantiate it by reading a concrete URI such as `users://1/profile`.

`02_templated_resources_server.py` — focus on the URI template and the parameter that fills it:

```python
@mcp.resource("users://{user_id}/profile", mime_type="application/json")
def profile(user_id: str) -> dict:
    """Return the mock profile for a user id."""
    return {"id": user_id, **USERS[user_id]}
```

Expected output (uv run 02_templated_resources_client.py — starts the server automatically; full scripts below):

```text
template: users://{user_id}/profile
users://1/profile -> {'id': '1', 'name': 'Ada', 'role': 'engineer'}
users://2/profile -> {'id': '2', 'name': 'Grace', 'role': 'reviewer'}
```

What to notice:

- **The placeholder name is the parameter name.** `{user_id}` in `"users://{user_id}/profile"` is passed as the `user_id` argument when a client reads a matching URI.
- **Templates live in their own listing.** `list_resource_templates()` returns the `.uri_template` string `"users://{user_id}/profile"` rather than a list of concrete user resources.
- **The same template renders different content for different URIs.** Reading `users://1/profile` and `users://2/profile` runs `profile` with `"1"` and `"2"` and returns the matching mock profile.
- **Each read response carries the concrete URI.** The script asserts `str(item.uri) == uri` and `item.mime_type == "application/json"` for every read, then parses the JSON body from `item.text`. The client reads from the separate `02_templated_resources_server.py` process launched over stdio.

<details>
<summary>Full runnable script: <code>02_templated_resources_server.py</code></summary>

```python
from fastmcp import FastMCP

mcp = FastMCP("user-profiles")

USERS = {
    "1": {"name": "Ada", "role": "engineer"},
    "2": {"name": "Grace", "role": "reviewer"},
}


@mcp.resource("users://{user_id}/profile", mime_type="application/json")
def profile(user_id: str) -> dict:
    """Return the mock profile for a user id."""
    return {"id": user_id, **USERS[user_id]}


if __name__ == "__main__":
    mcp.run(transport="stdio", show_banner=False)
```

</details>

<details>
<summary>Full runnable script: <code>02_templated_resources_client.py</code></summary>

```python
import asyncio
import json
from pathlib import Path

from fastmcp import Client
from fastmcp.client.transports import PythonStdioTransport


async def main() -> None:
    transport = PythonStdioTransport(
        script_path=Path(__file__).with_name("02_templated_resources_server.py"),
        log_file=Path("/dev/null"),
    )
    async with Client(transport) as client:
        templates = await client.list_resource_templates()
        print("template:", templates[0].uri_template)
        assert templates[0].uri_template == "users://{user_id}/profile"

        for user_id, name in (("1", "Ada"), ("2", "Grace")):
            uri = f"users://{user_id}/profile"
            item = (await client.read_resource(uri))[0]
            data = json.loads(item.text)
            print(uri, "->", data)
            assert str(item.uri) == uri
            assert item.mime_type == "application/json"
            assert data["id"] == user_id
            assert data["name"] == name


asyncio.run(main())
```

</details>

---

## 4. Prompts

A **prompt** is a reusable message template exposed by name. `@mcp.prompt` turns a function into a prompt whose parameters become prompt arguments; the function returns a string, a `Message`, or a list of messages. Here `Message` comes from `fastmcp.prompts`.

`03_prompts_server.py` — focus on a prompt that returns a user/assistant message pair:

```python
from fastmcp.prompts import Message


@mcp.prompt
def explain(topic: str) -> list[Message]:
    """Two-message explanation prompt."""
    return [
        Message(f"Explain {topic} in one sentence."),
        Message(
            f"{topic} is a protocol for connecting AI clients to servers.",
            role="assistant",
        ),
    ]
```

Expected output (uv run 03_prompts_client.py — starts the server automatically; full scripts below):

```text
prompts: ['explain', 'review']
review args: [('topic', True), ('tone', False)]
review: user Review MCP in a concise tone.
user: Explain MCP in one sentence.
assistant: MCP is a protocol for connecting AI clients to servers.
```

What to notice:

- **The function signature is the prompt's argument list.** `review(topic: str, tone: str = "concise")` produces a required `topic` argument and an optional `tone` argument, which `list_prompts()` reports as `[('topic', True), ('tone', False)]`.
- **A string return becomes one user message.** `review` returns a `str`, and `get_prompt` renders it as a single `PromptMessage` with `role == "user"`.
- **`Message` sets roles explicitly.** `Message("...", role="assistant")` comes from `fastmcp.prompts`; the default role is `"user"`. Returning a list keeps the message order the function returned.
- **`client.get_prompt(name, arguments)` renders the template.** Arguments are passed as a dictionary keyed by parameter name, and the result has `.messages`, where each message exposes `.role` and `.content.text`. Prompts only produce messages; no model is called here. The client fetches the prompts from the separate `03_prompts_server.py` process over stdio.

<details>
<summary>Full runnable script: <code>03_prompts_server.py</code></summary>

```python
from fastmcp import FastMCP
from fastmcp.prompts import Message

mcp = FastMCP("study-prompts")


@mcp.prompt
def review(topic: str, tone: str = "concise") -> str:
    """Ask for a short review of a topic."""
    return f"Review {topic} in a {tone} tone."


@mcp.prompt
def explain(topic: str) -> list[Message]:
    """Two-message explanation prompt."""
    return [
        Message(f"Explain {topic} in one sentence."),
        Message(
            f"{topic} is a protocol for connecting AI clients to servers.",
            role="assistant",
        ),
    ]


if __name__ == "__main__":
    mcp.run(transport="stdio", show_banner=False)
```

</details>

<details>
<summary>Full runnable script: <code>03_prompts_client.py</code></summary>

```python
import asyncio
from pathlib import Path

from fastmcp import Client
from fastmcp.client.transports import PythonStdioTransport


async def main() -> None:
    transport = PythonStdioTransport(
        script_path=Path(__file__).with_name("03_prompts_server.py"),
        log_file=Path("/dev/null"),
    )
    async with Client(transport) as client:
        prompts = {p.name: p for p in await client.list_prompts()}
        print("prompts:", sorted(prompts))
        args = [(a.name, a.required) for a in prompts["review"].arguments]
        print("review args:", args)
        assert sorted(prompts) == ["explain", "review"]
        assert args == [("topic", True), ("tone", False)]

        rendered = await client.get_prompt("review", {"topic": "MCP"})
        message = rendered.messages[0]
        print("review:", message.role, message.content.text)
        assert message.role == "user"
        assert message.content.text == "Review MCP in a concise tone."

        rendered = await client.get_prompt("explain", {"topic": "MCP"})
        pairs = [(m.role, m.content.text) for m in rendered.messages]
        for role, text in pairs:
            print(f"{role}: {text}")
        assert pairs == [
            ("user", "Explain MCP in one sentence."),
            (
                "assistant",
                "MCP is a protocol for connecting AI clients to servers.",
            ),
        ]


asyncio.run(main())
```

</details>

---

## 5. Tools vs resources vs prompts

All three capabilities are registered on the same `FastMCP` server and listed by the client, but they answer different questions and are invoked through different client methods:

| Capability | Decorator | Client methods | What it is for | Who chooses it |
| --- | --- | --- | --- | --- |
| Tool | `@mcp.tool` | `list_tools`, `call_tool` | Actions and computations with typed input and output | The model (via the host) |
| Resource | `@mcp.resource` | `list_resources` / `list_resource_templates`, `read_resource` | Read-only context addressed by URI | The client or application, using URIs |
| Prompt | `@mcp.prompt` | `list_prompts`, `get_prompt` | Reusable message templates with arguments | The user or client, explicitly |

`04_list_capabilities_server.py` — focus on one server exposing a tool, a resource and a prompt side by side:

```python
@mcp.tool
def add(a: int, b: int) -> int:
    """Add two integers."""
    return a + b

@mcp.resource("config://version")
def version() -> str:
    """Server version."""
    return "1.0"

@mcp.prompt
def greet(name: str) -> str:
    """Greeting prompt."""
    return f"Say hello to {name}."
```

Expected output (uv run 04_list_capabilities_client.py — starts the server automatically; full scripts below):

```text
resources: ['config://version']
templates: ['users://{user_id}/profile']
prompts: ['greet']
tools: ['add']
```

What to notice:

- **One server, four listings.** The same `mcp` object owns concrete resources, resource templates, prompts and tools; the client queries each with its own `list_*` method over stdio from the separate server process.
- **Static resources and templates are listed separately.** `config://version` appears in `list_resources()`, while `users://{user_id}/profile` appears only in `list_resource_templates()`.
- **Tools, resources and prompts are not interchangeable.** A tool is called for work, a resource is read for context, and a prompt is fetched to get messages — this distinction matches the protocol fundamentals in [Your first FastMCP server](/fastmcp/02-first-fastmcp-server/).
- **Next up:** tools get the deep treatment in [Tools in depth](/fastmcp/04-tools-in-depth/), and running servers over real transports is covered in [Clients and transports](/fastmcp/06-clients-and-transports/).

<details>
<summary>Full runnable script: <code>04_list_capabilities_server.py</code></summary>

```python
from fastmcp import FastMCP

mcp = FastMCP("catalog")


@mcp.tool
def add(a: int, b: int) -> int:
    """Add two integers."""
    return a + b


@mcp.resource("config://version")
def version() -> str:
    """Server version."""
    return "1.0"


@mcp.resource("users://{user_id}/profile")
def profile(user_id: str) -> str:
    """Mock profile text."""
    return f"user {user_id}"


@mcp.prompt
def greet(name: str) -> str:
    """Greeting prompt."""
    return f"Say hello to {name}."


if __name__ == "__main__":
    mcp.run(transport="stdio", show_banner=False)
```

</details>

<details>
<summary>Full runnable script: <code>04_list_capabilities_client.py</code></summary>

```python
import asyncio
from pathlib import Path

from fastmcp import Client
from fastmcp.client.transports import PythonStdioTransport


async def main() -> None:
    transport = PythonStdioTransport(
        script_path=Path(__file__).with_name("04_list_capabilities_server.py"),
        log_file=Path("/dev/null"),
    )
    async with Client(transport) as client:
        resources = sorted(r.uri for r in await client.list_resources())
        templates = sorted(
            t.uri_template for t in await client.list_resource_templates()
        )
        prompts = sorted(p.name for p in await client.list_prompts())
        tools = sorted(t.name for t in await client.list_tools())
        print("resources:", resources)
        print("templates:", templates)
        print("prompts:", prompts)
        print("tools:", tools)
        assert resources == ["config://version"]
        assert templates == ["users://{user_id}/profile"]
        assert prompts == ["greet"]
        assert tools == ["add"]


asyncio.run(main())
```

</details>

---

## 6. What to take away

- **Resources are read-only context addressed by URI.** Static resources map one URI to one function; templated resources map a URI pattern like `users://{user_id}/profile` to function parameters.
- **Set MIME types deliberately.** Returning a `dict` JSON-serializes it, but FastMCP defaults to `text/plain` unless you declare `mime_type="application/json"`.
- **Prompts are message templates, not model calls.** Arguments come from the function signature; return a `str` for one user message or a list of `fastmcp.prompts.Message` objects to control roles and message order.
- **The client API mirrors the capability.** `read_resource` returns content items with `.text` and `.mime_type`, `get_prompt` returns `.messages`, and `list_*` methods show exactly what the server exposes.
- **Tools, resources and prompts share one server but serve different roles** — actions, context and message templates. Keep the server and client in separate files and processes; the client connects over a real transport such as stdio or HTTP.

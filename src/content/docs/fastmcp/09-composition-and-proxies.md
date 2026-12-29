---
title: "FastMCP: Composition and proxies"
description: "Compose FastMCP servers by mounting them with namespaces, front a backend with a proxy, and reshape the exposed tool surface with transforms"
date: 2026-12-29
sidebar:
  order: 10
---

# FastMCP: Composition and proxies

> **Audience:** Anyone building a larger MCP setup who wants to split one server into focused parts, front an existing server with a proxy, or adapt resources for tools-only clients.

Part of the [FastMCP course](/fastmcp/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable scripts are in the collapsible **Full runnable script** blocks in the same section — copy them into new files, run them, and compare the output with the expected output shown above it.

A real MCP deployment rarely stays one server. FastMCP gives you three ways to compose: mount Python servers directly in memory under namespaces, proxy another server through a client connection, and apply transforms that reshape the components a server exposes. Each lesson below separates the composed server and the client into two processes: the server composes its children or proxy and listens over Streamable HTTP, and the client connects to it over HTTP. No network service beyond localhost or API key is needed.

---

## Table of Contents

1. [Setup](#1-setup)
2. [Mounting servers with namespaces](#2-mounting-servers-with-namespaces)
3. [Proxying a server](#3-proxying-a-server)
4. [Exposing resources as tools](#4-exposing-resources-as-tools)
5. [What to take away](#5-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.11 or newer (`fastmcp==4.2.12` requires Python 3.11+)
- [uv](https://docs.astral.sh/uv/)
- No API key and no `.env` file — all lessons here use local FastMCP servers and mock data

### Install dependencies

```bash
uv init fastmcp-composition-demo
cd fastmcp-composition-demo
uv add fastmcp
```

:::caution
These lessons need no `.env` file or API key. When you later point a proxy at a remote URL, keep any credentials in environment variables rather than source or committed config, and never commit a real `.env`.
:::

:::note
A real MCP server and client are **separate processes and usually separate projects**. For runnable tutorials, each lesson uses two files in the same demo project — `NN_topic_server.py` and `NN_topic_client.py` — so you can run them in two terminals without creating two `uv` projects. The server listens on `127.0.0.1:$PORT` (default `8000`) at `/mcp`; the client connects to `MCP_URL` (default `http://127.0.0.1:$PORT/mcp`). In production the server can be packaged and deployed independently and the client can live in another repository.

The outputs below were captured from actual runs of the full scripts and are deterministic: the client prints sorted tool names and resource URIs and asserts every value. Mounting and proxying happen inside the server process; the client only talks to the final server over Streamable HTTP. Focus snippets assume the imports and mock servers defined in the full script for their section. The scripts are verified against `fastmcp==4.2.12` and `mcp==2.4.1`; in this release the proxy helper is `create_proxy()` imported from `fastmcp.server` (the older `FastMCP.as_proxy()` method is gone).
:::

---

## 2. Mounting servers with namespaces

`parent.mount(child, namespace="...")` adds a child server's tools, resources, resource templates and prompts to a parent inside the server process. The namespace prefixes component names: tools and prompts become `<namespace>_<name>`, while resources become `<scheme>://<namespace>/<path>` (templates follow the same URI rule). The link is live — tools added to the child after mounting show up through the parent immediately — and calls through the parent are delegated to the child.

Namespaces solve the collision problem. Without one, two children that both define `status` would compete for the same name. Here the weather and notes servers each define `status`; mounting them as `weather` and `notes` gives each its own identity, and the separate client process sees only the composed gateway over HTTP.

`01_mount_servers_server.py` — focus on mounting both children under namespaces (assumes `FastMCP` from the full server script):

```python
weather = FastMCP("Weather")
@weather.tool
def status() -> str:
    """Report the weather service status."""
    return "weather: ok"
notes = FastMCP("Notes")
@notes.tool
def status() -> str:
    """Report the notes service status."""
    return "notes: ok"
parent = FastMCP("Gateway")
parent.mount(weather, namespace="weather")
parent.mount(notes, namespace="notes")
```

Expected output (terminal 1: uv run 01_mount_servers_server.py; terminal 2: uv run 01_mount_servers_client.py — full scripts below):

```text
tools: ['notes_status', 'weather_status']
resources: ['data://weather/cities']
weather_status: weather: ok
notes_status: notes: ok
```

What to notice:

- Both children define a tool named `status`. The namespaces turn them into `weather_status` and `notes_status`, so the parent can expose both without a conflict.
- Resources are namespaced inside the URI, not the scheme: `data://cities` from the weather server is listed as `data://weather/cities`.
- The client only knows the parent's URL. It never imports `weather` or `notes`; the parent process routes each HTTP call to the mounted server in real time.
- A mounted server's lifespan runs when the parent starts, and the child's middleware chain runs on delegated calls. Namespacing is applied as a transform on the parent's provider side, so the child server itself keeps its original names.

<details>
<summary>Full runnable script: <code>01_mount_servers_server.py</code></summary>

```python
import os

from fastmcp import FastMCP

weather = FastMCP("Weather")


@weather.tool
def status() -> str:
    """Report the weather service status."""
    return "weather: ok"


@weather.resource("data://cities")
def cities() -> str:
    """List the cities the weather service covers."""
    return "Paris,Tokyo"


notes = FastMCP("Notes")


@notes.tool
def status() -> str:
    """Report the notes service status."""
    return "notes: ok"


parent = FastMCP("Gateway")
parent.mount(weather, namespace="weather")
parent.mount(notes, namespace="notes")


if __name__ == "__main__":
    parent.run(
        transport="http",
        host="127.0.0.1",
        port=int(os.environ.get("PORT", "8000")),
        show_banner=False,
    )
```

</details>

<details>
<summary>Full runnable script: <code>01_mount_servers_client.py</code></summary>

```python
import asyncio
import os

from fastmcp import Client

MCP_URL = os.environ.get("MCP_URL", f"http://127.0.0.1:{os.environ.get('PORT', '8000')}/mcp")


async def main() -> None:
    async with Client(MCP_URL) as client:
        tools = sorted(tool.name for tool in await client.list_tools())
        resources = [str(resource.uri) for resource in await client.list_resources()]
        weather_result = await client.call_tool("weather_status", {})
        notes_result = await client.call_tool("notes_status", {})

    print("tools:", tools)
    print("resources:", resources)
    print("weather_status:", weather_result.data)
    print("notes_status:", notes_result.data)
    assert tools == ["notes_status", "weather_status"]
    assert resources == ["data://weather/cities"]
    assert weather_result.data == "weather: ok"
    assert notes_result.data == "notes: ok"


asyncio.run(main())
```

</details>

---

## 3. Proxying a server

`create_proxy(target, name=...)` returns a `FastMCPProxy` server that forwards MCP requests to `target` through a FastMCP `Client` session. In `fastmcp==4.2.12` this is the recommended proxy API; `FastMCP.as_proxy()` from older releases no longer exists. The target can be another `FastMCP` server (as here), a URL such as `http://example.com/mcp`, a path to a server script, a transport, or an MCP config mapping.

The proxy is lazy: creating it does not contact the backend, and each request opens its own backend session by default, so concurrent callers do not share context. Because the target here is an in-memory `FastMCP` server inside the proxy server process, there is no network or subprocess between proxy and backend; the separate client process still reaches the proxy over HTTP. A proxy is transparent from the client's point of view — the backend's tools, resources and prompts keep their names until a parent mounts the proxy with a namespace.

For custom session handling, the lower-level `FastMCPProxy` and `ProxyProvider` classes in `fastmcp.server.providers.proxy` accept a client factory. `create_proxy()` is the convenience wrapper that handles session isolation for you. To combine a proxied backend with local tools, mount the proxy like any other server: `parent.mount(proxy, namespace="inventory")`.

`02_proxy_server.py` — focus on creating a proxy to an in-process server and serving it like any FastMCP server (assumes `FastMCP` and `create_proxy` from the full server script):

```python
inventory = FastMCP("Inventory")

@inventory.tool
def stock(item: str) -> int:
    """Return how many units of an item are in stock."""
    return {"widget": 12, "gadget": 4}.get(item, 0)

proxy = create_proxy(inventory, name="InventoryProxy")
```

Expected output (terminal 1: uv run 02_proxy_server.py; terminal 2: uv run 02_proxy_client.py — full scripts below):

```text
proxy name: InventoryProxy
tools: ['stock']
resources: ['data://items']
stock(widget): 12
stock(doohickey): 0
```

What to notice:

- The proxy is itself a `FastMCP` server, so the client talks to it over HTTP with the same `Client` and the same methods as any other server; the `name="InventoryProxy"` setting is what the client sees as `client.server_info.name`.
- Listing tools and resources on the proxy triggers a client session to `inventory` and forwards the backend's listings; calling `stock` forwards the arguments and returns the backend's result.
- A missing item is not an error in this toy backend: it returns the default `0` from the dict lookup, which shows the proxy relays ordinary return values unchanged.
- `create_proxy()` accepts URLs, file paths and transports too, so the same pattern bridges stdio to HTTP or aggregates remote servers behind one endpoint. For real transports, see [Clients and transports](/fastmcp/06-clients-and-transports/).

<details>
<summary>Full runnable script: <code>02_proxy_server.py</code></summary>

```python
import os

from fastmcp import FastMCP
from fastmcp.server import create_proxy

inventory = FastMCP("Inventory")


@inventory.tool
def stock(item: str) -> int:
    """Return how many units of an item are in stock."""
    return {"widget": 12, "gadget": 4}.get(item, 0)


@inventory.resource("data://items")
def items() -> str:
    """List the item names the inventory tracks."""
    return "gadget,widget"


proxy = create_proxy(inventory, name="InventoryProxy")


if __name__ == "__main__":
    proxy.run(
        transport="http",
        host="127.0.0.1",
        port=int(os.environ.get("PORT", "8000")),
        show_banner=False,
    )
```

</details>

<details>
<summary>Full runnable script: <code>02_proxy_client.py</code></summary>

```python
import asyncio
import os

from fastmcp import Client

MCP_URL = os.environ.get("MCP_URL", f"http://127.0.0.1:{os.environ.get('PORT', '8000')}/mcp")


async def main() -> None:
    async with Client(MCP_URL) as client:
        name = client.server_info.name
        tools = [tool.name for tool in await client.list_tools()]
        resources = [str(resource.uri) for resource in await client.list_resources()]
        result = await client.call_tool("stock", {"item": "widget"})
        missing = await client.call_tool("stock", {"item": "doohickey"})

    print("proxy name:", name)
    print("tools:", tools)
    print("resources:", resources)
    print("stock(widget):", result.data)
    print("stock(doohickey):", missing.data)
    assert name == "InventoryProxy"
    assert tools == ["stock"]
    assert resources == ["data://items"]
    assert result.data == 12
    assert missing.data == 0


asyncio.run(main())
```

</details>

---

## 4. Exposing resources as tools

Transforms change the component surface a server advertises without touching the underlying implementations. `ResourcesAsTools(mcp)` adds two generated tools: `list_resources`, which returns JSON metadata about the server's resources and templates, and `read_resource`, which reads a resource by URI. This is useful for hosts that only understand tools and cannot call the resource methods of MCP directly.

Apply the transform to the `FastMCP` server instance, not a raw provider: the generated tools call back through the server at runtime, so middleware, authorization and visibility rules still apply. `PromptsAsTools(mcp)` is the sibling transform for prompts. Both live in `fastmcp.server.transforms` and are added with `mcp.add_transform(...)`.

FastMCP also includes an OpenAPI provider for composing with REST APIs: `FastMCP.from_openapi(openapi_spec, client=...)` and `FastMCP.from_fastapi(app)` turn endpoints into MCP tools. Both exist in `4.2.12`, but they need a real OpenAPI spec and an HTTP backend, so they are not part of this offline lesson. See [Your first FastMCP server](/fastmcp/02-first-fastmcp-server/) for the component basics these transforms build on.

`03_resources_as_tools_server.py` — focus on turning one resource into tools a tools-only client can call (assumes `FastMCP` and `ResourcesAsTools` from the full server script):

```python
mcp = FastMCP("Handbook")

@mcp.resource("data://handbook")
def handbook() -> str:
    """Return the office handbook."""
    return "Wear a badge. Lock your screen."

mcp.add_transform(ResourcesAsTools(mcp))
```

Expected output (terminal 1: uv run 03_resources_as_tools_server.py; terminal 2: uv run 03_resources_as_tools_client.py — full scripts below):

```text
tools: ['list_resources', 'read_resource']
list_resources: [
  {
    "uri": "data://handbook",
    "name": "handbook",
    "description": "Return the office handbook.",
    "mime_type": "text/plain"
  }
]
read_resource: Wear a badge. Lock your screen.
```

What to notice:

- The resource is still registered as a resource; the transform adds two extra tools to the listing rather than replacing it. `tools` now contains `list_resources` and `read_resource` in sorted order.
- `list_resources` returns pretty-printed JSON with each resource's URI, name, description and MIME type — the same metadata a resource-aware client would see from `resources/list`.
- `read_resource` takes the resource URI as its `uri` argument and returns the text content. Here the argument is part of the tool schema, so a model can discover the URI with `list_resources` and then read it.
- Because the generated tools route through the server process, they respect the same middleware and visibility controls you would add in [Middleware, observability and versioning](/fastmcp/10-middleware-observability-versioning/). The separate client process only sees the resulting tool surface over HTTP.

<details>
<summary>Full runnable script: <code>03_resources_as_tools_server.py</code></summary>

```python
import os

from fastmcp import FastMCP
from fastmcp.server.transforms import ResourcesAsTools

mcp = FastMCP("Handbook")


@mcp.resource("data://handbook")
def handbook() -> str:
    """Return the office handbook."""
    return "Wear a badge. Lock your screen."


mcp.add_transform(ResourcesAsTools(mcp))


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
<summary>Full runnable script: <code>03_resources_as_tools_client.py</code></summary>

```python
import asyncio
import os

from fastmcp import Client

MCP_URL = os.environ.get("MCP_URL", f"http://127.0.0.1:{os.environ.get('PORT', '8000')}/mcp")


async def main() -> None:
    async with Client(MCP_URL) as client:
        tools = sorted(tool.name for tool in await client.list_tools())
        listing = await client.call_tool("list_resources", {})
        reading = await client.call_tool("read_resource", {"uri": "data://handbook"})

    print("tools:", tools)
    print("list_resources:", listing.data)
    print("read_resource:", reading.data)
    assert tools == ["list_resources", "read_resource"]
    assert "data://handbook" in listing.data
    assert reading.data == "Wear a badge. Lock your screen."


asyncio.run(main())
```

</details>

---

## 5. What to take away

- **`mount(child, namespace=...)`** composes in-memory servers and prefixes their names and resource URIs so identical component names can coexist.
- **Mounting is live and delegated:** the parent serves the child's current components, and calls flow through to the child's implementation and middleware inside the server process; clients still connect to the parent over HTTP.
- **`create_proxy(target, name=...)`** wraps another server behind a real client session, bridging in-process servers, scripts, URLs and transports without changing the client-facing surface.
- **Transforms reshape the surface, not the implementation:** `ResourcesAsTools` makes resources callable as tools for tools-only clients, and the same transform slot is how namespaces and version filters work.
- **Pick the lightest composition tool:** mount for Python servers you own, proxy for external processes or remote servers, and transforms when a client needs a different view of the same components. Keep the client as a separate process/repository from the server that composes them.

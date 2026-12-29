---
title: "FastMCP: Tools in depth"
description: "Design typed FastMCP tools with Pydantic schemas, predictable validation, structured results, async handlers and client-facing metadata"
date: 2026-12-29
sidebar:
  order: 5
---

# FastMCP: Tools in depth

> **Audience:** Anyone who has written a basic `@mcp.tool` and wants schemas, errors, structured results and async behavior they can rely on in real clients.

Part of the [FastMCP course](/fastmcp/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output shown above it.

A tool is more than a Python function: its signature becomes a JSON schema the model reads, its return annotation becomes an output contract, and its failures must be distinguishable from bad arguments. This tutorial covers typed schemas with Pydantic, validation versus tool errors, structured results, async tools, and tags/annotations for the registry. Every script runs offline against an in-process server, so no API key or network connection is needed.

---

## Table of Contents

1. [Setup](#1-setup)
2. [Typed tool schemas](#2-typed-tool-schemas)
3. [Validation and tool errors](#3-validation-and-tool-errors)
4. [Structured output](#4-structured-output)
5. [Async tools](#5-async-tools)
6. [Tags, annotations and direct calls](#6-tags-annotations-and-direct-calls)
7. [What to take away](#7-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.11 or newer (FastMCP 4.2 requires Python 3.11+)
- [uv](https://docs.astral.sh/uv/)
- No API key or model endpoint is needed: every script defines a server and calls it in-process with FastMCP's `Client`, and none of them calls a model

### Install dependencies

```bash
uv init fastmcp-tools-in-depth
cd fastmcp-tools-in-depth
uv add fastmcp pydantic
```

`pydantic` is already installed with `fastmcp` (verified: `fastmcp==4.2.12` installs `pydantic==2.14.4`); listing it explicitly documents the direct imports of `BaseModel`, `Field` and `Annotated`. The lessons were verified with `fastmcp==4.2.12`, `mcp==2.4.1` and `pydantic==2.14.4`.

### `.env` template (not needed here)

No script on this page reads `.env`. Later lessons that call a model use the shared configuration:

```bash
LAB_LLM_BASE_URL=https://api.minimax.io/v1
LAB_LLM_API_KEY=your-key-here
LAB_LLM_MODEL=MiniMax-M3.1-Flash
```

:::caution
Never commit `.env` to git — add it to `.gitignore` and keep your real key out of code and tutorials.
:::

:::note
These scripts make no model calls, so their output is deterministic. Each one creates `mcp = FastMCP(...)` and connects an in-process `Client(mcp)`, so no server process, transport or network port is involved. Focus snippets assume the imports and the `mcp` object from the matching full script. Server-side warnings and error logs go to stderr; the expected outputs show stdout only.
:::

---

## 2. Typed tool schemas

The tool's input schema is generated from the function signature. Use a Pydantic `BaseModel` for a nested object, `Annotated[type, Field(...)]` for descriptions and constraints on individual parameters, and a docstring for the tool description.

`01_typed_schema.py` — focus on the Pydantic input model and the annotated tool parameter:

```python
class Item(BaseModel):
    name: str = Field(description="Item name")
    qty: Annotated[int, Field(ge=1, description="Quantity to order")]


@mcp.tool
def create_order(
    item: Item,
    note: Annotated[str, Field(description="Optional order note")] = "",
) -> dict:
    """Create a mock order for one item."""
    return {"item": item.name, "qty": item.qty, "note": note}
```

Expected output (uv run 01_typed_schema.py, no API key needed, deterministic, full script below):

```text
tool: create_order
description: Create a mock order for one item.
required: ['item']
{
  "properties": {
    "name": {
      "description": "Item name",
      "type": "string"
    },
    "qty": {
      "description": "Quantity to order",
      "minimum": 1,
      "type": "integer"
    }
  },
  "required": [
    "name",
    "qty"
  ],
  "type": "object"
}
result: {'item': 'pen', 'qty': 2, 'note': ''}
```

What to notice:

- **The Pydantic model becomes a nested JSON object.** `item` is the only required top-level parameter, and its schema carries its own `properties` and `required: ["name", "qty"]`.
- **Descriptions travel from Python to the schema.** `Field(description=...)` on the model field and `Annotated[..., Field(description=...)]` on `note` both appear in `tool.input_schema`, where the model can read them.
- **Constraints are part of the contract.** `Field(ge=1)` on `qty` becomes `"minimum": 1` in the schema, and FastMCP enforces it again when the tool is called.
- **Defaults make parameters optional.** `note` defaults to `""`, so it is absent from `required` and has `"default": ""`; the call can omit it and the function receives the default.
- **The docstring is the tool description.** `list_tools()` returns MCP `Tool` objects whose `.input_schema` is the same JSON schema a model receives. Passing a nested dict for `item` is validated into an `Item` before the function body runs.

<details>
<summary>Full runnable script: <code>01_typed_schema.py</code></summary>

```python
import asyncio
import json
from typing import Annotated

from fastmcp import Client, FastMCP
from pydantic import BaseModel, Field

mcp = FastMCP("order-tools")


class Item(BaseModel):
    name: str = Field(description="Item name")
    qty: Annotated[int, Field(ge=1, description="Quantity to order")]


@mcp.tool
def create_order(
    item: Item,
    note: Annotated[str, Field(description="Optional order note")] = "",
) -> dict:
    """Create a mock order for one item."""
    return {"item": item.name, "qty": item.qty, "note": note}


async def main() -> None:
    async with Client(mcp) as client:
        tool = (await client.list_tools())[0]
        schema = tool.input_schema
        item = schema["properties"]["item"]
        print("tool:", tool.name)
        print("description:", tool.description)
        print("required:", schema["required"])
        print(json.dumps(item, indent=2, sort_keys=True))
        assert tool.name == "create_order"
        assert tool.description == "Create a mock order for one item."
        assert schema["required"] == ["item"]
        assert item["required"] == ["name", "qty"]
        assert item["properties"]["qty"]["minimum"] == 1
        assert item["properties"]["name"]["description"] == "Item name"
        assert schema["properties"]["note"]["description"] == "Optional order note"
        assert schema["properties"]["note"]["default"] == ""

        result = await client.call_tool(
            "create_order", {"item": {"name": "pen", "qty": 2}}
        )
        print("result:", result.data)
        assert result.data == {"item": "pen", "qty": 2, "note": ""}


asyncio.run(main())
```

</details>

---

## 3. Validation and tool errors

FastMCP validates arguments before the function runs, and whatever happens inside the function is a separate failure mode. In FastMCP 4.2.12 `Client.call_tool` surfaces both as `ToolError` by default; pass `raise_on_error=False` to inspect the error result instead. A tool can also return a `ToolResult` with `is_error=True` to report a handled error as content.

`02_validation_errors.py` — focus on a raising tool and a tool that returns an error result:

```python
@mcp.tool
def divide(a: float, b: float) -> float:
    """Divide a by b; b must not be zero."""
    if b == 0:
        raise ValueError("b must not be zero")
    return a / b

@mcp.tool
def set_level(level: str) -> ToolResult | str:
    """Set a mock level to low, medium or high."""
    if level not in {"low", "medium", "high"}:
        return ToolResult(content=f"invalid level: {level}", is_error=True)
    return f"level set to {level}"
```

Expected output (uv run 02_validation_errors.py, no API key needed, deterministic, full script below):

```text
valid: 0.5 is_error: False
bad type -> ToolError validation error: True
zero -> ToolError | Error calling tool 'divide': b must not be zero
no raise -> is_error: True data: None
no raise text: Error calling tool 'divide': b must not be zero
handled -> True invalid level: urgent
ok -> level set to high data: None
```

What to notice:

- **Argument validation happens before your code runs.** Calling `divide` with `{"a": "abc", "b": 2}` fails Pydantic validation; the `ToolError` text contains `"validation error for call[divide]"` and says `a` must be a number, but the script asserts only the stable `"validation error"` substring rather than the full Pydantic wording.
- **Exceptions from the tool body are wrapped as tool errors.** Raising `ValueError("b must not be zero")` becomes `ToolError` with the message `Error calling tool 'divide': b must not be zero`.
- **By default the client raises.** Both failures above arrive as `ToolError`. With `raise_on_error=False`, `call_tool` returns a `CallToolResult` with `.is_error == True`, `.data is None`, `.structured_content is None`, and the error text in `.content[0].text`.
- **`ToolResult(is_error=True)` is a handled error.** `set_level` does not raise; it returns error content, which the client reports as `is_error=True` and the same text. With the default `raise_on_error=True`, the client raises `ToolError("invalid level: urgent")`; with `raise_on_error=False` you can inspect the result as the script does.
- **A non-error string return has no structured data.** `set_level` is annotated `ToolResult | str`, so it has no structured output schema; its `ok` result carries `"level set to high"` in `.content[0].text` and `.data` is `None`. FastMCP logs the server-side validation warning and body traceback to stderr; the output above is stdout only.

<details>
<summary>Full runnable script: <code>02_validation_errors.py</code></summary>

```python
import asyncio

from fastmcp import Client, FastMCP
from fastmcp.exceptions import ToolError
from fastmcp.tools import ToolResult

mcp = FastMCP("validated-tools")


@mcp.tool
def divide(a: float, b: float) -> float:
    """Divide a by b; b must not be zero."""
    if b == 0:
        raise ValueError("b must not be zero")
    return a / b

@mcp.tool
def set_level(level: str) -> ToolResult | str:
    """Set a mock level to low, medium or high."""
    if level not in {"low", "medium", "high"}:
        return ToolResult(content=f"invalid level: {level}", is_error=True)
    return f"level set to {level}"

async def main() -> None:
    async with Client(mcp) as client:
        good = await client.call_tool("divide", {"a": 1, "b": 2})
        print("valid:", good.data, "is_error:", good.is_error)
        assert good.data == 0.5 and good.is_error is False

        try:
            await client.call_tool("divide", {"a": "abc", "b": 2})
        except ToolError as exc:
            is_validation = "validation error" in str(exc)
            print("bad type ->", type(exc).__name__, "validation error:", is_validation)
            assert is_validation is True

        try:
            await client.call_tool("divide", {"a": 1, "b": 0})
        except ToolError as exc:
            print("zero ->", type(exc).__name__, "|", str(exc))
            assert str(exc) == "Error calling tool 'divide': b must not be zero"

        failed = await client.call_tool("divide", {"a": 1, "b": 0}, raise_on_error=False)
        print("no raise ->", "is_error:", failed.is_error, "data:", failed.data)
        print("no raise text:", failed.content[0].text)
        assert failed.is_error is True and failed.data is None

        handled = await client.call_tool("set_level", {"level": "urgent"}, raise_on_error=False)
        print("handled ->", handled.is_error, handled.content[0].text)
        assert handled.is_error is True
        assert handled.content[0].text == "invalid level: urgent"

        ok = await client.call_tool("set_level", {"level": "high"})
        print("ok ->", ok.content[0].text, "data:", ok.data)
        assert ok.data is None and ok.content[0].text == "level set to high"

asyncio.run(main())
```

</details>

---

## 4. Structured output

A tool's return annotation becomes its output schema. When a tool returns a dict or list, `Client.call_tool` returns a parsed result object: `.data` is the typed Python value, `.structured_content` is the JSON object sent on the wire, and `.content` holds the text block the model sees.

`03_structured_output.py` — focus on tools annotated with `dict` and `list[str]` return types:

```python
@mcp.tool
def order_summary(order_id: int) -> dict:
    """Return a mock order summary as a dictionary."""
    return {"order_id": order_id, "items": ["pen", "notebook"], "total": 2}


@mcp.tool
def item_names() -> list[str]:
    """Return the mock item names as a list."""
    return ["pen", "notebook"]
```

Expected output (uv run 03_structured_output.py, no API key needed, deterministic, full script below):

```text
order_summary schema: {'additionalProperties': True, 'type': 'object'}
item_names schema: {'properties': {'result': {'items': {'type': 'string'}, 'type': 'array'}}, 'required': ['result'], 'type': 'object', 'x-fastmcp-wrap-result': True}
dict data: {'order_id': 7, 'items': ['pen', 'notebook'], 'total': 2}
dict structured: {'order_id': 7, 'items': ['pen', 'notebook'], 'total': 2}
dict content: {"order_id":7,"items":["pen","notebook"],"total":2}
list data: ['pen', 'notebook']
list structured: {'result': ['pen', 'notebook']}
list content: ["pen","notebook"]
```

What to notice:

- **The return annotation drives the output schema.** `-> dict` produces a generic object schema (`additionalProperties: true`). `-> list[str]` is wrapped as `{"result": [...]}` with `"x-fastmcp-wrap-result": true`, because MCP structured content must be a JSON object.
- **`.data` is the parsed value, `.structured_content` is the wire object.** For the dict tool they are equal; for the list tool `.data` is the bare list `["pen", "notebook"]` while `.structured_content` is `{"result": ["pen", "notebook"]}`. The client unwraps the list using the output schema.
- **`.content` is the human/model-readable text block.** It contains compact JSON (`{"order_id":7,...}` or `["pen","notebook"]`), so models that read text still see the result. `json.loads(result.content[0].text) == result.data` for the dict result.
- **Use a Pydantic model return type when you want field-level output schemas.** FastMCP builds the output schema from the model's fields and the client validates `.data` against it; plain `dict` is fine for tiny payloads but leaves the schema open.
- **Assertions cover all three views.** The script checks `.data`, `.structured_content` and the parsed `.content[0].text`, so a serialization change cannot pass silently.

<details>
<summary>Full runnable script: <code>03_structured_output.py</code></summary>

```python
import asyncio
import json

from fastmcp import Client, FastMCP

mcp = FastMCP("inventory-tools")


@mcp.tool
def order_summary(order_id: int) -> dict:
    """Return a mock order summary as a dictionary."""
    return {"order_id": order_id, "items": ["pen", "notebook"], "total": 2}


@mcp.tool
def item_names() -> list[str]:
    """Return the mock item names as a list."""
    return ["pen", "notebook"]


async def main() -> None:
    async with Client(mcp) as client:
        schemas = {t.name: t.output_schema for t in await client.list_tools()}
        print("order_summary schema:", schemas["order_summary"])
        print("item_names schema:", schemas["item_names"])
        assert schemas["order_summary"] == {
            "additionalProperties": True,
            "type": "object",
        }
        assert schemas["item_names"]["x-fastmcp-wrap-result"] is True

        summary = await client.call_tool("order_summary", {"order_id": 7})
        print("dict data:", summary.data)
        print("dict structured:", summary.structured_content)
        print("dict content:", summary.content[0].text)
        assert isinstance(summary.data, dict)
        assert summary.data["total"] == 2
        assert summary.structured_content == summary.data
        assert json.loads(summary.content[0].text) == summary.data

        names = await client.call_tool("item_names", {})
        print("list data:", names.data)
        print("list structured:", names.structured_content)
        print("list content:", names.content[0].text)
        assert names.data == ["pen", "notebook"]
        assert names.structured_content == {"result": ["pen", "notebook"]}
        assert names.content[0].text == '["pen","notebook"]'


asyncio.run(main())
```

</details>

---

## 5. Async tools

Mark a tool `async def` when it waits on I/O — an HTTP call, a database query, a file or queue operation with an async client. FastMCP awaits coroutine tools on its event loop, while ordinary `def` tools are run in a worker thread by default (`run_in_thread=True`). The client always awaits `call_tool`, so callers see no difference.

`04_async_tools.py` — focus on one async tool and one sync tool on the same server:

```python
@mcp.tool
async def lookup_status(order_id: int) -> dict:
    """Look up a mock order status asynchronously."""
    await asyncio.sleep(0.01)
    status = "shipped" if order_id % 2 == 0 else "packing"
    return {"order_id": order_id, "status": status}


@mcp.tool
def double(value: int) -> int:
    """Double an integer synchronously."""
    return value * 2
```

Expected output (uv run 04_async_tools.py, no API key needed, deterministic, full script below):

```text
lookup_status is coroutine: True
async tool: {'order_id': 4, 'status': 'shipped'}
sync tool: 10
async tool: {'order_id': 5, 'status': 'packing'}
```

What to notice:

- **The async tool yields while waiting.** `await asyncio.sleep(0.01)` replaces what would be a real network or database wait; it keeps the event loop free instead of blocking it, which is why async matters for I/O-bound tools.
- **Sync tools are still supported.** `double` is a plain function; FastMCP runs it in a worker thread by default, so it does not block the event loop either. For long CPU-bound work or libraries with async clients, choosing async is still the clearer design.
- **The client code is identical.** Both tools are called with `await client.call_tool(...)`; the result `.data` is the parsed dict for the async tool and the integer `10` for the sync tool.
- **The decorator returns the original coroutine function.** `inspect.iscoroutinefunction(lookup_status)` is `True`, and the assertion locks that in.
- **Timing is deterministic here because the sleep is tiny and local.** No network is involved; the output values depend only on `order_id`.

<details>
<summary>Full runnable script: <code>04_async_tools.py</code></summary>

```python
import asyncio
import inspect

from fastmcp import Client, FastMCP

mcp = FastMCP("async-tools")


@mcp.tool
async def lookup_status(order_id: int) -> dict:
    """Look up a mock order status asynchronously."""
    await asyncio.sleep(0.01)
    status = "shipped" if order_id % 2 == 0 else "packing"
    return {"order_id": order_id, "status": status}


@mcp.tool
def double(value: int) -> int:
    """Double an integer synchronously."""
    return value * 2


async def main() -> None:
    print("lookup_status is coroutine:", inspect.iscoroutinefunction(lookup_status))
    assert inspect.iscoroutinefunction(lookup_status) is True

    async with Client(mcp) as client:
        status = await client.call_tool("lookup_status", {"order_id": 4})
        doubled = await client.call_tool("double", {"value": 5})
        print("async tool:", status.data)
        print("sync tool:", doubled.data)
        assert status.data == {"order_id": 4, "status": "shipped"}
        assert doubled.data == 10

        other = await client.call_tool("lookup_status", {"order_id": 5})
        print("async tool:", other.data)
        assert other.data == {"order_id": 5, "status": "packing"}


asyncio.run(main())
```

</details>

---

## 6. Tags, annotations and direct calls

Two pieces of metadata help clients and operators: `tags` group tools in a registry, and `annotations` carry MCP behavior hints such as read-only and idempotent. Separately, FastMCP 4 decorators return the original function, so a decorated tool can still be called directly in tests.

`05_tags_and_direct_calls.py` — focus on attaching tags and annotations to a tool:

```python
@mcp.tool(
    tags={"math", "safe"},
    annotations={"readOnlyHint": True, "idempotentHint": True},
)
def add(a: int, b: int) -> int:
    """Add two integers without side effects."""
    return a + b
```

Expected output (uv run 05_tags_and_direct_calls.py, no API key needed, deterministic, full script below):

```text
direct call: 5 | function name: add
tags: ['math', 'safe']
read_only_hint: True
idempotent_hint: True
result: 5
```

What to notice:

- **Tags are listed on the wire in tool metadata.** FastMCP 4.2.12 exposes them as `tool.meta["fastmcp"]["tags"]`; the script sorts them before comparing. Tags are useful for filtering and visibility features in larger servers, not as an access-control mechanism by themselves.
- **Annotations become MCP hints.** `annotations={"readOnlyHint": True, "idempotentHint": True}` is parsed into a `ToolAnnotations` object with snake_case attributes (`read_only_hint`, `idempotent_hint`) on the listed tool. Hints tell clients the tool is safe to call repeatedly and does not modify state, but they do not enforce anything — make the implementation match the hint.
- **Decorated functions remain callable directly.** `@mcp.tool` registers the tool on `mcp` and returns the original function: `add(2, 3)` is `5` and `add.__name__` is `"add"`. This keeps plain unit tests simple.
- **A direct call bypasses MCP.** Calling `add(2, 3)` skips schema validation, the client, and result serialization; test the protocol path through `Client` (or the dedicated testing tools) when that behavior matters.
- **Metadata and behavior are both visible to the client.** The same script checks the listed tag/annotation values and calls the tool through `Client.call_tool`, getting `.data == 5`.

<details>
<summary>Full runnable script: <code>05_tags_and_direct_calls.py</code></summary>

```python
import asyncio

from fastmcp import Client, FastMCP

mcp = FastMCP("tagged-tools")


@mcp.tool(
    tags={"math", "safe"},
    annotations={"readOnlyHint": True, "idempotentHint": True},
)
def add(a: int, b: int) -> int:
    """Add two integers without side effects."""
    return a + b


async def main() -> None:
    print("direct call:", add(2, 3), "| function name:", add.__name__)
    assert add(2, 3) == 5

    async with Client(mcp) as client:
        tool = (await client.list_tools())[0]
        tags = sorted(tool.meta["fastmcp"]["tags"])
        print("tags:", tags)
        print("read_only_hint:", tool.annotations.read_only_hint)
        print("idempotent_hint:", tool.annotations.idempotent_hint)
        result = await client.call_tool("add", {"a": 2, "b": 3})
        print("result:", result.data)
        assert tags == ["math", "safe"]
        assert tool.annotations.read_only_hint is True
        assert tool.annotations.idempotent_hint is True
        assert result.data == 5


asyncio.run(main())
```

</details>

---

## 7. What to take away

- **Design signatures for the model.** Pydantic models, `Annotated[..., Field(...)]` descriptions, constraints and docstrings all become the tool schema returned by `list_tools()`.
- **Validation errors and tool-body exceptions are both `ToolError` by default in FastMCP 4.2.12.** Use `raise_on_error=False` to get a `CallToolResult` with `.is_error`, `.data` and `.content` for controlled handling; return `ToolResult(..., is_error=True)` for handled tool errors.
- **Return annotations define structured output.** `.data` is the parsed Python value, `.structured_content` is the wire object (with list returns wrapped as `{"result": ...}`), and `.content` carries the text JSON block.
- **Use async tools for I/O-bound waits;** plain sync tools run in a worker thread by default, and the client awaits `call_tool` either way.
- **Metadata is part of the interface.** Tags live under `tool.meta["fastmcp"]["tags"]`, annotations appear on `tool.annotations`, and decorated functions stay directly callable for unit tests.
- **Continue with** [Resources and prompts](/fastmcp/03-resources-and-prompts/) for the other two MCP capabilities, [Context and interactions](/fastmcp/05-context-and-interactions/) for logging, progress and elicitation, and [Testing MCP servers](/fastmcp/07-testing-mcp-servers/) for in-process and transport tests; the basics are in [Your first FastMCP server](/fastmcp/02-first-fastmcp-server/).

---
title: "FastMCP: Capstone: agentic MCP system"
description: "Build a helpdesk MCP server end to end: typed tools, guarded writes and audit, resources, prompts, context progress and logging, a LangGraph agent bridge over HTTP and a test harness"
date: 2026-12-29
sidebar:
  order: 15
---

# FastMCP: Capstone: agentic MCP system

> **Audience:** Anyone who has finished the FastMCP lessons and wants to see the server, safety, context, agent integration and tests working together in one system.

Part of the [FastMCP course](/fastmcp/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output shown above it.

This capstone builds a small helpdesk MCP server for mock support tickets and exercises it from separate client scripts over streamable HTTP. It combines typed tools with validation, a guarded write tool with an audit log, static and templated resources, a prompt, progress and log messages through `Context`, an audit middleware, an agent-side bridge that turns MCP tools into LangChain `StructuredTool`s inside a LangGraph graph, and a final test harness that runs in-process tests plus a real process smoke test. Everything is deterministic and runs offline; no model or API key is needed, and the prose explains where a real LLM would slot into the same design.

---

## Table of Contents

1. [Setup](#1-setup)
2. [The domain and server skeleton](#2-the-domain-and-server-skeleton)
3. [Safe writes: approval and audit log](#3-safe-writes-approval-and-audit-log)
4. [Resources, prompts and context in a workflow](#4-resources-prompts-and-context-in-a-workflow)
5. [Agent integration: bridging MCP tools into LangGraph](#5-agent-integration-bridging-mcp-tools-into-langgraph)
6. [Production checklist and in-process test harness](#6-production-checklist-and-in-process-test-harness)
7. [What to take away](#7-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.11 or newer (`fastmcp==4.2.12` requires Python 3.11+)
- [uv](https://docs.astral.sh/uv/) (or pip/venv — the imports are the same)
- **No API key or model endpoint is needed.** All scripts use deterministic mock data and a deterministic graph router. No `.env` file is required.

### Install dependencies

```bash
uv init fastmcp-capstone
cd fastmcp-capstone
uv add fastmcp langchain langgraph
```

The scripts were verified with `fastmcp==4.2.12`, `mcp==2.4.1`, `langchain==1.7.1` and `langgraph==1.3.6`. `pydantic` is installed with FastMCP. `langchain-mcp-adapters` is **not** required: lesson 5 builds the bridge manually from `client.list_tools()` and `client.call_tool()` to LangChain's `StructuredTool` and LangGraph's `StateGraph`.

A real MCP server and client are **separate processes and usually separate projects**. For runnable tutorials, each normal lesson uses two files in the same demo project — `NN_topic_server.py` and `NN_topic_client.py` — so you can run them in two terminals without creating two `uv` projects. In production the server can be packaged and deployed independently (stdio executable or HTTP service) and the client can live in another repo.

Every normal lesson here uses **streamable HTTP**: the server reads `PORT` (default `8000`), binds `127.0.0.1` and serves `/mcp`; the client connects to `MCP_URL`, defaulting to `http://127.0.0.1:$PORT/mcp`. Server scripts disable FastMCP logging and the startup banner so stdout stays clean. State such as the ticket list and audit log lives in the server process; clients see it only through MCP tools and resources — which is why lesson 3 exposes the audit list as a resource and lesson 5 verifies writes by reading the ticket back through a tool.

:::caution
No `.env` file or credential is needed for these lessons. If you later replace the deterministic router with a real model, keep the `LAB_LLM_*` values in a gitignored `.env` (placeholder key only: `LAB_LLM_API_KEY=your-key-here`), never commit that file, and never let the model control an approval decision by itself.
:::

:::note
All outputs below are deterministic and were captured from actual runs of the full scripts on this page; there are no model calls, so there is no wording variation. Expected-output captions show the run order for the two terminals and print client stdout only. FastMCP/MCP 2.4.1 emits an `MCPDeprecationWarning` about the legacy logging capability (SEP-2577) on server stderr in lesson 4; the log and progress notifications still reach the client. Focus snippets assume the imports, mock data and helpers defined in the full script in the same section, and belong to the named server or client file.
:::

---

## 2. The domain and server skeleton

The domain is a tiny helpdesk. `TICKETS` is a dictionary of mock tickets, each with an `id`, `title`, `status` and `comments` list. The server exposes two typed tools (`get_ticket` and `add_comment`), a static policy resource, a templated ticket resource and a triage prompt, then serves them over HTTP. The client connects to the server's URL and discovers that surface over the protocol. The write tool already defaults to `approved=False` so the unsafe path is not the default; the next lesson examines that guard in detail.

`01_domain_and_skeleton_server.py` — focus on a typed read tool with an explicit validation error (assumes `TICKETS`, `mcp` and `ToolError` from the full server script):

```python
@mcp.tool
def get_ticket(ticket_id: str) -> dict:
    """Return a ticket by id."""
    if ticket_id not in TICKETS:
        raise ToolError(f"unknown ticket: {ticket_id}")
    return {**TICKETS[ticket_id], "comments": list(TICKETS[ticket_id]["comments"])}
```

Expected output (terminal 1: uv run 01_domain_and_skeleton_server.py; terminal 2: uv run 01_domain_and_skeleton_client.py — full scripts below):

```text
tools: ['add_comment', 'get_ticket']
resources: ['helpdesk://policy']
templates: ['helpdesk://tickets/{ticket_id}']
prompts: ['triage_prompt']
ticket: {'id': 'T-100', 'title': 'Printer offline', 'status': 'open', 'comments': []}
missing ticket: unknown ticket: T-999
```

What to notice:

- **Server and client are separate processes.** `TICKETS` and `mcp` exist only in the server file; the client connects to `URL` over streamable HTTP and discovers the full surface with `list_tools()`, `list_resources()`, `list_resource_templates()` and `list_prompts()`. `uri_template` is the FastMCP 4 field on the template object.
- **Type hints and docstrings are the interface.** `get_ticket(ticket_id: str) -> dict` gives the model a typed schema and a one-line description; returning a copy of the comments list keeps callers from mutating server state accidentally.
- **Validation errors are part of the contract.** An unknown id raises `ToolError("unknown ticket: T-999")` inside the server tool. Over HTTP the client gets a result with `is_error=True` when it passes `raise_on_error=False`, so the missing-ticket path is inspected instead of aborting the script.
- **Resources and prompts are discovered the same way tools are.** The static `helpdesk://policy` resource, the `helpdesk://tickets/{ticket_id}` template and the `triage_prompt` prompt are all listed by the remote client; reading and rendering them is the focus of lesson 4.
- **The write surface starts guarded.** `add_comment` already requires `approved=True`, so even the skeleton never exposes an unguarded mutation by default.
- **Run order matters.** Start the server in terminal 1; it keeps serving on `127.0.0.1:8000` until you stop it. Run the client in terminal 2; it exits cleanly. If you change `PORT`, set `MCP_URL` for the client to the matching URL.

<details>
<summary>Full runnable script: <code>01_domain_and_skeleton_server.py</code></summary>

```python
import logging
import os

from fastmcp import FastMCP
from fastmcp.exceptions import ToolError

logging.disable(logging.CRITICAL)
TICKETS = {
    "T-100": {"id": "T-100", "title": "Printer offline", "status": "open", "comments": []},
    "T-101": {"id": "T-101", "title": "VPN keeps disconnecting", "status": "pending", "comments": []},
}
mcp = FastMCP("helpdesk", instructions="Read tickets, then comment only with approval.")

@mcp.tool
def get_ticket(ticket_id: str) -> dict:
    """Return a ticket by id."""
    if ticket_id not in TICKETS:
        raise ToolError(f"unknown ticket: {ticket_id}")
    return {**TICKETS[ticket_id], "comments": list(TICKETS[ticket_id]["comments"])}

@mcp.tool
def add_comment(ticket_id: str, text: str, approved: bool = False) -> dict:
    """Append a comment to a ticket; requires approved=True."""
    if not approved:
        return {"ok": False, "reason": "approval required"}
    TICKETS[ticket_id]["comments"].append(text)
    return {"ok": True, "comments": len(TICKETS[ticket_id]["comments"])}

@mcp.resource("helpdesk://policy")
def support_policy() -> str:
    """The support desk policy."""
    return "Escalate only after a human approves the reply."

@mcp.resource("helpdesk://tickets/{ticket_id}")
def ticket_resource(ticket_id: str) -> str:
    """A compact text view of one ticket."""
    ticket = TICKETS[ticket_id]
    return f"{ticket['id']} [{ticket['status']}] {ticket['title']}"

@mcp.prompt
def triage_prompt(ticket_id: str) -> str:
    """Draft a triage request for a ticket."""
    return f"Triage ticket {ticket_id}. Read it, check the policy, then suggest the next step."

if __name__ == "__main__":
    port = int(os.environ.get("PORT", "8000"))
    mcp.run(transport="http", host="127.0.0.1", port=port, show_banner=False)
```

</details>

<details>
<summary>Full runnable script: <code>01_domain_and_skeleton_client.py</code></summary>

```python
import asyncio
import os

from fastmcp import Client

URL = os.environ.get("MCP_URL", f"http://127.0.0.1:{os.environ.get('PORT', '8000')}/mcp")

async def main() -> None:
    async with Client(URL) as client:
        tools = sorted(tool.name for tool in await client.list_tools())
        resources = [str(resource.uri) for resource in await client.list_resources()]
        templates = [template.uri_template for template in await client.list_resource_templates()]
        prompts = [prompt.name for prompt in await client.list_prompts()]
        ticket = (await client.call_tool("get_ticket", {"ticket_id": "T-100"})).data
        missing = await client.call_tool("get_ticket", {"ticket_id": "T-999"}, raise_on_error=False)
    assert tools == ["add_comment", "get_ticket"]
    assert resources == ["helpdesk://policy"]
    assert templates == ["helpdesk://tickets/{ticket_id}"]
    assert prompts == ["triage_prompt"]
    assert ticket["id"] == "T-100" and ticket["comments"] == []
    assert missing.is_error and missing.content[0].text == "unknown ticket: T-999"
    print("tools:", tools)
    print("resources:", resources)
    print("templates:", templates)
    print("prompts:", prompts)
    print("ticket:", ticket)
    print("missing ticket:", missing.content[0].text)

asyncio.run(main())
```

</details>

---

## 3. Safe writes: approval and audit log

A write tool is where an agent can do real damage, so it needs more than a friendly docstring. This version validates the ticket and comment text before touching state, refuses to mutate unless `approved=True`, and appends every denied or accepted attempt to an `AUDIT` list in the server process. The audit list is exposed read-only as the `helpdesk://audit` resource so the separate client can verify it through MCP instead of importing server globals. The client demonstrates that a denied call and an invalid call leave the ticket unchanged, and that only the approved call updates the ticket and produces an `accepted` audit entry.

`02_safe_write_server.py` — focus on the guarded `add_comment` tool and its audit entries (verbatim from the full server script, which defines `TICKETS`, `AUDIT`, `mcp` and `ToolError`):

```python
@mcp.tool
def add_comment(ticket_id: str, text: str, approved: bool = False) -> dict:
    """Append a comment to a ticket; requires approved=True after human approval."""
    if ticket_id not in TICKETS:
        raise ToolError(f"unknown ticket: {ticket_id}")
    clean = text.strip()
    if not clean:
        raise ToolError("comment must not be empty")
    if not approved:
        AUDIT.append({"ticket": ticket_id, "action": "denied", "chars": len(clean)})
        return {"ok": False, "reason": "approval required"}
    TICKETS[ticket_id]["comments"].append(clean)
    AUDIT.append({"ticket": ticket_id, "action": "accepted", "chars": len(clean)})
    return {"ok": True, "comments": len(TICKETS[ticket_id]["comments"])}
```

Expected output (terminal 1: uv run 02_safe_write_server.py; terminal 2: uv run 02_safe_write_client.py — full scripts below):

```text
denied: {'ok': False, 'reason': 'approval required'}
comments after denial: []
validation error: comment must not be empty
accepted: {'ok': True, 'comments': 1}
comments after approval: ['Escalating to ops']
audit: [('denied', 17), ('accepted', 17)]
```

What to notice:

- **Denied calls change nothing.** Calling `add_comment` without `approved=True` returns `{"ok": False, "reason": "approval required"}` and the ticket's comments are still empty on the next read. The audit log records `denied` with the cleaned text length.
- **Validation happens before mutation.** A whitespace-only comment raises `ToolError("comment must not be empty")` and never reaches the approval branch or the append, so the ticket and audit log stay clean. Ordering checks this way makes failure behavior predictable.
- **Only the approved path updates state and writes `accepted`.** Because the server is a separate process, the client reads the ticket back with `get_ticket` and fetches the audit log from the `helpdesk://audit` resource, then parses the JSON. The final audit list has exactly `[('denied', 17), ('accepted', 17)]`: one attempt of each kind, both for the same 17-character comment. The state assertion and the audit assertion agree.
- **A boolean argument is a guardrail, not authorization.** A model can set `approved=True` itself. In production the approval must come from a trusted channel — a human confirmation step or elicitation, an authenticated user role or scope, or a server-side approval token the model never sees. See [auth and security](/fastmcp/11-auth-and-security/) and [tools in depth](/fastmcp/04-tools-in-depth/).
- **Audit after state change in real systems.** Here the in-memory list is enough to see the pattern; with a database, perform the update and audit insert in one transaction and accept an idempotency key so retries cannot double-write.

<details>
<summary>Full runnable script: <code>02_safe_write_server.py</code></summary>

```python
import json
import logging
import os

from fastmcp import FastMCP
from fastmcp.exceptions import ToolError

logging.disable(logging.CRITICAL)
TICKETS = {
    "T-100": {"id": "T-100", "title": "Printer offline", "status": "open", "comments": []},
}
AUDIT: list[dict] = []
mcp = FastMCP("helpdesk")

@mcp.tool
def get_ticket(ticket_id: str) -> dict:
    """Return a ticket by id."""
    ticket = TICKETS[ticket_id]
    return {**ticket, "comments": list(ticket["comments"])}

@mcp.tool
def add_comment(ticket_id: str, text: str, approved: bool = False) -> dict:
    """Append a comment to a ticket; requires approved=True after human approval."""
    if ticket_id not in TICKETS:
        raise ToolError(f"unknown ticket: {ticket_id}")
    clean = text.strip()
    if not clean:
        raise ToolError("comment must not be empty")
    if not approved:
        AUDIT.append({"ticket": ticket_id, "action": "denied", "chars": len(clean)})
        return {"ok": False, "reason": "approval required"}
    TICKETS[ticket_id]["comments"].append(clean)
    AUDIT.append({"ticket": ticket_id, "action": "accepted", "chars": len(clean)})
    return {"ok": True, "comments": len(TICKETS[ticket_id]["comments"])}

@mcp.resource("helpdesk://audit")
def audit_log() -> str:
    """Return the audit entries recorded so far."""
    return json.dumps(AUDIT)

if __name__ == "__main__":
    port = int(os.environ.get("PORT", "8000"))
    mcp.run(transport="http", host="127.0.0.1", port=port, show_banner=False)
```

</details>

<details>
<summary>Full runnable script: <code>02_safe_write_client.py</code></summary>

```python
import asyncio
import json
import os

from fastmcp import Client

URL = os.environ.get("MCP_URL", f"http://127.0.0.1:{os.environ.get('PORT', '8000')}/mcp")

async def main() -> None:
    async with Client(URL) as client:
        denied = (await client.call_tool(
            "add_comment", {"ticket_id": "T-100", "text": "Escalating to ops"}
        )).data
        after_denial = (await client.call_tool("get_ticket", {"ticket_id": "T-100"})).data["comments"]
        blank = await client.call_tool(
            "add_comment", {"ticket_id": "T-100", "text": "   "}, raise_on_error=False
        )
        accepted = (await client.call_tool(
            "add_comment", {"ticket_id": "T-100", "text": "Escalating to ops", "approved": True}
        )).data
        after_accept = (await client.call_tool("get_ticket", {"ticket_id": "T-100"})).data["comments"]
        audit = json.loads((await client.read_resource("helpdesk://audit"))[0].text)
    assert denied == {"ok": False, "reason": "approval required"}
    assert after_denial == []
    assert blank.is_error and blank.content[0].text == "comment must not be empty"
    assert accepted == {"ok": True, "comments": 1}
    assert after_accept == ["Escalating to ops"]
    assert [(entry["action"], entry["chars"]) for entry in audit] == [("denied", 17), ("accepted", 17)]
    print("denied:", denied)
    print("comments after denial:", after_denial)
    print("validation error:", blank.content[0].text)
    print("accepted:", accepted)
    print("comments after approval:", after_accept)
    print("audit:", [(entry["action"], entry["chars"]) for entry in audit])

asyncio.run(main())
```

</details>

---

## 4. Resources, prompts and context in a workflow

Resources give the model reference data, prompts give it a reusable starting message, and `Context` lets a running tool report progress and write log messages. This lesson reads both resources, renders the triage prompt, and calls a `build_digest` tool that loops over tickets, emits a log message and a progress notification per ticket, and returns a digest. The tool runs in the server process while the client is connected over HTTP, so `ctx.info` and `ctx.report_progress` travel back to the client as MCP notifications; the client captures both streams.

`03_resources_prompts_context_server.py` — focus on a tool that reports progress and logs through `Context` (verbatim from the full server script, which defines `TICKETS`, `mcp` and `Context`):

```python
@mcp.tool
async def build_digest(ctx: Context) -> list[str]:
    """Build a digest of all tickets, reporting progress and logs."""
    lines = []
    total = len(TICKETS)
    for index, ticket in enumerate(TICKETS.values(), start=1):
        await ctx.info(f"reading {ticket['id']}")
        await ctx.report_progress(index, total, f"processed {ticket['id']}")
        lines.append(f"{ticket['id']}: {ticket['status']}")
    return lines
```

Expected output (terminal 1: uv run 03_resources_prompts_context_server.py; terminal 2: uv run 03_resources_prompts_context_client.py — full scripts below):

```text
policy: Escalate only after a human approves the reply.
ticket resource: T-100 [open] Printer offline
prompt: Triage ticket T-100. Read it, check the policy, then suggest the next step.
digest: ['T-100: open', 'T-101: pending']
progress: ['1/2 processed T-100', '2/2 processed T-101']
logs: ['reading T-100', 'reading T-101']
```

What to notice:

- **Resources are read by URI.** `read_resource("helpdesk://policy")` returns the static policy; `read_resource("helpdesk://tickets/T-100")` fills the `{ticket_id}` template from lesson 2 and returns the compact ticket text. The content is stable and assertable over HTTP.
- **Prompts render into messages.** `get_prompt("triage_prompt", {"ticket_id": "T-100"})` returns messages whose first content is the rendered prompt string; the prompt only shapes the request, while the tools remain the place where permissions and validation live.
- **`ctx.info` becomes a client log message; `ctx.report_progress` becomes a progress notification.** The client constructs `Client(URL, log_handler=on_log)` and passes `progress_handler=on_progress` to `call_tool`. Log payloads arrive as `message.data["msg"]`; progress callbacks receive `(done, total, message)`. Both handlers work the same over HTTP as in-process.
- **Keep streaming channels free of secrets.** Progress and log messages are visible to the client and may be shown in a UI or fed back to a model. Log ticket IDs and counts, never credentials or full customer payloads. On this FastMCP/MCP version the legacy MCP logging capability emits a deprecation warning (SEP-2577) on server stderr; it is not part of the stdout shown above. Progress messages and server-side structured logs are the forward-looking channels.
- Related lessons: [resources and prompts](/fastmcp/03-resources-and-prompts/), [context and interactions](/fastmcp/05-context-and-interactions/), and [middleware, observability and versioning](/fastmcp/10-middleware-observability-versioning/).

<details>
<summary>Full runnable script: <code>03_resources_prompts_context_server.py</code></summary>

```python
import logging
import os

from fastmcp import Context, FastMCP

logging.disable(logging.CRITICAL)
TICKETS = {
    "T-100": {"id": "T-100", "title": "Printer offline", "status": "open", "comments": []},
    "T-101": {"id": "T-101", "title": "VPN keeps disconnecting", "status": "pending", "comments": []},
}
mcp = FastMCP("helpdesk")

@mcp.resource("helpdesk://policy")
def support_policy() -> str:
    """The support desk policy."""
    return "Escalate only after a human approves the reply."

@mcp.resource("helpdesk://tickets/{ticket_id}")
def ticket_summary(ticket_id: str) -> str:
    """A compact text view of one ticket."""
    ticket = TICKETS[ticket_id]
    return f"{ticket['id']} [{ticket['status']}] {ticket['title']}"

@mcp.prompt
def triage_prompt(ticket_id: str) -> str:
    """Draft a triage request for a ticket."""
    return f"Triage ticket {ticket_id}. Read it, check the policy, then suggest the next step."

@mcp.tool
async def build_digest(ctx: Context) -> list[str]:
    """Build a digest of all tickets, reporting progress and logs."""
    lines = []
    total = len(TICKETS)
    for index, ticket in enumerate(TICKETS.values(), start=1):
        await ctx.info(f"reading {ticket['id']}")
        await ctx.report_progress(index, total, f"processed {ticket['id']}")
        lines.append(f"{ticket['id']}: {ticket['status']}")
    return lines

if __name__ == "__main__":
    port = int(os.environ.get("PORT", "8000"))
    mcp.run(transport="http", host="127.0.0.1", port=port, show_banner=False)
```

</details>

<details>
<summary>Full runnable script: <code>03_resources_prompts_context_client.py</code></summary>

```python
import asyncio
import os

from fastmcp import Client

URL = os.environ.get("MCP_URL", f"http://127.0.0.1:{os.environ.get('PORT', '8000')}/mcp")

async def main() -> None:
    logs: list[str] = []
    progress: list[str] = []

    async def on_log(message) -> None:
        logs.append(message.data["msg"])

    async def on_progress(done: float, total: float, message: str | None) -> None:
        progress.append(f"{int(done)}/{int(total)} {message}")

    async with Client(URL, log_handler=on_log) as client:
        policy = (await client.read_resource("helpdesk://policy"))[0].text
        summary = (await client.read_resource("helpdesk://tickets/T-100"))[0].text
        prompt = (await client.get_prompt("triage_prompt", {"ticket_id": "T-100"})).messages[0].content.text
        digest = (await client.call_tool("build_digest", {}, progress_handler=on_progress)).data
    assert policy == "Escalate only after a human approves the reply."
    assert summary == "T-100 [open] Printer offline"
    assert prompt == "Triage ticket T-100. Read it, check the policy, then suggest the next step."
    assert digest == ["T-100: open", "T-101: pending"]
    assert progress == ["1/2 processed T-100", "2/2 processed T-101"]
    assert logs == ["reading T-100", "reading T-101"]
    print("policy:", policy)
    print("ticket resource:", summary)
    print("prompt:", prompt)
    print("digest:", digest)
    print("progress:", progress)
    print("logs:", logs)

asyncio.run(main())
```

</details>

---

## 5. Agent integration: bridging MCP tools into LangGraph

To use the server from a LangChain/LangGraph agent without `langchain-mcp-adapters`, the client connects to the running HTTP server with the FastMCP `Client`, converts each advertised MCP tool into a LangChain `StructuredTool` whose name, description and JSON schema match what the server exposes, and whose coroutine calls `client.call_tool(...)` over HTTP. Then bind those tools into a LangGraph graph. Here a deterministic `plan` node routes reads and writes based on the `action` field, so the output is stable and no model is needed; in a real agent that node would let an LLM choose among the same bridged tools. Because the tickets live in the server process, the client verifies the denied and approved writes by reading the ticket back through the bridged `get_ticket` tool.

`04_agent_bridge_client.py` — focus on turning every listed MCP tool into a LangChain `StructuredTool` (verbatim from the full client script, which imports `Client` and `StructuredTool`):

```python
async def bridge_tools(client: Client) -> dict[str, StructuredTool]:
    bridged: dict[str, StructuredTool] = {}
    for item in await client.list_tools():
        async def call(_name=item.name, **kwargs):
            return (await client.call_tool(_name, kwargs)).data
        bridged[item.name] = StructuredTool.from_function(
            coroutine=call, name=item.name, description=item.description or item.name,
            args_schema=item.input_schema)
    return bridged
```

Expected output (terminal 1: uv run 04_agent_bridge_server.py; terminal 2: uv run 04_agent_bridge_client.py — full scripts below):

```text
bridged tools: ['add_comment', 'get_ticket']
read result: {'id': 'T-100', 'title': 'Printer offline', 'status': 'open', 'comments': []}
denied write: {'ok': False, 'reason': 'approval required'} | comments: []
approved write: {'ok': True, 'comments': 1} | comments: ['Customer confirmed fix']
```

What to notice:

- **The bridge is built from discovery, not from hard-coded wrappers.** `list_tools()` returns each tool's name, description and `input_schema` over HTTP; the script passes that JSON schema straight to `StructuredTool.from_function(..., args_schema=item.input_schema)`. LangChain validates arguments against the same schema the MCP client sees, and the coroutine forwards validated kwargs to `call_tool` and unwraps `.data`. Use `input_schema` (not the deprecated `inputSchema` alias) on FastMCP 4.
- **The closure captures the tool name correctly.** Each loop iteration binds `_name=item.name` as a default argument, so the coroutine still calls the right tool after the loop finishes.
- **A deterministic `plan` node stands in for the model.** `State` carries `action`, `ticket_id`, optional write fields and `result`. When `action` is `"read"` it invokes `get_ticket`; otherwise it invokes `add_comment`. LangGraph runs the node between `START` and `END`, and all three paths are asserted. The client re-reads the ticket through `tools["get_ticket"]` after each write because the server owns the ticket state.
- **The guardrail survives the agent layer.** The denied write still returns `{"ok": False, "reason": "approval required"}` and leaves comments empty on the follow-up read; the approved write appends exactly once. With a real model, bind these same tools to `ChatOpenAI` from the shared setup and let the model emit tool calls — but keep approval in a trusted human or server-side step rather than trusting the model to set `approved=True`. See [integrating with agents](/fastmcp/08-integrating-with-agents/), [tools in LangChain](/langchain/10-tools/) and [tools in LangGraph](/langgraph/21-tools-in-graphs/).

<details>
<summary>Full runnable script: <code>04_agent_bridge_server.py</code></summary>

```python
import logging
import os

from fastmcp import FastMCP

logging.disable(logging.CRITICAL)
TICKETS = {"T-100": {"id": "T-100", "title": "Printer offline", "status": "open", "comments": []}}
mcp = FastMCP("helpdesk")

@mcp.tool
def get_ticket(ticket_id: str) -> dict:
    """Return a ticket by id."""
    return {**TICKETS[ticket_id], "comments": list(TICKETS[ticket_id]["comments"])}

@mcp.tool
def add_comment(ticket_id: str, text: str, approved: bool = False) -> dict:
    """Append a comment to a ticket; requires approved=True."""
    if not approved:
        return {"ok": False, "reason": "approval required"}
    TICKETS[ticket_id]["comments"].append(text)
    return {"ok": True, "comments": len(TICKETS[ticket_id]["comments"])}

if __name__ == "__main__":
    port = int(os.environ.get("PORT", "8000"))
    mcp.run(transport="http", host="127.0.0.1", port=port, show_banner=False)
```

</details>

<details>
<summary>Full runnable script: <code>04_agent_bridge_client.py</code></summary>

```python
import asyncio
import os
from typing import TypedDict

from fastmcp import Client
from langchain_core.tools import StructuredTool
from langgraph.graph import END, START, StateGraph

URL = os.environ.get("MCP_URL", f"http://127.0.0.1:{os.environ.get('PORT', '8000')}/mcp")

async def bridge_tools(client: Client) -> dict[str, StructuredTool]:
    bridged: dict[str, StructuredTool] = {}
    for item in await client.list_tools():
        async def call(_name=item.name, **kwargs):
            return (await client.call_tool(_name, kwargs)).data
        bridged[item.name] = StructuredTool.from_function(
            coroutine=call, name=item.name, description=item.description or item.name,
            args_schema=item.input_schema)
    return bridged

class State(TypedDict, total=False):
    action: str
    ticket_id: str
    text: str
    approved: bool
    result: dict

async def main() -> None:
    async with Client(URL) as client:
        tools = await bridge_tools(client)
        print("bridged tools:", sorted(tools))

        async def plan(state: State) -> dict:
            if state["action"] == "read":
                return {"result": await tools["get_ticket"].ainvoke({"ticket_id": state["ticket_id"]})}
            args = {"ticket_id": state["ticket_id"], "text": state["text"], "approved": state["approved"]}
            return {"result": await tools["add_comment"].ainvoke(args)}

        builder = StateGraph(State)
        builder.add_node("plan", plan).add_edge(START, "plan").add_edge("plan", END)
        graph = builder.compile()
        write = {"action": "write", "ticket_id": "T-100", "text": "Customer confirmed fix", "approved": True}
        read = await graph.ainvoke({"action": "read", "ticket_id": "T-100"})
        denied = await graph.ainvoke({**write, "approved": False})
        after_denial = (await tools["get_ticket"].ainvoke({"ticket_id": "T-100"}))["comments"]
        accepted = await graph.ainvoke(write)
        after_accept = (await tools["get_ticket"].ainvoke({"ticket_id": "T-100"}))["comments"]
        assert read["result"]["comments"] == []
        assert denied["result"] == {"ok": False, "reason": "approval required"} and after_denial == []
        assert accepted["result"] == {"ok": True, "comments": 1}
        assert after_accept == ["Customer confirmed fix"]
        print("read result:", read["result"])
        print("denied write:", denied["result"], "| comments:", after_denial)
        print("approved write:", accepted["result"], "| comments:", after_accept)

asyncio.run(main())
```

</details>

---

## 6. Production checklist and in-process test harness

The final lesson turns the capstone into a repeatable check. `build_server()` returns both the server and its `Audit` middleware instance, so tests can inspect middleware behavior as well as tool results. The script has two clearly labeled layers: **in-process unit tests** (the testing exception) use FastMCP's in-process `Client(mcp)` to assert the exact tool list, the guarded write path, the resource and prompt contracts, and the middleware call log; then a **real process smoke test** launches the same file with `--serve` over stdio using `PythonStdioTransport` and lists tools through a second `Client`, catching startup, import and wire-level failures that an in-process test cannot. That is the same shape you would run in CI before deploying the server.

`05_test_harness.py` — focus on the in-process unit-test layer (testing exception; assumes `build_server`, `Client` and `TICKETS` from the full script):

```python
async def main() -> None:
    # In-process unit tests (testing exception): Client(mcp) runs the protocol without a port.
    mcp, audit = build_server()
    async with Client(mcp) as client:
        tools = sorted(tool.name for tool in await client.list_tools())
        assert tools == ["add_comment", "get_ticket"]
        print("PASS tools:", tools)
        ticket = (await client.call_tool("get_ticket", {"ticket_id": "T-100"})).data
        denied = (await client.call_tool("add_comment", {"ticket_id": "T-100", "text": "Escalated"})).data
        assert ticket["comments"] == [] and denied == {"ok": False, "reason": "approval required"}
```

Expected output (uv run 05_test_harness.py — full script below):

```text
PASS tools: ['add_comment', 'get_ticket']
PASS write guard: denied then accepted
PASS resource and prompt
PASS middleware audit: ['get_ticket', 'add_comment', 'add_comment']
PASS process smoke test: tools ['add_comment', 'get_ticket']
```

What to notice:

- **The factory returns the test seam.** `build_server()` constructs a fresh `Audit` middleware and returns `(mcp, audit)`, so each test run starts from clean mock state and can assert on the middleware's recorded calls without reaching into globals.
- **In-process `Client(mcp)` is a testing exception.** Lessons 1–4 always connect a separate client over HTTP; here `Client(mcp)` is clearly labeled as the in-process test layer. Tool schemas, arguments, results, resources and prompts go through the same serialization and validation as a remote client, without a port, and the script exits cleanly. Keep this as the fast CI baseline; see [testing MCP servers](/fastmcp/07-testing-mcp-servers/).
- **A real process smoke test covers the transport boundary.** After the in-process tests, the script launches itself with `--serve` through `PythonStdioTransport(script_path=Path(__file__), args=["--serve"], python_cmd=sys.executable)` and connects a second `Client` to the subprocess. It reuses the same `build_server()` factory and exits when the client context closes, so a broken import, startup error or transport mismatch fails the test instead of hiding behind the in-process shortcut.
- **Middleware records calls around execution.** `Audit.on_call_tool` appends `context.message.name` before `call_next(context)`; the final assertion proves every tool call in the test flowed through the middleware in order. In production the same hook is where structured logging, metrics and tracing belong; see [middleware, observability and versioning](/fastmcp/10-middleware-observability-versioning/).
- **Server defaults are production-oriented.** `version="1.0.0"` identifies the deployment and `mask_error_details=True` keeps unexpected exceptions off the wire. Exact assertions on sorted tool names, resource text and the rendered prompt catch accidental contract changes before clients do; the templated resource from lesson 4 should get the same treatment when you add it.
- **Production checklist for this capstone:**

  - Pin `fastmcp`, `mcp`, `langchain` and `langgraph` in `uv.lock`; run the in-process harness and a real process transport smoke test in CI, plus an HTTP check against the deployed endpoint (see [deployment and production](/fastmcp/13-deployment-production/)).
  - Keep configuration in environment variables and secrets in a secret store; validate at startup with a factory like lesson 1 of the deployment tutorial.
  - Put authentication/authorization in front of the HTTP endpoint, use TLS, and take approval for writes from a trusted human or server-side control — never from the model alone; see [auth and security](/fastmcp/11-auth-and-security/).
  - Validate inputs before mutation, mask internal errors, and use an explicit shared store with transactions/idempotency instead of module-level lists in production.
  - Log tool calls and outcomes through middleware without secrets or personal data; expose a health check; monitor error rate, latency and progress; deploy server changes backward-compatibly before rolling clients forward.
  - Keep clients and transports explicit: in-process only for tests, streamable HTTP for the separate server/client pairs here and shared services, stdio for local clients with isolated dependencies; see [clients and transports](/fastmcp/06-clients-and-transports/).

<details>
<summary>Full runnable script: <code>05_test_harness.py</code></summary>

```python
import asyncio
import logging
import sys
from pathlib import Path

from fastmcp import Client, FastMCP
from fastmcp.client.transports import PythonStdioTransport
from fastmcp.server.middleware import Middleware

logging.disable(logging.CRITICAL)
TICKETS = {"T-100": {"id": "T-100", "title": "Printer offline", "status": "open", "comments": []}}

class Audit(Middleware):
    def __init__(self) -> None:
        self.calls: list[str] = []

    async def on_call_tool(self, context, call_next):
        self.calls.append(context.message.name)
        return await call_next(context)

def build_server() -> tuple[FastMCP, Audit]:
    audit = Audit()
    mcp = FastMCP("helpdesk", version="1.0.0", mask_error_details=True)
    mcp.add_middleware(audit)

    @mcp.tool
    def get_ticket(ticket_id: str) -> dict:
        """Return a ticket by id."""
        return TICKETS[ticket_id]

    @mcp.tool
    def add_comment(ticket_id: str, text: str, approved: bool = False) -> dict:
        """Append a comment to a ticket; requires approved=True."""
        if not approved:
            return {"ok": False, "reason": "approval required"}
        TICKETS[ticket_id]["comments"].append(text)
        return {"ok": True, "comments": len(TICKETS[ticket_id]["comments"])}

    @mcp.resource("helpdesk://policy")
    def policy() -> str:
        """The support desk policy."""
        return "Escalate only after a human approves the reply."

    @mcp.prompt
    def triage_prompt(ticket_id: str) -> str:
        """Draft a triage request for a ticket."""
        return f"Triage ticket {ticket_id}. Read it, check the policy, then suggest the next step."

    return mcp, audit

async def main() -> None:
    # In-process unit tests (testing exception): Client(mcp) runs the protocol without a port.
    mcp, audit = build_server()
    async with Client(mcp) as client:
        tools = sorted(tool.name for tool in await client.list_tools())
        assert tools == ["add_comment", "get_ticket"]
        print("PASS tools:", tools)
        ticket = (await client.call_tool("get_ticket", {"ticket_id": "T-100"})).data
        denied = (await client.call_tool("add_comment", {"ticket_id": "T-100", "text": "Escalated"})).data
        assert ticket["comments"] == [] and denied == {"ok": False, "reason": "approval required"}
        accepted = (await client.call_tool(
            "add_comment", {"ticket_id": "T-100", "text": "Escalated", "approved": True}
        )).data
        assert accepted == {"ok": True, "comments": 1} and TICKETS["T-100"]["comments"] == ["Escalated"]
        print("PASS write guard: denied then accepted")
        policy = (await client.read_resource("helpdesk://policy"))[0].text
        prompt = (await client.get_prompt("triage_prompt", {"ticket_id": "T-100"})).messages[0].content.text
        assert policy == "Escalate only after a human approves the reply."
        assert prompt == "Triage ticket T-100. Read it, check the policy, then suggest the next step."
        print("PASS resource and prompt")
        assert audit.calls == ["get_ticket", "add_comment", "add_comment"]
        print("PASS middleware audit:", audit.calls)

    # Real process smoke test: launch this file as a stdio server subprocess.
    transport = PythonStdioTransport(script_path=Path(__file__), args=["--serve"], python_cmd=sys.executable)
    async with Client(transport) as client:
        names = sorted(tool.name for tool in await client.list_tools())
        assert names == ["add_comment", "get_ticket"]
        print("PASS process smoke test: tools", names)

if __name__ == "__main__":
    if "--serve" in sys.argv:
        server, _ = build_server()
        server.run(show_banner=False)
    else:
        asyncio.run(main())
```

</details>

---

## 7. What to take away

- **Model the domain as typed tools with validation errors**, and let one `FastMCP` instance expose the resources and prompts that separate clients need.
- **Run the server as its own process and connect clients over a real transport.** Normal lessons use streamable HTTP on `127.0.0.1:$PORT/mcp`; clients discover and call capabilities over `MCP_URL` and never import the server module.
- **Guard every write twice:** validate before mutating, require approval through a trusted channel rather than a model-controlled flag, and keep an audit record of denied and accepted attempts.
- **Use `Context` for request-scoped work** — progress and logs travel over the transport — and keep shared application data in explicit server state (or a store), exposing what clients must verify through tools and resources.
- **Bridge MCP to an agent from discovery:** `list_tools()` plus `call_tool()` over HTTP is enough to build LangChain `StructuredTool`s that fit straight into a LangGraph graph; the same server works whether the planner is deterministic or a model.
- **Finish with tests at both layers and a production checklist:** fast in-process tests for exact tool/resource/prompt assertions and middleware audit checks, a real process smoke test for startup and transports, masked errors, pinned dependencies, auth, observability and backward-compatible rollout.

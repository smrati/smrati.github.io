---
title: "A2A: Capstone: agentic system"
description: "Build a complete A2A agent system with FastMCP-powered specialists, a skill-routing orchestrator, approval-gated writes with audit logging, streaming progress and contract tests"
date: 2026-12-29
sidebar:
  order: 15
---

# A2A: Capstone: agentic system

> **Audience:** Anyone who has finished the A2A lessons and wants to assemble discovery, delegation, MCP tools, artifacts, write safety, streaming and tests into one working multi-agent system.

Part of the [A2A Protocol course](/a2a/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable scripts are in the collapsible **Full runnable script** blocks in the same section — copy each into its own file, run the processes, and compare the output with the expected output shown above it.

This capstone combines the course into one small but complete agent system. An **orchestrator** (an A2A client process) discovers specialist agents from their Agent Cards, picks the specialist whose skill matches the request, delegates over A2A, and normalizes the artifact it gets back. The **specialists** are separate A2A server processes: read-only orders and shipping agents whose logic lives in internal FastMCP tools, and a write-capable discounts agent guarded by an approval and tenant check with a structured audit log. The final lessons add streaming progress over the task lifecycle and a reusable contract-test harness with a real-process smoke check. Everything is deterministic and offline: no model calls, no API key, no randomness in the printed output.

| Component | A2A role | In this capstone | Production swap |
| --- | --- | --- | --- |
| Orchestrator | A2A client process | Skill index from Agent Cards + rule-based skill choice | LLM/LangGraph planner, retries, timeouts, fallbacks |
| Orders / Shipping specialists | A2A server processes | FastMCP tools over mock dictionaries | Real MCP servers, durable data stores |
| Discount specialist | A2A server process (write) | Tenant + approval header gate, server-side audit list | OAuth/JWT scopes, signed approval service, append-only audit |
| Streaming | A2A streaming server process | Status and artifact progress events | Push notifications for offline clients, `SubscribeToTask` |
| Contract tests | In-process test script + real-process smoke pair | Card + JSON-RPC error checks + health smoke | CI suite against a staging URL plus security/load tests |

---

## Table of Contents

1. [Setup](#1-setup)
2. [A specialist agent with internal FastMCP tools](#2-a-specialist-agent-with-internal-fastmcp-tools)
3. [Orchestrator: discover, route, delegate](#3-orchestrator-discover-route-delegate)
4. [Approval-gated writes and audit logging](#4-approval-gated-writes-and-audit-logging)
5. [Streaming progress and lifecycle events](#5-streaming-progress-and-lifecycle-events)
6. [Contract tests and health checks](#6-contract-tests-and-health-checks)
7. [What to take away](#7-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.11 or newer (`fastmcp==4.2.12` requires Python >= 3.11 and `a2a-sdk==1.4.1` requires Python >= 3.10; verified on Python 3.14)
- [uv](https://docs.astral.sh/uv/)
- **No API key, no `.env` and no model calls.** Every specialist is deterministic and runs offline. If you later replace a mock executor with a model-backed one, read `LAB_LLM_BASE_URL`, `LAB_LLM_API_KEY` and `LAB_LLM_MODEL` from `.env` exactly as in the rest of the course.

### Install dependencies

```bash
uv init a2a-capstone
cd a2a-capstone
uv add "a2a-sdk[all]" fastmcp uvicorn
```

`a2a-sdk[all]` provides the A2A server and client, Starlette, `httpx`, `sse-starlette` and the signing extras; `fastmcp` provides the in-process MCP server and `Client`; `uvicorn` runs each specialist ASGI app as a real server process. No other packages are required.

:::caution
Never commit `.env` files or credentials to git. The approval token in lesson 4 (`approve-demo-7`) is a clearly fake demo constant, not a credential pattern to copy. In a real system, verify a short-lived signed approval token server-side and never log tokens, secrets or raw authorization headers.
:::

:::note
The expected outputs below were captured from actual paired local runs of the full scripts with `a2a-sdk==1.4.1` and `fastmcp==4.2.12` on Python 3.14. Each full script includes `assert` lines for deterministic verification, and focus snippets are excerpts from the same section's full scripts. Generated task IDs, context IDs and timestamps are never printed. Expected-output captions show the run order for each terminal and print client stdout only; server startup logs are suppressed.

A real A2A **server and client are separate processes and usually separate projects**. Every normal lesson here uses separate files in the same demo project:

- `NN_topic_server.py` is a complete A2A server: Agent Card/skills, `AgentExecutor`, request handler, `InMemoryTaskStore`, ASGI routes and a `uvicorn` entrypoint reading `PORT` (default `8000`) and binding `127.0.0.1`.
- `NN_topic_client.py` is a separate HTTP client: it uses `A2ACardResolver`/`create_client`/`httpx` against `A2A_BASE_URL` (default `http://127.0.0.1:<PORT>`), prints deterministic results, asserts them and exits cleanly. It never imports the server module.

The orchestrator lesson (section 3) uses two specialist servers in separate processes: run them with `PORT=8001` and `PORT=8002` and point the orchestrator client at `ORDERS_BASE_URL` (default `http://127.0.0.1:8001`) and `SHIPPING_BASE_URL` (default `http://127.0.0.1:8002`). For single-server lessons, changing `PORT` requires setting the matching `A2A_BASE_URL` for the client.

Internal FastMCP tools live **inside** each specialist server process: the A2A executor calls its local FastMCP server with an in-process `Client(mcp)` session, while the orchestrator and other clients reach the specialist only over HTTP at the A2A boundary. Tasks and the audit list live in the server process; clients verify them through A2A requests and artifacts.

The contract-test lesson (section 6) is the testing exception: `05_contract_tests.py` is an explicitly labeled in-process contract test script using `httpx.ASGITransport`, and the lesson also includes a real-process smoke pair (`05_health_server.py` + `05_smoke_client.py`) over HTTP.
:::

---

## 2. A specialist agent with internal FastMCP tools

A specialist agent has two boundaries. Externally it is an **A2A server process**: it publishes an Agent Card with skills and accepts `SendMessage` requests over HTTP. Internally it calls **MCP tools** through a FastMCP server. The A2A executor is the thin layer between them: it reads the user input, calls the MCP tool with a FastMCP `Client(mcp)` session, validates the structured result, publishes an A2A artifact and completes the task. The A2A client is a separate process that resolves the card over HTTP and sends the message.

`01_specialist_server.py` — focus on the executor calling the internal FastMCP tool and turning its structured result into an A2A artifact (verbatim from the server's `execute`, assuming `mcp`, `ORDERS`, `Client`, `Part`, `TaskState` and imports from the full server script):

```python
class OrdersAgent(AgentExecutor):
    async def execute(self, context: RequestContext, event_queue: EventQueue) -> None:
        await event_queue.enqueue_event(new_task(context.task_id, context.context_id, TaskState.TASK_STATE_SUBMITTED, history=[context.message]))
        updater = TaskUpdater(event_queue, context.task_id, context.context_id)
        await updater.start_work()
        order_id = context.get_user_input().split()[-1].upper()
        async with Client(mcp) as mcp_client:
            order = (await mcp_client.call_tool("lookup_order", {"order_id": order_id})).data
        text = f"Order {order_id}: {order['status']}, ${order['total']:.2f}"
        await updater.add_artifact([Part(text=text)], name="order-summary")
        await updater.complete()
```

Expected output (terminal 1: uv run 01_specialist_server.py; terminal 2: uv run 01_specialist_client.py — full scripts below):

```text
state: TASK_STATE_COMPLETED | artifact: Order A100: shipped, $42.00
PASS: specialist returned a completed task with a validated artifact
```

What to notice:

- **A2A and MCP are different boundaries.** A2A advertises and runs the *agent* (skill `lookup-order`, task lifecycle, artifact) in a server process; FastMCP exposes the *tool* (`lookup_order`) to that agent inside the same process. The executor bridges them in a few lines. See [FastMCP: Integrating with agents](/fastmcp/08-integrating-with-agents/) for the MCP side and [A2A: Integrating with agents and MCP](/a2a/08-integrating-with-agents-and-mcp/) for the A2A side.
- **Enqueue the `Task` before status updates.** The SDK rejects a `TaskStatusUpdateEvent` that arrives before the initial `Task` with `InvalidAgentResponseError`. The executor calls `new_task(...)` with `context.task_id` and `context.context_id`, then uses `TaskUpdater` for `start_work()`, `add_artifact(...)` and `complete()`.
- **The skill is the machine-readable contract.** `AgentSkill(id="lookup-order", ...)` is what an orchestrator routes on; `name`, `description` and `tags` help humans and planners understand it. The card's `supported_interfaces` entry (`JSONRPC`, version `1.0`) tells clients how to call it at the server's localhost port.
- **`InMemoryTaskStore` is a demo backend.** It keeps tasks for the lifetime of the server process; a deployed specialist should use a persistent task store as covered in [Reliability and production deployment](/a2a/12-reliability-and-production-deployment/).
- **The FastMCP client is internal to the server process.** `Client(mcp)` opens an in-process MCP session inside the specialist; in production the same `call_tool` code can talk to a FastMCP server over stdio or HTTP by changing the client transport. The A2A client in `01_specialist_client.py` never imports `mcp` or the server; it resolves the Agent Card with `A2ACardResolver` over HTTP and calls the specialist through `create_client`.
- **Run order matters.** Start the server in terminal 1 and the client in terminal 2. The client exits cleanly after asserting the state and artifact.

<details>
<summary>Full runnable script: <code>01_specialist_server.py</code></summary>

```python
import logging
import os

import uvicorn
from fastmcp import Client, FastMCP
from starlette.applications import Starlette

from a2a.helpers import new_task
from a2a.server.agent_execution import AgentExecutor, RequestContext
from a2a.server.events import EventQueue
from a2a.server.request_handlers import DefaultRequestHandler
from a2a.server.routes import create_agent_card_routes, create_jsonrpc_routes
from a2a.server.tasks import InMemoryTaskStore, TaskUpdater
from a2a.types import AgentCapabilities, AgentCard, AgentInterface, AgentSkill, Part, TaskState

logging.getLogger("a2a").setLevel(logging.CRITICAL)
mcp = FastMCP("orders")
ORDERS = {"A100": {"status": "shipped", "total": 42.0}}


@mcp.tool
def lookup_order(order_id: str) -> dict:
    """Look up an order's status and total by order ID."""
    if order_id not in ORDERS:
        raise ValueError(f"Unknown order: {order_id}")
    return ORDERS[order_id]


class OrdersAgent(AgentExecutor):
    async def execute(self, context: RequestContext, event_queue: EventQueue) -> None:
        await event_queue.enqueue_event(new_task(context.task_id, context.context_id, TaskState.TASK_STATE_SUBMITTED, history=[context.message]))
        updater = TaskUpdater(event_queue, context.task_id, context.context_id)
        await updater.start_work()
        order_id = context.get_user_input().split()[-1].upper()
        async with Client(mcp) as mcp_client:
            order = (await mcp_client.call_tool("lookup_order", {"order_id": order_id})).data
        text = f"Order {order_id}: {order['status']}, ${order['total']:.2f}"
        await updater.add_artifact([Part(text=text)], name="order-summary")
        await updater.complete()

    async def cancel(self, context, event_queue):
        raise NotImplementedError


PORT = int(os.environ.get("PORT", "8000"))
card = AgentCard(
    name="Orders specialist", description="Looks up order status and totals", version="1.0.0",
    supported_interfaces=[AgentInterface(url=f"http://127.0.0.1:{PORT}/", protocol_binding="JSONRPC", protocol_version="1.0")],
    capabilities=AgentCapabilities(streaming=True),
    default_input_modes=["text/plain"], default_output_modes=["text/plain"],
    skills=[AgentSkill(id="lookup-order", name="Look up order", description="Find status and total by order ID", tags=["orders"])],
)
handler = DefaultRequestHandler(agent_executor=OrdersAgent(), task_store=InMemoryTaskStore(), agent_card=card)
app = Starlette(routes=create_agent_card_routes(card) + create_jsonrpc_routes(handler, rpc_url="/"))

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=PORT, log_level="warning")
```

</details>

<details>
<summary>Full runnable script: <code>01_specialist_client.py</code></summary>

```python
import asyncio
import logging
import os

import httpx

from a2a.client import A2ACardResolver, ClientConfig, create_client
from a2a.helpers import get_artifact_text, new_text_message
from a2a.types import AgentCard, Role, SendMessageRequest, TaskState

logging.getLogger("a2a").setLevel(logging.CRITICAL)
BASE = os.environ.get("A2A_BASE_URL", "http://127.0.0.1:8000")


async def main() -> None:
    async with httpx.AsyncClient(base_url=BASE) as http:
        card = await A2ACardResolver(http, BASE).get_agent_card()
        assert isinstance(card, AgentCard) and [s.id for s in card.skills] == ["lookup-order"]
        config = ClientConfig(httpx_client=http, streaming=False)
        async with await create_client(card, client_config=config) as client:
            request = SendMessageRequest(message=new_text_message("lookup A100", role=Role.ROLE_USER))
            async for event in client.send_message(request):
                text = get_artifact_text(event.task.artifacts[0])
                print("state:", TaskState.Name(event.task.status.state), "| artifact:", text)
                assert event.task.status.state == TaskState.TASK_STATE_COMPLETED and text == "Order A100: shipped, $42.00"
    print("PASS: specialist returned a completed task with a validated artifact")


asyncio.run(main())
```

</details>

---

## 3. Orchestrator: discover, route, delegate

The orchestrator does not hard-code specialist URLs to tasks. It resolves each specialist's Agent Card with `A2ACardResolver` from the running server processes, builds an index from **skill id to Agent Card**, chooses the skill that matches the request, creates a client from the selected card, sends the task and normalizes the returned artifact. In this deterministic version the "planner" is a keyword rule; in a model-backed system the same skill index would be handed to a planner or a LangGraph node — see [Tools in graphs](/langgraph/21-tools-in-graphs/).

Two specialist servers run as separate processes. Run the orders specialist with `PORT=8001` and the shipping specialist with `PORT=8002`; the orchestrator client reads `ORDERS_BASE_URL` (default `http://127.0.0.1:8001`) and `SHIPPING_BASE_URL` (default `http://127.0.0.1:8002`).

`02_orchestrator_client.py` — focus on discovering both specialists, indexing their skills and delegating to the chosen one (assumes `ORDERS_URL`, `SHIPPING_URL`, `http`, `A2ACardResolver`, `create_client` and the other names from the full client script):

```python
async def orchestrate(http) -> None:
    index = {}
    for base in (ORDERS_URL, SHIPPING_URL):
        card = await A2ACardResolver(http, base).get_agent_card()
        index.update({skill.id: card for skill in card.skills})
    print("discovered skills:", sorted(index))
    config = ClientConfig(httpx_client=http, streaming=False)
    async with await create_client(index["shipping-status"], client_config=config) as client:
        request = SendMessageRequest(message=new_text_message("When will order A100 arrive?", role=Role.ROLE_USER))
        async for event in client.send_message(request):
            print("shipping-status ->", get_artifact_text(event.task.artifacts[0]))
```

Expected output (terminal 1: PORT=8001 uv run 02_orders_server.py; terminal 2: PORT=8002 uv run 02_shipping_server.py; terminal 3: uv run 02_orchestrator_client.py — full scripts below):

```text
discovered skills: ['lookup-order', 'shipping-status']
lookup-order -> Order A100: shipped, $42.00
shipping-status -> Order A100: FastShip, ETA 2027-01-03
PASS: orchestrator routed two requests by discovered skill
```

What to notice:

- **Routing is driven by discovered skills, not hard-coded endpoints.** The index is built from the cards' `skills[].id` values fetched over HTTP, then each request selects `lookup-order` or `shipping-status`. Adding a third specialist means starting another server process with its own card; the discovery loop does not change.
- **Two agents share one protocol contract.** Both specialist servers implement the same A2A server shape and differ only in their card, skill id and response formatting. The orchestrator's send-and-read-artifact code is identical for both and never imports either server.
- **Prefer `create_client(card, ...)` when you already have a card.** Passing the resolved `AgentCard` avoids fetching the card a second time; `create_client("http://...", ...)` or `ClientFactory.create_from_url(...)` resolves it from the well-known path for you.
- **Each server process advertises its own URL.** Each script builds its card URL from `PORT`, so the orders server on `8001` advertises `http://127.0.0.1:8001/` and the shipping server on `8002` advertises `http://127.0.0.1:8002/`. In production these are separate hosts behind TLS.
- **Treat remote artifacts as untrusted input.** The demo prints artifact text directly, but a real orchestrator should parse or validate it (for example against a JSON schema or expected data part) before passing it to tools, databases, shells or another model. Normalize into your own typed result instead of forwarding raw text.

<details>
<summary>Full runnable script: <code>02_orders_server.py</code></summary>

```python
import logging
import os

import uvicorn
from starlette.applications import Starlette

from a2a.helpers import new_task
from a2a.server.agent_execution import AgentExecutor, RequestContext
from a2a.server.events import EventQueue
from a2a.server.request_handlers import DefaultRequestHandler
from a2a.server.routes import create_agent_card_routes, create_jsonrpc_routes
from a2a.server.tasks import InMemoryTaskStore, TaskUpdater
from a2a.types import AgentCapabilities, AgentCard, AgentInterface, AgentSkill, Part, TaskState

logging.getLogger("a2a").setLevel(logging.CRITICAL)
ORDERS = {"A100": {"status": "shipped", "total": 42.0}}


class OrdersAgent(AgentExecutor):
    async def execute(self, context: RequestContext, event_queue: EventQueue) -> None:
        await event_queue.enqueue_event(new_task(context.task_id, context.context_id, TaskState.TASK_STATE_SUBMITTED, history=[context.message]))
        updater = TaskUpdater(event_queue, context.task_id, context.context_id)
        await updater.start_work()
        words = [w.strip("?.,").upper() for w in context.get_user_input().split()]
        order_id = next(w for w in words if w.startswith("A1"))
        data = ORDERS[order_id]
        await updater.add_artifact([Part(text=f"Order {order_id}: {data['status']}, ${data['total']:.2f}")], name="lookup-order")
        await updater.complete()

    async def cancel(self, context, event_queue):
        raise NotImplementedError


PORT = int(os.environ.get("PORT", "8000"))
card = AgentCard(
    name="Orders specialist", description="Looks up order status and totals", version="1.0.0",
    supported_interfaces=[AgentInterface(url=f"http://127.0.0.1:{PORT}/", protocol_binding="JSONRPC", protocol_version="1.0")],
    capabilities=AgentCapabilities(streaming=True),
    default_input_modes=["text/plain"], default_output_modes=["text/plain"],
    skills=[AgentSkill(id="lookup-order", name="Look up order", description="Find status and total by order ID", tags=["orders"])],
)
handler = DefaultRequestHandler(agent_executor=OrdersAgent(), task_store=InMemoryTaskStore(), agent_card=card)
app = Starlette(routes=create_agent_card_routes(card) + create_jsonrpc_routes(handler, rpc_url="/"))

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=PORT, log_level="warning")
```

</details>

<details>
<summary>Full runnable script: <code>02_shipping_server.py</code></summary>

```python
import logging
import os

import uvicorn
from starlette.applications import Starlette

from a2a.helpers import new_task
from a2a.server.agent_execution import AgentExecutor, RequestContext
from a2a.server.events import EventQueue
from a2a.server.request_handlers import DefaultRequestHandler
from a2a.server.routes import create_agent_card_routes, create_jsonrpc_routes
from a2a.server.tasks import InMemoryTaskStore, TaskUpdater
from a2a.types import AgentCapabilities, AgentCard, AgentInterface, AgentSkill, Part, TaskState

logging.getLogger("a2a").setLevel(logging.CRITICAL)
SHIPMENTS = {"A100": {"carrier": "FastShip", "eta": "2027-01-03"}}


class ShippingAgent(AgentExecutor):
    async def execute(self, context: RequestContext, event_queue: EventQueue) -> None:
        await event_queue.enqueue_event(new_task(context.task_id, context.context_id, TaskState.TASK_STATE_SUBMITTED, history=[context.message]))
        updater = TaskUpdater(event_queue, context.task_id, context.context_id)
        await updater.start_work()
        words = [w.strip("?.,").upper() for w in context.get_user_input().split()]
        order_id = next(w for w in words if w.startswith("A1"))
        data = SHIPMENTS[order_id]
        text = f"Order {order_id}: {data['carrier']}, ETA {data['eta']}"
        await updater.add_artifact([Part(text=text)], name="shipping-status")
        await updater.complete()

    async def cancel(self, context, event_queue):
        raise NotImplementedError


PORT = int(os.environ.get("PORT", "8000"))
card = AgentCard(
    name="Shipping specialist", description="Reports shipping carrier and ETA", version="1.0.0",
    supported_interfaces=[AgentInterface(url=f"http://127.0.0.1:{PORT}/", protocol_binding="JSONRPC", protocol_version="1.0")],
    capabilities=AgentCapabilities(streaming=True),
    default_input_modes=["text/plain"], default_output_modes=["text/plain"],
    skills=[AgentSkill(id="shipping-status", name="Shipping status", description="Find carrier and ETA by order ID", tags=["shipping"])],
)
handler = DefaultRequestHandler(agent_executor=ShippingAgent(), task_store=InMemoryTaskStore(), agent_card=card)
app = Starlette(routes=create_agent_card_routes(card) + create_jsonrpc_routes(handler, rpc_url="/"))

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=PORT, log_level="warning")
```

</details>

<details>
<summary>Full runnable script: <code>02_orchestrator_client.py</code></summary>

```python
import asyncio
import logging
import os

import httpx

from a2a.client import A2ACardResolver, ClientConfig, create_client
from a2a.helpers import get_artifact_text, new_text_message
from a2a.types import Role, SendMessageRequest, TaskState

logging.getLogger("a2a").setLevel(logging.CRITICAL)
ORDERS_URL = os.environ.get("ORDERS_BASE_URL", "http://127.0.0.1:8001")
SHIPPING_URL = os.environ.get("SHIPPING_BASE_URL", "http://127.0.0.1:8002")


async def main() -> None:
    index = {}
    async with httpx.AsyncClient() as http:
        for base in (ORDERS_URL, SHIPPING_URL):
            card = await A2ACardResolver(http, base).get_agent_card()
            index.update({skill.id: card for skill in card.skills})
        print("discovered skills:", sorted(index))
        assert sorted(index) == ["lookup-order", "shipping-status"]
        cases = [("Where is order A100?", "lookup-order", "Order A100: shipped, $42.00"),
                 ("When will order A100 arrive?", "shipping-status", "Order A100: FastShip, ETA 2027-01-03")]
        for question, skill_id, expected in cases:
            config = ClientConfig(httpx_client=http, streaming=False)
            async with await create_client(index[skill_id], client_config=config) as client:
                request = SendMessageRequest(message=new_text_message(question, role=Role.ROLE_USER))
                async for event in client.send_message(request):
                    text = get_artifact_text(event.task.artifacts[0])
                    print(f"{skill_id} -> {text}")
                    assert event.task.status.state == TaskState.TASK_STATE_COMPLETED and text == expected
    print("PASS: orchestrator routed two requests by discovered skill")


asyncio.run(main())
```

</details>

---

## 4. Approval-gated writes and audit logging

Read-only delegation is easy to make safe; writes need a guardrail. This specialist server process applies a discount through an internal FastMCP tool, but only after two checks taken from the **call context** rather than from the user or model text: the request must carry tenant `acme`, and it must carry the expected approval token in the `X-Approval-Token` HTTP header. Every attempt produces one structured audit record before the branch, and the approval token is never copied into the audit log or artifact. The separate client sends the requests over HTTP, checks the denial and approval responses, then reads the audit log back through the specialist's read-only `audit-log` skill.

`03_approval_server.py` — focus on the approval and tenant gate plus the audit record before any side effect (verbatim method from the full server script, which defines `context`, `updater`, `order_id`, `percent`, `AUDIT`, `APPROVAL_TOKEN` and `hmac`):

```python
async def gate(self, context, updater, order_id, percent) -> bool:
    token = context.call_context.state.get("headers", {}).get("x-approval-token", "")
    allowed = context.tenant == "acme" and hmac.compare_digest(token, APPROVAL_TOKEN)
    AUDIT.append({"action": "apply_discount", "order_id": order_id, "tenant": context.tenant, "percent": percent, "decision": "approved" if allowed else "denied"})
    assert APPROVAL_TOKEN not in json.dumps(AUDIT)
    if not allowed:
        await updater.add_artifact([Part(text="denied: approval token and tenant acme required")], name="policy")
        await updater.reject()
    return allowed
```

Expected output (terminal 1: uv run 03_approval_server.py; terminal 2: uv run 03_approval_client.py — full scripts below):

```text
no approval -> TASK_STATE_REJECTED | denied: approval token and tenant acme required
approved -> TASK_STATE_COMPLETED | A100 total: $37.80
audit: [{"action": "apply_discount", "decision": "denied", "order_id": "A100", "percent": 10, "tenant": "acme"}, {"action": "apply_discount", "decision": "approved", "order_id": "A100", "percent": 10, "tenant": "acme"}]
PASS: denied write left data untouched; audit has no token
```

What to notice:

- **Check authorization before the side effect.** The denied path appends the audit record, publishes a policy artifact and rejects the task *before* opening the FastMCP client. The client knows the order total is untouched because the approved call then returns `$37.80`, which is only reachable from the original `$42.00` after a single 10% discount; a leaked mutation from the denied request would produce `$34.02`. The server also asserts the token never enters `AUDIT`.
- **Approval comes from the call context, not from message text.** The client sends the token as an HTTP header via `ClientCallContext(service_parameters={"X-Approval-Token": ...})` over the real HTTP transport, and the executor reads it from `context.call_context.state["headers"]` (Starlette lowercases header names). Never read an approval flag from the model's message content, and never put it in an artifact or audit log. `hmac.compare_digest` compares the token in constant time.
- **Tenant isolation needs an authenticated source.** In the demo the client sets `SendMessageRequest(tenant="acme", ...)` and the executor checks `context.tenant`. The SDK notes that a tenant sent by the client is not authenticated unless your `ServerCallContextBuilder` derives it from verified credentials; in production build the tenant from auth middleware, and let the SDK reject mismatches. See [Auth, security and multi-tenancy](/a2a/10-auth-security-and-multitenancy/).
- **This approval token is a placeholder.** `approve-demo-7` is a fake constant used to keep the lesson offline. Real approval should be a short-lived, signed token verified against an authorization service, bound to the action, order and approver.
- **Rejection is explicit and terminal.** The denied task ends in `TASK_STATE_REJECTED` with a readable policy artifact, not a silent success or a generic server error. The audit list records only structured fields (action, order, tenant, percent, decision) and lives in the server process; the client reads it over A2A with the `audit-log` skill and asserts the token string does not appear anywhere in the returned audit JSON.

<details>
<summary>Full runnable script: <code>03_approval_server.py</code></summary>

```python
import hmac
import json
import logging
import os

import uvicorn
from fastmcp import Client, FastMCP
from starlette.applications import Starlette

from a2a.helpers import new_task
from a2a.server.agent_execution import AgentExecutor, RequestContext
from a2a.server.events import EventQueue
from a2a.server.request_handlers import DefaultRequestHandler
from a2a.server.routes import create_agent_card_routes, create_jsonrpc_routes
from a2a.server.tasks import InMemoryTaskStore, TaskUpdater
from a2a.types import AgentCapabilities, AgentCard, AgentInterface, AgentSkill, Part, TaskState

logging.getLogger("a2a").setLevel(logging.CRITICAL)
mcp = FastMCP("orders-write")
ORDERS = {"A100": {"status": "shipped", "total": 42.0}}
AUDIT = []
APPROVAL_TOKEN = "approve-demo-7"  # demo value; production verifies a signed token


@mcp.tool
def apply_discount(order_id: str, percent: int) -> dict:
    """Apply a percentage discount to an order total."""
    order = ORDERS[order_id]
    order["total"] = round(order["total"] * (1 - percent / 100), 2)
    return order


class DiscountAgent(AgentExecutor):
    async def gate(self, context, updater, order_id, percent) -> bool:
        token = context.call_context.state.get("headers", {}).get("x-approval-token", "")
        allowed = context.tenant == "acme" and hmac.compare_digest(token, APPROVAL_TOKEN)
        AUDIT.append({"action": "apply_discount", "order_id": order_id, "tenant": context.tenant, "percent": percent, "decision": "approved" if allowed else "denied"})
        assert APPROVAL_TOKEN not in json.dumps(AUDIT)
        if not allowed:
            await updater.add_artifact([Part(text="denied: approval token and tenant acme required")], name="policy")
            await updater.reject()
        return allowed

    async def execute(self, context: RequestContext, event_queue: EventQueue) -> None:
        await event_queue.enqueue_event(new_task(context.task_id, context.context_id, TaskState.TASK_STATE_SUBMITTED, history=[context.message]))
        updater = TaskUpdater(event_queue, context.task_id, context.context_id)
        await updater.start_work()
        text = context.get_user_input()
        if text == "audit":
            if context.tenant != "acme":
                await updater.reject()
                return
            await updater.add_artifact([Part(text=json.dumps(AUDIT, sort_keys=True))], name="audit")
            await updater.complete()
            return
        tokens = text.split()
        percent, order_id = int(tokens[1].rstrip("%")), tokens[-1]
        if not await self.gate(context, updater, order_id, percent):
            return
        async with Client(mcp) as mcp_client:
            order = (await mcp_client.call_tool("apply_discount", {"order_id": order_id, "percent": percent})).data
        await updater.add_artifact([Part(text=f"{order_id} total: ${order['total']:.2f}")], name="order-summary")
        await updater.complete()

    async def cancel(self, context, event_queue):
        raise NotImplementedError


PORT = int(os.environ.get("PORT", "8000"))
card = AgentCard(name="Discount specialist", description="Applies approval-gated discounts", version="1.0.0",
    supported_interfaces=[AgentInterface(url=f"http://127.0.0.1:{PORT}/", protocol_binding="JSONRPC", protocol_version="1.0")],
    capabilities=AgentCapabilities(streaming=True), default_input_modes=["text/plain"], default_output_modes=["text/plain"],
    skills=[AgentSkill(id="apply-discount", name="Apply discount", description="Approval-gated discount", tags=["orders", "write"]),
            AgentSkill(id="audit-log", name="Audit log", description="Read the structured audit trail", tags=["orders", "audit"])])
handler = DefaultRequestHandler(agent_executor=DiscountAgent(), task_store=InMemoryTaskStore(), agent_card=card)
app = Starlette(routes=create_agent_card_routes(card) + create_jsonrpc_routes(handler, rpc_url="/"))

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=PORT, log_level="warning")
```

</details>

<details>
<summary>Full runnable script: <code>03_approval_client.py</code></summary>

```python
import asyncio
import json
import logging
import os

import httpx

from a2a.client import ClientCallContext, ClientConfig, create_client
from a2a.helpers import get_artifact_text, new_text_message
from a2a.types import Role, SendMessageRequest, TaskState

logging.getLogger("a2a").setLevel(logging.CRITICAL)
BASE = os.environ.get("A2A_BASE_URL", "http://127.0.0.1:8000")
APPROVAL_TOKEN = "approve-demo-7"  # demo value; production uses a signed token


async def send(client, text: str, context=None) -> tuple[str, str]:
    request = SendMessageRequest(tenant="acme", message=new_text_message(text, role=Role.ROLE_USER))
    async for event in client.send_message(request, context=context):
        return TaskState.Name(event.task.status.state), get_artifact_text(event.task.artifacts[0])


async def main() -> None:
    async with httpx.AsyncClient(base_url=BASE) as http:
        config = ClientConfig(httpx_client=http, streaming=False)
        async with await create_client(BASE, client_config=config) as client:
            state, text = await send(client, "apply 10% discount to A100")
            print("no approval ->", state, "|", text)
            assert state == "TASK_STATE_REJECTED" and text.startswith("denied:")
            approval = ClientCallContext(service_parameters={"X-Approval-Token": APPROVAL_TOKEN})
            state, text = await send(client, "apply 10% discount to A100", approval)
            print("approved ->", state, "|", text)
            assert state == "TASK_STATE_COMPLETED" and text == "A100 total: $37.80"
            state, audit_text = await send(client, "audit")
            assert state == "TASK_STATE_COMPLETED" and APPROVAL_TOKEN not in audit_text
            print("audit:", audit_text)
            assert [entry["decision"] for entry in json.loads(audit_text)] == ["denied", "approved"]
    print("PASS: denied write left data untouched; audit has no token")


asyncio.run(main())
```

</details>

---

## 5. Streaming progress and lifecycle events

Long-running work should report progress before it finishes. This specialist server process publishes a `Task`, then two `WORKING` status updates with progress messages (`checking stock`, `packing A100`), an artifact event (`shipped A100`) and a final `COMPLETED` status. The separate streaming client connects over HTTP, iterates the `StreamResponse` events, prints each event kind and state, and then calls `GetTask` to confirm the stored task matches the final streamed artifact. See [Streaming and push notifications](/a2a/07-streaming-and-push-notifications/) for SSE details, `SubscribeToTask` reconnection and webhooks for disconnected clients.

`04_streaming_client.py` — focus on reading the v1.0 stream events by their `payload` member name and state (verbatim helper from the full client script, which defines `client`, `request` and the helper imports):

```python
async def show_events(client, request):
    kinds, states, notes, task_id = [], [], [], ""
    async for event in client.send_message(request):
        kind = event.WhichOneof("payload"); kinds.append(kind); note = ""
        if kind == "task":
            task_id, state = event.task.id, TaskState.Name(event.task.status.state)
        elif kind == "status_update":
            status = event.status_update.status; state = TaskState.Name(status.state)
            note = get_message_text(status.message) if status.HasField("message") else ""
            if note: notes.append(note)
        elif kind == "artifact_update":
            state = get_artifact_text(event.artifact_update.artifact)
        if kind != "artifact_update": states.append(state)
        print(f"event {kind} {state}" + (f" {note}" if note else ""))
    return kinds, states, notes, task_id
```

Expected output (terminal 1: uv run 04_streaming_server.py; terminal 2: uv run 04_streaming_client.py — full scripts below):

```text
event task TASK_STATE_SUBMITTED
event status_update TASK_STATE_WORKING checking stock
event status_update TASK_STATE_WORKING packing A100
event artifact_update shipped A100
event status_update TASK_STATE_COMPLETED
get_task: TASK_STATE_COMPLETED | artifact: shipped A100
PASS: streaming progress matched the stored task
```

What to notice:

- **The executor drives the lifecycle.** It enqueues the initial `Task` with `TASK_STATE_SUBMITTED`, then `TaskUpdater.start_work(...)` sets `WORKING` with an agent message, a second `update_status` adds another progress message, `add_artifact(...)` publishes a `TaskArtifactUpdateEvent`, and `complete()` publishes the terminal `TASK_STATE_COMPLETED` status.
- **v1.0 streams are discriminated by member, not by `kind`.** Each `StreamResponse` has a `payload` oneof (`task`, `status_update`, `artifact_update`, or `message`); there is no `kind` field and no `final` flag. The client loop reads `event.WhichOneof("payload")` and unpacks the matching member.
- **Streaming and non-streaming share one executor.** With `ClientConfig(streaming=False)` the SDK's blocking `SendMessage` returns the aggregated final task; with `streaming=True` the client sees each intermediate event over HTTP while the server process still stores the final task. The `GetTask` call after the loop proves the stored state and artifact agree with the streamed final event.
- **Progress messages are optional but useful.** Attaching `updater.new_agent_message([...])` to status updates gives clients human-readable progress without creating separate tasks; keep messages short and never include secrets in status or artifact text.
- **The expected output asserts a stable sequence.** The client checks the exact kinds list, states list, progress notes and stored artifact. Generated task and message IDs are used internally (`task_id`) but never printed.

<details>
<summary>Full runnable script: <code>04_streaming_server.py</code></summary>

```python
import logging
import os

import uvicorn
from starlette.applications import Starlette

from a2a.helpers import new_task
from a2a.server.agent_execution import AgentExecutor, RequestContext
from a2a.server.events import EventQueue
from a2a.server.request_handlers import DefaultRequestHandler
from a2a.server.routes import create_agent_card_routes, create_jsonrpc_routes
from a2a.server.tasks import InMemoryTaskStore, TaskUpdater
from a2a.types import AgentCapabilities, AgentCard, AgentInterface, AgentSkill, Part, TaskState

logging.getLogger("a2a").setLevel(logging.CRITICAL)


class ProgressAgent(AgentExecutor):
    async def execute(self, context: RequestContext, event_queue: EventQueue) -> None:
        await event_queue.enqueue_event(new_task(context.task_id, context.context_id, TaskState.TASK_STATE_SUBMITTED, history=[context.message]))
        updater = TaskUpdater(event_queue, context.task_id, context.context_id)
        await updater.start_work(updater.new_agent_message([Part(text="checking stock")]))
        await updater.update_status(TaskState.TASK_STATE_WORKING, updater.new_agent_message([Part(text="packing A100")]))
        await updater.add_artifact([Part(text="shipped A100")], name="shipping")
        await updater.complete()

    async def cancel(self, context, event_queue):
        raise NotImplementedError


PORT = int(os.environ.get("PORT", "8000"))
card = AgentCard(
    name="Shipping specialist", description="Reports shipping progress", version="1.0.0",
    supported_interfaces=[AgentInterface(url=f"http://127.0.0.1:{PORT}/", protocol_binding="JSONRPC", protocol_version="1.0")],
    capabilities=AgentCapabilities(streaming=True),
    default_input_modes=["text/plain"], default_output_modes=["text/plain"],
    skills=[AgentSkill(id="shipping-status", name="Shipping", description="Ship an order with progress", tags=["shipping"])],
)
handler = DefaultRequestHandler(agent_executor=ProgressAgent(), task_store=InMemoryTaskStore(), agent_card=card)
app = Starlette(routes=create_agent_card_routes(card) + create_jsonrpc_routes(handler, rpc_url="/"))

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=PORT, log_level="warning")
```

</details>

<details>
<summary>Full runnable script: <code>04_streaming_client.py</code></summary>

```python
import asyncio
import logging
import os

import httpx

from a2a.client import ClientConfig, create_client
from a2a.helpers import get_artifact_text, get_message_text, new_text_message
from a2a.types import GetTaskRequest, Role, SendMessageRequest, TaskState

logging.getLogger("a2a").setLevel(logging.CRITICAL)
BASE = os.environ.get("A2A_BASE_URL", "http://127.0.0.1:8000")


async def show_events(client, request):
    kinds, states, notes, task_id = [], [], [], ""
    async for event in client.send_message(request):
        kind = event.WhichOneof("payload"); kinds.append(kind); note = ""
        if kind == "task":
            task_id, state = event.task.id, TaskState.Name(event.task.status.state)
        elif kind == "status_update":
            status = event.status_update.status; state = TaskState.Name(status.state)
            note = get_message_text(status.message) if status.HasField("message") else ""
            if note: notes.append(note)
        elif kind == "artifact_update":
            state = get_artifact_text(event.artifact_update.artifact)
        if kind != "artifact_update": states.append(state)
        print(f"event {kind} {state}" + (f" {note}" if note else ""))
    return kinds, states, notes, task_id


async def main() -> None:
    async with httpx.AsyncClient(base_url=BASE) as http:
        config = ClientConfig(httpx_client=http, streaming=True)
        async with await create_client(BASE, client_config=config) as client:
            request = SendMessageRequest(message=new_text_message("ship A100", role=Role.ROLE_USER))
            kinds, states, notes, task_id = await show_events(client, request)
            stored = await client.get_task(GetTaskRequest(id=task_id))
            stored_text = get_artifact_text(stored.artifacts[0])
            print("get_task:", TaskState.Name(stored.status.state), "| artifact:", stored_text)
            assert kinds == ["task", "status_update", "status_update", "artifact_update", "status_update"]
            assert states == ["TASK_STATE_SUBMITTED", "TASK_STATE_WORKING", "TASK_STATE_WORKING", "TASK_STATE_COMPLETED"]
            assert notes == ["checking stock", "packing A100"] and stored_text == "shipped A100"
            assert stored.status.state == TaskState.TASK_STATE_COMPLETED
    print("PASS: streaming progress matched the stored task")


asyncio.run(main())
```

</details>

---

## 6. Contract tests and health checks

A multi-agent system drifts when a card field, skill id, method name or error code changes silently. Contract tests pin those promises with cheap, fast assertions: fetch the card and check its JSON shape, parse it with `A2ACardResolver`, call JSON-RPC methods that should fail (unknown method, unknown task, invalid params) and check their codes, and finish with one smoke `SendMessage`. The real-process smoke pair also checks a `/health` readiness route alongside the A2A card and call.

This lesson has two clearly separated layers. **In-process contract tests** are the testing exception: `05_contract_tests.py` builds a Starlette app in memory and drives it with `httpx.ASGITransport` — no port, no server process, fast enough for every commit. Then a **real-process smoke check** uses `05_health_server.py` and `05_smoke_client.py` as separate processes over HTTP: the client checks the `/health` route, the Agent Card, the typed resolver and one `SendMessage`, catching startup, import, port and transport wiring that an in-process test cannot. Run `05_contract_tests.py` directly; for the smoke pair start the server in terminal 1 and the client in terminal 2.

`05_contract_tests.py` — focus on the Agent Card contract checks using both raw JSON and the typed resolver (testing exception, in-process; assumes `http`, `base` and the imports from the full test script):

```python
async def contract(http, base) -> None:
    raw = (await http.get("/.well-known/agent-card.json")).json()
    assert raw["name"] == "Orders specialist" and raw["version"] == "1.0.0"
    assert raw["supportedInterfaces"][0]["protocolBinding"] == "JSONRPC"
    assert raw["supportedInterfaces"][0]["protocolVersion"] == "1.0"
    assert [s["id"] for s in raw["skills"]] == ["lookup-order"]
    assert raw["capabilities"]["streaming"] is True
    parsed = await A2ACardResolver(http, base).get_agent_card()
    assert isinstance(parsed, AgentCard) and [s.id for s in parsed.skills] == ["lookup-order"]
    print("card: HTTP 200 | binding=JSONRPC | version=1.0 | skills=['lookup-order']")
    print("resolver: parsed AgentCard for", parsed.name)
```

Expected output (uv run 05_contract_tests.py — single in-process test script, no server process needed; full script below):

```text
card: HTTP 200 | binding=JSONRPC | version=1.0 | skills=['lookup-order']
resolver: parsed AgentCard for Orders specialist
unknown method -> -32601 Method not found
missing task -> -32001 Task not found
invalid params -> -32602 Validation failed
smoke SendMessage -> TASK_STATE_COMPLETED | echo: ok
PASS: 6 contract checks (in-process tests)
```

Expected output (terminal 1: uv run 05_health_server.py; terminal 2: uv run 05_smoke_client.py — real-process smoke check, full scripts below):

```text
health: 200 {'status': 'ok'}
card: HTTP 200 | binding=JSONRPC | version=1.0 | skills=['lookup-order']
resolver: parsed AgentCard for Orders specialist
smoke SendMessage -> TASK_STATE_COMPLETED | echo: ok
PASS: real process smoke test
```

What to notice:

- **Cards are contracts; test the JSON, not just the Python object.** The raw HTTP check catches changes in field names (`supportedInterfaces`, `protocolVersion`, `capabilities.streaming`) that would break non-Python clients. The resolver check confirms the SDK can still parse the card into `AgentCard` with the expected skills.
- **Test the error contract too.** Unknown method returns `-32601 Method not found`, missing task returns `-32001 Task not found`, and an empty `SendMessage` params object returns `-32602`. In this SDK version the invalid-params message is `Validation failed`, so the scripts assert the code and print the message instead of pinning wording.
- **Suppress expected server error logs only in tests.** Setting `logging.getLogger("a2a").setLevel(logging.CRITICAL)` keeps the expected error responses out of the test output. Production deployments should do the opposite: keep structured error logs, metrics and traces, as covered in [Testing and observability](/a2a/11-testing-and-observability/).
- **In-process tests exercise the real handlers and are clearly labeled as tests.** `httpx.ASGITransport` hits the same Starlette routes, dispatcher, request handler and executor a deployed server uses, so `05_contract_tests.py` is meaningful without opening a port. This is the only lesson where in-process transport is the primary pattern; sections 2–5 and the smoke pair use separate server and client processes over HTTP.
- **A real-process smoke check covers startup and transport.** `05_health_server.py` is a complete uvicorn entrypoint with the same card, executor and JSON-RPC routes plus a `/health` route; `05_smoke_client.py` connects over HTTP using `A2A_BASE_URL`, asserts health and card fields, resolves the card with `A2ACardResolver` and sends one raw `SendMessage`. It catches import, startup, routing and port mismatches that in-process tests miss.
- **Put these checks in CI and on every deploy.** Pair the contract suite with health/readiness endpoints, persistent task storage, retries/timeouts, idempotency and push-notification webhook validation from [Reliability and production deployment](/a2a/12-reliability-and-production-deployment/).

<details>
<summary>Full runnable script: <code>05_contract_tests.py</code></summary>

```python
import asyncio
import logging

import httpx
from starlette.applications import Starlette

from a2a.client import A2ACardResolver
from a2a.helpers import new_task
from a2a.server.agent_execution import AgentExecutor, RequestContext
from a2a.server.events import EventQueue
from a2a.server.request_handlers import DefaultRequestHandler
from a2a.server.routes import create_agent_card_routes, create_jsonrpc_routes
from a2a.server.tasks import InMemoryTaskStore, TaskUpdater
from a2a.types import AgentCapabilities, AgentCard, AgentInterface, AgentSkill, Part, TaskState

logging.getLogger("a2a").setLevel(logging.CRITICAL)


class EchoAgent(AgentExecutor):
    async def execute(self, context: RequestContext, event_queue: EventQueue) -> None:
        await event_queue.enqueue_event(new_task(context.task_id, context.context_id, TaskState.TASK_STATE_SUBMITTED, history=[context.message]))
        updater = TaskUpdater(event_queue, context.task_id, context.context_id)
        await updater.start_work()
        await updater.add_artifact([Part(text=f"echo: {context.get_user_input()}")], name="echo")
        await updater.complete()

    async def cancel(self, context, event_queue):
        raise NotImplementedError


def build_app() -> Starlette:
    card = AgentCard(name="Orders specialist", description="Looks up orders", version="1.0.0",
        supported_interfaces=[AgentInterface(url="http://test/", protocol_binding="JSONRPC", protocol_version="1.0")],
        capabilities=AgentCapabilities(streaming=True), default_input_modes=["text/plain"], default_output_modes=["text/plain"],
        skills=[AgentSkill(id="lookup-order", name="Look up order", description="Find an order", tags=["orders"])])
    handler = DefaultRequestHandler(agent_executor=EchoAgent(), task_store=InMemoryTaskStore(), agent_card=card)
    return Starlette(routes=create_agent_card_routes(card) + create_jsonrpc_routes(handler, rpc_url="/"))


async def contract(http: httpx.AsyncClient, base: str) -> None:
    raw = (await http.get("/.well-known/agent-card.json")).json()
    assert raw["name"] == "Orders specialist" and raw["version"] == "1.0.0"
    assert raw["supportedInterfaces"][0]["protocolBinding"] == "JSONRPC"
    assert raw["supportedInterfaces"][0]["protocolVersion"] == "1.0"
    assert [s["id"] for s in raw["skills"]] == ["lookup-order"]
    assert raw["capabilities"]["streaming"] is True
    parsed = await A2ACardResolver(http, base).get_agent_card()
    assert isinstance(parsed, AgentCard) and [s.id for s in parsed.skills] == ["lookup-order"]
    print("card: HTTP 200 | binding=JSONRPC | version=1.0 | skills=['lookup-order']")
    print("resolver: parsed AgentCard for", parsed.name)


async def rpc(http: httpx.AsyncClient, method: str, params: dict) -> dict:
    body = {"jsonrpc": "2.0", "id": 1, "method": method, "params": params}
    return (await http.post("/", json=body, headers={"A2A-Version": "1.0"})).json()


async def main() -> None:
    # In-process contract tests (testing exception): ASGITransport drives the app without a port.
    app = build_app()
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as http:
        await contract(http, "http://test")
        unknown = await rpc(http, "UnknownMethod", {})
        assert unknown["error"]["code"] == -32601
        print("unknown method ->", unknown["error"]["code"], unknown["error"]["message"])
        missing = await rpc(http, "GetTask", {"id": "missing"})
        assert missing["error"]["code"] == -32001 and missing["error"]["message"] == "Task not found"
        print("missing task ->", missing["error"]["code"], missing["error"]["message"])
        invalid = await rpc(http, "SendMessage", {})
        assert invalid["error"]["code"] == -32602
        print("invalid params ->", invalid["error"]["code"], invalid["error"]["message"])
        message = {"role": "ROLE_USER", "parts": [{"text": "ok"}], "messageId": "m1"}
        task = (await rpc(http, "SendMessage", {"message": message}))["result"]["task"]
        assert task["status"]["state"] == "TASK_STATE_COMPLETED" and task["artifacts"][0]["parts"][0]["text"] == "echo: ok"
        print("smoke SendMessage ->", task["status"]["state"], "|", task["artifacts"][0]["parts"][0]["text"])
    print("PASS: 6 contract checks (in-process tests)")


asyncio.run(main())
```

</details>

<details>
<summary>Full runnable script: <code>05_health_server.py</code></summary>

```python
import logging
import os

import uvicorn
from starlette.applications import Starlette
from starlette.responses import JSONResponse
from starlette.routing import Route

from a2a.helpers import new_task
from a2a.server.agent_execution import AgentExecutor, RequestContext
from a2a.server.events import EventQueue
from a2a.server.request_handlers import DefaultRequestHandler
from a2a.server.routes import create_agent_card_routes, create_jsonrpc_routes
from a2a.server.tasks import InMemoryTaskStore, TaskUpdater
from a2a.types import AgentCapabilities, AgentCard, AgentInterface, AgentSkill, Part, TaskState

logging.getLogger("a2a").setLevel(logging.CRITICAL)


class EchoAgent(AgentExecutor):
    async def execute(self, context: RequestContext, event_queue: EventQueue) -> None:
        await event_queue.enqueue_event(new_task(context.task_id, context.context_id, TaskState.TASK_STATE_SUBMITTED, history=[context.message]))
        updater = TaskUpdater(event_queue, context.task_id, context.context_id)
        await updater.start_work()
        await updater.add_artifact([Part(text=f"echo: {context.get_user_input()}")], name="echo")
        await updater.complete()

    async def cancel(self, context, event_queue):
        raise NotImplementedError


async def health(request) -> JSONResponse:
    return JSONResponse({"status": "ok"})


PORT = int(os.environ.get("PORT", "8000"))
card = AgentCard(
    name="Orders specialist", description="Looks up orders", version="1.0.0",
    supported_interfaces=[AgentInterface(url=f"http://127.0.0.1:{PORT}/", protocol_binding="JSONRPC", protocol_version="1.0")],
    capabilities=AgentCapabilities(streaming=True),
    default_input_modes=["text/plain"], default_output_modes=["text/plain"],
    skills=[AgentSkill(id="lookup-order", name="Look up order", description="Find an order", tags=["orders"])],
)
handler = DefaultRequestHandler(agent_executor=EchoAgent(), task_store=InMemoryTaskStore(), agent_card=card)
routes = create_agent_card_routes(card) + create_jsonrpc_routes(handler, rpc_url="/") + [Route("/health", health)]
app = Starlette(routes=routes)

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=PORT, log_level="warning")
```

</details>

<details>
<summary>Full runnable script: <code>05_smoke_client.py</code></summary>

```python
import asyncio
import logging
import os

import httpx

from a2a.client import A2ACardResolver
from a2a.types import AgentCard

logging.getLogger("a2a").setLevel(logging.CRITICAL)
BASE = os.environ.get("A2A_BASE_URL", "http://127.0.0.1:8000")


async def main() -> None:
    async with httpx.AsyncClient(base_url=BASE) as http:
        health = await http.get("/health")
        assert health.status_code == 200 and health.json() == {"status": "ok"}
        print("health:", health.status_code, health.json())
        raw = (await http.get("/.well-known/agent-card.json")).json()
        iface = raw["supportedInterfaces"][0]
        assert raw["name"] == "Orders specialist" and raw["version"] == "1.0.0"
        assert iface["protocolBinding"] == "JSONRPC" and iface["protocolVersion"] == "1.0"
        assert [s["id"] for s in raw["skills"]] == ["lookup-order"] and raw["capabilities"]["streaming"] is True
        print("card: HTTP 200 | binding=JSONRPC | version=1.0 | skills=['lookup-order']")
        parsed = await A2ACardResolver(http, BASE).get_agent_card()
        assert isinstance(parsed, AgentCard) and [s.id for s in parsed.skills] == ["lookup-order"]
        print("resolver: parsed AgentCard for", parsed.name)
        message = {"role": "ROLE_USER", "parts": [{"text": "ok"}], "messageId": "m1"}
        body = {"jsonrpc": "2.0", "id": 1, "method": "SendMessage", "params": {"message": message}}
        ok = (await http.post("/", json=body, headers={"A2A-Version": "1.0"})).json()
        task = ok["result"]["task"]
        assert task["status"]["state"] == "TASK_STATE_COMPLETED" and task["artifacts"][0]["parts"][0]["text"] == "echo: ok"
        print("smoke SendMessage ->", task["status"]["state"], "|", task["artifacts"][0]["parts"][0]["text"])
    print("PASS: real process smoke test")


asyncio.run(main())
```

</details>

---

## 7. What to take away

- **Separate the two boundaries and the two processes.** FastMCP gives a specialist its tools inside the server process; A2A gives the orchestrator an opaque, discoverable agent with a task lifecycle and artifacts over HTTP. The executor is the small adapter between them, and clients never import server modules.
- **Route on discovered skills.** Resolve Agent Cards from running servers, index by `skills[].id`, and pick the specialist per request. The deterministic keyword rule here is a stand-in for an LLM or LangGraph planner; the skill ids stay the contract.
- **Guard writes before side effects.** Require an approval signal and tenant from the call context, use constant-time comparison for demo tokens, return an explicit rejected task on denial, and verify through A2A that the underlying data did not change and the audit log has no token.
- **Stream progress and verify the stored task.** Publish `Task`, progress status updates, artifacts and a terminal status; v1.0 clients discriminate events by the `payload` member; `GetTask` confirms streaming and persistence agree.
- **Run card and error contract tests in CI, plus a real-process smoke check.** Pin card fields, skill ids, protocol binding/version, JSON-RPC error codes, health route and one smoke call. Label in-process ASGI tests as tests; keep the smoke pair as separate server and client processes over HTTP. In production add persistent task storage, real auth/JWT scopes, signed approval tokens, signed Agent Cards, observability, retries, and TLS-fronted deployment.
- **Every script in this capstone is deterministic and offline.** Swap mock dictionaries for real tools or models one boundary at a time, keeping the A2A cards, skills, artifacts and tests as the stable contract between components.

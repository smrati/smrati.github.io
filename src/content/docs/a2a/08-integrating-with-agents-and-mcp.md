---
title: "A2A: Integrating with agents and MCP"
description: "Wrap FastMCP-backed agents and LangGraph workflows as A2A servers, call remote A2A agents from LangGraph, and keep MCP tools internal behind Agent Card skills"
date: 2026-12-29
sidebar:
  order: 9
---

# A2A: Integrating with agents and MCP

> **Audience:** Anyone who already builds agents with FastMCP or LangGraph and wants to expose them over A2A or delegate work to a remote A2A agent.

Part of the [A2A Protocol course](/a2a/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output shown above it.

MCP and A2A solve different problems. MCP/FastMCP is how an agent reaches its tools, resources and prompts; A2A is how one agent delegates work to another opaque agent. In practice you combine them: an A2A `AgentExecutor` wraps internal tools or a LangGraph graph and publishes an Agent Card, while an orchestrator calls that agent through an A2A client. This tutorial builds both directions in three deterministic lessons: a FastMCP tool hidden behind an A2A server, a LangGraph node that calls a remote A2A agent, and a policy agent that reads an internal MCP resource and returns a Task artifact selected via Agent Card skills. No lesson calls a model, so no API key is needed.

---

## Table of Contents

1. [Setup](#1-setup)
2. [Wrap a FastMCP-backed agent as an A2A server](#2-wrap-a-fastmcp-backed-agent-as-an-a2a-server)
3. [Call a remote A2A agent from a LangGraph workflow](#3-call-a-remote-a2a-agent-from-a-langgraph-workflow)
4. [Keep MCP resources internal behind Agent Card skills](#4-keep-mcp-resources-internal-behind-agent-card-skills)
5. [What to take away](#5-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.11 or newer (`fastmcp` 4.2.12 and `langgraph` 1.3.6 require 3.11+; `a2a-sdk` 1.4.1 requires 3.10+)
- [uv](https://docs.astral.sh/uv/)
- No API key is needed. All three lessons are deterministic and offline. A `.env` template and the shared model setup are included for when you add an LLM orchestrator.

### Install dependencies

```bash
uv init a2a-agents-demo
cd a2a-agents-demo
uv add "a2a-sdk[all]" python-dotenv langchain-openai langchain langgraph fastmcp
```

`langchain-mcp-adapters` is not required. The FastMCP `Client` already speaks MCP, so the executor can call its internal tools and resources directly while translating results into A2A messages, tasks and artifacts.

### Optional `.env` and shared model setup

The scripts below never read a model or an API key. If you extend the LangGraph lesson with an LLM orchestrator, create a `.env` file in the project root with the same variables as the rest of the course:

```bash
LAB_LLM_BASE_URL=https://api.minimax.io/v1
LAB_LLM_API_KEY=your-key-here
LAB_LLM_MODEL=MiniMax-M3.1-Flash
```

:::caution
Never commit `.env` to git — add it to `.gitignore`. Only the placeholder `your-key-here` appears in this course; scripts read credentials from the environment at runtime.
:::

A model-backed extension uses the shared setup:

```python
model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)
```

:::note
All three full scripts run Starlette in-process through `httpx.ASGITransport` with the Agent Card interface URL `http://testserver/`; the A2A client still exercises the real JSON-RPC request and response shapes, just without opening a socket. Replace `testserver` with the agent's real base URL and use a normal `httpx.AsyncClient` in production. Task stores are in-memory. If you add a model later, its wording and delegation choices can vary between runs; the scripts on this page are deterministic and assert exact stable outputs.
:::

:::caution
Hiding MCP tools behind A2A does not make them secure by itself. An A2A server is a network service: authenticate and authorize callers, validate inputs, keep secrets out of Agent Cards and artifacts, and treat remote agents and their artifacts as untrusted input. See [Auth, security and multi-tenancy](/a2a/10-auth-security-and-multitenancy/).
:::

---

## 2. Wrap a FastMCP-backed agent as an A2A server

A FastMCP server defines the internal capability (`stock_level` here); an A2A `AgentExecutor` is the adapter. It reads the caller's text from `RequestContext`, opens an in-process `fastmcp.Client(mcp)`, calls the tool and enqueues a single A2A `Message` with the formatted answer. The Agent Card advertises only a `stock` skill, not the MCP tool schema or server name. Because the executor emits one `Message`, the handler runs in message mode: the caller gets an immediate reply rather than a task.

`01_wrap_mcp_agent.py` — focus on the executor translating a FastMCP tool call into an A2A message (assumes `mcp`, `Client`, `new_text_message` and the A2A types from the full script):

```python
class InventoryExecutor(AgentExecutor):
    async def execute(self, context: RequestContext, event_queue: EventQueue) -> None:
        async with Client(mcp) as mcp_client:
            result = await mcp_client.call_tool(
                "stock_level", {"item_id": context.get_user_input()}
            )
        await event_queue.enqueue_event(
            new_text_message(f"{result.data['item_id']}: stock {result.data['stock']}")
        )
```

Expected output (`uv run 01_wrap_mcp_agent.py`, deterministic, full script below):

```text
payload: message
reply: item-42: stock 7
card skills: ['stock']
PASS: FastMCP tool result returned as an A2A Message
```

What to notice:

- **`AgentExecutor` is the seam between MCP and A2A.** The FastMCP tool returns a dict; the executor formats it as text and emits `new_text_message(...)`. A2A callers never see the MCP tool list, schemas, prompts or resources unless the server chooses to expose them.
- **`context.get_user_input()` extracts the incoming text.** It joins the text parts of the caller's `Message`; validate it before using it as an identifier or passing it to internal tools.
- **Message mode versus task mode.** One `Message` is the simple immediate-response workflow. Do not enqueue a `Message` and then task events in the same execution; use a `Task` plus status/artifact events for durable work, as in section 4.
- **In-process client here, transport later.** `Client(mcp)` runs the FastMCP server in-process for a compact test. In a deployed agent, point the client at a FastMCP HTTP or stdio transport, as covered in [FastMCP: Integrating with agents](/fastmcp/08-integrating-with-agents/) and [FastMCP: Clients and transports](/fastmcp/06-clients-and-transports/).
- **The card is the public contract.** Here `card.skills` contains only the `stock` skill. A real deployment should also declare `capabilities`, input/output modes and security schemes; see [Agent cards and discovery](/a2a/02-agent-cards-and-discovery/).
- **The reply is asserted end to end.** The test sends `item-42`, checks that the client received a `message` payload and that the text is `item-42: stock 7`; nothing is printed from the internal MCP layer.

<details>
<summary>Full runnable script: <code>01_wrap_mcp_agent.py</code></summary>

```python
import asyncio

import httpx
from fastmcp import Client, FastMCP
from starlette.applications import Starlette

from a2a.client import ClientConfig, create_client
from a2a.helpers import get_message_text, new_text_message
from a2a.server.agent_execution import AgentExecutor, RequestContext
from a2a.server.events import EventQueue
from a2a.server.request_handlers import DefaultRequestHandler
from a2a.server.routes import create_agent_card_routes, create_jsonrpc_routes
from a2a.server.tasks import InMemoryTaskStore
from a2a.types.a2a_pb2 import (
    AgentCapabilities, AgentCard, AgentInterface, AgentSkill, Message, Part, Role,
    SendMessageRequest,
)

mcp = FastMCP("inventory")


@mcp.tool
def stock_level(item_id: str) -> dict:
    """Return the stock level for an item."""
    return {"item_id": item_id, "stock": 7}


class InventoryExecutor(AgentExecutor):
    async def execute(self, context: RequestContext, event_queue: EventQueue) -> None:
        async with Client(mcp) as mcp_client:
            result = await mcp_client.call_tool(
                "stock_level", {"item_id": context.get_user_input()}
            )
        await event_queue.enqueue_event(
            new_text_message(f"{result.data['item_id']}: stock {result.data['stock']}")
        )

    async def cancel(self, context: RequestContext, event_queue: EventQueue) -> None:
        raise NotImplementedError("This agent answers immediately and has no tasks.")


async def main() -> None:
    card = AgentCard(
        name="Inventory Agent", description="Answers stock questions.", version="1.0.0",
        supported_interfaces=[AgentInterface(
            url="http://testserver/", protocol_binding="JSONRPC",
            protocol_version="1.0",
        )],
        capabilities=AgentCapabilities(streaming=False),
        default_input_modes=["text/plain"], default_output_modes=["text/plain"],
        skills=[AgentSkill(
            id="stock", name="Stock lookup",
            description="Look up stock for an item.", tags=["inventory"],
        )],
    )
    handler = DefaultRequestHandler(
        agent_executor=InventoryExecutor(), task_store=InMemoryTaskStore(),
        agent_card=card,
    )
    app = Starlette(
        routes=create_agent_card_routes(card)
        + create_jsonrpc_routes(handler, rpc_url="/")
    )
    http = httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://testserver"
    )
    client = await create_client(card, ClientConfig(streaming=False, httpx_client=http))
    try:
        request = SendMessageRequest(message=Message(
            message_id="m1", role=Role.ROLE_USER, parts=[Part(text="item-42")],
        ))
        async for response in client.send_message(request):
            kind = response.WhichOneof("payload")
            reply = get_message_text(response.message)
        print("payload:", kind)
        print("reply:", reply)
        print("card skills:", [skill.id for skill in card.skills])
        assert kind == "message"
        assert reply == "item-42: stock 7"
        assert [skill.id for skill in card.skills] == ["stock"]
        print("PASS: FastMCP tool result returned as an A2A Message")
    finally:
        await client.close()
        await http.aclose()


asyncio.run(main())
```

</details>

---

## 3. Call a remote A2A agent from a LangGraph workflow

The other direction is calling an A2A agent from inside a graph. A LangGraph node is just an async function over state, so it can create an A2A client, send a `SendMessageRequest`, read the reply into the state and return a partial state update. The graph here is deliberately deterministic: `START → delegate → END`. In an LLM-backed orchestrator, an earlier node would let the model choose which Agent Card skill to call and pass the chosen question into this delegation node.

`02_langgraph_calls_a2a.py` — focus on the graph node that calls the A2A agent and writes its reply into state (assumes `card`, `http`, the A2A imports and `SupportState` from the full script):

```python
async def call_agent(state: SupportState) -> dict:
    client = await create_client(
        card, ClientConfig(streaming=False, httpx_client=http)
    )
    request = SendMessageRequest(message=Message(
        message_id="m1", role=Role.ROLE_USER, parts=[Part(text=state["question"])],
    ))
    answer = ""
    try:
        async for response in client.send_message(request):
            answer = get_message_text(response.message)
    finally:
        await client.close()
    return {"answer": answer}
```

Expected output (`uv run 02_langgraph_calls_a2a.py`, deterministic, full script below):

```text
question: where is my order
answer: echo: where is my order
PASS: LangGraph node received the A2A reply
```

What to notice:

- **A2A calls fit naturally in graph nodes.** `call_agent` is ordinary async I/O: it creates the client, sends one message, extracts text with `get_message_text` and returns `{"answer": answer}`. LangGraph merges that into `SupportState`; no model or tool-calling loop is required for a deterministic workflow.
- **The client uses a shared httpx client.** `ClientConfig(streaming=False, httpx_client=http)` reuses the ASGI-backed `AsyncClient` and `client.close()` leaves shared clients open; `http.aclose()` runs in `finally`. In production, create the client from a resolved Agent Card or URL, keep the HTTP client alive across calls and set explicit timeouts/retries.
- **How an LLM orchestrator would choose the agent.** Put each discovered Agent Card's name, description, skills and tags in the orchestrator's system context (or expose each skill as a tool). The model selects an agent and arguments; your code validates that selection against the cards, enforces authorization and then calls the A2A client. The model must not invent agent URLs or trust a remote card blindly.
- **For tool-calling graphs, wrap or delegate explicitly.** A LangChain `@tool` around the A2A client can be passed to `ToolNode` or `create_agent`; see [Tools in graphs](/langgraph/21-tools-in-graphs/) and [FastMCP: Integrating with agents](/fastmcp/08-integrating-with-agents/). Whichever style you choose, handle network errors, timeouts and non-terminal tasks.
- **Streaming or push can replace the single await.** This lesson uses a non-streaming call for a one-shot answer. Swap `ClientConfig(streaming=True)` for streamed events or attach a push config for long tasks, as shown in [Streaming and push notifications](/a2a/07-streaming-and-push-notifications/).
- **Remote output is untrusted.** Validate or sanitize the reply before passing it to downstream nodes, tools or databases. Multi-agent routing, fan-out and failure handling build on this pattern in [Multi-agent orchestration](/a2a/09-multi-agent-orchestration/).

<details>
<summary>Full runnable script: <code>02_langgraph_calls_a2a.py</code></summary>

```python
import asyncio
from typing import TypedDict

import httpx
from langgraph.graph import END, START, StateGraph
from starlette.applications import Starlette

from a2a.client import ClientConfig, create_client
from a2a.helpers import get_message_text, new_text_message
from a2a.server.agent_execution import AgentExecutor, RequestContext
from a2a.server.events import EventQueue
from a2a.server.request_handlers import DefaultRequestHandler
from a2a.server.routes import create_agent_card_routes, create_jsonrpc_routes
from a2a.server.tasks import InMemoryTaskStore
from a2a.types.a2a_pb2 import (
    AgentCapabilities, AgentCard, AgentInterface, AgentSkill, Message, Part, Role,
    SendMessageRequest,
)


class EchoExecutor(AgentExecutor):
    async def execute(self, context: RequestContext, event_queue: EventQueue) -> None:
        await event_queue.enqueue_event(
            new_text_message(f"echo: {context.get_user_input()}")
        )

    async def cancel(self, context: RequestContext, event_queue: EventQueue) -> None:
        raise NotImplementedError("This agent answers immediately and has no tasks.")


class SupportState(TypedDict):
    question: str
    answer: str


async def main() -> None:
    card = AgentCard(
        name="Echo Agent", description="Echoes a question.", version="1.0.0",
        supported_interfaces=[AgentInterface(
            url="http://testserver/", protocol_binding="JSONRPC",
            protocol_version="1.0",
        )],
        capabilities=AgentCapabilities(streaming=False),
        default_input_modes=["text/plain"], default_output_modes=["text/plain"],
        skills=[AgentSkill(
            id="echo", name="Echo", description="Echo the caller's text.",
            tags=["echo"],
        )],
    )
    handler = DefaultRequestHandler(
        agent_executor=EchoExecutor(), task_store=InMemoryTaskStore(),
        agent_card=card,
    )
    app = Starlette(
        routes=create_agent_card_routes(card)
        + create_jsonrpc_routes(handler, rpc_url="/")
    )
    http = httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://testserver"
    )

    async def call_agent(state: SupportState) -> dict:
        client = await create_client(
            card, ClientConfig(streaming=False, httpx_client=http)
        )
        request = SendMessageRequest(message=Message(
            message_id="m1", role=Role.ROLE_USER, parts=[Part(text=state["question"])],
        ))
        answer = ""
        try:
            async for response in client.send_message(request):
                answer = get_message_text(response.message)
        finally:
            await client.close()
        return {"answer": answer}

    graph = StateGraph(SupportState)
    graph.add_node("delegate", call_agent)
    graph.add_edge(START, "delegate")
    graph.add_edge("delegate", END)
    workflow = graph.compile()
    try:
        result = await workflow.ainvoke({"question": "where is my order"})
        print("question:", result["question"])
        print("answer:", result["answer"])
        assert result["question"] == "where is my order"
        assert result["answer"] == "echo: where is my order"
        print("PASS: LangGraph node received the A2A reply")
    finally:
        await http.aclose()


asyncio.run(main())
```

</details>

---

## 4. Keep MCP resources internal behind Agent Card skills

The final lesson combines both boundaries. A FastMCP server exposes a resource at `policy://returns`; the A2A `PolicyExecutor` reads it through an in-process FastMCP client and returns a `Task` with one completed artifact. On the public side, the Agent Card advertises a `policy` skill tagged `returns` and `policy`. The script's `select_agent` function is a deterministic stand-in for an orchestrator choosing an agent by matching a topic against skill tags; the MCP resource URI and FastMCP server name never appear in the card or the A2A response.

| Question | MCP / FastMCP | A2A |
| --- | --- | --- |
| Connects | An agent to its tools, resources and prompts | Agents to other agents |
| Unit of capability | Tool, resource or prompt schema | Agent Card skill, message, task, artifact |
| Who executes | The agent itself, inside its own process | The remote agent service, behind its own boundary |
| Direction | Vertical: deepens one agent | Horizontal: reaches other agents |
| Discovery | MCP client lists tools/resources | Client reads the Agent Card, including skills |
| This lesson | `policy://returns` resource read by `PolicyExecutor` | `policy` skill returning a policy artifact |

`03_mcp_resource_and_card_skills.py` — focus on the executor reading an internal MCP resource and returning it as a Task artifact (assumes `mcp`, `Client`, `TaskUpdater` and the A2A types from the full script):

```python
class PolicyExecutor(AgentExecutor):
    async def execute(self, context: RequestContext, event_queue: EventQueue) -> None:
        await event_queue.enqueue_event(Task(
            id=context.task_id, context_id=context.context_id,
            status=TaskStatus(state=TaskState.TASK_STATE_SUBMITTED),
        ))
        updater = TaskUpdater(event_queue, context.task_id, context.context_id)
        async with Client(mcp) as mcp_client:
            contents = await mcp_client.read_resource("policy://returns")
        await updater.start_work()
        await updater.add_artifact(
            parts=[new_text_part(contents[0].text)], artifact_id="a1",
            name="policy", last_chunk=True,
        )
        await updater.complete()
```

Expected output (`uv run 03_mcp_resource_and_card_skills.py`, deterministic, full script below):

```text
selected: Policy Agent skill: policy tags: ['returns', 'policy']
state: TASK_STATE_COMPLETED
artifact: Returns accepted within 30 days.
PASS: card skill routing + MCP resource-backed artifact
```

What to notice:

- **The resource is an implementation detail.** `PolicyExecutor` calls `mcp_client.read_resource("policy://returns")`, takes the text from the returned `TextResourceContents`, and publishes it as artifact `policy`. The A2A client only sees the completed task, its state and the artifact text.
- **Task plus artifact is the durable workflow.** Unlike the immediate `Message` in section 2, this executor enqueues an initial `Task`, starts work, adds an artifact with `last_chunk=True` and completes. The non-streaming client receives the final `Task` with complete artifacts; for live updates, the same executor works over streaming without changes.
- **Agent Card skills are the routing surface.** `AgentSkill` carries `id`, `name`, `description`, `tags` and optional `examples`. `select_agent` matches the requested topic against `skill.tags`; an LLM orchestrator would instead present these skills to a model and validate the model's choice. Never route by internal tool names that are not in the card.
- **The FastMCP client returns a list of contents.** `read_resource` returns resource contents objects with `.text` for text resources; handle missing resources and empty contents explicitly in production, and keep resource templates validated.
- **This is a boundary, not a security model.** Authentication, authorization, tenant isolation, input validation and artifact sanitization still apply at the A2A edge. See [Auth, security and multi-tenancy](/a2a/10-auth-security-and-multitenancy/) and [Multi-agent orchestration](/a2a/09-multi-agent-orchestration/) for routing among multiple agents and handling failures.

<details>
<summary>Full runnable script: <code>03_mcp_resource_and_card_skills.py</code></summary>

```python
import asyncio

import httpx
from fastmcp import Client, FastMCP
from starlette.applications import Starlette

from a2a.client import ClientConfig, create_client
from a2a.helpers import get_artifact_text, new_text_part
from a2a.server.agent_execution import AgentExecutor, RequestContext
from a2a.server.events import EventQueue
from a2a.server.request_handlers import DefaultRequestHandler
from a2a.server.routes import create_agent_card_routes, create_jsonrpc_routes
from a2a.server.tasks import InMemoryTaskStore, TaskUpdater
from a2a.types.a2a_pb2 import (
    AgentCapabilities, AgentCard, AgentInterface, AgentSkill, Message, Part, Role,
    SendMessageRequest, Task, TaskState, TaskStatus,
)

mcp = FastMCP("policies")


@mcp.resource("policy://returns")
def returns_policy() -> str:
    """Return the returns policy."""
    return "Returns accepted within 30 days."


class PolicyExecutor(AgentExecutor):
    async def execute(self, context: RequestContext, event_queue: EventQueue) -> None:
        await event_queue.enqueue_event(Task(
            id=context.task_id, context_id=context.context_id,
            status=TaskStatus(state=TaskState.TASK_STATE_SUBMITTED),
        ))
        updater = TaskUpdater(event_queue, context.task_id, context.context_id)
        async with Client(mcp) as mcp_client:
            contents = await mcp_client.read_resource("policy://returns")
        await updater.start_work()
        await updater.add_artifact(
            parts=[new_text_part(contents[0].text)], artifact_id="a1",
            name="policy", last_chunk=True,
        )
        await updater.complete()

    async def cancel(self, context: RequestContext, event_queue: EventQueue) -> None:
        await TaskUpdater(event_queue, context.task_id, context.context_id).cancel()


def select_agent(cards: list[AgentCard], topic: str) -> AgentCard:
    for card in cards:
        if any(topic in skill.tags for skill in card.skills):
            return card
    raise LookupError(f"No agent advertises the tag {topic!r}")


async def main() -> None:
    card = AgentCard(
        name="Policy Agent", description="Answers policy questions.", version="1.0.0",
        supported_interfaces=[AgentInterface(
            url="http://testserver/", protocol_binding="JSONRPC",
            protocol_version="1.0",
        )],
        capabilities=AgentCapabilities(streaming=False),
        default_input_modes=["text/plain"], default_output_modes=["text/plain"],
        skills=[AgentSkill(
            id="policy", name="Policy lookup",
            description="Look up a company policy.", tags=["returns", "policy"],
        )],
    )
    handler = DefaultRequestHandler(
        agent_executor=PolicyExecutor(), task_store=InMemoryTaskStore(),
        agent_card=card,
    )
    app = Starlette(
        routes=create_agent_card_routes(card)
        + create_jsonrpc_routes(handler, rpc_url="/")
    )
    http = httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://testserver"
    )
    client = await create_client(card, ClientConfig(streaming=False, httpx_client=http))
    try:
        chosen = select_agent([card], "returns")
        skill = chosen.skills[0]
        print("selected:", chosen.name, "skill:", skill.id, "tags:", list(skill.tags))
        request = SendMessageRequest(message=Message(
            message_id="m1", role=Role.ROLE_USER,
            parts=[Part(text="What is the returns policy?")],
        ))
        async for response in client.send_message(request):
            task = response.task
        artifact_text = get_artifact_text(task.artifacts[0])
        print("state:", TaskState.Name(task.status.state))
        print("artifact:", artifact_text)
        assert chosen.name == "Policy Agent"
        assert skill.id == "policy" and "returns" in skill.tags
        assert task.status.state == TaskState.TASK_STATE_COMPLETED
        assert artifact_text == "Returns accepted within 30 days."
        print("PASS: card skill routing + MCP resource-backed artifact")
    finally:
        await client.close()
        await http.aclose()


asyncio.run(main())
```

</details>

---

## 5. What to take away

- **MCP connects an agent to tools and resources; A2A connects agents to each other.** Keep MCP schemas internal and publish Agent Card skills as the public contract.
- **An `AgentExecutor` wraps any internal agent.** Call FastMCP tools/resources or a LangGraph workflow, then translate the result into an A2A `Message`, or a `Task` with status updates and artifacts.
- **Immediate `Message` vs durable `Task`.** Use a single `Message` for one-shot answers; enqueue a `Task` first when you need status, artifacts, streaming or multi-turn state.
- **A LangGraph node can call a remote A2A agent like any async service.** Keep the client lifecycle explicit, validate remote output and let an LLM orchestrator choose agents from their Agent Cards rather than from hidden MCP metadata.
- **Every boundary needs security and observability.** Authenticate callers, authorize tenants, treat remote cards and artifacts as untrusted, and trace both A2A hops and internal MCP calls.

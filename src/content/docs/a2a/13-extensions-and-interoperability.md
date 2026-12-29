---
title: "A2A: Extensions and interoperability"
description: "Extend A2A agents with Agent Card extensions and runtime activation, and interoperate across v1.0 and v0.3 methods, JSON-RPC, HTTP+JSON and custom protocol bindings"
date: 2026-12-29
sidebar:
  order: 14
---

# A2A: Extensions and interoperability

> **Audience:** Anyone building A2A agents that need to add capabilities beyond the core protocol or talk to agents built on older protocol versions and different transports.

Part of the [A2A Protocol course](/a2a/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable scripts are in the collapsible **Full runnable script** blocks in the same section — copy each into its own file, run the pair, and compare the output with the expected output shown above it.

Once an agent speaks A2A, two practical questions follow. How do you add a capability that the core protocol does not define without breaking every other agent? And how does an agent stay interoperable when a peer still uses v0.3 method names or a different transport binding? This page answers both: it inspects how v1.0 renames operations and negotiates versions, adds a declared and request-activated extension to an Agent Card, and runs the same task over JSON-RPC, HTTP+JSON and the typed SDK client. It closes with the rules for custom protocol bindings and Agent Card signatures.

---

## Table of Contents

1. [Setup](#1-setup)
2. [v1.0 methods and version negotiation](#2-v10-methods-and-version-negotiation)
3. [Extensions in the Agent Card](#3-extensions-in-the-agent-card)
4. [Interoperability across bindings](#4-interoperability-across-bindings)
5. [What to take away](#5-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.10 or newer (`a2a-sdk==1.4.1` requires Python >= 3.10; verified on Python 3.14)
- [uv](https://docs.astral.sh/uv/)
- **No API key, no `.env` and no model calls.** All three lessons are deterministic and run offline.

### Install dependencies

```bash
uv init a2a-interop
cd a2a-interop
uv add "a2a-sdk[all]" uvicorn
```

`a2a-sdk[all]` includes the HTTP server extras (Starlette, `sse-starlette`, FastAPI), `httpx` and the signing extras used by the SDK; `uvicorn` runs the ASGI app as a real server process. Nothing else is needed.

:::caution
Never commit `.env` files or credentials to git. This page uses no secrets; the extension URI and dummy message IDs are examples only.
:::

:::note
The expected outputs below were captured from actual paired local runs of the full scripts with `a2a-sdk==1.4.1` on Python 3.14. Each full script includes `assert` lines for deterministic verification. Focus snippets are excerpts from the same section's full scripts and assume their imports, helpers and objects. Generated task IDs, context IDs and timestamps are never printed; everything shown is deterministic.

A real A2A **server and client are separate processes and usually separate projects**. Each lesson keeps both in the same demo project as two files — `NN_topic_server.py` and `NN_topic_client.py` — so you can run them in two terminals without creating two `uv` projects. The server reads `PORT` (default `8000`), binds `127.0.0.1` and serves the Agent Card and protocol routes with `uvicorn`; the client connects over real HTTP to `A2A_BASE_URL` (default `http://127.0.0.1:<PORT>`) using `httpx` and the SDK's `A2ACardResolver`/`create_client`. In production the server can be deployed independently and the client can live in another repo.

The task store is `InMemoryTaskStore` inside the server process, so tasks exist only while that server process runs. `01_v1_methods_client.py` and `03_interop_client.py` send raw HTTP requests to the running server to demonstrate the wire format; `02_extensions_client.py` uses the typed SDK client over HTTP. If you change the server's `PORT`, pass the matching `A2A_BASE_URL` to the client.
:::

---

## 2. v1.0 methods and version negotiation

A2A v1.0 makes the Protocol Buffer definition the source of truth, so JSON-RPC operations now use the same PascalCase names as the RPC methods. The old slash-separated v0.3 names still exist, but only in the compatibility layer. Alongside the rename, each request must declare its protocol version with the `A2A-Version` header.

| Operation | v0.3 name | v1.0 name |
| --- | --- | --- |
| Send message | `message/send` | `SendMessage` |
| Stream message | `message/stream` | `SendStreamingMessage` |
| Get task | `tasks/get` | `GetTask` |
| List tasks | not available | `ListTasks` |
| Cancel task | `tasks/cancel` | `CancelTask` |
| Resubscribe to task | `tasks/resubscribe` | `SubscribeToTask` |
| Set push notification config | `tasks/pushNotificationConfig/set` | `CreateTaskPushNotificationConfig` |
| Get push notification config | `tasks/pushNotificationConfig/get` | `GetTaskPushNotificationConfig` |
| List push notification configs | `tasks/pushNotificationConfig/list` | `ListTaskPushNotificationConfigs` |
| Delete push notification config | `tasks/pushNotificationConfig/delete` | `DeleteTaskPushNotificationConfig` |
| Extended agent card | `agent/getAuthenticatedExtendedCard` | `GetExtendedAgentCard` |

`01_v1_methods_client.py` — focus on sending the same raw JSON-RPC body with the v1.0 method name, the v0.3 name, and a missing version header over HTTP (assumes `http` and `body` from the full client script and the server running in the other terminal):

```python
async def versions(http, body) -> None:
    headers = {"A2A-Version": "1.0"}
    ok = (await http.post("/", json=body("SendMessage"), headers=headers)).json()
    task = ok["result"]["task"]
    print("SendMessage + A2A-Version 1.0 ->", task["status"]["state"], "|", task["artifacts"][0]["parts"][0]["text"])
    old = (await http.post("/", json=body("message/send"), headers=headers)).json()
    print("message/send on v1 endpoint ->", old["error"]["code"], old["error"]["message"])
    no_version = (await http.post("/", json=body("SendMessage"))).json()
    print("SendMessage without A2A-Version ->", no_version["error"]["code"], no_version["error"]["message"])
    assert old["error"]["code"] == -32601 and no_version["error"]["code"] == -32009
```

Expected output (terminal 1: uv run 01_v1_methods_server.py; terminal 2: uv run 01_v1_methods_client.py — full scripts below):

```text
v1 methods: CancelTask, CreateTaskPushNotificationConfig, DeleteTaskPushNotificationConfig, GetExtendedAgentCard, GetTask, GetTaskPushNotificationConfig, ListTaskPushNotificationConfigs, ListTasks, SendMessage, SendStreamingMessage, SubscribeToTask
v1 SendMessage: True | v0.3 message/send: True
v1 GetTask: True | v0.3 tasks/get: True
SendMessage + A2A-Version 1.0 -> TASK_STATE_COMPLETED | echo: hello
message/send on v1 endpoint -> -32601 Method not found
SendMessage without A2A-Version -> -32009 A2A version '0.3' is not supported by this handler. Expected version '1.0'.
PASS: v1 methods accepted, v0.3 names and missing version rejected
```

What to notice:

- **The SDK lists the v1.0 methods directly.** `JsonRpcDispatcher.METHOD_TO_MODEL` is keyed by `SendMessage`, `SendStreamingMessage`, `GetTask`, `ListTasks`, `CancelTask`, `SubscribeToTask`, the four push-notification methods and `GetExtendedAgentCard`. `JSONRPC03Adapter.METHOD_TO_MODEL` holds the legacy slash-separated names in `a2a.compat.v0_3`. The client prints both lists, then makes real HTTP calls against the server process.
- **A missing `A2A-Version` header means v0.3.** The SDK's version validator treats an absent header as `0.3` and rejects it against a v1.0 handler with `VersionNotSupportedError`, JSON-RPC code `-32009`. The typed SDK client sets `A2A-Version: 1.0` automatically; raw HTTP callers such as `01_v1_methods_client.py` must send it themselves.
- **Old method names fail loudly on a v1-only endpoint.** `message/send` returns `-32601 Method not found`; there is no silent fallback. For migration, the server can opt in with `create_jsonrpc_routes(..., enable_v0_3_compat=True)` to handle both naming schemes on one endpoint, and the client factory automatically uses `CompatJsonRpcTransport` when an interface advertises a `0.3.x` protocol version.
- **Import order matters in this SDK release.** Import `a2a.server.routes` before `a2a.compat.v0_3.jsonrpc_adapter` to avoid a circular-import error; the client script imports the dispatcher from `a2a.server.routes.jsonrpc_dispatcher` first.
- **Other v1.0 breaking changes travel with the rename.** Agent Cards use `supportedInterfaces[]` with per-interface `protocolVersion` instead of `url`/`preferredTransport`/`additionalInterfaces`; `Part` is one unified message without a `kind` field; enum values are `SCREAMING_SNAKE_CASE` (`TASK_STATE_COMPLETED`, `ROLE_USER`); stream events are discriminated by their JSON member name (`statusUpdate`, `artifactUpdate`) rather than `kind`, and `final` is gone. See the official [What's New in v1.0](https://a2a-protocol.org/latest/whats-new-v1/) and the [protocol specification](https://a2a-protocol.org/latest/specification/).
- **This lesson intentionally hand-rolls the JSON-RPC envelope** because it is about the wire format. Application code should use typed objects and the SDK client as in [Client and tasks](/a2a/04-a2a-client-and-tasks/); see [Protocol fundamentals](/a2a/01-a2a-protocol-fundamentals/) for the model behind these operations.
- **Run order matters.** Start `01_v1_methods_server.py` first; it keeps serving on `127.0.0.1:8000` until you stop it. Then run `01_v1_methods_client.py`, which exits cleanly.

<details>
<summary>Full runnable script: <code>01_v1_methods_server.py</code></summary>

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


class EchoExecutor(AgentExecutor):
    async def execute(self, context: RequestContext, event_queue: EventQueue) -> None:
        await event_queue.enqueue_event(new_task(context.task_id, context.context_id, TaskState.TASK_STATE_SUBMITTED, history=[context.message]))
        updater = TaskUpdater(event_queue, context.task_id, context.context_id)
        await updater.start_work()
        await updater.add_artifact([Part(text=f"echo: {context.get_user_input()}")], name="echo")
        await updater.complete()

    async def cancel(self, context, event_queue):
        raise NotImplementedError


PORT = int(os.environ.get("PORT", "8000"))
card = AgentCard(
    name="Echo", description="Echoes text", version="1.0.0",
    supported_interfaces=[AgentInterface(url=f"http://127.0.0.1:{PORT}/", protocol_binding="JSONRPC", protocol_version="1.0")],
    capabilities=AgentCapabilities(streaming=True),
    default_input_modes=["text/plain"], default_output_modes=["text/plain"],
    skills=[AgentSkill(id="echo", name="Echo", description="Echo text", tags=["demo"])],
)
handler = DefaultRequestHandler(agent_executor=EchoExecutor(), task_store=InMemoryTaskStore(), agent_card=card)
app = Starlette(routes=create_agent_card_routes(card) + create_jsonrpc_routes(handler, rpc_url="/"))

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=PORT, log_level="warning")
```

</details>

<details>
<summary>Full runnable script: <code>01_v1_methods_client.py</code></summary>

```python
import asyncio
import logging
import os

import httpx

from a2a.server.routes.jsonrpc_dispatcher import JsonRpcDispatcher
from a2a.compat.v0_3.jsonrpc_adapter import JSONRPC03Adapter

logging.getLogger("a2a").setLevel(logging.CRITICAL)
BASE = os.environ.get("A2A_BASE_URL", "http://127.0.0.1:8000")


def body(method: str) -> dict:
    return {
        "jsonrpc": "2.0", "id": "1", "method": method,
        "params": {"message": {"role": "ROLE_USER", "parts": [{"text": "hello"}], "messageId": "msg-1"}},
    }


async def versions(http: httpx.AsyncClient, body) -> None:
    headers = {"A2A-Version": "1.0"}
    ok = (await http.post("/", json=body("SendMessage"), headers=headers)).json()
    task = ok["result"]["task"]
    print("SendMessage + A2A-Version 1.0 ->", task["status"]["state"], "|", task["artifacts"][0]["parts"][0]["text"])
    old = (await http.post("/", json=body("message/send"), headers=headers)).json()
    print("message/send on v1 endpoint ->", old["error"]["code"], old["error"]["message"])
    no_version = (await http.post("/", json=body("SendMessage"))).json()
    print("SendMessage without A2A-Version ->", no_version["error"]["code"], no_version["error"]["message"])
    assert task["status"]["state"] == "TASK_STATE_COMPLETED" and task["artifacts"][0]["parts"][0]["text"] == "echo: hello"
    assert old["error"]["code"] == -32601 and no_version["error"]["code"] == -32009


async def main() -> None:
    v1_methods = sorted(JsonRpcDispatcher.METHOD_TO_MODEL)
    v03_methods = sorted(JSONRPC03Adapter.METHOD_TO_MODEL)
    print("v1 methods:", ", ".join(v1_methods))
    print("v1 SendMessage:", "SendMessage" in v1_methods, "| v0.3 message/send:", "message/send" in v03_methods)
    print("v1 GetTask:", "GetTask" in v1_methods, "| v0.3 tasks/get:", "tasks/get" in v03_methods)
    assert "SendMessage" in v1_methods and "message/send" not in v1_methods
    assert "GetTask" in v1_methods and "tasks/get" in v03_methods
    async with httpx.AsyncClient(base_url=BASE) as http:
        await versions(http, body)
    print("PASS: v1 methods accepted, v0.3 names and missing version rejected")


asyncio.run(main())
```

</details>

---

## 3. Extensions in the Agent Card

**Extensions** let an agent add data, requirements, new RPC methods or state-machine semantics on top of the core protocol without changing core types. Each extension is identified by a URI and declared in the Agent Card's `capabilities.extensions` array as an `AgentExtension`:

| `AgentExtension` field | Meaning |
| --- | --- |
| `uri` | Globally unique extension identifier, for example `https://example.com/ext/greeting/v1` |
| `description` | Human-readable explanation of how this agent uses the extension |
| `required` | If `true`, the client must opt in and follow the extension; the agent should reject requests that do not |
| `params` | Optional JSON-like configuration object specific to the extension |

Clients opt in at request time by listing extension URIs in the `A2A-Extensions` HTTP header. The server exposes the requested set to the executor as `context.requested_extensions`, and the SDK can enforce required extensions for you.

`02_extensions_server.py` — focus on declaring an extension in the Agent Card (assumes `EXT_URI`, `PORT` and the imports from the full server script):

```python
extension = AgentExtension(
    uri=EXT_URI,
    description="Prefixes replies with a greeting",
    required=True,
    params={"prefix": "Hello"},
)
card = AgentCard(
    name="Greeter", description="Greets users", version="1.0.0",
    supported_interfaces=[AgentInterface(url=f"http://127.0.0.1:{PORT}/", protocol_binding="JSONRPC", protocol_version="1.0")],
    capabilities=AgentCapabilities(streaming=True, extensions=[extension]),
    default_input_modes=["text/plain"], default_output_modes=["text/plain"],
    skills=[AgentSkill(id="greet", name="Greet", description="Greet a user", tags=["demo"])],
)
```

Expected output (terminal 1: uv run 02_extensions_server.py; terminal 2: uv run 02_extensions_client.py — full scripts below):

```text
card extension: https://example.com/ext/greeting/v1 required=True params={'prefix': 'Hello'}
discovered by URI: https://example.com/ext/greeting/v1
without A2A-Extensions -> ExtensionSupportRequiredError | Required extensions not requested: https://example.com/ext/greeting/v1
with A2A-Extensions -> TASK_STATE_COMPLETED | Hello, Ada
PASS: extension declared, discovered and activated on request
```

What to notice:

- **Declare, discover, then activate.** The card is the contract: `GET /.well-known/agent-card.json` against the running server returns the extension under `capabilities.extensions`, and `find_extension_by_uri(parse_agent_card(raw), EXT_URI)` from `a2a.extensions.common` looks it up on the typed `AgentCard`. Requests themselves opt in through the `A2A-Extensions` header, not by adding fields to `Message`.
- **The SDK client builds the header for you.** `with_a2a_extensions([EXT_URI])` returns a service-parameter update; wrapping it with `ServiceParametersFactory.create([...])` and passing it as `ClientCallContext(service_parameters=params)` sends `A2A-Extensions: <uri>` over HTTP. Multiple URIs are de-duplicated and sorted. A raw caller can send the header directly.
- **Required extensions are enforced on the server only when asked.** `DefaultRequestHandler(..., validate_required_extensions=True)` checks that every extension marked `required` is present in `context.requested_extensions`. The missing-header call fails with `ExtensionSupportRequiredError` and JSON-RPC code `-32008` before the executor runs. Without that flag the handler leaves enforcement to your executor.
- **The executor decides what activation means.** Here it checks `EXT_URI in context.requested_extensions` and prefixes the artifact text with `Hello, `. In a production extension, validate all extension-supplied metadata against a schema and treat it as untrusted input.
- **Don't over-use `required`.** Data-only extensions should stay optional (`required=False`); `required=True` tells clients they must understand and comply with the extension before calling. Extensions must not redefine core fields or add enum values — put custom attributes in the existing `metadata` fields. See the official [Extensions guide](https://a2a-protocol.org/latest/topics/extensions/) for the extension categories (data-only, profile, method/extended skill, state machine).

<details>
<summary>Full runnable script: <code>02_extensions_server.py</code></summary>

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
from a2a.types import (AgentCapabilities, AgentCard, AgentExtension, AgentInterface,
                       AgentSkill, Part, TaskState)

logging.getLogger("a2a").setLevel(logging.CRITICAL)
EXT_URI = "https://example.com/ext/greeting/v1"


class Greeter(AgentExecutor):
    async def execute(self, context: RequestContext, event_queue: EventQueue) -> None:
        await event_queue.enqueue_event(new_task(context.task_id, context.context_id, TaskState.TASK_STATE_SUBMITTED, history=[context.message]))
        updater = TaskUpdater(event_queue, context.task_id, context.context_id)
        await updater.start_work()
        text = f"Hello, {context.get_user_input()}" if EXT_URI in context.requested_extensions else context.get_user_input()
        await updater.add_artifact([Part(text=text)], name="greeting")
        await updater.complete()

    async def cancel(self, context, event_queue):
        raise NotImplementedError


PORT = int(os.environ.get("PORT", "8000"))
extension = AgentExtension(uri=EXT_URI, description="Prefixes replies with a greeting", required=True, params={"prefix": "Hello"})
card = AgentCard(
    name="Greeter", description="Greets users", version="1.0.0",
    supported_interfaces=[AgentInterface(url=f"http://127.0.0.1:{PORT}/", protocol_binding="JSONRPC", protocol_version="1.0")],
    capabilities=AgentCapabilities(streaming=True, extensions=[extension]),
    default_input_modes=["text/plain"], default_output_modes=["text/plain"],
    skills=[AgentSkill(id="greet", name="Greet", description="Greet a user", tags=["demo"])],
)
handler = DefaultRequestHandler(agent_executor=Greeter(), task_store=InMemoryTaskStore(), agent_card=card, validate_required_extensions=True)
app = Starlette(routes=create_agent_card_routes(card) + create_jsonrpc_routes(handler, rpc_url="/"))

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=PORT, log_level="warning")
```

</details>

<details>
<summary>Full runnable script: <code>02_extensions_client.py</code></summary>

```python
import asyncio
import logging
import os

import httpx

from a2a.client import ClientCallContext, ClientConfig, create_client
from a2a.client.card_resolver import parse_agent_card
from a2a.client.service_parameters import ServiceParametersFactory, with_a2a_extensions
from a2a.extensions.common import find_extension_by_uri
from a2a.helpers import get_artifact_text, new_text_message
from a2a.types import Role, SendMessageRequest, TaskState
from a2a.utils.errors import ExtensionSupportRequiredError

logging.getLogger("a2a").setLevel(logging.CRITICAL)
EXT_URI = "https://example.com/ext/greeting/v1"
BASE = os.environ.get("A2A_BASE_URL", "http://127.0.0.1:8000")


async def main() -> None:
    async with httpx.AsyncClient(base_url=BASE) as http:
        raw = (await http.get("/.well-known/agent-card.json")).json()
        declared = raw["capabilities"]["extensions"][0]
        print("card extension:", declared["uri"], "required=" + str(declared["required"]), "params=" + str(declared["params"]))
        assert declared["uri"] == EXT_URI and declared["required"] is True and declared["params"] == {"prefix": "Hello"}
        found = find_extension_by_uri(parse_agent_card(raw), EXT_URI)
        assert found is not None and found.required is True and found.params["prefix"] == "Hello"
        print("discovered by URI:", found.uri)
        async with await create_client(BASE, client_config=ClientConfig(httpx_client=http, streaming=False)) as client:
            request = SendMessageRequest(message=new_text_message("Ada", role=Role.ROLE_USER))
            try:
                async for _ in client.send_message(request):
                    raise AssertionError("required extension was not enforced")
            except ExtensionSupportRequiredError as exc:
                print("without A2A-Extensions ->", type(exc).__name__, "|", exc)
            params = ServiceParametersFactory.create([with_a2a_extensions([EXT_URI])])
            async for event in client.send_message(request, context=ClientCallContext(service_parameters=params)):
                text = get_artifact_text(event.task.artifacts[0])
                print("with A2A-Extensions ->", TaskState.Name(event.task.status.state), "|", text)
                assert event.task.status.state == TaskState.TASK_STATE_COMPLETED and text == "Hello, Ada"
    print("PASS: extension declared, discovered and activated on request")


asyncio.run(main())
```

</details>

---

## 4. Interoperability across bindings

A2A defines one abstract data model and three standard protocol bindings. The Agent Card lists every binding the agent exposes in `supported_interfaces`, in the agent's preferred order; clients pick an interface they support and honour its `protocolVersion`.

| Binding | `protocolBinding` | Shape on the wire | Notes for v1.0 |
| --- | --- | --- | --- |
| JSON-RPC 2.0 | `JSONRPC` | `POST /` with `{"jsonrpc":"2.0","method":"SendMessage",...}` | Default SDK transport; result wrapped under `result` |
| gRPC | `GRPC` | `a2a.v1.A2AService` RPCs over HTTP/2 | Requires the `grpc` extra (included in `[all]`); RPC names match the proto service |
| HTTP+JSON (REST) | `HTTP+JSON` | `POST /message:send`, `POST /message:stream`, `GET /tasks/{id}`, `POST /tasks/{id}:cancel`, `GET /tasks` | Responses use `application/a2a+json`; v1.0 removed the `/v1` URL prefix |

`03_interop_client.py` — focus on choosing a binding through `ClientConfig.supported_protocol_bindings` and sending the same request over each (assumes `BASE`, `http`, `create_client` and the other names from the full client script):

```python
async def bindings(http) -> None:
    for binding in ("JSONRPC", "HTTP+JSON"):
        config = ClientConfig(httpx_client=http, streaming=False, supported_protocol_bindings=[binding])
        async with await create_client(BASE, client_config=config) as client:
            request = SendMessageRequest(message=new_text_message("hello", role=Role.ROLE_USER))
            async for event in client.send_message(request):
                task = event.task
                print(f"SDK over {binding} ->", (TaskState.Name(task.status.state), get_artifact_text(task.artifacts[0])))
```

Expected output (terminal 1: uv run 03_interop_server.py; terminal 2: uv run 03_interop_client.py — full scripts below):

```text
interfaces: [('JSONRPC', '1.0'), ('HTTP+JSON', '1.0')]
raw JSON-RPC -> ('TASK_STATE_COMPLETED', 'echo: hello')
raw HTTP+JSON -> ('TASK_STATE_COMPLETED', 'echo: hello')
SDK over JSONRPC -> ('TASK_STATE_COMPLETED', 'echo: hello')
SDK over HTTP+JSON -> ('TASK_STATE_COMPLETED', 'echo: hello')
PASS: both bindings and raw JSON-RPC returned the same normalized result
```

What to notice:

- **One card, two interfaces, one behaviour.** The card lists `JSONRPC` and `HTTP+JSON` with the same localhost URL and version. The separate server process mounts JSON-RPC and REST routes together on one port, and all four paths (two raw HTTP calls from the client, two SDK clients over HTTP) produce the same normalized `(state, artifact text)` pair.
- **The envelope differs, the payload does not.** JSON-RPC wraps the response as `{"jsonrpc":"2.0","result":{"task":...}}`; HTTP+JSON returns `{"task":...}` directly with content type `application/a2a+json`. The task fields, enum names and artifact text are identical because both bindings serialize the same Protocol Buffer types with camelCase JSON names.
- **Both bindings require `A2A-Version: 1.0`.** The SDK client sets this header on its HTTP client; raw requests in `03_interop_client.py` must include it. REST paths in v1.0 have no `/v1` prefix.
- **Client transport preference is explicit in the SDK.** `ClientConfig.supported_protocol_bindings` is an ordered list of bindings the client accepts (empty means JSON-RPC only), and `use_client_preference` decides whether the client's order overrides the server's card order. Use `ClientFactory(config).register(label, producer)` when you need to add a transport the SDK does not ship.
- **The client never imports the server.** `03_interop_client.py` reads the card, posts raw requests and opens both SDK clients against `A2A_BASE_URL`, so the same client works unchanged against a deployed endpoint.

### Custom protocol bindings and signed cards

Custom protocol bindings are the transport-level counterpart to extensions: extensions add data or behaviour on an existing transport, while a binding exposes all core A2A operations over a different transport such as WebSockets or MQTT. They are declared in `supportedInterfaces` with `protocolBinding` set to a URI that uniquely identifies the binding, for example `https://a2a-protocol.org/bindings/websocket`, in preference order. Per the official [Custom Protocol Bindings guide](https://a2a-protocol.org/latest/topics/custom-protocol-bindings/), a binding must:

- **Implement every core operation** (send message, streaming, get/list/cancel task, push-notification config, extended card) with semantics equivalent to the standard bindings.
- **Preserve the data model** — functionally equivalent to the canonical Protocol Buffer definitions, camelCase JSON field names, ISO 8601 UTC timestamps, base64 for raw bytes, and defined enum representations.
- **Define service parameters, error mapping and streaming rules** — how `A2A-Version`, `A2A-Extensions` and tracing parameters travel, how each A2A error type maps to transport-native errors, and how ordering, reconnection and end-of-stream are signalled.
- **Define authentication transport and prove interoperability** — credentials declared in the card must be carried without bypassing the agent's security controls, and all operations must be tested to behave like the standard bindings.

Agent Card authenticity is handled separately from the binding, through **JWS signatures** ([RFC 7515](https://www.rfc-editor.org/rfc/rfc7515)) over a **JCS-canonicalized** ([RFC 8785](https://www.rfc-editor.org/rfc/rfc8785)) card. The signature covers the card with the `signatures` field removed (and empty values dropped) and is stored in `AgentCard.signatures` as `AgentCardSignature(protected, signature, header)`. The SDK exposes `create_agent_card_signer` and `create_signature_verifier` in `a2a.utils.signing` (PyJWT comes with `a2a-sdk[all]` or the `signing` extra). On the client side, pass a `signature_verifier` to `A2ACardResolver.get_agent_card(...)` or `ClientFactory.create_from_url(...)`; the verifier should fetch keys only from trusted sources and pin the allowed algorithms, and it raises if the card has no signature or none verifies.

<details>
<summary>Full runnable script: <code>03_interop_server.py</code></summary>

```python
import logging
import os

import uvicorn
from starlette.applications import Starlette

from a2a.helpers import new_task
from a2a.server.agent_execution import AgentExecutor, RequestContext
from a2a.server.events import EventQueue
from a2a.server.request_handlers import DefaultRequestHandler
from a2a.server.routes import create_agent_card_routes, create_jsonrpc_routes, create_rest_routes
from a2a.server.tasks import InMemoryTaskStore, TaskUpdater
from a2a.types import AgentCapabilities, AgentCard, AgentInterface, AgentSkill, Part, TaskState

logging.getLogger("a2a").setLevel(logging.CRITICAL)


class EchoExecutor(AgentExecutor):
    async def execute(self, context: RequestContext, event_queue: EventQueue) -> None:
        await event_queue.enqueue_event(new_task(context.task_id, context.context_id, TaskState.TASK_STATE_SUBMITTED, history=[context.message]))
        updater = TaskUpdater(event_queue, context.task_id, context.context_id)
        await updater.start_work()
        await updater.add_artifact([Part(text=f"echo: {context.get_user_input()}")], name="echo")
        await updater.complete()

    async def cancel(self, context, event_queue):
        raise NotImplementedError


PORT = int(os.environ.get("PORT", "8000"))
base = f"http://127.0.0.1:{PORT}/"
card = AgentCard(
    name="Echo", description="Echoes text", version="1.0.0",
    supported_interfaces=[
        AgentInterface(url=base, protocol_binding="JSONRPC", protocol_version="1.0"),
        AgentInterface(url=base, protocol_binding="HTTP+JSON", protocol_version="1.0"),
    ],
    capabilities=AgentCapabilities(streaming=False),
    default_input_modes=["text/plain"], default_output_modes=["text/plain"],
    skills=[AgentSkill(id="echo", name="Echo", description="Echo text", tags=["demo"])],
)
handler = DefaultRequestHandler(agent_executor=EchoExecutor(), task_store=InMemoryTaskStore(), agent_card=card)
app = Starlette(routes=create_agent_card_routes(card) + create_jsonrpc_routes(handler, rpc_url="/") + create_rest_routes(handler))

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=PORT, log_level="warning")
```

</details>

<details>
<summary>Full runnable script: <code>03_interop_client.py</code></summary>

```python
import asyncio
import logging
import os

import httpx

from a2a.client import ClientConfig, create_client
from a2a.helpers import get_artifact_text, new_text_message
from a2a.types import Role, SendMessageRequest, TaskState

logging.getLogger("a2a").setLevel(logging.CRITICAL)
BASE = os.environ.get("A2A_BASE_URL", "http://127.0.0.1:8000")


def normalized(task: dict) -> tuple[str, str]:
    return task["status"]["state"], task["artifacts"][0]["parts"][0]["text"]


async def bindings(http) -> None:
    results = {}
    for binding in ("JSONRPC", "HTTP+JSON"):
        config = ClientConfig(httpx_client=http, streaming=False, supported_protocol_bindings=[binding])
        async with await create_client(BASE, client_config=config) as client:
            request = SendMessageRequest(message=new_text_message("hello", role=Role.ROLE_USER))
            async for event in client.send_message(request):
                task = event.task
                results[binding] = (TaskState.Name(task.status.state), get_artifact_text(task.artifacts[0]))
        print(f"SDK over {binding} ->", results[binding])
    assert results["JSONRPC"] == results["HTTP+JSON"] == ("TASK_STATE_COMPLETED", "echo: hello")


async def main() -> None:
    async with httpx.AsyncClient(base_url=BASE) as http:
        raw_card = (await http.get("/.well-known/agent-card.json")).json()
        faces = [(i["protocolBinding"], i["protocolVersion"]) for i in raw_card["supportedInterfaces"]]
        print("interfaces:", faces)
        assert faces == [("JSONRPC", "1.0"), ("HTTP+JSON", "1.0")]
        message = {"role": "ROLE_USER", "parts": [{"text": "hello"}], "messageId": "m1"}
        rpc_body = {"jsonrpc": "2.0", "id": "1", "method": "SendMessage", "params": {"message": message}}
        raw_rpc = (await http.post("/", json=rpc_body, headers={"A2A-Version": "1.0"})).json()
        raw_rest = (await http.post("/message:send", json={"message": message}, headers={"A2A-Version": "1.0"})).json()
        print("raw JSON-RPC ->", normalized(raw_rpc["result"]["task"]))
        print("raw HTTP+JSON ->", normalized(raw_rest["task"]))
        assert normalized(raw_rpc["result"]["task"]) == normalized(raw_rest["task"]) == ("TASK_STATE_COMPLETED", "echo: hello")
        await bindings(http)
    print("PASS: both bindings and raw JSON-RPC returned the same normalized result")


asyncio.run(main())
```

</details>

---

## 5. What to take away

- **v1.0 uses PascalCase operation names** (`SendMessage`, `GetTask`, `ListTasks`, ...) and requires the `A2A-Version` header; v0.3 slash names live only in the opt-in compatibility adapter.
- **Extensions are declared in the card and activated per request.** Advertise them under `capabilities.extensions`, opt in with `A2A-Extensions`, read them in the executor via `context.requested_extensions`, and enforce `required` with `validate_required_extensions=True`.
- **A binding changes the envelope, not the semantics.** JSON-RPC and HTTP+JSON return the same normalized task and artifact fields; custom bindings must preserve that equivalence across every core operation.
- **Verify Agent Cards, not just connections.** Bindings declare how you talk; JCS + JWS signatures in `signatures` let clients verify who is making the claims before trusting a card.
- **Use the SDK's extension and service-parameter helpers** (`find_extension_by_uri`, `with_a2a_extensions`, `ServiceParametersFactory`) instead of hand-building headers.
- **Keep the A2A boundary real.** Each lesson runs a separate `uvicorn` server and a separate HTTP client that discovers the card from the running process and exits cleanly.

---
title: "A2A: Agent cards and discovery"
description: "Build, serve, fetch and verify A2A v1.0 Agent Cards — skills, capabilities, supported interfaces, security schemes, extended cards, discovery patterns and JWS signatures — with verified a2a-sdk 1.4.1 scripts"
date: 2026-12-29
sidebar:
  order: 3
---

# A2A: Agent cards and discovery

> **Audience:** AI engineers who know the A2A basics and need to publish, discover and trust Agent Cards.

Part of the [A2A Protocol course](/a2a/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable scripts are in the collapsible **Full runnable script** blocks in the same section — copy them into files, run them, and compare the output with the expected output shown above it.

An Agent Card is the discovery document of an A2A server: a JSON object that tells clients who the agent is, where its interfaces live, what it can do, which A2A features it supports, and how to authenticate. This tutorial builds cards with the v1.0 SDK types, serves one over the `/.well-known/agent-card.json` route from a real local server and fetches it with `A2ACardResolver` from a separate client process, selects agents by advertised skills and capabilities, serves and fetches an extended card through the SDK client, and signs and verifies a card with JWS. No model, API key or `.env` file is needed.

---

## Table of Contents

1. [Setup](#1-setup)
2. [Anatomy of an Agent Card](#2-anatomy-of-an-agent-card)
3. [Build an Agent Card](#3-build-an-agent-card)
4. [Serve and fetch the Agent Card](#4-serve-and-fetch-the-agent-card)
5. [Discovery and skill selection](#5-discovery-and-skill-selection)
6. [Extended Agent Cards](#6-extended-agent-cards)
7. [Signing Agent Cards with JWS](#7-signing-agent-cards-with-jws)
8. [What to take away](#8-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.10 or newer (`a2a-sdk==1.4.1` declares `Requires-Python: >=3.10`)
- [uv](https://docs.astral.sh/uv/) (or pip/venv — the imports are the same)
- **No API key, model endpoint or `.env` file is needed.** All cards point at the local server (`http://127.0.0.1:PORT`, default port `8000`), server scripts run a real `uvicorn` process, and client scripts connect over HTTP. No model or external network call is made.

### Install dependencies

```bash
uv init a2a-agent-cards
cd a2a-agent-cards
uv add "a2a-sdk[all]"
```

The `all` extra includes the Starlette HTTP server extras used by `create_agent_card_routes()` and the PyJWT/cryptography packages used by the signing lesson. If you install a smaller extra set instead, you need `a2a-sdk[http-server]` for the ASGI routes and `a2a-sdk[signing]` plus `cryptography` for JWS.

:::caution
These lessons need no `.env` file and no API key. The Agent Card examples use a local endpoint (`http://127.0.0.1:8000`) and a placeholder security declaration (`X-API-Key` header) with no secret value. Never put real API keys, OAuth secrets, tokens or private hostnames in an Agent Card, and never commit a `.env` file if you extend an example to call a model.
:::

:::note
The expected outputs below were captured from actual runs of the full scripts with `a2a-sdk==1.4.1` on Python 3.14. Model-only card scripts (`01_build_agent_card.py`, `03_select_by_skill.py`, `05_sign_agent_card.py`) run offline as single files and exit cleanly. The serving lessons run two files as separate processes: start the `*_server.py` script in terminal 1 and the `*_client.py` script in terminal 2; the server blocks until stopped and uvicorn logs stay in its terminal. A real A2A server and client are separate services and often separate projects; for these tutorials both files live in the same demo project. The server reads `PORT` (default `8000`) and binds `127.0.0.1`; the client reads `A2A_BASE_URL` (default `http://127.0.0.1:8000`); the card's `supported_interfaces` advertises the same local URL. Every script asserts deterministic fields; generated IDs and timestamps are never printed. Focus snippets are excerpts from the same section's full script and assume its imports and objects. The Agent Card is built with protobuf-generated types: Python attributes are `snake_case` (`supported_interfaces`, `default_input_modes`, `extended_agent_card`) while JSON on the wire is `camelCase` (`supportedInterfaces`, `defaultInputModes`, `extendedAgentCard`). v0.3 cards used top-level `url`, `protocolVersion`, `preferredTransport`, `additionalInterfaces` and `supportsAuthenticatedExtendedCard`; v1.0 replaces those with `supported_interfaces[]` and `capabilities.extended_agent_card`.
:::

---

## 2. Anatomy of an Agent Card

### `AgentCard` fields

| Python attribute | JSON key | Meaning |
| --- | --- | --- |
| `name`, `description`, `version` | same | Identity and human-readable version of the agent. |
| `supported_interfaces` | `supportedInterfaces` | Ordered list of `AgentInterface` objects: `url`, `protocol_binding`, `protocol_version`, optional `tenant`. The first entry is the preferred interface. |
| `capabilities` | `capabilities` | `AgentCapabilities` flags and extensions — see below. |
| `default_input_modes`, `default_output_modes` | `defaultInputModes`, `defaultOutputModes` | Media types accepted and produced by default (for example `text/plain`, `application/json`, `image/png`). |
| `skills` | `skills` | List of `AgentSkill` objects describing what the agent can do. |
| `provider` | `provider` | Optional `AgentProvider` with `organization` and `url`. |
| `documentation_url`, `icon_url` | `documentationUrl`, `iconUrl` | Optional documentation and icon links. |
| `security_schemes` | `securitySchemes` | Map of scheme name to `SecurityScheme` declaration. |
| `security_requirements` | `securityRequirements` | List of `SecurityRequirement` objects, each mapping scheme names to required scopes (`StringList`). |
| `signatures` | `signatures` | List of `AgentCardSignature` JWS entries (see section 7). |

### `AgentSkill` fields

| Python attribute | Meaning |
| --- | --- |
| `id` | Stable identifier used by clients and registries for selection. |
| `name`, `description` | Human-readable label and explanation of the capability. |
| `tags` | Keywords for discovery and matching. |
| `examples` | Sample prompts or use cases that illustrate the skill. |
| `input_modes`, `output_modes` | Media types for this skill; when empty, clients fall back to the card's `default_input_modes`/`default_output_modes`. |
| `security_requirements` | Optional per-skill override of the card-level security requirements. |

### Capabilities

`capabilities` is an `AgentCapabilities` message with boolean flags that tell clients which protocol features the server implements, plus declared extensions:

- `streaming` — the server supports SSE streaming via `SendStreamingMessage` and `SubscribeToTask`.
- `push_notifications` — the server can POST updates to a client webhook via the push-notification methods.
- `extended_agent_card` — the server exposes an authenticated extended Agent Card via `GetExtendedAgentCard`.
- `extensions` — list of `AgentExtension` entries, each with `uri`, `description`, `required` and optional `params`.

In the SDK the boolean flags are optional fields with explicit presence: setting `push_notifications=False` explicitly serializes `"pushNotifications": false`, while leaving a flag unset omits it. Clients should treat an absent flag as unsupported.

### Supported interfaces and security schemes

`supported_interfaces` replaced the v0.3 `url` + `preferredTransport` + `additionalInterfaces` + top-level `protocolVersion` fields. Each `AgentInterface` advertises one reachable endpoint, its `protocol_binding` (for example `JSONRPC`, `HTTP+JSON` or `GRPC`), its `protocol_version` (for v1.0, `"1.0"`) and optionally a `tenant` for multi-tenant deployments. A server can list several interfaces in preference order.

Security declarations are metadata, not credentials. `security_schemes` maps names to a `SecurityScheme` oneof wrapper:

| Scheme kind | SDK wrapper field | Key fields |
| --- | --- | --- |
| API key | `api_key_security_scheme` | `location` (for example `header`), `name` (for example `X-API-Key`), `description` |
| HTTP auth | `http_auth_security_scheme` | `scheme` (for example `bearer`), `bearer_format`, `description` |
| OAuth 2.0 | `oauth2_security_scheme` | `flows` (authorization code with `pkce_required`, client credentials, or device code; legacy implicit/password fields still exist in the SDK types and are deprecated), `oauth2_metadata_url` |
| OpenID Connect | `open_id_connect_security_scheme` | `open_id_connect_url`, `description` |
| Mutual TLS | `mtls_security_scheme` | `description` |

`security_requirements` then references scheme names, for example `SecurityRequirement(schemes={"api_key": StringList(list=[])})` for an API key with no scopes. Actual credentials travel in HTTP headers or TLS, never in the card.

---

## 3. Build an Agent Card

Start by constructing the typed objects. `AgentCard`, `AgentInterface`, `AgentCapabilities`, `AgentSkill`, `SecurityScheme` and `SecurityRequirement` are all exported from `a2a.types`; the script then reads the normalized attributes back and asserts them. The card declares one JSON-RPC 1.0 interface, streaming enabled, push notifications and the extended card disabled, one `summarize` skill with its own input/output modes, and one API-key security scheme.

`01_build_agent_card.py` — focus on declaring the card's interface, capabilities and skill:

```python
skill = AgentSkill(
    id="summarize", name="Summarize notes",
    description="Summarize a short note into key points.",
    tags=["notes", "summary"], examples=["Summarize: milk, eggs, bread"],
    input_modes=["text/plain"], output_modes=["text/plain", "application/json"],
)
card = AgentCard(
    name="Notes Agent", description="Summarizes short notes.", version="1.0.0",
    supported_interfaces=[AgentInterface(url="http://127.0.0.1:8000", protocol_binding="JSONRPC", protocol_version="1.0")],
    capabilities=AgentCapabilities(streaming=True, extended_agent_card=False),
    default_input_modes=["text/plain"], default_output_modes=["text/plain", "application/json"],
    skills=[skill],
)
```

Expected output (`uv run 01_build_agent_card.py`, no API key needed, deterministic, full script below):

```text
name: Notes Agent
version: 1.0.0
interface: http://127.0.0.1:8000 JSONRPC 1.0
streaming: True
push notifications: False
extended agent card: False
input modes: text/plain
output modes: text/plain, application/json
skill: summarize - Summarize notes
skill tags: notes, summary
skill examples: Summarize: milk, eggs, bread
security scheme: header X-API-Key
security requirement: api_key
```

What to notice:

- **Fill every required field.** The SDK warns when spec-required fields such as `name`, `description`, `version`, `supported_interfaces`, `capabilities`, default modes or `skills` are missing or empty. This card sets them all, including at least one `AgentSkill`.
- **Interfaces carry the protocol version.** `http://127.0.0.1:8000` is paired with `protocol_binding="JSONRPC"` and `protocol_version="1.0"` on the `AgentInterface`, not on the card itself. Clients should select an interface they support before connecting.
- **Capabilities are explicit feature flags.** `streaming=True` tells clients they may call `SendStreamingMessage`; the explicitly false `push_notifications` and `extended_agent_card` flags are printed and asserted so you can see exactly what the agent advertises.
- **Skills describe selectable work.** `id`, `tags`, `examples` and per-skill input/output modes give a client or registry enough metadata to match a request to this agent without calling it. The full script also adds the optional per-skill `input_modes`/`output_modes` and asserts them.
- **Security declarations reference scheme names.** `security_schemes["api_key"]` holds an `APIKeySecurityScheme` oneof wrapper, and `security_requirements` references it by the key `"api_key"`. The script asserts the oneof with `WhichOneof("scheme") == "api_key_security_scheme"`; the API key value itself is never part of the card.
- **What the JSON looks like.** When serialized, these fields become camelCase JSON keys such as `supportedInterfaces`, `protocolVersion`, `defaultInputModes` and `securitySchemes`; section 4 serves the card and prints those keys.

<details>
<summary>Full runnable script: <code>01_build_agent_card.py</code></summary>

```python
from a2a.types import (
    AgentCapabilities, AgentCard, AgentInterface, AgentSkill,
    APIKeySecurityScheme, SecurityRequirement, SecurityScheme, StringList,
)

skill = AgentSkill(
    id="summarize", name="Summarize notes",
    description="Summarize a short note into key points.",
    tags=["notes", "summary"], examples=["Summarize: milk, eggs, bread"],
    input_modes=["text/plain"], output_modes=["text/plain", "application/json"],
)
api_key = SecurityScheme(
    api_key_security_scheme=APIKeySecurityScheme(
        location="header", name="X-API-Key",
        description="Demo API key (placeholder)",
    )
)
card = AgentCard(
    name="Notes Agent", description="Summarizes short notes.", version="1.0.0",
    supported_interfaces=[AgentInterface(
        url="http://127.0.0.1:8000", protocol_binding="JSONRPC",
        protocol_version="1.0",
    )],
    capabilities=AgentCapabilities(
        streaming=True, push_notifications=False, extended_agent_card=False
    ),
    default_input_modes=["text/plain"], default_output_modes=["text/plain", "application/json"],
    skills=[skill],
    security_schemes={"api_key": api_key},
    security_requirements=[
        SecurityRequirement(schemes={"api_key": StringList(list=[])})
    ],
)

interface = card.supported_interfaces[0]
scheme = card.security_schemes["api_key"].api_key_security_scheme
print("name:", card.name)
print("version:", card.version)
print("interface:", interface.url, interface.protocol_binding, interface.protocol_version)
print("streaming:", card.capabilities.streaming)
print("push notifications:", card.capabilities.push_notifications)
print("extended agent card:", card.capabilities.extended_agent_card)
print("input modes:", ", ".join(card.default_input_modes))
print("output modes:", ", ".join(card.default_output_modes))
print("skill:", skill.id, "-", skill.name)
print("skill tags:", ", ".join(skill.tags))
print("skill examples:", ", ".join(skill.examples))
print("security scheme:", scheme.location, scheme.name)
print("security requirement:", ", ".join(card.security_requirements[0].schemes.keys()))

assert card.name == "Notes Agent"
assert interface.protocol_binding == "JSONRPC"
assert interface.protocol_version == "1.0"
assert card.capabilities.streaming is True
assert card.capabilities.push_notifications is False
assert card.default_output_modes == ["text/plain", "application/json"]
assert skill.input_modes == ["text/plain"]
assert skill.id in [s.id for s in card.skills]
assert card.security_schemes["api_key"].WhichOneof("scheme") == "api_key_security_scheme"
assert "api_key" in card.security_requirements[0].schemes
```

</details>

---

## 4. Serve and fetch the Agent Card

A2A servers publish their public card at the well-known path `/.well-known/agent-card.json` (`a2a.utils.constants.AGENT_CARD_WELL_KNOWN_PATH`). In `a2a-sdk 1.4.1`, `create_agent_card_routes()` from `a2a.server.routes` returns Starlette routes that serve the card as JSON with an `ETag`; pass `cache_control` to also send a `Cache-Control` header. This replaces the older v0.3 `A2AStarletteApplication` helper: in v1.0 you compose route factories (`create_agent_card_routes`, `create_jsonrpc_routes`, `create_rest_routes`) into Starlette or FastAPI yourself.

On the client side, `A2ACardResolver` fetches the card from a base URL, parses and validates the JSON into an `AgentCard`, and can optionally run a signature verifier. In this lesson the server and client are separate processes. `02_card_server.py` builds a complete A2A server with a `NoopExecutor`, `DefaultRequestHandler`, `InMemoryTaskStore`, the Agent Card route (`cache_control="public, max-age=60"`) and JSON-RPC routes, then serves the app with `uvicorn` on `127.0.0.1:PORT` (default `8000`). `02_card_client.py` runs in another terminal, fetches `/.well-known/agent-card.json` from `A2A_BASE_URL`, then uses `A2ACardResolver` to parse and validate the same endpoint into an `AgentCard`. In production the client can live in a completely different project and connect to a deployed server URL.

`02_card_server.py` — focus on mounting the card route beside the JSON-RPC routes (assumes `card` and `handler` from the full server script):

```python
app = Starlette(
    routes=create_agent_card_routes(card, cache_control="public, max-age=60")
    + create_jsonrpc_routes(handler, "/")
)
```

`02_card_client.py` — focus on fetching the published card with the resolver (assumes `http`, `BASE_URL` and the imports from the full client script):

```python
async def main() -> None:
    async with httpx.AsyncClient(base_url=BASE_URL) as http:
        response = await http.get(AGENT_CARD_WELL_KNOWN_PATH)
        print(response.status_code, response.headers["cache-control"])
        resolver = A2ACardResolver(httpx_client=http, base_url=BASE_URL)
        fetched = await resolver.get_agent_card()
        print(fetched.name, fetched.skills[0].id)
```

Expected output (terminal 1: uv run 02_card_server.py; terminal 2: uv run 02_card_client.py — no API key needed, deterministic, full scripts below):

```text
path: /.well-known/agent-card.json
status: 200
cache-control: public, max-age=60
etag present: True
json keys: name, description, supportedInterfaces, version, capabilities, defaultInputModes, defaultOutputModes, skills
fetched name: Notes Agent
fetched version: 1.0.0
fetched interface: JSONRPC 1.0
fetched skills: summarize
fetched streaming: True
```

What to notice:

- **The route factory serves the protocol card, not a hand-built dict.** `create_agent_card_routes(card)` serializes the `AgentCard` with the SDK's ProtoJSON conversion, so the JSON keys are camelCase: `supportedInterfaces`, `capabilities`, `defaultInputModes`, `defaultOutputModes`, `skills`. The client asserts `data["supportedInterfaces"][0]["url"] == BASE_URL`.
- **Caching headers are explicit.** `cache_control="public, max-age=60"` produced the printed header, and the route also emitted an `ETag` (derived from the card content, ignoring signatures). Clients can send `If-None-Match` to revalidate; the server route handles that conditional request.
- **`A2ACardResolver` returns a validated `AgentCard`.** With the default path it GETs `/.well-known/agent-card.json` from `base_url`, parses the JSON (including compatibility mapping for legacy v0.3 fields), and returns a typed `AgentCard` — the client asserts the served name, version, interface, skills and streaming flag.
- **The local server URL matches the card.** `02_card_server.py` binds `127.0.0.1` on `PORT` and advertises that same `http://127.0.0.1:PORT` URL in `AgentInterface`; `02_card_client.py` reads `A2A_BASE_URL`. Both default to port 8000. In production the URL in `supported_interfaces` must be reachable by clients.
- **Serving a card is separate from serving RPC.** The server script also mounts `create_jsonrpc_routes` so the app is a complete A2A server; the JSON-RPC/REST routes from [Your first A2A server](/a2a/03-first-a2a-server/) handle `SendMessage` and tasks. [Client and tasks](/a2a/04-a2a-client-and-tasks/) uses the resolver's card to create a client.

<details>
<summary>Full runnable script: <code>02_card_server.py</code></summary>

```python
import os

import uvicorn
from starlette.applications import Starlette

from a2a.server.agent_execution import AgentExecutor, RequestContext
from a2a.server.events import EventQueue
from a2a.server.request_handlers import DefaultRequestHandler
from a2a.server.routes import create_agent_card_routes, create_jsonrpc_routes
from a2a.server.tasks import InMemoryTaskStore
from a2a.types import AgentCapabilities, AgentCard, AgentInterface, AgentSkill

PORT = int(os.environ.get("PORT", "8000"))
BASE_URL = f"http://127.0.0.1:{PORT}"


class NoopExecutor(AgentExecutor):
    async def execute(self, context: RequestContext, event_queue: EventQueue) -> None:
        return

    async def cancel(self, context: RequestContext, event_queue: EventQueue) -> None:
        return


card = AgentCard(
    name="Notes Agent", description="Summarizes short notes.", version="1.0.0",
    supported_interfaces=[AgentInterface(
        url=BASE_URL, protocol_binding="JSONRPC", protocol_version="1.0"
    )],
    capabilities=AgentCapabilities(streaming=True),
    default_input_modes=["text/plain"], default_output_modes=["text/plain"],
    skills=[AgentSkill(
        id="summarize", name="Summarize notes",
        description="Summarize a short note into key points.", tags=["notes"],
        input_modes=["text/plain"], output_modes=["text/plain"],
    )],
)
handler = DefaultRequestHandler(
    agent_executor=NoopExecutor(), task_store=InMemoryTaskStore(), agent_card=card
)
app = Starlette(
    routes=create_agent_card_routes(card, cache_control="public, max-age=60")
    + create_jsonrpc_routes(handler, "/")
)

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=int(os.environ.get("PORT", "8000")))
```

</details>

<details>
<summary>Full runnable script: <code>02_card_client.py</code></summary>

```python
import asyncio
import os

import httpx
from a2a.client import A2ACardResolver
from a2a.utils.constants import AGENT_CARD_WELL_KNOWN_PATH

BASE_URL = os.environ.get("A2A_BASE_URL", "http://127.0.0.1:8000")


async def main() -> None:
    async with httpx.AsyncClient(base_url=BASE_URL, timeout=10) as http:
        response = await http.get(AGENT_CARD_WELL_KNOWN_PATH)
        data = response.json()
        print("path:", AGENT_CARD_WELL_KNOWN_PATH)
        print("status:", response.status_code)
        print("cache-control:", response.headers["cache-control"])
        print("etag present:", "etag" in response.headers)
        print("json keys:", ", ".join(data.keys()))

        resolver = A2ACardResolver(httpx_client=http, base_url=BASE_URL)
        fetched = await resolver.get_agent_card()
        interface = fetched.supported_interfaces[0]
        print("fetched name:", fetched.name)
        print("fetched version:", fetched.version)
        print(
            "fetched interface:",
            interface.protocol_binding,
            interface.protocol_version,
        )
        print("fetched skills:", ", ".join(s.id for s in fetched.skills))
        print("fetched streaming:", fetched.capabilities.streaming)

        assert response.status_code == 200
        assert response.headers["cache-control"] == "public, max-age=60"
        assert "etag" in response.headers
        assert data["supportedInterfaces"][0]["url"] == BASE_URL
        assert (fetched.name, fetched.version) == ("Notes Agent", "1.0.0")
        assert interface.url == BASE_URL
        assert fetched.skills[0].id == "summarize"
        assert fetched.capabilities.streaming is True


asyncio.run(main())
```

</details>

---

## 5. Discovery and skill selection

A2A does not mandate a single discovery mechanism; it standardizes what is discovered (the Agent Card) and leaves the lookup strategy to the deployment. Three patterns are common:

| Pattern | How it works | Best for | Trade-offs |
| --- | --- | --- | --- |
| **Well-known URI** | Client GETs `https://{agent-domain}/.well-known/agent-card.json` (RFC 8615). | Public agents and domain-owned agents. | Needs a known domain; if the card contains sensitive details, protect the endpoint with auth/mTLS. Use HTTP caching (`Cache-Control`, `ETag`). |
| **Curated registry** | A central catalog stores Agent Cards; clients query it by skill, tag, provider or capability. | Enterprises and marketplaces needing governance and capability search. | Extra service to run and secure; the A2A specification does not prescribe a standard registry API, so each registry has its own interface. |
| **Direct configuration / private discovery** | Client is configured with the card URL or card details via config, environment or a private API. | Tightly coupled internal systems and development. | Static; card changes require client reconfiguration. |

Whichever pattern delivers the card, the client's next step is the same: filter cards by what the request needs. Match on **skill tags and media modes**, check **agent-level capabilities** before promising streaming or push, inspect **security schemes** so the client can attach credentials, and choose a **supported interface** with a compatible binding and protocol version. Treat card fields as untrusted remote claims until you have authenticated the server, validated media types and inputs, and applied your own authorization policy. The SDK's `A2ACardResolver` covers the well-known URI case; a registry lookup returns the same `AgentCard` shape, so the selection logic below applies to both.

`03_select_by_skill.py` — focus on matching a request against each card's skills and capabilities:

```python
def find_agents(cards, tag, input_mode, output_mode, require_streaming):
    matches = []
    for card in cards:
        if require_streaming and not card.capabilities.streaming:
            continue
        for skill in card.skills:
            inputs = list(skill.input_modes) or list(card.default_input_modes)
            outputs = list(skill.output_modes) or list(card.default_output_modes)
            if tag in skill.tags and input_mode in inputs and output_mode in outputs:
                matches.append((card.name, skill.id))
    return matches
```

Expected output (`uv run 03_select_by_skill.py`, no API key needed, deterministic, full script below):

```text
text + streaming: Summarizer:summarize
json + streaming: Report Builder:report
```

What to notice:

- **Selection is a two-level check.** `card.capabilities.streaming` filters agents at the agent level; `skill.tags` and the skill's input/output modes filter at the skill level. The script's local `directory` stands in for a registry result list.
- **Skill modes fall back to card defaults.** The helper uses `list(skill.input_modes) or list(card.default_input_modes)` (and the same for outputs), matching the protocol rule: an empty skill-level mode list inherits the card's defaults.
- **Output mode changes the winner.** Both the Summarizer and the Report Builder accept `notes` with `text/plain` input and streaming, but only the Report Builder declares `application/json` output. The Translator is excluded because it does not advertise streaming and lacks the `notes` tag.
- **Check capabilities before calling.** If a client needs streaming, it should verify `capabilities.streaming` before choosing `SendStreamingMessage`; for push notifications check `capabilities.push_notifications`; for extended cards check `capabilities.extended_agent_card`. A server still enforces its own capability checks at request time.
- **Registries are your code.** Because the protocol does not define a registry API, keep the query and matching logic behind a small interface of your own so discovery can move from config to well-known URIs to a registry without changing callers.

<details>
<summary>Full runnable script: <code>03_select_by_skill.py</code></summary>

```python
from a2a.types import AgentCapabilities, AgentCard, AgentInterface, AgentSkill


def make_card(name, skill_id, tags, output_modes, streaming):
    interface = AgentInterface(
        url="http://127.0.0.1:8000", protocol_binding="JSONRPC",
        protocol_version="1.0",
    )
    skill = AgentSkill(
        id=skill_id, name=skill_id.title(), description=f"{skill_id} skill.",
        tags=tags, input_modes=["text/plain"], output_modes=output_modes,
    )
    return AgentCard(
        name=name, description=f"{name} agent.", version="1.0.0",
        supported_interfaces=[interface],
        capabilities=AgentCapabilities(streaming=streaming),
        default_input_modes=["text/plain"], default_output_modes=output_modes,
        skills=[skill],
    )


directory = [
    make_card("Summarizer", "summarize", ["notes", "summary"], ["text/plain"], True),
    make_card("Translator", "translate", ["language"], ["text/plain"], False),
    make_card("Report Builder", "report", ["notes", "report"], ["application/json"], True),
]


def find_agents(cards, tag, input_mode, output_mode, require_streaming):
    matches = []
    for card in cards:
        if require_streaming and not card.capabilities.streaming:
            continue
        for skill in card.skills:
            inputs = list(skill.input_modes) or list(card.default_input_modes)
            outputs = list(skill.output_modes) or list(card.default_output_modes)
            if tag in skill.tags and input_mode in inputs and output_mode in outputs:
                matches.append((card.name, skill.id))
    return matches


text_matches = find_agents(directory, "notes", "text/plain", "text/plain", True)
json_matches = find_agents(directory, "notes", "text/plain", "application/json", True)
print("text + streaming:", ", ".join(f"{n}:{s}" for n, s in text_matches))
print("json + streaming:", ", ".join(f"{n}:{s}" for n, s in json_matches))

assert text_matches == [("Summarizer", "summarize")]
assert json_matches == [("Report Builder", "report")]
assert ("Translator", "translate") not in text_matches + json_matches
```

</details>

---

## 6. Extended Agent Cards

A public Agent Card is visible to anyone who can reach the discovery endpoint, so it should describe only the public surface. When an agent has additional or more detailed skills for trusted clients, it advertises that with `capabilities.extended_agent_card = True` and serves a richer `AgentCard` to authenticated callers via the `GetExtendedAgentCard` RPC (the REST binding exposes `GET /extendedAgentCard`). The public card guides discovery; the extended card is only returned after the server authenticates the caller and authorizes access.

In the SDK, `DefaultRequestHandler` accepts both `agent_card` and `extended_agent_card`. Its `on_get_extended_agent_card()` handler checks the public card's `capabilities.extended_agent_card` flag first: if the flag is false it raises `UnsupportedOperationError`; if it is true but no extended card is configured it raises `ExtendedAgentCardNotConfiguredError`; otherwise it returns the extended card. The server script below configures both cards and serves the public card plus JSON-RPC routes with `uvicorn`; the client script resolves the public card, confirms the extended-card capability flag, and requests the extended card with `client.get_extended_agent_card(GetExtendedAgentCardRequest())` over HTTP. This local demo has no auth stack, so anyone who can reach the port can request the extended card; production servers must authenticate and authorize callers before returning it.

`04_extended_card_server.py` — focus on wiring the public and extended cards into the handler:

```python
handler = DefaultRequestHandler(
    agent_executor=NoopExecutor(),
    task_store=InMemoryTaskStore(),
    agent_card=public_card,
    extended_agent_card=extended_card,
)
```

`04_extended_card_client.py` — focus on requesting the extended card from the client (assumes `http`, `BASE_URL` and the imports from the full client script):

```python
async def main() -> None:
    async with httpx.AsyncClient(base_url=BASE_URL) as http:
        card = await A2ACardResolver(http, BASE_URL).get_agent_card()
        client = await create_client(
            agent=card,
            client_config=ClientConfig(streaming=False, httpx_client=http),
        )
        extended = await client.get_extended_agent_card(
            GetExtendedAgentCardRequest()
        )
        print(extended.name, [s.id for s in extended.skills])
```

Expected output (terminal 1: uv run 04_extended_card_server.py; terminal 2: uv run 04_extended_card_client.py — no API key needed, deterministic, full scripts below):

```text
public skill ids: summarize
extended card flag: True
extended name: Notes Agent (Extended)
extended skill ids: summarize, admin
result type: AgentCard
```

What to notice:

- **The flag and the handler configuration both matter.** `public_card.capabilities.extended_agent_card` is `True`; if it were false, the handler's capability check would reject the request even if an extended card were configured. Always assert the flag when debugging why a client cannot fetch the extended card.
- **The extended card adds skills, not replaces the public ones.** The public card lists only `summarize`; the returned extended card lists `summarize` and `admin`. Keeping the public skills in the extended card gives authenticated clients one complete, consistent document.
- **Authorization belongs in the server boundary.** This local demo serves the extended card without an auth stack; a real server must verify credentials, attach a `ServerCallContext` built from verified user, tenant and scopes, and enforce access before returning the extended card. Never use identity fields supplied by the model or request body to decide who may see the extended card.
- **`NoopExecutor` satisfies the handler's constructor.** `DefaultRequestHandler` requires an `AgentExecutor` and a task store even when this lesson only exercises the card method; the stub never runs. [Your first A2A server](/a2a/03-first-a2a-server/) wires real routes and executors, and [Client and tasks](/a2a/04-a2a-client-and-tasks/) shows a client requesting the extended card after authentication.
- **Extended cards are session-scoped and sensitive.** Cache them only for the authenticated session and protect their endpoint with the same care as any other privileged API.

<details>
<summary>Full runnable script: <code>04_extended_card_server.py</code></summary>

```python
import os

import uvicorn
from starlette.applications import Starlette

from a2a.server.agent_execution import AgentExecutor, RequestContext
from a2a.server.events import EventQueue
from a2a.server.request_handlers import DefaultRequestHandler
from a2a.server.routes import create_agent_card_routes, create_jsonrpc_routes
from a2a.server.tasks import InMemoryTaskStore
from a2a.types import AgentCapabilities, AgentCard, AgentInterface, AgentSkill

PORT = int(os.environ.get("PORT", "8000"))
BASE_URL = f"http://127.0.0.1:{PORT}"


def make_card(name, skill_ids, extended):
    skills = [AgentSkill(
        id=s, name=s.title(), description=f"{s} skill.", tags=["notes"],
        input_modes=["text/plain"], output_modes=["text/plain"],
    ) for s in skill_ids]
    return AgentCard(
        name=name, description="Notes agent.", version="1.0.0",
        supported_interfaces=[AgentInterface(
            url=BASE_URL, protocol_binding="JSONRPC", protocol_version="1.0"
        )],
        capabilities=AgentCapabilities(streaming=True, extended_agent_card=extended),
        default_input_modes=["text/plain"], default_output_modes=["text/plain"],
        skills=skills,
    )


class NoopExecutor(AgentExecutor):
    async def execute(self, context: RequestContext, event_queue: EventQueue) -> None:
        return

    async def cancel(self, context: RequestContext, event_queue: EventQueue) -> None:
        return


public_card = make_card("Notes Agent", ["summarize"], extended=True)
extended_card = make_card(
    "Notes Agent (Extended)", ["summarize", "admin"], extended=True
)
handler = DefaultRequestHandler(
    agent_executor=NoopExecutor(),
    task_store=InMemoryTaskStore(),
    agent_card=public_card,
    extended_agent_card=extended_card,
)
app = Starlette(
    routes=create_agent_card_routes(public_card) + create_jsonrpc_routes(handler, "/")
)

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=int(os.environ.get("PORT", "8000")))
```

</details>

<details>
<summary>Full runnable script: <code>04_extended_card_client.py</code></summary>

```python
import asyncio
import os

import httpx
from a2a.client import A2ACardResolver, ClientConfig, create_client
from a2a.types import GetExtendedAgentCardRequest

BASE_URL = os.environ.get("A2A_BASE_URL", "http://127.0.0.1:8000")


async def main() -> None:
    async with httpx.AsyncClient(base_url=BASE_URL, timeout=10) as http:
        card = await A2ACardResolver(http, BASE_URL).get_agent_card()
        print("public skill ids:", ", ".join(s.id for s in card.skills))
        print("extended card flag:", card.capabilities.extended_agent_card)
        client = await create_client(
            agent=card,
            client_config=ClientConfig(streaming=False, httpx_client=http),
        )
        extended = await client.get_extended_agent_card(
            GetExtendedAgentCardRequest()
        )
        print("extended name:", extended.name)
        print("extended skill ids:", ", ".join(s.id for s in extended.skills))
        print("result type:", type(extended).__name__)
        assert card.capabilities.extended_agent_card is True
        assert [s.id for s in extended.skills] == ["summarize", "admin"]
        assert extended.version == "1.0.0"
        await client.close()


asyncio.run(main())
```

</details>

---

## 7. Signing Agent Cards with JWS

An Agent Card is fetched over the network, so a client that trusts the card's endpoint, skills or auth schemes should verify that the card was produced by the agent owner and has not been altered. A2A v1.0 supports **JSON Web Signature (JWS)** entries in `AgentCard.signatures`: each `AgentCardSignature` has a base64url `protected` header, a `signature`, and an optional unprotected `header`. The signed payload is the card's canonical JSON according to RFC 8785 (JSON Canonicalization Scheme) with the `signatures` field removed.

The SDK provides the signing helpers in `a2a.utils.signing`:

- `create_agent_card_signer(signing_key, protected_header)` returns a function that canonicalizes the card, signs it, and appends an `AgentCardSignature` to `card.signatures` (in place, returning the same card).
- `create_signature_verifier(key_provider, algorithms)` returns a verifier that checks the signatures and raises `NoSignatureError` when none exist or `InvalidSignaturesError` when none validate. `key_provider(kid, jku)` supplies the trusted verification key, and `algorithms` is an explicit allowlist.

The signing extra is included in `a2a-sdk[all]` (`pyjwt` and `cryptography`). The script generates a fresh EC P-256 key for the demo, signs the card with `ES256` and `kid="demo-key-1"`, verifies it, then tampers with a copy and confirms verification fails.

`05_sign_agent_card.py` — focus on signing a card and verifying it with a trusted public key:

```python
private_key = ec.generate_private_key(ec.SECP256R1())
public_key = private_key.public_key()
signer = create_agent_card_signer(
    private_key, {"kid": "demo-key-1", "alg": "ES256"}
)
signed_card = signer(make_card())
protected = json.loads(
    base64.urlsafe_b64decode(signed_card.signatures[0].protected + "==")
)
verifier = create_signature_verifier(lambda kid, jku: public_key, ["ES256"])
verifier(signed_card)
print(len(signed_card.signatures), protected["alg"], protected["kid"])
```

Expected output (`uv run 05_sign_agent_card.py`, no API key needed, deterministic fields — ECDSA signature bytes differ per run, full script below):

```text
signatures: 1
protected alg: ES256
protected kid: demo-key-1
verification: ok
tampered verification: InvalidSignaturesError
```

What to notice:

- **The signature covers the canonical card, not the signature field.** `create_agent_card_signer` canonicalizes the card with `signatures` stripped, signs those bytes, and appends the JWS. Changing any covered field — the script changes `description` — makes verification fail with `InvalidSignaturesError`.
- **Non-deterministic bytes, deterministic result.** ECDSA signatures are randomized, so the signature value changes on every run; the script prints only the protected header's `alg`/`kid` and the verification outcome, and asserts those stable facts.
- **`kid` and `jku` select a trusted key.** The verifier's `key_provider` receives the `kid` and `jku` from the protected header and must return a key you trust. Never blindly trust an arbitrary `jku` URL from an untrusted card; pin keys, use a JWKS you control, or fetch through your own trust store.
- **Restrict algorithms.** Passing `["ES256"]` prevents algorithm-confusion attacks. The demo uses asymmetric `ES256`; prefer asymmetric keys in production so the card carries no shared secret. Symmetric `HS256` is suitable only for local tests.
- **Verify during discovery.** Pass the verifier to `A2ACardResolver.get_agent_card(signature_verifier=verifier)` so a card with a missing or invalid signature is rejected before it is used for routing or auth decisions. Signatures prove integrity and origin of the card content; they do not replace TLS, authentication or authorization for RPC calls.

<details>
<summary>Full runnable script: <code>05_sign_agent_card.py</code></summary>

```python
import base64
import json

from a2a.types import AgentCapabilities, AgentCard, AgentInterface, AgentSkill
from a2a.utils.signing import (
    InvalidSignaturesError, create_agent_card_signer, create_signature_verifier,
)
from cryptography.hazmat.primitives.asymmetric import ec


def make_card():
    return AgentCard(
        name="Notes Agent", description="Summarizes short notes.", version="1.0.0",
        supported_interfaces=[AgentInterface(
            url="http://127.0.0.1:8000", protocol_binding="JSONRPC",
            protocol_version="1.0",
        )],
        capabilities=AgentCapabilities(streaming=True),
        default_input_modes=["text/plain"], default_output_modes=["text/plain"],
        skills=[AgentSkill(
            id="summarize", name="Summarize notes",
            description="Summarize a short note into key points.", tags=["notes"],
            input_modes=["text/plain"], output_modes=["text/plain"],
        )],
    )


private_key = ec.generate_private_key(ec.SECP256R1())
public_key = private_key.public_key()
signer = create_agent_card_signer(
    private_key, {"kid": "demo-key-1", "alg": "ES256"}
)
signed_card = signer(make_card())
protected = json.loads(
    base64.urlsafe_b64decode(signed_card.signatures[0].protected + "==")
)
verifier = create_signature_verifier(lambda kid, jku: public_key, ["ES256"])
verifier(signed_card)

tampered_card = make_card()
tampered_card.CopyFrom(signed_card)
tampered_card.description = "Tampered description"
tamper_result = "verified"
try:
    verifier(tampered_card)
except InvalidSignaturesError as exc:
    tamper_result = type(exc).__name__

print("signatures:", len(signed_card.signatures))
print("protected alg:", protected["alg"])
print("protected kid:", protected["kid"])
print("verification: ok")
print("tampered verification:", tamper_result)

assert len(signed_card.signatures) == 1
assert protected["alg"] == "ES256"
assert protected["kid"] == "demo-key-1"
assert tamper_result == "InvalidSignaturesError"
```

</details>

---

## 8. What to take away

- **The Agent Card is the contract.** It advertises identity, `supported_interfaces` (URL, binding, protocol version), capabilities, default input/output modes, skills, security schemes and optional signatures.
- **Skills are the selection unit.** `id`, `tags`, `examples` and per-skill media modes let clients and registries match work to an agent; empty skill modes inherit card defaults.
- **Capabilities gate features.** Check `streaming`, `push_notifications` and `extended_agent_card` before requesting those protocol operations.
- **Discovery is a strategy, not a single API.** Use the well-known URI `/.well-known/agent-card.json`, a curated registry, or direct configuration — then filter cards on tags, modes, capabilities and interfaces, treating remote card fields as untrusted claims.
- **Serve with cache headers and fetch with validation.** `create_agent_card_routes()` publishes the card with `ETag` and optional `Cache-Control`; `A2ACardResolver` parses and validates what it fetches.
- **Extended cards are privileged.** Advertise `capabilities.extended_agent_card`, return the extended card only to authenticated and authorized callers, and never expose secrets in either card.
- **Sign cards with JWS and verify against keys you trust.** Use canonicalized card bytes, an algorithm allowlist and a trusted key provider; pass the verifier into the resolver.
- **Next steps:** build the server routes with [Your first A2A server](/a2a/03-first-a2a-server/), then discover and call agents with [Client and tasks](/a2a/04-a2a-client-and-tasks/).

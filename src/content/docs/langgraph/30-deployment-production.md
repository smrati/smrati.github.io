---
title: "LangGraph: Deployment and production"
description: "From prototype to service - environment-based config, an injectable checkpointer, thread lifecycle, streamed progress and graceful failure handling"
date: 2026-12-29
sidebar:
  order: 17
---

# LangGraph: Deployment and production

> **Audience:** Anyone moving a LangGraph prototype from a notebook or script into a long-running service.

Part of the [LangGraph course](/langgraph/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output shown above it.

Deployment does not change nodes, edges or routing. What changes is where settings come from, who owns the checkpointer, how threads are addressed, how progress reaches a client, and what happens when a graph gets stuck. This tutorial covers those production shapes with local, deterministic graphs; the database and hosting choices are explained in prose so no external server is needed to follow along.

---

## Table of Contents

1. [Setup](#1-setup)
2. [Configuration and the graph factory](#2-configuration-and-the-graph-factory)
3. [Thread and session lifecycle](#3-thread-and-session-lifecycle)
4. [Streaming progress to an API or UI](#4-streaming-progress-to-an-api-or-ui)
5. [Failure handling, health checks and production checklist](#5-failure-handling-health-checks-and-production-checklist)
6. [What to take away](#6-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.10 or newer
- [uv](https://docs.astral.sh/uv/) (or pip/venv — the imports are the same)
- **No API key or model endpoint is needed.** Every example compiles and runs a local graph with mock nodes and `InMemorySaver`.

### Install dependencies

```bash
uv init langgraph-production-demo
cd langgraph-production-demo
uv add langgraph
```

`InMemorySaver` ships with `langgraph` and is enough for every script here. Production checkpointers and stores are separate packages and are **not** installed in these lessons: `langgraph-checkpoint-sqlite` for a local file, `langgraph-checkpoint-postgres` for `PostgresSaver` and `PostgresStore`, and `langgraph-checkpoint-redis` for `RedisSaver`. The LangGraph **Agent Server** (the runtime used by LangSmith Deployment) manages persistence and streaming for you.

:::caution
No `.env` file is needed for these lessons. In a real deployment, read settings from the environment or a secret store and never commit secrets. Checkpoints and stores can contain full conversation history and personal data — treat their databases with the same care as the application database, and set a retention policy.
:::

:::note
All outputs below are deterministic and were captured from actual runs of the full scripts. `InMemorySaver` keeps state only in the current process, so these runs simulate a single worker; the production persistence options are covered in prose. Focus snippets assume imports and helpers from the full script in the same section.
:::

---

## 2. Configuration and the graph factory

Two habits separate a production service from a prototype. First, every environment-dependent value is read from the environment at startup and validated there, not hard-coded and not read ad hoc per request. Second, the graph is built by a factory function that receives its checkpointer, so tests, local runs and production share the same wiring and only swap the persistence backend.

`01_config_and_factory.py` — focus on compiling the graph with an injected checkpointer (assumes `State`, `respond` and `InMemorySaver` from the full script):

```python
def build_graph(checkpointer):
    builder = StateGraph(State)
    builder.add_node("respond", respond)
    builder.add_edge(START, "respond")
    builder.add_edge("respond", END)
    return builder.compile(checkpointer=checkpointer)

graph = build_graph(InMemorySaver())
result = graph.invoke({"text": "  hello  "}, {"configurable": {"thread_id": "demo"}})
print(result["answer"])
```

Expected output (`uv run 01_config_and_factory.py`, deterministic, no API key needed, full script below):

```text
env: production
recursion_limit: 12
ttl_days: 7
answer: HELLO
rebuilt sees same state: HELLO
```

What to notice:

- **Settings come from the environment once, at startup.** `Settings.from_env()` reads `APP_ENV`, `MAX_RECURSION_LIMIT` and `THREAD_TTL_DAYS` with sensible defaults, then validates them. A bad `APP_ENV` or a non-positive limit fails immediately with a clear message instead of surfacing as a strange error on the first request. (The script sets those variables itself to simulate a deployment; in real life the platform injects them.)
- **The graph is built by a factory that takes the checkpointer.** `build_graph(checkpointer)` compiles a fresh graph with the saver passed in — it does not create `InMemorySaver()` inside. Tests can pass an in-memory saver; production passes one shared Postgres/Redis saver created during startup.
- **State belongs to the checkpointer, not to the compiled object.** Building a second graph with the same checkpointer still sees the first graph's saved state (`rebuilt sees same state: HELLO`), which is why a restart or a second worker can continue a thread as long as it uses the same database.
- **Per-call config carries run limits.** `recursion_limit` comes from settings and `thread_id` from the request, so both are explicit at the call site rather than hidden in a closure.

### Production persistence choices

| Backend | Package | Use it for |
| --- | --- | --- |
| `InMemorySaver` | bundled with `langgraph` | tests and local demos only; lost on restart, not shared between workers |
| `SqliteSaver` | `langgraph-checkpoint-sqlite` | a single local machine or prototyping against a file |
| `PostgresSaver` | `langgraph-checkpoint-postgres` | production checkpoints shared across replicas, with durable history |
| `RedisSaver` | `langgraph-checkpoint-redis` | low-latency/ephemeral checkpoints where a Redis deployment already exists |
| `PostgresStore` | `langgraph-checkpoint-postgres` | long-term, cross-thread memory (the `store=...` compile argument); see [memory](/langgraph/23-memory/) |

In production, create the checkpointer (and store) once per process from a connection string in the environment, run its schema setup/migrations as a deployment step, and compile the graph with it. Never create a new `InMemorySaver` per request or per worker and expect threads to survive a restart or reach another replica.

<details>
<summary>Full runnable script: <code>01_config_and_factory.py</code></summary>

```python
import os
from dataclasses import dataclass
from typing import TypedDict

from langgraph.checkpoint.memory import InMemorySaver
from langgraph.graph import END, START, StateGraph

# Simulate values a deployment injects through the environment.
os.environ["APP_ENV"] = "production"
os.environ["MAX_RECURSION_LIMIT"] = "12"
os.environ["THREAD_TTL_DAYS"] = "7"


@dataclass(frozen=True)
class Settings:
    app_env: str
    max_recursion_limit: int
    thread_ttl_days: int

    @classmethod
    def from_env(cls) -> "Settings":
        settings = cls(
            app_env=os.environ.get("APP_ENV", "development"),
            max_recursion_limit=int(os.environ.get("MAX_RECURSION_LIMIT", "25")),
            thread_ttl_days=int(os.environ.get("THREAD_TTL_DAYS", "30")),
        )
        valid = settings.app_env in {"development", "staging", "production"}
        if not valid or settings.max_recursion_limit < 1 or settings.thread_ttl_days < 1:
            raise ValueError(f"Invalid settings: {settings}")
        return settings


class State(TypedDict):
    text: str
    answer: str


def respond(state: State) -> dict:
    return {"answer": state["text"].strip().upper()}


def build_graph(checkpointer):
    builder = StateGraph(State)
    builder.add_node("respond", respond)
    builder.add_edge(START, "respond")
    builder.add_edge("respond", END)
    return builder.compile(checkpointer=checkpointer)


settings = Settings.from_env()
checkpointer = InMemorySaver()
graph = build_graph(checkpointer)
config = {
    "configurable": {"thread_id": "demo"},
    "recursion_limit": settings.max_recursion_limit,
}
result = graph.invoke({"text": "  hello  "}, config)
print("env:", settings.app_env)
print("recursion_limit:", settings.max_recursion_limit)
print("ttl_days:", settings.thread_ttl_days)
print("answer:", result["answer"])

rebuilt = build_graph(checkpointer)
print("rebuilt sees same state:", rebuilt.get_state(config).values["answer"])
assert result["answer"] == "HELLO"
assert rebuilt.get_state(config).values["answer"] == "HELLO"
```

</details>

---

## 3. Thread and session lifecycle

A `thread_id` is the session key. Every call with the same `thread_id` loads the saved state, appends or updates it, and saves a new checkpoint; a different `thread_id` starts from nothing. That is what makes a stateless HTTP service able to hold a multi-turn conversation.

`02_threads.py` — focus on continuing one thread and keeping another isolated (assumes `build_graph`, `InMemorySaver` and `HumanMessage` from the full script):

```python
graph = build_graph(InMemorySaver())
user1 = {"configurable": {"thread_id": "user-1"}}

graph.invoke({"messages": [HumanMessage("hello")]}, user1)
second = graph.invoke({"messages": [HumanMessage("again")]}, user1)
print("turns:", second["turns"], "messages:", len(second["messages"]))

assert graph.get_state(user1).values["turns"] == 2
```

Expected output (`uv run 02_threads.py`, deterministic, no API key needed, full script below):

```text
user-1 turn 1: 1 echo: hello
user-1 turn 2: 2 echo: again
user-2 turn 1: 1 echo: hi
user-1 messages: ['human:hello', 'ai:echo: hello', 'human:again', 'ai:echo: again']
user-2 messages: ['human:hi', 'ai:echo: hi']
```

What to notice:

- **A follow-up call sends only the new input.** The second `invoke` passes one `HumanMessage`; the checkpointer restores the previous messages and `turns` counter, and the `add_messages` reducer appends to them. After two turns the thread holds four messages.
- **Threads are isolated by `thread_id`.** `user-2` has its own two messages and `turns == 1`. Nothing from `user-1` leaks across, even though both use the same compiled graph and checkpointer.
- **`get_state(config)` reads the latest snapshot.** The service can show conversation history or inspect progress for a thread at any time.
- **Use a real session id, not a per-request random id.** In an API, `thread_id` comes from a server-issued session/conversation record (or a validated client id) and must be checked against the authenticated user before you load or continue it — otherwise anyone who guesses an id can read or extend someone else's thread.
- **Durability is the backend's job.** `InMemorySaver` is per process: restarts lose threads and a second replica cannot see them. Production services use a shared durable checkpointer such as `PostgresSaver` or `RedisSaver`, and a TTL/cleanup job (the `THREAD_TTL_DAYS` setting from the previous lesson) so old conversations do not accumulate forever. See [Persistence and human-in-the-loop](/langgraph/16-persistence-and-hitl/) for checkpoints, interrupts and replay, and [Memory](/langgraph/23-memory/) for cross-thread long-term memory.

<details>
<summary>Full runnable script: <code>02_threads.py</code></summary>

```python
from typing import Annotated, TypedDict

from langchain_core.messages import AIMessage, AnyMessage, HumanMessage
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.graph import END, START, StateGraph
from langgraph.graph.message import add_messages


class State(TypedDict):
    messages: Annotated[list[AnyMessage], add_messages]
    turns: int


def reply(state: State) -> dict:
    last = state["messages"][-1].content
    return {
        "messages": [AIMessage(content=f"echo: {last}")],
        "turns": state.get("turns", 0) + 1,
    }


def build_graph(checkpointer):
    builder = StateGraph(State)
    builder.add_node("reply", reply)
    builder.add_edge(START, "reply")
    builder.add_edge("reply", END)
    return builder.compile(checkpointer=checkpointer)


graph = build_graph(InMemorySaver())
user1 = {"configurable": {"thread_id": "user-1"}}
user2 = {"configurable": {"thread_id": "user-2"}}

first = graph.invoke({"messages": [HumanMessage("hello")]}, user1)
second = graph.invoke({"messages": [HumanMessage("again")]}, user1)
other = graph.invoke({"messages": [HumanMessage("hi")]}, user2)

print("user-1 turn 1:", first["turns"], first["messages"][-1].content)
print("user-1 turn 2:", second["turns"], second["messages"][-1].content)
print("user-2 turn 1:", other["turns"], other["messages"][-1].content)
print("user-1 messages:", [f"{m.type}:{m.content}" for m in second["messages"]])
print("user-2 messages:", [f"{m.type}:{m.content}" for m in other["messages"]])

assert first["turns"] == 1 and second["turns"] == 2
assert other["turns"] == 1
assert len(second["messages"]) == 4 and len(other["messages"]) == 2
assert graph.get_state(user1).values["turns"] == 2
```

</details>

---

## 4. Streaming progress to an API or UI

A request that waits for `invoke()` gives a user a spinner and no idea whether the graph is working or wedged. `stream()` with `stream_mode="updates"` emits one chunk per completed node, so an HTTP handler can turn each chunk into a Server-Sent Event (SSE) or WebSocket message while the graph keeps running.

`03_stream_api.py` — focus on forwarding per-node updates as events (assumes `graph`, `config` and `json` from the full script):

```python
for chunk in graph.stream(
    {"job": "build-report", "log": [], "output": ""},
    config=config,
    stream_mode="updates",
):
    node, update = next(iter(chunk.items()))
    print(f"event: {node}")
    print(f"data: {json.dumps(update)}")
```

Expected output (`uv run 03_stream_api.py`, deterministic, no API key needed, full script below):

```text
event: receive
data: {"log": ["received: build-report"]}
event: process
data: {"log": ["processed: build-report"], "output": "BUILD-REPORT"}
event: finish
data: {"log": ["finished"], "output": "BUILD-REPORT!"}
final log: ['received: build-report', 'processed: build-report', 'finished']
final output: BUILD-REPORT!
```

What to notice:

- **Each `updates` chunk is a progress event.** `{node_name: update}` maps directly to an SSE `event:` / `data:` pair; `json.dumps(update)` makes the payload serialisable for any client. The log reducer shows the per-node updates accumulating into the final state.
- **Node updates are not tokens.** A node runs to completion before its update is emitted. For token-by-token model output use the `messages` / `custom` streaming modes covered in [Streaming](/langgraph/24-streaming/); `values` streams the full state snapshot after each step.
- **The checkpointer makes streaming resumable.** Because this graph is compiled with `InMemorySaver` (a real deployment would use the shared saver), the final state is readable with `get_state(config)` after the stream ends. A client that reconnects can fetch the current state for its `thread_id` instead of starting over; an interrupted run stays at its last checkpoint.
- **Use the async API inside a web server.** In an async framework such as FastAPI, iterate `graph.astream(...)` so streaming does not block the event loop, and close the stream when the client disconnects. Server-Sent Events are one-way text, which matches this shape well; long-running or human-in-the-loop work can pause at an `interrupt()` and resume from the same thread later.

<details>
<summary>Full runnable script: <code>03_stream_api.py</code></summary>

```python
import json
import operator
from typing import Annotated, TypedDict

from langgraph.checkpoint.memory import InMemorySaver
from langgraph.graph import END, START, StateGraph


class State(TypedDict):
    job: str
    log: Annotated[list[str], operator.add]
    output: str


def receive(state: State) -> dict:
    return {"log": [f"received: {state['job']}"]}


def process(state: State) -> dict:
    return {"log": [f"processed: {state['job']}"], "output": state["job"].upper()}


def finish(state: State) -> dict:
    return {"log": ["finished"], "output": state["output"] + "!"}


builder = StateGraph(State)
builder.add_node("receive", receive)
builder.add_node("process", process)
builder.add_node("finish", finish)
builder.add_edge(START, "receive")
builder.add_edge("receive", "process")
builder.add_edge("process", "finish")
builder.add_edge("finish", END)
graph = builder.compile(checkpointer=InMemorySaver())

config = {"configurable": {"thread_id": "job-1"}}
events = []
for chunk in graph.stream(
    {"job": "build-report", "log": [], "output": ""},
    config=config,
    stream_mode="updates",
):
    node, update = next(iter(chunk.items()))
    events.append(node)
    print(f"event: {node}")
    print(f"data: {json.dumps(update)}")

final = graph.get_state(config).values
print("final log:", final["log"])
print("final output:", final["output"])

assert events == ["receive", "process", "finish"]
assert final["log"] == ["received: build-report", "processed: build-report", "finished"]
assert final["output"] == "BUILD-REPORT!"
```

</details>

---

## 5. Failure handling, health checks and production checklist

Production services fail in ordinary ways: a loop never reaches its stop condition, a dependency is slow, a bad build omits a node. Two cheap safeguards are a startup topology check and a single wrapper at the request boundary that turns graph errors into structured responses.

`04_health_and_errors.py` — focus on catching `GraphRecursionError` and returning a structured error (assumes `graph` and `GraphRecursionError` from the full script):

```python
def run_safely(graph, payload: dict, config: dict) -> dict:
    try:
        result = graph.invoke(payload, config)
        return {"ok": True, "attempts": result["attempts"], "status": result["status"]}
    except GraphRecursionError:
        return {"ok": False, "error": "recursion_limit", "thread_id": config["configurable"]["thread_id"]}

stuck_config = {"configurable": {"thread_id": "stuck"}, "recursion_limit": 5}
failed = run_safely(graph, {"attempts": 0, "target": 100, "status": "new"}, stuck_config)
print(failed)
assert failed["error"] == "recursion_limit"
```

Expected output (`uv run 04_health_and_errors.py`, deterministic, no API key needed, full script below):

```text
health: {'healthy': True, 'missing_nodes': [], 'missing_edges': []}
normal run: {'ok': True, 'attempts': 2, 'status': 'finished'}
stuck run: {'ok': False, 'error': 'recursion_limit', 'thread_id': 'stuck'}
saved after failure: 5 ('attempt',)
```

What to notice:

- **`GraphRecursionError` is the loop backstop.** When a node keeps routing back to itself without reaching `done`, the graph stops at `recursion_limit` and raises. Catching it at the boundary lets the API return a structured error with a stable code and the thread id, instead of leaking a traceback. The limit should come from settings, not be unlimited.
- **The checkpoint records where it got stuck.** After the failure the saved state still exists (`attempts = 5`, `next = ('attempt',)`), so an operator can inspect it, fix the condition, or resume/replay from that checkpoint rather than losing the run.
- **`health_check(graph)` validates the compiled topology.** Comparing `get_graph()` nodes and edges against the required shape catches a broken build at startup or on a `/health` endpoint before traffic arrives. It is a fast structural check; pair it with a tiny smoke invocation in your readiness probe.
- **Do not confuse node progress with completion.** A failed run still streamed the earlier `updates`; include a terminal `error` event in the API shape so clients do not wait forever. [Fault tolerance and retries](/langgraph/26-fault-tolerance-and-retries/) covers retry policies and recovery patterns.

### Hosting options and the production checklist

LangGraph graphs can run inside your own service (for example an async FastAPI app calling `astream`), or on the **LangGraph Agent Server** — the runtime behind LangSmith Deployment, available as a managed cloud, self-hosted/Kubernetes, or standalone Docker deployment. The standalone server brings its own PostgreSQL and Redis plus a LangSmith license, and exposes thread/run APIs, streaming, background runs and persistence without you wiring the checkpointer yourself.

| Concern | What to do |
| --- | --- |
| Configuration | Read all environment-dependent settings at startup, validate them, and fail fast (lesson 1). |
| Persistence | Use a shared durable checkpointer (`PostgresSaver` or `RedisSaver`) and `PostgresStore` for cross-thread memory; run setup/migrations during deploy; never rely on `InMemorySaver`. |
| Threads | Treat `thread_id` as a session key, authorise ownership on every request, and expire old threads according to `THREAD_TTL_DAYS`. |
| Limits and failures | Set `recursion_limit`, request timeouts and concurrency limits; return structured errors; make retries idempotent; alert on failure rates. |
| Streaming | Stream `updates` (or `messages`/`custom`) as SSE/WebSocket events; use `astream` in async servers; send a terminal done/error event. |
| Health | Check graph topology on startup and run a smoke invocation; expose liveness and readiness endpoints. |
| Observability | Emit structured logs with thread/run ids, attach callbacks or LangSmith/OpenTelemetry tracing, and never log secrets or raw personal data (see [Observability and evaluation](/langgraph/29-observability-evaluation/)). |
| Lifecycle | Pin dependency versions, drain in-flight runs on shutdown, and test upgrades by replaying saved checkpoints. |

<details>
<summary>Full runnable script: <code>04_health_and_errors.py</code></summary>

```python
from typing import TypedDict

from langgraph.checkpoint.memory import InMemorySaver
from langgraph.errors import GraphRecursionError
from langgraph.graph import END, START, StateGraph


class State(TypedDict):
    attempts: int
    target: int
    status: str


def attempt(state: State) -> dict:
    return {"attempts": state.get("attempts", 0) + 1, "status": "trying"}


def done(state: State) -> dict:
    return {"status": "finished"}


def more(state: State) -> str:
    return "attempt" if state.get("attempts", 0) < state.get("target", 0) else "done"


def build_graph(checkpointer):
    builder = StateGraph(State)
    builder.add_node("attempt", attempt)
    builder.add_node("done", done)
    builder.add_edge(START, "attempt")
    builder.add_conditional_edges("attempt", more, {"attempt": "attempt", "done": "done"})
    builder.add_edge("done", END)
    return builder.compile(checkpointer=checkpointer)


def health_check(graph) -> dict:
    diagram = graph.get_graph()
    edges = {(edge.source, edge.target) for edge in diagram.edges}
    missing_nodes = sorted({"attempt", "done"} - set(diagram.nodes))
    missing_edges = sorted({("attempt", "attempt"), ("done", "__end__")} - edges)
    healthy = not missing_nodes and not missing_edges
    return {"healthy": healthy, "missing_nodes": missing_nodes, "missing_edges": missing_edges}


def run_safely(graph, payload: dict, config: dict) -> dict:
    try:
        result = graph.invoke(payload, config)
        return {"ok": True, "attempts": result["attempts"], "status": result["status"]}
    except GraphRecursionError:
        return {"ok": False, "error": "recursion_limit", "thread_id": config["configurable"]["thread_id"]}


graph = build_graph(InMemorySaver())
print("health:", health_check(graph))
assert health_check(graph) == {"healthy": True, "missing_nodes": [], "missing_edges": []}

ok = run_safely(
    graph,
    {"attempts": 0, "target": 2, "status": "new"},
    {"configurable": {"thread_id": "ok"}, "recursion_limit": 10},
)
print("normal run:", ok)
assert ok == {"ok": True, "attempts": 2, "status": "finished"}

stuck_config = {"configurable": {"thread_id": "stuck"}, "recursion_limit": 5}
stuck = run_safely(graph, {"attempts": 0, "target": 100, "status": "new"}, stuck_config)
print("stuck run:", stuck)
assert stuck == {"ok": False, "error": "recursion_limit", "thread_id": "stuck"}

saved = graph.get_state(stuck_config)
print("saved after failure:", saved.values["attempts"], saved.next)
assert saved.values["attempts"] == 5 and saved.next == ("attempt",)
```

</details>

---

## 6. What to take away

- **Read configuration from the environment once and validate at startup.** A frozen settings object gives every call the same limits and TTLs.
- **Build graphs with a factory that takes its checkpointer.** Tests pass `InMemorySaver`; production passes a shared durable saver (`PostgresSaver` or `RedisSaver`) and a `PostgresStore` for cross-thread memory.
- **`thread_id` is the session.** Same id continues a conversation, a different id is isolated — and ownership must be checked before a thread is loaded.
- **Stream `updates` for progress.** Each node completion becomes an SSE/WebSocket event, and the checkpointer keeps state available for reconnecting clients.
- **Catch `GraphRecursionError` and check health at startup.** Return structured errors, keep the checkpoint for inspection, and validate the graph topology before serving traffic.
- **Prefer a managed runtime when it fits.** The LangGraph Agent Server handles threads, streaming and persistence; if you host yourself, the checklist above is the minimum.

Related lessons: [Persistence and human-in-the-loop](/langgraph/16-persistence-and-hitl/) for checkpointers and interrupts, [Streaming](/langgraph/24-streaming/) for the full set of stream modes, [Fault tolerance and retries](/langgraph/26-fault-tolerance-and-retries/) for recovery patterns, and [LangChain: Deployment](/langchain/20-deployment/) for the client-side configuration and streaming view.

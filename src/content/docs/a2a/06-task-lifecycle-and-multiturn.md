---
title: "A2A: Task lifecycle and multi-turn"
description: "Drive A2A tasks through their lifecycle states, continue a task across turns with taskId and contextId, and send refinement follow-ups that reference prior tasks and artifacts"
date: 2026-12-29
sidebar:
  order: 7
---

# A2A: Task lifecycle and multi-turn

> **Audience:** Anyone who has sent a basic A2A request and wants tasks that can pause for input, resume across turns, and be refined with follow-up work.

Part of the [A2A Protocol course](/a2a/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable scripts are in the collapsible **Full runnable script** blocks in the same section — copy them into new files, run them, and compare the output with the expected output shown above them.

A **Task** is A2A's stateful unit of work. It moves through defined states, can pause in `input-required` or `auth-required`, and ends in a terminal state such as `completed`, `failed`, `canceled` or `rejected`. A `contextId` groups related interactions, while a `taskId` lets a follow-up resume one specific unfinished task. Once a task is terminal it cannot restart: a refinement starts a **new** task in the same context and references the earlier task and artifact. This tutorial drives the lifecycle with `TaskUpdater`, runs a two-turn booking flow with a separate A2A server and client over HTTP, and sends a refinement that references a prior task and artifact. All scripts run offline with `a2a-sdk==1.4.1`; no model, API key or network connection beyond localhost is needed.

See the official [Life of a Task](https://a2a-protocol.org/latest/topics/life-of-a-task/), [Core Concepts](https://a2a-protocol.org/latest/topics/key-concepts/) and [Protocol Specification](https://a2a-protocol.org/latest/specification/) for the normative task state model and follow-up rules.

---

## Table of Contents

1. [Setup](#1-setup)
2. [Task lifecycle states](#2-task-lifecycle-states)
3. [Multi-turn with context continuity](#3-multi-turn-with-context-continuity)
4. [Refinements and artifact references](#4-refinements-and-artifact-references)
5. [What to take away](#5-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.10 or newer (`a2a-sdk` 1.4.1 declares `Requires-Python >=3.10`; the lessons were verified on Python 3.14.6)
- [uv](https://docs.astral.sh/uv/)
- No API key, model endpoint, or internet access is needed. No script on this page calls a model, and none needs a `.env` file.

### Install dependencies

```bash
uv init a2a-lifecycle-multiturn
cd a2a-lifecycle-multiturn
uv add "a2a-sdk[all]"
```

The lessons were verified with `a2a-sdk==1.4.1`. The `[all]` extra installs Starlette and `uvicorn` (used by the server scripts in lessons 2 and 3), and `httpx` is already a base dependency of the SDK.

### No `.env` file needed

No script on this page reads `LAB_LLM_*` or any other environment variable beyond `PORT`/`A2A_BASE_URL`, so skip `.env` entirely. Later lessons that call a model use the shared configuration from the [course map](/a2a/00-course-map/).

:::caution
Never commit a real `.env` file or API key to git. The scripts on this page need neither.
:::

:::note
A real A2A server and client are separate services and processes, and in production they are often separate projects or repositories. For runnable tutorials, lessons 2 and 3 use two files in the same demo project — `NN_topic_server.py` and `NN_topic_client.py` — so you can run the server in one terminal and the client in another. The server binds `127.0.0.1` and reads `PORT` (default `8000`); the client reads `A2A_BASE_URL` (default `http://127.0.0.1:8000`) and connects over real HTTP via `A2ACardResolver` and `create_client`, never by importing the server module.

These lessons make no model calls, so stdout is deterministic. Task, context, message and some artifact IDs are generated as UUIDs at runtime; scripts assert that they exist or compare them, but never print raw generated IDs (the refinement lesson deliberately uses fixed artifact IDs `art-plan-1` and `art-plan-2`). Lesson 1 is protocol/model-only and drives `TaskUpdater` with a tiny capturing queue in a single script. Lessons 2 and 3 each run a Starlette app under `uvicorn` with Agent Card and JSON-RPC routes, while a separate client process calls it with `ClientConfig(streaming=False)`. The server's `InMemoryTaskStore` and executor state live only for the lifetime of that server process. Expected outputs show client stdout only.
:::

---

## 2. Task lifecycle states

A2A's `TaskState` enum has eight meaningful states plus the `TASK_STATE_UNSPECIFIED` sentinel. `submitted` and `working` are active; `input-required` and `auth-required` are interrupted states that wait for the client; `completed`, `failed`, `canceled` and `rejected` are terminal. The SDK exposes these groupings as `INTERRUPTED_TASK_STATES` and `TERMINAL_TASK_STATES`. An executor reports progress by enqueuing `TaskStatusUpdateEvent` objects, usually through `TaskUpdater`, and the updater refuses further status updates after a terminal state.

`01_task_states.py` — focus on driving a task through active, interrupted and terminal states with `TaskUpdater`:

```python
async def main() -> None:
    task = new_task("task-1", "ctx-demo", TaskState.TASK_STATE_SUBMITTED)
    queue = CaptureQueue()
    updater = TaskUpdater(queue, task.id, task.context_id)
    await updater.start_work(new_text_message("Looking up tables.", role=Role.ROLE_AGENT))
    await updater.requires_input(new_text_message("Which city?", role=Role.ROLE_AGENT))
    await updater.start_work(new_text_message("Resuming.", role=Role.ROLE_AGENT))
    await updater.complete(new_text_message("Done.", role=Role.ROLE_AGENT))
    assert queue.events[-1].status.state in TERMINAL_TASK_STATES
```

Expected output (uv run 01_task_states.py, no API key needed, deterministic, full script below):

```text
state TASK_STATE_SUBMITTED: active
state TASK_STATE_WORKING: active
state TASK_STATE_COMPLETED: terminal
state TASK_STATE_FAILED: terminal
state TASK_STATE_CANCELED: terminal
state TASK_STATE_INPUT_REQUIRED: interrupted
state TASK_STATE_REJECTED: terminal
state TASK_STATE_AUTH_REQUIRED: interrupted
event TASK_STATE_WORKING: Looking up tables.
event TASK_STATE_INPUT_REQUIRED: Which city?
event TASK_STATE_WORKING: Resuming.
event TASK_STATE_COMPLETED: Done.
update after terminal: rejected -> Task task-1 is already in a terminal state.
```

What to notice:

- **Eight meaningful states, three roles.** The script classifies every non-sentinel `TaskState` value using the SDK's `TERMINAL_TASK_STATES` and `INTERRUPTED_TASK_STATES` constants; anything else is active (`submitted`, `working`).
- **`TaskUpdater` emits `TaskStatusUpdateEvent`s.** Each call to `start_work`, `requires_input`, `complete` and friends enqueues an event carrying the new `TaskStatus` and an optional agent message. Timestamps are generated by the updater and are not printed.
- **`input-required` pauses the same task.** The sequence `working -> input-required -> working -> completed` stays inside one task; the client supplies missing information and the task resumes rather than starting over.
- **Terminal states are final.** After `complete`, calling `start_work` raises `RuntimeError: Task task-1 is already in a terminal state.`; the SDK guard mirrors the protocol rule that terminal tasks cannot restart.
- The focus snippet assumes the imports and the small `CaptureQueue(EventQueue)` subclass defined in the full script. This lesson is model-only, so it runs as a single file with no server or client.

<details>
<summary>Full runnable script: <code>01_task_states.py</code></summary>

```python
import asyncio

from a2a.helpers import new_task, new_text_message
from a2a.server.events import EventQueue
from a2a.server.tasks import TaskUpdater
from a2a.types import Role, TaskState
from a2a.utils.constants import INTERRUPTED_TASK_STATES, TERMINAL_TASK_STATES


class CaptureQueue(EventQueue):
    def __init__(self) -> None:
        self.events = []

    async def enqueue_event(self, event) -> None:
        self.events.append(event)


async def main() -> None:
    states = [s for s in TaskState.values() if s != TaskState.TASK_STATE_UNSPECIFIED]
    assert len(states) == 8
    for state in states:
        if state in TERMINAL_TASK_STATES:
            kind = "terminal"
        elif state in INTERRUPTED_TASK_STATES:
            kind = "interrupted"
        else:
            kind = "active"
        print(f"state {TaskState.Name(state)}: {kind}")

    assert TERMINAL_TASK_STATES == {
        TaskState.TASK_STATE_COMPLETED,
        TaskState.TASK_STATE_FAILED,
        TaskState.TASK_STATE_CANCELED,
        TaskState.TASK_STATE_REJECTED,
    }
    assert INTERRUPTED_TASK_STATES == {
        TaskState.TASK_STATE_INPUT_REQUIRED,
        TaskState.TASK_STATE_AUTH_REQUIRED,
    }

    task = new_task("task-1", "ctx-demo", TaskState.TASK_STATE_SUBMITTED)
    queue = CaptureQueue()
    updater = TaskUpdater(queue, task.id, task.context_id)
    await updater.start_work(new_text_message("Looking up tables.", role=Role.ROLE_AGENT))
    await updater.requires_input(new_text_message("Which city?", role=Role.ROLE_AGENT))
    await updater.start_work(new_text_message("Resuming.", role=Role.ROLE_AGENT))
    await updater.complete(new_text_message("Done.", role=Role.ROLE_AGENT))

    for event in queue.events:
        print(f"event {TaskState.Name(event.status.state)}: {event.status.message.parts[0].text}")

    assert [e.status.state for e in queue.events] == [
        TaskState.TASK_STATE_WORKING,
        TaskState.TASK_STATE_INPUT_REQUIRED,
        TaskState.TASK_STATE_WORKING,
        TaskState.TASK_STATE_COMPLETED,
    ]
    final_state = queue.events[-1].status.state
    assert final_state == TaskState.TASK_STATE_COMPLETED
    assert final_state in TERMINAL_TASK_STATES

    try:
        await updater.start_work()
    except RuntimeError as exc:
        print("update after terminal: rejected ->", exc)
    else:
        raise AssertionError("terminal task must not accept more updates")


asyncio.run(main())
```

</details>

---

## 3. Multi-turn with context continuity

A client starts a conversation by sending a `Message` without a `taskId` or `contextId`; the server creates both. If the agent needs more information it moves the task to `input-required` and returns the task with a status message asking for it. The client then sends another `Message` carrying the **same `taskId` and `contextId`**. The request handler loads the stored task and passes it to the executor as `context.current_task`; the executor resumes the same task instead of creating a new one. This is the same `taskId` continuation pattern described in the official [Python quickstart](https://a2a-protocol.org/latest/tutorials/python/7-streaming-and-multiturn/) and [Life of a Task](https://a2a-protocol.org/latest/topics/life-of-a-task/).

`02_multiturn_client.py` — focus on the client's follow-up carrying both IDs back to resume the task (assumes `send`, `client`, `first` and imports from the full script):

```python
async def continue_task(client, first):
    second = await send(
        client, "19:30", task_id=first.id, context_id=first.context_id
    )
    assert second.id == first.id
    assert second.context_id == first.context_id
    assert second.status.state == TaskState.TASK_STATE_COMPLETED
    assert get_artifact_text(second.artifacts[0]) == "Book dinner for 4 at 19:30"
```

Expected output (terminal 1: uv run 02_multiturn_server.py; terminal 2: uv run 02_multiturn_client.py — full scripts below):

```text
turn 1 state: TASK_STATE_INPUT_REQUIRED
turn 1 question: What time?
turn 2 state: TASK_STATE_COMPLETED
same task: True
same context: True
artifact: Book dinner for 4 at 19:30
final message: Confirmed.
```

What to notice:

- **A new message starts a task; a follow-up resumes it.** Turn 1 sends no IDs, so `new_task_from_user_message` creates a task and the executor moves it to `TASK_STATE_INPUT_REQUIRED` with the question `"What time?"`. The handler persists the task in the server's `InMemoryTaskStore` because `input-required` is interrupted, not terminal.
- **The follow-up carries `taskId` and `contextId`.** `send(..., task_id=first.id, context_id=first.context_id)` tells the handler which stored task to load. The executor sees `context.current_task` populated and takes its `INPUT_REQUIRED` branch instead of creating a new task.
- **Agent-private state is keyed by task ID and lives on the server.** The executor keeps the first turn's text in `self.pending[task.id]` because the task store persists protocol `Task` objects, not your agent's scratch memory. A production agent needs a durable store or conversation state keyed by `taskId` / `contextId`.
- **The deliverable is an artifact, not a chat reply.** The final turn adds an artifact `"Book dinner for 4 at 19:30"` and completes with a short status message `"Confirmed."`.
- **Server and client are separate processes.** Run the server in terminal 1 and the client in terminal 2; the client resolves the Agent Card over HTTP, sends both turns, and exits cleanly. Because `InMemoryTaskStore` and `BookingExecutor.pending` live in the server process, restarting the server loses both tasks and pending state. Streaming delivery of the same events is covered in [Streaming and push notifications](/a2a/07-streaming-and-push-notifications/).

<details>
<summary>Full runnable script: <code>02_multiturn_server.py</code></summary>

```python
import os

import uvicorn
from starlette.applications import Starlette

from a2a.helpers import new_task_from_user_message, new_text_message, new_text_part
from a2a.server.agent_execution import AgentExecutor, RequestContext
from a2a.server.events import EventQueue
from a2a.server.request_handlers import DefaultRequestHandler
from a2a.server.routes import create_agent_card_routes, create_jsonrpc_routes
from a2a.server.tasks import InMemoryTaskStore, TaskUpdater
from a2a.types import AgentCapabilities, AgentCard, AgentInterface, AgentSkill, Role, TaskState

PORT = int(os.environ.get("PORT", "8000"))
BASE_URL = f"http://127.0.0.1:{PORT}"


class BookingExecutor(AgentExecutor):
    def __init__(self) -> None:
        self.pending: dict[str, str] = {}

    async def execute(self, context: RequestContext, event_queue: EventQueue) -> None:
        text = context.get_user_input().strip()
        task = context.current_task or new_task_from_user_message(context.message)
        if context.current_task is None:
            await event_queue.enqueue_event(task)
        updater = TaskUpdater(event_queue, task.id, task.context_id)
        if task.status.state == TaskState.TASK_STATE_INPUT_REQUIRED:
            first = self.pending.pop(task.id, "booking")
            await updater.add_artifact(parts=[new_text_part(f"{first} at {text}")], name="booking")
            await updater.complete(new_text_message("Confirmed.", role=Role.ROLE_AGENT))
        else:
            self.pending[task.id] = text
            await updater.requires_input(new_text_message("What time?", role=Role.ROLE_AGENT))

    async def cancel(self, context: RequestContext, event_queue: EventQueue) -> None:
        raise NotImplementedError


card = AgentCard(
    name="Booking Agent", description="Books a dinner table.", version="1.0.0",
    default_input_modes=["text/plain"], default_output_modes=["text/plain"],
    capabilities=AgentCapabilities(streaming=False),
    supported_interfaces=[AgentInterface(url=BASE_URL, protocol_binding="JSONRPC", protocol_version="1.0")],
    skills=[AgentSkill(id="booking", name="Table booking", description="Book a table.", tags=["demo"])],
)
handler = DefaultRequestHandler(agent_executor=BookingExecutor(), task_store=InMemoryTaskStore(), agent_card=card)
routes = create_agent_card_routes(card) + create_jsonrpc_routes(handler, "/")
app = Starlette(routes=routes)

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=PORT, log_level="warning", access_log=False)
```

</details>

<details>
<summary>Full runnable script: <code>02_multiturn_client.py</code></summary>

```python
import asyncio
import os

import httpx

from a2a.client import A2ACardResolver, ClientConfig, create_client
from a2a.helpers import get_artifact_text, get_message_text, new_text_message
from a2a.types import Role, SendMessageRequest, TaskState

BASE_URL = os.environ.get("A2A_BASE_URL", "http://127.0.0.1:8000")


async def send(client, text: str, **ids: str):
    message = new_text_message(text, role=Role.ROLE_USER, **ids)
    async for chunk in client.send_message(SendMessageRequest(message=message)):
        if chunk.HasField("task"):
            return chunk.task
    raise AssertionError("expected a Task response")


async def main() -> None:
    async with httpx.AsyncClient() as http:
        card = await A2ACardResolver(http, BASE_URL).get_agent_card()
        client = await create_client(agent=card, client_config=ClientConfig(streaming=False, httpx_client=http))
        try:
            first = await send(client, "Book dinner for 4")
            assert first.status.state == TaskState.TASK_STATE_INPUT_REQUIRED
            assert first.id and first.context_id
            print("turn 1 state:", TaskState.Name(first.status.state))
            print("turn 1 question:", get_message_text(first.status.message))
            second = await send(client, "19:30", task_id=first.id, context_id=first.context_id)
            assert second.status.state == TaskState.TASK_STATE_COMPLETED
            assert second.id == first.id and second.context_id == first.context_id
            assert get_artifact_text(second.artifacts[0]) == "Book dinner for 4 at 19:30"
            assert get_message_text(second.status.message) == "Confirmed."
            print("turn 2 state:", TaskState.Name(second.status.state))
            print("same task:", second.id == first.id)
            print("same context:", second.context_id == first.context_id)
            print("artifact:", get_artifact_text(second.artifacts[0]))
            print("final message:", get_message_text(second.status.message))
        finally:
            await client.close()


asyncio.run(main())
```

</details>

---

## 4. Refinements and artifact references

When a task is terminal, a client asks for changes by starting a **new interaction in the same `contextId`**. The follow-up `Message` omits `taskId` (the old task cannot restart), lists the prior task in `reference_task_ids`, and can name the artifact to revise in that Part's `metadata` (`artifact_id` / `task_id`). The serving agent resolves the referenced task or artifact, produces a new task, and should reuse the same artifact `name` for the refined output so the client can track versions. The official [Life of a Task](https://a2a-protocol.org/latest/topics/life-of-a-task/) notes that artifact version linkage lives on the client and is not itself a protocol field.

`03_refinements_client.py` — focus on building a refinement Message that references the prior task, context and artifact (assumes `first`, `art1`, `new_message`, `Part` and `Role` from the full script):

```python
follow = new_message(
    [Part(text="Add a museum day", metadata={"artifact_id": art1.artifact_id})],
    role=Role.ROLE_USER,
    context_id=first.context_id,
)

follow.reference_task_ids.append(first.id)
assert follow.context_id == first.context_id
assert follow.reference_task_ids == [first.id]
```

Expected output (terminal 1: uv run 03_refinements_server.py; terminal 2: uv run 03_refinements_client.py — full scripts below):

```text
first state: TASK_STATE_COMPLETED
first artifact: art-plan-1 trip-plan | Oslo: 3 days
follow-up references prior task: True
server kept artifact reference: True
second state: TASK_STATE_COMPLETED
new task created: True
same context: True
second artifact: art-plan-2 trip-plan | Oslo: 3 days + Add a museum day
```

What to notice:

- **The refinement does not revive the completed task.** `follow` has no `taskId`, so the handler creates a new task (`second.id != first.id`) in the same context (`second.context_id == first.context_id`). This is the task-immutability rule in action.
- **`reference_task_ids` is a repeated Message field.** The client appends `first.id`; the server stores the incoming message in the new task's history, so `second.history[0].reference_task_ids` still contains the referenced task.
- **Artifact references live in Part metadata.** `Part(text=..., metadata={"artifact_id": "art-plan-1"})` survives the JSON-RPC round trip; the executor reads it from the incoming Part and uses it to look up the prior text. In a real agent, verify the referenced artifact belongs to the caller's context before trusting it.
- **Refined artifacts keep their name but get a new ID.** The second task returns `art-plan-2` with the same name `trip-plan` and the text `"Oslo: 3 days + Add a museum day"`. The client decides which version to keep; consistent names make that tracking practical.
- **The executor is stateless across restarts.** `RefineExecutor.texts` is an in-memory lookup keyed by artifact ID for this demo on the server process, so restarting the server loses the mapping; production agents should persist artifact references in their task or storage layer.
- **Both scripts are real processes.** The server serves the Agent Card at `/.well-known/agent-card.json` and the JSON-RPC routes at `/`; the client resolves the card over HTTP and closes its connection cleanly when finished.

<details>
<summary>Full runnable script: <code>03_refinements_server.py</code></summary>

```python
import os

import uvicorn
from google.protobuf import json_format
from starlette.applications import Starlette

from a2a.helpers import new_task_from_user_message, new_text_part
from a2a.server.agent_execution import AgentExecutor, RequestContext
from a2a.server.events import EventQueue
from a2a.server.request_handlers import DefaultRequestHandler
from a2a.server.routes import create_agent_card_routes, create_jsonrpc_routes
from a2a.server.tasks import InMemoryTaskStore, TaskUpdater
from a2a.types import AgentCapabilities, AgentCard, AgentInterface, AgentSkill

PORT = int(os.environ.get("PORT", "8000"))
BASE_URL = f"http://127.0.0.1:{PORT}"


class RefineExecutor(AgentExecutor):
    def __init__(self) -> None:
        self.texts: dict[str, str] = {}

    async def execute(self, context: RequestContext, event_queue: EventQueue) -> None:
        message = context.message
        task = new_task_from_user_message(message)
        await event_queue.enqueue_event(task)
        updater = TaskUpdater(event_queue, task.id, task.context_id)
        part = message.parts[0]
        meta = json_format.MessageToDict(part.metadata) if part.HasField("metadata") else {}
        base = self.texts.get(meta.get("artifact_id", ""))
        if message.reference_task_ids and base:
            result, artifact_id = f"{base} + {part.text}", "art-plan-2"
        else:
            result, artifact_id = f"Oslo: {part.text}", "art-plan-1"
        self.texts[artifact_id] = result
        await updater.add_artifact(parts=[new_text_part(result)], artifact_id=artifact_id, name="trip-plan")
        await updater.complete()

    async def cancel(self, context: RequestContext, event_queue: EventQueue) -> None:
        raise NotImplementedError


card = AgentCard(
    name="Trip Agent", description="Plans trips.", version="1.0.0",
    default_input_modes=["text/plain"], default_output_modes=["text/plain"],
    capabilities=AgentCapabilities(streaming=False),
    supported_interfaces=[AgentInterface(url=BASE_URL, protocol_binding="JSONRPC", protocol_version="1.0")],
    skills=[AgentSkill(id="trip", name="Trip planning", description="Plan a trip.", tags=["demo"])],
)
handler = DefaultRequestHandler(agent_executor=RefineExecutor(), task_store=InMemoryTaskStore(), agent_card=card)
routes = create_agent_card_routes(card) + create_jsonrpc_routes(handler, "/")
app = Starlette(routes=routes)

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=PORT, log_level="warning", access_log=False)
```

</details>

<details>
<summary>Full runnable script: <code>03_refinements_client.py</code></summary>

```python
import asyncio
import os

import httpx
from google.protobuf import json_format

from a2a.client import A2ACardResolver, ClientConfig, create_client
from a2a.helpers import get_artifact_text, new_message, new_text_message
from a2a.types import Part, Role, SendMessageRequest, TaskState

BASE_URL = os.environ.get("A2A_BASE_URL", "http://127.0.0.1:8000")


async def send(client, message):
    async for chunk in client.send_message(SendMessageRequest(message=message)):
        if chunk.HasField("task"):
            return chunk.task
    raise AssertionError("expected a Task response")


async def main() -> None:
    async with httpx.AsyncClient() as http:
        card = await A2ACardResolver(http, BASE_URL).get_agent_card()
        client = await create_client(agent=card, client_config=ClientConfig(streaming=False, httpx_client=http))
        try:
            first = await send(client, new_text_message("3 days", role=Role.ROLE_USER))
            assert first.status.state == TaskState.TASK_STATE_COMPLETED
            art1 = first.artifacts[0]
            assert art1.artifact_id == "art-plan-1" and art1.name == "trip-plan"
            follow = new_message(
                [Part(text="Add a museum day", metadata={"artifact_id": art1.artifact_id})],
                role=Role.ROLE_USER, context_id=first.context_id,
            )
            follow.reference_task_ids.append(first.id)
            assert follow.task_id == ""
            second = await send(client, follow)
            assert second.status.state == TaskState.TASK_STATE_COMPLETED
            assert second.id != first.id and second.context_id == first.context_id
            assert second.history[0].reference_task_ids[0] == first.id
            art2 = second.artifacts[0]
            assert art2.artifact_id == "art-plan-2" and art2.name == art1.name
            assert get_artifact_text(art2) == "Oslo: 3 days + Add a museum day"
            kept_ref = json_format.MessageToDict(
                second.history[0].parts[0].metadata
            )["artifact_id"] == art1.artifact_id
            assert kept_ref
            print("first state:", TaskState.Name(first.status.state))
            print("first artifact:", art1.artifact_id, art1.name, "|", get_artifact_text(art1))
            print("follow-up references prior task:", list(second.history[0].reference_task_ids) == [first.id])
            print("server kept artifact reference:", kept_ref)
            print("second state:", TaskState.Name(second.status.state))
            print("new task created:", second.id != first.id)
            print("same context:", second.context_id == first.context_id)
            print("second artifact:", art2.artifact_id, art2.name, "|", get_artifact_text(art2))
        finally:
            await client.close()


asyncio.run(main())
```

</details>

---

## 5. What to take away

- **Know the three state groups.** `submitted` and `working` are active, `input-required` and `auth-required` are interrupted, and `completed`, `failed`, `canceled` and `rejected` are terminal (`TASK_STATE_UNSPECIFIED` is only a sentinel).
- **`TaskUpdater` emits status events and guards the terminal state.** Drive `start_work`, `requires_input`, `complete`, `failed`, `cancel`, `reject` and `requires_auth` through it; after a terminal state further status updates raise `RuntimeError`.
- **`taskId` continues a task; `contextId` groups interactions.** Send both IDs to resume an `input-required` task so the handler loads `context.current_task`; keep your agent's private state keyed by task/context on the server.
- **Terminal tasks never restart.** A refinement creates a new task in the same context, omits `taskId`, sets `reference_task_ids`, and can cite prior artifacts in Part `metadata`.
- **Reuse artifact names for refinements.** Give the new version a fresh `artifact_id` with the same `name` so clients can track which version they accept.
- **Continue with** [Client and tasks](/a2a/04-a2a-client-and-tasks/) for the client APIs behind `SendMessage` and task queries, [Streaming and push notifications](/a2a/07-streaming-and-push-notifications/) to watch these status and artifact events arrive incrementally, and [Messages, parts and artifacts](/a2a/05-messages-parts-and-artifacts/) for Part and Artifact construction details.

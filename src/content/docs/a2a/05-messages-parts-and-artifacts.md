---
title: "A2A: Messages, parts and artifacts"
description: "Build and validate A2A v1.0 Messages, text, file and data Parts, and Artifacts with the Python SDK, including JSON round-trips and untrusted-input boundaries"
date: 2026-12-29
sidebar:
  order: 6
---

# A2A: Messages, parts and artifacts

> **Audience:** Anyone who has seen a basic A2A Message and wants to build text, file and structured-data Parts, return Artifacts and validate content arriving from remote agents.

Part of the [A2A Protocol course](/a2a/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output shown above it.

Every A2A interaction carries content in **Messages** and returns deliverables as **Artifacts**. Both are built from **Parts**, and in v1.0 the Python SDK models them as protobuf messages: a unified `Part` whose oneof holds exactly one of `text`, `raw`, `url` or `data`. This tutorial constructs messages with text, structured JSON and file parts, creates artifacts and artifact update events, round-trips them through JSON-compatible dicts, and adds an explicit validation boundary for content coming from untrusted peers. All scripts run offline with `a2a-sdk==1.4.1`; no model, API key, network connection or server is needed.

See the official [Core Concepts](https://a2a-protocol.org/latest/topics/key-concepts/) and the [Protocol Specification](https://a2a-protocol.org/latest/specification/) for the normative definitions of `Message`, `Part` and `Artifact`.

---

## Table of Contents

1. [Setup](#1-setup)
2. [Constructing messages and parts](#2-constructing-messages-and-parts)
3. [Structured data and file parts](#3-structured-data-and-file-parts)
4. [Artifacts and artifact updates](#4-artifacts-and-artifact-updates)
5. [Validation boundaries for untrusted content](#5-validation-boundaries-for-untrusted-content)
6. [What to take away](#6-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.10 or newer (`a2a-sdk` 1.4.1 declares `Requires-Python >=3.10`; the lessons were verified on Python 3.14.6)
- [uv](https://docs.astral.sh/uv/)
- No API key, model endpoint, or network access is needed. No script on this page calls a model, runs a server, or needs a `.env` file.

### Install dependencies

```bash
uv init a2a-messages-parts
cd a2a-messages-parts
uv add "a2a-sdk[all]"
```

The lessons were verified with `a2a-sdk==1.4.1`. Base dependencies include `protobuf` and `httpx`; the `[all]` extra adds optional pieces such as Starlette that later A2A lessons use.

### No `.env` file needed

No script on this page reads `LAB_LLM_*` or any other environment variable, so skip `.env` entirely. Later lessons that call a model use the shared configuration from the [course map](/a2a/00-course-map/).

:::caution
Never commit a real `.env` file or API key to git. The scripts on this page need neither.
:::

:::note
These lessons are deterministic and offline. Scripts construct `a2a.types` protobuf objects directly and use helpers from `a2a.helpers`; no server, client transport or network is involved. Focus snippets assume the imports and helpers shown in the matching full script. `new_message`, `new_text_message` and `new_artifact` generate random UUIDs for `message_id` or `artifact_id` when you do not pass one; scripts assert those fields exist but never print random values. Expected outputs show stdout only.
:::

---

## 2. Constructing messages and parts

A `Message` is one turn between a user and an agent. It has a `role` (`ROLE_USER` or `ROLE_AGENT`), a list of `parts`, a generated `message_id`, and optional `context_id` and `task_id` that tie it to a conversation or task. The `new_text_message` helper builds a one-text-part message and defaults to `ROLE_AGENT`, so pass `role=Role.ROLE_USER` explicitly for user turns. When you need fixed IDs for tests or fixtures, build `Message` yourself with `new_text_part`.

`01_message_parts.py` — focus on a user Message and an agent Message with text parts:

```python
user = new_text_message(
    "Book a table for two.", role=Role.ROLE_USER, context_id="ctx-demo"
)

agent = new_text_message(
    "What date and time?",
    role=Role.ROLE_AGENT,
    context_id="ctx-demo",
    task_id="task-demo",
)

assert user.role == Role.ROLE_USER
assert user.parts[0].WhichOneof("content") == "text"
assert get_message_text(agent) == "What date and time?"
```

Expected output (uv run 01_message_parts.py, no API key needed, deterministic, full script below):

```text
user role: ROLE_USER
user content kind: text
user text: Book a table for two.
agent role: ROLE_AGENT
agent text: What date and time?
agent task: task-demo
helper message ids assigned: True
explicit message: msg-1 ROLE_USER ctx-demo
```

What to notice:

- **A Message is role plus parts.** `Role.Name(...)` prints the enum label, and `user.parts[0].WhichOneof("content")` confirms that the Part holds `text` rather than another content variant.
- **Helpers fill in the plumbing.** `new_text_message` assigns a random UUID `message_id` and lets you set `context_id` and `task_id`; `new_text_message` defaults to `ROLE_AGENT`, so user turns must set `role=Role.ROLE_USER`.
- **You can construct explicit fixtures.** Setting `message_id="msg-1"` on a manually built `Message` makes inputs stable for tests; production code can let the SDK generate IDs.
- **Extraction goes through `get_message_text`.** It joins all text Parts and ignores non-text Parts, so it is the safe way to read a message's text.
- The focus snippet assumes `new_text_message`, `get_message_text` and `Role` are imported as in the full script.

<details>
<summary>Full runnable script: <code>01_message_parts.py</code></summary>

```python
from a2a.helpers import get_message_text, new_message, new_text_message, new_text_part
from a2a.types import Message, Role

# Helpers assign message_id and let you set role, context_id and task_id.
user = new_text_message(
    "Book a table for two.", role=Role.ROLE_USER, context_id="ctx-demo"
)
agent = new_text_message(
    "What date and time?",
    role=Role.ROLE_AGENT,
    context_id="ctx-demo",
    task_id="task-demo",
)

assert user.role == Role.ROLE_USER
assert agent.role == Role.ROLE_AGENT
assert user.parts[0].WhichOneof("content") == "text"
assert get_message_text(user) == "Book a table for two."
assert user.message_id and agent.message_id

# You can also build a Message explicitly when you need fixed IDs.
explicit = Message(
    message_id="msg-1",
    role=Role.ROLE_USER,
    context_id="ctx-demo",
    parts=[new_text_part("One more question.")],
)
assert explicit.parts[0].text == "One more question."

print("user role:", Role.Name(user.role))
print("user content kind:", user.parts[0].WhichOneof("content"))
print("user text:", get_message_text(user))
print("agent role:", Role.Name(agent.role))
print("agent text:", get_message_text(agent))
print("agent task:", agent.task_id)
print("helper message ids assigned:", bool(user.message_id and agent.message_id))
print(
    "explicit message:",
    explicit.message_id,
    Role.Name(explicit.role),
    explicit.context_id,
)
```

</details>

---

## 3. Structured data and file parts

A single `Part` can carry text, an inline byte payload (`raw`), a URL reference (`url`), or a JSON value (`data`). File parts pair the content with a `media_type` and optional `filename`. The helpers in `a2a.helpers` create each variant, and `get_data_parts`, `get_url_parts` and `get_raw_parts` extract only matching parts.

`02_data_and_file_parts.py` — focus on data, URL and inline-bytes Parts in one Message:

```python
msg = new_message(
    parts=[
        new_data_part({"city": "Oslo", "days": 2}, media_type="application/json"),
        new_url_part(
            "https://example.com/menu.pdf",
            media_type="application/pdf",
            filename="menu.pdf",
        ),
        new_raw_part(b"hello file", media_type="text/plain", filename="note.txt"),
    ],
    role=Role.ROLE_USER,
    context_id="ctx-demo",
)
```

Expected output (uv run 02_data_and_file_parts.py, no API key needed, deterministic, full script below):

```text
parts: 3
part kinds: ['data', 'url', 'raw']
media types: ['application/json', 'application/pdf', 'text/plain']
data city: Oslo
data days: 2.0 (int 2 became a float)
url: https://example.com/menu.pdf
raw bytes: 10
round-trip equal: True
```

What to notice:

- **One Part type, four content variants.** The `WhichOneof("content")` result (`data`, `url`, `raw`) is how you dispatch on a Part without guessing which field is populated.
- **File parts come in two shapes.** `url` points at external content, while `raw` carries bytes inline; both use `media_type` and `filename`. This script reads and writes no files, so nothing leaks to the filesystem.
- **Protobuf `Value` turns whole numbers into floats.** The data Part stored `days: 2`, but `get_data_parts` returns `2.0` because `google.protobuf.Value` stores every number as a double. Narrow floats when your schema expects an integer.
- **JSON round-trips are lossless for the object.** `MessageToDict` then `ParseDict` into a fresh `Message` compares equal; inline bytes appear as base64 in the JSON-compatible dict and come back as `bytes` in Python.
- `media_type` and `filename` are descriptive strings on the Part: the SDK does not fetch a `url` or validate that MIME types are truthful, so treat them as untrusted input at your boundary.

<details>
<summary>Full runnable script: <code>02_data_and_file_parts.py</code></summary>

```python
from google.protobuf import json_format

from a2a.helpers import (
    get_data_parts,
    get_raw_parts,
    get_url_parts,
    new_data_part,
    new_message,
    new_raw_part,
    new_url_part,
)
from a2a.types import Message, Role

msg = new_message(
    parts=[
        new_data_part({"city": "Oslo", "days": 2}, media_type="application/json"),
        new_url_part(
            "https://example.com/menu.pdf",
            media_type="application/pdf",
            filename="menu.pdf",
        ),
        new_raw_part(b"hello file", media_type="text/plain", filename="note.txt"),
    ],
    role=Role.ROLE_USER,
    context_id="ctx-demo",
)
msg.message_id = "msg-files"

assert [p.WhichOneof("content") for p in msg.parts] == ["data", "url", "raw"]
assert msg.parts[1].media_type == "application/pdf"
assert get_raw_parts(msg.parts) == [b"hello file"]

# Serialize to JSON-compatible dicts, then parse back into a fresh Message.
payload = json_format.MessageToDict(msg)
copy = Message()
json_format.ParseDict(payload, copy)
assert copy == msg

data = get_data_parts(copy.parts)[0]
assert data["city"] == "Oslo"
assert data["days"] == 2.0 and isinstance(data["days"], float)
assert get_url_parts(copy.parts) == ["https://example.com/menu.pdf"]
assert get_raw_parts(copy.parts) == [b"hello file"]

print("parts:", len(msg.parts))
print("part kinds:", [p.WhichOneof("content") for p in msg.parts])
print("media types:", [p.media_type for p in msg.parts])
print("data city:", data["city"])
print("data days:", data["days"], "(int 2 became a float)")
print("url:", get_url_parts(copy.parts)[0])
print("raw bytes:", len(get_raw_parts(copy.parts)[0]))
print("round-trip equal:", copy == msg)
```

</details>

---

## 4. Artifacts and artifact updates

An `Artifact` is a deliverable produced during a task: it has an `artifact_id`, a human-readable `name`, an optional `description`, and its own list of `parts`. Messages carry conversation turns; artifacts carry results. Artifacts are identified by ID so that updates and refinements can point at the same logical output while streaming incremental chunks.

`03_artifacts.py` — focus on constructing a named Artifact with text and data Parts:

```python
artifact = new_artifact(
    parts=[
        new_text_part("Day 1: museums"),
        new_data_part({"budget": 400}, media_type="application/json"),
    ],
    name="trip-plan",
    description="Draft itinerary",
    artifact_id="art-1",
)

assert artifact.artifact_id == "art-1"
assert [p.WhichOneof("content") for p in artifact.parts] == ["text", "data"]
assert get_artifact_text(artifact) == "Day 1: museums"
```

Expected output (uv run 03_artifacts.py, no API key needed, deterministic, full script below):

```text
artifact: art-1 trip-plan
parts: ['text', 'data']
description: Draft itinerary
text: Day 1: museums
round-trip equal: True
update for: task-1 -> art-1 append= True last_chunk= True
update text: Day 2: fjord
```

What to notice:

- **Artifacts are first-class deliverable objects.** `artifact_id` identifies the output, `name` lets clients recognize refined versions of the same output, and `parts` can mix text, data and file content just like a Message.
- **Pass an ID when you need a stable reference.** `new_artifact` generates a UUID `artifact_id` if you omit it; the script passes `"art-1"` so the update event can reference the same artifact deterministically.
- **Text extraction skips non-text Parts.** `get_artifact_text` returns only the text Part (`"Day 1: museums"`) and ignores the JSON data Part; use `get_data_parts(artifact.parts)` when you want the structured payload.
- **Artifacts survive a JSON round-trip.** `MessageToDict` and `ParseDict` produce an equal `Artifact`, which is what travels over JSON-RPC bindings.
- **Updates target the same `artifact_id`.** `TaskArtifactUpdateEvent` references a task, context and artifact, with `append` and `last_chunk` flags describing how the chunk fits the existing artifact. Streaming transports deliver these events as they happen; see [Streaming and push notifications](/a2a/07-streaming-and-push-notifications/).

<details>
<summary>Full runnable script: <code>03_artifacts.py</code></summary>

```python
from google.protobuf import json_format

from a2a.helpers import (
    get_artifact_text,
    new_artifact,
    new_data_part,
    new_text_artifact_update_event,
    new_text_part,
)
from a2a.types import Artifact

artifact = new_artifact(
    parts=[
        new_text_part("Day 1: museums"),
        new_data_part({"budget": 400}, media_type="application/json"),
    ],
    name="trip-plan",
    description="Draft itinerary",
    artifact_id="art-1",
)

assert artifact.artifact_id == "art-1"
assert artifact.name == "trip-plan"
assert [p.WhichOneof("content") for p in artifact.parts] == ["text", "data"]
assert get_artifact_text(artifact) == "Day 1: museums"

# Artifacts are protobuf messages and survive a JSON round-trip unchanged.
copy = Artifact()
json_format.ParseDict(json_format.MessageToDict(artifact), copy)
assert copy == artifact

# A later update can target the same artifact_id and append a chunk.
event = new_text_artifact_update_event(
    task_id="task-1",
    context_id="ctx-demo",
    name="trip-plan",
    text="Day 2: fjord",
    append=True,
    last_chunk=True,
    artifact_id=artifact.artifact_id,
)
assert event.artifact.artifact_id == artifact.artifact_id
assert event.append is True and event.last_chunk is True
assert get_artifact_text(event.artifact) == "Day 2: fjord"

print("artifact:", artifact.artifact_id, artifact.name)
print("parts:", [p.WhichOneof("content") for p in artifact.parts])
print("description:", artifact.description)
print("text:", get_artifact_text(artifact))
print("round-trip equal:", copy == artifact)
print(
    "update for:",
    event.task_id,
    "->",
    event.artifact.artifact_id,
    "append=",
    event.append,
    "last_chunk=",
    event.last_chunk,
)
print("update text:", get_artifact_text(event.artifact))
```

</details>

---

## 5. Validation boundaries for untrusted content

Remote agents and their users are untrusted input. A `Part` must contain exactly one content field, but the protobuf constructor does not enforce all of your business rules: if you pass two oneof fields at once it silently keeps the last one instead of raising. The SDK does validate some message-level invariants (`new_task_from_user_message` rejects non-user messages, empty part lists and empty text), so validate content explicitly before acting on URLs, media types, text or data.

`04_validate_parts.py` — focus on the `validate_part` guard applied to every incoming Part:

```python
def validate_part(part: Part) -> str:
    kind = part.WhichOneof("content")
    if kind not in {"text", "raw", "url", "data"}:
        raise ValueError("part must have exactly one content field")
    if kind == "text" and not part.text.strip():
        raise ValueError("text part cannot be empty")
    if kind == "url" and not part.url.startswith("https://"):
        raise ValueError("url part must use https")
    if kind != "text" and not MEDIA_TYPE.match(part.media_type):
        raise ValueError(f"{kind} part needs a valid media_type")
    return kind
```

Expected output (uv run 04_validate_parts.py, no API key needed, deterministic, full script below):

```text
mixed Part keeps: raw
empty text: rejected -> text part cannot be empty
empty part: rejected -> part must have exactly one content field
unsafe url: rejected -> url part must use https
missing media type: rejected -> data part needs a valid media_type
agent role: rejected -> Message must be from a user
SDK empty text: rejected -> Message.text cannot be empty
valid message: Check https://example.com/menu.pdf
```

What to notice:

- **Do not rely on constructors for security checks.** `Part(text="hello", raw=b"bytes")` raises nothing and keeps only `raw`; a validator that checks `WhichOneof("content")` is what makes the accepted shape explicit.
- **Reject missing and empty content.** `Part()` has no content field and a whitespace-only text Part is useless; both are refused with stable `ValueError` messages.
- **Constrain URL schemes and media types.** Only `https://` URLs pass, and non-text Parts must declare a plausible `type/subtype` media type. This script never dereferences URLs, and a real agent should also apply host allowlists, timeouts and authentication before fetching any URL from a Part.
- **The SDK enforces message-level rules too.** `new_task_from_user_message` rejects an agent-role message (`Message must be from a user`) and empty text (`Message.text cannot be empty`); your validator adds the content-policy layer on top.
- The focus snippet assumes the `re` import and the `MEDIA_TYPE` regex defined in the full script.

<details>
<summary>Full runnable script: <code>04_validate_parts.py</code></summary>

```python
import re

from a2a.helpers import (
    get_message_text,
    new_data_part,
    new_message,
    new_task_from_user_message,
    new_text_message,
)
from a2a.types import Part, Role

MEDIA_TYPE = re.compile(r"^[a-z]+/[a-z0-9.+-]+$")


def validate_part(part: Part) -> str:
    kind = part.WhichOneof("content")
    if kind not in {"text", "raw", "url", "data"}:
        raise ValueError("part must have exactly one content field")
    if kind == "text" and not part.text.strip():
        raise ValueError("text part cannot be empty")
    if kind == "url" and not part.url.startswith("https://"):
        raise ValueError("url part must use https")
    if kind != "text" and not MEDIA_TYPE.match(part.media_type):
        raise ValueError(f"{kind} part needs a valid media_type")
    return kind


def reject(label, fn) -> None:
    try:
        fn()
    except ValueError as exc:
        print(f"{label}: rejected -> {exc}")
    else:
        raise AssertionError(f"{label} should have been rejected")


# The protobuf constructor keeps only the last oneof field; it does not error.
mixed = Part(text="hello", raw=b"bytes")
print("mixed Part keeps:", mixed.WhichOneof("content"))
assert mixed.WhichOneof("content") == "raw"

reject("empty text", lambda: validate_part(new_text_message("   ", role=Role.ROLE_USER).parts[0]))
reject("empty part", lambda: validate_part(Part()))
reject("unsafe url", lambda: validate_part(Part(url="file:///etc/passwd", media_type="text/plain")))
reject("missing media type", lambda: validate_part(new_data_part({"ok": True})))
reject("agent role", lambda: new_task_from_user_message(new_text_message("hi")))
reject("SDK empty text", lambda: new_task_from_user_message(new_text_message("", role=Role.ROLE_USER)))

good = new_message(
    [Part(text="Check https://example.com/menu.pdf")], role=Role.ROLE_USER
)
for part in good.parts:
    validate_part(part)
print("valid message:", get_message_text(good))
```

</details>

---

## 6. What to take away

- **Messages are roles plus Parts.** `new_text_message` / `new_message` with `new_text_part` cover text turns; explicit `Message(...)` is handy for deterministic fixtures.
- **A v1.0 `Part` is one unified type with a oneof.** Check `WhichOneof("content")` to distinguish `text`, `raw`, `url` and `data`; file Parts carry `media_type` and optional `filename`.
- **Structured data lives in protobuf `Value`.** Whole numbers come back as floats, and JSON round-trips through `MessageToDict` / `ParseDict` are lossless for the object.
- **Artifacts are named, ID'd deliverables.** Build them with `new_artifact`, extract text with `get_artifact_text`, and reference the same `artifact_id` in `TaskArtifactUpdateEvent` chunks with `append` / `last_chunk`.
- **Validate untrusted content yourself.** Constructors do not reject every malformed Part; enforce content kind, non-empty text, URL scheme and media type before using remote data.
- **Continue with** [Your first A2A server](/a2a/03-first-a2a-server/) to see executors emit these artifacts in a real request flow, and [Task lifecycle and multi-turn](/a2a/06-task-lifecycle-and-multiturn/) to continue conversations, resume tasks and refine artifacts across turns.

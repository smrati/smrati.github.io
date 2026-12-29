---
title: "LangGraph: Advanced human-in-the-loop"
description: "Approval gates inside tools, edit-and-approve payloads, multi-stage reviews, and the replay caveat that matters in real approval workflows"
date: 2026-12-29
sidebar:
  order: 14
---

# LangGraph: Advanced human-in-the-loop

> **Audience:** Anyone who has paused a graph once with `interrupt()` and now needs an approval workflow they can put in front of real users.

Part of the [LangGraph course](/langgraph/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output shown above it.

[The persistence and HITL lesson](/langgraph/16-persistence-and-hitl/) showed the basic pause: `interrupt()` in a node, resume with `Command(resume=True)`. Real approval workflows need more than that. The gate has to sit on the dangerous action itself, reviewers need to edit proposed arguments rather than just approve or reject, some changes need two sign-offs, and resuming has a replay behaviour you have to design around. Every script below is deterministic and offline: no model calls, no API key, and `InMemorySaver` keeps checkpoints in memory while the script runs. In production you swap in a database-backed checkpointer - the graph code does not change.

---

## Table of Contents

1. [Setup](#1-setup)
2. [Approval-gated tools](#2-approval-gated-tools)
3. [Edit and approve](#3-edit-and-approve)
4. [Two-stage review](#4-two-stage-review)
5. [Resuming replays the node](#5-resuming-replays-the-node)
6. [What to take away](#6-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.10 or newer
- [uv](https://docs.astral.sh/uv/) (or pip/venv — the imports are the same)
- **No API key or model endpoint is needed.** All four lessons run local graphs with mock tools and mock state.

### Install dependencies

```bash
uv init langgraph-hitl-demo
cd langgraph-hitl-demo
uv add langgraph
```

`InMemorySaver`, `Command`, `interrupt` and `ToolNode` ship with `langgraph`. `@tool` comes from `langchain_core.tools`, which `langgraph` installs as a dependency.

:::caution
No `.env` file is needed for these lessons. If you extend an example to call a model, keep credentials in `.env` and never commit that file. Do not commit checkpoint databases either - they contain the full graph state, including approval payloads.
:::

:::note
`InMemorySaver` is for demos and tests: the checkpoints disappear when the process exits. Production graphs use a database-backed checkpointer (for example `SqliteSaver` or a Postgres saver, compiled with `builder.compile(checkpointer=checkpointer)` exactly as in [the persistence lesson](/langgraph/16-persistence-and-hitl/)). Expected outputs below were captured from actual runs of the full scripts. Interrupt metadata contains a generated id that varies between runs, so the scripts print only the stable payload value, `next` node and tool messages. Focus snippets assume imports and helpers defined in the full script in the same section.
:::

---

## 2. Approval-gated tools

The safest place for an approval gate is inside the tool that performs the dangerous action, not in a prompt or an earlier node. If the gate lives in the tool, every path that calls the tool has to pass through it.

`01_tool_approval.py` — focus on `interrupt()` inside the tool, before the action runs (assumes imports and `ToolNode` wiring from the full script):

```python
@tool
def delete_file(path: str) -> str:
    """Delete a file after a human approves the action."""
    decision = interrupt({"action": "delete_file", "path": path})
    if decision == "approve":
        return f"Deleted {path}"
    return f"Rejected: {path} was not deleted"
```

Expected output (`uv run 01_tool_approval.py`, no API key needed, deterministic; interrupt id metadata is not printed, full script below):

```text
approve payload: {'action': 'delete_file', 'path': 'prod.db'}
approve next: ('tools',)
approve tool message: Deleted prod.db
reject payload: {'action': 'delete_file', 'path': 'prod.db'}
reject next: ('tools',)
reject tool message: Rejected: prod.db was not deleted
```

What to notice:

- **The gate is attached to the action.** `interrupt()` runs before any delete would happen, and the tool's own code decides what an approval or rejection returns. No caller can skip it by forgetting to add an edge.
- **`ToolNode` pauses like any other node.** `next` is `('tools',)` and the payload arrives under `__interrupt__`; the tool call has not finished. On resume, `interrupt()` returns the resume value, the tool returns a string, and `ToolNode` wraps it in a `ToolMessage` whose `tool_call_id` matches the AI message's call.
- **The resume value is plain data.** Here it is the string `"approve"` or `"reject"`. Both paths produce a normal `ToolMessage`; how the rest of your graph treats a rejection (retry, explain, stop) is up to your nodes.
- **There is no model in this graph.** The AI message with `tool_calls` is constructed by hand and the graph goes `START -> tools -> END`, so the gate itself is the only thing being demonstrated. Inside a full agent this is the same `ToolNode` sitting between the chat node and its tools - see [tools in graphs](/langgraph/21-tools-in-graphs/).

<details>
<summary>Full runnable script: <code>01_tool_approval.py</code></summary>

```python
from typing import Annotated, TypedDict

from langchain_core.messages import AIMessage, AnyMessage, ToolMessage
from langchain_core.tools import tool
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.graph import END, START, StateGraph
from langgraph.graph.message import add_messages
from langgraph.prebuilt import ToolNode
from langgraph.types import Command, interrupt


class State(TypedDict):
    messages: Annotated[list[AnyMessage], add_messages]


@tool
def delete_file(path: str) -> str:
    """Delete a file after a human approves the action."""
    decision = interrupt({"action": "delete_file", "path": path})
    if decision == "approve":
        return f"Deleted {path}"
    return f"Rejected: {path} was not deleted"


def call_delete(path: str) -> AIMessage:
    return AIMessage(
        content="",
        tool_calls=[{"name": "delete_file", "args": {"path": path}, "id": "call_1"}],
    )


builder = StateGraph(State)
builder.add_node("tools", ToolNode([delete_file]))
builder.add_edge(START, "tools")
builder.add_edge("tools", END)
graph = builder.compile(checkpointer=InMemorySaver())


def run(thread_id: str, decision: str) -> ToolMessage:
    config = {"configurable": {"thread_id": thread_id}}
    paused = graph.invoke({"messages": [call_delete("prod.db")]}, config)
    print(thread_id, "payload:", paused["__interrupt__"][0].value)
    print(thread_id, "next:", graph.get_state(config).next)
    assert graph.get_state(config).next == ("tools",)
    resumed = graph.invoke(Command(resume=decision), config)
    reply = resumed["messages"][-1]
    assert isinstance(reply, ToolMessage)
    print(thread_id, "tool message:", reply.content)
    return reply


approved = run("approve", "approve")
rejected = run("reject", "reject")
assert approved.content == "Deleted prod.db"
assert rejected.content == "Rejected: prod.db was not deleted"
assert graph.get_state({"configurable": {"thread_id": "approve"}}).next == ()
```

</details>

---

## 3. Edit and approve

Sometimes the reviewer does not want to reject an action - they want to change it. Instead of sending a boolean, the interrupt carries the **proposed arguments** and the resume value is the **edited arguments**.

`02_edit_and_approve.py` — focus on sending proposed arguments out through `interrupt()` and using the edited arguments on the way back (assumes imports and `ToolNode` wiring from the full script):

```python
@tool
def send_email(to: str, subject: str) -> str:
    """Send an email after a human reviews the proposed message."""
    proposal = {"to": to, "subject": subject}
    edited = interrupt({"tool": "send_email", "proposed": proposal})
    return f"Sent to {edited['to']}: {edited['subject']}"
```

Expected output (`uv run 02_edit_and_approve.py`, no API key needed, deterministic, full script below):

```text
proposed: {'to': 'team@example.com', 'subject': 'Draft subject'}
tool message: Sent to reviewer@example.com: Edited subject
original call args: {'to': 'team@example.com', 'subject': 'Draft subject'}
```

What to notice:

- **The payload is a proposal, not a decision.** `{"tool": "send_email", "proposed": {...}}` is everything a UI needs to render an editable form: which action, and the arguments that would be used if the human does nothing.
- **The resume value is the final arguments.** The tool reads `edited["to"]` and `edited["subject"]` and ignores its original parameters after the interrupt, so the output reflects the edit: `reviewer@example.com` and `Edited subject`.
- **The transcript still shows what was proposed.** The original AI message's `tool_calls[0]["args"]` is unchanged (`team@example.com`); the edit was a new value supplied at resume time, not a mutation of the request.
- **Validate after `interrupt()` returns.** The resume payload is user input: check allow-lists, recipients and ranges in code before acting on it. The snippet is short enough to read; a real `send_email` would not be.
- **Resuming with the proposal itself approves it unchanged.** The tool takes whatever dict arrives, so the approval UI can offer "approve as proposed" by echoing `proposed` back.

<details>
<summary>Full runnable script: <code>02_edit_and_approve.py</code></summary>

```python
from typing import Annotated, TypedDict

from langchain_core.messages import AIMessage, AnyMessage, ToolMessage
from langchain_core.tools import tool
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.graph import END, START, StateGraph
from langgraph.graph.message import add_messages
from langgraph.prebuilt import ToolNode
from langgraph.types import Command, interrupt


class State(TypedDict):
    messages: Annotated[list[AnyMessage], add_messages]


@tool
def send_email(to: str, subject: str) -> str:
    """Send an email after a human reviews the proposed message."""
    proposal = {"to": to, "subject": subject}
    edited = interrupt({"tool": "send_email", "proposed": proposal})
    return f"Sent to {edited['to']}: {edited['subject']}"


ai = AIMessage(
    content="",
    tool_calls=[
        {
            "name": "send_email",
            "args": {"to": "team@example.com", "subject": "Draft subject"},
            "id": "call_1",
        }
    ],
)
builder = StateGraph(State)
builder.add_node("tools", ToolNode([send_email]))
builder.add_edge(START, "tools")
builder.add_edge("tools", END)
graph = builder.compile(checkpointer=InMemorySaver())
config = {"configurable": {"thread_id": "edit-1"}}

paused = graph.invoke({"messages": [ai]}, config)
payload = paused["__interrupt__"][0].value
print("proposed:", payload["proposed"])
assert payload == {
    "tool": "send_email",
    "proposed": {"to": "team@example.com", "subject": "Draft subject"},
}

edited = {"to": "reviewer@example.com", "subject": "Edited subject"}
resumed = graph.invoke(Command(resume=edited), config)
reply = resumed["messages"][-1]
print("tool message:", reply.content)
assert isinstance(reply, ToolMessage)
assert reply.content == "Sent to reviewer@example.com: Edited subject"
assert resumed["messages"][-2].tool_calls[0]["args"]["to"] == "team@example.com"
print("original call args:", resumed["messages"][-2].tool_calls[0]["args"])
```

</details>

---

## 4. Two-stage review

A change that needs a manager and then a security review is two pauses in one thread. Resuming the first pause runs the first review node to completion and stops at the second; the checkpoint remembers everything the first stage wrote.

`03_two_stage_review.py` — focus on two separate nodes, each with its own `interrupt()` (assumes `State` and `Command` from the full script):

```python
def manager_review(state: State) -> dict:
    decision = interrupt({"stage": "manager", "request": state["request"]})
    return {"manager_ok": decision == "approve"}

def security_review(state: State) -> dict:
    payload = {"stage": "security", "request": state["request"], "manager_ok": state["manager_ok"]}
    decision = interrupt(payload)
    return {"security_ok": decision == "approve"}
```

Expected output (`uv run 03_two_stage_review.py`, no API key needed, deterministic, full script below):

```text
stage 1 payload: {'stage': 'manager', 'request': 'deploy billing v2'}
waiting at: ('manager_review',)
stage 2 payload: {'stage': 'security', 'request': 'deploy billing v2', 'manager_ok': True}
waiting at: ('security_review',) | manager_ok: True
result: Deployed deploy billing v2
next: ()
```

What to notice:

- **Each stage is its own node and its own pause.** The first `invoke` stops at `manager_review`, the second stops at `security_review`, and the third finishes. `graph.get_state(config).next` names the node that is waiting each time: `('manager_review',)`, then `('security_review',)`, then `()`.
- **The second stage can see the first stage's decision.** When the graph pauses at `security_review`, `values["manager_ok"]` is already `True` and the payload includes it. That is how a later reviewer gets context without re-asking.
- **One `Command(resume=...)` per pause.** Each resume answers only the interrupt the thread is currently waiting on. Rejecting `"deploy billing v2"` at stage two would return `next == ()` too, but the `deploy` node checks both flags and would write `Blocked deploy billing v2` - the chain does not silently approve.
- **Two nodes, not two interrupts in one node, is the cleaner shape for real reviews.** Each stage gets its own retry, timeout and checkpoint; a loop over line items works the same way, with an index in state and one interrupt per item.

<details>
<summary>Full runnable script: <code>03_two_stage_review.py</code></summary>

```python
from typing import TypedDict

from langgraph.checkpoint.memory import InMemorySaver
from langgraph.graph import END, START, StateGraph
from langgraph.types import Command, interrupt


class State(TypedDict):
    request: str
    manager_ok: bool
    security_ok: bool
    result: str


def manager_review(state: State) -> dict:
    decision = interrupt({"stage": "manager", "request": state["request"]})
    return {"manager_ok": decision == "approve"}


def security_review(state: State) -> dict:
    payload = {"stage": "security", "request": state["request"], "manager_ok": state["manager_ok"]}
    decision = interrupt(payload)
    return {"security_ok": decision == "approve"}


def deploy(state: State) -> dict:
    if state["manager_ok"] and state["security_ok"]:
        return {"result": f"Deployed {state['request']}"}
    return {"result": f"Blocked {state['request']}"}


builder = StateGraph(State)
builder.add_node("manager_review", manager_review)
builder.add_node("security_review", security_review)
builder.add_node("deploy", deploy)
builder.add_edge(START, "manager_review")
builder.add_edge("manager_review", "security_review")
builder.add_edge("security_review", "deploy")
builder.add_edge("deploy", END)
graph = builder.compile(checkpointer=InMemorySaver())
config = {"configurable": {"thread_id": "deploy-1"}}
initial = {"request": "deploy billing v2", "manager_ok": False, "security_ok": False, "result": ""}

paused = graph.invoke(initial, config)
print("stage 1 payload:", paused["__interrupt__"][0].value)
print("waiting at:", graph.get_state(config).next)
assert graph.get_state(config).next == ("manager_review",)

paused = graph.invoke(Command(resume="approve"), config)
print("stage 2 payload:", paused["__interrupt__"][0].value)
print("waiting at:", graph.get_state(config).next, "| manager_ok:", graph.get_state(config).values["manager_ok"])
assert graph.get_state(config).next == ("security_review",)

final = graph.invoke(Command(resume="approve"), config)
print("result:", final["result"])
print("next:", graph.get_state(config).next)
assert final["result"] == "Deployed deploy billing v2"
assert graph.get_state(config).next == ()
```

</details>

---

## 5. Resuming replays the node

Resuming does not continue from the middle of a function like a coroutine. LangGraph **re-enters the paused node from its first line**, replays the code up to the `interrupt()` call, and makes that call return the saved resume value. It matters when the node has side effects before the interrupt.

`04_replay_caveat.py` — focus on where the side-effect `append` sits relative to `interrupt()` (assumes `events`, `State` and `graph` from the full script):

```python
def approve(state: State) -> dict:
    events.append("before interrupt")
    decision = interrupt({"request": state["request"]})
    events.append("after interrupt")
    return {"approved": decision == "approve"}
```

Expected output (`uv run 04_replay_caveat.py`, no API key needed, deterministic, full script below):

```text
paused at: ('approve',)
payload: {'request': 'deploy'}
events while paused: ['before interrupt']
result: Executed deploy
events after resume: ['before interrupt', 'before interrupt', 'after interrupt', 'execute']
```

What to notice:

- **`before interrupt` appears twice; `after interrupt` and `execute` appear once.** The first one is the initial run up to the pause. The second is the replay when you resume - the node starts again at `def approve`, appends again, reaches the same `interrupt()` call, and now gets `"approve"` instead of pausing.
- **Put real side effects after `interrupt()`.** A charge, an email or a delete placed before it runs again on every resume. In section 2 the delete is after the interrupt for exactly this reason.
- **The same replay happens inside tools run by `ToolNode`.** On resume the tool function is re-executed from its top until the interrupt call returns the saved value; only the remainder runs once. `execute`, the downstream node, runs once because it is a separate step after the paused node completes.
- **When something must run before the interrupt, make it idempotent.** Use an idempotency key, an upsert, or a "have I already sent this?" check keyed by the thread and action. This is also why small demo side effects like `events` are a useful design probe: if a duplicate line looks wrong, the real version would be a duplicate email or refund.

<details>
<summary>Full runnable script: <code>04_replay_caveat.py</code></summary>

```python
from typing import TypedDict

from langgraph.checkpoint.memory import InMemorySaver
from langgraph.graph import END, START, StateGraph
from langgraph.types import Command, interrupt

events: list[str] = []


class State(TypedDict):
    request: str
    approved: bool
    result: str


def approve(state: State) -> dict:
    events.append("before interrupt")
    decision = interrupt({"request": state["request"]})
    events.append("after interrupt")
    return {"approved": decision == "approve"}


def execute(state: State) -> dict:
    events.append("execute")
    return {"result": f"Executed {state['request']}" if state["approved"] else "Skipped"}


builder = StateGraph(State)
builder.add_node("approve", approve)
builder.add_node("execute", execute)
builder.add_edge(START, "approve")
builder.add_edge("approve", "execute")
builder.add_edge("execute", END)
graph = builder.compile(checkpointer=InMemorySaver())
config = {"configurable": {"thread_id": "replay-1"}}

paused = graph.invoke({"request": "deploy", "approved": False, "result": ""}, config)
print("paused at:", graph.get_state(config).next)
print("payload:", paused["__interrupt__"][0].value)
print("events while paused:", events)
assert events == ["before interrupt"]

final = graph.invoke(Command(resume="approve"), config)
print("result:", final["result"])
print("events after resume:", events)
assert final["result"] == "Executed deploy"
assert events == ["before interrupt", "before interrupt", "after interrupt", "execute"]
assert events.count("execute") == 1
```

</details>

---

## 6. What to take away

- **Put the approval gate inside the tool or node that performs the action** - `interrupt()` before the side effect, not in an earlier prompt.
- **`interrupt()` sends a payload out and returns whatever you pass to `Command(resume=...)`** - a boolean, a decision string, or edited arguments for an edit-and-approve flow.
- **One `Command(resume=...)` answers one pause.** Chain stages as separate nodes (or loop with a counter) and read `graph.get_state(config).next` to see which node is waiting.
- **Resuming replays the node from the top.** Code before `interrupt()` runs again - move side effects after the interrupt or make them idempotent.
- **`InMemorySaver` is a demo checkpointer.** In production use a database-backed checkpointer and treat its contents as sensitive.
- **Validate human-supplied resume payloads** before acting on them.

Review [persistence and human-in-the-loop](/langgraph/16-persistence-and-hitl/) for checkpointers, threads and time travel, and [tools in graphs](/langgraph/21-tools-in-graphs/) for the `ToolNode` wiring these gates plug into.

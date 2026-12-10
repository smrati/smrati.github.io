---
title: "LangChain: Structured output"
description: The three ways to get a typed object back, which one works on an OpenAI-compatible endpoint, and why
date: 2026-12-02
sidebar:
  order: 7
---

# LangChain: Structured output

> **Audience:** Anyone who has wanted a model to return an object and got prose, JSON of the wrong shape, or an exception.

Part of the [LangChain course](/langchain/00-course-map/). Three scripts in `course/05_structured_output/`. **Every lesson below shows the whole script**, so you can copy one block into a file and run it - the command is printed above it.

This is the lesson where the provider's behaviour matters more than LangChain's, and where the right answer is "try it and see".

---

## Table of Contents

1. [The method that works](#1-the-method-that-works)
2. [The other two methods](#2-the-other-two-methods)
3. [When you have to parse it yourself](#3-when-you-have-to-parse-it-yourself)

---

## 1. The method that works

`with_structured_output` takes a schema and returns a Runnable that gives you an object.

The script - `course/05_structured_output/00_function_calling.py`:

```bash
uv run python course/05_structured_output/00_function_calling.py
```

```python
"""with_structured_output with method="function_calling" - the one that works.

    uv run python course/05_structured_output/00_function_calling.py
"""

from __future__ import annotations

from typing import Literal

from langchain_core.messages import AIMessage
from pydantic import BaseModel, Field

from _common import chat_model


class IncidentAnalysis(BaseModel):
    """What an incident analysis looks like."""

    category: Literal["network", "database", "application", "security", "infrastructure"]
    priority: Literal["P1", "P2", "P3", "P4"]
    affected_service: str
    summary: str = Field(description="One sentence describing the incident.")
    troubleshooting_steps: list[str]


def main() -> None:
    model = chat_model()

    # --- 1. bind the schema to the model ------------------------------------
    print("== 1. bind the schema to the model ==")
    structured = model.with_structured_output(
        IncidentAnalysis,
        method="function_calling",
    )
    print("  type ->", type(structured).__name__)

    # --- 2. ask for it -------------------------------------------------------
    print("\n== 2. ask for it ==")
    incident = (
        "Production database is unavailable.\n"
        "All application users are unable to access the system.\n"
        "The database server is not responding."
    )
    result = structured.invoke(incident)
    print("  type ->", type(result).__name__)
    print("  category          ->", result.category)
    print("  priority          ->", result.priority)
    print("  affected_service  ->", result.affected_service)
    print("  summary           ->", result.summary)
    print("  steps             ->", result.troubleshooting_steps)

    # --- 3. it is still a model call ----------------------------------------
    print("\n== 3. it is still a model call ==")
    plain = model.invoke(incident)
    print("  without the schema ->", type(plain).__name__)
    print("   ", plain.content[:120])
    print("  with the schema    ->", type(result).__name__)
    print("  The schema is not a filter you apply afterwards. The model")
    print("  is asked to fill it in, so the arguments come back structured.")
    print("  Note what the unguided model did: it invented a shape of its own.")

    # --- 4. the model still gets a chance to talk ----------------------------
    print("\n== 4. the model still gets a chance to talk ==")
    reply = model.bind_tools(
        [
            {
                "name": "record_incident",
                "description": "Record an incident analysis.",
                "parameters": IncidentAnalysis.model_json_schema(),
            }
        ]
    ).invoke(incident)
    print("  content    ->", repr(reply.content)[:100])
    print("  tool_calls ->", len(reply.tool_calls), "call(s)")
    call = reply.tool_calls[0]
    print("   name      ->", call["name"])
    print("   args keys ->", sorted(call["args"]))
    print("   summary   ->", call["args"]["summary"][:90])
    print("  function_calling keeps the text, and adds the arguments.")
    print("  That is why it is the most reliable of the three methods.")


if __name__ == "__main__":
    main()
```

```
== 1. bind the schema to the model ==
  type -> RunnableSequence

== 2. ask for it ==
  type -> IncidentAnalysis
  category          -> database
  priority          -> P1
  affected_service  -> Production Database (causing full outage of all application services)
  summary           -> The production database server stopped responding to queries, causing a complete system outage for all application users.
  steps             -> ['IMMEDIATE: Confirm the blast radius and declare the P1 outage — notify the incident commander, on-call DBA, and engineering stakeholders; post a status page update acknowledging the full user impact.', 'Verify the actual failure mode: check DB process health (e.g. `systemctl status postgresql` / `mysqld` / `mongod`), and confirm the service is running, crashed, or is hung.', "Check host-level resources for the classic causes: disk full (`df -h`, `df -i` for inode exhaustion), memory pressure/OOM kills (`free -h`, `dmesg -T | grep -i -E 'oom|killed'`), and CPU saturation (`uptime`, `top`).", 'Inspect database error logs for the root cause (e.g. `/var/log/postgresql/*.log`, `journalctl -u postgresql --since "30 min ago"`, `/var/log/mysql/error.log`) — look for PANIC/FATAL, recovery messages, out-of-disk errors, or corruption warnings.', 'Verify network path and listening sockets from both the app tier and the DB host (`ss -tlnp`, `nc -vz db-host 5432`, `psql -h db-host -U ...`) to rule out firewall/security-group/load-balancer changes or a network partition.', 'If the process is alive but unresponsive, check for blocked queries, lock contention, and connection-pool exhaustion (`pg_stat_activity` for long-running/inactive transactions, lock waits, and `max_connections` saturation).', 'Review recent changes: application deployments, DB config edits, schema migrations, or infrastructure changes in the last 1-2 hours; roll back the most recent change if implicated.', 'Check storage and I/O health underneath the database (RAID/controller status, `iostat -x 1`, cloud volume health) to rule out failing disks or degraded I/O.', 'Recover the service: attempt a graceful restart of the database process (after confirming a crash-consistent state and no in-flight critical writes); if the host itself is unresponsive, escalate for a power-cycle or failover to a healthy node/zone.', 'If a replica/standby exists, fail over to it to restore service quickly, then rebuild or resync the failed primary afterwards.', 'Confirm recovery end-to-end: application connectivity, authentication, and a critical read/write path (e.g. login and transaction test), and monitor error rates and query latency for 15-30 minutes before declaring resolution.', 'Validate data integrity post-recovery (check for incomplete transactions, replication lag, and sequence/constraint issues) and confirm the latest backup/PITR point is available as a fallback.', 'Prepare the RCA: capture logs, metrics, and timelines before any remediation changes are overwritten; schedule a blameless postmortem with root cause, detection gaps, and preventive actions (alerting, capacity limits, failover testing, runbooks).']

== 3. it is still a model call ==
  without the schema -> AIMessage
    {"isNewTopic":true,"title":"Production Database Outage"}
  with the schema    -> IncidentAnalysis
  The schema is not a filter you apply afterwards. The model
  is asked to fill it in, so the arguments come back structured.
  Note what the unguided model did: it invented a shape of its own.

== 4. the model still gets a chance to talk ==
  content    -> "I'll record this as a P1 incident — a complete production outage affecting all application users."
  tool_calls -> 1 call(s)
   name      -> record_incident
   args keys -> ['affected_service', 'category', 'priority', 'summary', 'troubleshooting_steps']
   summary   -> Production database server stopped responding, causing a complete application outage with 
  function_calling keeps the text, and adds the arguments.
  That is why it is the most reliable of the three methods.
```

The schema is not a filter you apply afterwards. The model is asked to fill it in, and the arguments come back structured.

### What the model did without the schema

This is the interesting part. The same incident, the same model, no schema - and it invented a shape of its own. A severity and some prose. Give it a schema and it fills in yours.

### function_calling keeps the text too

The model still talks, and the structured arguments come alongside. That is why this is the most reliable of the three methods: it uses the tool-calling machinery that every provider already has.

---

## 2. The other two methods

The script - `course/05_structured_output/01_json_mode.py`:

```bash
uv run python course/05_structured_output/01_json_mode.py
```

```python
"""The three structured-output methods, and which ones this endpoint supports.

Run this to see the failures for yourself - they are the point of the lesson.

    uv run python course/05_structured_output/01_json_mode.py
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel

from _common import chat_model


class IncidentAnalysis(BaseModel):
    """What an incident analysis looks like."""

    category: Literal["network", "database", "application", "security", "infrastructure"]
    priority: Literal["P1", "P2", "P3", "P4"]
    affected_service: str
    summary: str
    troubleshooting_steps: list[str]


INCIDENT = (
    "Production database is unavailable.\n"
    "All application users are unable to access the system.\n"
    "The database server is not responding."
)


def main() -> None:
    model = chat_model()

    # --- 1. method="function_calling" ---------------------------------------
    print("== 1. method='function_calling' ==")
    try:
        result = model.with_structured_output(
            IncidentAnalysis, method="function_calling"
        ).invoke(INCIDENT)
        print("  ok ->", type(result).__name__)
        print("     category:", result.category)
    except Exception as error:
        print("  FAILED ->", type(error).__name__, str(error)[:200])

    # --- 2. method="json_mode" ----------------------------------------------
    print("\n== 2. method='json_mode' ==")
    print("  json_mode asks the endpoint for a JSON object. It does not")
    print("  tell the model which keys to produce - only the shape.")
    try:
        result = model.with_structured_output(
            IncidentAnalysis, method="json_mode"
        ).invoke(INCIDENT)
        print("  ok ->", type(result).__name__)
        print("     ", result)
    except Exception as error:
        print("  FAILED ->", type(error).__name__)
        print("     ", str(error).splitlines()[0][:220])
        print("     The endpoint did honour response_format - the reply was")
        print("     valid JSON. It was just the WRONG JSON: the model")
        print("     invented its own keys instead of the ones you asked for.")
        print("     json_mode guarantees JSON. It does not guarantee your schema.")

    # --- 3. method="json_schema" --------------------------------------------
    print("\n== 3. method='json_schema' ==")
    print("  json_schema sends the whole schema to the endpoint. This")
    print("  endpoint ignores it.")
    try:
        result = model.with_structured_output(
            IncidentAnalysis, method="json_schema"
        ).invoke(INCIDENT)
        print("  ok ->", type(result).__name__)
        print("     ", result)
    except Exception as error:
        print("  FAILED ->", type(error).__name__)
        print("     ", str(error).splitlines()[0][:200])

    # --- 4. what to do about it ---------------------------------------------
    print("\n== 4. what to do about it ==")
    print("  method='function_calling' is the one that works here.")
    print("  It is also the one that works on most providers, because it")
    print("  uses the tool-calling machinery every provider already has.")
    print("  Pin it explicitly rather than relying on the default.")


if __name__ == "__main__":
    main()
```

```
== 1. method='function_calling' ==
  ok -> IncidentAnalysis
     category: database

== 2. method='json_mode' ==
  json_mode asks the endpoint for a JSON object. It does not
  tell the model which keys to produce - only the shape.
  FAILED -> OutputParserException
      Failed to parse IncidentAnalysis from completion {"isNewTopic": true, "title": "Database Outage"}. Got: 5 validation errors for IncidentAnalysis
     The endpoint did honour response_format - the reply was
     valid JSON. It was just the WRONG JSON: the model
     invented its own keys instead of the ones you asked for.
     json_mode guarantees JSON. It does not guarantee your schema.

== 3. method='json_schema' ==
  json_schema sends the whole schema to the endpoint. This
  endpoint ignores it.
  FAILED -> ValidationError
      1 validation error for IncidentAnalysis

== 4. what to do about it ==
  method='function_calling' is the one that works here.
  It is also the one that works on most providers, because it
  uses the tool-calling machinery every provider already has.
  Pin it explicitly rather than relying on the default.
```

### The method that half-works

`method="json_mode"` asks the endpoint for a JSON object. It does not tell the model which keys to produce - only the shape.

Look closely at what came back. It **is** valid JSON. The endpoint honoured `response_format`. It was just the *wrong* JSON - the model invented `isNewTopic` and `title` rather than the fields you asked for.

> **json_mode guarantees JSON. It does not guarantee your schema.**

That is the whole lesson. The method name sounds stronger than it is.

### The method that is ignored

`method="json_schema"` sends the whole schema to the endpoint, asking it to enforce the shape server-side. This endpoint ignores `json_schema` entirely. The model replies with whatever it likes, and the parser validates it against your schema - and fails.

### The three, side by side

| Method | What it sends | What you get back | Works here |
| --- | --- | --- | --- |
| `function_calling` | the schema as a tool | text **and** structured arguments | **yes** |
| `json_mode` | `response_format: json_object` | JSON, but not your shape | no |
| `json_schema` | the schema to the endpoint | whatever the model likes | no |

**Pin `method="function_calling"` explicitly.** It is the one that works on this endpoint, and it is the one that works on most providers, because it uses tool calling rather than asking the provider for a special feature.

If you are not sure, test all three once against your own endpoint - it takes two minutes and saves you a week of debugging.

---

## 3. When you have to parse it yourself

Sometimes you cannot use `with_structured_output` at all - an older endpoint, a model that does not do tool calling, a schema the provider cannot express. Then you are back to the manual chain, and you need three things: the schema in the prompt, a parser, and a retry.

The script - `course/05_structured_output/02_manual_parsing.py`:

```bash
uv run python course/05_structured_output/02_manual_parsing.py
```

```python
"""Reading the raw reply when the structured-output method does not work.

If you have to parse the text yourself, you need three things: the schema in
the prompt, a parser, and a retry. This script shows the shape of that chain.

    uv run python course/05_structured_output/02_manual_parsing.py
"""

from __future__ import annotations

from typing import Literal

from langchain_core.exceptions import OutputParserException
from langchain_core.output_parsers import PydanticOutputParser
from langchain_core.prompts import ChatPromptTemplate
from pydantic import BaseModel

from _common import chat_model


class IncidentAnalysis(BaseModel):
    """What an incident analysis looks like."""

    category: Literal["network", "database", "application", "security", "infrastructure"]
    priority: Literal["P1", "P2", "P3", "P4"]
    affected_service: str
    summary: str
    troubleshooting_steps: list[str]


INCIDENT = (
    "Production database is unavailable.\n"
    "All application users are unable to access the system.\n"
    "The database server is not responding."
)


def main() -> None:
    model = chat_model()
    parser = PydanticOutputParser(pydantic_object=IncidentAnalysis)

    # --- 1. the schema has to be in the prompt -------------------------------
    print("== 1. the schema has to be in the prompt ==")
    prompt = ChatPromptTemplate.from_messages(
        [
            ("system", "Extract incident details.\n{format_instructions}"),
            ("human", "{incident}"),
        ]
    ).partial(format_instructions=parser.get_format_instructions())

    chain = prompt | model | parser

    # --- 2. try it -----------------------------------------------------------
    print("\n== 2. try it ==")
    try:
        result = chain.invoke({"incident": INCIDENT})
        print("  ok ->", type(result).__name__)
        print("     category:", result.category)
    except OutputParserException as error:
        print("  FAILED ->", type(error).__name__)
        print("     ", str(error).splitlines()[0][:200])

    # --- 3. the retry that makes it reliable ---------------------------------
    print("\n== 3. the retry that makes it reliable ==")
    resilient = chain.with_retry(
        stop_after_attempt=3,
        retry_if_exception_type=(OutputParserException,),
    )
    result = resilient.invoke({"incident": INCIDENT})
    print("  after retries ->", type(result).__name__)
    print("     category:", result.category)
    print("     priority:", result.priority)
    print("  A parse failure is a normal, recoverable event. Retry it the")
    print("  same way you retry a flaky HTTP call.")

    # --- 4. function_calling avoids all of this ------------------------------
    print("\n== 4. function_calling avoids all of this ==")
    structured = model.with_structured_output(
        IncidentAnalysis, method="function_calling"
    )
    result = structured.invoke(INCIDENT)
    print("  category:", result.category)
    print("  priority:", result.priority)
    print("  No parser, no retry, no prompt instructions. The schema travels")
    print("  with the request instead of inside the prompt.")


if __name__ == "__main__":
    main()
```

```
== 1. the schema has to be in the prompt ==

== 2. try it ==
  ok -> IncidentAnalysis
     category: database

== 3. the retry that makes it reliable ==
  after retries -> IncidentAnalysis
     category: database
     priority: P1
  A parse failure is a normal, recoverable event. Retry it the
  same way you retry a flaky HTTP call.

== 4. function_calling avoids all of this ==
  category: database
  priority: P1
  No parser, no retry, no prompt instructions. The schema travels
  with the request instead of inside the prompt.
```

A parse failure is a normal, recoverable event. Retry it the same way you retry a flaky HTTP call.

### And then compare

No parser, no retry, no prompt instructions. The schema travels with the request instead of inside the prompt.

---

## What to take away

- **`method="function_calling"` is the one that works** on an OpenAI-compatible endpoint, and on most providers besides.
- **`json_mode` guarantees JSON, not your schema.** The model will invent keys.
- **`json_schema` may be ignored entirely** by a compatible server.
- **Pin the method.** The default varies, and the failure modes look like different bugs.
- **The manual route works,** but it needs the schema in the prompt, a parser, and a retry.

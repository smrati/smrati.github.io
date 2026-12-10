---
title: "LangChain: Output parsers"
description: Turning a model's reply into a Python object - string parsers, Pydantic validation, and what a parse failure looks like
date: 2026-12-02
sidebar:
  order: 6
---

# LangChain: Output parsers

> **Audience:** Anyone who has chained a model and a parser and been surprised by the type that came out.

Part of the [LangChain course](/langchain/00-course-map/). Three scripts in `course/04_parsers/`. **Every lesson below shows the whole script**, so you can copy one block into a file and run it - the command is printed above it.

Parsers are the last step of a chain, and they are where a chain quietly turns into a `KeyError`.

---

## Table of Contents

1. [The string parser](#1-the-string-parser)
2. [Getting a validated object](#2-getting-a-validated-object)
3. [When the parse fails](#3-when-the-parse-fails)

---

## 1. The string parser

`StrOutputParser` takes the model's reply and gives you the text.

The script - `course/04_parsers/00_str_parser.py`:

```bash
uv run python course/04_parsers/00_str_parser.py
```

```python
"""Output parsers: turning a model reply into a Python object.

    uv run python course/04_parsers/00_str_parser.py
"""

from __future__ import annotations

from langchain_core.messages import AIMessage
from langchain_core.output_parsers import StrOutputParser


def main() -> None:
    parser = StrOutputParser()

    # --- 1. parsing a message ------------------------------------------------
    print("== 1. parsing a message ==")
    result = parser.invoke(AIMessage(content="Quartz"))
    print("  type            ->", type(result).__name__)
    print("  isinstance str  ->", isinstance(result, str))
    print("  type is str     ->", type(result) is str)
    print("  value           ->", result)
    print("  A message gives a TextAccessor - a str subclass.")

    # --- 2. parsing a plain string -------------------------------------------
    print("\n== 2. parsing a plain string ==")
    plain = parser.invoke("Quartz")
    print("  type            ->", type(plain).__name__)
    print("  type is str     ->", type(plain) is str)
    print("  Same parser, different input type, different output type.")

    # --- 3. why the distinction matters ---------------------------------------
    print("\n== 3. why the distinction matters ==")
    print("  isinstance(x, str) is True for both, so this passes:")
    print("   ", isinstance(result, str))
    print("  But this does not:")
    print("   ", type(result) is str)
    print("  Code that checks type(x) is str will treat the two differently.")

    # --- 4. what the parser does not do ---------------------------------------
    print("\n== 4. what the parser does not do ==")
    print("  StrOutputParser takes the text as it is. It does not strip")
    print("  markdown, does not remove a preamble, does not fix JSON.")
    print("  ", repr(parser.invoke(AIMessage(content="**Quartz**"))))


if __name__ == "__main__":
    main()
```

```
== 1. parsing a message ==
  type            -> TextAccessor
  isinstance str  -> True
  type is str     -> False
  value           -> Quartz
  A message gives a TextAccessor - a str subclass.

== 2. parsing a plain string ==
  type            -> str
  type is str     -> True
  Same parser, different input type, different output type.

== 3. why the distinction matters ==
  isinstance(x, str) is True for both, so this passes:
    True
  But this does not:
    False
  Code that checks type(x) is str will treat the two differently.

== 4. what the parser does not do ==
  StrOutputParser takes the text as it is. It does not strip
  markdown, does not remove a preamble, does not fix JSON.
   '**Quartz**'
```

Hold on. `type(result) is str` is **False**, but `isinstance(result, str)` is **True**. `StrOutputParser` returns a `TextAccessor` - a subclass of `str`.

And the same parser, given a plain string, returns a plain string. So the output type depends on the input type:

| Input | Output type | `type(x) is str` |
| --- | --- | --- |
| `AIMessage` | `TextAccessor` | `False` |
| `str` | `str` | `True` |

Code that checks `isinstance(x, str)` passes for both. Code that checks `type(x) is str` treats them differently. This is the sort of thing that only shows up in production, when a chain that worked in a notebook starts returning a different type on the error path.

### What the parser does not do

`StrOutputParser` takes the text as it is. It does not strip markdown, does not remove a preamble, does not fix JSON. If you need that, write it - and it is a Runnable, so it composes.

---

## 2. Getting a validated object

`PydanticOutputParser` parses the reply into a Pydantic model, so the fields are already typed.

The script - `course/04_parsers/01_pydantic_parser.py`:

```bash
uv run python course/04_parsers/01_pydantic_parser.py
```

```python
"""PydanticOutputParser: getting a validated object back.

    uv run python course/04_parsers/01_pydantic_parser.py
"""

from __future__ import annotations

from typing import Literal

from langchain_core.output_parsers import PydanticOutputParser
from langchain_core.prompts import ChatPromptTemplate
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

    # --- 1. the schema -------------------------------------------------------
    print("== 1. the schema ==")
    print("  fields ->", list(IncidentAnalysis.model_fields))

    # --- 2. the parser -------------------------------------------------------
    print("\n== 2. the parser ==")
    parser = PydanticOutputParser(pydantic_object=IncidentAnalysis)
    print("  type ->", type(parser).__name__)
    print("  the instructions it adds to the prompt:")
    for line in parser.get_format_instructions().splitlines()[:4]:
        print("   ", line)

    # --- 3. put the instructions in the prompt -------------------------------
    print("\n== 3. put the instructions in the prompt ==")
    prompt = ChatPromptTemplate.from_messages(
        [
            ("system", "Extract incident details.\n{format_instructions}"),
            ("human", "{incident}"),
        ]
    ).partial(format_instructions=parser.get_format_instructions())

    rendered = prompt.invoke({"incident": "Something broke."})
    print("  the system message now carries the schema:")
    print("   ", rendered.to_messages()[0].content.splitlines()[0])
    print("   ", rendered.to_messages()[0].content.splitlines()[1])
    print("  the human message is untouched:")
    print("   ", rendered.to_messages()[1].content)

    chain = prompt | model | parser

    incident = (
        "Production database is unavailable.\n"
        "All application users are unable to access the system.\n"
        "The database server is not responding."
    )
    result = chain.invoke({"incident": incident})

    # --- 4. the result -------------------------------------------------------
    print("\n== 4. the result ==")
    print("  type ->", type(result).__name__)
    print("  category          ->", result.category)
    print("  priority          ->", result.priority)
    print("  affected_service  ->", result.affected_service)
    print("  summary           ->", result.summary)
    print("  steps             ->", result.troubleshooting_steps)
    print("  It is a real object, so the fields are already typed.")

    # --- 5. the model can still get it wrong ---------------------------------
    print("\n== 5. the model can still get it wrong ==")
    print("  The parser validates what arrives. If the model returns a")
    print("  category that is not in the Literal, parsing fails:")
    try:
        IncidentAnalysis(category="banana", priority="P1", affected_service="x", summary="y")
    except Exception as error:
        print("  ", type(error).__name__)
        print("  ", str(error).splitlines()[0][:150])


if __name__ == "__main__":
    main()
```

```
== 1. the schema ==
  fields -> ['category', 'priority', 'affected_service', 'summary', 'troubleshooting_steps']

== 2. the parser ==
  type -> PydanticOutputParser
  the instructions it adds to the prompt:
    The output should be formatted as a JSON instance that conforms to the JSON schema below.
    
    As an example, for the schema {"properties": {"foo": {"title": "Foo", "description": "a list of strings", "type": "array", "items": {"type": "string"}}}, "required": ["foo"]}
    the object {"foo": ["bar", "baz"]} is a well-formatted instance of the schema. The object {"properties": {"foo": ["bar", "baz"]}} is not well-formatted.

== 3. put the instructions in the prompt ==
  the system message now carries the schema:
    Extract incident details.
    The output should be formatted as a JSON instance that conforms to the JSON schema below.
  the human message is untouched:
    Something broke.

== 4. the result ==
  type -> IncidentAnalysis
  category          -> database
  priority          -> P1
  affected_service  -> Production database
  summary           -> The production database server is unresponsive, preventing all application users from accessing the system.
  steps             -> ['Check the database server health, running processes, and operating system status.', 'Verify that the database service is listening on the expected host and port.', 'Review database and system logs for crashes, resource exhaustion, lock contention, or storage errors.', 'Check CPU, memory, disk capacity, and network connectivity between the application and database servers.', 'Verify database storage and backup integrity before attempting recovery actions.', 'Restart or fail over the database service if it is unresponsive and the configured recovery procedure permits it.', 'Confirm that the application can reconnect and that users can access the system.']
  It is a real object, so the fields are already typed.

== 5. the model can still get it wrong ==
  The parser validates what arrives. If the model returns a
  category that is not in the Literal, parsing fails:
   ValidationError
   2 validation errors for IncidentAnalysis
```

The parser carries instructions for the model, and those instructions have to go into the prompt - or the model has no idea what shape you want.

### The model can still get it wrong

The parser validates what arrives. A `Literal` that the model missed is a validation error, not a silent wrong answer. That is the whole point of doing this.

---

## 3. When the parse fails

A parser that insists on a shape has to fail loudly when the reply does not match.

The script - `course/04_parsers/02_parse_failure.py`:

```bash
uv run python course/04_parsers/02_parse_failure.py
```

```python
"""What a parse failure looks like, and how to retry it.

    uv run python course/04_parsers/02_parse_failure.py
"""

from __future__ import annotations

from langchain_core.exceptions import OutputParserException
from langchain_core.output_parsers import StrOutputParser
from langchain_core.runnables import RunnableLambda
from langchain_core.prompts import ChatPromptTemplate

from _common import chat_model


def main() -> None:
    model = chat_model()

    # --- 1. a parser that insists on a shape --------------------------------
    print("== 1. a parser that insists on a shape ==")

    def needs_json(text: str) -> dict:
        """A parser that only accepts JSON, and says why when it does not."""
        import json

        try:
            return json.loads(text)
        except json.JSONDecodeError as error:
            raise OutputParserException(
                f"Could not parse the reply as JSON: {error}. "
                f"The reply was: {text!r}"
            ) from error

    parser = RunnableLambda(needs_json)
    prompt = ChatPromptTemplate.from_template(
        "Reply with JSON only, no preamble.\n"
        "The JSON must have exactly two keys: city and country.\n"
        "Question: {question}"
    )
    # StrOutputParser turns the model's message into text before the JSON
    # parser sees it. Without it, the JSON parser is handed an AIMessage.
    chain = prompt | model | StrOutputParser() | parser

    # --- 2. a good reply ----------------------------------------------------
    print("\n== 2. a good reply ==")
    print("  ", chain.invoke({"question": "What is the capital of France?"}))

    # --- 3. a reply the parser cannot read ----------------------------------
    print("\n== 3. a reply the parser cannot read ==")
    chatty = prompt | model | StrOutputParser() | RunnableLambda(
        lambda text: "Sure! Here is the JSON you asked for: " + text
    ) | parser
    try:
        chatty.invoke({"question": "What is the capital of France?"})
    except OutputParserException as error:
        print("   OutputParserException")
        print("  ", str(error)[:220])
        print("   The exception carries the reason, so a retry can use it.")

    # --- 4. retrying the parse -----------------------------------------------
    print("\n== 4. retrying the parse ==")
    resilient = chain.with_retry(
        stop_after_attempt=3,
        retry_if_exception_type=(OutputParserException,),
    )
    print("   with_retry(stop_after_attempt=3) on the chain.")
    print("   The retry re-runs the whole chain, so the model gets a")
    print("   second chance to produce a reply the parser accepts.")
    print("  ", resilient.invoke({"question": "What is the capital of France?"}))

    # --- 5. the parser is the last step -------------------------------------
    print("\n== 5. the parser is the last step ==")
    print("   prompt | model | parser")
    print("   The parser only sees the model's reply. If the model wrote")
    print("   'Sure! Here is the JSON', the parser is the thing that fails.")


if __name__ == "__main__":
    main()
```

```
== 1. a parser that insists on a shape ==

== 2. a good reply ==
   {'city': 'Paris', 'country': 'France'}

== 3. a reply the parser cannot read ==
   OutputParserException
   Could not parse the reply as JSON: Expecting value: line 1 column 1 (char 0). The reply was: 'Sure! Here is the JSON you asked for: {"city":"Paris","country":"France"}'
For troubleshooting, visit: https://docs.langchain.
   The exception carries the reason, so a retry can use it.

== 4. retrying the parse ==
   with_retry(stop_after_attempt=3) on the chain.
   The retry re-runs the whole chain, so the model gets a
   second chance to produce a reply the parser accepts.
   {'city': 'Paris', 'country': 'France'}

== 5. the parser is the last step ==
   prompt | model | parser
   The parser only sees the model's reply. If the model wrote
   'Sure! Here is the JSON', the parser is the thing that fails.
```

The chain needs a `StrOutputParser` in front of it. Without one, the JSON parser is handed an `AIMessage`. That is a mistake worth making once, because it is the kind of error that only shows up in the field.

The exception carries the reason *and* the offending text. That matters, because the retry can use it.

### A parse failure is a normal, recoverable event

Treat it like a flaky HTTP call - `with_retry(stop_after_attempt=3, retry_if_exception_type=(OutputParserException,))`. The retry re-runs the whole chain, so the model gets a second chance to produce a reply the parser accepts.

### The parser is the last step, and that is the design

The parser only sees the model's reply. If the model wrote "Sure! Here is the JSON", the parser is the thing that fails - and the fix is either a better prompt or a retry, not a cleverer parser.

---

## What to take away

- **`StrOutputParser` returns a `TextAccessor` for a message** and a plain `str` for a string. Check `type(x) is str` only if you mean it.
- **`PydanticOutputParser` needs its instructions in the prompt.** Use `.partial(format_instructions=...)`.
- **A `Literal` mismatch is a `ValidationError`,** which is the point of doing this at all.
- **A parse failure is recoverable.** Catch `OutputParserException` and use `with_retry`.
- **The parser sees only the model's reply.** If the reply is wrong, fix the prompt or the retry - not the parser.

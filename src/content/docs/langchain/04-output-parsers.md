---
title: "LangChain: Output parsers"
description: Turning a model's reply into a Python object - string parsers, Pydantic validation, and what a parse failure looks like
date: 2026-12-02
sidebar:
  order: 6
---

# LangChain: Output parsers

> **Audience:** Anyone who has chained a model and a parser and been surprised by the type that came out.

Three scripts in `course/04_parsers/`. Parsers are the last step of a chain, and they are where a chain quietly turns into a `KeyError`.

---

## Table of Contents

1. [The string parser](#1-the-string-parser)
2. [Getting a validated object](#2-getting-a-validated-object)
3. [When the parse fails](#3-when-the-parse-fails)

---

## 1. The string parser

`StrOutputParser` takes the model's reply and gives you the text:

```python
from langchain_core.output_parsers import StrOutputParser

parser = StrOutputParser()
result = parser.invoke(AIMessage(content="Quartz"))
```

```
  type            -> TextAccessor
  isinstance str  -> True
  type is str     -> False
  value           -> Quartz
```

Hold on. `type(result) is str` is **False**, but `isinstance(result, str)` is **True**. `StrOutputParser` returns a `TextAccessor` - a subclass of `str`.

And the same parser, given a plain string, returns a plain string:

```python
plain = parser.invoke("Quartz")
```

```
  type            -> str
  isinstance str  -> True
  type is str     -> True
```

So the output type depends on the input type:

| Input | Output type | `type(x) is str` |
| --- | --- | --- |
| `AIMessage` | `TextAccessor` | `False` |
| `str` | `str` | `True` |

Code that checks `isinstance(x, str)` passes for both. Code that checks `type(x) is str` treats them differently. This is the sort of thing that only shows up in production, when a chain that worked in a notebook starts returning a different type on the error path.

### What the parser does not do

```python
parser.invoke(AIMessage(content="**Quartz**"))
```

```
   '**Quartz**'
```

`StrOutputParser` takes the text as it is. It does not strip markdown, does not remove a preamble, does not fix JSON. If you need that, write it - and it is a Runnable, so it composes:

```python
from langchain_core.runnables import RunnableLambda

strip_markdown = RunnableLambda(lambda text: text.strip("*"))
```

---

## 2. Getting a validated object

`PydanticOutputParser` parses the reply into a Pydantic model, so the fields are already typed:

```python
from typing import Literal

from pydantic import BaseModel, Field


class IncidentAnalysis(BaseModel):
    category: Literal["network", "database", "application", "security", "infrastructure"]
    priority: Literal["P1", "P2", "P3", "P4"]
    affected_service: str
    summary: str = Field(description="One sentence describing the incident.")
    troubleshooting_steps: list[str]
```

The parser carries instructions for the model:

```python
parser = PydanticOutputParser(pydantic_object=IncidentAnalysis)
print(parser.get_format_instructions())
```

```
  The output should be formatted as a JSON instance that conforms to the JSON schema below.

  As an example, for the schema {"properties": {"foo": {...}}, "required": ["foo"]}
  the object {"foo": ["bar", "baz"]} is a well-formatted instance of the schema. ...
```

Those instructions have to go into the prompt, or the model has no idea what shape you want:

```python
prompt = ChatPromptTemplate.from_messages(
    [
        ("system", "Extract incident details.\n{format_instructions}"),
        ("human", "{incident}"),
    ]
).partial(format_instructions=parser.get_format_instructions())

chain = prompt | model | parser
```

The rendered system message:

```
   Extract incident details.
   The output should be formatted as a JSON instance that conforms to the JSON schema below.
```

The human message is untouched:

```
   Something broke.
```

And the result:

```
  type -> IncidentAnalysis
  category          -> database
  priority          -> P1
  affected_service  -> Production database
  summary           -> The production database server is not responding, preventing all application users from accessing the system.
  steps             -> ['Confirm the database server status and verify the outage scope.', 'Check network connectivity, firewalls, DNS, and load-balancer health...']
```

### The model can still get it wrong

The parser validates what arrives:

```python
IncidentAnalysis(category="banana", priority="P1", ...)
```

```
   ValidationError
   2 validation errors for IncidentAnalysis
```

A `Literal` that the model missed is a validation error, not a silent wrong answer. That is the whole point of doing this.

---

## 3. When the parse fails

A parser that insists on a shape has to fail loudly when the reply does not match:

```python
def needs_json(text: str) -> dict:
    """A parser that only accepts JSON, and says why when it does not."""
    import json

    try:
        return json.loads(text)
    except json.JSONDecodeError as error:
        raise OutputParserException(
            f"Could not parse the reply as JSON: {error}. The reply was: {text!r}"
        ) from error
```

The chain needs a `StrOutputParser` in front of it. Without one, the JSON parser is handed an `AIMessage`:

```
TypeError: the JSON object must be str, bytes or bytearray, not AIMessage
```

That is a mistake worth making once, because it is the kind of error that only shows up in the field.

With the parser in place:

```python
chain = prompt | model | StrOutputParser() | RunnableLambda(needs_json)
```

A good reply comes through:

```
  {'city': 'Paris', 'country': 'France'}
```

A reply with a preamble does not:

```
   OutputParserException
   Could not parse the reply as JSON: Expecting value: line 1 column 1 (char 0). The reply was: 'Sure! Here is the JSON you asked for: {"city": "Paris", "country": "France"}'
```

The exception carries the reason *and* the offending text. That matters, because the retry can use it.

### A parse failure is a normal, recoverable event

Treat it like a flaky HTTP call:

```python
resilient = chain.with_retry(
    stop_after_attempt=3,
    retry_if_exception_type=(OutputParserException,),
)
```

```
  after retries -> IncidentAnalysis
     category: database
     priority: P1
```

The retry re-runs the whole chain, so the model gets a second chance to produce a reply the parser accepts.

### The parser is the last step, and that is the design

```
   prompt | model | parser
```

The parser only sees the model's reply. If the model wrote "Sure! Here is the JSON", the parser is the thing that fails - and the fix is either a better prompt or a retry, not a cleverer parser.

---

## What to take away

- **`StrOutputParser` returns a `TextAccessor` for a message** and a plain `str` for a string. Check `type(x) is str` only if you mean it.
- **`PydanticOutputParser` needs its instructions in the prompt.** Use `.partial(format_instructions=...)`.
- **A `Literal` mismatch is a `ValidationError`,** which is the point of doing this at all.
- **A parse failure is recoverable.** Catch `OutputParserException` and use `with_retry`.
- **The parser sees only the model's reply.** If the reply is wrong, fix the prompt or the retry - not the parser.

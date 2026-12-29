---
title: "LangChain: Output parsers"
description: "The output parsers you actually use day to day - string, Pydantic, and JSON - with runnable scripts and expected output"
date: 2026-12-29
sidebar:
  order: 6
---

# LangChain: Output parsers

> **Audience:** Anyone who has chained a model and a parser and been surprised by the type that came out.

Part of the [LangChain course](/langchain/00-course-map/). **Each lesson starts with a short focus snippet** showing only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output below.

Output parsers are the last step of a chain: they take the model's raw reply (usually an `AIMessage`) and turn it into a plain Python value — a string, a Pydantic model, or a dict. This tutorial covers the three parsers you will use in day-to-day work, in order of how often you'll reach for them, plus a short reference list of the ones you'll rarely write by hand.

---

## Table of Contents

1. [Setup](#1-setup)
2. [Before you reach for a parser](#2-before-you-reach-for-a-parser)
3. [`StrOutputParser` — the everyday one](#3-stroutputparser--the-everyday-one)
4. [`PydanticOutputParser` — a validated object](#4-pydanticoutputparser--a-validated-object)
5. [`JsonOutputParser` — a plain dict](#5-jsonoutputparser--a-plain-dict)
6. [When parsing fails](#6-when-parsing-fails)
7. [Other parsers you'll see (rarely used directly)](#7-other-parsers-youll-see-rarely-used-directly)
8. [What to take away](#8-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.10 or newer
- [uv](https://docs.astral.sh/uv/) (or pip/venv — the imports are the same)
- An OpenAI-compatible API endpoint and API key

### Install dependencies

```bash
uv init output-parser-demo
cd output-parser-demo
uv add python-dotenv langchain-openai langchain pydantic
```

### Create `.env`

Create a `.env` file in the project root and replace the values with your provider's details:

```bash
LAB_LLM_BASE_URL=https://api.minimax.io/v1
LAB_LLM_API_KEY=your-key-here
LAB_LLM_MODEL=MiniMax-M3.1-Flash
```

:::caution
Never commit `.env` to git — add it to `.gitignore` and keep your real key out of code and tutorials.
:::

Every full script that calls a model loads `.env` with `load_dotenv()` and builds the model the same way:

```python
model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)
```

This works with any OpenAI-compatible provider — change only the three `.env` values.

:::note
Model wording in final answers can vary between runs. The expected outputs below are from actual runs of the full scripts; each full script has `assert` lines for deterministic verification. Focus snippets assume the shared `model` setup above and any classes/helpers defined in the full script.
:::

---

## 2. Before you reach for a parser

If your goal is **a typed object straight from the model**, the modern approach is `model.with_structured_output(Schema)` — not an output parser. It avoids the parse step entirely by using tool calling or the provider's structured-output mode. See the [Structured output lesson](/langchain/05-structured-output/) for that.

Output parsers still matter for three everyday cases:

1. **Plain text chains** — you just want the string content (`StrOutputParser`).
2. **Chains where the schema lives in the prompt** — the model produces text and you parse/validate it (`PydanticOutputParser`, `JsonOutputParser`).
3. **Streaming** — `JsonOutputParser` can stream progressively parsed JSON objects.

---

## 3. `StrOutputParser` — the everyday one

The model returns an `AIMessage`; almost every chain wants the text content. `StrOutputParser` extracts it. If you only learn one parser, learn this one.

`01_str_parser.py` — focus on putting the parser at the end of the chain:

```python
prompt = ChatPromptTemplate.from_messages(
    [
        ("system", "Reply with exactly one word."),
        ("human", "What is the capital of France?"),
    ]
)
chain = prompt | model | StrOutputParser()
out = chain.invoke({})
print(out)
```

Expected output (`uv run 01_str_parser.py`, final wording can vary, full script below):

```text
output: Paris
is str: True
```

What to notice:

- Without the parser, `chain.invoke({})` would return an `AIMessage` and you'd need `.content`.
- The parser returns a `str` (technically a `str` subclass called `TextAccessor` in current LangChain, so `isinstance(out, str)` is `True`).
- `StrOutputParser` does **not** clean or reshape the text — no markdown stripping, no JSON fixing. It returns the content as-is.

<details>
<summary>Full runnable script: <code>01_str_parser.py</code></summary>

```python
import os

from dotenv import load_dotenv
from langchain_core.output_parsers import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate
from langchain_openai import ChatOpenAI

load_dotenv()

model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)

prompt = ChatPromptTemplate.from_messages(
    [
        ("system", "Reply with exactly one word."),
        ("human", "What is the capital of France?"),
    ]
)

chain = prompt | model | StrOutputParser()
out = chain.invoke({})

print("output:", out)
print("is str:", isinstance(out, str))
assert isinstance(out, str)
assert out.strip().rstrip(".").lower() == "paris"
```

</details>

---

## 4. `PydanticOutputParser` — a validated object

When the model must return a structured object and you're using a prompt-based chain, `PydanticOutputParser` parses the reply into a Pydantic model and validates it. You must tell the model the expected format — that's what `parser.get_format_instructions()` is for.

`02_pydantic_parser.py` — focus on injecting format instructions and parsing into `Answer`:

```python
class Answer(BaseModel):
    result: int = Field(description="The final numeric answer")
    explanation: str = Field(description="One-sentence reasoning")

parser = PydanticOutputParser(pydantic_object=Answer)
prompt = ChatPromptTemplate.from_messages(
    [
        ("system", "Answer the question.\n{format_instructions}"),
        ("human", "{question}"),
    ]
).partial(format_instructions=parser.get_format_instructions())
chain = prompt | model | parser
out = chain.invoke({"question": "What is 2 + 2?"})
```

Expected output (`uv run 02_pydantic_parser.py`, explanation wording varies, full script below):

```text
type: Answer
result=4 explanation='2 plus 2 equals 4.'
result: 4
```

What to notice:

- The result is an `Answer` instance — attribute access (`out.result`), not a dict lookup.
- The `.partial(format_instructions=...)` call injects the parser's required output format into the prompt. Without it the model doesn't know the schema.
- `explanation` wording varies per run; `result` is validated as an `int` by Pydantic.
- If the model returns text that doesn't match the schema, the parser raises `OutputParserException` (see [section 6](#6-when-parsing-fails)).

<details>
<summary>Full runnable script: <code>02_pydantic_parser.py</code></summary>

```python
import os

from dotenv import load_dotenv
from langchain_core.output_parsers import PydanticOutputParser
from langchain_core.prompts import ChatPromptTemplate
from langchain_openai import ChatOpenAI
from pydantic import BaseModel, Field

load_dotenv()

model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)


class Answer(BaseModel):
    """Answer to an arithmetic question."""

    result: int = Field(description="The final numeric answer")
    explanation: str = Field(description="One-sentence reasoning")


parser = PydanticOutputParser(pydantic_object=Answer)
prompt = ChatPromptTemplate.from_messages(
    [
        ("system", "Answer the question.\n{format_instructions}"),
        ("human", "{question}"),
    ]
).partial(format_instructions=parser.get_format_instructions())

chain = prompt | model | parser
out = chain.invoke({"question": "What is 2 + 2?"})

print("type:", type(out).__name__)
print(out)
print("result:", out.result)
assert isinstance(out, Answer)
assert out.result == 4
```

</details>

---

## 5. `JsonOutputParser` — a plain dict

Sometimes you want a dictionary rather than a typed model — quick extraction, dynamic keys, or streaming. `JsonOutputParser` parses a JSON reply into a Python `dict`. It tolerates JSON wrapped in markdown code fences, and supports streaming partial JSON when used with `.stream()`.

`03_json_parser.py` — focus on parsing to a plain dict:

```python
parser = JsonOutputParser()
prompt = ChatPromptTemplate.from_messages(
    [
        ("system", "Reply with only a JSON object with keys: name (string), capital (string), currency (string)."),
        ("human", "Give the details for France."),
    ]
)
chain = prompt | model | parser
out = chain.invoke({})
print(out["capital"])
```

Expected output (`uv run 03_json_parser.py`, full script below):

```text
type: dict
{'name': 'France', 'capital': 'Paris', 'currency': 'Euro'}
capital: Paris
```

What to notice:

- The result is a plain `dict` — no schema validation. If the model returns `{"capital": "Paris"}` with missing keys or wrong types, `JsonOutputParser` won't complain; your code has to.
- The JSON keys come from the prompt. Keep the instruction explicit about keys and "only a JSON object".
- Unlike `PydanticOutputParser`, `JsonOutputParser` does not need `format_instructions` unless you pass a Pydantic object to it.

<details>
<summary>Full runnable script: <code>03_json_parser.py</code></summary>

```python
import os

from dotenv import load_dotenv
from langchain_core.output_parsers import JsonOutputParser
from langchain_core.prompts import ChatPromptTemplate
from langchain_openai import ChatOpenAI

load_dotenv()

model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)

parser = JsonOutputParser()
prompt = ChatPromptTemplate.from_messages(
    [
        (
            "system",
            "Reply with only a JSON object with keys: "
            "name (string), capital (string), currency (string).",
        ),
        ("human", "Give the details for France."),
    ]
)

chain = prompt | model | parser
out = chain.invoke({})

print("type:", type(out).__name__)
print(out)
print("capital:", out["capital"])
assert isinstance(out, dict)
assert out["capital"] == "Paris"
```

</details>

---

## 6. When parsing fails

Parsing is a runtime event that can fail — the model returns prose instead of JSON, a wrong type, or a missing field. Parsers raise `OutputParserException`. Handle it:

`04_parser_errors.py` — focus on catching `OutputParserException` and retrying the chain:

```python
parser = PydanticOutputParser(pydantic_object=Answer)
bad_output = '{"result": "four", "explanation": "Not a number"}'
try:
    parser.parse(bad_output)
except OutputParserException as error:
    print(type(error).__name__)

resilient_chain = chain.with_retry(
    stop_after_attempt=3,
    retry_if_exception_type=(OutputParserException,),
)
```

The snippet assumes `Answer` and `chain` from the full script.

Expected output (`uv run 04_parser_errors.py`, final explanation wording varies, full script below):

```text
type: OutputParserException
message: Failed to parse Answer from completion {"result": "four", "explanation": "Not a number"}. Got: 1 validation error for Answer
type: Answer
result: 4
```

What to notice:

- `parser.parse(...)` raises `OutputParserException` when the JSON is valid but doesn't validate against the Pydantic schema (`"four"` is not an `int`).
- `chain.with_retry(...)` retries the full chain up to 3 times when the parser raises. A retry can recover from occasional malformed output, but it costs another model call.
- Chains have **no built-in retry** — without `with_retry` (or a `try/except`), the exception propagates.
- For a model-assisted fix, `OutputFixingParser` and `RetryOutputParser` exist in the `langchain-classic` package (not installed by default). Most of the time, `with_structured_output` or `with_retry` is simpler.

<details>
<summary>Full runnable script: <code>04_parser_errors.py</code></summary>

```python
import os

from dotenv import load_dotenv
from langchain_core.exceptions import OutputParserException
from langchain_core.output_parsers import PydanticOutputParser
from langchain_core.prompts import ChatPromptTemplate
from langchain_openai import ChatOpenAI
from pydantic import BaseModel, Field

load_dotenv()

model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)


class Answer(BaseModel):
    """Answer to an arithmetic question."""

    result: int = Field(description="The final numeric answer")
    explanation: str = Field(description="One-sentence reasoning")


parser = PydanticOutputParser(pydantic_object=Answer)

# 1. What a parse failure looks like (no model call needed).
bad_output = '{"result": "four", "explanation": "Not a number"}'
try:
    parser.parse(bad_output)
except OutputParserException as error:
    print("type:", type(error).__name__)
    print("message:", str(error).splitlines()[0])

# 2. Retrying the whole chain on parse failures.
prompt = ChatPromptTemplate.from_messages(
    [
        ("system", "Answer the question.\n{format_instructions}"),
        ("human", "{question}"),
    ]
).partial(format_instructions=parser.get_format_instructions())

chain = prompt | model | parser
resilient_chain = chain.with_retry(
    stop_after_attempt=3,
    retry_if_exception_type=(OutputParserException,),
)

out = resilient_chain.invoke({"question": "What is 2 + 2?"})
print("type:", type(out).__name__)
print("result:", out.result)
assert isinstance(out, Answer)
assert out.result == 4
```

</details>

---

## 7. Other parsers you'll see (rarely used directly)

You don't need these at your fingertips. Know they exist and what problem they solve:

| Parser | What it does | Why it's not everyday |
| --- | --- | --- |
| `CommaSeparatedListOutputParser` | `"a, b, c"` → `["a", "b", "c"]` | Works, but a Pydantic `list[str]` field is cleaner and validates |
| `NumberedListOutputParser`, `MarkdownListOutputParser` | Parse numbered or markdown bullet lists | Niche formatting; prompts are usually better off asking for JSON |
| `XMLOutputParser` | Parses XML-tagged output into a dict | Rare unless a provider/format mandates XML |
| `SimpleJsonOutputParser` | Legacy alias of `JsonOutputParser` | Use `JsonOutputParser` instead |
| `JsonOutputToolsParser`, `JsonOutputKeyToolsParser`, `PydanticToolsParser` | Parse `AIMessage.tool_calls` (all tools, one named tool, or validate args with Pydantic) | Mostly used internally by agents and `with_structured_output`; you rarely write them by hand |
| `DatetimeOutputParser`, `EnumOutputParser`, `StructuredOutputParser` | Legacy parsers for dates, enums, and JSON schema instructions | Moved to `langchain-classic` in v1; Pydantic models cover these better |
| `OutputFixingParser`, `RetryOutputParser` | Ask a model to fix malformed output, with or without the original prompt | Also `langchain-classic`; only needed when a simple retry isn't enough |

If you're writing a custom format, subclass `BaseOutputParser` and implement `parse` — but first check whether a Pydantic schema with `with_structured_output` does the job.

---

## 8. What to take away

- **`StrOutputParser`** is the parser you'll use most — it turns `AIMessage` into plain `str`. Add it at the end of text chains.
- **`PydanticOutputParser`** returns a validated Pydantic object; inject `parser.get_format_instructions()` into your prompt so the model knows the shape.
- **`JsonOutputParser`** returns a plain `dict`; keys must be described in the prompt, and it does not validate them.
- **Parsers raise `OutputParserException`** on bad output. Wrap the chain with `.with_retry(...)` or handle it with `try/except`.
- **For typed output straight from the model**, prefer `with_structured_output` (see [Structured output](/langchain/05-structured-output/)) — parsers are the right tool for plain text, prompt-driven chains, and streaming JSON.
- **The other parsers exist**, but day to day you'll only meet them in agents, the `langchain-classic` package, or niche formats.

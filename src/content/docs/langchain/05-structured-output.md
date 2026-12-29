---
title: "LangChain: Structured output"
description: "Seven ways to get a typed object back from a LangChain model, with runnable code and expected output"
date: 2026-12-29
sidebar:
  order: 7
---

# LangChain: Structured output

> **Audience:** Anyone who has asked a model for an object and got prose, JSON of the wrong shape, or an exception.

Part of the [LangChain course](/langchain/00-course-map/). **Each lesson starts with a short focus snippet** showing only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output below.

This lesson covers seven documented ways to get structured output from a LangChain chat model, from the recommended default to the manual fallback. All code and outputs in this page were verified against an OpenAI-compatible endpoint (MiniMax).

---

## Table of Contents

1. [Setup](#1-setup)
2. [Method 1: Pydantic + `with_structured_output` (recommended)](#2-method-1-pydantic--with_structured_output-recommended)
3. [Method 2: `TypedDict` schema](#3-method-2-typeddict-schema)
4. [Method 3: Raw JSON Schema](#4-method-3-raw-json-schema)
5. [Method 4: `json_mode`](#5-method-4-json_mode)
6. [Method 5: `include_raw=True`](#6-method-5-include_rawtrue)
7. [Method 6: Agents with `create_agent` and `ToolStrategy`](#7-method-6-agents-with-create_agent-and-toolstrategy)
8. [Method 7: Manual chain with `PydanticOutputParser`](#8-method-7-manual-chain-with-pydanticoutputparser)
9. [Comparison](#9-comparison)
10. [Caveats and troubleshooting](#10-caveats-and-troubleshooting)
11. [What to take away](#11-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.10 or newer
- [uv](https://docs.astral.sh/uv/) (recommended) — or use pip/venv, the imports are the same
- An OpenAI-compatible API endpoint and API key

### Install dependencies

```bash
uv init structured-output-demo
cd structured-output-demo
uv add python-dotenv langchain-openai langchain pydantic
```

If you already have a project:

```bash
uv add python-dotenv langchain-openai langchain pydantic
```

### Create `.env`

Create a `.env` file in the project root. Replace the three values with your provider's details:

```bash
LAB_LLM_BASE_URL=https://api.minimax.io/v1
LAB_LLM_API_KEY=your-key-here
LAB_LLM_MODEL=MiniMax-M3.1-Flash
```

:::caution
Never commit `.env` to git. Add it to `.gitignore` and use your own key.
:::

Every full script that calls a model loads `.env` with `load_dotenv()` and builds the model the same way:

```python
model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)
```

This works with any OpenAI-compatible endpoint — change only the three `.env` values.

:::note
Model wording — especially the free-form `explanation` field — can vary between runs and providers. The expected outputs below are from actual runs of the full scripts; each full script has live `assert` lines for the stable facts (`result == 4` and a valid confidence value). Focus snippets assume the shared `model` setup above and the schema/imports defined in the full script.
:::

---

## 2. Method 1: Pydantic + `with_structured_output` (recommended)

Give `with_structured_output` a Pydantic model and you get a validated instance back. Pydantic gives the richest feature set: field validation, descriptions, literals/enums, and nested models.

Pin `method="function_calling"` unless your provider is known to support native `json_schema` output — tool calling works on most OpenAI-compatible endpoints (see [Caveats](#10-caveats-and-troubleshooting)).

`01_pydantic_function_calling.py` — focus on the schema and the structured call:

```python
class Answer(BaseModel):
    result: int = Field(description="The final numeric answer")
    explanation: str = Field(description="One-sentence reasoning")
    confidence: Literal["low", "medium", "high"] = Field(description="Confidence level")

structured_model = model.with_structured_output(Answer, method="function_calling")
out = structured_model.invoke("What is 2 + 2?")
print(out, out.result)
```

Expected output (`uv run 01_pydantic_function_calling.py`, explanation wording varies, full script below):

```text
result=4 explanation='Adding 2 and 2 gives a total of 4.' confidence='high'
4
```

What to notice:

- The first line is the `Answer` instance printed by Pydantic; the second is attribute access (`out.result`) — not a dict lookup.
- `method="function_calling"` sends the schema as a tool, which works on most OpenAI-compatible endpoints.
- `explanation` wording varies per run; the asserts check `result` and `confidence`.

<details>
<summary>Full runnable script: <code>01_pydantic_function_calling.py</code></summary>

```python
import os
from typing import Literal

from dotenv import load_dotenv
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
    confidence: Literal["low", "medium", "high"] = Field(description="Confidence level")


structured_model = model.with_structured_output(Answer, method="function_calling")

out = structured_model.invoke("What is 2 + 2?")
print(out)
print(out.result)

assert isinstance(out, Answer)
assert out.result == 4
assert out.confidence in {"low", "medium", "high"}
```

</details>

---

## 3. Method 2: `TypedDict` schema

If you don't need runtime validation, a `TypedDict` is a lighter way to declare the shape. The field descriptions go inside `Annotated[...]`. The result is a plain `dict`.

`02_typeddict.py` — focus on the `TypedDict` shape and dict access:

```python
class Answer(TypedDict):
    result: Annotated[int, ..., "The final numeric answer"]
    explanation: Annotated[str, ..., "One-sentence reasoning"]
    confidence: Annotated[Literal["low", "medium", "high"], ..., "Confidence level"]

structured_model = model.with_structured_output(Answer, method="function_calling")
out = structured_model.invoke("What is 2 + 2?")
print(out, out["result"])
```

Expected output (`uv run 02_typeddict.py`, explanation wording varies, full script below):

```text
{'result': 4, 'explanation': 'Adding 2 and 2 gives 4.', 'confidence': 'high'}
4
```

What to notice:

- The result is a plain `dict` — access fields with `out["result"]`, not attributes.
- `Annotated[type, ..., "description"]` uses `Ellipsis` (`...`) as the first metadata item and the description string as the second; that is the LangChain TypedDict convention.
- Because there is no runtime validation, a bad shape can come back as a dict without Pydantic raising — validate it yourself if that matters.

<details>
<summary>Full runnable script: <code>02_typeddict.py</code></summary>

```python
import os
from typing import Annotated, Literal, TypedDict

from dotenv import load_dotenv
from langchain_openai import ChatOpenAI

load_dotenv()

model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)


class Answer(TypedDict):
    """Answer to an arithmetic question."""

    result: Annotated[int, ..., "The final numeric answer"]
    explanation: Annotated[str, ..., "One-sentence reasoning"]
    confidence: Annotated[Literal["low", "medium", "high"], ..., "Confidence level"]


structured_model = model.with_structured_output(Answer, method="function_calling")

out = structured_model.invoke("What is 2 + 2?")
print(out)
print(out["result"])

assert isinstance(out, dict)
assert out["result"] == 4
assert out["confidence"] in {"low", "medium", "high"}
```

</details>

---

## 4. Method 3: Raw JSON Schema

For maximum control or interoperability, pass a raw JSON Schema dictionary. It returns a plain `dict`, and validation is your responsibility.

`03_json_schema.py` — focus on passing the JSON Schema dict:

```python
structured_model = model.with_structured_output(json_schema, method="function_calling")
out = structured_model.invoke("What is 2 + 2?")
print(out, out["result"])
```

The snippet assumes the `json_schema` dict defined in the full script.

Expected output (`uv run 03_json_schema.py`, explanation wording varies, full script below):

```text
{'result': 4, 'explanation': 'Adding 2 and 2 gives 4.', 'confidence': 'high'}
4
```

What to notice:

- The schema is a plain JSON Schema `dict`; there is no Pydantic model involved.
- The result is a plain `dict` and validation is your responsibility.
- Use this when you already have a JSON Schema from another system or need keywords a Pydantic model doesn't expose.

<details>
<summary>Full runnable script: <code>03_json_schema.py</code></summary>

```python
import os

from dotenv import load_dotenv
from langchain_openai import ChatOpenAI

load_dotenv()

model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)

json_schema = {
    "title": "Answer",
    "description": "Answer to an arithmetic question.",
    "type": "object",
    "properties": {
        "result": {"type": "integer", "description": "The final numeric answer"},
        "explanation": {"type": "string", "description": "One-sentence reasoning"},
        "confidence": {
            "type": "string",
            "enum": ["low", "medium", "high"],
            "description": "Confidence level",
        },
    },
    "required": ["result", "explanation", "confidence"],
}

structured_model = model.with_structured_output(json_schema, method="function_calling")

out = structured_model.invoke("What is 2 + 2?")
print(out)
print(out["result"])

assert isinstance(out, dict)
assert out["result"] == 4
assert out["confidence"] in {"low", "medium", "high"}
```

</details>

---

## 5. Method 4: `json_mode`

`method="json_mode"` asks the provider to reply with valid JSON. It does **not** communicate your schema to the model — you must describe the fields in the prompt yourself. The parser then loads the JSON and validates it against the Pydantic model.

`04_json_mode.py` — focus on describing the schema in the prompt:

```python
structured_model = model.with_structured_output(Answer, method="json_mode")
prompt = ChatPromptTemplate.from_messages(
    [
        (
            "system",
            "Answer the arithmetic question. Reply with a JSON object with keys: "
            "result (integer), explanation (string), confidence (one of low/medium/high).",
        ),
        ("human", "{question}"),
    ]
)
chain = prompt | structured_model
out = chain.invoke({"question": "What is 2 + 2?"})
print(out, out.result)
```

Expected output (`uv run 04_json_mode.py`, explanation wording varies, full script below):

```text
result=4 explanation='2 + 2 equals 4.' confidence='high'
4
```

What to notice:

- `json_mode` guarantees valid JSON syntax, not your schema — the prompt must name every key and allowed value.
- The Pydantic model still runs after the JSON is loaded, so a missing key or wrong type raises a validation error.
- Compare with Method 1: `function_calling` sends the schema for you, `json_mode` makes you write it in the prompt.

<details>
<summary>Full runnable script: <code>04_json_mode.py</code></summary>

```python
import os
from typing import Literal

from dotenv import load_dotenv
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
    confidence: Literal["low", "medium", "high"] = Field(description="Confidence level")


structured_model = model.with_structured_output(Answer, method="json_mode")

prompt = ChatPromptTemplate.from_messages(
    [
        (
            "system",
            "Answer the arithmetic question. Reply with a JSON object with keys: "
            "result (integer), explanation (string), confidence (one of low/medium/high).",
        ),
        ("human", "{question}"),
    ]
)

chain = prompt | structured_model
out = chain.invoke({"question": "What is 2 + 2?"})
print(out)
print(out.result)

assert isinstance(out, Answer)
assert out.result == 4
assert out.confidence in {"low", "medium", "high"}
```

</details>

:::caution
`json_mode` guarantees valid JSON, not your schema. If the prompt doesn't describe the keys clearly, the model may invent its own keys and Pydantic validation will fail. Prefer `function_calling` unless your endpoint lacks tool calling.
:::

---

## 6. Method 5: `include_raw=True`

By default a parsing failure raises. With `include_raw=True`, `with_structured_output` returns a dictionary with three keys instead:

- `raw` — the original `AIMessage` (including `usage_metadata` and tool calls)
- `parsed` — your Pydantic model, or `None` if parsing failed
- `parsing_error` — the exception, or `None` if it succeeded

Useful when you want token usage, debugging data, or graceful handling of bad responses.

`05_include_raw.py` — focus on inspecting the three keys:

```python
structured_model = model.with_structured_output(
    Answer, method="function_calling", include_raw=True
)
out = structured_model.invoke("What is 2 + 2?")
print("parsed:", out["parsed"])
print("parsing_error:", out["parsing_error"])
print("raw type:", type(out["raw"]).__name__)
assert out["parsing_error"] is None
assert out["parsed"].result == 4
```

Expected output (`uv run 05_include_raw.py`, explanation wording and token counts vary by run/provider, full script below):

```text
parsed: result=4 explanation='Adding 2 and 2 gives 4.' confidence='high'
parsing_error: None
raw type: AIMessage
raw usage: {'input_tokens': 501, 'output_tokens': 63, 'total_tokens': 564, 'input_token_details': {'cache_read': 500}, 'output_token_details': {'reasoning': 9}}
```

The stable parts to compare: `parsing_error: None`, `raw type: AIMessage`, a populated `raw usage` dict, and the asserts passing.

What to notice:

- `parsed` is your `Answer` instance and `parsing_error` is `None` when parsing succeeds.
- `raw` is the original `AIMessage`, including `usage_metadata` — useful for logging token usage.
- On a malformed reply, this form returns `parsed=None` and puts the exception in `parsing_error` instead of raising.

<details>
<summary>Full runnable script: <code>05_include_raw.py</code></summary>

```python
import os
from typing import Literal

from dotenv import load_dotenv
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
    confidence: Literal["low", "medium", "high"] = Field(description="Confidence level")


structured_model = model.with_structured_output(
    Answer, method="function_calling", include_raw=True
)

out = structured_model.invoke("What is 2 + 2?")
print("parsed:", out["parsed"])
print("parsing_error:", out["parsing_error"])
print("raw type:", type(out["raw"]).__name__)
print("raw usage:", out["raw"].usage_metadata)

assert out["parsing_error"] is None
assert isinstance(out["parsed"], Answer)
assert out["parsed"].result == 4
assert out["raw"].usage_metadata is not None
```

</details>

---

## 7. Method 6: Agents with `create_agent` and `ToolStrategy`

If you're building an agent, pass `response_format` to `create_agent`. The validated object appears in the final state under `structured_response`.

Two strategies exist:

- `ToolStrategy(Schema)` — produces the structured response via tool calling (works on most models).
- `ProviderStrategy(Schema)` — uses the provider's native structured output (OpenAI, Anthropic, xAI, etc.). Falling back to tool calling happens automatically in some cases.

Passing a schema type directly (`response_format=Answer`) lets LangChain pick a strategy from the model's profile; if the profile is missing or native output is unsupported, use `ToolStrategy` explicitly. JSON Schema dicts must always be wrapped explicitly in one of the strategies.

`06_agent_tool_strategy.py` — focus on `response_format` and `structured_response`:

```python
agent = create_agent(
    model=model,
    tools=[],
    response_format=ToolStrategy(Answer),
)
result = agent.invoke({"messages": [{"role": "user", "content": "What is 2 + 2?"}]})
out = result["structured_response"]
print(out, out.result)
```

Expected output (`uv run 06_agent_tool_strategy.py`, explanation wording varies, full script below):

```text
result=4 explanation='Adding 2 and 2 gives 4.' confidence='high'
4
```

What to notice:

- The validated object is in `result["structured_response"]`, not in the last message.
- `ToolStrategy` uses tool calling, so it works on most OpenAI-compatible endpoints; `ProviderStrategy` uses native structured output where available.
- `ToolStrategy` also accepts `tool_message_content="..."` (custom text appended to the tool message) and `handle_errors=...` (retry on validation errors, default `True`; can be a bool, a string, an exception type, or a handler function).

<details>
<summary>Full runnable script: <code>06_agent_tool_strategy.py</code></summary>

```python
import os
from typing import Literal

from dotenv import load_dotenv
from langchain.agents import create_agent
from langchain.agents.structured_output import ToolStrategy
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
    confidence: Literal["low", "medium", "high"] = Field(description="Confidence level")


agent = create_agent(
    model=model,
    tools=[],
    response_format=ToolStrategy(Answer),
)

result = agent.invoke({"messages": [{"role": "user", "content": "What is 2 + 2?"}]})
out = result["structured_response"]
print(out)
print(out.result)

assert isinstance(out, Answer)
assert out.result == 4
assert out.confidence in {"low", "medium", "high"}
```

</details>

---

## 8. Method 7: Manual chain with `PydanticOutputParser`

The classic approach, still useful when `with_structured_output` isn't available: inject the schema into the prompt as format instructions, ask the model for text, and parse the text with `PydanticOutputParser`.

`07_manual_parser_chain.py` — focus on the prompt + model + parser chain:

```python
parser = PydanticOutputParser(pydantic_object=Answer)
prompt = ChatPromptTemplate.from_messages(
    [
        ("system", "Answer the arithmetic question.\n{format_instructions}"),
        ("human", "{question}"),
    ]
).partial(format_instructions=parser.get_format_instructions())
chain = prompt | model | parser
out = chain.invoke({"question": "What is 2 + 2?"})
print(out, out.result)
```

Expected output (`uv run 07_manual_parser_chain.py`, explanation wording varies, full script below):

```text
result=4 explanation='Adding 2 and 2 gives 4.' confidence='high'
4
```

What to notice:

- `parser.get_format_instructions()` must be injected into the prompt, or the model has no idea what shape to produce.
- The chain returns an `Answer` instance, just like `with_structured_output`.
- Chains like this have **no built-in retry** for parse failures — see [Output parsers](/langchain/04-output-parsers/) for `.with_retry(...)`.

<details>
<summary>Full runnable script: <code>07_manual_parser_chain.py</code></summary>

```python
import os
from typing import Literal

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
    confidence: Literal["low", "medium", "high"] = Field(description="Confidence level")


parser = PydanticOutputParser(pydantic_object=Answer)
prompt = ChatPromptTemplate.from_messages(
    [
        ("system", "Answer the arithmetic question.\n{format_instructions}"),
        ("human", "{question}"),
    ]
).partial(format_instructions=parser.get_format_instructions())

chain = prompt | model | parser
out = chain.invoke({"question": "What is 2 + 2?"})
print(out)
print(out.result)

assert isinstance(out, Answer)
assert out.result == 4
assert out.confidence in {"low", "medium", "high"}
```

</details>

:::caution
Chains using `prompt | model | parser` have **no built-in retry** for parse failures. You can wrap the chain with `.with_retry(...)` for `OutputParserException`, or add `OutputFixingParser` from the `langchain-classic` package. Prefer `with_structured_output` where possible — it avoids the parsing step altogether.
:::

---

## 9. Comparison

| # | Method | Schema type | Returns | Runtime validation | Retry on bad output | When to use |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | `with_structured_output` + `function_calling` | Pydantic (also TypedDict/JSON Schema) | `BaseModel` | yes (Pydantic) | raise/parse error | Default choice on OpenAI-compatible endpoints |
| 2 | `with_structured_output` + `TypedDict` | `TypedDict` | `dict` | no | raise/parse error | Lightweight shape without validation |
| 3 | `with_structured_output` + JSON Schema | raw JSON Schema dict | `dict` | no | raise/parse error | Interop with external schema definitions |
| 4 | `with_structured_output` + `json_mode` | Pydantic + schema in prompt | `BaseModel` | yes (Pydantic) | raise/parse error | Endpoints without tool calling |
| 5 | `include_raw=True` | any of the above | dict with `raw`, `parsed`, `parsing_error` | depends on schema | manual | Need token usage or graceful failure handling |
| 6 | `create_agent` + `ToolStrategy` | Pydantic / TypedDict / dataclass / JSON Schema | structured response in agent state | yes (for Pydantic) | yes (`handle_errors=True` default) | Building an agent; want automatic retries |
| 7 | `prompt` + model + `PydanticOutputParser` | Pydantic | `BaseModel` | yes (Pydantic) | no (use `with_retry`) | Fallback when `with_structured_output` is unavailable |

The three `method` values of `with_structured_output`:

| Method | What it sends | What you get back | Provider support |
| --- | --- | --- | --- |
| `function_calling` (default for many integrations varies) | schema as a tool | text plus structured tool arguments | broadest — most OpenAI-compatible APIs |
| `json_schema` | full schema via `response_format` | schema-enforced JSON | only providers with native structured output |
| `json_mode` | request for valid JSON only | valid JSON, schema must be in prompt | providers supporting `response_format: json_object` |

---

## 10. Caveats and troubleshooting

### `json_schema` fails or returns the wrong shape

On MiniMax (and many OpenAI-compatible endpoints), the default `method="json_schema"` ignores the schema — the model returned just `4`, and Pydantic raised:

```text
ValidationError: Input should be an object [type=model_type, input_value=4, input_type=int]
```

Fix: pass `method="function_calling"` explicitly. Test all three methods once against your own endpoint; it takes two minutes.

### `json_mode` returns JSON that doesn't match the schema

`json_mode` only guarantees syntax, not keys. Describe the fields clearly in the system/user prompt, or switch to `function_calling`.

### Parsing failures are exceptions

Wrap calls in `try/except`, or use `include_raw=True` to inspect `parsing_error` and `raw` without raising. With an agent, `ToolStrategy(handle_errors=True)` retries automatically on validation errors.

### Model refusals

Models report safety refusals as a response rather than an error. `with_structured_output` raises `ModelRefusalError` from `langchain_core.exceptions` (or places it in `parsing_error` with `include_raw=True`). For agents, add `ModelRefusalMiddleware` if you want refusals raised as `ModelRefusalError`.

### Non-determinism in tutorial outputs

The `explanation` string is free-form and will differ across runs and models. To verify independently, run the full scripts: their `assert` lines check `result == 4` and a valid confidence value.

---

## 11. What to take away

- **Start with Pydantic + `with_structured_output(..., method="function_calling")`** for direct model calls.
- **Use `create_agent` + `ToolStrategy`** when the call is part of an agent — you get retries on validation errors.
- **`json_mode` guarantees JSON, not your schema** — describe the fields in the prompt.
- **`json_schema` depends on provider support** — test it, and pin `function_calling` when in doubt.
- **Use `include_raw=True`** when you need raw messages, token usage, or graceful parse-failure handling.
- **Keep `PydanticOutputParser`** in your toolbox for endpoints that can't do structured output at all, but remember chains there don't retry for you.
- **Make your outputs verifiable** — assert on the fields that matter so you notice when a provider changes behavior.

---
title: "Langchain quick start guide"
description: "Most of the things you should learn on day 1 of your langchain journey"
date: 2026-12-29
sidebar:
  order: 2
---

# Langchain

> **Audience:** Anyone who want to learn langchain to interact with LLM providers, get structured output, implement tool calling and create simple agents

Part of the [LangChain course](/langchain/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output shown above it.

This is the broad sweep - the things worth knowing on day one. Every full script talks to an OpenAI-compatible endpoint, configured through `.env`, so **no credential ever appears in a source file or in an article**. The model id and the base URL are read from the environment and never printed.

---

## Table of Contents

1. [Setup](#1-setup)
2. [How to use langchain to invoke an LLM ?](#2-how-to-use-langchain-to-invoke-an-llm-)
3. [Message types in langchain](#3-message-types-in-langchain)
4. [Using Ollama instead](#4-using-ollama-instead)
5. [Using prompt templates](#5-using-prompt-templates)
6. [How to do few shot prompting](#6-how-to-do-few-shot-prompting)
7. [Generate structured response using langchain](#7-generate-structured-response-using-langchain)
8. [Traces in langchain](#8-traces-in-langchain)
9. [Callback handlers](#9-callback-handlers)
10. [Runnables ?](#10-runnables-)
11. [Where to go next](#where-to-go-next)
12. [What to take away](#what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.10 or newer
- [uv](https://docs.astral.sh/uv/) (or pip/venv — the imports are the same)
- An OpenAI-compatible API endpoint and API key (the Ollama alternative in section 4 needs a local Ollama server instead)

### Install dependencies

```bash
uv init langchain-quick-start-demo
cd langchain-quick-start-demo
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

Every full script loads `.env` with `load_dotenv()` and builds the model the same way:

```python
model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)
```

This works with any OpenAI-compatible provider — change only the three `.env` values.

These notes are based on the following packages:

- `langchain==1.5.2`
- `langchain-openai==1.8.3`
- `langchain-core==1.8.5`

:::note
Model wording can vary between runs, and stream chunk boundaries and counts can differ. The expected outputs below are from actual runs of the full scripts; each full script has `assert` lines for deterministic verification. Focus snippets assume the shared `model` setup above and any helper functions defined in the corresponding full script.
:::

---

## 2. How to use langchain to invoke an LLM ?

`00_invoke.py` — focus on what `invoke()` returns:

```python
reply = model.invoke("What is the meaning of life?")
print(type(reply).__name__)   # AIMessage
print(reply.type)             # ai
print(reply.content[:80])
```

Expected output (`uv run 00_invoke.py`, reply wording varies, full script below):

```text
type: AIMessage
message type: ai
content type: str
reply: There is no single, universally accepted answer. Some traditions say life has a
terse reply: Purpose
temperature: None
max_tokens: None
```

What to notice:

- `invoke()` takes one input and returns one output, and the output is a **message** (`AIMessage`), not a string.
- `.type` is `"ai"` and `.content` is a `str` for plain-text replies. The message `.id` is what links a tool call to its result later.
- Passing a list with a `SystemMessage` and a `HumanMessage` changes the answer — the model object carries settings such as `temperature` and `max_tokens`, while the call carries the question.
- `temperature: None` and `max_tokens: None` mean the client left those settings to the provider default.

<details>
<summary>Full runnable script: <code>00_invoke.py</code></summary>

```python
import os

from dotenv import load_dotenv
from langchain_core.messages import HumanMessage, SystemMessage
from langchain_openai import ChatOpenAI

load_dotenv()

model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)

# 1. One input, one output: the reply is a message, not a string.
reply = model.invoke("What is the meaning of life?")
print("type:", type(reply).__name__)
print("message type:", reply.type)
print("content type:", type(reply.content).__name__)
print("reply:", reply.content[:80].replace("\n", " "))
assert type(reply).__name__ == "AIMessage"
assert reply.type == "ai"
assert isinstance(reply.content, str)

# 2. A system prompt changes the answer.
terse = model.invoke(
    [
        SystemMessage(content="Answer in exactly one word."),
        HumanMessage(content="What is the meaning of life?"),
    ]
)
print("terse reply:", terse.content[:40])
assert terse.content.strip()

# 3. Settings live on the client, not on the call.
print("temperature:", model.temperature)
print("max_tokens:", model.max_tokens)
```

</details>

---

## 3. Message types in langchain

`01_messages.py` — focus on constructing the four message types:

```python
messages = [
    SystemMessage(content="You are a terse assistant."),
    HumanMessage(content="Name one mineral and nothing else."),
    AIMessage(content="Quartz"),
    ToolMessage(content="It is 22C and sunny in Paris.", tool_call_id="call_1"),
]
for message in messages:
    print(f"  {message.type:10} {message.content!r}")
```

Expected output (`uv run 01_messages.py`, model reply wording varies, full script below):

```text
  system     'You are a terse assistant.'
  human      'Name one mineral and nothing else.'
  ai         'Quartz'
  tool       'It is 22C and sunny in Paris.'
reply type: AIMessage
reply: Quartz
content type: list
blocks: 2
text: 'What is the capital of France?And its population?'
tool_calls: [{'name': 'get_weather', 'args': {'city': 'Paris'}, 'id': 'call_1', 'type': 'tool_call'}]
```

What to notice:

- The four message types are `SystemMessage`, `HumanMessage`, `AIMessage` and `ToolMessage`; their `.type` values are `system`, `human`, `ai` and `tool`.
- A conversation is just a list you pass to `invoke()`. There is no `Conversation` object and no session.
- A `ToolMessage` is not sent on its own: it has to answer a tool call with a matching `tool_call_id`, or the endpoint rejects it.
- `.content` can be a list of blocks (text, image, audio). `.text` joins the text blocks into one string — notice there is no space added between them.
- An `AIMessage` can carry `tool_calls`. The model asks for the tool; something else has to run it.

<details>
<summary>Full runnable script: <code>01_messages.py</code></summary>

```python
import os

from dotenv import load_dotenv
from langchain_core.messages import AIMessage, HumanMessage, SystemMessage, ToolMessage
from langchain_openai import ChatOpenAI

load_dotenv()

model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)

# 1. The four message types.
messages = [
    SystemMessage(content="You are a terse assistant."),
    HumanMessage(content="Name one mineral and nothing else."),
    AIMessage(content="Quartz"),
    ToolMessage(content="It is 22C and sunny in Paris.", tool_call_id="call_1"),
]
for message in messages:
    print(f"  {message.type:10} {message.content!r}")
assert [m.type for m in messages] == ["system", "human", "ai", "tool"]

# 2. A conversation is just a list.
reply = model.invoke(
    [
        SystemMessage(content="You are a terse assistant."),
        HumanMessage(content="Name one mineral and nothing else."),
        AIMessage(content="Quartz"),
    ]
)
print("reply type:", type(reply).__name__)
print("reply:", reply.content[:80])
assert type(reply).__name__ == "AIMessage"

# 3. Content can be more than a string.
blocky = HumanMessage(
    content=[
        {"type": "text", "text": "What is the capital of France?"},
        {"type": "text", "text": "And its population?"},
    ]
)
print("content type:", type(blocky.content).__name__)
print("blocks:", len(blocky.content))
print("text:", repr(blocky.text))
assert isinstance(blocky.content, list) and len(blocky.content) == 2

# 4. An AI message can carry a tool call.
tool_call = AIMessage(
    content="Let me check that.",
    tool_calls=[
        {"name": "get_weather", "args": {"city": "Paris"}, "id": "call_1", "type": "tool_call"}
    ],
)
print("tool_calls:", tool_call.tool_calls)
assert tool_call.tool_calls[0]["name"] == "get_weather"
```

</details>

---

## 4. Using Ollama instead

The scripts above talk to an OpenAI-compatible endpoint. Ollama serves one, so `ChatOpenAI` works against it unchanged - point `LAB_LLM_BASE_URL` at `http://localhost:11434/v1` and put a dummy key in `LAB_LLM_API_KEY`.

If you would rather use Ollama's own client, the class is `ChatOllama` (`uv add langchain-ollama`):

```python
from langchain_ollama import ChatOllama
from langchain_core.messages import HumanMessage, SystemMessage

llm = ChatOllama(
    base_url="http://localhost:11434/",
    model="qwen3.6:35b-a3b-coding-mxfp8",
    reasoning=False,
)
reply = llm.invoke(
    [
        SystemMessage(content="You are a helpful assistant."),
        HumanMessage(content="What is the capital of France?"),
    ]
)
print(reply.content)
```

**This block is the one exception in the article.** It is not part of the lab - it needs a local Ollama server with a model pulled, so it has no measured output here. Every other example in this article has a full runnable script and measured output.

---

## 5. Using prompt templates

`02_prompts.py` — focus on building a template and filling in its variables:

```python
prompt = ChatPromptTemplate.from_messages(
    [
        ("system", "You are a {subject} teacher."),
        ("human", "Explain {concept} in one sentence."),
    ]
)
value = prompt.invoke({"subject": "chemistry", "concept": "chemical equilibrium"})
print(sorted(prompt.input_variables))
for message in value.to_messages():
    print(message.type, repr(message.content))
```

Expected output (`uv run 02_prompts.py`, model reply wording varies, full script below):

```text
type: ChatPromptTemplate
variables: ['concept', 'subject']
value type: ChatPromptValue
  system     'You are a chemistry teacher.'
  human      'Explain chemical equilibrium in one sentence.'
reply: Chemical equilibrium occurs when the forward and reverse reaction rates are equal, so reactant and p
missing variable: "Input to ChatPromptTemplate is missing variables {'concept'}.  Expected: ['concept', 'sub
```

What to notice:

- `ChatPromptTemplate` lists its `input_variables` up front, so you can check them before calling the model.
- `prompt.invoke({...})` returns a `ChatPromptValue`; `.to_messages()` shows the typed messages it will send.
- A missing variable raises `KeyError` at template time, before any model call.
- Formatting the prompt and calling the model are separate: `prompt.invoke(...)` fills the template, then `model.invoke(value)` sends it.

<details>
<summary>Full runnable script: <code>02_prompts.py</code></summary>

```python
import os

from dotenv import load_dotenv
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
        ("system", "You are a {subject} teacher."),
        ("human", "Explain {concept} in one sentence."),
    ]
)
print("type:", type(prompt).__name__)
print("variables:", sorted(prompt.input_variables))
assert sorted(prompt.input_variables) == ["concept", "subject"]

value = prompt.invoke({"subject": "chemistry", "concept": "chemical equilibrium"})
print("value type:", type(value).__name__)
for message in value.to_messages():
    print(f"  {message.type:10} {message.content!r}")
assert len(value.to_messages()) == 2

reply = model.invoke(value)
print("reply:", reply.content[:100].replace("\n", " "))
assert reply.content.strip()

try:
    prompt.invoke({"subject": "chemistry"})
except KeyError as error:
    print("missing variable:", str(error)[:90])
else:
    raise AssertionError("missing variable should raise KeyError")
```

</details>

---

## 6. How to do few shot prompting

`03_few_shot.py` — focus on adding examples as ordinary messages:

```python
prompt = ChatPromptTemplate.from_messages(
    [
        ("system", "Classify the ticket. Answer with one word."),
        ("user", "My laptop will not boot."),
        ("assistant", "Incident"),
        ("user", "{ticket}"),
    ]
)
reply = model.invoke(prompt.invoke({"ticket": "Please install Docker Desktop"}))
print(reply.content)
```

Expected output (`uv run 03_few_shot.py`, model reply wording varies, full script below):

```text
variables: ['ticket']
reply: Service Request
  system     'Classify the ticket. Answer with one word.'
  human      'Ticket: My laptop will not boot'
  ai         'Incident'
  human      'Ticket: I need access to the Finance application'
  ai         'Service Request'
  human      'Ticket: I need to upgrade the production database'
  ai         'Change Request'
  human      'Ticket: Please install Docker Desktop\nCategory:'
Every example costs tokens on every call.
```

What to notice:

- Few-shot examples are just more messages in the same list: `user`/`assistant` pairs before the real `{ticket}`.
- The model copies the pattern (for example answering with `Service Request`).
- The full script builds the examples from a list of dicts, appending real roles so the examples are messages, not text inside one string.
- Every example costs tokens on every single call. Few-shot buys accuracy with context, and context costs money.

<details>
<summary>Full runnable script: <code>03_few_shot.py</code></summary>

```python
import os

from dotenv import load_dotenv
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
        ("system", "Classify the ticket. Answer with one word."),
        ("user", "My laptop will not boot."),
        ("assistant", "Incident"),
        ("user", "I need access to the Finance app."),
        ("assistant", "Service Request"),
        ("user", "{ticket}"),
    ]
)
print("variables:", sorted(prompt.input_variables))
assert sorted(prompt.input_variables) == ["ticket"]

reply = model.invoke(prompt.invoke({"ticket": "Please install Docker Desktop"}))
print("reply:", reply.content[:60])
assert reply.content.strip()

examples = [
    {"ticket": "My laptop will not boot", "category": "Incident"},
    {"ticket": "I need access to the Finance application", "category": "Service Request"},
    {"ticket": "I need to upgrade the production database", "category": "Change Request"},
]
example_messages = []
for example in examples:
    example_messages.append(("user", f"Ticket: {example['ticket']}"))
    example_messages.append(("assistant", example["category"]))

few_shot = ChatPromptTemplate.from_messages(
    [("system", "Classify the ticket. Answer with one word.")]
    + example_messages
    + [("human", "Ticket: {ticket}\nCategory:")]
)
for message in few_shot.invoke({"ticket": "Please install Docker Desktop"}).to_messages():
    print(f"  {message.type:10} {message.content!r}")
assert len(few_shot.invoke({"ticket": "x"}).to_messages()) == 8
print("Every example costs tokens on every call.")
```

</details>

---

## 7. Generate structured response using langchain

There are two routes to a typed object from the model:

| Approach | Where the schema lives | Needs a parser / retry? |
| --- | --- | --- |
| `model.with_structured_output(Ticket)` | Sent with the request (tool/function calling) | No |
| `PydanticOutputParser` | In the prompt's `{format_instructions}` | Yes — parser and retry |

### 7.1 `with_structured_output`

`04_structured_output.py` — focus on asking the model to fill in a Pydantic model:

```python
structured = model.with_structured_output(Ticket, method="function_calling")
ticket = structured.invoke("I was charged twice and need a refund today.")
print(type(ticket).__name__, ticket.category, ticket.urgency)
```

The `Ticket` schema is defined in the full script. Expected output (`uv run 04_structured_output.py`, summary wording varies, full script below):

```text
type: Ticket
category: billing
urgency: high
summary: Customer reports being charged twice for the same transaction and is requesting a refund today.
```

What to notice:

- The schema is not a filter you apply afterwards — the model is asked to fill it in, and the result is already a validated `Ticket` instance.
- `method="function_calling"` sends the schema with the request; you don't write parser instructions or a retry loop.
- `category` and `urgency` are stable for an unambiguous ticket; `summary` wording can vary between runs.

<details>
<summary>Full runnable script: <code>04_structured_output.py</code></summary>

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


class Ticket(BaseModel):
    """A support ticket classification."""

    category: Literal["billing", "technical", "account"]
    urgency: Literal["low", "high"]
    summary: str = Field(description="One short sentence describing the issue.")


structured = model.with_structured_output(Ticket, method="function_calling")
ticket = structured.invoke("I was charged twice and need a refund today.")
print("type:", type(ticket).__name__)
print("category:", ticket.category)
print("urgency:", ticket.urgency)
print("summary:", ticket.summary)
assert isinstance(ticket, Ticket)
assert ticket.category == "billing"
assert ticket.urgency == "high"
```

</details>

### 7.2 Manual route with `PydanticOutputParser`

`04b_manual_parser.py` — focus on putting the schema in the prompt and parsing the reply:

```python
parser = PydanticOutputParser(pydantic_object=Ticket)
prompt = ChatPromptTemplate.from_messages(
    [
        ("system", "Extract ticket details.\n{format_instructions}"),
        ("human", "{ticket}"),
    ]
).partial(format_instructions=parser.get_format_instructions())
chain = prompt | model | parser
ticket = chain.invoke({"ticket": "I was charged twice and need a refund today."})
print(type(ticket).__name__, ticket.category)
```

Expected output (`uv run 04b_manual_parser.py`, model output wording varies, full script below):

```text
type: Ticket
category: billing
with retry type: Ticket
with retry category: billing
```

What to notice:

- The manual route puts the schema in the prompt via `format_instructions`, then parses the model's text with `PydanticOutputParser`.
- If the model returns text the parser cannot validate, it raises `OutputParserException`; wrapping the chain with `.with_retry(...)` makes that a recoverable event.
- `chain.with_retry(stop_after_attempt=3, retry_if_exception_type=(OutputParserException,))` retries parse failures up to three attempts.
- Compare the two routes: `with_structured_output` needs no parser or retry; the manual route trades that setup for full control over the prompt and parser.

<details>
<summary>Full runnable script: <code>04b_manual_parser.py</code></summary>

```python
import os
from typing import Literal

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


class Ticket(BaseModel):
    """A support ticket classification."""

    category: Literal["billing", "technical", "account"]
    urgency: Literal["low", "high"]
    summary: str = Field(description="One short sentence describing the issue.")


parser = PydanticOutputParser(pydantic_object=Ticket)
prompt = ChatPromptTemplate.from_messages(
    [
        ("system", "Extract ticket details.\n{format_instructions}"),
        ("human", "{ticket}"),
    ]
).partial(format_instructions=parser.get_format_instructions())
chain = prompt | model | parser

ticket = chain.invoke({"ticket": "I was charged twice and need a refund today."})
print("type:", type(ticket).__name__)
print("category:", ticket.category)
assert isinstance(ticket, Ticket)
assert ticket.category == "billing"

resilient = chain.with_retry(
    stop_after_attempt=3,
    retry_if_exception_type=(OutputParserException,),
)
ticket = resilient.invoke({"ticket": "I was charged twice and need a refund today."})
print("with retry type:", type(ticket).__name__)
print("with retry category:", ticket.category)
assert ticket.category == "billing"
```

</details>

---

## 8. Traces in langchain

`set_debug(True)` makes LangChain print every step's inputs and outputs. `set_verbose(True)` is the older global flag: it flips `get_verbose()`, but in the installed version this chain printed no extra lines from it, so use `set_debug` (or the callback handlers in the next section) when you want a visible trace.

`05_traces.py` — focus on switching debug tracing on around one call:

```python
prompt = ChatPromptTemplate.from_template("Name one {colour} fruit, nothing else.")
chain = prompt | model | StrOutputParser()

set_debug(True)
result = chain.invoke({"colour": "yellow"})
set_debug(False)
print("result:", result)
```

Expected output (`uv run 05_traces.py`, result wording varies, full script below):

```text
verbose flag on: True
verbose flag off: False
result: Banana
debug output: True
first lines:
[chain/start] [chain:RunnableSequence] Entering Chain run with input:
{
  "colour": "yellow"
}
has prompt step: True
has llm step: True
has parser step: True
```

What to notice:

- `set_debug(True)` prints `[chain/start]`, the prompt run, the LLM run, the parser run and `[chain/end]` to stdout; turn it off when done.
- The raw debug output includes timings, token counts, provider metadata and the endpoint's model id. The full script captures it, strips ANSI colours and replaces the model id/base URL before looking at it, and prints only the first lines and presence checks.
- `set_verbose(True)` / `set_verbose(False)` sets and clears the legacy global flag (`verbose flag on/off: True/False`); it did not print a trace for this chain in the installed versions above.
- Capturing with `contextlib.redirect_stdout` keeps the debug dump out of your program's normal output.

<details>
<summary>Full runnable script: <code>05_traces.py</code></summary>

```python
import contextlib
import io
import os
import re

from dotenv import load_dotenv
from langchain_core.globals import get_verbose, set_debug, set_verbose
from langchain_core.output_parsers import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate
from langchain_openai import ChatOpenAI

load_dotenv()

model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)

prompt = ChatPromptTemplate.from_template("Name one {colour} fruit, nothing else.")
chain = prompt | model | StrOutputParser()

# 1. The legacy verbose flag.
set_verbose(True)
print("verbose flag on:", get_verbose())
set_verbose(False)
print("verbose flag off:", get_verbose())

# 2. Debug prints every step's inputs and outputs.
buffer = io.StringIO()
with contextlib.redirect_stdout(buffer):
    set_debug(True)
    result = chain.invoke({"colour": "yellow"})
    set_debug(False)
text = re.sub(r"\x1b\[[0-9;]*m", "", buffer.getvalue())
text = text.replace(model.model_name, "<your-model-id>")
text = text.replace(model.openai_api_base, "<your-base-url>")
print("result:", result)
print("debug output:", bool(text.strip()))
print("first lines:")
print("\n".join(text.splitlines()[:4]))
print("has prompt step:", "prompt:ChatPromptTemplate" in text)
print("has llm step:", "llm:ChatOpenAI" in text)
print("has parser step:", "parser:StrOutputParser" in text)
assert "prompt:ChatPromptTemplate" in text and "llm:ChatOpenAI" in text
assert "parser:StrOutputParser" in text and "[chain/end]" in text
```

</details>

---

## 9. Callback handlers

Callbacks receive lifecycle events from a chain. Pass them in `config={"callbacks": [...]}` on any `invoke()`:

- `StdOutCallbackHandler` prints a short enter/finish line per run.
- `FileCallbackHandler` writes the same kind of log to a file (use it as a context manager).
- `ConsoleCallbackHandler` prints the full step-by-step trace.
- `FunctionCallbackHandler` calls your own function with each trace text chunk.

`06_callbacks.py` — focus on attaching handlers through `config`:

```python
handler = StdOutCallbackHandler()
chain.invoke({"colour": "red"}, config={"callbacks": [handler]})

lines = []
chain.invoke(
    {"colour": "green"},
    config={"callbacks": [FunctionCallbackHandler(lines.append)]},
)
print("captured any callbacks:", bool(lines))
```

The `chain` is built in the full script. Expected output (`uv run 06_callbacks.py`, full script below):

```text
== 1. stdout ==
contains Entering: True
contains Finished: True
== 2. a file ==
wrote non-empty log: True
log has entering line: True
== 3. console ==
has chain/start: True
has parser step: True
== 4. a function ==
captured any callbacks: True
```

What to notice:

- Handlers are attached per call through `config={"callbacks": [...]}` — the chain itself does not change.
- `StdOutCallbackHandler` prints `Entering new ... chain...` and `Finished chain.`; `FileCallbackHandler` writes the same events to a file and warns/deprecates if used without a context manager.
- `ConsoleCallbackHandler` emits the full `[chain/start]` … trace, including the parser step.
- `FunctionCallbackHandler` sends every trace chunk to your function (`lines.append` here). This is how you send traces to your own system — a webhook, a database, a log aggregator.
- The full script captures stdout and scrubs ANSI colours and the endpoint's model id/base URL; it prints only stable presence checks, not the raw trace.

<details>
<summary>Full runnable script: <code>06_callbacks.py</code></summary>

```python
import contextlib
import io
import os
import re
import tempfile
from pathlib import Path

from dotenv import load_dotenv
from langchain_core.callbacks import FileCallbackHandler, StdOutCallbackHandler
from langchain_core.output_parsers import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate
from langchain_core.tracers import ConsoleCallbackHandler
from langchain_core.tracers.stdout import FunctionCallbackHandler
from langchain_openai import ChatOpenAI

load_dotenv()
model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)
prompt = ChatPromptTemplate.from_template("Name one {colour} fruit, nothing else.")
chain = prompt | model | StrOutputParser()


def captured(action) -> str:
    buffer = io.StringIO()
    with contextlib.redirect_stdout(buffer):
        action()
    text = re.sub(r"\x1b\[[0-9;]*m", "", buffer.getvalue())
    for value in (model.model_name, model.openai_api_base):
        if value:
            text = text.replace(value, "<your-endpoint>")
    return text


print("== 1. stdout ==")
output = captured(lambda: chain.invoke({"colour": "red"}, config={"callbacks": [StdOutCallbackHandler()]}))
print("contains Entering:", "Entering new" in output)
print("contains Finished:", "Finished chain." in output)
assert "Entering new" in output and "Finished chain." in output
print("== 2. a file ==")
log_file = Path(tempfile.gettempdir()) / "langchain_quick_start_callbacks.log"
with FileCallbackHandler(str(log_file), mode="w") as handler:
    chain.invoke({"colour": "yellow"}, config={"callbacks": [handler]})
log_lines = [line for line in log_file.read_text().splitlines() if line.strip()]
print("wrote non-empty log:", log_file.stat().st_size > 0)
print("log has entering line:", any("Entering new" in line for line in log_lines))
assert log_lines and any("Entering new" in line for line in log_lines)
print("== 3. console ==")
output = captured(lambda: chain.invoke({"colour": "orange"}, config={"callbacks": [ConsoleCallbackHandler()]}))
print("has chain/start:", "[chain/start]" in output)
print("has parser step:", "parser:StrOutputParser" in output)
assert "[chain/start]" in output and "parser:StrOutputParser" in output
print("== 4. a function ==")
lines = []
chain.invoke({"colour": "green"}, config={"callbacks": [FunctionCallbackHandler(lines.append)]})
print("captured any callbacks:", bool(lines))
assert lines
```

</details>

Function callback handlers are extremely powerful. Think of a use case where you want to store your agent traces into a remote system: that system has exposed a webhook, anything sent to the webhook is persisted into a database, and the third party system carries on from there.

---

## 10. Runnables ?

`07_runnables.py` — focus on the pipe operator building a `RunnableSequence`:

```python
prompt = ChatPromptTemplate.from_template("Name one {colour} fruit, nothing else.")
chain = prompt | model | StrOutputParser()
print(type(chain).__name__)  # RunnableSequence
print(chain.invoke({"colour": "red"}))
```

Expected output (`uv run 07_runnables.py`, model wording and stream chunk counts/boundaries vary, full script below):

```text
type: RunnableSequence
result: Strawberry
lambda: STRAWBERRY
parallel keys: ['fact', 'poem', 'topic']
fact: The Sahara is the largest hot desert in the world, covering much of North Africa
stream chunks: 5 non-empty: 1
stream text: Apple
interface: invoke/ainvoke, stream/astream, batch/abatch, transform/atransform
```

What to notice:

- `prompt | model | StrOutputParser()` returns a `RunnableSequence`; every runnable shares the same interface — `invoke`/`ainvoke`, `stream`/`astream`, `batch`/`abatch`, `transform`/`atransform` — which is why they compose with `|`.
- `RunnableLambda` wraps a plain Python function so it gets that same interface (for example uppercasing the model's answer).
- `RunnableParallel` runs independent branches on the same input and returns a dict keyed by branch name. `RunnablePassthrough()` passes the whole input through, so `topic` is the original dict.
- `stream()` yields partial chunks. The thinking model can emit empty reasoning chunks, so filter empty chunks before counting or joining; chunk counts and boundaries vary between runs.
- `topic`, `fact` and `poem` come from three independent branches; their execution order is not the output order (the dict keys are fixed). The [Runnables lesson](/langchain/langchain-runnables/) goes deeper on each of these.

<details>
<summary>Full runnable script: <code>07_runnables.py</code></summary>

```python
import os

from dotenv import load_dotenv
from langchain_core.output_parsers import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate
from langchain_core.runnables import RunnableLambda, RunnableParallel, RunnablePassthrough
from langchain_openai import ChatOpenAI

load_dotenv()

model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)

prompt = ChatPromptTemplate.from_template("Name one {colour} fruit, nothing else.")
chain = prompt | model | StrOutputParser()
print("type:", type(chain).__name__)
fruit = chain.invoke({"colour": "red"}).strip()
print("result:", fruit)
assert type(chain).__name__ == "RunnableSequence" and fruit

shout = RunnableLambda(lambda text: text.upper())
print("lambda:", (chain | shout).invoke({"colour": "red"}))
assert shout.invoke("apple") == "APPLE"

fact_prompt = ChatPromptTemplate.from_template("State one fact about {topic}.")
poem_prompt = ChatPromptTemplate.from_template("Write a two-line poem about {topic}.")
parallel = RunnableParallel(
    topic=RunnablePassthrough(),
    fact=fact_prompt | model | StrOutputParser(),
    poem=poem_prompt | model | StrOutputParser(),
)
out = parallel.invoke({"topic": "the Sahara desert"})
print("parallel keys:", sorted(out))
print("fact:", out["fact"][:80])
assert sorted(out) == ["fact", "poem", "topic"]

chunks = list(chain.stream({"colour": "red"}))
text_chunks = [chunk for chunk in chunks if chunk]
print("stream chunks:", len(chunks), "non-empty:", len(text_chunks))
print("stream text:", "".join(text_chunks).strip()[:60])
assert text_chunks and "".join(text_chunks).strip()
print("interface: invoke/ainvoke, stream/astream, batch/abatch, transform/atransform")
```

</details>

That is the whole interface. The [Runnables lesson](/langchain/langchain-runnables/) goes deeper on each of these.

---

## Where to go next

| If you want | Read |
| --- | --- |
| what is actually travelling to the model | [Messages](/langchain/02-messages/) |
| a typed object back | [Structured output](/langchain/05-structured-output/) |
| the model to call your code | [Tools](/langchain/10-tools/) |
| a loop that calls your code | [Agents](/langchain/11-agents/) |
| the plumbing around that loop | [Middleware](/langchain/12-middleware/) |
| retrieval, and what it costs | [RAG](/langchain/09-rag/) |

---

## What to take away

- `model.invoke(...)` sends one input and returns one `AIMessage`; conversations are just lists of typed messages.
- `ChatPromptTemplate` separates prompt formatting from the model call; missing variables fail fast with `KeyError`.
- Few-shot prompting is examples as extra `user`/`assistant` messages, paid for in tokens on every call.
- `with_structured_output(Schema)` returns a validated Pydantic object directly; the manual parser route needs `format_instructions`, a parser, and retry handling.
- `set_debug(True)` and callback handlers make chain steps visible; capture and scrub provider metadata before publishing trace output.
- `|` composes Runnables into a `RunnableSequence`, and every Runnable shares `invoke`, `batch`, `stream` and their async equivalents.

---
title: Langchain quick start guide
description: Most of the things you should learn on day 1 of your langchain journey
date: 2026-11-22
sidebar:
  order: 2
---

# Langchain

> **Audience:** Anyone who want to learn langchain to interact with LLM providers, get structured output, implement tool calling and create simple agents

Part of the [LangChain course](/langchain/00-course-map/). This is the broad sweep - the things worth knowing on day one. Eight scripts in `course/22_quick_start/`. **Every lesson below shows the whole script**, so you can copy one block into a file and run it - the command is printed above it.

Every script talks to an OpenAI-compatible endpoint, configured through `.env`, so **no credential ever appears in a source file or in an article**. The model id and the base URL are printed as placeholders.

These notes are based on the following packages:

- `langchain==1.5.2`
- `langchain-openai==1.8.3`
- `langchain-core==1.8.5`

---

## Table of Contents

1. [How to use langchain to invoke an LLM ?](#1-how-to-use-langchain-to-invoke-an-llm-)
2. [Message types in langchain](#2-message-types-in-langchain)
3. [Using Ollama instead](#3-using-ollama-instead)
4. [Using prompt templates](#4-using-prompt-templates)
5. [How to do few shot prompting](#5-how-to-do-few-shot-prompting)
6. [Generate structured response using langchain](#6-generate-structured-response-using-langchain)
7. [Traces in langchain](#7-traces-in-langchain)
8. [Callback handlers](#8-callback-handlers)
9. [Runnables ?](#9-runnables-)

---

## 1. How to use langchain to invoke an LLM ?

The script - `course/22_quick_start/00_invoke.py`:

```bash
uv run python course/22_quick_start/00_invoke.py
```

```python
"""Day one: calling a model.

    uv run python course/22_quick_start/00_invoke.py
"""

from __future__ import annotations

from _common import chat_model


def main() -> None:
    # --- 1. the call --------------------------------------------------------
    print("== 1. the call ==")
    model = chat_model()
    reply = model.invoke("What is the meaning of life?")
    print("  type ->", type(reply).__name__)
    print("  reply ->", reply.content[:160])
    print("  invoke() takes one input and returns one output.")

    # --- 2. the reply is a message ---------------------------------------------
    print("\n== 2. the reply is a message ==")
    print("  .type    ->", reply.type)
    print("  .content ->", type(reply.content).__name__)
    print("  .id      ->", reply.id)
    print("  The id is what links a tool call to its result later.")

    # --- 3. a system prompt changes the answer ----------------------------------
    print("\n== 3. a system prompt changes the answer ==")
    from langchain_core.messages import HumanMessage, SystemMessage

    reply = model.invoke(
        [
            SystemMessage(content="Answer in exactly one word."),
            HumanMessage(content="What is the meaning of life?"),
        ]
    )
    print("  reply ->", reply.content[:120])

    # --- 4. the settings are on the client, not the call -----------------------
    print("\n== 4. the settings are on the client, not the call ==")
    print("  temperature ->", model.temperature)
    print("  max_tokens ->", model.max_tokens)
    print("  The model object carries the settings. The call carries the")
    print("  question.")


if __name__ == "__main__":
    main()
```

```
== 1. the call ==
  type -> AIMessage
  reply -> There is no single, universally accepted answer to “What is the meaning of life?” Different frameworks answer it differently:

- **Biological meaning:** Life ex
  invoke() takes one input and returns one output.

== 2. the reply is a message ==
  .type    -> ai
  .content -> str
  .id      -> lc_run--01a258f9-3a13-7220-8d6d-53cce6c2207a-0
  The id is what links a tool call to its result later.

== 3. a system prompt changes the answer ==
  reply -> Purpose

== 4. the settings are on the client, not the call ==
  temperature -> 0.0
  max_tokens -> None
  The model object carries the settings. The call carries the
  question.
```

`invoke()` takes one input and returns one output, and the output is a message - not a string.

---

## 2. Message types in langchain

The script - `course/22_quick_start/01_messages.py`:

```bash
uv run python course/22_quick_start/01_messages.py
```

```python
"""Day one: the message types.

    uv run python course/22_quick_start/01_messages.py
"""

from __future__ import annotations

from langchain_core.messages import AIMessage, HumanMessage, SystemMessage, ToolMessage

from _common import chat_model


def main() -> None:
    # --- 1. the four types ----------------------------------------------------
    print("== 1. the four types ==")
    messages = [
        SystemMessage(content="You are a terse assistant."),
        HumanMessage(content="Name one mineral and nothing else."),
        AIMessage(content="Quartz"),
        ToolMessage(content="It is 22C and sunny in Paris.", tool_call_id="call_1"),
    ]
    for message in messages:
        print(f"  {message.type:10} {message.content!r}")

    # --- 2. a conversation is a list --------------------------------------------
    print("\n== 2. a conversation is a list ==")
    model = chat_model()
    reply = model.invoke(
        [
            SystemMessage(content="You are a terse assistant."),
            HumanMessage(content="Name one mineral and nothing else."),
            AIMessage(content="Quartz"),
        ]
    )
    print("  type ->", type(reply).__name__)
    print("  reply ->", reply.content[:120])
    print("  You pass a list in and you get a list back. There is no")
    print("  Conversation object and no session.")
    print("  A ToolMessage is not sent on its own: it has to answer a tool")
    print("  call, or the endpoint rejects it.")

    # --- 3. content can be more than a string ------------------------------------
    print("\n== 3. content can be more than a string ==")
    blocky = HumanMessage(
        content=[
            {"type": "text", "text": "What is the capital of France?"},
            {"type": "text", "text": "And its population?"},
        ]
    )
    print("  type(content) ->", type(blocky.content).__name__)
    print("  len(content)  ->", len(blocky.content))
    print("  .text         ->", repr(blocky.text))
    print("  A block can carry an image or an audio file as well as text.")

    # --- 4. an AI message can carry a tool call ------------------------------------
    print("\n== 4. an AI message can carry a tool call ==")
    tool_call = AIMessage(
        content="Let me check that.",
        tool_calls=[
            {
                "name": "get_weather",
                "args": {"city": "Paris"},
                "id": "call_1",
                "type": "tool_call",
            }
        ],
    )
    print("  content    ->", tool_call.content)
    print("  tool_calls ->", tool_call.tool_calls)
    print("  The model asks for the tool. Something else has to run it.")


if __name__ == "__main__":
    main()
```

```
== 1. the four types ==
  system     'You are a terse assistant.'
  human      'Name one mineral and nothing else.'
  ai         'Quartz'
  tool       'It is 22C and sunny in Paris.'

== 2. a conversation is a list ==
  type -> AIMessage
  reply -> Halite
  You pass a list in and you get a list back. There is no
  Conversation object and no session.
  A ToolMessage is not sent on its own: it has to answer a tool
  call, or the endpoint rejects it.

== 3. content can be more than a string ==
  type(content) -> list
  len(content)  -> 2
  .text         -> 'What is the capital of France?And its population?'
  A block can carry an image or an audio file as well as text.

== 4. an AI message can carry a tool call ==
  content    -> Let me check that.
  tool_calls -> [{'name': 'get_weather', 'args': {'city': 'Paris'}, 'id': 'call_1', 'type': 'tool_call'}]
  The model asks for the tool. Something else has to run it.
```

A `ToolMessage` is not sent on its own: it has to answer a tool call, or the endpoint rejects it.

---

## 3. Using Ollama instead

The scripts above talk to an OpenAI-compatible endpoint. Ollama serves one, so `ChatOpenAI` works against it unchanged - point `LAB_LLM_BASE_URL` at `http://localhost:11434/v1` and put a dummy key in `LAB_LLM_API_KEY`.

If you would rather use Ollama's own client, the class is `ChatOllama`:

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

**This block is the one exception in the article.** It is not part of the lab - it needs a local Ollama server with a model pulled, so it has no measured output here. Everything else in this article is a script you can run.

---

## 4. Using prompt templates

The script - `course/22_quick_start/02_prompts.py`:

```bash
uv run python course/22_quick_start/02_prompts.py
```

```python
"""Day one: prompt templates.

    uv run python course/22_quick_start/02_prompts.py
"""

from __future__ import annotations

from langchain_core.prompts import ChatPromptTemplate

from _common import chat_model


def main() -> None:
    # --- 1. build a prompt ----------------------------------------------------
    print("== 1. build a prompt ==")
    prompt = ChatPromptTemplate.from_messages(
        [
            ("system", "You are a {subject} teacher."),
            ("human", "Explain me about {concept}"),
        ]
    )
    print("  type      ->", type(prompt).__name__)
    print("  variables ->", sorted(prompt.input_variables))

    # --- 2. fill it in --------------------------------------------------------
    print("\n== 2. fill it in ==")
    value = prompt.invoke(
        {"subject": "chemistry", "concept": "chemical equilibrium"}
    )
    print("  type ->", type(value).__name__)
    for message in value.to_messages():
        print(f"   {message.type:10} {message.content!r}")

    # --- 3. send it to the model -----------------------------------------------
    print("\n== 3. send it to the model ==")
    model = chat_model()
    reply = model.invoke(
        prompt.invoke({"subject": "chemistry", "concept": "chemical equilibrium"})
    )
    print("  reply ->", reply.content[:200])

    # --- 4. a missing variable is an error --------------------------------------
    print("\n== 4. a missing variable is an error ==")
    try:
        prompt.invoke({"subject": "chemistry"})
    except KeyError as error:
        print("   KeyError ->", str(error)[:110])
    print("  The template lists its variables up front, so you can check")
    print("  before you call.")


if __name__ == "__main__":
    main()
```

```
== 1. build a prompt ==
  type      -> ChatPromptTemplate
  variables -> ['concept', 'subject']

== 2. fill it in ==
  type -> ChatPromptValue
   system     'You are a chemistry teacher.'
   human      'Explain me about chemical equilibrium'

== 3. send it to the model ==
  reply -> ## What is chemical equilibrium?

**Chemical equilibrium** is the condition in a reversible reaction where:

- The forward reaction and reverse reaction continue at the **same rate**.
- The concentrat

== 4. a missing variable is an error ==
   KeyError -> "Input to ChatPromptTemplate is missing variables {'concept'}.  Expected: ['concept', 'subject'] Received: ['s
  The template lists its variables up front, so you can check
  before you call.
```

---

## 5. How to do few shot prompting

The script - `course/22_quick_start/03_few_shot.py`:

```bash
uv run python course/22_quick_start/03_few_shot.py
```

```python
"""Day one: few-shot prompting.

    uv run python course/22_quick_start/03_few_shot.py
"""

from __future__ import annotations

from langchain_core.prompts import ChatPromptTemplate

from _common import chat_model


def main() -> None:
    # --- 1. examples as plain messages ------------------------------------------
    print("== 1. examples as plain messages ==")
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
    print("  variables ->", sorted(prompt.input_variables))
    print("  The examples are just more messages in the same list.")

    # --- 2. the model copies the pattern -------------------------------------------
    print("\n== 2. the model copies the pattern ==")
    model = chat_model()
    reply = model.invoke(prompt.invoke({"ticket": "Please install Docker Desktop"}))
    print("  reply ->", reply.content[:120])

    # --- 3. building the examples from data ------------------------------------------
    print("\n== 3. building the examples from data ==")
    examples = [
        {"ticket": "My laptop will not boot", "category": "Incident"},
        {"ticket": "I need access to the Finance application", "category": "Service Request"},
        {"ticket": "I need to upgrade the production database", "category": "Change Request"},
    ]

    # Build the examples as real messages, with real roles.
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
        print(f"   {message.type:10} {message.content!r}")

    # --- 4. the trade-off -------------------------------------------------------------
    print("\n== 4. the trade-off ==")
    print("  Every example costs tokens on every single call.")
    print("  Few-shot buys accuracy with context - and context costs money.")


if __name__ == "__main__":
    main()
```

```
== 1. examples as plain messages ==
  variables -> ['ticket']
  The examples are just more messages in the same list.

== 2. the model copies the pattern ==
  reply -> Service Request

== 3. building the examples from data ==
   system     'Classify the ticket. Answer with one word.'
   human      'Ticket: My laptop will not boot'
   ai         'Incident'
   human      'Ticket: I need access to the Finance application'
   ai         'Service Request'
   human      'Ticket: I need to upgrade the production database'
   ai         'Change Request'
   human      'Ticket: Please install Docker Desktop\nCategory:'

== 4. the trade-off ==
  Every example costs tokens on every single call.
  Few-shot buys accuracy with context - and context costs money.
```

---

## 6. Generate structured response using langchain

The script - `course/22_quick_start/04_structured_output.py`:

```bash
uv run python course/22_quick_start/04_structured_output.py
```

```python
"""Day one: structured output, two ways.

    uv run python course/22_quick_start/04_structured_output.py
"""

from __future__ import annotations

from typing import Literal

from langchain_core.exceptions import OutputParserException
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


INCIDENT = (
    "Production database is unavailable.\n"
    "All application users are unable to access the system.\n"
    "The database server is not responding."
)


def main() -> None:
    model = chat_model()

    # --- 1. the schema travels with the request ---------------------------------------
    print("== 1. the schema travels with the request ==")
    structured = model.with_structured_output(IncidentAnalysis, method="function_calling")
    result = structured.invoke(INCIDENT)
    print("  type ->", type(result).__name__)
    print("  category ->", result.category)
    print("  priority ->", result.priority)
    print("  summary  ->", result.summary[:90])
    print("  The schema is not a filter you apply afterwards - the model is")
    print("  asked to fill it in.")

    # --- 2. the manual route ------------------------------------------------------------
    print("\n== 2. the manual route ==")
    parser = PydanticOutputParser(pydantic_object=IncidentAnalysis)
    prompt = ChatPromptTemplate.from_messages(
        [
            ("system", "Extract incident details.\n{format_instructions}"),
            ("human", "{incident}"),
        ]
    ).partial(format_instructions=parser.get_format_instructions())

    chain = prompt | model | parser
    try:
        parsed = chain.invoke({"incident": INCIDENT})
        print("  ok ->", type(parsed).__name__)
        print("  category ->", parsed.category)
    except OutputParserException as error:
        print("  FAILED ->", type(error).__name__)
        print("     ", str(error).splitlines()[0][:150])

    # --- 3. and a retry, which is what makes it reliable -----------------------------------
    print("\n== 3. and a retry, which is what makes it reliable ==")
    resilient = chain.with_retry(
        stop_after_attempt=3,
        retry_if_exception_type=(OutputParserException,),
    )
    parsed = resilient.invoke({"incident": INCIDENT})
    print("  ok ->", type(parsed).__name__)
    print("  category ->", parsed.category)
    print("  A parse failure is a normal, recoverable event.")

    # --- 4. which one to use -------------------------------------------------------------------
    print("\n== 4. which one to use ==")
    print("  method='function_calling' - the schema travels with the request. No")
    print("  parser, no retry, no prompt instructions.")
    print("  The manual route - the schema is in the prompt, and you need a")
    print("  parser and a retry.")


if __name__ == "__main__":
    main()
```

```
== 1. the schema travels with the request ==
  type -> IncidentAnalysis
  category -> database
  priority -> P1
  summary  -> The production database server is down or unresponsive to connections, causing a complete 
  The schema is not a filter you apply afterwards - the model is
  asked to fill it in.

== 2. the manual route ==
  ok -> IncidentAnalysis
  category -> database

== 3. and a retry, which is what makes it reliable ==
  ok -> IncidentAnalysis
  category -> database
  A parse failure is a normal, recoverable event.

== 4. which one to use ==
  method='function_calling' - the schema travels with the request. No
  parser, no retry, no prompt instructions.
  The manual route - the schema is in the prompt, and you need a
  parser and a retry.
```

---

## 7. Traces in langchain

The script - `course/22_quick_start/05_traces.py`:

```bash
uv run python course/22_quick_start/05_traces.py
```

```python
"""Day one: watching a chain run.

    uv run python course/22_quick_start/05_traces.py
"""

from __future__ import annotations

from langchain_core.globals import set_debug, set_verbose
from langchain_core.output_parsers import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate

from _common import capture_stdout, chat_model


def main() -> None:
    model = chat_model()
    prompt = ChatPromptTemplate.from_template("Name one {colour} fruit, nothing else.")
    chain = prompt | model | StrOutputParser()

    # --- 1. verbose: one line per run ---------------------------------------------------
    print("== 1. verbose ==")
    set_verbose(True)
    chain.invoke({"colour": "red"})
    set_verbose(False)
    print("  One line per run. That is all set_verbose gives you.")

    # --- 2. debug: everything -------------------------------------------------------------
    print("\n== 2. debug ==")
    set_debug(True)
    print("  debug is on. Everything below is printed by LangChain.")
    # LangChain prints its trace with terminal colours, and the raw provider
    # response in it carries the endpoint's own model id. The script captures
    # the output, tidies it, and prints it back.
    print(capture_stdout(lambda: chain.invoke({"colour": "yellow"}), model), end="")
    set_debug(False)
    print("  debug is off again.")


if __name__ == "__main__":
    main()
```

```
== 1. verbose ==
  One line per run. That is all set_verbose gives you.

== 2. debug ==
  debug is on. Everything below is printed by LangChain.
[chain/start] [chain:RunnableSequence] Entering Chain run with input:
{
  "colour": "yellow"
}
[chain/start] [chain:RunnableSequence > prompt:ChatPromptTemplate] Entering Prompt run with input:
{
  "colour": "yellow"
}
[chain/end] [chain:RunnableSequence > prompt:ChatPromptTemplate] [1ms] Exiting Prompt run with output:
[outputs]
[llm/start] [chain:RunnableSequence > llm:ChatOpenAI] Entering LLM run with input:
{
  "prompts": [
    "Human: Name one yellow fruit, nothing else."
  ]
}
[llm/end] [chain:RunnableSequence > llm:ChatOpenAI] [6.37s] Exiting LLM run with output:
{
  "generations": [
    [
      {
        "text": "Banana",
        "generation_info": {
          "finish_reason": "stop",
          "logprobs": null
        },
        "type": "ChatGeneration",
        "message": {
          "lc": 1,
          "type": "constructor",
          "id": [
            "langchain",
            "schema",
            "messages",
            "AIMessage"
          ],
          "kwargs": {
            "content": "Banana",
            "additional_kwargs": {
              "refusal": null
            },
            "response_metadata": {
              "token_usage": {
                "completion_tokens": 27,
                "prompt_tokens": 211,
                "total_tokens": 238,
                "completion_tokens_details": {
                  "accepted_prediction_tokens": null,
                  "audio_tokens": null,
                  "reasoning_tokens": 22,
                  "rejected_prediction_tokens": null,
                  "text_tokens": null
                },
                "prompt_tokens_details": {
                  "audio_tokens": null,
                  "cache_write_tokens": null,
                  "cached_tokens": 0,
                  "image_tokens": null,
                  "text_tokens": null
                },
                "total_characters": 0
              },
              "model_provider": "openai",
              "model_name": "<your-model-id>",
              "system_fingerprint": null,
              "id": "076806a1f23ebbafd3be0841a37fe181",
              "finish_reason": "stop",
              "logprobs": null
            },
            "type": "ai",
            "id": "lc_run--01a258fa-aea0-736c-8f4c-b076dcbed4ba-0",
            "usage_metadata": {
              "input_tokens": 211,
              "output_tokens": 27,
              "total_tokens": 238,
              "input_token_details": {
                "cache_read": 0
              },
              "output_token_details": {
                "reasoning": 22
              }
            },
            "tool_calls": [],
            "invalid_tool_calls": []
          }
        }
      }
    ]
  ],
  "llm_output": {
    "token_usage": {
      "completion_tokens": 27,
      "prompt_tokens": 211,
      "total_tokens": 238,
      "completion_tokens_details": {
        "accepted_prediction_tokens": null,
        "audio_tokens": null,
        "reasoning_tokens": 22,
        "rejected_prediction_tokens": null,
        "text_tokens": null
      },
      "prompt_tokens_details": {
        "audio_tokens": null,
        "cache_write_tokens": null,
        "cached_tokens": 0,
        "image_tokens": null,
        "text_tokens": null
      },
      "total_characters": 0
    },
    "model_provider": "openai",
    "model_name": "<your-model-id>",
    "system_fingerprint": null,
    "id": "076806a1f23ebbafd3be0841a37fe181"
  },
  "run": null,
  "type": "LLMResult"
}
[chain/start] [chain:RunnableSequence > parser:StrOutputParser] Entering Parser run with input:
[inputs]
[chain/end] [chain:RunnableSequence > parser:StrOutputParser] [0ms] Exiting Parser run with output:
{
  "output": "Banana"
}
[chain/end] [chain:RunnableSequence] [6.37s] Exiting Chain run with output:
{
  "output": "Banana"
}
  debug is off again.
```

---

## 8. Callback handlers

The script - `course/22_quick_start/06_callbacks.py`:

```bash
uv run python course/22_quick_start/06_callbacks.py
```

```python
"""Day one: the callback handlers.

    uv run python course/22_quick_start/06_callbacks.py
"""

from __future__ import annotations

import tempfile
from pathlib import Path

from langchain_core.callbacks import FileCallbackHandler, StdOutCallbackHandler
from langchain_core.output_parsers import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate
from langchain_core.tracers import ConsoleCallbackHandler

from _common import capture_stdout, chat_model, plain


def main() -> None:
    model = chat_model()
    prompt = ChatPromptTemplate.from_template("Name one {colour} fruit, nothing else.")
    chain = prompt | model | StrOutputParser()

    # --- 1. stdout: one line per run -----------------------------------------------
    print("== 1. stdout ==")
    print("  (the next lines come from the handler, not from this script)")
    handler = StdOutCallbackHandler()
    print(capture_stdout(lambda: chain.invoke({"colour": "red"}, config={"callbacks": [handler]}), model), end="")

    # --- 2. a file ---------------------------------------------------------------------
    print("\n== 2. a file ==")
    log_file = Path(tempfile.gettempdir()) / "langchain_course_quick_start.log"
    # FileCallbackHandler wants a context manager - without one it is
    # deprecated, and the warning prints the path of the Python
    # installation, which is not portable.
    with FileCallbackHandler(str(log_file), mode="w") as file_handler:
        chain.invoke({"colour": "yellow"}, config={"callbacks": [file_handler]})
    print("  wrote", log_file.stat().st_size, "bytes to", log_file.name)
    for line in log_file.read_text().splitlines():
        if line.strip():
            print("   ", plain(line[:110], model))
            break

    # --- 3. the full console handler ------------------------------------------------------
    print("\n== 3. the full console handler ==")
    print("  (this prints the inputs and outputs of every step)")
    console = ConsoleCallbackHandler()
    print(capture_stdout(lambda: chain.invoke({"colour": "orange"}, config={"callbacks": [console]}), model), end="")

    # --- 4. a function ------------------------------------------------------------------------
    print("\n== 4. a function ==")
    from langchain_core.tracers.stdout import FunctionCallbackHandler

    lines: list[str] = []

    def write(text: str) -> None:
        lines.append(text)

    function_handler = FunctionCallbackHandler(write)
    chain.invoke({"colour": "green"}, config={"callbacks": [function_handler]})
    print("  captured", len(lines), "lines")
    print("  A function handler is how you send traces to your own system -")
    print("  a webhook, a database, a log aggregator.")


if __name__ == "__main__":
    main()
```

```
== 1. stdout ==
  (the next lines come from the handler, not from this script)


> Entering new RunnableSequence chain...


> Entering new ChatPromptTemplate chain...

> Finished chain.


> Entering new StrOutputParser chain...

> Finished chain.

> Finished chain.

== 2. a file ==
  wrote 187 bytes to langchain_course_quick_start.log
    > Entering new RunnableSequence chain...

== 3. the full console handler ==
  (this prints the inputs and outputs of every step)
[chain/start] [chain:RunnableSequence] Entering Chain run with input:
{
  "colour": "orange"
}
[chain/start] [chain:RunnableSequence > prompt:ChatPromptTemplate] Entering Prompt run with input:
{
  "colour": "orange"
}
[chain/end] [chain:RunnableSequence > prompt:ChatPromptTemplate] [0ms] Exiting Prompt run with output:
[outputs]
[llm/start] [chain:RunnableSequence > llm:ChatOpenAI] Entering LLM run with input:
{
  "prompts": [
    "Human: Name one orange fruit, nothing else."
  ]
}
[llm/end] [chain:RunnableSequence > llm:ChatOpenAI] [1.17s] Exiting LLM run with output:
{
  "generations": [
    [
      {
        "text": "Orange",
        "generation_info": {
          "finish_reason": "stop",
          "logprobs": null
        },
        "type": "ChatGeneration",
        "message": {
          "lc": 1,
          "type": "constructor",
          "id": [
            "langchain",
            "schema",
            "messages",
            "AIMessage"
          ],
          "kwargs": {
            "content": "Orange",
            "additional_kwargs": {
              "refusal": null
            },
            "response_metadata": {
              "token_usage": {
                "completion_tokens": 22,
                "prompt_tokens": 210,
                "total_tokens": 232,
                "completion_tokens_details": {
                  "accepted_prediction_tokens": null,
                  "audio_tokens": null,
                  "reasoning_tokens": 18,
                  "rejected_prediction_tokens": null,
                  "text_tokens": null
                },
                "prompt_tokens_details": {
                  "audio_tokens": null,
                  "cache_write_tokens": null,
                  "cached_tokens": 0,
                  "image_tokens": null,
                  "text_tokens": null
                },
                "total_characters": 0
              },
              "model_provider": "openai",
              "model_name": "<your-model-id>",
              "system_fingerprint": null,
              "id": "07680878b50b44ea5d3c064de7a1d183",
              "finish_reason": "stop",
              "logprobs": null
            },
            "type": "ai",
            "id": "lc_run--01a25901-dc8c-72a4-9f70-f773a8b87c06-0",
            "usage_metadata": {
              "input_tokens": 210,
              "output_tokens": 22,
              "total_tokens": 232,
              "input_token_details": {
                "cache_read": 0
              },
              "output_token_details": {
                "reasoning": 18
              }
            },
            "tool_calls": [],
            "invalid_tool_calls": []
          }
        }
      }
    ]
  ],
  "llm_output": {
    "token_usage": {
      "completion_tokens": 22,
      "prompt_tokens": 210,
      "total_tokens": 232,
      "completion_tokens_details": {
        "accepted_prediction_tokens": null,
        "audio_tokens": null,
        "reasoning_tokens": 18,
        "rejected_prediction_tokens": null,
        "text_tokens": null
      },
      "prompt_tokens_details": {
        "audio_tokens": null,
        "cache_write_tokens": null,
        "cached_tokens": 0,
        "image_tokens": null,
        "text_tokens": null
      },
      "total_characters": 0
    },
    "model_provider": "openai",
    "model_name": "<your-model-id>",
    "system_fingerprint": null,
    "id": "07680878b50b44ea5d3c064de7a1d183"
  },
  "run": null,
  "type": "LLMResult"
}
[chain/start] [chain:RunnableSequence > parser:StrOutputParser] Entering Parser run with input:
[inputs]
[chain/end] [chain:RunnableSequence > parser:StrOutputParser] [0ms] Exiting Parser run with output:
{
  "output": "Orange"
}
[chain/end] [chain:RunnableSequence] [1.17s] Exiting Chain run with output:
{
  "output": "Orange"
}

== 4. a function ==
  captured 8 lines
  A function handler is how you send traces to your own system -
  a webhook, a database, a log aggregator.
```

Function callback handlers are extremely powerful. Think of a use case where you want to store your agent traces into a remote system: that system has exposed a webhook, anything sent to the webhook is persisted into a database, and the third party system carries on from there.

---

## 9. Runnables ?

The script - `course/22_quick_start/07_runnables.py`:

```bash
uv run python course/22_quick_start/07_runnables.py
```

```python
"""Day one: runnables, and the pipe operator.

    uv run python course/22_quick_start/07_runnables.py
"""

from __future__ import annotations

from langchain_core.output_parsers import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate
from langchain_core.runnables import RunnableLambda, RunnableParallel, RunnablePassthrough

from _common import chat_model


def main() -> None:
    model = chat_model()
    prompt = ChatPromptTemplate.from_template("Name one {colour} fruit, nothing else.")

    # --- 1. the pipe operator ----------------------------------------------------
    print("== 1. the pipe operator ==")
    chain = prompt | model | StrOutputParser()
    print("  type   ->", type(chain).__name__)
    print("  result ->", chain.invoke({"colour": "red"}))

    # --- 2. a runnable is just a function ------------------------------------------
    print("\n== 2. a runnable is just a function ==")
    shout = RunnableLambda(lambda text: text.upper())
    print("  ", (prompt | model | StrOutputParser() | shout).invoke({"colour": "red"}))

    # --- 3. runnables in parallel -----------------------------------------------------
    print("\n== 3. runnables in parallel ==")
    fact_prompt = ChatPromptTemplate.from_template("State one fact about {topic}.")
    poem_prompt = ChatPromptTemplate.from_template("Write a two-line poem about {topic}.")
    parallel = RunnableParallel(
        topic=RunnablePassthrough(),
        fact=fact_prompt | model | StrOutputParser(),
        poem=poem_prompt | model | StrOutputParser(),
    )
    out = parallel.invoke({"topic": "the Sahara desert"})
    for key, value in out.items():
        print(f"  {key}: {value}")

    # --- 4. stream --------------------------------------------------------------------------
    print("\n== 4. stream ==")
    chunks = list((prompt | model | StrOutputParser()).stream({"colour": "red"}))
    with_text = [chunk for chunk in chunks if chunk]
    print(f"  chunks -> {len(chunks)} ({len(chunks) - len(with_text)} empty)")
    print("  The endpoint is a thinking model, so its reasoning tokens arrive")
    print("  as chunks with no text. Filter them before you count them.")
    for chunk in with_text[:3]:
        print("   ", repr(chunk))

    # --- 5. every runnable has the same interface ----------------------------------------------
    print("\n== 5. every runnable has the same interface ==")
    print("  invoke / ainvoke      run once, get one output")
    print("  stream / astream      run once, get partial outputs")
    print("  batch  / abatch       run many inputs, concurrently by default")
    print("  transform/atransform  map a stream of inputs to a stream of outputs")
    print("  That is why they compose with |.")


if __name__ == "__main__":
    main()
```

```
== 1. the pipe operator ==
  type   -> RunnableSequence
  result -> Apple

== 2. a runnable is just a function ==
   APPLE

== 3. runnables in parallel ==
  topic: {'topic': 'the Sahara desert'}
  fact: The Sahara is the largest hot desert in the world.
  poem: The Sahara stretches wide beneath the burning sun,  
Where silence sleeps and stars emerge, one by one.

== 4. stream ==
  chunks -> 5 (4 empty)
  The endpoint is a thinking model, so its reasoning tokens arrive
  as chunks with no text. Filter them before you count them.
    'Strawberry'

== 5. every runnable has the same interface ==
  invoke / ainvoke      run once, get one output
  stream / astream      run once, get partial outputs
  batch  / abatch       run many inputs, concurrently by default
  transform/atransform  map a stream of inputs to a stream of outputs
  That is why they compose with |.
```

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

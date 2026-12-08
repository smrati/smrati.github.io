---
title: "LangChain: Observability"
description: Watching a chain run - debug mode, the callback handlers, and the tags that make a trace readable
date: 2026-12-02
sidebar:
  order: 21
---

# LangChain: Observability

> **Audience:** Anyone who has debugged a chain by adding print statements and then had to delete them.

Part of the [LangChain course](/langchain/00-course-map/). Three scripts in `course/18_observability/`. **Every lesson below shows the whole script**, so you can copy one block into a file and run it - the command is printed above it.

Everything here works **without a LangSmith account** - the callback handlers are local.

---

## Table of Contents

1. [Three levels of noise](#1-three-levels-of-noise)
2. [The callback handlers](#2-the-callback-handlers)
3. [Tags and metadata](#3-tags-and-metadata)

---

## 1. Three levels of noise

| | What you get |
| --- | --- |
| `set_verbose(True)` | a one-line summary of each run |
| `set_debug(True)` | the inputs and outputs of every step |
| a callback handler | whatever you want to write |

### Debug mode

Everything LangChain does is printed. It is the fastest way to see what a chain is actually doing, and the fastest way to realise that a step you did not know about is there.

Turn it off again. Debug mode is for when something is wrong, not for production.

The script - `course/18_observability/00_debug.py`:

```bash
uv run python course/18_observability/00_debug.py
```

```python
"""Watching a chain run: debug mode and the callback handlers.

    uv run python course/18_observability/00_debug.py
"""

from __future__ import annotations

from langchain_core.globals import set_debug
from langchain_core.output_parsers import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate

from _common import capture_stdout, chat_model


def main() -> None:
    # --- 1. the three levels of noise ---------------------------------------------
    print("== 1. the three levels of noise ==")
    print("  set_verbose(True)  - a one-line summary of each run")
    print("  set_debug(True)    - the inputs and outputs of every step")
    print("  a callback handler - whatever you want to write")

    # --- 2. turn on debug ----------------------------------------------------------
    print("\n== 2. turn on debug ==")
    set_debug(True)
    print("  debug is on. Everything below is printed by LangChain.")

    model = chat_model()
    prompt = ChatPromptTemplate.from_template("Name one {colour} fruit, nothing else.")
    chain = prompt | model | StrOutputParser()

    # LangChain prints the trace with terminal colours, and the raw
    # provider response in it carries the endpoint's own model id. The
    # script captures the output, tidies it, and prints it back - so
    # what you read here is what LangChain produced, without the noise.
    print(capture_stdout(lambda: chain.invoke({"colour": "red"}), model), end="")

    # --- 3. turn it off --------------------------------------------------------------
    print("\n== 3. turn it off ==")
    set_debug(False)
    print("  debug is off again.")
    print("  The callback handlers in the next lesson give you the same")
    print("  detail, but you choose where it goes.")


if __name__ == "__main__":
    main()
```

```
== 1. the three levels of noise ==
  set_verbose(True)  - a one-line summary of each run
  set_debug(True)    - the inputs and outputs of every step
  a callback handler - whatever you want to write

== 2. turn on debug ==
  debug is on. Everything below is printed by LangChain.
[chain/start] [chain:RunnableSequence] Entering Chain run with input:
{
  "colour": "red"
}
[chain/start] [chain:RunnableSequence > prompt:ChatPromptTemplate] Entering Prompt run with input:
{
  "colour": "red"
}
[chain/end] [chain:RunnableSequence > prompt:ChatPromptTemplate] [0ms] Exiting Prompt run with output:
[outputs]
[llm/start] [chain:RunnableSequence > llm:ChatOpenAI] Entering LLM run with input:
{
  "prompts": [
    "Human: Name one red fruit, nothing else."
  ]
}
[llm/end] [chain:RunnableSequence > llm:ChatOpenAI] [1.94s] Exiting LLM run with output:
{
  "generations": [
    [
      {
        "text": "Strawberry",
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
            "content": "Strawberry",
            "additional_kwargs": {
              "refusal": null
            },
            "response_metadata": {
              "token_usage": {
                "completion_tokens": 31,
                "prompt_tokens": 210,
                "total_tokens": 241,
                "completion_tokens_details": {
                  "accepted_prediction_tokens": null,
                  "audio_tokens": null,
                  "reasoning_tokens": 25,
                  "rejected_prediction_tokens": null,
                  "text_tokens": null
                },
                "prompt_tokens_details": {
                  "audio_tokens": null,
                  "cache_write_tokens": null,
                  "cached_tokens": 128,
                  "image_tokens": null,
                  "text_tokens": null
                },
                "total_characters": 0
              },
              "model_provider": "openai",
              "model_name": "<your-model-id>",
              "system_fingerprint": null,
              "id": "0767bc0d39f7d541e292d13a6405cdef",
              "finish_reason": "stop",
              "logprobs": null
            },
            "type": "ai",
            "id": "lc_run--01a257d7-5a8f-7583-8feb-00ca2ad624ec-0",
            "usage_metadata": {
              "input_tokens": 210,
              "output_tokens": 31,
              "total_tokens": 241,
              "input_token_details": {
                "cache_read": 128
              },
              "output_token_details": {
                "reasoning": 25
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
      "completion_tokens": 31,
      "prompt_tokens": 210,
      "total_tokens": 241,
      "completion_tokens_details": {
        "accepted_prediction_tokens": null,
        "audio_tokens": null,
        "reasoning_tokens": 25,
        "rejected_prediction_tokens": null,
        "text_tokens": null
      },
      "prompt_tokens_details": {
        "audio_tokens": null,
        "cache_write_tokens": null,
        "cached_tokens": 128,
        "image_tokens": null,
        "text_tokens": null
      },
      "total_characters": 0
    },
    "model_provider": "openai",
    "model_name": "<your-model-id>",
    "system_fingerprint": null,
    "id": "0767bc0d39f7d541e292d13a6405cdef"
  },
  "run": null,
  "type": "LLMResult"
}
[chain/start] [chain:RunnableSequence > parser:StrOutputParser] Entering Parser run with input:
[inputs]
[chain/end] [chain:RunnableSequence > parser:StrOutputParser] [0ms] Exiting Parser run with output:
{
  "output": "Strawberry"
}
[chain/end] [chain:RunnableSequence] [1.95s] Exiting Chain run with output:
{
  "output": "Strawberry"
}

== 3. turn it off ==
  debug is off again.
  The callback handlers in the next lesson give you the same
  detail, but you choose where it goes.
```

The script captures that output, strips the terminal colours and the endpoint's own model id, and prints it back - so what you read here is what LangChain produced, without the noise.

---

## 2. The callback handlers

| Handler | Where it goes |
| --- | --- |
| `StdOutCallbackHandler` | one line per run, to stdout |
| `ConsoleCallbackHandler` | the full input and output of each step |
| `FileCallbackHandler` | the same, into a file |
| `FunctionCallbackHandler` | the same, into a function you write |

The script - `course/18_observability/01_callbacks.py`:

```bash
uv run python course/18_observability/01_callbacks.py
```

```python
"""The callback handlers: sending the trace somewhere you choose.

    uv run python course/18_observability/01_callbacks.py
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

    # --- 1. the handlers you get ------------------------------------------------
    print("== 1. the handlers you get ==")
    print("  StdOutCallbackHandler   - one line per run, to stdout")
    print("  ConsoleCallbackHandler  - the full input and output of each step")
    print("  FileCallbackHandler     - the same, into a file")
    print("  FunctionCallbackHandler - the same, into a function you write")
    print("  All of them work without a LangSmith account.")

    # --- 2. stdout ---------------------------------------------------------------
    print("\n== 2. stdout ==")
    print("  (the next lines come from the handler, not from this script)")
    handler = StdOutCallbackHandler()
    print(capture_stdout(lambda: chain.invoke({"colour": "red"}, config={"callbacks": [handler]}), model), end="")

    # --- 3. a file ----------------------------------------------------------------
    print("\n== 3. a file ==")
    log_file = Path(tempfile.gettempdir()) / "langchain_course_chain.log"
    file_handler = FileCallbackHandler(str(log_file), mode="w")
    chain.invoke({"colour": "yellow"}, config={"callbacks": [file_handler]})
    print("  wrote", log_file.stat().st_size, "bytes to", log_file.name)
    for line in log_file.read_text().splitlines():
        if line.strip():
            print("   ", plain(line[:110], model))
            break

    # --- 4. a function -------------------------------------------------------------
    print("\n== 4. a function ==")
    from langchain_core.tracers.stdout import FunctionCallbackHandler

    lines: list[str] = []

    def write(text: str) -> None:
        lines.append(text)

    function_handler = FunctionCallbackHandler(write)
    chain.invoke({"colour": "green"}, config={"callbacks": [function_handler]})
    print("  captured", len(lines), "lines")
    for line in lines:
        if line.strip():
            print("   ", plain(line[:110], model))
            break

    # --- 5. the full console handler -------------------------------------------------
    print("\n== 5. the full console handler ==")
    print("  (this prints the inputs and outputs of every step)")
    console = ConsoleCallbackHandler()
    print(capture_stdout(lambda: chain.invoke({"colour": "orange"}, config={"callbacks": [console]}), model), end="")


if __name__ == "__main__":
    main()
```

```
/Volumes/my_slow_dis/learning/langchain_ecosystem/langchain/.venv/lib/python3.13/site-packages/langchain_core/callbacks/manager.py:314: LangChainPendingDeprecationWarning: Using FileCallbackHandler without a context manager is deprecated. Use 'with FileCallbackHandler(...) as handler:' instead.
  event = getattr(handler, event_name)(*args, **kwargs)
== 1. the handlers you get ==
  StdOutCallbackHandler   - one line per run, to stdout
  ConsoleCallbackHandler  - the full input and output of each step
  FileCallbackHandler     - the same, into a file
  FunctionCallbackHandler - the same, into a function you write
  All of them work without a LangSmith account.

== 2. stdout ==
  (the next lines come from the handler, not from this script)


> Entering new RunnableSequence chain...


> Entering new ChatPromptTemplate chain...

> Finished chain.


> Entering new StrOutputParser chain...

> Finished chain.

> Finished chain.

== 3. a file ==
  wrote 187 bytes to langchain_course_chain.log
    > Entering new RunnableSequence chain...

== 4. a function ==
  captured 8 lines
    [chain/start] [chain:RunnableSequence] Entering Chain run with input:
{
  "colour": "

== 5. the full console handler ==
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
[llm/end] [chain:RunnableSequence > llm:ChatOpenAI] [1.22s] Exiting LLM run with output:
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
                "completion_tokens": 23,
                "prompt_tokens": 210,
                "total_tokens": 233,
                "completion_tokens_details": {
                  "accepted_prediction_tokens": null,
                  "audio_tokens": null,
                  "reasoning_tokens": 19,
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
              "id": "0767bc18b14f71ef2cdd107e39e9d473",
              "finish_reason": "stop",
              "logprobs": null
            },
            "type": "ai",
            "id": "lc_run--01a257d7-88dc-7192-912c-a715d06a7151-0",
            "usage_metadata": {
              "input_tokens": 210,
              "output_tokens": 23,
              "total_tokens": 233,
              "input_token_details": {
                "cache_read": 0
              },
              "output_token_details": {
                "reasoning": 19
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
      "completion_tokens": 23,
      "prompt_tokens": 210,
      "total_tokens": 233,
      "completion_tokens_details": {
        "accepted_prediction_tokens": null,
        "audio_tokens": null,
        "reasoning_tokens": 19,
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
    "id": "0767bc18b14f71ef2cdd107e39e9d473"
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
[chain/end] [chain:RunnableSequence] [1.22s] Exiting Chain run with output:
{
  "output": "Orange"
}
```

### A function

This is the interesting one - it is how you send traces to your own system.

**A `FunctionCallbackHandler` is not a context manager.** `FileCallbackHandler` is. That inconsistency is worth knowing before you write a `with` block around it.

### The full console handler

The inputs and outputs of every step, printed. This is what `set_debug(True)` gives you, but scoped to one call rather than global.

---

## 3. Tags and metadata

Tags and metadata are the labels that make a trace readable later.

The script - `course/18_observability/02_tags.py`:

```bash
uv run python course/18_observability/02_tags.py
```

```python
"""Tags and metadata: the labels that make a trace readable.

    uv run python course/18_observability/02_tags.py
"""

from __future__ import annotations

from langchain_core.output_parsers import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate
from langchain_core.runnables import RunnableLambda, RunnableConfig

from _common import chat_model


def main() -> None:
    model = chat_model()
    prompt = ChatPromptTemplate.from_template("Name one {colour} fruit, nothing else.")

    # --- 1. a step that reads the config ---------------------------------------
    print("== 1. a step that reads the config ==")

    def show_config(text: str, config: RunnableConfig) -> dict:
        return {
            "text": text,
            "tags": config.get("tags"),
            "metadata": config.get("metadata"),
        }

    probe = RunnableLambda(show_config)

    # --- 2. tags at invoke time --------------------------------------------------
    print("\n== 2. tags at invoke time ==")
    print("  ", probe.invoke(
        "hello",
        config={"tags": ["experiment-42"], "metadata": {"user": "alice"}},
    ))

    # --- 3. tags baked in with with_config ----------------------------------------
    print("\n== 3. tags baked in with with_config ==")
    tagged = probe.with_config({"tags": ["production"], "metadata": {"version": "v1"}})
    print("  ", tagged.invoke("hello"))
    print("  (an invoke-time config still merges on top)")
    print("  ", tagged.invoke("hello", config={"tags": ["override"]}))
    print("  Tags concatenate. Metadata merges key by key.")

    # --- 4. tags flow down the chain ------------------------------------------------
    print("\n== 4. tags flow down the chain ==")
    chain = prompt | model | StrOutputParser()
    result = chain.invoke(
        {"colour": "red"},
        config={"tags": ["fruits"], "metadata": {"experiment": 1, "user": "alice"}},
    )
    print("  result ->", result)
    print("  Every step in the chain saw the same tags and metadata.")

    # --- 5. what they are for ----------------------------------------------------------
    print("\n== 5. what they are for ==")
    print("  tags     - labels. A list of strings, for grouping and filtering.")
    print("  metadata - key and value pairs. For anything structured.")
    print("  Both are what a tracing backend groups and filters by. They cost")
    print("  nothing, and they are the difference between a trace you can")
    print("  read and a wall of text.")


if __name__ == "__main__":
    main()
```

```
== 1. a step that reads the config ==

== 2. tags at invoke time ==
   {'text': 'hello', 'tags': ['experiment-42'], 'metadata': {'user': 'alice'}}

== 3. tags baked in with with_config ==
   {'text': 'hello', 'tags': ['production'], 'metadata': {'version': 'v1'}}
  (an invoke-time config still merges on top)
   {'text': 'hello', 'tags': ['override', 'production'], 'metadata': {'version': 'v1'}}
  Tags concatenate. Metadata merges key by key.

== 4. tags flow down the chain ==
  result -> Apple
  Every step in the chain saw the same tags and metadata.

== 5. what they are for ==
  tags     - labels. A list of strings, for grouping and filtering.
  metadata - key and value pairs. For anything structured.
  Both are what a tracing backend groups and filters by. They cost
  nothing, and they are the difference between a trace you can
  read and a wall of text.
```

### Tags baked in with `with_config`

And an invoke-time config still merges on top:

**Tags concatenate. Metadata merges key by key.** Scalar values are overridden. That is worth knowing, because it means `with_config` defaults do not disappear when you override one tag - they accumulate.

### Tags flow down the chain

Every step in the chain saw the same tags and metadata.

### What they are for

- **tags** - labels. A list of strings, for grouping and filtering.
- **metadata** - key and value pairs. For anything structured.

Both are what a tracing backend groups and filters by. **They cost nothing, and they are the difference between a trace you can read and a wall of text.**

---

## What to take away

- **`set_debug(True)` shows everything.** Use it to find out what is happening, not to find out what happened in production.
- **The callback handlers work with no account.** `FileCallbackHandler` writes to disk; `FunctionCallbackHandler` writes wherever you want.
- **`FunctionCallbackHandler` is not a context manager.** `FileCallbackHandler` is.
- **Tags concatenate and metadata merges.** `with_config` defaults accumulate rather than disappear.
- **Tag every production call.** It costs nothing and it is what makes a trace useful later.

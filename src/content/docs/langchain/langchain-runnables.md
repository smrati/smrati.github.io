---
title: LangChain Runnables
description: The interface every LangChain component shares - composing, streaming, batching, config, retries and branching
date: 2026-12-02
sidebar:
  order: 8
---

# LangChain Runnables

> **Audience:** Anyone who has written a LangChain chain and wants to know what the pieces underneath actually do - how `|` composes, why streaming sometimes stops dead, how `batch` schedules work, and how to make a chain fail gracefully.

Everything below comes from a set of ten scripts I wrote and ran against an OpenAI-compatible endpoint. The numbers are measurements from a single run, not constants - I say so again where it matters.

Versions used:

- `langchain==1.5.2`
- `langchain-openai==1.8.3`
- `langchain-core==1.8.5` (transitive)

---

## Table of Contents

1. [The one interface everything shares](#1-the-one-interface-everything-shares)
2. [invoke, stream, batch - and their async twins](#2-invoke-stream-batch---and-their-async-twins)
3. [Composing runnables](#3-composing-runnables)
4. [Where streaming stalls - and how to fix it](#4-where-streaming-stalls---and-how-to-fix-it)
5. [Batch and concurrency](#5-batch-and-concurrency)
6. [RunnableConfig: tags, metadata and limits](#6-runnableconfig-tags-metadata-and-limits)
7. [Retries and fallbacks](#7-retries-and-fallbacks)
8. [Conditional routing with RunnableBranch](#8-conditional-routing-with-runnablebranch)
9. [Seeing a chain as a graph](#9-seeing-a-chain-as-a-graph)
10. [Gotchas I hit](#10-gotchas-i-hit)
11. [Running the experiments yourself](#11-running-the-experiments-yourself)

---

## 1. The one interface everything shares

A Runnable is anything in LangChain that implements one interface. Prompts, chat models, output parsers, retrievers, and your own functions are all Runnables, and that is the entire reason they can be glued together with `|`.

| Method | What it does |
| --- | --- |
| `invoke` / `ainvoke` | run once, return one output |
| `stream` / `astream` | run once, return an iterator of partial outputs |
| `batch` / `abatch` | run many inputs, concurrently by default |
| `transform` / `atransform` | map a stream of inputs to a stream of outputs |

Plus a set of composition methods: `pipe` (and the `|` operator), `with_config`, `with_retry`, `with_fallbacks`, `with_listeners`, and `get_graph`.

Everything comes from one module:

```python
from langchain_core.runnables import (
    Runnable,               # the base class
    RunnableSequence,       # what `a | b` builds
    RunnableParallel,       # fan-out (aliased as RunnableMap)
    RunnableLambda,         # wraps a plain function
    RunnablePassthrough,    # identity
    RunnableBranch,         # conditional routing
    RunnableConfig,         # the per-call config object
)
```

### Setting up the model

Everything I ran talks to an OpenAI-compatible endpoint, configured through the environment - never a literal key in a source file:

```python
import os

from dotenv import load_dotenv
from langchain_openai import ChatOpenAI

load_dotenv()


def chat_model() -> ChatOpenAI:
    """A ChatOpenAI pointed at the OpenAI-compatible endpoint in the environment."""
    return ChatOpenAI(
        model=os.environ["LLM_MODEL"],
        base_url=os.environ["LLM_BASE_URL"],
        api_key=os.environ["LLM_API_KEY"],
        # Most OpenAI-compatible servers implement /v1/chat/completions only.
        # LangChain infers the API from the model name independently of base_url,
        # so without this it can silently route to /v1/responses.
        use_responses_api=False,
        temperature=0,
    )
```

That `use_responses_api=False` is not optional against a generic OpenAI-compatible server. LangChain decides which API to use from the *model name*, not from the `base_url` you gave it, so a model id that looks like a first-party one gets routed to `/v1/responses` - which many compatible servers do not implement at all.

Three pieces, three different classes, all Runnables:

```python
from langchain_core.output_parsers import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate

prompt = ChatPromptTemplate.from_messages(
    [
        ("system", "You are a terse assistant."),
        ("user", "Name one mineral and nothing else."),
    ]
)
model = chat_model()
parser = StrOutputParser()
```

```
prompt   -> ChatPromptTemplate
model    -> ChatOpenAI
parser   -> StrOutputParser
```

---

## 2. invoke, stream, batch - and their async twins

### 2.1 invoke

`invoke` runs the runnable once and gives you one output. The output type is whatever that runnable produces - which is not always what you expect:

```python
prompt_value = prompt.invoke({"topic": "quartz"})
print(type(prompt_value).__name__)           # ChatPromptValue
print(prompt_value.to_messages()[0].content) # the system message

ai_message = model.invoke(prompt_value)
print(type(ai_message).__name__)             # AIMessage

text = parser.invoke(ai_message)
print(type(text).__name__)                   # TextAccessor
```

Output:

```
prompt.invoke -> ChatPromptValue
   You are a terse assistant.
model.invoke  -> AIMessage
   Quartz
parser.invoke -> TextAccessor
   Quartz
```

Two traps in three lines:

- `prompt.invoke(...)` returns a `ChatPromptValue`, not a message. Call `.to_messages()` to get at the text.
- `StrOutputParser().invoke(an_ai_message)` returns a `TextAccessor` - a `str` subclass. `isinstance(result, str)` is `True`, but `type(result) is str` is `False`. (Hand it a plain string and you get a plain `str` back.) Code that checks `type(x) is str` will misbehave on the message path.

### 2.2 stream

`stream` returns an iterator of partial outputs. The partials are the output of the *last* step in the chain:

```python
chain = prompt | model | parser

for chunk in chain.stream({"topic": "quartz"}):
    if chunk:
        print(repr(chunk))
```

```
chunk 6: 'Quartz'
(9 chunks total, 8 of them empty)
```

Eight of nine chunks are empty. The endpoint I tested against is a *thinking* model: its reasoning tokens arrive as chunks whose `content` is `""`. If you count or print chunks without filtering, your output looks broken.

### 2.3 batch

`batch` takes a list of inputs and returns a list of results in the same order:

```python
results = chain.batch([{"topic": "quartz"}, {"topic": "mica"}])
# ['Quartz', 'Quartz']
```

### 2.4 The async twins

Every method has an `a` variant with identical semantics: `ainvoke`, `astream`, `abatch`, `atransform`.

```python
import asyncio


async def main() -> None:
    out = await chain.ainvoke({"topic": "quartz"})
    chunks = [chunk async for chunk in chain.astream({"topic": "quartz"})]
    many = await chain.abatch([{"topic": "quartz"}, {"topic": "mica"}])


asyncio.run(main())
```

---

## 3. Composing runnables

### 3.1 `|` builds a RunnableSequence

```python
chain = prompt | model | parser
print(type(chain).__name__)  # RunnableSequence
```

`.pipe()` is the same thing spelled out:

```python
chain2 = prompt.pipe(model).pipe(parser)
print(type(chain2).__name__)  # RunnableSequence
```

Both produce the same type with the same behaviour. `|` is operator sugar for `.pipe()`.

### 3.2 RunnableParallel: one input, many outputs

`RunnableParallel` takes one dict in and gives one dict out. Every branch sees the same input.

```python
from langchain_core.runnables import RunnableParallel
from langchain_core.runnables.passthrough import RunnablePick

parallel = RunnableParallel(
    # a branch can be a plain pass-through, so the original input survives
    topic=RunnablePick(keys="topic"),
    fact=fact_prompt | model | StrOutputParser(),
    poem=poem_prompt | model | StrOutputParser(),
)

out = parallel.invoke({"topic": "the Sahara desert"})
```

```
topic: the Sahara desert
fact: The Sahara is the largest hot desert in the world.
poem: The Sahara breathes in golden silence,
Where dunes keep the footprints of vanished winds.
```

Note the `RunnablePick` branch. Without it the original `topic` would not survive the fan-out - the parallel step returns only the keys you named.

### 3.3 RunnablePassthrough.assign: add computed fields

`assign` merges new fields into a dict input:

```python
from langchain_core.runnables import RunnablePassthrough

enrich = RunnablePassthrough.assign(
    word_count=lambda data: len(data["fact"].split()),
    source=lambda data: f"synthesised from {data['topic']}",
)

out = (parallel | enrich).invoke({"topic": "the Sahara desert"})
```

```
topic: the Sahara desert
fact: The Sahara is the largest hot desert in the world.
poem: Across the Sahara's burning sands,
The wind writes songs in vanishing hands.
word_count: 10
source: synthesised from the Sahara desert
```

`assign` is a **classmethod** and takes keyword arguments only - `RunnablePassthrough.assign({"x": fn})` raises `TypeError`.

### 3.4 RunnablePick: keep one key

```python
only_poem = parallel | RunnablePick(keys="poem")
```

```
Across the Sahara's burning sands,
The wind writes songs in shifting bands.
```

Gotcha: `RunnablePassthrough.pick` does not exist in langchain-core 1.8.5. It raises `TypeError: Runnable.pick() missing 1 required positional argument: 'keys'`. Use `RunnablePick(keys=...)` or the instance method `runnable.pick(key)`.

### 3.5 RunnableLambda: a function is a Runnable

```python
from langchain_core.runnables import RunnableLambda

shout = RunnableLambda(lambda text: text.upper())
loud = fact_prompt | model | StrOutputParser() | shout
```

```
THE SAHARA IS THE LARGEST HOT DESERT IN THE WORLD.
```

This is the step that breaks streaming. Section 4 is about that.

---

## 4. Where streaming stalls - and how to fix it

This is the part that surprised me, so it gets the most space.

The rule is in `langchain_core/runnables/base.py`, in `RunnableSequence._transform` (`base.py:3797`):

```python
# transform the input stream of each step with the next
# steps that don't natively support transforming an input stream will
# buffer input in memory until all available, and then start emitting output
```

`RunnableLambda` has no real `transform`. It consumes the entire input before emitting anything.

### 4.1 The measurement

Same prompt, same script, same run - only the chain changes:

```python
from langchain_core.runnables import RunnableLambda

plain = prompt | model | StrOutputParser()
blocking = prompt | model | RunnableLambda(lambda m: m.content.upper()) | StrOutputParser()
harmless = prompt | RunnableLambda(lambda v: v) | model | StrOutputParser()
```

| Chain | Chunks | First content at | Last at |
| --- | --- | --- | --- |
| `prompt \| model \| parser` | 45 | 0.85s | 1.41s |
| `prompt \| model \| lambda \| parser` | **1** | 1.23s | 1.23s |
| `prompt \| lambda \| model \| parser` | 39 | 0.68s | 1.31s |

The middle row is the one that matters. A lambda placed *after* the model collapses a 45-chunk stream into a single chunk: the user sees nothing at all until generation has finished. The whole answer arrives as one blob, and then the "streaming" UI prints it in a single frame.

The bottom row is the surprise: a lambda placed *before* the model is harmless. It only touches the prompt, which is a single value anyway, so there is nothing to stream - buffering one value costs nothing.

### 4.2 The fix: implement `transform`

Subclass `Runnable` and give it a `transform` method, and the stream survives:

```python
from collections.abc import Iterator
from typing import Any

from langchain_core.runnables import Runnable, RunnableConfig


class UppercaseWords(Runnable[str, str]):
    """A Runnable that upper-cases each word as it streams by."""

    def invoke(self, input: str, config: RunnableConfig | None = None, **kwargs: Any) -> str:
        return " ".join(word.upper() for word in input.split())

    def transform(
        self,
        input: Iterator[str],
        config: RunnableConfig | None = None,
        **kwargs: Any,
    ) -> Iterator[str]:
        for chunk in input:
            for word in chunk.split():
                yield word.upper() + " "
```

Back-to-back in the same script, same prompt:

| Step | Chunks | First content at |
| --- | --- | --- |
| `... \| RunnableLambda(lambda text: text.upper())` | **1** | 1.47s |
| `... \| UppercaseWords()` | **62** | 1.05s |

One chunk versus 62, and the first text arrives sooner - because with a real `transform` the pipeline never has to wait for the whole answer before it can start emitting.

The custom Runnable is a Runnable like any other:

```
invoke -> HELLO THERE
batch  -> ['A B', 'C D']
```

### 4.3 The general rule

If a step sits between the model and the user, it must implement `transform` or it will swallow the stream. `RunnableLambda` does not; a `Runnable` subclass that does, does. If you are writing your own step and the user should see tokens as they arrive, `transform` is not optional.

---

## 5. Batch and concurrency

`batch` runs its inputs **concurrently by default**, and returns results in input order:

```python
inputs = [{"colour": c} for c in ["red", "yellow", "green", "orange"]]

start = time.time()
results = chain.batch(inputs)
print(f"took {time.time() - start:.2f}s")
```

```
took 2.58s
red      -> Strawberry
yellow   -> Banana
green    -> Green apple
orange   -> Orange
```

`batch_as_completed` yields `(index, result)` pairs in **completion** order instead:

```
[ 0.62s] input #0 -> Apple
[ 0.78s] input #2 -> Lime
[ 0.78s] input #1 -> Banana
[ 2.35s] input #3 -> Orange
```

Note that input #0 finished first, but the results are still tagged with their original index - so completion order and identity do not get confused. If one input is slow, it does not hold up the others.

### Capping concurrency

`max_concurrency` in the config caps how many inputs are in flight at once:

```python
slow = chain.batch(inputs, config={"max_concurrency": 1})
```

```
max_concurrency=1 took 5.12s
['Apple', 'Banana', 'Lime', 'Orange']
```

2.58s concurrent versus 5.12s serial for four inputs. That is roughly the speedup you would expect from four requests in flight rather than one at a time.

`abatch` is the async equivalent, with the same semantics:

```
abatch took 2.65s
```

---

## 6. RunnableConfig: tags, metadata and limits

`RunnableConfig` is the channel that carries per-call settings down a chain.

### 6.1 A step can read the config

A `RunnableLambda` can ask for the config as a second argument:

```python
from langchain_core.runnables import RunnableConfig, RunnableLambda


def inspect_config(text: str, config: RunnableConfig) -> dict:
    return {
        "text": text,
        "tags": config.get("tags"),
        "metadata": config.get("metadata"),
        "max_concurrency": config.get("max_concurrency"),
    }


probe = RunnableLambda(inspect_config)
```

Pass it at invoke time:

```python
out = probe.invoke(
    "hello",
    config={"tags": ["demo"], "metadata": {"user": "alice"}, "max_concurrency": 4},
)
```

```
{'text': 'hello', 'tags': ['demo'], 'metadata': {'user': 'alice'}, 'max_concurrency': 4}
```

### 6.2 with_config bakes in defaults

```python
tagged = probe.with_config({"tags": ["prod"], "metadata": {"version": "v1"}})
tagged.invoke("hello")
# {'text': 'hello', 'tags': ['prod'], 'metadata': {'version': 'v1'}, 'max_concurrency': None}
```

An invoke-time config merges on top of the baked-in one - and `tags` are **concatenated**, not replaced:

```python
tagged.invoke("hello", config={"tags": ["override"]})
# {'text': 'hello', 'tags': ['override', 'prod'], 'metadata': {'version': 'v1'}, 'max_concurrency': None}
```

`tags` merge, `metadata` merges key-by-key, scalar values are overridden.

### 6.3 Config flows down the chain

```python
chain.invoke({"colour": "red"}, config={"tags": ["fruits"], "metadata": {"experiment": 1}})
```

Tags and metadata are what LangSmith traces group by - that is their main purpose. They are free to add and worth adding, because they are what make a trace readable later.

### 6.4 `run_name` never reaches the child step

```python
probe.invoke("hello", config={"run_name": "my-run"})
# {'text': 'hello', 'tags': [], 'metadata': {}, 'max_concurrency': None}
```

The `run_name` is gone. `patch_config` deletes it (`langchain_core/runnables/config.py:380-387`):

```python
if callbacks is not None:
    # If we're replacing callbacks, we need to unset run_name
    # As that should apply only to the same run as the original callbacks
    config["callbacks"] = callbacks
    if "run_name" in config:
        del config["run_name"]
    if "run_id" in config:
        del config["run_id"]
```

A `run_name` belongs to the run it was set on. The moment a chain steps into a child, the child gets its own callback manager, the parent's `run_name` is dropped, and the child never sees it. It names the trace run - it is not a field a downstream step can read.

---

## 7. Retries and fallbacks

Two decorators, and they compose.

### 7.1 with_retry

```python
attempts = {"n": 0}


def flaky(_: str) -> str:
    attempts["n"] += 1
    if attempts["n"] < 3:
        raise RuntimeError(f"boom (attempt {attempts['n']})")
    return f"succeeded on attempt {attempts['n']}"


resilient = RunnableLambda(flaky).with_retry(
    stop_after_attempt=5,
    retry_if_exception_type=(RuntimeError,),
)
print(resilient.invoke("go"))
```

```
succeeded on attempt 3
attempts: 3
```

Two attempts failed, the third worked. `retry_if_exception_type` is what keeps a retry from firing on an error that will never go away - a 401 will not fix itself.

### 7.2 with_fallbacks

```python
def always_fails(_: str) -> str:
    raise RuntimeError("the primary is down")


primary = RunnableLambda(always_fails)
backup = RunnableLambda(lambda _: "served by the backup")

print(primary.with_fallbacks([backup]).invoke("go"))
```

```
served by the backup
```

### 7.3 Both, on a real chain

```python
def explode(text: str) -> str:
    raise RuntimeError("model call blew up")


chain = prompt | RunnableLambda(explode) | model | StrOutputParser()

broken = chain.with_retry(
    stop_after_attempt=2,
    retry_if_exception_type=(RuntimeError,),
)
with_backup = broken.with_fallbacks(
    [prompt | model | StrOutputParser()],
    exceptions_to_handle=(RuntimeError,),
)
print(with_backup.invoke({"colour": "red"}))
```

```
Apple
```

The chain retries, fails again, and the fallback chain - the same chain without the exploding step - serves the request.

---

## 8. Conditional routing with RunnableBranch

`RunnableBranch` takes `(condition, runnable)` pairs and a default:

```python
from langchain_core.runnables import RunnableBranch

branch = RunnableBranch(
    (lambda value: isinstance(value, str), RunnableLambda(lambda value: value.upper())),
    (lambda value: isinstance(value, int), RunnableLambda(lambda value: value + 1)),
    RunnableLambda(lambda value: "goodbye"),   # the default
)
```

```
'hello' -> HELLO
41      -> 42
None    -> goodbye
```

### Branching on a model decision

The condition can itself be a chain:

```python
classifier = (
    ChatPromptTemplate.from_template(
        "Answer with exactly one word, 'math' or 'trivia'. Question: {question}"
    )
    | model
    | StrOutputParser()
)


def is_math(question: str) -> bool:
    return classifier.invoke({"question": question}).strip().lower().startswith("math")


router = RunnableBranch(
    (is_math, math_prompt | model | StrOutputParser()),
    trivia_prompt | model | StrOutputParser(),
)
```

```
12 × 12 = **144**.
William Shakespeare wrote *Hamlet*.
```

The classification runs as a separate model call, then the chosen branch runs. That is two model calls per request - fine for a router, but worth knowing when you count cost.

### A branch inside a chain

```python
chain = fruit_prompt | model | StrOutputParser() | branch
```

```
GREEN APPLE
```

The branch is just another step, so it can sit anywhere in a chain.

---

## 9. Seeing a chain as a graph

Every Runnable can render itself as a graph - useful when you inherit a chain and need to understand its shape.

```python
graph = chain.get_graph()
for node_id, node in graph.nodes.items():
    print(f"{node_id:<28} {node.name}")
```

```
fc7261d382e440cfb2c102720089aa53 PromptInput
a6720ceff6aa486aa7c03c5021a70c57 ChatPromptTemplate
a0c49f0137a2408e9ccec82ca8513c47 ChatOpenAI
2f8356673741428591c73e8a78163087 StrOutputParser
2f65b6f474b740ecb0b75cbb969b70e7 StrOutputParserOutput
```

`graph.draw_mermaid()` gives you a diagram. This is the verbatim output for `prompt | model | StrOutputParser()`:

```mermaid
graph TD;
	PromptInput([PromptInput]):::first
	ChatPromptTemplate(ChatPromptTemplate)
	ChatOpenAI(ChatOpenAI)
	StrOutputParser(StrOutputParser)
	StrOutputParserOutput([StrOutputParserOutput]):::last
	PromptInput --> ChatPromptTemplate;
	ChatPromptTemplate --> ChatOpenAI;
	StrOutputParser --> StrOutputParserOutput;
	ChatOpenAI --> StrOutputParser;
	classDef default fill:#f2f0ff,line-height:1.2
	classDef first fill-opacity:0
	classDef last fill:#bfb6fc
```

For a parallel chain the graph makes the fan-out explicit - two independent branches leaving the same input node and converging on one output node:

```mermaid
graph TD;
	ParallelInput([Parallel Input]):::first
	ParallelOutput([Parallel Output]):::last
	ChatPromptTemplate_1(ChatPromptTemplate)
	ChatOpenAI_1(ChatOpenAI)
	StrOutputParser_1(StrOutputParser)
	ChatPromptTemplate_2(ChatPromptTemplate)
	ChatOpenAI_2(ChatOpenAI)
	StrOutputParser_2(StrOutputParser)
	ChatPromptTemplate_1 --> ChatOpenAI_1;
	ChatOpenAI_1 --> StrOutputParser_1;
	ParallelInput --> ChatPromptTemplate_1;
	StrOutputParser_1 --> ParallelOutput;
	ChatPromptTemplate_2 --> ChatOpenAI_2;
	ChatOpenAI_2 --> StrOutputParser_2;
	ParallelInput --> ChatPromptTemplate_2;
	StrOutputParser_2 --> ParallelOutput;
	classDef default fill:#f2f0ff,line-height:1.2
	classDef first fill-opacity:0
	classDef last fill:#bfb6fc
```

### The schemas

```python
print(chain.get_input_schema().model_json_schema())
print(chain.get_output_schema().model_json_schema())
```

```
input : {'properties': {'colour': {'title': 'Colour', 'type': 'string'}}, 'required': ['colour'], 'title': 'PromptInput', 'type': 'object'}
output: {'title': 'StrOutputParserOutput', 'type': 'string'}
```

The input schema is derived from the prompt's template variables. The output schema is derived from the last step. For a chain, this is a cheap way to check that the thing you are calling actually accepts the keys you think it does.

---

## 10. Gotchas I hit

- `RunnablePassthrough.pick` does not exist in langchain-core 1.8.5 - it raises `TypeError: Runnable.pick() missing 1 required positional argument: 'keys'`. Use `RunnablePick(keys=...)` or the instance method `runnable.pick(key)`.
- `RunnablePassthrough.assign(...)` **is** a classmethod and takes keyword arguments only.
- `StrOutputParser().invoke(an_ai_message)` returns a `TextAccessor` - a `str` subclass, so `isinstance(result, str)` is `True`, but `type(result)` is not `str`. A plain string input gives you a plain `str` back.
- `prompt.invoke(...)` returns a `ChatPromptValue`, not a message. Use `.to_messages()`.
- `run_name` never reaches a child step - `patch_config` deletes it when it installs the run's callbacks.
- `RunnableLambda` has no `transform`, so it kills streaming if it sits after the model.
- A "thinking" model sends its reasoning tokens as chunks with empty content - filter them before counting or printing.
- `Runnable.map()` and `Runnable.bind()` still exist in Python 1.8.5, even though the JavaScript v1 migration removed them.
- `ChatOpenAI` infers the API from the *model name*, independently of `base_url`. Against an OpenAI-compatible server that only implements `/v1/chat/completions`, set `use_responses_api=False` or it will silently route to `/v1/responses`.
- `batch` is concurrent by default. If you did not mean it to be, cap it with `config={"max_concurrency": 1}`.

---

## 11. Running the experiments yourself

The scripts live in a `runnables/` folder in a LangChain lab repo. One idea per file, and each one prints its own lesson:

```bash
uv run python runnables/00_smoke.py           # is the endpoint up?
uv run python runnables/01_the_interface.py   # invoke / stream / batch / async
uv run python runnables/02_composition.py     # |, .pipe(), parallel, assign, pick
uv run python runnables/03_streaming.py       # where streaming stalls
uv run python runnables/04_batch.py           # batch, batch_as_completed, concurrency
uv run python runnables/05_config.py          # tags, metadata, max_concurrency
uv run python runnables/06_resilience.py      # with_retry, with_fallbacks
uv run python runnables/07_branch.py          # RunnableBranch
uv run python runnables/08_graph.py           # get_graph() / mermaid / schemas
uv run python runnables/09_custom_runnable.py # subclass Runnable, implement transform
```

The endpoint is configured through a `.env` file at the repository root. It is gitignored and must never be committed:

| Setting | Meaning |
| --- | --- |
| `LAB_LLM_BASE_URL` | API root including `/v1` - the SDK appends the rest |
| `LAB_LLM_API_KEY` | The secret. Never commit it |
| `LAB_LLM_MODEL` | Model id exactly as the endpoint exposes it |
| `LAB_LLM_TIMEOUT_S` | Optional. Per-request timeout, default `600` |

(In the snippets above I shortened these to `LLM_BASE_URL`, `LLM_API_KEY` and `LLM_MODEL` for readability - the lab repo uses the `LAB_LLM_` prefix.)

Run `00_smoke.py` first. It owns the "is the endpoint up?" checks, so if it passes the environment works and the other scripts can assume the endpoint is reachable.

One note on the numbers in this article: the model is a thinking model, so chunk counts and timings vary between runs. The tables above are from a single run on 2026-12-02. The comparisons that matter are the ones measured back-to-back inside one script - 1 chunk versus 62, 2.58s versus 5.12s.

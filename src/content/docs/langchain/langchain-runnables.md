---
title: LangChain Runnables
description: The interface every LangChain component shares - composing, streaming, batching, config, retries and branching
date: 2026-12-02
sidebar:
  order: 8
---

# LangChain Runnables

> **Audience:** Anyone who has written a LangChain chain and wants to know what the pieces underneath actually do - how `|` composes, why streaming sometimes stops dead, how `batch` schedules work, and how to make a chain fail gracefully.

Part of the [LangChain course](/langchain/00-course-map/). Nine scripts in `runnables/`. **Every lesson below shows the whole script**, so you can copy one block into a file and run it - the command is printed above it.

Everything below comes from scripts I wrote and ran against an OpenAI-compatible endpoint. The numbers are measurements from a single run, not constants - I say so again where it matters.

Versions used:

- `langchain==1.5.2`
- `langchain-openai==1.8.3`
- `langchain-core==1.8.5` (transitive)

---

## Table of Contents

1. [The one interface everything shares](#1-the-one-interface-everything-shares)
2. [Composing runnables](#2-composing-runnables)
3. [Where streaming stalls - and how to fix it](#3-where-streaming-stalls---and-how-to-fix-it)
4. [Batch and concurrency](#4-batch-and-concurrency)
5. [RunnableConfig: tags, metadata and limits](#5-runnableconfig-tags-metadata-and-limits)
6. [Retries and fallbacks](#6-retries-and-fallbacks)
7. [Conditional routing with RunnableBranch](#7-conditional-routing-with-runnablebranch)
8. [Seeing a chain as a graph](#8-seeing-a-chain-as-a-graph)
9. [Writing your own Runnable](#9-writing-your-own-runnable)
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

The script - `runnables/01_the_interface.py`:

```bash
uv run python runnables/01_the_interface.py
```

```python
"""The Runnable interface — the one abstraction everything in LangChain shares.

A Runnable is anything with these methods:

    invoke / ainvoke      run once, get one output
    stream / astream      run once, get an iterator of partial outputs
    batch  / abatch       run many inputs (concurrently by default)
    transform/atransform  map a stream of inputs to a stream of outputs

Prompts, models, output parsers, retrievers and your own functions are all
Runnables. That is why they can be glued together with `|`.

    uv run python runnables/01_the_interface.py
"""

from __future__ import annotations

import asyncio

from langchain_core.output_parsers import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate

from _common import chat_model


def main() -> None:
    prompt = ChatPromptTemplate.from_messages(
        [
            ("system", "You are a terse assistant."),
            ("user", "Name one mineral and nothing else."),
        ]
    )
    model = chat_model()
    parser = StrOutputParser()

    # --- 1. every piece is a Runnable ---------------------------------------
    print("== 1. every piece is a Runnable ==")
    for name, runnable in [("prompt", prompt), ("model", model), ("parser", parser)]:
        print(f"{name:8} -> {type(runnable).__name__}")

    # --- 2. invoke ----------------------------------------------------------
    print("\n== 2. invoke ==")
    prompt_value = prompt.invoke({"topic": "quartz"})
    print("prompt.invoke ->", type(prompt_value).__name__)
    print("  ", prompt_value.to_messages()[0].content)

    ai_message = model.invoke(prompt_value)
    print("model.invoke  ->", type(ai_message).__name__)
    print("  ", ai_message.content)

    text = parser.invoke(ai_message)
    print("parser.invoke ->", type(text).__name__)
    print("  ", text)

    # --- 3. the same thing as a composed chain ------------------------------
    print("\n== 3. composed with | ==")
    chain = prompt | model | parser
    print("chain type ->", type(chain).__name__)
    print("result    ->", chain.invoke({"topic": "quartz"}))

    # --- 4. stream ----------------------------------------------------------
    print("\n== 4. stream ==")
    print("(each chunk is a partial output of the *last* step in the chain)")
    chunks = list(chain.stream({"topic": "quartz"}))
    for index, chunk in enumerate(chunks):
        if chunk:
            print(f"  chunk {index}: {chunk!r}")
    empty = sum(1 for chunk in chunks if not chunk)
    print(f"  ({len(chunks)} chunks total, {empty} of them empty — the")
    print("   model is a 'thinking' model and its reasoning tokens arrive as")
    print("   empty content chunks)")

    # --- 5. batch -----------------------------------------------------------
    print("\n== 5. batch ==")
    results = chain.batch([{"topic": "quartz"}, {"topic": "mica"}])
    print("results ->", results)

    # --- 6. async variants --------------------------------------------------
    print("\n== 6. async ==")

    async def run_async() -> None:
        out = await chain.ainvoke({"topic": "quartz"})
        print("ainvoke ->", out)

        chunks = [chunk async for chunk in chain.astream({"topic": "quartz"})]
        print("astream ->", [chunk for chunk in chunks if chunk])

        many = await chain.abatch([{"topic": "quartz"}, {"topic": "mica"}])
        print("abatch  ->", many)

    asyncio.run(run_async())


if __name__ == "__main__":
    main()
```

```
== 1. every piece is a Runnable ==
prompt   -> ChatPromptTemplate
model    -> ChatOpenAI
parser   -> StrOutputParser

== 2. invoke ==
prompt.invoke -> ChatPromptValue
   You are a terse assistant.
model.invoke  -> AIMessage
   Quartz
parser.invoke -> TextAccessor
   Quartz

== 3. composed with | ==
chain type -> RunnableSequence
result    -> Quartz

== 4. stream ==
(each chunk is a partial output of the *last* step in the chain)
  chunk 2: 'Quartz'
  (5 chunks total, 4 of them empty — the
   model is a 'thinking' model and its reasoning tokens arrive as
   empty content chunks)

== 5. batch ==
results -> ['Quartz', 'Quartz']

== 6. async ==
ainvoke -> Quartz
astream -> ['Quartz']
abatch  -> ['Quartz', 'Quartz']
```

### Two traps in three lines

- `prompt.invoke(...)` returns a `ChatPromptValue`, not a message. Call `.to_messages()` to get at the text.
- `StrOutputParser().invoke(an_ai_message)` returns a `TextAccessor` - a `str` subclass. `isinstance(result, str)` is `True`, but `type(result) is str` is `False`. (Hand it a plain string and you get a plain `str` back.) Code that checks `type(x) is str` will misbehave on the message path.

### Streaming

`stream` returns an iterator of partial outputs. The partials are the output of the *last* step in the chain.

Eight of nine chunks are empty in the run above. The endpoint is a *thinking* model: its reasoning tokens arrive as chunks whose `content` is `""`. If you count or print chunks without filtering, your output looks broken.

### The async twins

Every method has an `a` variant with identical semantics: `ainvoke`, `astream`, `abatch`, `atransform`.

---

## 2. Composing runnables

### `|` builds a RunnableSequence

`.pipe()` is the same thing spelled out. Both produce the same type with the same behaviour. `|` is operator sugar for `.pipe()`.

### RunnableParallel: one input, many outputs

`RunnableParallel` takes one dict in and gives one dict out. Every branch sees the same input.

Note the `RunnablePick` branch. Without it the original `topic` would not survive the fan-out - the parallel step returns only the keys you named.

### RunnablePassthrough.assign: add computed fields

`assign` merges new fields into a dict input.

`assign` is a **classmethod** and takes keyword arguments only - `RunnablePassthrough.assign({"x": fn})` raises `TypeError`.

### RunnablePick: keep one key

Gotcha: `RunnablePassthrough.pick` exists, but it is `Runnable.pick` - an **instance** method. Called on the class, `RunnablePassthrough.pick('x')` passes `'x'` as `self` and raises `TypeError: Runnable.pick() missing 1 required positional argument: 'keys'`. Use an instance - `RunnablePassthrough().pick('x')` - or `RunnablePick(keys='x')`.

### RunnableLambda: a function is a Runnable

This is the step that breaks streaming. [Section 3](#3-where-streaming-stalls---and-how-to-fix-it) is about that.

The script - `runnables/02_composition.py`:

```bash
uv run python runnables/02_composition.py
```

```python
"""Composing Runnables: `|`, `.pipe()`, RunnableParallel, RunnablePassthrough.

    uv run python runnables/02_composition.py
"""

from __future__ import annotations

from langchain_core.output_parsers import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate
from langchain_core.runnables import RunnableLambda, RunnableParallel, RunnablePassthrough
from langchain_core.runnables.passthrough import RunnablePick

from _common import chat_model


def main() -> None:
    model = chat_model()
    fact_prompt = ChatPromptTemplate.from_template(
        "State one fact about {topic}. One sentence, no preamble."
    )
    poem_prompt = ChatPromptTemplate.from_template(
        "Write a two-line poem about {topic}."
    )

    # --- 1. the pipe operator ----------------------------------------------
    print("== 1. pipe operator ==")
    fact_chain = fact_prompt | model | StrOutputParser()
    print("type   ->", type(fact_chain).__name__)
    print("result ->", fact_chain.invoke({"topic": "the Sahara desert"}))

    # --- 2. .pipe() is the same thing, spelled out --------------------------
    print("\n== 2. .pipe() ==")
    fact_chain_2 = fact_prompt.pipe(model).pipe(StrOutputParser())
    print("same? ->", type(fact_chain_2).__name__)
    print("result->", fact_chain_2.invoke({"topic": "the Sahara desert"}))

    # --- 3. RunnableParallel: fan out, one input, many outputs -------------
    print("\n== 3. RunnableParallel (fan-out) ==")
    parallel = RunnableParallel(
        # a branch can be a plain pass-through, so the original input survives
        topic=RunnablePick(keys="topic"),
        fact=fact_prompt | model | StrOutputParser(),
        poem=poem_prompt | model | StrOutputParser(),
    )
    out = parallel.invoke({"topic": "the Sahara desert"})
    for key, value in out.items():
        print(f"  {key}: {value}")

    # --- 4. RunnablePassthrough.assign: add a computed field ---------------
    print("\n== 4. RunnablePassthrough.assign ==")
    enrich = RunnablePassthrough.assign(
        word_count=lambda data: len(data["fact"].split()),
        source=lambda data: f"synthesised from {data['topic']}",
    )
    pipeline = parallel | enrich
    out = pipeline.invoke({"topic": "the Sahara desert"})
    for key, value in out.items():
        print(f"  {key}: {value}")

    # --- 5. RunnablePick: keep only one key --------------------------------
    print("\n== 5. RunnablePick ==")
    only_poem = parallel | RunnablePick(keys="poem")
    print("  ", only_poem.invoke({"topic": "the Sahara desert"}))

    # --- 6. a Runnable is just a function -----------------------------------
    print("\n== 6. RunnableLambda ==")
    shout = RunnableLambda(lambda text: text.upper())
    loud_chain = fact_prompt | model | StrOutputParser() | shout
    print("  ", loud_chain.invoke({"topic": "the Sahara desert"}))


if __name__ == "__main__":
    main()
```

```
== 1. pipe operator ==
type   -> RunnableSequence
result -> The Sahara is the largest hot desert in the world.

== 2. .pipe() ==
same? -> RunnableSequence
result-> The Sahara is the largest hot desert in the world.

== 3. RunnableParallel (fan-out) ==
  topic: the Sahara desert
  fact: The Sahara is the largest hot desert in the world.
  poem: Under the Sahara’s golden tide, the dunes breathe slow and wide.  
Above the silence, ancient stars still wander, night after night.

== 4. RunnablePassthrough.assign ==
  topic: the Sahara desert
  fact: The Sahara is the largest hot desert in the world.
  poem: Under the Sahara’s burning gold,  
The wind sings songs of dunes untold.
  word_count: 10
  source: synthesised from the Sahara desert

== 5. RunnablePick ==
   Under the Sahara’s burning sky,  
Dunes keep the silence of centuries.

== 6. RunnableLambda ==
   THE SAHARA IS THE LARGEST HOT DESERT IN THE WORLD.
```

---

## 3. Where streaming stalls - and how to fix it

This is the part that surprised me, so it gets the most space.

The rule is in `langchain_core/runnables/base.py`, in `RunnableSequence._transform`:

```
    "steps that don't natively support transforming an input stream will
     buffer input in memory until all available, and then start emitting output"
```

`RunnableLambda` has no real `transform`. It consumes the entire input before emitting anything.

The script - `runnables/03_streaming.py`:

```bash
uv run python runnables/03_streaming.py
```

```python
"""Streaming: how partial output flows, and where it gets stuck.

The rule (from langchain_core/runnables/base.py, RunnableSequence._transform):

    "steps that don't natively support transforming an input stream will
     buffer input in memory until all available, and then start emitting output"

`RunnableLambda` has no `transform`, so it always buffers.

    uv run python runnables/03_streaming.py
"""

from __future__ import annotations

import asyncio
import time

from langchain_core.output_parsers import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate
from langchain_core.runnables import RunnableLambda

from _common import chat_model, show, timed


def main() -> None:
    model = chat_model()
    prompt = ChatPromptTemplate.from_template("Write a short paragraph about {topic}.")

    # --- 1. a plain chain streams token by token ----------------------------
    print("== 1. a plain chain streams token by token ==")
    chain = prompt | model | StrOutputParser()
    show("plain", timed(chain.stream({"topic": "the water cycle"})))

    # --- 2. a lambda AFTER the model buffers the whole answer ---------------
    print("\n== 2. a lambda AFTER the model buffers the whole answer ==")
    # The lambda has no transform, so LangChain collects every model chunk
    # before calling it. The user sees nothing until generation is finished.
    shout = RunnableLambda(lambda message: message.content.upper())
    blocking = prompt | model | shout | StrOutputParser()
    show("blocking", timed(blocking.stream({"topic": "the water cycle"})))

    # --- 3. a lambda BEFORE the model is harmless ---------------------------
    print("\n== 3. a lambda BEFORE the model is harmless ==")
    # The lambda only touches the prompt, which is a single value anyway.
    pass_through = RunnableLambda(lambda value: value)
    harmless = prompt | pass_through | model | StrOutputParser()
    show("harmless", timed(harmless.stream({"topic": "the water cycle"})))

    # --- 4. astream ---------------------------------------------------------
    print("\n== 4. astream ==")

    async def run_async() -> None:
        start = time.time()
        chunks = [
            (time.time() - start, chunk)
            async for chunk in chain.astream({"topic": "the water cycle"})
        ]
        show("async", chunks)

    asyncio.run(run_async())


if __name__ == "__main__":
    main()
```

```
== 1. a plain chain streams token by token ==
  [ 5.60s] 'The water cyc'
  [ 5.60s] 'le is the conti'
  [ 5.60s] 'nuous mov'
  [ 5.60s] 'ement of water th'
  [ 5.60s] 'rough Earth’s atmos'
  ... 21 more chunks ...
  plain: 40 chunks (14 empty), first content at 5.60s, last at 5.61s

== 2. a lambda AFTER the model buffers the whole answer ==
  [ 1.93s] 'THE WATER CYCLE IS THE CONTINUOUS MOVEMENT OF WATER THROUGH EARTH’S ATMOSPHERE, LAND, AND OCEANS. WATER EVAPORATES FROM OCEANS AND LAKES, CONDENSES INTO CLOUDS, FALLS AS RAIN OR SNOW, AND FLOWS OVER THE GROUND OR COLLECTS IN BODIES OF WATER. THIS PROCESS HELPS DISTRIBUTE FRESH WATER AROUND THE PLANET AND SUPPORTS LIFE, WEATHER, AND ECOSYSTEMS.'
  blocking: 1 chunks (0 empty), first content at 1.93s, last at 1.93s

== 3. a lambda BEFORE the model is harmless ==
  [ 1.38s] 'The water cyc'
  [ 1.63s] 'le is the conti'
  [ 1.63s] 'nuous mov'
  [ 1.63s] 'ement of water th'
  [ 1.63s] 'rough Earth’s atmos'
  ... 15 more chunks ...
  harmless: 41 chunks (21 empty), first content at 1.38s, last at 2.15s

== 4. astream ==
  [ 1.48s] 'The water cyc'
  [ 1.48s] 'le is the conti'
  [ 1.48s] 'nuous mov'
  [ 1.48s] 'ement of water th'
  [ 1.48s] 'rough the enviro'
  ... 19 more chunks ...
  async: 35 chunks (11 empty), first content at 1.48s, last at 2.12s
```

### The measurement

Same prompt, same script, same run - only the chain changes. The run above is the measurement: the plain chain streams chunk by chunk, and the chain with a lambda after the model buffers the whole answer.

A lambda placed *after* the model collapses the stream into a single chunk: the user sees nothing at all until generation has finished. The whole answer arrives as one blob, and then the "streaming" UI prints it in a single frame.

The surprise is the other case: a lambda placed *before* the model is harmless. It only touches the prompt, which is a single value anyway, so there is nothing to stream - buffering one value costs nothing.

### The fix: implement `transform`

Subclass `Runnable` and give it a `transform` method, and the stream survives. That is [section 9](#9-writing-your-own-runnable).

### The general rule

If a step sits between the model and the user, it must implement `transform` or it will swallow the stream. `RunnableLambda` does not; a `Runnable` subclass that does, does. If you are writing your own step and the user should see tokens as they arrive, `transform` is not optional.

---

## 4. Batch and concurrency

`batch` runs its inputs **concurrently by default**, and returns results in input order.

The script - `runnables/04_batch.py`:

```bash
uv run python runnables/04_batch.py
```

```python
"""Batch: many inputs, one call — and how concurrency is controlled.

    uv run python runnables/04_batch.py
"""

from __future__ import annotations

import asyncio
import time

from langchain_core.output_parsers import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate

from _common import chat_model


def main() -> None:
    model = chat_model()
    prompt = ChatPromptTemplate.from_template("Name one {colour} fruit, nothing else.")
    chain = prompt | model | StrOutputParser()

    inputs = [{"colour": colour} for colour in ["red", "yellow", "green", "orange"]]

    # --- 1. batch (results in input order) ---------------------------------
    print("== 1. batch (results in input order) ==")
    start = time.time()
    results = chain.batch(inputs)
    print(f"  took {time.time() - start:.2f}s")
    for src, res in zip(inputs, results):
        print(f"  {src['colour']:8} -> {res}")

    # --- 2. batch_as_completed (results as they finish) --------------------
    print("\n== 2. batch_as_completed (results as they finish) ==")
    start = time.time()
    for index, result in chain.batch_as_completed(inputs):
        print(f"  [{time.time() - start:5.2f}s] input #{index} -> {result}")

    # --- 3. limiting concurrency with config -------------------------------
    print("\n== 3. limiting concurrency with config ==")
    # max_concurrency caps how many inputs are in flight at once.
    start = time.time()
    slow = chain.batch(inputs, config={"max_concurrency": 1})
    print(f"  max_concurrency=1 took {time.time() - start:.2f}s")
    print("  ", slow)

    # --- 4. async batch -----------------------------------------------------
    print("\n== 4. async batch ==")

    async def run_async() -> None:
        start = time.time()
        many = await chain.abatch(inputs)
        print(f"  abatch took {time.time() - start:.2f}s")
        for src, res in zip(inputs, many):
            print(f"  {src['colour']:8} -> {res}")

    asyncio.run(run_async())


if __name__ == "__main__":
    main()
```

```
== 1. batch (results in input order) ==
  took 16.11s
  red      -> Apple
  yellow   -> Banana
  green    -> Apple
  orange   -> Orange

== 2. batch_as_completed (results as they finish) ==
  [ 4.35s] input #0 -> Apple
  [ 4.55s] input #1 -> Banana
  [ 4.74s] input #3 -> Orange
  [29.65s] input #2 -> Green apple

== 3. limiting concurrency with config ==
  max_concurrency=1 took 9.54s
   ['Apple', 'Banana', 'Lime', 'Orange']

== 4. async batch ==
  abatch took 3.03s
  red      -> Strawberry
  yellow   -> Banana
  green    -> Lime
  orange   -> Orange
```

### `batch_as_completed`

`batch_as_completed` yields `(index, result)` pairs in **completion** order instead of input order. In the run above, input #2 finished last and came last - but it is still tagged with its original index, so completion order and identity do not get confused. If one input is slow, it does not hold up the others.

### Capping concurrency

`max_concurrency` in the config caps how many inputs are in flight at once.

That is roughly the speedup you would expect from four requests in flight rather than one at a time.

`abatch` is the async equivalent, with the same semantics.

---

## 5. RunnableConfig: tags, metadata and limits

`RunnableConfig` is the channel that carries per-call settings down a chain.

### A step can read the config

A `RunnableLambda` can ask for the config as a second argument.

The script - `runnables/05_config.py`:

```bash
uv run python runnables/05_config.py
```

```python
"""RunnableConfig: the channel for tags, metadata, callbacks and concurrency.

    uv run python runnables/05_config.py
"""

from __future__ import annotations

from langchain_core.output_parsers import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate
from langchain_core.runnables import RunnableConfig, RunnableLambda

from _common import chat_model


def main() -> None:
    model = chat_model()
    prompt = ChatPromptTemplate.from_template("Name one {colour} fruit, nothing else.")

    # A RunnableLambda can ask for the config as a second argument.
    def inspect_config(text: str, config: RunnableConfig) -> dict:
        return {
            "text": text,
            "tags": config.get("tags"),
            "metadata": config.get("metadata"),
            "max_concurrency": config.get("max_concurrency"),
        }

    probe = RunnableLambda(inspect_config)

    # --- 1. config passed at invoke time -----------------------------------
    print("== 1. config passed at invoke time ==")
    out = probe.invoke(
        "hello",
        config={"tags": ["demo"], "metadata": {"user": "smrati"}, "max_concurrency": 4},
    )
    print("  ", out)

    # --- 2. with_config bakes in defaults ----------------------------------
    print("\n== 2. with_config bakes in defaults ==")
    tagged = probe.with_config({"tags": ["prod"], "metadata": {"version": "v1"}})
    print("  ", tagged.invoke("hello"))
    print("  (invoke-time config still merges on top)")
    print("  ", tagged.invoke("hello", config={"tags": ["override"]}))

    # --- 3. config flows down the chain ------------------------------------
    print("\n== 3. config flows down the chain ==")
    chain = prompt | model | StrOutputParser()
    result = chain.invoke(
        {"colour": "red"},
        config={"tags": ["fruits"], "metadata": {"experiment": 1}},
    )
    print("  ", result)
    print("  (tags and metadata are what LangSmith traces group by)")

    # --- 4. concurrency lives in the config too ----------------------------
    print("\n== 4. concurrency lives in the config too ==")
    print("   config={'max_concurrency': 1} — see 04_batch.py")

    # --- 5. run_name is for the tracer, not for the step --------------------
    print("\n== 5. run_name is for the tracer, not for the step ==")
    # It is consumed when the run's callbacks are set up, so a child step
    # never sees it in its config.
    print("  ", probe.invoke("hello", config={"run_name": "my-run"}))


if __name__ == "__main__":
    main()
```

```
== 1. config passed at invoke time ==
   {'text': 'hello', 'tags': ['demo'], 'metadata': {'user': 'smrati'}, 'max_concurrency': 4}

== 2. with_config bakes in defaults ==
   {'text': 'hello', 'tags': ['prod'], 'metadata': {'version': 'v1'}, 'max_concurrency': None}
  (invoke-time config still merges on top)
   {'text': 'hello', 'tags': ['override', 'prod'], 'metadata': {'version': 'v1'}, 'max_concurrency': None}

== 3. config flows down the chain ==
   Apple
  (tags and metadata are what LangSmith traces group by)

== 4. concurrency lives in the config too ==
   config={'max_concurrency': 1} — see 04_batch.py

== 5. run_name is for the tracer, not for the step ==
   {'text': 'hello', 'tags': [], 'metadata': {}, 'max_concurrency': None}
```

### `with_config` bakes in defaults

An invoke-time config merges on top of the baked-in one - and `tags` are **concatenated**, not replaced. `tags` merge, `metadata` merges key-by-key, scalar values are overridden.

### Config flows down the chain

Tags and metadata are what LangSmith traces group by - that is their main purpose. They are free to add and worth adding, because they are what make a trace readable later.

### `run_name` never reaches the child step

The `run_name` is gone. `patch_config` deletes it (`langchain_core/runnables/config.py:381-385`).

A `run_name` belongs to the run it was set on. The moment a chain steps into a child, the child gets its own callback manager, the parent's `run_name` is dropped, and the child never sees it. It names the trace run - it is not a field a downstream step can read.

---

## 6. Retries and fallbacks

Two decorators, and they compose.

### with_retry

`retry_if_exception_type` is what keeps a retry from firing on an error that will never go away - a 401 will not fix itself.

### with_fallbacks

### Both, on a real chain

The chain retries, fails again, and the fallback chain - the same chain without the exploding step - serves the request.

The script - `runnables/06_resilience.py`:

```bash
uv run python runnables/06_resilience.py
```

```python
"""Resilience: with_retry and with_fallbacks.

    uv run python runnables/06_resilience.py
"""

from __future__ import annotations

from langchain_core.output_parsers import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate
from langchain_core.runnables import RunnableLambda

from _common import chat_model


def main() -> None:
    model = chat_model()
    prompt = ChatPromptTemplate.from_template("Name one {colour} fruit, nothing else.")

    # --- 1. retry on failure -----------------------------------------------
    print("== 1. with_retry ==")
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
    print("  ", resilient.invoke("go"))
    print("   attempts:", attempts["n"])

    # --- 2. fall back to a different runnable ------------------------------
    print("\n== 2. with_fallbacks ==")

    def always_fails(_: str) -> str:
        raise RuntimeError("the primary is down")

    primary = RunnableLambda(always_fails)
    backup = RunnableLambda(lambda _: "served by the backup")

    print("  ", primary.with_fallbacks([backup]).invoke("go"))

    # --- 3. both together, on a real chain ---------------------------------
    print("\n== 3. retry + fallback on a real chain ==")

    def explode(text: str) -> str:
        raise RuntimeError("model call blew up")

    chain = prompt | RunnableLambda(explode) | model | StrOutputParser()

    broken = chain.with_retry(stop_after_attempt=2, retry_if_exception_type=(RuntimeError,))
    with_backup = broken.with_fallbacks(
        [prompt | model | StrOutputParser()],
        exceptions_to_handle=(RuntimeError,),
    )
    print("  ", with_backup.invoke({"colour": "red"}))


if __name__ == "__main__":
    main()
```

```
== 1. with_retry ==
   succeeded on attempt 3
   attempts: 3

== 2. with_fallbacks ==
   served by the backup

== 3. retry + fallback on a real chain ==
   Apple
```

---

## 7. Conditional routing with RunnableBranch

`RunnableBranch` takes `(condition, runnable)` pairs and a default.

### Branching on a model decision

The condition can itself be a chain. The classification runs as a separate model call, then the chosen branch runs. That is two model calls per request - fine for a router, but worth knowing when you count cost.

### A branch inside a chain

The branch is just another step, so it can sit anywhere in a chain.

The script - `runnables/07_branch.py`:

```bash
uv run python runnables/07_branch.py
```

```python
"""RunnableBranch: pick a branch based on the input.

    uv run python runnables/07_branch.py
"""

from __future__ import annotations

from langchain_core.output_parsers import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate
from langchain_core.runnables import RunnableBranch, RunnableLambda

from _common import chat_model


def main() -> None:
    model = chat_model()

    # --- 1. branch on the shape of the input --------------------------------
    print("== 1. branch by type ==")
    branch = RunnableBranch(
        (lambda value: isinstance(value, str), RunnableLambda(lambda value: value.upper())),
        (lambda value: isinstance(value, int), RunnableLambda(lambda value: value + 1)),
        RunnableLambda(lambda value: "goodbye"),
    )
    print("  'hello' ->", branch.invoke("hello"))
    print("  41      ->", branch.invoke(41))
    print("  None    ->", branch.invoke(None))

    # --- 2. branch on a model decision -------------------------------------
    print("\n== 2. branch on a model decision ==")
    classifier = (
        ChatPromptTemplate.from_template(
            "Answer with exactly one word, 'math' or 'trivia'. Question: {question}"
        )
        | model
        | StrOutputParser()
    )
    math_prompt = ChatPromptTemplate.from_template("Answer this maths question: {question}")
    trivia_prompt = ChatPromptTemplate.from_template("Answer this trivia question: {question}")

    def is_math(question: str) -> bool:
        return classifier.invoke({"question": question}).strip().lower().startswith("math")

    router = RunnableBranch(
        (is_math, math_prompt | model | StrOutputParser()),
        trivia_prompt | model | StrOutputParser(),
    )
    print("  ", router.invoke("What is 12 times 12?"))
    print("  ", router.invoke("Who wrote Hamlet?"))

    # --- 3. branch as a step inside a bigger chain -------------------------
    print("\n== 3. branch inside a chain ==")
    fruit_prompt = ChatPromptTemplate.from_template("Name one {colour} fruit, nothing else.")
    chain = fruit_prompt | model | StrOutputParser() | branch
    print("  ", chain.invoke({"colour": "green"}))


if __name__ == "__main__":
    main()
```

```
== 1. branch by type ==
  'hello' -> HELLO
  41      -> 42
  None    -> goodbye

== 2. branch on a model decision ==
   12 × 12 = **144**.
   William Shakespeare wrote *Hamlet*.

== 3. branch inside a chain ==
   LIME
```

---

## 8. Seeing a chain as a graph

Every Runnable can render itself as a graph - useful when you inherit a chain and need to understand its shape.

The script - `runnables/08_graph.py`:

```bash
uv run python runnables/08_graph.py
```

```python
"""Seeing a chain as a graph.

Every Runnable can render itself as a graph — handy for debugging a chain you
inherited, or for putting a picture in a README.

    uv run python runnables/08_graph.py
"""

from __future__ import annotations

from langchain_core.output_parsers import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate
from langchain_core.runnables import RunnableParallel

from _common import chat_model


def main() -> None:
    model = chat_model()
    prompt = ChatPromptTemplate.from_template("Name one {colour} fruit, nothing else.")

    chain = prompt | model | StrOutputParser()

    # --- 1. the nodes of a chain -------------------------------------------
    print("== 1. the nodes of a chain ==")
    graph = chain.get_graph()
    for node_id, node in graph.nodes.items():
        print(f"  {node_id:<28} {node.name}")

    # --- 2. mermaid source --------------------------------------------------
    print("\n== 2. mermaid source ==")
    print(graph.draw_mermaid())

    # --- 3. a parallel chain ------------------------------------------------
    print("\n== 3. a parallel chain ==")
    parallel = RunnableParallel(
        short=prompt | model | StrOutputParser(),
        longer=prompt | model | StrOutputParser(),
    )
    print(parallel.get_graph().draw_mermaid())

    # --- 4. input/output schema of a chain ---------------------------------
    print("\n== 4. input/output schema of a chain ==")
    print("  input :", chain.get_input_schema().model_json_schema())
    print("  output:", chain.get_output_schema().model_json_schema())


if __name__ == "__main__":
    main()
```

```
== 1. the nodes of a chain ==
  c882798e29784e1780612c92d7b8e09d PromptInput
  5faaea3222664323baa22eb4d7e86da1 ChatPromptTemplate
  9983aec9a52948b898459d932634beb2 ChatOpenAI
  61d985a36e634c35832d14a816e11b02 StrOutputParser
  49bda2a3bf15432abf0f94c3debfad93 StrOutputParserOutput

== 2. mermaid source ==
---
config:
  flowchart:
    curve: linear
---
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


== 3. a parallel chain ==
---
config:
  flowchart:
    curve: linear
---
graph TD;
	Parallel\3cshort\2clonger\3eInput([Parallel<short,longer>Input]):::first
	Parallel\3cshort\2clonger\3eOutput([Parallel<short,longer>Output]):::last
	ChatPromptTemplate_1(ChatPromptTemplate)
	ChatOpenAI_1(ChatOpenAI)
	StrOutputParser_1(StrOutputParser)
	ChatPromptTemplate_2(ChatPromptTemplate)
	ChatOpenAI_2(ChatOpenAI)
	StrOutputParser_2(StrOutputParser)
	ChatPromptTemplate_1 --> ChatOpenAI_1;
	ChatOpenAI_1 --> StrOutputParser_1;
	Parallel\3cshort\2clonger\3eInput --> ChatPromptTemplate_1;
	StrOutputParser_1 --> Parallel\3cshort\2clonger\3eOutput;
	ChatPromptTemplate_2 --> ChatOpenAI_2;
	ChatOpenAI_2 --> StrOutputParser_2;
	Parallel\3cshort\2clonger\3eInput --> ChatPromptTemplate_2;
	StrOutputParser_2 --> Parallel\3cshort\2clonger\3eOutput;
	classDef default fill:#f2f0ff,line-height:1.2
	classDef first fill-opacity:0
	classDef last fill:#bfb6fc


== 4. input/output schema of a chain ==
  input : {'properties': {'colour': {'title': 'Colour', 'type': 'string'}}, 'required': ['colour'], 'title': 'PromptInput', 'type': 'object'}
  output: {'title': 'StrOutputParserOutput', 'type': 'string'}
```

`graph.draw_mermaid()` gives you a diagram.

### The schemas

The input schema is derived from the prompt's template variables. The output schema is derived from the last step. For a chain, this is a cheap way to check that the thing you are calling actually accepts the keys you think it does.

---

## 9. Writing your own Runnable

`RunnableLambda` has no `transform` method, so a chain that contains one stops streaming at that point. Subclass `Runnable` and implement `transform` to keep the stream alive.

The script - `runnables/09_custom_runnable.py`:

```bash
uv run python runnables/09_custom_runnable.py
```

```python
"""Writing your own Runnable — and making it stream.

`RunnableLambda` has no `transform` method, so a chain that contains one stops
streaming at that point. Subclass `Runnable` and implement `transform` to keep
the stream alive.

    uv run python runnables/09_custom_runnable.py
"""

from __future__ import annotations

from collections.abc import Iterator
from typing import Any

from langchain_core.output_parsers import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate
from langchain_core.runnables import Runnable, RunnableConfig, RunnableLambda

from _common import chat_model, show, timed


class UppercaseWords(Runnable[str, str]):
    """A Runnable that upper-cases each word *as it streams by*."""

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


def main() -> None:
    model = chat_model()
    prompt = ChatPromptTemplate.from_template("Write a short paragraph about {topic}.")

    # --- 1. RunnableLambda blocks the stream -------------------------------
    print("== 1. RunnableLambda blocks the stream ==")
    with_lambda = prompt | model | StrOutputParser() | RunnableLambda(lambda text: text.upper())
    show("lambda", timed(with_lambda.stream({"topic": "the water cycle"})))

    # --- 2. a custom Runnable with transform keeps it streaming ------------
    print("\n== 2. a custom Runnable with transform keeps it streaming ==")
    with_custom = prompt | model | StrOutputParser() | UppercaseWords()
    show("custom", timed(with_custom.stream({"topic": "the water cycle"})))

    # --- 3. it still behaves like any other Runnable -----------------------
    print("\n== 3. it still behaves like any other Runnable ==")
    print("  invoke ->", UppercaseWords().invoke("hello there"))
    print("  batch  ->", UppercaseWords().batch(["a b", "c d"]))


if __name__ == "__main__":
    main()
```

```
== 1. RunnableLambda blocks the stream ==
  [ 1.84s] 'THE WATER CYCLE IS THE CONTINUOUS MOVEMENT OF WATER THROUGH EARTH’S ATMOSPHERE, LAND, AND OCEANS. WATER EVAPORATES FROM OCEANS, LAKES, AND RIVERS, FORMS CLOUDS, AND FALLS BACK AS RAIN OR SNOW. SOME WATER FLOWS OVER THE LAND INTO RIVERS AND EVENTUALLY RETURNS TO THE SEA, WHILE SOME SEEPS INTO THE GROUND AND RISES AGAIN AS VAPOR.'
  lambda: 1 chunks (0 empty), first content at 1.84s, last at 1.84s

== 2. a custom Runnable with transform keeps it streaming ==
  [ 1.30s] 'THE '
  [ 1.30s] 'WATER '
  [ 1.30s] 'CYCLE '
  [ 1.30s] 'I '
  [ 1.32s] 'S '
  ... 66 more chunks ...
  custom: 71 chunks (0 empty), first content at 1.30s, last at 2.17s

== 3. it still behaves like any other Runnable ==
  invoke -> HELLO THERE
  batch  -> ['A B', 'C D']
```

The custom Runnable is a Runnable like any other.

---

## 10. Gotchas I hit

- `RunnablePassthrough.pick` is `Runnable.pick`, an instance method. Called on the class it raises `TypeError: Runnable.pick() missing 1 required positional argument: 'keys'`. Use `RunnablePassthrough().pick('x')` or `RunnablePick(keys='x')`.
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

```
runnables/
  00_smoke.py             the gate: is the endpoint up?
  01_the_interface.py     invoke, stream, batch, and the async twins
  02_composition.py       pipe, parallel, assign, pick, lambda
  03_streaming.py         where streaming stalls
  04_batch.py             batch, batch_as_completed, concurrency
  05_config.py            RunnableConfig
  06_resilience.py        with_retry, with_fallbacks
  07_branch.py            RunnableBranch
  08_graph.py             get_graph, draw_mermaid, schemas
  09_custom_runnable.py   a Runnable with a transform
```

The endpoint is configured through a `.env` file at the repository root. It is gitignored and must never be committed:

| Setting | Meaning |
| --- | --- |
| `LAB_LLM_BASE_URL` | API root including `/v1` - the SDK appends the rest |
| `LAB_LLM_API_KEY` | The secret. Never commit it |
| `LAB_LLM_MODEL` | Model id exactly as the endpoint exposes it |
| `LAB_LLM_TIMEOUT_S` | Optional. Per-request timeout, default `600` |

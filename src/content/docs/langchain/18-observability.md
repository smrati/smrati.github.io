---
title: "LangChain: Observability"
description: Watching a chain run - debug mode, the callback handlers, and the tags that make a trace readable
date: 2026-12-02
sidebar:
  order: 21
---

# LangChain: Observability

> **Audience:** Anyone who has debugged a chain by adding print statements and then had to delete them.

Three scripts in `course/18_observability/`. Everything here works **without a LangSmith account** - the callback handlers are local.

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

```python
from langchain_core.globals import set_debug

set_debug(True)
```

Everything LangChain does is printed. It is the fastest way to see what a chain is actually doing, and the fastest way to realise that a step you did not know about is there.

```python
set_debug(False)
```

Turn it off again. Debug mode is for when something is wrong, not for production.

---

## 2. The callback handlers

| Handler | Where it goes |
| --- | --- |
| `StdOutCallbackHandler` | one line per run, to stdout |
| `ConsoleCallbackHandler` | the full input and output of each step |
| `FileCallbackHandler` | the same, into a file |
| `FunctionCallbackHandler` | the same, into a function you write |

### Stdout

```python
from langchain_core.callbacks import StdOutCallbackHandler

chain.invoke({"colour": "red"}, config={"callbacks": [StdOutCallbackHandler()]})
```

One line per run. Cheap, and enough for a script.

### A file

```python
from langchain_core.callbacks import FileCallbackHandler

handler = FileCallbackHandler(str(log_file), mode="w")
chain.invoke({"colour": "yellow"}, config={"callbacks": [handler]})
```

```
  wrote 4821 bytes to langchain_course_chain.log
```

`mode="w"` overwrites, `"a"` appends.

### A function

This is the interesting one - it is how you send traces to your own system.

```python
from langchain_core.tracers.stdout import FunctionCallbackHandler

lines: list[str] = []


def write(text: str) -> None:
    lines.append(text)


handler = FunctionCallbackHandler(write)
chain.invoke({"colour": "green"}, config={"callbacks": [handler]})
```

```
  captured 47 lines
```

**A `FunctionCallbackHandler` is not a context manager.** `with FunctionCallbackHandler(write) as handler:` gives you:

```
TypeError: 'FunctionCallbackHandler' object does not support the context manager protocol
```

`FileCallbackHandler` is. That inconsistency is worth knowing before you write a `with` block around it.

### The full console handler

```python
from langchain_core.tracers import ConsoleCallbackHandler

chain.invoke({"colour": "orange"}, config={"callbacks": [ConsoleCallbackHandler()]})
```

The inputs and outputs of every step, printed. This is what `set_debug(True)` gives you, but scoped to one call rather than global.

---

## 3. Tags and metadata

Tags and metadata are the labels that make a trace readable later.

### A step that reads the config

```python
from langchain_core.runnables import RunnableConfig, RunnableLambda


def show_config(text: str, config: RunnableConfig) -> dict:
    return {
        "text": text,
        "tags": config.get("tags"),
        "metadata": config.get("metadata"),
    }


probe = RunnableLambda(show_config)
```

### Tags at invoke time

```python
probe.invoke(
    "hello",
    config={"tags": ["experiment-42"], "metadata": {"user": "alice"}},
)
```

```
  {'text': 'hello', 'tags': ['experiment-42'], 'metadata': {'user': 'alice'}}
```

### Tags baked in with `with_config`

```python
tagged = probe.with_config({"tags": ["production"], "metadata": {"version": "v1"}})
```

```
  {'text': 'hello', 'tags': ['production'], 'metadata': {'version': 'v1'}, ...}
```

And an invoke-time config still merges on top:

```python
tagged.invoke("hello", config={"tags": ["override"]})
```

```
  {'text': 'hello', 'tags': ['override', 'production'], 'metadata': {'version': 'v1'}, ...}
```

**Tags concatenate. Metadata merges key by key.** Scalar values are overridden. That is worth knowing, because it means `with_config` defaults do not disappear when you override one tag - they accumulate.

### Tags flow down the chain

```python
chain.invoke(
    {"colour": "red"},
    config={"tags": ["fruits"], "metadata": {"experiment": 1, "user": "alice"}},
)
```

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

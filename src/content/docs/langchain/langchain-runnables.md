---
title: LangChain Runnables
description: "The interface every LangChain component shares - composing with |, parallel branches, lambdas, passthrough, branching, and a real RAG pipeline"
date: 2026-12-28
sidebar:
  order: 8
---

# LangChain Runnables

> **Audience:** Anyone who has written a LangChain chain and wants to understand what the pieces underneath actually do.

Part of the [LangChain course](/langchain/00-course-map/). **Every snippet below is a complete script** — copy one into a new file, run it, and compare the output with the expected output shown underneath it.

This tutorial builds up from the Runnable interface to a small RAG pipeline. Lessons 1–6 need no API key; Lesson 7 uses an OpenAI-compatible chat model configured through `.env`.

---

## Table of Contents

1. [Setup](#1-setup)
2. [Lesson 1 — Understanding Runnables](#2-lesson-1--understanding-runnables)
3. [Lesson 2 — RunnableSequence](#3-lesson-2--runnablesequence)
4. [Lesson 3 — RunnableParallel](#4-lesson-3--runnableparallel)
5. [Lesson 4 — RunnableLambda in depth](#5-lesson-4--runnablelambda-in-depth)
6. [Lesson 5 — RunnablePassthrough and assign](#6-lesson-5--runnablepassthrough-and-assign)
7. [Lesson 6 — RunnableBranch, RunnableAssign and RunnableMap](#7-lesson-6--runnablebranch-runnableassign-and-runnablemap)
8. [Lesson 7 — Real-world RAG pipeline](#8-lesson-7--real-world-rag-pipeline)
9. [Lesson 8 — Knowledge check](#9-lesson-8--knowledge-check)
10. [What to take away](#10-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.10 or newer
- [uv](https://docs.astral.sh/uv/) (or pip/venv — the imports are the same)
- An OpenAI-compatible API endpoint and key (only needed for Lesson 7)

### Install dependencies

```bash
uv init runnables-demo
cd runnables-demo
uv add python-dotenv langchain-openai langchain-core
```

### Create `.env`

Lessons 1–6 don't call a model, but Lesson 7 does. Create a `.env` file in the project root and replace the values with your provider's details:

```bash
LAB_LLM_BASE_URL=https://api.minimax.io/v1
LAB_LLM_API_KEY=your-key-here
LAB_LLM_MODEL=MiniMax-M3.1-Flash
```

:::caution
Never commit `.env` to git — add it to `.gitignore` and keep your real key out of code and tutorials.
:::

Lesson 7 loads `.env` with `load_dotenv()` and builds the model like this:

```python
model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)
```

:::note
Model answer wording in Lesson 7 can vary between runs. Expected outputs are from actual runs; scripts contain `assert` lines for deterministic verification.
:::

---

## 2. Lesson 1 — Understanding Runnables

### The problem Runnables solve

A small LLM app usually needs to: take a question, build a prompt, call a model, parse the response, and return the result. Without a shared abstraction you'd write plain functions and call them in order — and then separately implement batching, streaming, retries, and tracing for every component.

**A Runnable is a standard interface.** Prompts, chat models, retrievers, output parsers, and your own Python functions all implement it, so they can be composed and executed the same way. You get `invoke`, `batch`, `stream`, async variants, and configuration for free.

### The three core execution methods

| Method | Input | Output | Use when |
| --- | --- | --- | --- |
| `invoke()` | one input | one result | single request |
| `batch()` | list of inputs | list of results, input order | many independent inputs |
| `stream()` | one input | iterator of chunks | partial results / live UI |

Async equivalents: `ainvoke()`, `abatch()`, `astream()`. Async lets a process yield while waiting; it is not automatically the same as parallel execution on multiple cores.

### `01_runnable_basics.py`

`RunnableLambda` wraps an ordinary Python function so it gets the Runnable interface.

```python
from langchain_core.runnables import RunnableLambda


def greet(name: str) -> str:
    return f"Hello, {name}!"


runnable = RunnableLambda(greet)

print("invoke:", runnable.invoke("Smrati"))
print("batch:", runnable.batch(["Smrati", "Aditya", "Sanidhya"]))
print("stream chunks:", list(runnable.stream("Smrati")))


def stream_words(text: str):
    for word in text.split():
        yield word + " "


streaming_runnable = RunnableLambda(stream_words)
print("word stream:")
for chunk in streaming_runnable.stream("Python is dynamically typed"):
    print(repr(chunk))
```

Run it:

```bash
uv run 01_runnable_basics.py
```

Expected output:

```text
invoke: Hello, Smrati!
batch: ['Hello, Smrati!', 'Hello, Aditya!', 'Hello, Sanidhya!']
stream chunks: ['Hello, Smrati!']
word stream:
'Python '
'is '
'dynamically '
'typed '
```

What to notice:

- `RunnableLambda(greet)` wraps the function; it does not call it at construction time.
- `batch()` returns results in input order and can run inputs concurrently depending on the Runnable implementation.
- A normal function returns one value, so `stream()` yields one chunk. A **generator** function yields incremental chunks — this is how streaming works for models that emit chunks as they generate.
- A chat model streams real token chunks the same way; the boundaries are provider-dependent and not guaranteed to match words.

### Composition preview: `|`

If `prompt`, `model`, and `parser` are all Runnables, then:

```python
chain = prompt | model | parser
result = chain.invoke({"topic": "Python"})
```

The `|` operator builds a `RunnableSequence`: each step's output becomes the next step's input. The next lesson covers sequences in detail.

---

## 3. Lesson 2 — RunnableSequence

`RunnableSequence` chains Runnables so the output of one becomes the input of the next. The `|` operator creates one; `.pipe()` does the same thing more verbosely.

### `02_runnable_sequence.py`

```python
from langchain_core.runnables import RunnableLambda


def multiply_by_two(value: int) -> int:
    return value * 2


def add_ten(value: int) -> int:
    return value + 10


def to_string(value: int) -> str:
    return str(value)


pipeline = (
    RunnableLambda(multiply_by_two)
    | RunnableLambda(add_ten)
    | RunnableLambda(to_string)
)

print("type:", type(pipeline).__name__)
print("invoke:", pipeline.invoke(5))
print("batch:", pipeline.batch([1, 2, 5]))

pipeline_with_pipe = (
    RunnableLambda(multiply_by_two)
    .pipe(RunnableLambda(add_ten))
    .pipe(RunnableLambda(to_string))
)
print("pipe equivalent:", pipeline_with_pipe.invoke(5))


def make_uppercase(value: str) -> str:
    return value.upper()


bad_pipeline = RunnableLambda(multiply_by_two) | RunnableLambda(make_uppercase)
try:
    bad_pipeline.invoke(5)
except Exception as error:
    print("mismatch error:", type(error).__name__)
    print("message:", str(error).splitlines()[0])
```

Run it:

```bash
uv run 02_runnable_sequence.py
```

Expected output:

```text
type: RunnableSequence
invoke: 20
batch: ['12', '14', '20']
pipe equivalent: 20
mismatch error: AttributeError
message: 'int' object has no attribute 'upper'
```

What to notice:

- `chain.invoke(x)` runs `x` through every step; you call it once on the whole pipeline.
- A `RunnableSequence` is itself a Runnable, so `batch()` and `stream()` work on the whole chain.
- **Types must line up.** The pipeline with `make_uppercase` is syntactically valid — it was created without error — but fails at runtime because `multiply_by_two` returns an `int` and `make_uppercase` calls `.upper()` on it.
- If a step returns a dict, the next step receives that dict.

### Practice

Build a pipeline that takes an integer, squares it, adds 5, converts the result to a string, and returns it from a single `pipeline.invoke(4)` call. Expected returned value: `"21"`.

---

## 4. Lesson 3 — RunnableParallel

`RunnableParallel` sends the **same input** to several independent Runnables and collects their outputs into a dictionary keyed by the names you give each branch.

### `03_runnable_parallel.py`

```python
from langchain_core.runnables import RunnableLambda, RunnableParallel


def generate_summary(question: str) -> str:
    return f"Summary: {question[:30]}"


def count_words(question: str) -> int:
    return len(question.split())


def classify_question(question: str) -> str:
    if "langchain" in question.lower():
        return "Technical"
    return "General"


parallel_runnable = RunnableParallel(
    summary=RunnableLambda(generate_summary),
    word_count=RunnableLambda(count_words),
    category=RunnableLambda(classify_question),
)

question = "What is LangChain and how does it work?"
print("parallel:", parallel_runnable.invoke(question))


def clean_question(question: str) -> str:
    return question.strip().lower()


pipeline = RunnableLambda(clean_question) | RunnableParallel(
    summary=RunnableLambda(generate_summary),
    word_count=RunnableLambda(count_words),
    category=RunnableLambda(classify_question),
)
print("combined:", pipeline.invoke("  What is LangChain?  "))

shorthand = RunnableLambda(clean_question) | {
    "summary": RunnableLambda(generate_summary),
    "word_count": RunnableLambda(count_words),
    "category": RunnableLambda(classify_question),
}
print("shorthand type:", type(shorthand).__name__)
print("shorthand:", shorthand.invoke("  What is LangChain?  "))

print(
    "batch:",
    parallel_runnable.batch(["What is LangChain?", "What is Python?"]),
)
```

Run it:

```bash
uv run 03_runnable_parallel.py
```

Expected output:

```text
parallel: {'summary': 'Summary: What is LangChain and how does', 'word_count': 8, 'category': 'Technical'}
combined: {'summary': 'Summary: what is langchain?', 'word_count': 3, 'category': 'Technical'}
shorthand type: RunnableSequence
shorthand: {'summary': 'Summary: what is langchain?', 'word_count': 3, 'category': 'Technical'}
batch: [{'summary': 'Summary: What is LangChain?', 'word_count': 3, 'category': 'Technical'}, {'summary': 'Summary: What is Python?', 'word_count': 3, 'category': 'General'}]
```

What to notice:

- Every branch receives the same input independently; the result dict uses your branch names as keys.
- Branch ordering in the constructor doesn't create data dependencies between branches.
- **Dict shorthand** works inside a sequence (`RunnableLambda(...) | {...}`): LangChain coerces the dict into a `RunnableParallel`, which is why the composed type is a `RunnableSequence`. A plain dict by itself is not a Runnable and has no `.invoke()` — wrap it in `RunnableParallel(...)` if you need a standalone object.
- `RunnableParallel` schedules independent branches for concurrent execution (a thread pool for sync Runnables, async scheduling for async ones). Tiny CPU operations may not benefit; I/O-bound calls (APIs, databases) do.

### `RunnableParallel` vs `batch()`

| | `RunnableParallel` | `batch()` |
| --- | --- | --- |
| Input | one input | list of inputs |
| Executes | several branches on that input | the whole pipeline once per input |
| Output | dict | list |

`parallel_runnable.batch([q1, q2])` returns a **list of dicts** — one dict per question. Calling `parallel_runnable.invoke(q)` returns **one dict**.

### Practice

Build a `RunnableParallel` for `"Learning LangChain is interesting"` with branches `word_count` (4), `character_count` (length after strip = 32), and `reversed` (`"gnitseretni si niahCgnaL gninraeL"`).

---

## 5. Lesson 4 — RunnableLambda in depth

`RunnableLambda` adapts any Python callable to the Runnable interface. Real pipelines mostly pass **dictionaries** between steps, not strings.

### `04_runnable_lambda_dict.py`

```python
from typing import Any

from langchain_core.runnables import RunnableLambda


def normalize_input(data: dict[str, Any]) -> dict[str, Any]:
    return {
        **data,
        "question": data["question"].strip().lower(),
    }


def add_metadata(data: dict[str, Any]) -> dict[str, Any]:
    question = data["question"]
    return {
        **data,
        "word_count": len(question.split()),
    }


pipeline = RunnableLambda(normalize_input) | RunnableLambda(add_metadata)

result = pipeline.invoke(
    {"question": "  What is LangChain?  ", "user_id": 101}
)
print(result)
assert result == {
    "question": "what is langchain?",
    "user_id": 101,
    "word_count": 3,
}
```

Run it:

```bash
uv run 04_runnable_lambda_dict.py
```

Expected output:

```text
{'question': 'what is langchain?', 'user_id': 101, 'word_count': 3}
```

What to notice:

- Each step receives the **complete output** of the previous step.
- `{**data, "key": value}` creates a new dict copying all original fields, then overrides or adds keys — it does not mutate the input dict.
- `dict[str, Any]` keeps things flexible; later you can use `TypedDict` or Pydantic models to describe the pipeline's data shape more strongly.

### Practice

Given `{"question": "  Explain vector databases in RAG  ", "user_id": 42, "top_k": 5}`, write two `RunnableLambda` steps: normalize the question (strip + lower) and add `word_count` plus `is_long_question` (`True` if more than 5 words). Expected output: `{'question': 'explain vector databases in rag', 'user_id': 42, 'top_k': 5, 'word_count': 5, 'is_long_question': False}`.

---

## 6. Lesson 5 — RunnablePassthrough and assign

`RunnablePassthrough` returns its input unchanged. It is useful inside `RunnableParallel` to keep the original input alongside computed fields, or with `.assign()` to enrich an existing dictionary.

### `05_runnable_passthrough.py`

```python
from typing import Any

from langchain_core.runnables import (
    RunnableLambda,
    RunnableParallel,
    RunnablePassthrough,
)

print("passthrough:", RunnablePassthrough().invoke("Hello LangChain!"))


def count_words(text: str) -> int:
    return len(text.split())


pipeline = RunnableParallel(
    original_question=RunnablePassthrough(),
    word_count=RunnableLambda(count_words),
)
print("parallel:", pipeline.invoke("What is LangChain?"))


def mock_retriever(question: str) -> list[str]:
    return [
        "RAG combines information retrieval with language generation.",
        "Vector databases help retrieve semantically relevant documents.",
    ]


def retrieve_from_dict(data: dict[str, Any]) -> list[str]:
    return mock_retriever(data["question"])


rag_pipeline = RunnablePassthrough.assign(
    context=RunnableLambda(retrieve_from_dict)
)
print("assign:", rag_pipeline.invoke({"question": "What is RAG?"}))


def classify_from_word_count(data: dict[str, Any]) -> str:
    return "long" if data["word_count"] > 5 else "short"


two_stage = (
    RunnablePassthrough.assign(
        word_count=RunnableLambda(
            lambda data: len(data["question"].split())
        )
    )
    | RunnablePassthrough.assign(
        question_type=RunnableLambda(classify_from_word_count)
    )
)
print(
    "two stage:",
    two_stage.invoke(
        {"question": "What is LangChain and how does it work?", "user_id": 101}
    ),
)
```

Run it:

```bash
uv run 05_runnable_passthrough.py
```

Expected output:

```text
passthrough: Hello LangChain!
parallel: {'original_question': 'What is LangChain?', 'word_count': 3}
assign: {'question': 'What is RAG?', 'context': ['RAG combines information retrieval with language generation.', 'Vector databases help retrieve semantically relevant documents.']}
two stage: {'question': 'What is LangChain and how does it work?', 'user_id': 101, 'word_count': 8, 'question_type': 'long'}
```

What to notice:

- `RunnablePassthrough()` returns the input as-is; inside `RunnableParallel` both branches receive the same original input.
- `RunnablePassthrough.assign(...)` **expects a dictionary input**: it runs the assigned Runnables on that dict and merges their outputs back with the original fields. It returns a new dict; original keys are preserved.
- **Assignments in one `.assign()` are independent.** In `assign(word_count=..., question_type=...)`, both functions receive the same original dict — `question_type` cannot see the newly computed `word_count`.
- To use one computed field in the next computation, chain **separate** `.assign()` stages with `|`, as in `two_stage`.
- Rewriting the enrichment manually with `{**data, ...}` in a `RunnableLambda` is equally valid; `.assign()` shines when you have several independently computed fields because each becomes its own reusable Runnable and can run in parallel.

### Practice

Given `{"question": "What is LangChain and how does it work?", "user_id": 101}`, use `RunnablePassthrough.assign()` to add `word_count` (8) and `question_type` (`"long"` if > 5 words else `"short"`), preserving the original fields. Then rewrite it with two chained `.assign()` stages so `question_type` reads `data["word_count"]`.

---

## 7. Lesson 6 — RunnableBranch, RunnableAssign and RunnableMap

### 7.1 `RunnableBranch` — conditional routing

`RunnableBranch` takes `(condition, runnable)` pairs followed by a default Runnable. Conditions are evaluated in order; the first truthy one wins. A condition can be a plain callable or a Runnable.

`06_runnable_branch.py`:

```python
from langchain_core.runnables import RunnableBranch, RunnableLambda


def is_short(question: str) -> bool:
    return len(question.split()) <= 5


def is_technical(question: str) -> bool:
    keywords = ["python", "database", "kubernetes", "langchain"]
    return any(word in question.lower() for word in keywords)


def handle_short(question: str) -> str:
    return f"Short: {question}"


def handle_technical(question: str) -> str:
    return f"Technical: {question}"


def handle_general(question: str) -> str:
    return f"General: {question}"


router = RunnableBranch(
    (RunnableLambda(is_short), RunnableLambda(handle_short)),
    (RunnableLambda(is_technical), RunnableLambda(handle_technical)),
    RunnableLambda(handle_general),
)

first = router.invoke("What is RAG?")
second = router.invoke("Explain Kubernetes architecture in detail for production clusters")
third = router.invoke("Tell me about the history of computers")
print(first)
print(second)
print(third)

assert first.startswith("Short:")
assert second.startswith("Technical:")
assert third.startswith("General:")
```

Run it:

```bash
uv run 06_runnable_branch.py
```

Expected output:

```text
Short: What is RAG?
Technical: Explain Kubernetes architecture in detail for production clusters
General: Tell me about the history of computers
```

What to notice:

- Each condition receives the original input; the first matching route handles it.
- Order matters: `"What is RAG?"` is only 3 words, so it matches `is_short` before any other rule could apply.
- The last argument is the default route when no condition matches.
- Use routing to send questions to different retrievers, prompts, or sub-chains.

### 7.2 `RunnableAssign` — explicit dictionary enrichment

`RunnableAssign` is the machinery behind `RunnablePassthrough.assign()`. It expects a `RunnableParallel` mapper, runs it on an input dictionary, and merges the resulting fields into the original dict.

`07_runnable_assign.py`:

```python
from typing import Any

from langchain_core.runnables import RunnableAssign, RunnableLambda, RunnableParallel


def count_words(data: dict[str, Any]) -> int:
    return len(data["question"].split())


def question_type(data: dict[str, Any]) -> str:
    return "long" if len(data["question"].split()) > 5 else "short"


mapper = RunnableParallel(
    word_count=RunnableLambda(count_words),
    question_type=RunnableLambda(question_type),
)
pipeline = RunnableAssign(mapper)

result = pipeline.invoke({"question": "What is LangChain?", "user_id": "101"})
print(result)
assert result == {
    "question": "What is LangChain?",
    "user_id": "101",
    "word_count": 3,
    "question_type": "short",
}
```

Run it:

```bash
uv run 07_runnable_assign.py
```

Expected output:

```text
{'question': 'What is LangChain?', 'user_id': '101', 'word_count': 3, 'question_type': 'short'}
```

What to notice:

- Each branch of `RunnableParallel` must be **named**; the function's return value becomes the value of that named field, and both functions receive the same original dict.
- `RunnableAssign` expects a `RunnableParallel` mapper — passing a bare `RunnableLambda` that returns a list or string fails because there are no field names to merge.
- In application code you'll usually write `RunnablePassthrough.assign(...)`; knowing `RunnableAssign` explains what happens underneath.

### 7.3 `RunnableMap` — alias of `RunnableParallel`

`RunnableMap` is an older name that aliases `RunnableParallel` in LangChain Core. They produce the same `RunnableParallel` object and behavior; prefer `RunnableParallel` in new code.

`08_runnable_map.py`:

```python
from langchain_core.runnables import RunnableLambda, RunnableMap, RunnableParallel


def extract_keywords(question: str) -> list[str]:
    keywords = ["postgresql", "connection", "errors"]
    return [word for word in keywords if word in question.lower()]


def classify_question(question: str) -> str:
    if "postgresql" in question.lower():
        return "database"
    return "general"


def count_words(question: str) -> int:
    return len(question.split())


pipeline = RunnableMap(
    keywords=RunnableLambda(extract_keywords),
    category=RunnableLambda(classify_question),
    word_count=RunnableLambda(count_words),
)

result = pipeline.invoke("How do I troubleshoot PostgreSQL connection errors?")
print(result)
print("map type:", type(pipeline).__name__)
print("parallel type:", type(RunnableParallel()).__name__)
```

Run it:

```bash
uv run 08_runnable_map.py
```

Expected output:

```text
{'keywords': ['postgresql', 'connection', 'errors'], 'category': 'database', 'word_count': 7}
map type: RunnableParallel
parallel type: RunnableParallel
```

`RunnableMap`, `RunnableParallel`, and `RunnableAssign` compared:

| Component | Input | Output | Preserves original dict? |
| --- | --- | --- | --- |
| `RunnableParallel` | any input | new dict of named results | no |
| `RunnableMap` | any input | alias of `RunnableParallel` | no |
| `RunnableAssign` | dict | original dict + new fields | yes |
| `RunnablePassthrough.assign()` | dict | convenience wrapper for `RunnableAssign(RunnableParallel(...))` | yes |

### Practice

Build a `RunnableBranch` router for a technical assistant: `"python"` or `"django"` → `"Python-related question"`, `"kubernetes"` or `"docker"` → `"Infrastructure-related question"`, otherwise → `"General question"`. Predicates must be case-insensitive. Test with `"How does Django middleware work?"`, `"Explain Kubernetes pods"`, and `"What is artificial intelligence?"`.

---

## 8. Lesson 7 — Real-world RAG pipeline

Now combine everything: classify the question, retrieve mock documents, build context, and send `question` + `context` through `prompt | model | StrOutputParser`. This script needs `.env` from setup.

`09_rag_pipeline.py`:

```python
import os
from typing import Any

from dotenv import load_dotenv
from langchain_core.output_parsers import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate
from langchain_core.runnables import RunnableLambda, RunnablePassthrough
from langchain_openai import ChatOpenAI

load_dotenv()

model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)

DOCUMENTS = {
    "rag": [
        "RAG (Retrieval Augmented Generation) combines information retrieval with language generation.",
        "A retriever fetches relevant documents from a knowledge base and passes them to the model as context.",
    ],
    "kubernetes": [
        "Kubernetes is a container orchestration platform that manages Pods and Services.",
    ],
    "general": [
        "No relevant documents found in the knowledge base.",
    ],
}


def classify_question(data: dict[str, Any]) -> str:
    question = data["question"].lower()
    if "rag" in question or "retrieval" in question:
        return "rag"
    if "kubernetes" in question or "k8s" in question:
        return "kubernetes"
    return "general"


def retrieve_documents(data: dict[str, Any]) -> list[str]:
    category = data["category"]
    documents = DOCUMENTS.get(category, DOCUMENTS["general"])
    print(f"Retrieved {len(documents)} document(s) for category '{category}'")
    return documents


def build_context(data: dict[str, Any]) -> str:
    return "\n\n".join(data["documents"])


prompt = ChatPromptTemplate.from_messages(
    [
        (
            "system",
            "Answer the question using only the context below. "
            "If the context does not contain the answer, say you don't know.\n\n"
            "Context:\n{context}",
        ),
        ("human", "{question}"),
    ]
)

enrichment = (
    RunnablePassthrough.assign(category=RunnableLambda(classify_question))
    | RunnablePassthrough.assign(documents=RunnableLambda(retrieve_documents))
    | RunnablePassthrough.assign(context=RunnableLambda(build_context))
)

chain = enrichment | prompt | model | StrOutputParser()

answer = chain.invoke({"question": "What does RAG combine?"})
print("answer:", answer)
assert "retrieval" in answer.lower() and "generation" in answer.lower()
```

Run it:

```bash
uv run 09_rag_pipeline.py
```

Expected output (answer wording varies):

```text
Retrieved 2 document(s) for category 'rag'
answer: RAG combines information retrieval with language generation.
```

What to notice:

- Each `.assign()` stage enriches the dict and the next stage sees the new fields; separate stages create order, while branches inside one stage are independent.
- `prompt` picks `{question}` and `{context}` from the dict; other keys (`category`, `documents`) pass along harmlessly.
- `prompt | model | StrOutputParser()` is a `RunnableSequence` — you can call `.invoke()`, `.batch()`, or `.stream()` on the whole chain.
- `StrOutputParser` turns the final `AIMessage` into a string.
- The grounded prompt tells the model to answer **only** from context; with real retrieval this limits hallucinations, but it does not replace enforcing access control in the retrieval layer.

---

## 9. Lesson 8 — Knowledge check

1. What does `RunnableLambda(fn)` do — execute `fn` now, or wrap it?
2. `runnable.batch([2, 3, 4])` on a square Runnable returns what?
3. What does `|` create, and what does the next step receive?
4. What is the difference between `RunnableParallel` and `batch()`?
5. What does `RunnableParallel` return when given named branches?
6. Inside `RunnablePassthrough.assign(word_count=..., question_type=...)`, can `question_type` read `word_count`? How do you make it?
7. What does `RunnableBranch` do when two conditions match?
8. Is there a functional difference between `RunnableMap` and `RunnableParallel`?

<details>
<summary>Answers</summary>

1. Wraps `fn` — it does not execute during construction.
2. `[4, 9, 16]` — a list, in input order.
3. A `RunnableSequence`; each step receives the previous step's output, and the sequence itself supports `invoke`/`batch`/`stream`.
4. `RunnableParallel` runs multiple branches on **one** input and returns a dict; `batch()` runs the whole Runnable on **multiple** inputs and returns a list.
5. A dictionary whose keys are the branch names.
6. No — both assigned Runnables receive the original input dict. Chain a second `.assign()` stage with `|` to use `word_count`.
7. The first matching condition wins (evaluation order matters).
8. No — `RunnableMap` is an alias for `RunnableParallel`.

</details>

---

## 10. What to take away

- A **Runnable** is a common execution interface (`invoke`, `batch`, `stream` + async variants) shared by prompts, models, parsers, retrievers, and your functions.
- **`|` / `RunnableSequence`** chains steps; adjacent output and input types must match.
- **`RunnableParallel`** runs independent branches on the same input and returns a dict; a dict literal inside a sequence is coerced to `RunnableParallel`.
- **`RunnableLambda`** adapts any callable; real pipelines pass dicts and return new dicts via `{**data, ...}`.
- **`RunnablePassthrough`** preserves input; **`RunnablePassthrough.assign()` / `RunnableAssign`** enrich a dictionary. Assignments in one call are independent; chain `.assign()` stages for sequential dependencies.
- **`RunnableBranch`** routes to the first truthy condition, with a default fallback.
- **`RunnableMap`** is just an alias of `RunnableParallel`; prefer `RunnableParallel`.
- Real RAG pipelines are composed from these pieces: enrich input → retrieve → build context → `prompt | model | parser`.

---
title: "LangChain: Vector stores and retrievers"
description: Adding documents to a store, searching it, filtering it, and turning it into a Runnable
date: 2026-12-29
sidebar:
  order: 11
---

# LangChain: Vector stores and retrievers

> **Audience:** Anyone who has wired up a vector store and then wondered how to make it return something useful.

Part of the [LangChain course](/langchain/00-course-map/). **Each lesson starts with a short focus snippet** showing only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output below.

---

## Table of Contents

1. [Setup](#1-setup)
2. [Adding and searching](#2-adding-and-searching)
3. [Filtering](#3-filtering)
4. [A retriever is a Runnable](#4-a-retriever-is-a-runnable)
5. [What to take away](#5-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.10 or newer
- [uv](https://docs.astral.sh/uv/) (or pip/venv — the imports are the same)
- No API key or model is needed: every script uses an in-memory store and a deterministic local embedding helper, so no `.env` file is required.

### Install dependencies

```bash
uv init langchain-vectorstores-demo
cd langchain-vectorstores-demo
uv add langchain-core
```

:::caution
This lesson needs no credentials. If you later add a `.env` with an API key, never commit it to git — add it to `.gitignore` and keep your real key out of code and tutorials.
:::

:::note
All three full scripts define the same tiny `TinyEmbeddings` helper and four mock `Document`s inline. Results are deterministic for these fixed texts and library version, except that the order of documents tied at the same score can vary. Focus snippets assume `TinyEmbeddings`, `DOCS`, and a populated `store` from the full script in each section.
:::

---

## 2. Adding and searching

`01_in_memory.py` — focus on building a store, adding documents, and searching (assumes `TinyEmbeddings` and `DOCS` from the full script):

```python
store = InMemoryVectorStore(embedding=TinyEmbeddings())
print("type:", type(store).__name__)
ids = store.add_documents(DOCS)
print("added:", len(ids))

hits = store.similarity_search("how does water move around the earth?", k=3)
print("top:", hits[0].metadata["source"])

scored = store.similarity_search_with_score("how does water move around the earth?", k=1)
for document, score in scored:
    print(f"{score:.4f}  {document.metadata['source']}")
```

Expected output (`uv run 01_in_memory.py`, no API key needed, full script below):

```text
type: InMemoryVectorStore
added: 4
hit: geography/water-cycle
hit: geography/glaciers
hit: engineering/chunking
scores:
  0.8944  geography/water-cycle
  0.0000  geography/glaciers
  0.0000  engineering/chunking
after add: ['geography/glaciers', 'geography/sea-ice']
```

What to notice:

- The store embeds each document once, right now, when you add it. That is the index-time cost.
- `similarity_search` returns `Document` objects (with their metadata), not vectors.
- **Look at the margin.** `0.8944` for the matching passage versus `0.0000` for the rest is a confident answer. If the top two were close together, you would have a query the corpus cannot answer, and you would want to know that before you pay for a model call. That is why `similarity_search_with_score` exists — a retriever that returns only documents hides the information you need to decide whether to trust them.
- Adding a new document makes it searchable immediately.

<details>
<summary>Full runnable script: <code>01_in_memory.py</code></summary>

```python
import math
import re

from langchain_core.documents import Document
from langchain_core.embeddings import Embeddings
from langchain_core.vectorstores import InMemoryVectorStore


class TinyEmbeddings(Embeddings):
    WORDS = ["water", "cycle", "quartz", "mineral", "chunk", "overlap", "glaciers", "ice", "sea", "rocks"]

    def _vector(self, text: str) -> list[float]:
        words = re.findall(r"[a-z]+", text.lower())
        values = [float(words.count(word)) for word in self.WORDS]
        values.append(1.0 if sum(values) == 0 else 0.0)
        length = math.sqrt(sum(value * value for value in values))
        return [value / length for value in values]

    def embed_documents(self, texts: list[str]) -> list[list[float]]:
        return [self._vector(text) for text in texts]

    def embed_query(self, text: str) -> list[float]:
        return self._vector(text)


DOCS = [
    Document(
        page_content="The water cycle moves water around the Earth.",
        metadata={"source": "geography/water-cycle", "topic": "water cycle"},
    ),
    Document(
        page_content="Quartz is a hard mineral found in rocks.",
        metadata={"source": "science/minerals", "topic": "minerals"},
    ),
    Document(
        page_content="Chunk size and overlap decide what a search finds.",
        metadata={"source": "engineering/chunking", "topic": "chunking"},
    ),
    Document(
        page_content="Glaciers are slow rivers of ice.",
        metadata={"source": "geography/glaciers", "topic": "water cycle"},
    ),
]

store = InMemoryVectorStore(embedding=TinyEmbeddings())
print("type:", type(store).__name__)
ids = store.add_documents(DOCS)
print("added:", len(ids))

hits = store.similarity_search("how does water move around the earth?", k=3)
for document in hits:
    print("hit:", document.metadata["source"])

print("scores:")
scored = store.similarity_search_with_score("how does water move around the earth?", k=3)
for document, score in scored:
    print(f"  {score:.4f}  {document.metadata['source']}")

store.add_documents(
    [
        Document(
            page_content="Sea ice melts in summer.",
            metadata={"source": "geography/sea-ice", "topic": "water cycle"},
        )
    ]
)
hits = store.similarity_search("glaciers and ice", k=2)
print("after add:", [document.metadata["source"] for document in hits])

assert len(ids) == 4
assert hits[0].metadata["source"] == "geography/glaciers"
```

</details>

### With the scores

The margin is the useful part. A retriever that returns only documents hides the information you need to decide whether to trust them.

### Adding more, then searching again

The store picks up the new document immediately.

---

## 3. Filtering

There are two spellings of a filter, and **which one works depends on the store**:

```text
filter={...}          - equality, for stores with a filter DSL
filter=fn(...)        - a callable, for stores in Python
```

`InMemoryVectorStore` wants the callable.

`02_filter.py` — focus on filtering with a callable (assumes `TinyEmbeddings`, `DOCS`, and `InMemoryVectorStore` from the full script):

```python
store = InMemoryVectorStore(embedding=TinyEmbeddings())
store.add_documents(DOCS)

hits = store.similarity_search(
    "water cycle",
    k=3,
    filter=lambda document: document.metadata["topic"] == "water cycle",
)
print([document.metadata["source"] for document in hits])
```

Expected output (`uv run 02_filter.py`, no API key needed, full script below):

```text
no filter: ['geography/water-cycle', 'geography/glaciers', 'engineering/chunking']
topic water cycle: ['geography/water-cycle', 'geography/glaciers']
geography sources: ['geography/water-cycle', 'geography/glaciers']
dict filter TypeError: 'dict' object is not callable
empty filter hits: 0
```

What to notice:

- A filter on one metadata field removes non-matching passages before the query is scored: the minerals and chunking passages are gone.
- **The filter runs first**, and only then is the query applied to what is left. That is the important part: a filter narrows the search space, it does not filter the results afterwards.
- The dict form is not universal. A store backed by a database often accepts a filter dict, but this in-memory store calls the filter, so it wants a function. **Read the store's own docs before you write the filter.** A `TypeError` here is the store telling you it does not speak that dialect — and a store that accepts a dict but does not understand your keys will quietly return the wrong thing instead of raising.
- A filter that matches nothing returns nothing. That is correct, but it means a bad filter looks exactly like an empty index. If your search suddenly returns nothing, check the filter first.

<details>
<summary>Full runnable script: <code>02_filter.py</code></summary>

```python
import math
import re

from langchain_core.documents import Document
from langchain_core.embeddings import Embeddings
from langchain_core.vectorstores import InMemoryVectorStore


class TinyEmbeddings(Embeddings):
    WORDS = ["water", "cycle", "quartz", "mineral", "chunk", "overlap", "glaciers", "ice", "sea", "rocks"]

    def _vector(self, text: str) -> list[float]:
        words = re.findall(r"[a-z]+", text.lower())
        values = [float(words.count(word)) for word in self.WORDS]
        values.append(1.0 if sum(values) == 0 else 0.0)
        length = math.sqrt(sum(value * value for value in values))
        return [value / length for value in values]

    def embed_documents(self, texts: list[str]) -> list[list[float]]:
        return [self._vector(text) for text in texts]

    def embed_query(self, text: str) -> list[float]:
        return self._vector(text)


DOCS = [
    Document(
        page_content="The water cycle moves water around the Earth.",
        metadata={"source": "geography/water-cycle", "topic": "water cycle"},
    ),
    Document(
        page_content="Quartz is a hard mineral found in rocks.",
        metadata={"source": "science/minerals", "topic": "minerals"},
    ),
    Document(
        page_content="Chunk size and overlap decide what a search finds.",
        metadata={"source": "engineering/chunking", "topic": "chunking"},
    ),
    Document(
        page_content="Glaciers are slow rivers of ice.",
        metadata={"source": "geography/glaciers", "topic": "water cycle"},
    ),
]

store = InMemoryVectorStore(embedding=TinyEmbeddings())
store.add_documents(DOCS)

hits = store.similarity_search("water cycle", k=3)
print("no filter:", [document.metadata["source"] for document in hits])

hits = store.similarity_search(
    "water cycle", k=3, filter=lambda document: document.metadata["topic"] == "water cycle"
)
print("topic water cycle:", [document.metadata["source"] for document in hits])

hits = store.similarity_search(
    "water", k=5, filter=lambda document: document.metadata["source"].startswith("geography")
)
print("geography sources:", [document.metadata["source"] for document in hits])

try:
    store.similarity_search("water", k=3, filter={"topic": "water cycle"})
except TypeError as error:
    print("dict filter TypeError:", error)

hits = store.similarity_search(
    "quartz", k=3, filter=lambda document: document.metadata["topic"] == "nothing"
)
print("empty filter hits:", len(hits))

assert all(
    document.metadata["topic"] == "water cycle"
    for document in store.similarity_search(
        "water cycle", k=3, filter=lambda document: document.metadata["topic"] == "water cycle"
    )
)
assert len(hits) == 0
```

</details>

### A filter on one field

The minerals passage is gone. **The filter ran first**, and only then was the query applied to what was left. That is the important part: a filter narrows the search space, it does not filter the results afterwards.

### The dict form is not universal

A store backed by a database often accepts a filter dict. This in-memory store calls the filter, so it wants a function.

**Read the store's own docs before you write the filter.** A `TypeError` here is the store telling you it does not speak that dialect — and a store that accepts a dict but does not understand your keys will quietly return the wrong thing instead of raising.

### A filter can exclude everything

Correct, but it means a bad filter looks exactly like an empty index. If your search suddenly returns nothing, check the filter first.

---

## 4. A retriever is a Runnable

A retriever has `invoke`, `batch`, `stream` and `stream_log` — the same interface as every other `Runnable`. That is why it drops straight into a chain.

`03_retriever.py` — focus on `as_retriever` and composing it with a prompt (assumes populated `store`, `itemgetter`, and `prompt` from the full script):

```python
retriever = store.as_retriever(search_kwargs={"k": 2})
print("type:", type(retriever).__name__)
found = retriever.invoke("how does water move around the earth?")
print("sources:", [document.metadata["source"] for document in found])

chain = (
    {"context": itemgetter("question") | retriever, "question": itemgetter("question")}
    | prompt
)
rendered = chain.invoke({"question": "how does water move around the earth?"}).to_string()
print("chain type:", type(chain).__name__)
```

Expected output (`uv run 03_retriever.py`, no API key needed, full script below):

```text
type: VectorStoreRetriever
invoke: list of Document
sources: ['geography/water-cycle', 'geography/glaciers']
k=1: 1 results, top=engineering/chunking
k=3: 3 results, top=engineering/chunking
chain type: RunnableSequence
water cycle in prompt: True
branch sources: ['geography/water-cycle', 'geography/glaciers']
without itemgetter: AttributeError
filtered: ['engineering/chunking']
```

What to notice:

- `as_retriever` wraps the store in a `VectorStoreRetriever`, a `Runnable` you can compose.
- `search_kwargs` is passed straight through to the store; `k` changes how many documents come back.
- **`itemgetter("question")` is the part that trips people up.** The parallel dict step hands every branch the *whole* input, so a retriever that wants a string would get the dict. Without `itemgetter`, you get `AttributeError: 'dict' object has no attribute 'lower'` — an honest error.
- A filter in `search_kwargs` becomes part of the retriever, so it applies on every search the retriever makes.

<details>
<summary>Full runnable script: <code>03_retriever.py</code></summary>

```python
import math
import re
from operator import itemgetter

from langchain_core.documents import Document
from langchain_core.embeddings import Embeddings
from langchain_core.prompts import ChatPromptTemplate
from langchain_core.vectorstores import InMemoryVectorStore


class TinyEmbeddings(Embeddings):
    WORDS = ["water", "cycle", "quartz", "mineral", "chunk", "overlap", "glaciers", "ice", "sea", "rocks"]

    def _vector(self, text: str) -> list[float]:
        words = re.findall(r"[a-z]+", text.lower())
        values = [float(words.count(word)) for word in self.WORDS]
        values.append(1.0 if sum(values) == 0 else 0.0)
        length = math.sqrt(sum(value * value for value in values))
        return [value / length for value in values]

    def embed_documents(self, texts: list[str]) -> list[list[float]]:
        return [self._vector(text) for text in texts]

    def embed_query(self, text: str) -> list[float]:
        return self._vector(text)


DOCS = [
    Document(
        page_content="The water cycle moves water around the Earth.",
        metadata={"source": "geography/water-cycle", "topic": "water cycle"},
    ),
    Document(
        page_content="Quartz is a hard mineral found in rocks.",
        metadata={"source": "science/minerals", "topic": "minerals"},
    ),
    Document(
        page_content="Chunk size and overlap decide what a search finds.",
        metadata={"source": "engineering/chunking", "topic": "chunking"},
    ),
    Document(
        page_content="Glaciers are slow rivers of ice.",
        metadata={"source": "geography/glaciers", "topic": "water cycle"},
    ),
]

store = InMemoryVectorStore(embedding=TinyEmbeddings())
store.add_documents(DOCS)

retriever = store.as_retriever(search_kwargs={"k": 2})
print("type:", type(retriever).__name__)
found = retriever.invoke("how does water move around the earth?")
print("invoke:", type(found).__name__, "of", type(found[0]).__name__)
print("sources:", [document.metadata["source"] for document in found])

for k in [1, 3]:
    hits = store.as_retriever(search_kwargs={"k": k}).invoke("chunk size and overlap")
    print(f"k={k}: {len(hits)} results, top={hits[0].metadata['source']}")

prompt = ChatPromptTemplate.from_template(
    "Answer using only these passages:\n\n{context}\n\nQuestion: {question}"
)
chain = (
    {
        "context": itemgetter("question") | retriever,
        "question": itemgetter("question"),
    }
    | prompt
)
print("chain type:", type(chain).__name__)
rendered = chain.invoke({"question": "how does water move around the earth?"}).to_string()
print("water cycle in prompt:", "geography/water-cycle" in rendered)

context = (itemgetter("question") | retriever).invoke(
    {"question": "how does water move around the earth?"}
)
print("branch sources:", [document.metadata["source"] for document in context])

try:
    retriever.invoke({"question": "how does water move around the earth?"})
except AttributeError as error:
    print("without itemgetter:", type(error).__name__)

filtered = store.as_retriever(
    search_kwargs={
        "k": 5,
        "filter": lambda document: document.metadata["topic"] == "chunking",
    }
)
print("filtered:", [d.metadata["source"] for d in filtered.invoke("chunk size and overlap")])

assert found[0].metadata["source"] == "geography/water-cycle"
assert "geography/water-cycle" in rendered
```

</details>

### `search_kwargs` goes straight through

`k` is passed to the store as it is.

### It composes with everything

This is the whole RAG pattern, in one expression:

```python
chain = (
    {
        "context": itemgetter("question") | retriever,
        "question": itemgetter("question"),
    }
    | prompt
    | StrOutputParser()
)
```

**`itemgetter("question")` is the part that trips people up.** The parallel step hands every branch the *whole* input, so a retriever that wants a string would get the dict. `itemgetter` pulls the question out first.

Without it, you get:

```text
AttributeError
'dict' object has no attribute 'lower'
```

Which is at least an honest error.

### A filter can be part of the retriever

The filter goes in `search_kwargs`, so it applies on every search the retriever makes.

---

## 5. What to take away

- **`add_documents` embeds once.** That is the index-time cost; searches pay one embedding plus the comparison.
- **Ask for the scores.** The margin between the top hits tells you whether to trust the result.
- **A filter narrows the search space** before the query is applied, and the dialect is store-specific.
- **A retriever is a Runnable**, so it composes with prompts, models and parsers.
- **Use `itemgetter("question") | retriever`** when the input is a dict, or the retriever gets the whole dict.

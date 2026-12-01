---
title: "LangChain: Vector stores and retrievers"
description: Adding documents to a store, searching it, filtering it, and turning it into a Runnable
date: 2026-12-02
sidebar:
  order: 11
---

# LangChain: Vector stores and retrievers

> **Audience:** Anyone who has wired up a vector store and then wondered how to make it return something useful.

Three scripts in `course/08_vectorstores/`.

---

## Table of Contents

1. [Adding and searching](#1-adding-and-searching)
2. [Filtering](#2-filtering)
3. [A retriever is a Runnable](#3-a-retriever-is-a-runnable)

---

## 1. Adding and searching

```python
from langchain_core.vectorstores import InMemoryVectorStore

store = InMemoryVectorStore(embedding=embeddings)
ids = store.add_documents(corpus)
```

```
  added    -> 8
  ids      -> ['24f2ccf0-caf3-4367-a225-c0e49fb9a858', 'dbeb5275-4cc8-4380-8805-90cbbdc17eae', ...]
```

The store embeds each document once, right now, when you add it. That is the index-time cost.

Searching:

```python
hits = store.similarity_search("how does water move around the earth?", k=3)
```

```
  hit 0: geography/water-cycle
          The water cycle describes how water moves around the Earth. Wate...
  hit 1: science/minerals
          Quartz is the most common mineral in the Earth's crust. It is a hard c...
  hit 2: engineering/chunking
          Text is split into chunks before it is embedded. Chunk size and overla...
```

The right passage is first, and the margin is clear.

### With the scores

```python
scored = store.similarity_search_with_score("how does water move around the earth?", k=3)
```

```
  0.5088  geography/water-cycle
  0.0818  science/minerals
  0.0658  engineering/chunking
```

**Look at the margin.** `0.51` against `0.08` - that is a confident answer. If the top two were `0.51` and `0.49`, you would have a query the model cannot answer, and you would want to know that before you pay for a model call.

This is why `similarity_search_with_score` exists. A retriever that returns only documents hides the information you need to decide whether to trust them.

### Adding more, then searching again

```python
store.add_documents([
    Document(
        page_content="Glaciers are slow rivers of ice that flow towards the sea.",
        metadata={"source": "geography/glaciers", "topic": "water cycle"},
    )
])
```

```
   geography/glaciers
   science/minerals
```

The store picks up the new document immediately.

---

## 2. Filtering

There are two spellings of a filter, and **which one works depends on the store**:

```python
filter={...}     # equality, for stores with a filter DSL
filter=fn(...)   # a callable, for stores in Python
```

`InMemoryVectorStore` wants the callable.

### No filter

```
   science/minerals | minerals
   engineering/metadata | filtering
   engineering/rag | RAG
```

### A filter on one field

```python
hits = store.similarity_search(
    "what is quartz",
    k=3,
    filter=lambda document: document.metadata["topic"] == "water cycle",
)
```

```
   geography/water-cycle | water cycle
```

The quartz passage is gone. **The filter ran first**, and only then was the query applied to what was left. That is the important part: a filter narrows the search space, it does not filter the results afterwards.

### Several fields

```python
filter=lambda document: document.metadata["source"].startswith("geography")
```

```
   geography/water-cycle
   geography/sahara
```

### The dict form is not universal

```python
store.similarity_search("...", k=3, filter={"topic": "water cycle"})
```

```
   TypeError -> 'dict' object is not callable
```

A store backed by a database often accepts a filter dict. This in-memory store calls the filter, so it wants a function.

**Read the store's own docs before you write the filter.** A `TypeError` here is the store telling you it does not speak that dialect - and a store that accepts a dict but does not understand your keys will quietly return the wrong thing instead of raising.

### A filter can exclude everything

```python
filter=lambda document: document.metadata["topic"] == "nothing matches this"
```

```
  hits -> 0
```

Correct, but it means a bad filter looks exactly like an empty index. If your search suddenly returns nothing, check the filter first.

---

## 3. A retriever is a Runnable

```python
retriever = store.as_retriever(search_kwargs={"k": 2})
print(type(retriever).__name__)
```

```
  type -> VectorStoreRetriever
```

It has `invoke`, `batch`, `stream` and `stream_log` - the same interface as every other Runnable. That is why it drops straight into a chain:

```python
found = retriever.invoke("how does water move around the earth?")
```

```
  type -> list of Document
   geography/water-cycle
   science/minerals
```

### `search_kwargs` goes straight through

```python
for k in [1, 3]:
    retriever = store.as_retriever(search_kwargs={"k": k})
    found = retriever.invoke("chunk size and overlap")
```

```
  k=1 -> ['engineering/chunking']
  k=3 -> ['engineering/chunking', 'science/minerals', 'engineering/metadata']
```

### It composes with everything

This is the whole RAG pattern, in one expression:

```python
from operator import itemgetter

from langchain_core.runnables import RunnablePassthrough

chain = (
    {
        "context": itemgetter("question") | retriever,
        "question": RunnablePassthrough(),
    }
    | prompt
    | model
    | StrOutputParser()
)
```

**`itemgetter("question")` is the part that trips people up.** The parallel step hands every branch the *whole* input, so a retriever that wants a string would get the dict. `itemgetter` pulls the question out first.

Without it, you get:

```
AttributeError: 'dict' object has no attribute 'lower'
```

Which is at least an honest error.

### A filter can be part of the retriever

```python
retriever = store.as_retriever(
    search_kwargs={
        "k": 5,
        "filter": lambda document: document.metadata["topic"] == "chunking",
    }
)
```

```
   ['engineering/chunking']
```

---

## What to take away

- **`add_documents` embeds once.** That is the index-time cost; searches pay one embedding plus the comparison.
- **Ask for the scores.** The margin between the top hits tells you whether to trust the result.
- **A filter narrows the search space** before the query is applied, and the dialect is store-specific.
- **A retriever is a Runnable**, so it composes with prompts, models and parsers.
- **Use `itemgetter("question") | retriever`** when the input is a dict, or the retriever gets the whole dict.

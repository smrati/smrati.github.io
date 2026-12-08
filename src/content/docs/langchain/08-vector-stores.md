---
title: "LangChain: Vector stores and retrievers"
description: Adding documents to a store, searching it, filtering it, and turning it into a Runnable
date: 2026-12-02
sidebar:
  order: 11
---

# LangChain: Vector stores and retrievers

> **Audience:** Anyone who has wired up a vector store and then wondered how to make it return something useful.

Part of the [LangChain course](/langchain/00-course-map/). Three scripts in `course/08_vectorstores/`. **Every lesson below shows the whole script**, so you can copy one block into a file and run it - the command is printed above it.

---

## Table of Contents

1. [Adding and searching](#1-adding-and-searching)
2. [Filtering](#2-filtering)
3. [A retriever is a Runnable](#3-a-retriever-is-a-runnable)

---

## 1. Adding and searching

The script - `course/08_vectorstores/00_in_memory.py`:

```bash
uv run python course/08_vectorstores/00_in_memory.py
```

```python
"""Adding documents to a vector store and searching it.

    uv run python course/08_vectorstores/00_in_memory.py
"""

from __future__ import annotations

from langchain_core.vectorstores import InMemoryVectorStore

from _corpus import documents
from _embeddings import KeywordEmbeddings


def main() -> None:
    corpus = documents()
    texts = [document.page_content for document in corpus]
    embeddings = KeywordEmbeddings(texts)

    # --- 1. build the store --------------------------------------------------
    print("== 1. build the store ==")
    store = InMemoryVectorStore(embedding=embeddings)
    print("  type ->", type(store).__name__)
    print("  It holds the vectors and the documents, in memory.")

    # --- 2. add the documents ------------------------------------------------
    print("\n== 2. add the documents ==")
    ids = store.add_documents(corpus)
    print("  added    ->", len(ids))
    print("  ids      ->", ids[:3], "...")
    print("  The store embeds each document once, right now.")

    # --- 3. search ------------------------------------------------------------
    print("\n== 3. search ==")
    hits = store.similarity_search("how does water move around the earth?", k=3)
    for index, document in enumerate(hits):
        print(f"  hit {index}: {document.metadata['source']}")
        print(f"          {document.page_content[:70]}...")

    # --- 4. search with the scores --------------------------------------------
    print("\n== 4. search with the scores ==")
    scored = store.similarity_search_with_score(
        "how does water move around the earth?", k=3
    )
    for document, score in scored:
        print(f"  {score:.4f}  {document.metadata['source']}")

    # --- 5. add more, then search again ---------------------------------------
    print("\n== 5. add more, then search again ==")
    from langchain_core.documents import Document

    store.add_documents(
        [
            Document(
                page_content="Glaciers are slow rivers of ice that flow towards the sea.",
                metadata={"source": "geography/glaciers", "topic": "water cycle"},
            )
        ]
    )
    hits = store.similarity_search("glaciers flowing to the sea", k=2)
    for document in hits:
        print("  ", document.metadata["source"])


if __name__ == "__main__":
    main()
```

```
== 1. build the store ==
  type -> InMemoryVectorStore
  It holds the vectors and the documents, in memory.

== 2. add the documents ==
  added    -> 8
  ids      -> ['6ef972be-68f1-4e33-97bf-16cb09effddb', '066edcdf-bdcf-49fb-9c25-82061e33b3de', 'aed6732a-4a3e-4fd6-98f1-33d31cf0edd9'] ...
  The store embeds each document once, right now.

== 3. search ==
  hit 0: geography/water-cycle
          The water cycle describes how water moves around the Earth. Water evap...
  hit 1: science/minerals
          Quartz is the most common mineral in the Earth's crust. It is a hard c...
  hit 2: engineering/chunking
          Text is split into chunks before it is embedded. Chunk size and overla...

== 4. search with the scores ==
  0.5088  geography/water-cycle
  0.0818  science/minerals
  0.0658  engineering/chunking

== 5. add more, then search again ==
   geography/glaciers
   science/minerals
```

The store embeds each document once, right now, when you add it. That is the index-time cost.

### With the scores

**Look at the margin.** That is a confident answer. If the top two were close together, you would have a query the model cannot answer, and you would want to know that before you pay for a model call.

This is why `similarity_search_with_score` exists. A retriever that returns only documents hides the information you need to decide whether to trust them.

### Adding more, then searching again

The store picks up the new document immediately.

---

## 2. Filtering

There are two spellings of a filter, and **which one works depends on the store**:

```
    filter={...}          - equality, for stores with a filter DSL
    filter=fn(...)        - a callable, for stores in Python
```

`InMemoryVectorStore` wants the callable.

The script - `course/08_vectorstores/01_filter.py`:

```bash
uv run python course/08_vectorstores/01_filter.py
```

```python
"""Metadata filters: narrowing the search before it happens.

    uv run python course/08_vectorstores/01_filter.py
"""

from __future__ import annotations

from langchain_core.vectorstores import InMemoryVectorStore

from _corpus import documents
from _embeddings import KeywordEmbeddings


def main() -> None:
    corpus = documents()
    texts = [document.page_content for document in corpus]
    embeddings = KeywordEmbeddings(texts)
    store = InMemoryVectorStore(embedding=embeddings)
    store.add_documents(corpus)

    # --- 1. the two ways to filter -------------------------------------------
    print("== 1. the two ways to filter ==")
    print("  filter={...}          - equality, for stores with a filter DSL")
    print("  filter=fn(...)        - a callable, for stores in Python")
    print("  Which one you can use depends on the store. This in-memory")
    print("  store wants the callable.")

    # --- 2. no filter --------------------------------------------------------
    print("\n== 2. no filter ==")
    hits = store.similarity_search("what is quartz", k=3)
    for document in hits:
        print("  ", document.metadata["source"], "|", document.metadata["topic"])

    # --- 3. filter on one metadata field --------------------------------------
    print("\n== 3. filter on one metadata field ==")
    hits = store.similarity_search(
        "what is quartz",
        k=3,
        filter=lambda document: document.metadata["topic"] == "water cycle",
    )
    for document in hits:
        print("  ", document.metadata["source"], "|", document.metadata["topic"])
    print("  (the quartz passage is gone - the filter ran first)")

    # --- 4. filter on several fields -------------------------------------------
    print("\n== 4. filter on several fields ==")
    hits = store.similarity_search(
        "how does water move around the earth",
        k=5,
        filter=lambda document: document.metadata["source"].startswith("geography"),
    )
    for document in hits:
        print("  ", document.metadata["source"])

    # --- 5. the dict form is not universal ------------------------------------
    print("\n== 5. the dict form is not universal ==")
    print("  A store backed by a database often accepts a filter dict:")
    print('    filter={"topic": "water cycle"}')
    print("  This in-memory store calls the filter, so it wants a function:")
    try:
        store.similarity_search(
            "how does water move around the earth",
            k=3,
            filter={"topic": "water cycle"},
        )
    except TypeError as error:
        print("   TypeError ->", error)
        print("  Read the store's own docs before you write the filter.")

    # --- 6. a filter can exclude everything ------------------------------------
    print("\n== 6. a filter can exclude everything ==")
    hits = store.similarity_search(
        "quartz",
        k=3,
        filter=lambda document: document.metadata["topic"] == "nothing matches this",
    )
    print("  hits ->", len(hits))
    print("  A filter that matches nothing returns nothing. That is correct -")
    print("  but it means a bad filter looks like an empty index.")


if __name__ == "__main__":
    main()
```

```
== 1. the two ways to filter ==
  filter={...}          - equality, for stores with a filter DSL
  filter=fn(...)        - a callable, for stores in Python
  Which one you can use depends on the store. This in-memory
  store wants the callable.

== 2. no filter ==
   science/minerals | minerals
   engineering/metadata | filtering
   engineering/rag | RAG

== 3. filter on one metadata field ==
   geography/water-cycle | water cycle
  (the quartz passage is gone - the filter ran first)

== 4. filter on several fields ==
   geography/water-cycle
   geography/sahara

== 5. the dict form is not universal ==
  A store backed by a database often accepts a filter dict:
    filter={"topic": "water cycle"}
  This in-memory store calls the filter, so it wants a function:
   TypeError -> 'dict' object is not callable
  Read the store's own docs before you write the filter.

== 6. a filter can exclude everything ==
  hits -> 0
  A filter that matches nothing returns nothing. That is correct -
  but it means a bad filter looks like an empty index.
```

### A filter on one field

The quartz passage is gone. **The filter ran first**, and only then was the query applied to what was left. That is the important part: a filter narrows the search space, it does not filter the results afterwards.

### The dict form is not universal

A store backed by a database often accepts a filter dict. This in-memory store calls the filter, so it wants a function.

**Read the store's own docs before you write the filter.** A `TypeError` here is the store telling you it does not speak that dialect - and a store that accepts a dict but does not understand your keys will quietly return the wrong thing instead of raising.

### A filter can exclude everything

Correct, but it means a bad filter looks exactly like an empty index. If your search suddenly returns nothing, check the filter first.

---

## 3. A retriever is a Runnable

The script - `course/08_vectorstores/02_retriever.py`:

```bash
uv run python course/08_vectorstores/02_retriever.py
```

```python
"""A vector store is a Runnable: turning it into a retriever.

    uv run python course/08_vectorstores/02_retriever.py
"""

from __future__ import annotations

from langchain_core.vectorstores import InMemoryVectorStore

from _corpus import documents
from _embeddings import KeywordEmbeddings


def main() -> None:
    corpus = documents()
    texts = [document.page_content for document in corpus]
    embeddings = KeywordEmbeddings(texts)
    store = InMemoryVectorStore(embedding=embeddings)
    store.add_documents(corpus)

    # --- 1. the retriever is a Runnable ---------------------------------------
    print("== 1. the retriever is a Runnable ==")
    retriever = store.as_retriever(search_kwargs={"k": 2})
    print("  type ->", type(retriever).__name__)
    print("  It has invoke, batch, stream and stream_log - the same")
    print("  interface as every other Runnable.")

    # --- 2. invoke it ---------------------------------------------------------
    print("\n== 2. invoke it ==")
    found = retriever.invoke("how does water move around the earth?")
    print("  type ->", type(found).__name__, "of", type(found[0]).__name__)
    for document in found:
        print("  ", document.metadata["source"])

    # --- 3. search_kwargs are passed straight through -------------------------
    print("\n== 3. search_kwargs are passed straight through ==")
    for k in [1, 3]:
        retriever = store.as_retriever(search_kwargs={"k": k})
        found = retriever.invoke("chunk size and overlap")
        print(f"  k={k} ->", [document.metadata["source"] for document in found])

    # --- 4. it composes with everything ---------------------------------------
    print("\n== 4. it composes with everything ==")
    from operator import itemgetter

    from langchain_core.output_parsers import StrOutputParser
    from langchain_core.prompts import ChatPromptTemplate
    from langchain_core.runnables import RunnablePassthrough

    prompt = ChatPromptTemplate.from_template(
        "Answer using only these passages:\n\n{context}\n\nQuestion: {question}"
    )
    chain = (
        {
            # The parallel step hands every branch the whole input, so a
            # retriever that wants a string would get the dict.
            # `itemgetter` pulls the question out first.
            "context": itemgetter("question") | retriever,
            "question": itemgetter("question"),
        }
        | prompt
        | StrOutputParser()
    )
    print("  type ->", type(chain).__name__)
    print("  A retriever goes straight into a dict that feeds a prompt.")
    print("  That is the whole RAG pattern, in one expression.")

    print("  The retriever branch on its own, with the itemgetter:")
    context = (itemgetter("question") | retriever).invoke(
        {"question": "how does water move around the earth?"}
    )
    print("   documents ->", [document.metadata["source"] for document in context])

    print("  Without the itemgetter, the retriever is handed the dict:")
    try:
        retriever.invoke({"question": "how does water move around the earth?"})
    except Exception as error:
        print("   ", type(error).__name__)
        print("   ", str(error).splitlines()[0][:120])
    print("  Which is at least an honest error.")

    # --- 5. a filter can be part of the retriever ------------------------------
    print("\n== 5. a filter can be part of the retriever ==")
    retriever = store.as_retriever(
        search_kwargs={
            "k": 5,
            "filter": lambda document: document.metadata["topic"] == "chunking",
        }
    )
    found = retriever.invoke("chunk size and overlap")
    print("  ", [document.metadata["source"] for document in found])


if __name__ == "__main__":
    main()
```

```
== 1. the retriever is a Runnable ==
  type -> VectorStoreRetriever
  It has invoke, batch, stream and stream_log - the same
  interface as every other Runnable.

== 2. invoke it ==
  type -> list of Document
   geography/water-cycle
   science/minerals

== 3. search_kwargs are passed straight through ==
  k=1 -> ['engineering/chunking']
  k=3 -> ['engineering/chunking', 'science/minerals', 'engineering/metadata']

== 4. it composes with everything ==
  type -> RunnableSequence
  A retriever goes straight into a dict that feeds a prompt.
  That is the whole RAG pattern, in one expression.
  The retriever branch on its own, with the itemgetter:
   documents -> ['geography/water-cycle', 'science/minerals', 'engineering/chunking']
  Without the itemgetter, the retriever is handed the dict:
    AttributeError
    'dict' object has no attribute 'lower'
  Which is at least an honest error.

== 5. a filter can be part of the retriever ==
   ['engineering/chunking']
```

It has `invoke`, `batch`, `stream` and `stream_log` - the same interface as every other Runnable. That is why it drops straight into a chain.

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

```
    AttributeError
    'dict' object has no attribute 'lower'
```

Which is at least an honest error.

### A filter can be part of the retriever

The filter goes in `search_kwargs`, so it applies on every search the retriever makes.

---

## What to take away

- **`add_documents` embeds once.** That is the index-time cost; searches pay one embedding plus the comparison.
- **Ask for the scores.** The margin between the top hits tells you whether to trust the result.
- **A filter narrows the search space** before the query is applied, and the dialect is store-specific.
- **A retriever is a Runnable**, so it composes with prompts, models and parsers.
- **Use `itemgetter("question") | retriever`** when the input is a dict, or the retriever gets the whole dict.

---
title: "LangChain: Embeddings"
description: Text as numbers, what cosine similarity actually measures, and why the embedding model decides your search quality
date: 2026-12-29
sidebar:
  order: 10
---

# LangChain: Embeddings

> **Audience:** Anyone who has heard "it uses embeddings" and wanted to know what that means.

Part of the [LangChain course](/langchain/00-course-map/). **Each lesson starts with a short focus snippet** showing only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output below.

The second one does the maths by hand, because that is the part that makes the rest obvious.

---

## Table of Contents

1. [Setup](#1-setup)
2. [The interface](#2-the-interface)
3. [Cosine similarity, by hand](#3-cosine-similarity-by-hand)
4. [What a vector store does with this](#4-what-a-vector-store-does-with-this)
5. [What to take away](#5-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.10 or newer
- [uv](https://docs.astral.sh/uv/) (or pip/venv — the imports are the same)
- No API key or model is needed: both scripts define a deterministic local embedding helper, so no `.env` file is required.

### Install dependencies

```bash
uv init langchain-embeddings-demo
cd langchain-embeddings-demo
uv add langchain-core
```

:::caution
This lesson needs no credentials. If you later add a `.env` with an API key, never commit it to git — add it to `.gitignore` and keep your real key out of code and tutorials.
:::

:::note
Both scripts use the same tiny `TinyEmbeddings` helper shown in the full scripts below. Its output is deterministic: the same text always produces the same vector. Focus snippets assume the imports and the `TinyEmbeddings` class from the full script for each section.
:::

---

## 2. The interface

An embedding model has two methods that matter:

```text
embed_documents(list[str]) -> list[list[float]]
embed_query(str)            -> list[float]
```

`embed_documents` embeds the corpus once, when you index it. `embed_query` embeds the search query, every time you search.

### The model used in this course

LangChain ships `DeterministicFakeEmbedding`, which samples a vector from a normal distribution, seeded by a hash of the text. It is deterministic and reproducible, and it has **no idea what the words mean** — two different questions get different but meaningless vectors, so retrieval cannot teach you anything.

So the full scripts below define a tiny `TinyEmbeddings` helper inline. It counts words from a fixed vocabulary, normalizes the vector, and puts anything unknown into one extra slot. It understands shared words, not meaning — but that is enough for the retrieval lessons to show real results.

**The point is the shape of the interface.** Swap this for a real embedding model and every other line of the [vector store](/langchain/08-vector-stores/) and [RAG](/langchain/09-rag/) lessons stays the same.

`01_embeddings.py` — focus on the two methods and the vector they return (assumes `TinyEmbeddings` from the full script):

```python
embeddings = TinyEmbeddings()
texts = ["water cycle and rain", "vector store search"]
vectors = embeddings.embed_documents(texts)
query = embeddings.embed_query("water cycle")
print("dimensions:", len(query))
print("values:", [round(value, 3) for value in query])
print("same text same vector:", query == embeddings.embed_query("water cycle"))
```

Expected output (`uv run 01_embeddings.py`, no API key needed, full script below):

```text
type: TinyEmbeddings
embed_documents: True
embed_query: True
dimensions: 9
values: [0.707, 0.707, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0]
words used: ['water', 'cycle']
documents: 2 vectors: 2 dimensions: 9
identical: True
unknown words used: []
unknown all zeros: False
```

What to notice:

- `embed_documents` returns one vector per document; `embed_query` returns one vector for the query.
- Most of the vector is zeros. Only words in the fixed vocabulary have a non-zero slot.
- The same text gives the same vector. That has to be true — otherwise your index would disagree with itself.
- A query of entirely unknown words gets a non-zero "unknown" slot so the vector is never all zeros. A cosine against an all-zero vector would divide by zero: `ZeroDivisionError` in plain Python, `NaN` in numpy. A vector store crashing on an unusual query is a bug you find in production, not in a tutorial.

<details>
<summary>Full runnable script: <code>01_embeddings.py</code></summary>

```python
import math
import re

from langchain_core.embeddings import Embeddings


class TinyEmbeddings(Embeddings):
    """Deterministic keyword embeddings: shared words, not meaning."""

    WORDS = ["water", "cycle", "clouds", "rain", "chunk", "search", "vector", "store"]

    def _vector(self, text: str) -> list[float]:
        words = re.findall(r"[a-z]+", text.lower())
        values = [float(words.count(word)) for word in self.WORDS]
        values.append(1.0 if sum(values) == 0 else 0.0)  # unknown slot
        length = math.sqrt(sum(value * value for value in values))
        return [value / length for value in values]

    def embed_documents(self, texts: list[str]) -> list[list[float]]:
        return [self._vector(text) for text in texts]

    def embed_query(self, text: str) -> list[float]:
        return self._vector(text)

    def terms(self, text: str) -> list[str]:
        words = re.findall(r"[a-z]+", text.lower())
        return [word for word in self.WORDS if word in words]


embeddings = TinyEmbeddings()
texts = ["water cycle and rain", "vector store search"]

print("type:", type(embeddings).__name__)
print("embed_documents:", hasattr(embeddings, "embed_documents"))
print("embed_query:", hasattr(embeddings, "embed_query"))

vector = embeddings.embed_query("water cycle")
print("dimensions:", len(vector))
print("values:", [round(value, 3) for value in vector])
print("words used:", embeddings.terms("water cycle"))

vectors = embeddings.embed_documents(texts)
print("documents:", len(texts), "vectors:", len(vectors), "dimensions:", len(vectors[0]))

first = embeddings.embed_query("water cycle")
second = embeddings.embed_query("water cycle")
print("identical:", first == second)

unknown = embeddings.embed_query("zzzz quantum banana")
print("unknown words used:", embeddings.terms("zzzz quantum banana"))
print("unknown all zeros:", all(value == 0 for value in unknown))

assert first == second
assert len(vector) == len(TinyEmbeddings.WORDS) + 1
assert not all(value == 0 for value in unknown)
```

</details>

### What a vector looks like

Most of the vector is zeros. Only the words that appeared in the corpus have a slot.

### The same text gives the same vector

That has to be true. If it were not, your index would disagree with itself.

### A word that was never seen

The vocabulary is fixed when the corpus is indexed. Words it never saw go into one shared "unknown" slot, so the vector is never all zeros.

**That detail is not cosmetic.** A query made entirely of unknown words would produce an all-zero vector — and the cosine of that is a division by zero: `ZeroDivisionError` in plain Python, `NaN` in numpy.

A vector store crashing on an unusual query is a bug you find in production, not in a tutorial. If you write your own embedding, handle the empty case.

---

## 3. Cosine similarity, by hand

This is the whole idea, in four lines of arithmetic (assumes `math` is imported):

```python
def cosine(a: list[float], b: list[float]) -> float:
    """The cosine of the angle between two vectors."""
    dot = sum(x * y for x, y in zip(a, b))
    length_a = math.sqrt(sum(x * x for x in a))
    length_b = math.sqrt(sum(y * y for y in b))
    return dot / (length_a * length_b)
```

It measures the **angle** between two vectors, not their length. A short vector and a long vector pointing the same way get the same score — which is why it works for text, where the length of a document should not matter.

`02_cosine.py` — focus on working the formula out on a pair (assumes `TinyEmbeddings` and `cosine` from the full script):

```python
embeddings = TinyEmbeddings()
a = embeddings.embed_query("water cycle")
b = embeddings.embed_query("how water moves around the earth")
print("dot product:", round(sum(x * y for x, y in zip(a, b)), 4))
print("|a|:", round(math.sqrt(sum(x * x for x in a)), 4))
print("|b|:", round(math.sqrt(sum(y * y for y in b)), 4))
print("cosine:", round(cosine(a, b), 4))
```

Expected output (`uv run 02_cosine.py`, no API key needed, full script below):

```text
dot product: 0.7071
|a|: 1.0
|b|: 1.0
cosine: 0.7071
water cycle                                ->  1.0000
how water moves around the earth           ->  0.7071
vector stores and similarity search        ->  0.0000
the price of quartz in london              ->  0.0000
```

What to notice:

- The score measures the angle between vectors, not their length.
- These vectors are already normalized (length `1.0`), so the dot product and the cosine are the same number.
- The score only means something relatively. The first query is compared with itself, so it is `1.0`. The rephrasing shares the word "water" and scores lower. The last two score `0.0` because they share no vocabulary with the query. **A cosine score is not a probability.** `0.7071` does not mean "71% similar"; only the ordering is meaningful.

<details>
<summary>Full runnable script: <code>02_cosine.py</code></summary>

```python
import math
import re

from langchain_core.embeddings import Embeddings


class TinyEmbeddings(Embeddings):
    """Deterministic keyword embeddings: shared words, not meaning."""

    WORDS = ["water", "cycle", "clouds", "rain", "chunk", "search", "vector", "store"]

    def _vector(self, text: str) -> list[float]:
        words = re.findall(r"[a-z]+", text.lower())
        values = [float(words.count(word)) for word in self.WORDS]
        values.append(1.0 if sum(values) == 0 else 0.0)  # unknown slot
        length = math.sqrt(sum(value * value for value in values))
        return [value / length for value in values]

    def embed_documents(self, texts: list[str]) -> list[list[float]]:
        return [self._vector(text) for text in texts]

    def embed_query(self, text: str) -> list[float]:
        return self._vector(text)


def cosine(a: list[float], b: list[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b))
    length_a = math.sqrt(sum(x * x for x in a))
    length_b = math.sqrt(sum(y * y for y in b))
    return dot / (length_a * length_b)


embeddings = TinyEmbeddings()
a = embeddings.embed_query("water cycle")
b = embeddings.embed_query("how water moves around the earth")

dot = sum(x * y for x, y in zip(a, b))
length_a = math.sqrt(sum(x * x for x in a))
length_b = math.sqrt(sum(y * y for y in b))
print("dot product:", round(dot, 4))
print("|a|:", round(length_a, 4))
print("|b|:", round(length_b, 4))
print("cosine:", round(cosine(a, b), 4))

for query in [
    "water cycle",
    "how water moves around the earth",
    "vector stores and similarity search",
    "the price of quartz in london",
]:
    print(f"{query:42} -> {cosine(embeddings.embed_query(query), a): .4f}")

assert abs(cosine(a, a) - 1.0) < 1e-9
assert cosine(a, b) > 0
assert cosine(a, embeddings.embed_query("the price of quartz in london")) == 0
```

</details>

### The score only means something relatively

The first line is the query compared with itself, so of course it is `1.0`. The second is the one that matters — a rephrasing scores lower than an exact match, but above zero. The last two score zero because they share no vocabulary with the query.

**A cosine score is not a probability.** `0.7071` does not mean "71% similar". It means "the angle between these two vectors is smaller than the angle between either of them and the unrelated ones". Only the ordering is meaningful.

---

## 4. What a vector store does with this

A vector store embeds every document once, then embeds each query and ranks the documents by this score. The store is doing exactly what you just did — for every document, every time you search.

That is the whole architecture of semantic search:

1. **Index time:** embed every document, store the vectors and the documents.
2. **Query time:** embed the query, compare it to every vector, return the top few.

Which means the two costs are different too. Indexing is expensive but happens once. Every query pays for one embedding plus a comparison against everything you indexed — which is why a real store uses an approximate nearest-neighbour index rather than comparing against every vector.

---

## 5. What to take away

- **Two methods matter:** `embed_documents` and `embed_query`.
- **Cosine measures the angle, not the length.** Normalize once and the dot product is the cosine.
- **A score is only meaningful as an ordering.** It is not a probability.
- **Handle the all-zero vector.** An unknown word should not be able to crash your store.
- **The embedding model decides your search quality.** Nothing above it can fix a model that does not understand your documents.

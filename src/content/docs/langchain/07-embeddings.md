---
title: "LangChain: Embeddings"
description: Text as numbers, what cosine similarity actually measures, and why the embedding model decides your search quality
date: 2026-12-02
sidebar:
  order: 10
---

# LangChain: Embeddings

> **Audience:** Anyone who has heard "it uses embeddings" and wanted to know what that means.

Two scripts in `course/07_embeddings/`. The second one does the maths by hand, because that is the part that makes the rest obvious.

---

## Table of Contents

1. [The interface](#1-the-interface)
2. [Cosine similarity, by hand](#2-cosine-similarity-by-hand)
3. [What a vector store does with this](#3-what-a-vector-store-does-with-this)

---

## 1. The interface

An embedding model has two methods that matter:

```python
embed_documents(list[str]) -> list[list[float]]
embed_query(str)            -> list[float]
```

`embed_documents` embeds the corpus once, when you index it. `embed_query` embeds the search query, every time you search.

### The model used in this course

LangChain ships `DeterministicFakeEmbedding`, which hashes the text. It is deterministic and reproducible, and it has **no idea what the words mean** - every query scores the same and retrieval cannot teach you anything.

So this course uses a small TF-IDF model instead, in `course/_embeddings.py`:

```python
class KeywordEmbeddings(Embeddings):
    """TF-IDF vectors over a vocabulary fixed when the corpus is indexed."""

    def embed_documents(self, texts: list[str]) -> list[list[float]]:
        return [self._vector(text) for text in texts]

    def embed_query(self, text: str) -> list[float]:
        return self._vector(text)
```

It counts words and weights them by how rare they are across the corpus. It understands shared words, not meaning - and that is enough for the [retrieval lessons](/langchain/08-vector-stores/) to show real results.

**The point is the shape of the interface.** Swap this for a real embedding model and every other line of the [vector store](/langchain/08-vector-stores/) and [RAG](/langchain/09-rag/) lessons stays the same.

### What a vector looks like

```python
vector = embeddings.embed_query("the water cycle")
print("  dimensions ->", len(vector))
print("  values     ->", [round(value, 3) for value in vector[:6]], "...")
print("  words used ->", embeddings.terms("the water cycle"))
```

```
  dimensions -> 140
  values     -> [0.707, 0.707, 0.0, 0.0, 0.0, 0.0] ...
  words used -> ['water', 'cycle']
```

Most of the vector is zeros. Only the words that appeared in the corpus have a slot.

### The same text gives the same vector

```
  identical -> True
```

That has to be true. If it were not, your index would disagree with itself.

### A word that was never seen

```python
unknown = embeddings.embed_query("zzzz quantum banana")
print("  words used ->", embeddings.terms("zzzz quantum banana"))
print("  all zeros? ->", all(value == 0 for value in unknown))
```

```
  words used -> []
  all zeros? -> False
```

The vocabulary is fixed when the corpus is indexed. Words it never saw go into one shared "unknown" slot, so the vector is never all zeros.

**That detail is not cosmetic.** I wrote the first version of this model without the unknown slot, and a query made entirely of unknown words produced an all-zero vector - and the cosine of that is `NaN`:

```
ValueError: NaN values found, please remove the NaN values and try again
```

A vector store crashing on an unusual query is a bug you find in production, not in a tutorial. If you write your own embedding, handle the empty case.

---

## 2. Cosine similarity, by hand

This is the whole idea, in four lines:

```python
def cosine(a: list[float], b: list[float]) -> float:
    """The cosine of the angle between two vectors."""
    dot = sum(x * y for x, y in zip(a, b))
    length_a = math.sqrt(sum(x * x for x in a))
    length_b = math.sqrt(sum(y * y for y in b))
    return dot / (length_a * length_b)
```

```
  cosine(a, b) = (a . b) / (|a| * |b|)
```

It measures the **angle** between two vectors, not their length. A short vector and a long vector pointing the same way get the same score - which is why it works for text, where the length of a document should not matter.

### Worked out on a pair

```
  dot product -> 0.3379
  |a|         -> 1.0
  |b|         -> 1.0
  cosine      -> 0.3379
```

The vectors are already normalised, so the dot product and the cosine are the same number. Normalising at embedding time is what makes the vector store's job trivial.

### The score only means something relatively

```
  the water cycle                            ->  1.0000
  how water moves around the earth           ->  0.3379
  vector stores and similarity search        ->  0.0000
  the price of quartz in london              ->  0.0000
```

The first line is the query compared with itself, so of course it is 1. The second is the one that matters - a rephrasing scores lower than an exact match, but well above zero. The last two score zero because they share no vocabulary with the corpus.

**A cosine score is not a probability.** `0.3379` does not mean "34% similar". It means "the angle between these two vectors is smaller than the angle between either of them and the unrelated ones". Only the ordering is meaningful.

---

## 3. What a vector store does with this

A vector store embeds every document once, then embeds each query and ranks the documents by this score. The store is doing exactly what you just did - for every document, every time you search.

That is the whole architecture of semantic search:

1. **Index time:** embed every document, store the vectors and the documents.
2. **Query time:** embed the query, compare it to every vector, return the top few.

Which means the two costs are different too. Indexing is expensive but happens once. Every query pays for one embedding plus a comparison against everything you indexed - which is why a real store uses an approximate nearest-neighbour index rather than comparing against every vector.

---

## What to take away

- **Two methods matter:** `embed_documents` and `embed_query`.
- **Cosine measures the angle, not the length.** Normalise once and the dot product is the cosine.
- **A score is only meaningful as an ordering.** It is not a probability.
- **Handle the all-zero vector.** An unknown word should not be able to crash your store.
- **The embedding model decides your search quality.** Nothing above it can fix a model that does not understand your documents.

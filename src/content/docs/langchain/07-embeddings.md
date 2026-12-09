---
title: "LangChain: Embeddings"
description: Text as numbers, what cosine similarity actually measures, and why the embedding model decides your search quality
date: 2026-12-02
sidebar:
  order: 10
---

# LangChain: Embeddings

> **Audience:** Anyone who has heard "it uses embeddings" and wanted to know what that means.

Part of the [LangChain course](/langchain/00-course-map/). Two scripts in `course/07_embeddings/`. **Every lesson below shows the whole script**, so you can copy one block into a file and run it - the command is printed above it.

The second one does the maths by hand, because that is the part that makes the rest obvious.

---

## Table of Contents

1. [The interface](#1-the-interface)
2. [Cosine similarity, by hand](#2-cosine-similarity-by-hand)
3. [What a vector store does with this](#3-what-a-vector-store-does-with-this)

---

## 1. The interface

An embedding model has two methods that matter:

```
    embed_documents(list[str]) -> list[list[float]]
    embed_query(str)            -> list[float]
```

`embed_documents` embeds the corpus once, when you index it. `embed_query` embeds the search query, every time you search.

### The model used in this course

LangChain ships `DeterministicFakeEmbedding`, which samples a vector from a normal distribution, seeded by a hash of the text. It is deterministic and reproducible, and it has **no idea what the words mean** - two different questions get different but meaningless vectors, so retrieval cannot teach you anything.

So this course uses a small TF-IDF model instead, in `course/_embeddings.py`:

```python
"""A small, working embedding model - TF-IDF over a fixed vocabulary.

`DeterministicFakeEmbedding` hashes the text, so every query scores the same
and retrieval cannot teach anything. This one is a bag-of-words model: it
counts words and weights them by how rare they are across the corpus. It
understands shared words, not meaning - but that is enough for the retrieval
lessons to show real results.

The point is the shape of the interface. Swap this for a real embedding model
and every other line of the retrieval lessons stays the same.

    uv run python course/07_embeddings/00_embeddings.py
"""

from __future__ import annotations

import math
import re
from collections import Counter

from langchain_core.embeddings import Embeddings

WORD_PATTERN = re.compile(r"[a-z0-9]+")

# A handful of English stop words carry no retrieval signal.
STOP_WORDS = {
    "a", "an", "and", "are", "as", "at", "be", "by", "for", "from", "has",
    "in", "is", "it", "of", "on", "or", "that", "the", "their", "then",
    "there", "these", "they", "this", "to", "was", "were", "what", "when",
    "which", "will", "with", "you", "your",
}


def tokenize(text: str) -> list[str]:
    """Lowercase words, with the stop words removed."""
    return [word for word in WORD_PATTERN.findall(text.lower()) if word not in STOP_WORDS]


class KeywordEmbeddings(Embeddings):
    """TF-IDF vectors over a vocabulary fixed when the corpus is indexed.

    The vocabulary and the document frequencies are decided up front, from the
    documents you index. A word that was never seen gets no weight, which is
    what stops an unrelated query from matching everything.
    """

    def __init__(self, documents: list[str]) -> None:
        tokenised = [tokenize(document) for document in documents]
        self.vocabulary: dict[str, int] = {}
        for tokens in tokenised:
            for token in tokens:
                self.vocabulary.setdefault(token, len(self.vocabulary))

        # One extra slot at the end collects every word the corpus never
        # contained. Without it, a query made entirely of unknown words
        # would be an all-zero vector, and the cosine of that is NaN.
        self.unknown_slot = len(self.vocabulary)
        self.width = self.unknown_slot + 1

        document_frequency: Counter[str] = Counter()
        for tokens in tokenised:
            document_frequency.update(set(tokens))

        count = len(documents)
        self.idf: dict[str, float] = {
            token: math.log(count / (1 + frequency)) + 1.0
            for token, frequency in document_frequency.items()
        }

    # --- the two methods that matter ----------------------------------------
    def embed_documents(self, texts: list[str]) -> list[list[float]]:
        """One vector per document."""
        return [self._vector(text) for text in texts]

    def embed_query(self, text: str) -> list[float]:
        """One vector for the query, using the same vocabulary."""
        return self._vector(text)

    # --- the maths -----------------------------------------------------------
    def _vector(self, text: str) -> list[float]:
        counts = Counter(tokenize(text))
        vector = [0.0] * self.width
        unknown = 0
        for token, count in counts.items():
            index = self.vocabulary.get(token)
            if index is None:
                # A word that was never in the corpus goes into the shared
                # unknown slot, so the vector is never all zeros.
                unknown += count
                continue
            vector[index] = count * self.idf[token]
        if unknown:
            vector[self.unknown_slot] = float(unknown)
        # Normalise, so the dot product is the cosine similarity.
        length = math.sqrt(sum(value * value for value in vector))
        if length == 0:
            return vector
        return [value / length for value in vector]

    def terms(self, text: str) -> list[str]:
        """The words this model actually used, for teaching output."""
        return [token for token in tokenize(text) if token in self.vocabulary]
```

It counts words and weights them by how rare they are across the corpus. It understands shared words, not meaning - and that is enough for the [retrieval lessons](/langchain/08-vector-stores/) to show real results.

**The point is the shape of the interface.** Swap this for a real embedding model and every other line of the [vector store](/langchain/08-vector-stores/) and [RAG](/langchain/09-rag/) lessons stays the same.

### What a vector looks like

The script - `course/07_embeddings/00_embeddings.py`:

```bash
uv run python course/07_embeddings/00_embeddings.py
```

```python
"""Embeddings: turning text into a list of numbers.

    uv run python course/07_embeddings/00_embeddings.py
"""

from __future__ import annotations

from _corpus import documents
from _embeddings import KeywordEmbeddings


def main() -> None:
    corpus = documents()
    texts = [document.page_content for document in corpus]
    embeddings = KeywordEmbeddings(texts)

    # --- 1. the interface ----------------------------------------------------
    print("== 1. the interface ==")
    print("  type ->", type(embeddings).__name__)
    print("  an embedding model has two methods that matter:")
    print("    embed_documents(list[str]) -> list[list[float]]")
    print("    embed_query(str)            -> list[float]")

    # --- 2. one document -----------------------------------------------------
    print("\n== 2. one document ==")
    vector = embeddings.embed_query("the water cycle")
    print("  dimensions ->", len(vector))
    print("  values     ->", [round(value, 3) for value in vector[:6]], "...")
    print("  words used ->", embeddings.terms("the water cycle"))
    print("  Most of the vector is zeros - only the words that appeared in")
    print("  the corpus have a non-zero slot.")

    # --- 3. many documents ---------------------------------------------------
    print("\n== 3. many documents ==")
    vectors = embeddings.embed_documents(texts)
    print("  documents  ->", len(corpus))
    print("  vectors    ->", len(vectors))
    print("  dimensions ->", len(vectors[0]))

    # --- 4. the same text gives the same vector ------------------------------
    print("\n== 4. the same text gives the same vector ==")
    first = embeddings.embed_query("the water cycle")
    second = embeddings.embed_query("the water cycle")
    print("  identical ->", first == second)

    # --- 5. a word that was never seen ---------------------------------------
    print("\n== 5. a word that was never seen ==")
    unknown = embeddings.embed_query("zzzz quantum banana")
    print("  words used ->", embeddings.terms("zzzz quantum banana"))
    print("  all zeros? ->", all(value == 0 for value in unknown))
    print("  The vocabulary was fixed when the corpus was indexed. Words it")
    print("  never saw go into one shared 'unknown' slot, so the vector is")
    print("  never all zeros - a zero vector would make the cosine NaN.")


if __name__ == "__main__":
    main()
```

```
== 1. the interface ==
  type -> KeywordEmbeddings
  an embedding model has two methods that matter:
    embed_documents(list[str]) -> list[list[float]]
    embed_query(str)            -> list[float]

== 2. one document ==
  dimensions -> 140
  values     -> [0.707, 0.707, 0.0, 0.0, 0.0, 0.0] ...
  words used -> ['water', 'cycle']
  Most of the vector is zeros - only the words that appeared in
  the corpus have a non-zero slot.

== 3. many documents ==
  documents  -> 8
  vectors    -> 8
  dimensions -> 140

== 4. the same text gives the same vector ==
  identical -> True

== 5. a word that was never seen ==
  words used -> []
  all zeros? -> False
  The vocabulary was fixed when the corpus was indexed. Words it
  never saw go into one shared 'unknown' slot, so the vector is
  never all zeros - a zero vector would make the cosine NaN.
```

Most of the vector is zeros. Only the words that appeared in the corpus have a slot.

### The same text gives the same vector

That has to be true. If it were not, your index would disagree with itself.

### A word that was never seen

The vocabulary is fixed when the corpus is indexed. Words it never saw go into one shared "unknown" slot, so the vector is never all zeros.

**That detail is not cosmetic.** A query made entirely of unknown words would produce an all-zero vector - and the cosine of that is a division by zero: `ZeroDivisionError` in plain Python, `NaN` in numpy.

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

It measures the **angle** between two vectors, not their length. A short vector and a long vector pointing the same way get the same score - which is why it works for text, where the length of a document should not matter.

The script - `course/07_embeddings/01_cosine.py`:

```bash
uv run python course/07_embeddings/01_cosine.py
```

```python
"""Cosine similarity, written out by hand.

    uv run python course/07_embeddings/01_cosine.py
"""

from __future__ import annotations

import math

from _corpus import documents
from _embeddings import KeywordEmbeddings


def cosine(a: list[float], b: list[float]) -> float:
    """The cosine of the angle between two vectors."""
    dot = sum(x * y for x, y in zip(a, b))
    length_a = math.sqrt(sum(x * x for x in a))
    length_b = math.sqrt(sum(y * y for y in b))
    return dot / (length_a * length_b)


def main() -> None:
    corpus = documents()
    texts = [document.page_content for document in corpus]
    embeddings = KeywordEmbeddings(texts)

    # --- 1. the formula ------------------------------------------------------
    print("== 1. the formula ==")
    print("  cosine(a, b) = (a . b) / (|a| * |b|)")
    print("  It measures the angle between two vectors, not their length.")
    print("  A short vector and a long vector pointing the same way get")
    print("  the same score. That is why it works for text.")

    # --- 2. work it out on a pair --------------------------------------------
    print("\n== 2. work it out on a pair ==")
    a = embeddings.embed_query("the water cycle")
    b = embeddings.embed_query("how water moves around the earth")
    dot = sum(x * y for x, y in zip(a, b))
    length_a = math.sqrt(sum(x * x for x in a))
    length_b = math.sqrt(sum(y * y for y in b))
    print("  dot product ->", round(dot, 4))
    print("  |a|         ->", round(length_a, 4))
    print("  |b|         ->", round(length_b, 4))
    print("  cosine      ->", round(cosine(a, b), 4))
    print("  The vectors are already normalised, so the dot product and")
    print("  the cosine are the same number.")

    # --- 3. the score only means something relatively ------------------------
    print("\n== 3. the score only means something relatively ==")
    for query in [
        "the water cycle",
        "how water moves around the earth",
        "vector stores and similarity search",
        "the price of quartz in london",
    ]:
        print(f"  {query:42} -> {cosine(embeddings.embed_query(query), a): .4f}")

    # --- 4. what a vector store does with this ------------------------------
    print("\n== 4. what a vector store does with this ==")
    print("  A vector store embeds every document once, then embeds each")
    print("  query and ranks the documents by this score. The store is")
    print("  doing exactly what you just did - for every document, every")
    print("  time you search.")


if __name__ == "__main__":
    main()
```

```
== 1. the formula ==
  cosine(a, b) = (a . b) / (|a| * |b|)
  It measures the angle between two vectors, not their length.
  A short vector and a long vector pointing the same way get
  the same score. That is why it works for text.

== 2. work it out on a pair ==
  dot product -> 0.3379
  |a|         -> 1.0
  |b|         -> 1.0
  cosine      -> 0.3379
  The vectors are already normalised, so the dot product and
  the cosine are the same number.

== 3. the score only means something relatively ==
  the water cycle                            ->  1.0000
  how water moves around the earth           ->  0.3379
  vector stores and similarity search        ->  0.0000
  the price of quartz in london              ->  0.0000

== 4. what a vector store does with this ==
  A vector store embeds every document once, then embeds each
  query and ranks the documents by this score. The store is
  doing exactly what you just did - for every document, every
  time you search.
```

### The score only means something relatively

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

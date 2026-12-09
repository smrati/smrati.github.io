---
title: "LangChain: Documents and chunking"
description: What a retrievable unit of text is, and how chunk size and overlap decide whether your search works
date: 2026-12-02
sidebar:
  order: 9
---

# LangChain: Documents and chunking

> **Audience:** Anyone who has built a RAG system and wondered why it retrieves the wrong passage.

Part of the [LangChain course](/langchain/00-course-map/). Three scripts in `course/06_documents/`. **Every lesson below shows the whole script**, so you can copy one block into a file and run it - the command is printed above it.

Chunking is the least glamorous part of retrieval and the one that decides whether the rest of it works.

---

## Table of Contents

1. [What a Document is](#1-what-a-document-is)
2. [Splitting a document](#2-splitting-a-document)
3. [Chunk size and overlap, measured](#3-chunk-size-and-overlap-measured)

---

## 1. What a Document is

The script - `course/06_documents/00_document.py`:

```bash
uv run python course/06_documents/00_document.py
```

```python
"""What a Document is.

    uv run python course/06_documents/00_document.py
"""

from __future__ import annotations

from langchain_core.documents import Document

from _corpus import documents


def main() -> None:
    corpus = documents()

    # --- 1. the shape of a Document ------------------------------------------
    print("== 1. the shape of a Document ==")
    first = corpus[0]
    print("  type ->", type(first).__name__)
    print("  page_content ->", first.page_content[:70], "...")
    print("  metadata ->", first.metadata)

    # --- 2. metadata is a plain dict -----------------------------------------
    print("\n== 2. metadata is a plain dict ==")
    print("  type ->", type(first.metadata).__name__)
    first.metadata["custom"] = "anything you like"
    print("  after adding a key ->", first.metadata["custom"])
    print("  It is free-form. The vector store only uses it for filtering,")
    print("  so what you put in it is up to you.")

    # --- 3. a Document is a small class, not a string ------------------------
    print("\n== 3. a Document is a small class, not a string ==")
    print("  isinstance(first, str) ->", isinstance(first, str))
    print("  first == first.page_content ->", first == first.page_content)
    print("  You have to ask for .page_content to get the text.")

    # --- 4. a Document can hold several pieces of text ------------------------
    print("\n== 4. a Document can hold several pieces of text ==")
    print("  In langchain-core a Document holds one string plus metadata.")
    print("  When you need a document made of several parts - a page and its")
    print("  images, say - you use the content-block form instead:")
    print("   ", Document(page_content="hello", metadata={"source": "x"}).page_content)


if __name__ == "__main__":
    main()
```

```
== 1. the shape of a Document ==
  type -> Document
  page_content -> The water cycle describes how water moves around the Earth. Water evap ...
  metadata -> {'source': 'geography/water-cycle', 'topic': 'water cycle'}

== 2. metadata is a plain dict ==
  type -> dict
  after adding a key -> anything you like
  It is free-form. The vector store only uses it for filtering,
  so what you put in it is up to you.

== 3. a Document is a small class, not a string ==
  isinstance(first, str) -> False
  first == first.page_content -> False
  You have to ask for .page_content to get the text.

== 4. a Document can hold several pieces of text ==
  In langchain-core a Document holds one string plus metadata.
  When you need a document made of several parts - a page and its
  images, say - you use the content-block form instead:
    hello
```

A Document holds **one string plus a metadata dict**. It is a small class, not a string - you have to ask for `.page_content` to get the text.

### Metadata is a plain dict

Free-form, and the vector store only uses it for filtering. What you put in it is up to you - but see the [vector stores lesson](/langchain/08-vector-stores/), because the filter you can express depends on the store.

---

## 2. Splitting a document

The unit that gets embedded is the chunk. So you have to decide where the chunk boundaries go.

The script - `course/06_documents/01_splitters.py`:

```bash
uv run python course/06_documents/01_splitters.py
```

```python
"""Splitting a long document into chunks.

    uv run python course/06_documents/01_splitters.py
"""

from __future__ import annotations

from langchain_text_splitters import RecursiveCharacterTextSplitter

from _corpus import documents


def main() -> None:
    corpus = documents()

    # --- 1. one long document ------------------------------------------------
    print("== 1. one long document ==")
    whole = "\n\n".join(document.page_content for document in corpus)
    print("  passages     ->", len(corpus))
    print("  characters   ->", len(whole))

    # --- 2. split it ---------------------------------------------------------
    print("\n== 2. split it ==")
    splitter = RecursiveCharacterTextSplitter(chunk_size=200, chunk_overlap=20)
    chunks = splitter.split_text(whole)
    print("  chunks       ->", len(chunks))
    print("  chunk sizes  ->", [len(chunk) for chunk in chunks])

    # --- 3. the splitter keeps the separators --------------------------------
    print("\n== 3. the splitter keeps the separators ==")
    for index, chunk in enumerate(chunks[:3]):
        print(f"  chunk {index}: {chunk[:72]!r}")

    # --- 4. splitting Documents instead of a string --------------------------
    print("\n== 4. splitting Documents instead of a string ==")
    document_chunks = splitter.split_documents(corpus)
    print("  chunks       ->", len(document_chunks))
    print("  metadata kept->", document_chunks[0].metadata)
    print("  The metadata travels with the chunk. That is what makes a")
    print("  filtered search possible later.")

    # --- 5. the recursive part ------------------------------------------------
    print("\n== 5. the recursive part ==")
    print("  'Recursive' means it tries to split on the biggest sensible")
    print("  boundary first - paragraphs, then lines, then sentences, then")
    print("  words - and only resorts to characters if nothing else fits.")
    print("  That keeps chunks readable instead of cutting mid-word.")


if __name__ == "__main__":
    main()
```

```
== 1. one long document ==
  passages     -> 8
  characters   -> 1380

== 2. split it ==
  chunks       -> 8
  chunk sizes  -> [184, 173, 192, 165, 169, 179, 158, 146]

== 3. the splitter keeps the separators ==
  chunk 0: 'The water cycle describes how water moves around the Earth. Water evapor'
  chunk 1: 'Vector stores index embeddings so that a query can be turned into a vect'
  chunk 2: 'Text is split into chunks before it is embedded. Chunk size and overlap '

== 4. splitting Documents instead of a string ==
  chunks       -> 8
  metadata kept-> {'source': 'geography/water-cycle', 'topic': 'water cycle'}
  The metadata travels with the chunk. That is what makes a
  filtered search possible later.

== 5. the recursive part ==
  'Recursive' means it tries to split on the biggest sensible
  boundary first - paragraphs, then lines, then sentences, then
  words - and only resorts to characters if nothing else fits.
  That keeps chunks readable instead of cutting mid-word.
```

### "Recursive" means it tries boundaries in order

The splitter tries the biggest sensible boundary first - paragraphs, then lines, then sentences, then words - and only resorts to characters if nothing else fits. That keeps chunks readable instead of cutting mid-word.

### Splitting Documents keeps the metadata

The metadata travels with the chunk. **That is what makes a filtered search possible later** - if you split a bare string, you lose the source and cannot filter on it.

---

## 3. Chunk size and overlap, measured

The script - `course/06_documents/02_chunk_size.py`:

```bash
uv run python course/06_documents/02_chunk_size.py
```

```python
"""Chunk size and overlap, measured rather than guessed.

    uv run python course/06_documents/02_chunk_size.py
"""

from __future__ import annotations

from langchain_text_splitters import RecursiveCharacterTextSplitter

from _corpus import documents


def main() -> None:
    corpus = documents()
    whole = "\n\n".join(document.page_content for document in corpus)

    # --- 1. the same text, different chunk sizes ----------------------------
    print("== 1. the same text, different chunk sizes ==")
    for size, overlap in [(100, 0), (200, 20), (400, 40), (1000, 0)]:
        splitter = RecursiveCharacterTextSplitter(
            chunk_size=size, chunk_overlap=overlap
        )
        chunks = splitter.split_text(whole)
        sizes = [len(chunk) for chunk in chunks]
        print(
            f"  chunk_size={size:5} overlap={overlap:3} -> "
            f"{len(chunks):2} chunks, sizes {sizes}"
        )

    # --- 2. overlap repeats text on purpose ---------------------------------
    print("\n== 2. overlap repeats text on purpose ==")
    splitter = RecursiveCharacterTextSplitter(chunk_size=120, chunk_overlap=40)
    chunks = splitter.split_text(whole)
    for index in range(2):
        print(f"  chunk {index}: {chunks[index]!r}")
    print("  The second chunk starts with text the first one already had.")
    print("  Overlap stops a sentence from being cut in half across the")
    print("  boundary - at the cost of embedding the same text twice.")

    # --- 3. chunking is a retrieval decision, not a text decision ------------
    print("\n== 3. chunking is a retrieval decision, not a text decision ==")
    print("  A chunk is the unit that gets embedded and the unit that")
    print("  comes back from a search. So:")
    print("    too small -> the answer may not fit in one chunk")
    print("    too large -> the embedding is a blur of several topics")
    print("    no overlap -> a sentence can straddle two chunks and be lost")
    print("  There is no right answer here. There is an answer that fits")
    print("  your documents and your questions.")


if __name__ == "__main__":
    main()
```

```
== 1. the same text, different chunk sizes ==
  chunk_size=  100 overlap=  0 -> 16 chunks, sizes [99, 84, 95, 77, 95, 96, 97, 67, 99, 69, 99, 79, 96, 61, 97, 48]
  chunk_size=  200 overlap= 20 ->  8 chunks, sizes [184, 173, 192, 165, 169, 179, 158, 146]
  chunk_size=  400 overlap= 40 ->  4 chunks, sizes [359, 359, 350, 306]
  chunk_size= 1000 overlap=  0 ->  2 chunks, sizes [891, 487]

== 2. overlap repeats text on purpose ==
  chunk 0: 'The water cycle describes how water moves around the Earth. Water evaporates from oceans, lakes and rivers, cools in the'
  chunk 1: 'oceans, lakes and rivers, cools in the atmosphere, forms clouds, and falls back as rain, snow or hail.'
  The second chunk starts with text the first one already had.
  Overlap stops a sentence from being cut in half across the
  boundary - at the cost of embedding the same text twice.

== 3. chunking is a retrieval decision, not a text decision ==
  A chunk is the unit that gets embedded and the unit that
  comes back from a search. So:
    too small -> the answer may not fit in one chunk
    too large -> the embedding is a blur of several topics
    no overlap -> a sentence can straddle two chunks and be lost
  There is no right answer here. There is an answer that fits
  your documents and your questions.
```

### Overlap repeats text on purpose

The second chunk starts with text the first one already had. That is the point: without overlap, a sentence can straddle two chunks, and neither chunk contains it whole - so a search for that sentence can miss both.

The cost is that you embed the overlapping text twice.

### Chunking is a retrieval decision, not a text decision

A chunk is the unit that gets embedded **and** the unit that comes back from a search. So:

- **Too small** and the answer may not fit in one chunk. The retriever finds a chunk with the right topic but not the fact.
- **Too large** and the embedding is a blur of several topics. Every chunk looks a bit like every other chunk.
- **No overlap** and a sentence can straddle a boundary and be lost.

There is no right answer here. There is an answer that fits your documents and your questions - and the only way to find it is to measure your retrieval, which is what the [RAG lesson](/langchain/09-rag/) does.

A practical starting point: chunk size around 200-500 tokens for prose, with an overlap of 10-20% of the chunk size. Then adjust based on what your searches actually return.

---

## What to take away

- **A Document is one string plus a metadata dict.** Ask for `.page_content`.
- **Split Documents, not strings,** so the metadata survives and you can filter later.
- **The chunk is the unit of retrieval.** Chunk size decides how much context each search result carries.
- **Overlap is not waste.** It stops a sentence from being cut in half - at the cost of embedding it twice.

---
title: "LangChain: Documents and chunking"
description: What a retrievable unit of text is, and how chunk size and overlap decide whether your search works
date: 2026-12-02
sidebar:
  order: 9
---

# LangChain: Documents and chunking

> **Audience:** Anyone who has built a RAG system and wondered why it retrieves the wrong passage.

Three scripts in `course/06_documents/`. Chunking is the least glamorous part of retrieval and the one that decides whether the rest of it works.

---

## Table of Contents

1. [What a Document is](#1-what-a-document-is)
2. [Splitting a document](#2-splitting-a-document)
3. [Chunk size and overlap, measured](#3-chunk-size-and-overlap-measured)

---

## 1. What a Document is

```python
from langchain_core.documents import Document

first = corpus[0]
print("  type ->", type(first).__name__)
print("  page_content ->", first.page_content[:70], "...")
print("  metadata ->", first.metadata)
```

```
  type -> Document
  page_content -> The water cycle describes how water moves around the Earth. Wate...
  metadata -> {'source': 'geography/water-cycle', 'topic': 'water cycle'}
```

A Document holds **one string plus a metadata dict**. It is a small class, not a string:

```
  isinstance(first, str) -> False
  first == first.page_content -> False
```

You have to ask for `.page_content` to get the text.

### Metadata is a plain dict

```python
print("  type ->", type(first.metadata).__name__)
first.metadata["custom"] = "anything you like"
```

```
  type -> dict
  after adding a key -> anything you like
```

Free-form, and the vector store only uses it for filtering. What you put in it is up to you - but see the [vector stores lesson](/langchain/08-vector-stores/), because the filter you can express depends on the store.

---

## 2. Splitting a document

The unit that gets embedded is the chunk. So you have to decide where the chunk boundaries go.

```python
from langchain_text_splitters import RecursiveCharacterTextSplitter

splitter = RecursiveCharacterTextSplitter(chunk_size=200, chunk_overlap=20)
chunks = splitter.split_text(whole)
```

```
  passages     -> 8
  characters   -> 1380
  chunks       -> 8
  chunk sizes  -> [184, 173, 192, 165, 169, 179, 158, 146]
```

### "Recursive" means it tries boundaries in order

The splitter tries the biggest sensible boundary first - paragraphs, then lines, then sentences, then words - and only resorts to characters if nothing else fits. That keeps chunks readable instead of cutting mid-word.

### Splitting Documents keeps the metadata

```python
document_chunks = splitter.split_documents(corpus)
```

```
  chunks       -> 8
  metadata kept-> {'source': 'geography/water-cycle', 'topic': 'water cycle'}
```

The metadata travels with the chunk. **That is what makes a filtered search possible later** - if you split a bare string, you lose the source and cannot filter on it.

---

## 3. Chunk size and overlap, measured

Same text, different settings:

```
  chunk_size=  100 overlap=  0 -> 16 chunks, sizes [99, 84, 95, 77, 95, 96, 97, 67, 99, 69, 99, 79, 96, 61, 97, 48]
  chunk_size=  200 overlap= 20 ->  8 chunks, sizes [184, 173, 192, 165, 169, 179, 158, 146]
  chunk_size=  400 overlap= 40 ->  4 chunks, sizes [359, 359, 350, 306]
  chunk_size= 1000 overlap=  0 ->  2 chunks, sizes [891, 487]
```

### Overlap repeats text on purpose

```
  chunk 0: 'The water cycle describes how water moves around the Earth. Water evaporates from oceans, lakes and rivers, cools in the'
  chunk 1: 'oceans, lakes and rivers, cools in the atmosphere, forms clouds, and falls back as rain, snow or hail.'
```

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

---
title: "LangChain: Documents and chunking"
description: What a retrievable unit of text is, and how chunk size and overlap decide whether your search works
date: 2026-12-29
sidebar:
  order: 9
---

# LangChain: Documents and chunking

> **Audience:** Anyone who has built a RAG system and wondered why it retrieves the wrong passage.

Part of the [LangChain course](/langchain/00-course-map/). **Each lesson starts with a short focus snippet** showing only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output below.

Chunking is the least glamorous part of retrieval and the one that decides whether the rest of it works.

---

## Table of Contents

1. [Setup](#1-setup)
2. [What a Document is](#2-what-a-document-is)
3. [Splitting a document](#3-splitting-a-document)
4. [Chunk size and overlap, measured](#4-chunk-size-and-overlap-measured)
5. [What to take away](#5-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.10 or newer
- [uv](https://docs.astral.sh/uv/) (or pip/venv — the imports are the same)
- No API key or model is needed for this lesson: every script uses local text and `langchain-text-splitters`, so no `.env` file is required.

### Install dependencies

```bash
uv init langchain-documents-demo
cd langchain-documents-demo
uv add langchain-core langchain-text-splitters
```

:::caution
This lesson needs no credentials. If you later add a `.env` with an API key, never commit it to git — add it to `.gitignore` and keep your real key out of code and tutorials.
:::

:::note
Output is deterministic for the fixed text and splitter version used below, though chunk counts and sizes can change between `langchain-text-splitters` releases. Focus snippets assume the imports and constants (`TEXT`, `Document`, `RecursiveCharacterTextSplitter`) defined in the full script for each section.
:::

---

## 2. What a Document is

`01_document.py` — focus on the shape of a `Document` (assumes `Document` is imported):

```python
doc = Document(
    page_content="The water cycle moves water around the Earth.",
    metadata={"source": "geography/water-cycle", "topic": "water cycle"},
)
print("type:", type(doc).__name__)
print("page_content:", doc.page_content)
print("metadata:", doc.metadata)
doc.metadata["language"] = "en"
print("metadata type:", type(doc.metadata).__name__)
print("added key:", doc.metadata["language"])
print("is str:", isinstance(doc, str))
```

Expected output (`uv run 01_document.py`, no API key needed, full script below):

```text
type: Document
page_content: The water cycle moves water around the Earth.
metadata: {'source': 'geography/water-cycle', 'topic': 'water cycle'}
metadata type: dict
added key: en
is str: False
equals text: False
```

What to notice:

- A `Document` holds **one string plus a metadata dict**. Ask for `.page_content` to get the text.
- `metadata` is a plain `dict` you can read and extend. What you put in it is up to you; see the [vector stores lesson](/langchain/08-vector-stores/) for how metadata filters work.
- A `Document` is a small class, not a string — `isinstance(doc, str)` is `False`, and `doc == doc.page_content` is `False`.

<details>
<summary>Full runnable script: <code>01_document.py</code></summary>

```python
from langchain_core.documents import Document

doc = Document(
    page_content="The water cycle moves water around the Earth.",
    metadata={"source": "geography/water-cycle", "topic": "water cycle"},
)

print("type:", type(doc).__name__)
print("page_content:", doc.page_content)
print("metadata:", doc.metadata)

doc.metadata["language"] = "en"
print("metadata type:", type(doc.metadata).__name__)
print("added key:", doc.metadata["language"])

print("is str:", isinstance(doc, str))
print("equals text:", doc == doc.page_content)

assert doc.page_content.startswith("The water cycle")
assert doc.metadata["language"] == "en"
assert not isinstance(doc, str)
```

</details>

### Metadata is a plain dict

Free-form, and the vector store only uses it for filtering. What you put in it is up to you — but see the [vector stores lesson](/langchain/08-vector-stores/), because the filter you can express depends on the store.

---

## 3. Splitting a document

The unit that gets embedded is the chunk. So you have to decide where the chunk boundaries go.

`02_splitters.py` — focus on splitting text and `Document`s (assumes `TEXT`, `Document`, and `RecursiveCharacterTextSplitter` from the full script):

```python
splitter = RecursiveCharacterTextSplitter(chunk_size=100, chunk_overlap=20)
chunks = splitter.split_text(TEXT)
print("chunks:", len(chunks))
print("sizes:", [len(chunk) for chunk in chunks])

doc_chunks = splitter.split_documents(
    [Document(page_content=TEXT, metadata={"source": "geography/water-cycle"})]
)
print("metadata kept:", doc_chunks[0].metadata)
```

Expected output (`uv run 02_splitters.py`, no API key needed, full script below):

```text
characters: 190
chunks: 2
sizes: [96, 92]
chunk 0: 'The water cycle moves water around the Earth. Water evaporates, forms clouds, and falls as rain.'
chunk 1: 'Chunking splits text before embedding. Chunk size and overlap decide what a search can find.'
document chunks: 2
metadata kept: {'source': 'geography/water-cycle'}
```

What to notice:

- `split_text` returns plain strings; `split_documents` returns `Document` chunks that keep the original metadata.
- `"Recursive"` means the splitter tries the biggest sensible boundary first — paragraphs, then lines, then sentences, then words — and only resorts to characters if nothing else fits.
- Because the metadata travels with each chunk, a filtered search stays possible later. If you split a bare string, you lose the source.

<details>
<summary>Full runnable script: <code>02_splitters.py</code></summary>

```python
from langchain_core.documents import Document
from langchain_text_splitters import RecursiveCharacterTextSplitter

TEXT = (
    "The water cycle moves water around the Earth. "
    "Water evaporates, forms clouds, and falls as rain.\n\n"
    "Chunking splits text before embedding. "
    "Chunk size and overlap decide what a search can find."
)

splitter = RecursiveCharacterTextSplitter(chunk_size=100, chunk_overlap=20)
chunks = splitter.split_text(TEXT)

print("characters:", len(TEXT))
print("chunks:", len(chunks))
print("sizes:", [len(chunk) for chunk in chunks])
for index, chunk in enumerate(chunks):
    print(f"chunk {index}: {chunk!r}")

docs = [Document(page_content=TEXT, metadata={"source": "geography/water-cycle"})]
doc_chunks = splitter.split_documents(docs)
print("document chunks:", len(doc_chunks))
print("metadata kept:", doc_chunks[0].metadata)

assert len(doc_chunks) == len(chunks)
assert doc_chunks[0].metadata["source"] == "geography/water-cycle"
```

</details>

### "Recursive" means it tries boundaries in order

The splitter tries the biggest sensible boundary first — paragraphs, then lines, then sentences, then words — and only resorts to characters if nothing else fits. That keeps chunks readable instead of cutting mid-word.

### Splitting Documents keeps the metadata

The metadata travels with the chunk. **That is what makes a filtered search possible later** — if you split a bare string, you lose the source and cannot filter on it.

---

## 4. Chunk size and overlap, measured

`03_chunk_size.py` — focus on comparing chunk sizes and overlap (assumes `TEXT` and `RecursiveCharacterTextSplitter` from the full script):

```python
for size, overlap in [(60, 0), (100, 20), (200, 0)]:
    splitter = RecursiveCharacterTextSplitter(chunk_size=size, chunk_overlap=overlap)
    chunks = splitter.split_text(TEXT)
    print(f"{size}/{overlap} -> {len(chunks)} chunks, sizes {[len(c) for c in chunks]}")

splitter = RecursiveCharacterTextSplitter(chunk_size=80, chunk_overlap=30)
chunks = splitter.split_text(TEXT)
print("chunk 1:", repr(chunks[1]))
```

Expected output (`uv run 03_chunk_size.py`, no API key needed, full script below):

```text
characters: 217
chunk_size=60 overlap=0 -> 5 chunks, sizes [51, 57, 8, 58, 38]
chunk_size=100 overlap=20 -> 3 chunks, sizes [99, 32, 97]
chunk_size=200 overlap=0 -> 2 chunks, sizes [118, 97]
chunk 0: 'The water cycle moves water around the Earth. Water evaporates from oceans and'
chunk 1: 'evaporates from oceans and lakes, forms clouds, and falls as rain.'
overlap repeated: True
```

What to notice:

- Smaller chunks mean more of them; larger chunks carry more context but blur multiple topics together.
- `chunk_overlap=30` repeats text across the boundary: chunk 1 starts with `"evaporates"`, which chunk 0 already ended with. That stops a sentence from being cut in half — at the cost of embedding the same text twice.
- Chunk size and overlap are retrieval decisions, not text decisions. Measure what your searches return; start around 200–500 tokens for prose with 10–20% overlap, then adjust.

<details>
<summary>Full runnable script: <code>03_chunk_size.py</code></summary>

```python
from langchain_text_splitters import RecursiveCharacterTextSplitter

TEXT = (
    "The water cycle moves water around the Earth. "
    "Water evaporates from oceans and lakes, forms clouds, and falls as rain.\n\n"
    "Chunking splits text before it is embedded. "
    "Chunk size and overlap decide what a search can find."
)

print("characters:", len(TEXT))
for size, overlap in [(60, 0), (100, 20), (200, 0)]:
    splitter = RecursiveCharacterTextSplitter(chunk_size=size, chunk_overlap=overlap)
    chunks = splitter.split_text(TEXT)
    print(
        f"chunk_size={size} overlap={overlap} -> "
        f"{len(chunks)} chunks, sizes {[len(chunk) for chunk in chunks]}"
    )

splitter = RecursiveCharacterTextSplitter(chunk_size=80, chunk_overlap=30)
chunks = splitter.split_text(TEXT)
print("chunk 0:", repr(chunks[0]))
print("chunk 1:", repr(chunks[1]))
print("overlap repeated:", chunks[1].startswith("evaporates"))

assert len(chunks) >= 2
assert chunks[1].startswith("evaporates")
```

</details>

### Overlap repeats text on purpose

The second chunk starts with text the first one already had. That is the point: without overlap, a sentence can straddle two chunks, and neither chunk contains it whole — so a search for that sentence can miss both.

The cost is that you embed the overlapping text twice.

### Chunking is a retrieval decision, not a text decision

A chunk is the unit that gets embedded **and** the unit that comes back from a search. So:

- **Too small** and the answer may not fit in one chunk. The retriever finds a chunk with the right topic but not the fact.
- **Too large** and the embedding is a blur of several topics. Every chunk looks a bit like every other chunk.
- **No overlap** and a sentence can straddle a boundary and be lost.

There is no right answer here. There is an answer that fits your documents and your questions — and the only way to find it is to measure your retrieval, which is what the [RAG lesson](/langchain/09-rag/) does.

A practical starting point: chunk size around 200–500 tokens for prose, with an overlap of 10–20% of the chunk size. Then adjust based on what your searches actually return.

---

## 5. What to take away

- **A Document is one string plus a metadata dict.** Ask for `.page_content`.
- **Split Documents, not strings,** so the metadata survives and you can filter later.
- **The chunk is the unit of retrieval.** Chunk size decides how much context each search result carries.
- **Overlap is not waste.** It stops a sentence from being cut in half — at the cost of embedding it twice.

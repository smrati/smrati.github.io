---
title: "LangChain: RAG"
description: Putting retrieval and generation together - naive RAG, agentic RAG, and what each one costs
date: 2026-12-29
sidebar:
  order: 12
---

# LangChain: RAG

> **Audience:** Anyone who has put a retriever in front of a model and wants to know whether the arrangement is right.

Part of the [LangChain course](/langchain/00-course-map/). **Each lesson starts with a short focus snippet** showing only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output below.

Both patterns are the same pieces in a different order.

---

## Table of Contents

1. [Setup](#1-setup)
2. [Naive RAG](#2-naive-rag)
3. [Agentic RAG](#3-agentic-rag)
4. [Which one should you use](#4-which-one-should-you-use)
5. [What to take away](#5-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.10 or newer
- [uv](https://docs.astral.sh/uv/) (or pip/venv — the imports are the same)
- An OpenAI-compatible API endpoint and API key (both scripts call a model)

### Install dependencies

```bash
uv init langchain-rag-demo
cd langchain-rag-demo
uv add python-dotenv langchain-openai langchain
```

### Create `.env`

Create a `.env` file in the project root and replace the values with your provider's details:

```bash
LAB_LLM_BASE_URL=https://api.minimax.io/v1
LAB_LLM_API_KEY=your-key-here
LAB_LLM_MODEL=MiniMax-M3.1-Flash
```

:::caution
Never commit `.env` to git — add it to `.gitignore` and keep your real key out of code and tutorials.
:::

Every full script loads `.env` with `load_dotenv()` and builds the model the same way:

```python
model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)
```

This works with any OpenAI-compatible provider — change only the three `.env` values.

:::note
Model wording can vary between runs, especially in the agentic script where the number and order of tool calls is up to the model. The expected outputs below are from actual runs of the full scripts; each full script has `assert` lines for deterministic facts. Both full scripts also define the same tiny `TinyEmbeddings` helper and two mock `Document`s inline, so no external corpus or helper files are needed. Focus snippets assume the setup, store, retriever, prompt, model, and helpers defined in the full script for each section.
:::

---

## 2. Naive RAG

Retrieve the passages, put them in the prompt, ask the question. That is the entire pattern - four components, one expression.

`01_rag_chain.py` — focus on the retrieve-then-generate chain (assumes `retriever`, `prompt`, `model`, and `itemgetter`/`StrOutputParser` from the full script):

```python
chain = (
    {
        "context": itemgetter("question") | retriever,
        "question": itemgetter("question"),
    }
    | prompt
    | model
    | StrOutputParser()
)
answer = chain.invoke({"question": "How does water move around the Earth?"})
print(answer)
```

Expected output (`uv run 01_rag_chain.py`, final wording varies, full script below):

```text
chain type: RunnableSequence
question: How does water move around the Earth?
answer: Water evaporates, forms clouds, and falls as rain.
Document repr in prompt: True
formatted context:
[geography/water-cycle]
Water evaporates, forms clouds, and falls as rain.

[science/minerals]
Quartz is a hard mineral found in rocks.
unanswerable question: Who won the 1998 FIFA World Cup?
unanswerable answer: The passages do not contain the answer.
```

What to notice:

- `itemgetter("question") | retriever` pulls the question string out before retrieval; the same extractor supplies the question to the prompt. The chain is a `RunnableSequence`: dict → prompt → model → parser.
- **The `Document` repr is in the prompt.** The `context` value is a list of `Document` objects, and `ChatPromptTemplate` stringifies it — so the model sees `Document(id=..., metadata=..., page_content=...)` rather than clean text. It works, because the text is in there, but it is noise and costs tokens. The usual fix is to join the page contents yourself and keep the source name so the model can cite it.
- **The prompt says what to do when the passages do not help.** That sentence is doing real work — it is what makes the unanswerable question produce "The passages do not contain the answer." rather than a confident guess from the model's memory. With RAG, "I don't know" is a feature you have to ask for.
- **What it costs:** every question costs a search plus a model call with the passages in the prompt. Raising `k` raises the token bill.

<details>
<summary>Full runnable script: <code>01_rag_chain.py</code></summary>

```python
import math
import os
import re
from operator import itemgetter

from dotenv import load_dotenv
from langchain_core.documents import Document
from langchain_core.embeddings import Embeddings
from langchain_core.output_parsers import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate
from langchain_core.vectorstores import InMemoryVectorStore
from langchain_openai import ChatOpenAI

load_dotenv()

model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)


class TinyEmbeddings(Embeddings):
    WORDS = ["water", "cycle", "clouds", "rain", "quartz", "mineral"]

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
        page_content="Water evaporates, forms clouds, and falls as rain.",
        metadata={"source": "geography/water-cycle"},
    ),
    Document(
        page_content="Quartz is a hard mineral found in rocks.",
        metadata={"source": "science/minerals"},
    ),
]

store = InMemoryVectorStore(embedding=TinyEmbeddings())
store.add_documents(DOCS)
retriever = store.as_retriever(search_kwargs={"k": 2})

prompt = ChatPromptTemplate.from_template(
    "Answer using only the passages below. If they do not contain the answer, say so.\n\n"
    "{context}\n\nQuestion: {question}"
)
chain = (
    {
        "context": itemgetter("question") | retriever,
        "question": itemgetter("question"),
    }
    | prompt
    | model
    | StrOutputParser()
)

print("chain type:", type(chain).__name__)

question = "How does water move around the Earth?"
answer = chain.invoke({"question": question})
print("question:", question)
print("answer:", answer)

found = retriever.invoke(question)
rendered = prompt.invoke({"context": found, "question": question}).to_string()
print("Document repr in prompt:", "Document(" in rendered)

formatted = "\n\n".join(
    f"[{document.metadata['source']}]\n{document.page_content}" for document in found
)
print("formatted context:")
print(formatted)

unanswerable = "Who won the 1998 FIFA World Cup?"
refusal = chain.invoke({"question": unanswerable})
print("unanswerable question:", unanswerable)
print("unanswerable answer:", refusal)

assert "Document(" in rendered
assert "[geography/water-cycle]" in formatted
assert "water" in answer.lower() or "rain" in answer.lower() or "evaporat" in answer.lower()
assert len(refusal.strip()) > 0
```

</details>

### What the model was actually given

This is worth doing every time - render the prompt and read it.

Two things stand out.

**The `Document` repr is in the prompt.** The `context` value is a list of `Document` objects, and `ChatPromptTemplate` stringifies it - so the model sees `Document(id=..., metadata=..., page_content=...)` rather than clean text.

It works, because the text is in there. But it is noise, and it costs tokens. The usual fix is to join the page contents yourself, and to keep the source name so the model can cite it.

**The prompt says what to do when the passages do not help.** That sentence is doing real work - it is what makes the next section work.

### When the corpus cannot answer

The model said so, because the prompt told it to.

**A retrieval system can only be as honest as its prompt.** That instruction is not decoration - remove it and the model will answer from its own memory, confidently and wrongly. With RAG, "I don't know" is a feature you have to ask for.

### What it costs

Every question costs a search plus a model call with the passages in the prompt. Raising `k` raises the token bill.

---

## 3. Agentic RAG

The same retrieval, but the search becomes a tool and the model decides whether to use it.

`02_rag_agent.py` — focus on giving the search tool to a capped agent (assumes `search_passages` tool, `model`, `create_agent`, and `ToolCallLimitMiddleware` from the full script):

```python
agent = create_agent(
    model=model,
    tools=[search_passages],
    system_prompt=(
        "Search the passages once if they could help. Then answer. "
        "If the passages do not contain the answer, say so plainly."
    ),
    middleware=[ToolCallLimitMiddleware(thread_limit=2)],
)
result = agent.invoke(
    {"messages": [{"role": "user", "content": "How does water move around the Earth?"}]}
)
print(result["messages"][-1].text)
```

Expected output (`uv run 02_rag_agent.py`, wording and tool-call flow vary, full script below):

```text
tool name: search_passages
tool description: Search the reference passages for passages relevant to a question.
answerable flow: ['human', 'ai', 'tool', 'tool', 'ai']
answerable answer: The reference passages give a brief answer, so here's what they support — plus a note on what they don't cover. **What the passages say:** In the water cycle, w
unanswerable flow: ['human', 'ai', 'tool', 'tool', 'ai']
unanswerable answer: The passages don't contain the answer — they're about quartz and the water cycle, with nothing about Bob or any employee numbers.
```

What to notice:

- The search logic is wrapped in a `@tool`; the model sees its name, docstring/description, and `query: str` schema, then decides whether to call it.
- The message flow shows the agent loop: human → AI requests the tool → `ToolMessage` with passages → final AI answer. The model may call the tool more than once, so the exact flow varies between runs.
- The system prompt tells the agent to search once if useful and to say so plainly when the passages do not contain the answer.
- `ToolCallLimitMiddleware(thread_limit=2)` caps how many tool calls the agent can make. **An agent without limits will spend as much as it is allowed to spend.** Put a limit on before you put it in production.
- You pay for the extra turns only when the model uses them; the cost is that the model may search more often than it needs to.

<details>
<summary>Full runnable script: <code>02_rag_agent.py</code></summary>

```python
import math
import os
import re

from dotenv import load_dotenv
from langchain.agents import create_agent
from langchain.agents.middleware import ToolCallLimitMiddleware
from langchain_core.documents import Document
from langchain_core.embeddings import Embeddings
from langchain_core.tools import tool
from langchain_core.vectorstores import InMemoryVectorStore
from langchain_openai import ChatOpenAI

load_dotenv()

model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)


class TinyEmbeddings(Embeddings):
    WORDS = ["water", "cycle", "clouds", "rain", "quartz", "mineral"]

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
        page_content="Water evaporates, forms clouds, and falls as rain.",
        metadata={"source": "geography/water-cycle"},
    ),
    Document(
        page_content="Quartz is a hard mineral found in rocks.",
        metadata={"source": "science/minerals"},
    ),
]

store = InMemoryVectorStore(embedding=TinyEmbeddings())
store.add_documents(DOCS)
retriever = store.as_retriever(search_kwargs={"k": 2})


@tool
def search_passages(query: str) -> str:
    """Search the reference passages for passages relevant to a question."""
    found = retriever.invoke(query)
    if not found:
        return "No passages found."
    return "\n\n".join(
        f"[{document.metadata['source']}]\n{document.page_content}"
        for document in found
    )


print("tool name:", search_passages.name)
print("tool description:", search_passages.description)

agent = create_agent(
    model=model,
    tools=[search_passages],
    system_prompt=(
        "Search the passages once if they could help. Then answer. "
        "If the passages do not contain the answer, say so plainly."
    ),
    middleware=[ToolCallLimitMiddleware(thread_limit=2)],
)

result = agent.invoke(
    {"messages": [{"role": "user", "content": "How does water move around the Earth?"}]}
)
print("answerable flow:", [message.type for message in result["messages"]])
answer = result["messages"][-1].text
print("answerable answer:", " ".join(answer.split())[:160])

result = agent.invoke(
    {"messages": [{"role": "user", "content": "What is Bob's employee number?"}]}
)
print("unanswerable flow:", [message.type for message in result["messages"]])
refusal = result["messages"][-1].text
print("unanswerable answer:", " ".join(refusal.split())[:160])

assert "water" in answer.lower() or "rain" in answer.lower() or "evaporat" in answer.lower()
assert len(refusal.strip()) > 0
assert len(result["messages"]) >= 2
```

</details>

### The cost problem is real

I left the agent uncapped at first, and on the unanswerable question it searched **twelve times**, trying variations, before giving up. Twelve model calls and twelve searches for one question.

`ToolCallLimitMiddleware(thread_limit=2)` fixes it, and that is the cheapest safety net in the whole course.

**An agent without limits will spend as much as it is allowed to spend.** Put a limit on before you put it in production.

---

## 4. Which one should you use

| | Naive RAG | Agentic RAG |
| --- | --- | --- |
| Searches | always, exactly once | when the model decides |
| Model calls | one | one or more |
| Cost | predictable | varies, and can run away |
| Good for | "find and answer" | "find, maybe reformulate, then answer" |

Start with naive RAG. It is one model call, it is predictable, and it is easy to reason about.

Move to agentic RAG when you can name a concrete problem it solves: questions that need two searches, questions where the first search returns nothing useful and a reformulation would, or questions where the model needs to decide *which* corpus to search.

---

## 5. What to take away

- **Naive RAG is one expression:** a dict of inputs, a prompt, a model, a parser.
- **Use `itemgetter("question") | retriever`** so the retriever gets a string.
- **Format the context yourself.** The `Document` repr works but wastes tokens.
- **Tell the model what to do when the passages do not help.** That is what makes "I don't know" possible.
- **Agentic RAG costs what the model spends.** Cap the tool calls.

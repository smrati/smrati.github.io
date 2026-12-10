---
title: "LangChain: RAG"
description: Putting retrieval and generation together - naive RAG, agentic RAG, and what each one costs
date: 2026-12-02
sidebar:
  order: 12
---

# LangChain: RAG

> **Audience:** Anyone who has put a retriever in front of a model and wants to know whether the arrangement is right.

Part of the [LangChain course](/langchain/00-course-map/). Two scripts in `course/09_rag/`. **Every lesson below shows the whole script**, so you can copy one block into a file and run it - the command is printed above it.

Both patterns are the same pieces in a different order.

---

## Table of Contents

1. [Naive RAG](#1-naive-rag)
2. [Agentic RAG](#2-agentic-rag)
3. [Which one should you use](#3-which-one-should-you-use)

---

## 1. Naive RAG

Retrieve the passages, put them in the prompt, ask the question. That is the entire pattern - four components, one expression.

The script - `course/09_rag/00_rag_chain.py`:

```bash
uv run python course/09_rag/00_rag_chain.py
```

```python
"""Naive RAG: retrieve, then put the passages in the prompt.

    uv run python course/09_rag/00_rag_chain.py
"""

from __future__ import annotations

from operator import itemgetter

from langchain_core.output_parsers import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate
from langchain_core.runnables import RunnablePassthrough
from langchain_core.vectorstores import InMemoryVectorStore

from _common import chat_model
from _corpus import documents
from _embeddings import KeywordEmbeddings


def main() -> None:
    corpus = documents()
    texts = [document.page_content for document in corpus]
    embeddings = KeywordEmbeddings(texts)
    store = InMemoryVectorStore(embedding=embeddings)
    store.add_documents(corpus)
    retriever = store.as_retriever(search_kwargs={"k": 2})

    model = chat_model()

    # --- 1. the chain ---------------------------------------------------------
    print("== 1. the chain ==")
    prompt = ChatPromptTemplate.from_template(
        "Answer the question using only the passages below.\n"
        "If the passages do not contain the answer, say so.\n\n"
        "{context}\n\n"
        "Question: {question}"
    )
    chain = (
        {
            # The retriever wants a string, but the parallel step hands it
            # the whole input. itemgetter pulls the question out first.
            "context": itemgetter("question") | retriever,
            "question": RunnablePassthrough(),
        }
        | prompt
        | model
        | StrOutputParser()
    )
    print("  type ->", type(chain).__name__)

    # --- 2. ask it something the corpus can answer ----------------------------
    print("\n== 2. a question the corpus can answer ==")
    question = "How does water move around the Earth?"
    print("  question:", question)
    answer = chain.invoke({"question": question})
    print("  answer  :", answer)

    # --- 3. look at what the model was actually given -------------------------
    print("\n== 3. look at what the model was actually given ==")
    found = retriever.invoke(question)
    prompt_value = prompt.invoke(
        {
            "context": found,
            "question": question,
        }
    )
    print(prompt_value.to_messages()[0].content[:400])
    print("  The Document repr is in the prompt. The 'context' value is a")
    print("  list of Document objects, and the template stringifies it -")
    print("  so the model sees Document(id=..., metadata=..., page_content...)")
    print("  rather than clean text. It works, but it is noise, and it costs")
    print("  tokens.")

    # --- 4. format the context yourself ----------------------------------------
    print("\n== 4. format the context yourself ==")
    formatted = "\n\n".join(
        f"[{document.metadata['source']}]\n{document.page_content}"
        for document in found
    )
    print(formatted[:300])
    print("  The usual fix is to join the page contents yourself, and to")
    print("  keep the source name so the model can cite it.")

    # --- 5. ask it something the corpus cannot answer -------------------------
    print("\n== 5. a question the corpus cannot answer ==")
    question = "Who won the 1998 FIFA World Cup?"
    answer = chain.invoke({"question": question})
    print("  question:", question)
    print("  answer  :", answer)
    print("  The prompt told the model to say so when the passages do not")
    print("  help. A retrieval system can only be as honest as its prompt.")

    # --- 6. what it costs -----------------------------------------------------
    print("\n== 6. what it costs ==")
    print("  Every question costs a search plus a model call with the")
    print("  passages in the prompt. Raising k raises the token bill.")


if __name__ == "__main__":
    main()
```

```
== 1. the chain ==
  type -> RunnableSequence

== 2. a question the corpus can answer ==
  question: How does water move around the Earth?
  answer  : Water evaporates from oceans, lakes, and rivers, cools in the atmosphere, forms clouds, and falls back to Earth as rain, snow, or hail.

== 3. look at what the model was actually given ==
Answer the question using only the passages below.
If the passages do not contain the answer, say so.

[Document(id='f9b6d9b0-d9b2-461c-ba78-fcc948750831', metadata={'source': 'geography/water-cycle', 'topic': 'water cycle'}, page_content='The water cycle describes how water moves around the Earth. Water evaporates from oceans, lakes and rivers, cools in the atmosphere, forms clouds, and falls bac
  The Document repr is in the prompt. The 'context' value is a
  list of Document objects, and the template stringifies it -
  so the model sees Document(id=..., metadata=..., page_content...)
  rather than clean text. It works, but it is noise, and it costs
  tokens.

== 4. format the context yourself ==
[geography/water-cycle]
The water cycle describes how water moves around the Earth. Water evaporates from oceans, lakes and rivers, cools in the atmosphere, forms clouds, and falls back as rain, snow or hail.

[science/minerals]
Quartz is the most common mineral in the Earth's crust. It is a hard cr
  The usual fix is to join the page contents yourself, and to
  keep the source name so the model can cite it.

== 5. a question the corpus cannot answer ==
  question: Who won the 1998 FIFA World Cup?
  answer  : The passages do not contain the answer.
  The prompt told the model to say so when the passages do not
  help. A retrieval system can only be as honest as its prompt.

== 6. what it costs ==
  Every question costs a search plus a model call with the
  passages in the prompt. Raising k raises the token bill.
```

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

## 2. Agentic RAG

The same retrieval, but the search becomes a tool and the model decides whether to use it.

The script - `course/09_rag/01_rag_agent.py`:

```bash
uv run python course/09_rag/01_rag_agent.py
```

```python
"""Agentic RAG: let the model decide whether to search at all.

    uv run python course/09_rag/01_rag_agent.py
"""

from __future__ import annotations

from langchain_core.tools import tool
from langchain_core.vectorstores import InMemoryVectorStore

from _common import chat_model
from _corpus import documents
from _embeddings import KeywordEmbeddings


def main() -> None:
    corpus = documents()
    texts = [document.page_content for document in corpus]
    embeddings = KeywordEmbeddings(texts)
    store = InMemoryVectorStore(embedding=embeddings)
    store.add_documents(corpus)
    retriever = store.as_retriever(search_kwargs={"k": 2})

    # --- 1. the search becomes a tool -----------------------------------------
    print("== 1. the search becomes a tool ==")

    @tool
    def search_passages(query: str) -> str:
        """Search the reference passages for passages relevant to a question.

        Call this once with a focused query. It returns the passages that
        match, with their source names.
        """
        found = retriever.invoke(query)
        if not found:
            return "No passages found."
        return "\n\n".join(
            f"[{document.metadata['source']}]\n{document.page_content}"
            for document in found
        )

    print("  tool name ->", search_passages.name)
    print("  tool desc ->", search_passages.description)

    # --- 2. an agent that has that tool ---------------------------------------
    print("\n== 2. an agent that has that tool ==")
    from langchain.agents import create_agent
    from langchain.agents.middleware import ToolCallLimitMiddleware

    agent = create_agent(
        model=chat_model(),
        tools=[search_passages],
        system_prompt=(
            "Search the passages once if they could help. Then answer. "
            "If the passages do not contain the answer, say so plainly."
        ),
        # Without a cap, a confused agent can search a dozen times.
        middleware=[ToolCallLimitMiddleware(thread_limit=2)],
    )

    # --- 3. a question the corpus can answer -----------------------------------
    print("\n== 3. a question the corpus can answer ==")
    result = agent.invoke(
        {"messages": [{"role": "user", "content": "How does water move around the Earth?"}]}
    )
    for message in result["messages"]:
        print(f"   {message.type:10} {message.content[:90]!r}")

    # --- 4. a question the corpus cannot answer --------------------------------
    print("\n== 4. a question the corpus cannot answer ==")
    result = agent.invoke(
        {"messages": [{"role": "user", "content": "What is Bob's employee number?"}]}
    )
    for message in result["messages"]:
        print(f"   {message.type:10} {message.content[:90]!r}")
    print("  The passages do not have it. A model with a good system prompt")
    print("  should say so rather than invent a number.")

    # --- 5. the difference -----------------------------------------------------
    print("\n== 5. the difference ==")
    print("  Naive RAG   : always search, always one model call.")
    print("  Agentic RAG : the model decides whether to search, and can")
    print("                search more than once with a better query.")
    print("  You pay for the extra turns only when the model uses them.")
    print("  The cost: the model may search more often than it needs to.")
    print("  Middleware can cap that - see the middleware module.")


if __name__ == "__main__":
    main()
```

```
== 1. the search becomes a tool ==
  tool name -> search_passages
  tool desc -> Search the reference passages for passages relevant to a question.

Call this once with a focused query. It returns the passages that
match, with their source names.

== 2. an agent that has that tool ==

== 3. a question the corpus can answer ==
   human      'How does water move around the Earth?'
   ai         ''
   tool       '[geography/water-cycle]\nThe water cycle describes how water moves around the Earth. Water '
   ai         "Water moves around the Earth through what scientists call the **water cycle**. Here's how "

== 4. a question the corpus cannot answer ==
   human      "What is Bob's employee number?"
   ai         ''
   tool       "[science/minerals]\nQuartz is the most common mineral in the Earth's crust. It is a hard cr"
   ai         ''
   tool       "[science/minerals]\nQuartz is the most common mineral in the Earth's crust. It is a hard cr"
   ai         ''
   tool       'Tool call limit exceeded. Do not make additional tool calls.'
   ai         "The passages don't contain the answer — they're about quartz and metadata filters, with no"
  The passages do not have it. A model with a good system prompt
  should say so rather than invent a number.

== 5. the difference ==
  Naive RAG   : always search, always one model call.
  Agentic RAG : the model decides whether to search, and can
                search more than once with a better query.
  You pay for the extra turns only when the model uses them.
  The cost: the model may search more often than it needs to.
  Middleware can cap that - see the middleware module.
```

### The cost problem is real

I left the agent uncapped at first, and on the unanswerable question it searched **twelve times**, trying variations, before giving up. Twelve model calls and twelve searches for one question.

`ToolCallLimitMiddleware(thread_limit=2)` fixes it, and that is the cheapest safety net in the whole course.

**An agent without limits will spend as much as it is allowed to spend.** Put a limit on before you put it in production.

---

## 3. Which one should you use

| | Naive RAG | Agentic RAG |
| --- | --- | --- |
| Searches | always, exactly once | when the model decides |
| Model calls | one | one or more |
| Cost | predictable | varies, and can run away |
| Good for | "find and answer" | "find, maybe reformulate, then answer" |

Start with naive RAG. It is one model call, it is predictable, and it is easy to reason about.

Move to agentic RAG when you can name a concrete problem it solves: questions that need two searches, questions where the first search returns nothing useful and a reformulation would, or questions where the model needs to decide *which* corpus to search.

---

## What to take away

- **Naive RAG is one expression:** a dict of inputs, a prompt, a model, a parser.
- **Use `itemgetter("question") | retriever`** so the retriever gets a string.
- **Format the context yourself.** The `Document` repr works but wastes tokens.
- **Tell the model what to do when the passages do not help.** That is what makes "I don't know" possible.
- **Agentic RAG costs what the model spends.** Cap the tool calls.

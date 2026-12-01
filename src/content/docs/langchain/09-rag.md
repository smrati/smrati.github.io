---
title: "LangChain: RAG"
description: Putting retrieval and generation together - naive RAG, agentic RAG, and what each one costs
date: 2026-12-02
sidebar:
  order: 12
---

# LangChain: RAG

> **Audience:** Anyone who has put a retriever in front of a model and wants to know whether the arrangement is right.

Two scripts in `course/09_rag/`. Both patterns are the same pieces in a different order.

---

## Table of Contents

1. [Naive RAG](#1-naive-rag)
2. [What the model was actually given](#2-what-the-model-was-actually-given)
3. [When the corpus cannot answer](#3-when-the-corpus-cannot-answer)
4. [Agentic RAG](#4-agentic-rag)
5. [Which one should you use](#5-which-one-should-you-use)

---

## 1. Naive RAG

Retrieve the passages, put them in the prompt, ask the question.

```python
prompt = ChatPromptTemplate.from_template(
    "Answer the question using only the passages below.\n"
    "If the passages do not contain the answer, say so.\n\n"
    "{context}\n\n"
    "Question: {question}"
)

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

```
  type -> RunnableSequence
```

That is the entire pattern. Four components, one expression.

The answer:

```
  question: How does water move around the Earth?
  answer  : Water evaporates from oceans, lakes, and rivers, cools in the atmosphere, forms clouds, and falls back as rain, snow, or hail.
```

That is a good answer, and it is the corpus's answer - not the model's memory of the water cycle.

---

## 2. What the model was actually given

This is worth doing every time. Render the prompt and read it:

```python
prompt_value = prompt.invoke({"context": found, "question": question})
print(prompt_value.to_messages()[0].content[:400])
```

```
Answer the question using only the passages below.
If the passages do not contain the answer, say so.

[Document(id='dd99a744-12a3-4109-9141-51f621151988', metadata={'source': 'geography/water-cycle', 'topic': 'water cycle'}, page_content='The water cycle describes how water moves around the Earth. Water evaporates from oceans, lakes and rivers, cools in the atmosphere, forms clouds, and falls bac
```

Two things stand out.

**The `Document` repr is in the prompt.** The `context` value is a list of `Document` objects, and `ChatPromptTemplate` stringifies it - so the model sees `Document(id=..., metadata=..., page_content=...)` rather than clean text.

It works, because the text is in there. But it is noise, and it costs tokens. The usual fix is to join the page contents yourself:

```python
def format_context(documents: list[Document]) -> str:
    return "\n\n".join(
        f"[{document.metadata['source']}]\n{document.page_content}"
        for document in documents
    )

chain = (
    {
        "context": (itemgetter("question") | retriever | format_context),
        "question": RunnablePassthrough(),
    }
    | prompt
    | model
    | StrOutputParser()
)
```

**The prompt says what to do when the passages do not help.** That sentence is doing real work - it is what makes the next section work.

---

## 3. When the corpus cannot answer

```
  question: Who won the 1998 FIFA World Cup?
  answer  : The passages do not contain the answer.
```

The model said so, because the prompt told it to.

**A retrieval system can only be as honest as its prompt.** That instruction is not decoration - remove it and the model will answer from its own memory, confidently and wrongly. With RAG, "I don't know" is a feature you have to ask for.

---

## 4. Agentic RAG

The same retrieval, but the search becomes a tool and the model decides whether to use it:

```python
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
```

And the agent:

```python
agent = create_agent(
    model=chat_model(),
    tools=[search_passages],
    system_prompt=(
        "Search the passages once if they could help. Then answer. "
        "If the passages do not contain the answer, say so plainly."
    ),
    middleware=[ToolCallLimitMiddleware(thread_limit=2)],
)
```

A question the corpus can answer:

```
   human      'How does water move around the Earth?'
   ai         "I'll look up some reference material on this topic."
   tool       '[geography/water-cycle]\nThe water cycle describes how water moves around the Earth...'
   ai         '## The Water Cycle\n\nWater moves around the Earth through what scientists call the **water cycle**...'
```

A question the corpus cannot answer:

```
   human      "What is Bob's employee number?"
   ai         "I've searched the passages and they do not contain Bob's employee number..."
```

### The cost problem is real

I left the agent uncapped at first, and on the unanswerable question it searched **twelve times**, trying variations, before giving up. Twelve model calls and twelve searches for one question.

`ToolCallLimitMiddleware(thread_limit=2)` fixes it, and that is the cheapest safety net in the whole course:

```
  middleware=[ToolCallLimitMiddleware(thread_limit=2)]
```

**An agent without limits will spend as much as it is allowed to spend.** Put a limit on before you put it in production.

---

## 5. Which one should you use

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

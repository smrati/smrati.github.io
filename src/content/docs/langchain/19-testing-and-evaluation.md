---
title: "LangChain: Testing and evaluation"
description: Asserting on values with a fake model, and scoring meaning with a judge - and knowing which one to reach for
date: 2026-12-02
sidebar:
  order: 22
---

# LangChain: Testing and evaluation

> **Audience:** Anyone who has wanted to put a test around a chain.

Two scripts in `course/19_testing/`.

---

## Table of Contents

1. [Unit tests with a fake model](#1-unit-tests-with-a-fake-model)
2. [LLM as a judge](#2-llm-as-a-judge)
3. [Which one](#3-which-one)

---

## 1. Unit tests with a fake model

`langchain-core` ships fake chat models. `FakeListChatModel` is the one you want:

```python
from langchain_core.language_models.fake_chat_models import FakeListChatModel
```

Note the module: it is `langchain_core.language_models.fake_chat_models`, not `...language_models.fake`. The `fake` module has the *LLM* fakes, not the chat ones.

```python
from langchain_core.output_parsers import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate


def build_chain():
    """A chain with a fake model in place of a real one."""
    fake_model = FakeListChatModel(responses=["Apple", "Banana", "Cherry"])
    prompt = ChatPromptTemplate.from_template("Name one {colour} fruit, nothing else.")
    return prompt | fake_model | StrOutputParser()
```

### The tests

```python
def test_returns_the_text() -> None:
    chain = build_chain()
    result = chain.invoke({"colour": "red"})
    assert result == "Apple", f"expected Apple, got {result!r}"


def test_batches_in_order() -> None:
    chain = build_chain()
    results = chain.batch([{"colour": "red"}, {"colour": "yellow"}])
    assert results == ["Apple", "Banana"], f"got {results!r}"


def test_the_prompt_lists_its_variables() -> None:
    prompt = ChatPromptTemplate.from_template("Name one {colour} fruit, nothing else.")
    assert sorted(prompt.input_variables) == ["colour"]
```

```
== the tests ==
  test_returns_the_text
  test_batches_in_order
  test_the_prompt_lists_its_variables

  all passed
```

And with pytest:

```bash
uv run pytest course/19_testing/00_unit_test.py -v
```

### Why this is the right default

These tests are **fast, free and deterministic**. They check the parts of your chain that you wrote: the wiring, the prompt, the parser, the order of the results.

They do not check what the model said. They cannot - the model is a fake.

**That is the point.** Most of the bugs in a chain are wiring bugs, and this catches all of them.

---

## 2. LLM as a judge

Sometimes there is no fixed expected string. You want to know whether an answer is *good*, not whether it matches.

```python
JUDGE_PROMPT = ChatPromptTemplate.from_template(
    "You are grading an answer.\n"
    "Question: {question}\n"
    "Reference answer: {reference}\n"
    "Candidate answer: {candidate}\n\n"
    "Reply with exactly one word: CORRECT or INCORRECT."
)


def judge(question: str, reference: str, candidate: str) -> str:
    chain = JUDGE_PROMPT | chat_model() | StrOutputParser()
    verdict = chain.invoke(
        {
            "question": question,
            "reference": reference,
            "candidate": candidate,
        }
    )
    return verdict.strip().upper()
```

### A correct answer

```
== 2. a correct answer ==
  CORRECT
```

### A wrong answer

```
== 3. a wrong answer ==
  INCORRECT
```

### A judge is not a proof

The judge is a model, so it has its own error rate, and it can be talked into a wrong verdict by a persuasive answer. **Treat a judge score as a signal, not a verdict.**

A few things that make it better:

- **Give it a reference.** A judge with a reference answer is much more reliable than one without.
- **Force one word.** `Reply with exactly one word` removes the parsing problem.
- **Run it more than once** if the decision matters. Three runs and a majority vote beats one run.

### Where it fits

A judge is expensive compared with a unit test, and noisier. Use it where there is no fixed expected string:

- tone and helpfulness,
- whether an answer is grounded in the retrieved passages,
- whether a summary preserved the important parts.

For everything else, **assert on the value**.

---

## 3. Which one

| | Unit test | Judge |
| --- | --- | --- |
| Cost | free | a model call |
| Speed | milliseconds | seconds |
| Deterministic | yes | no |
| Checks | wiring, structure, types | quality, tone, grounding |
| Use it for | almost everything | the things you cannot assert |

### The order to write them in

1. **Unit tests with a fake model.** Most of your bugs are here.
2. **Integration tests against the real model,** for a handful of golden cases, run in CI on a schedule rather than on every commit.
3. **Judges,** for the qualities that have no expected string - and record the scores so you can see them move over time.

A golden-case integration test is the one people skip and the one that catches "the model started answering in French". It does not need a judge - it needs a reference answer and an exact comparison.

---

## What to take away

- **`FakeListChatModel` is in `langchain_core.language_models.fake_chat_models`.** The `fake` module has the LLM fakes.
- **Fake-model tests are free and catch the wiring bugs,** which are most of the bugs.
- **A judge needs a reference answer** and a one-word output format.
- **A judge score is a signal.** Run it more than once if the decision matters.
- **Assert on the value wherever you can,** and reach for a judge only where you cannot.

---
title: "LangChain: Testing and evaluation"
description: Asserting on values with a fake model, and scoring meaning with a judge - and knowing which one to reach for
date: 2026-12-02
sidebar:
  order: 22
---

# LangChain: Testing and evaluation

> **Audience:** Anyone who has wanted to put a test around a chain.

Part of the [LangChain course](/langchain/00-course-map/). Two scripts in `course/19_testing/`. **Every lesson below shows the whole script**, so you can copy one block into a file and run it - the command is printed above it.

---

## Table of Contents

1. [Unit tests with a fake model](#1-unit-tests-with-a-fake-model)
2. [LLM as a judge](#2-llm-as-a-judge)
3. [Which one](#3-which-one)

---

## 1. Unit tests with a fake model

`langchain-core` ships fake chat models. `FakeListChatModel` is the one you want - and note the module: it is `langchain_core.language_models.fake_chat_models`, not `...language_models.fake`. The `fake` module has the *LLM* fakes, not the chat ones.

The script - `course/19_testing/00_unit_test.py`:

```bash
uv run python course/19_testing/00_unit_test.py
```

```python
"""Testing a chain without calling a model.

    uv run python course/19_testing/00_unit_test.py
"""

from __future__ import annotations

from langchain_core.language_models.fake_chat_models import FakeListChatModel
from langchain_core.output_parsers import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate


def build_chain() -> object:
    """A chain with a fake model in place of a real one."""
    fake_model = FakeListChatModel(responses=["Apple", "Banana", "Cherry"])
    prompt = ChatPromptTemplate.from_template("Name one {colour} fruit, nothing else.")
    return prompt | fake_model | StrOutputParser()


def test_returns_the_text() -> None:
    """The parser gives back a string."""
    chain = build_chain()
    result = chain.invoke({"colour": "red"})
    assert result == "Apple", f"expected Apple, got {result!r}"


def test_batches_in_order() -> None:
    """A batch returns the answers in the order you asked."""
    chain = build_chain()
    results = chain.batch([{"colour": "red"}, {"colour": "yellow"}])
    assert results == ["Apple", "Banana"], f"got {results!r}"


def test_the_prompt_lists_its_variables() -> None:
    """The template knows what it needs."""
    prompt = ChatPromptTemplate.from_template("Name one {colour} fruit, nothing else.")
    assert sorted(prompt.input_variables) == ["colour"]


def main() -> None:
    print("== the tests ==")
    print("  test_returns_the_text")
    test_returns_the_text()
    print("  test_batches_in_order")
    test_batches_in_order()
    print("  test_the_prompt_lists_its_variables")
    test_the_prompt_lists_its_variables()
    print()
    print("  all passed")
    print()
    print("  Run them with:")
    print("    uv run pytest course/19_testing/00_unit_test.py -v")


if __name__ == "__main__":
    main()
```

```
== the tests ==
  test_returns_the_text
  test_batches_in_order
  test_the_prompt_lists_its_variables

  all passed

  Run them with:
    uv run pytest course/19_testing/00_unit_test.py -v
```

The tests are plain functions with `assert` in them, so `pytest` finds them - and running the script directly runs them too, which is a cheap way to check they still pass.

---

## 2. LLM as a judge

You ask a model whether an answer is good. It is the same model call you would make in production, used as a test.

The script - `course/19_testing/01_judge.py`:

```bash
uv run python course/19_testing/01_judge.py
```

```python
"""LLM as a judge: scoring an answer with another model call.

    uv run python course/19_testing/01_judge.py
"""

from __future__ import annotations

from langchain_core.output_parsers import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate

from _common import chat_model


JUDGE_PROMPT = ChatPromptTemplate.from_template(
    "You are grading an answer.\n"
    "Question: {question}\n"
    "Reference answer: {reference}\n"
    "Candidate answer: {candidate}\n\n"
    "Reply with exactly one word: CORRECT or INCORRECT."
)


def judge(question: str, reference: str, candidate: str) -> str:
    """Ask the model to grade an answer."""
    chain = JUDGE_PROMPT | chat_model() | StrOutputParser()
    verdict = chain.invoke(
        {
            "question": question,
            "reference": reference,
            "candidate": candidate,
        }
    )
    return verdict.strip().upper()


def main() -> None:
    # --- 1. what a judge is ------------------------------------------------------
    print("== 1. what a judge is ==")
    print("  You ask a model whether an answer is good. It is the same")
    print("  model call you would make in production, used as a test.")

    # --- 2. a correct answer ------------------------------------------------------
    print("\n== 2. a correct answer ==")
    print("  ", judge(
        "What is the capital of France?",
        "Paris",
        "The capital of France is Paris.",
    ))

    # --- 3. a wrong answer ----------------------------------------------------------
    print("\n== 3. a wrong answer ==")
    print("  ", judge(
        "What is the capital of France?",
        "Paris",
        "The capital of France is Lyon.",
    ))

    # --- 4. a judge is not a proof ---------------------------------------------------
    print("\n== 4. a judge is not a proof ==")
    print("  The judge is a model, so it has its own error rate, and it can")
    print("  be talked into a wrong verdict by a persuasive answer.")
    print("  Treat a judge score as a signal, not a verdict.")

    # --- 5. where it fits -----------------------------------------------------------
    print("\n== 5. where it fits ==")
    print("  A judge is expensive compared with a unit test, and noisier.")
    print("  Use it where there is no fixed expected string: tone, helpfulness,")
    print("  whether an answer is grounded in the passages.")
    print("  For everything else, assert on the value.")


if __name__ == "__main__":
    main()
```

```
== 1. what a judge is ==
  You ask a model whether an answer is good. It is the same
  model call you would make in production, used as a test.

== 2. a correct answer ==
   CORRECT

== 3. a wrong answer ==
   INCORRECT

== 4. a judge is not a proof ==
  The judge is a model, so it has its own error rate, and it can
  be talked into a wrong verdict by a persuasive answer.
  Treat a judge score as a signal, not a verdict.

== 5. where it fits ==
  A judge is expensive compared with a unit test, and noisier.
  Use it where there is no fixed expected string: tone, helpfulness,
  whether an answer is grounded in the passages.
  For everything else, assert on the value.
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

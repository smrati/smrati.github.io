---
title: "LangChain: Testing and evaluation"
description: Asserting on values with a fake model, and scoring meaning with a judge - and knowing which one to reach for
date: 2026-12-29
sidebar:
  order: 22
---

# LangChain: Testing and evaluation

> **Audience:** Anyone who has wanted to put a test around a chain.

Part of the [LangChain course](/langchain/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output shown above it.

Most of your bugs are wiring bugs: a prompt variable renamed, a parser in the wrong place, a batch result out of order. A fake model catches those for free. For qualities that have no fixed expected string, you ask a model to grade the answer - an LLM as a judge.

---

## Table of Contents

1. [Setup](#1-setup)
2. [Unit tests with a fake model](#2-unit-tests-with-a-fake-model)
3. [LLM as a judge](#3-llm-as-a-judge)
4. [Which one](#4-which-one)
5. [What to take away](#5-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.10 or newer
- [uv](https://docs.astral.sh/uv/) (or pip/venv — the imports are the same)
- An OpenAI-compatible API endpoint and API key (not needed for section 2 — the fake-model tests make no network calls)

### Install dependencies

```bash
uv init langchain-testing-demo
cd langchain-testing-demo
uv add python-dotenv langchain-openai langchain pytest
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

Every full script that calls a model loads `.env` with `load_dotenv()` and builds the model the same way:

```python
model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)
```

This works with any OpenAI-compatible provider — change only the three `.env` values.

:::note
The fake-model tests are deterministic. A judge is a model call, so its wording can vary between runs even when the verdict is right. The expected outputs below are from actual runs of the full scripts; each full script has `assert` lines for deterministic verification. Focus snippets assume the shared `model` setup above and any imports shown in the full script.
:::

---

## 2. Unit tests with a fake model

`langchain-core` ships fake chat models. `FakeListChatModel` is the one you want - and note the module: it is `langchain_core.language_models.fake_chat_models`, not `...language_models.fake`. The `fake` module has the *LLM* fakes, not the chat ones.

`00_unit_test.py` — focus on a chain with a deterministic fake model and plain `assert`s (assumes the imports from the full script):

```python
fake_model = FakeListChatModel(responses=["Apple", "Banana", "Cherry"])
prompt = ChatPromptTemplate.from_template("Name one {colour} fruit, nothing else.")
chain = prompt | fake_model | StrOutputParser()

assert chain.invoke({"colour": "red"}) == "Apple"
assert chain.batch([{"colour": "red"}, {"colour": "yellow"}]) == ["Apple", "Banana"]
```

Expected output (`uv run 00_unit_test.py`, no API key needed, full script below):

```text
passed: test_returns_the_text
passed: test_batches_in_order
passed: test_the_prompt_lists_its_variables
all passed
```

What to notice:

- `FakeListChatModel(responses=[...])` returns the listed strings in order - no API key, no network, no randomness.
- `batch` returns results in the order you asked, so asserting on the list catches ordering/wiring bugs.
- The tests are plain functions with `assert` in them, so `pytest` finds them (`uv run pytest 00_unit_test.py -v`) - and running the script directly runs them too.
- The prompt template knows its input variables: `sorted(prompt.input_variables)` is a cheap check against a renamed variable.

<details>
<summary>Full runnable script: <code>00_unit_test.py</code></summary>

```python
from langchain_core.language_models.fake_chat_models import FakeListChatModel
from langchain_core.output_parsers import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate


def build_chain():
    """A chain with a fake model in place of a real one."""
    fake_model = FakeListChatModel(responses=["Apple", "Banana", "Cherry"])
    prompt = ChatPromptTemplate.from_template("Name one {colour} fruit, nothing else.")
    return prompt | fake_model | StrOutputParser()


def test_returns_the_text() -> None:
    """The parser gives back a string."""
    result = build_chain().invoke({"colour": "red"})
    assert result == "Apple", f"expected Apple, got {result!r}"


def test_batches_in_order() -> None:
    """A batch returns the answers in the order you asked."""
    results = build_chain().batch([{"colour": "red"}, {"colour": "yellow"}])
    assert results == ["Apple", "Banana"], f"got {results!r}"


def test_the_prompt_lists_its_variables() -> None:
    """The template knows what it needs."""
    prompt = ChatPromptTemplate.from_template("Name one {colour} fruit, nothing else.")
    assert sorted(prompt.input_variables) == ["colour"]


if __name__ == "__main__":
    tests = [
        test_returns_the_text,
        test_batches_in_order,
        test_the_prompt_lists_its_variables,
    ]
    for test in tests:
        test()
        print("passed:", test.__name__)
    print("all passed")
```

</details>

---

## 3. LLM as a judge

You ask a model whether an answer is good. It is the same model call you would make in production, used as a test.

`01_judge.py` — focus on the judge prompt and the one-word verdict (assumes `model`, `ChatPromptTemplate`, and `StrOutputParser` from the full script):

```python
JUDGE_PROMPT = ChatPromptTemplate.from_template(
    "Question: {question}\nReference: {reference}\nCandidate: {candidate}\n"
    "Reply with exactly one word: CORRECT or INCORRECT."
)


def judge(question: str, reference: str, candidate: str) -> str:
    chain = JUDGE_PROMPT | model | StrOutputParser()
    verdict = chain.invoke(
        {"question": question, "reference": reference, "candidate": candidate}
    )
    return verdict.strip().upper()
```

Expected output (`uv run 01_judge.py`, full script below — model wording can vary, but the verdicts should be `CORRECT` then `INCORRECT`):

```text
correct answer -> CORRECT
wrong answer -> INCORRECT
verdicts parsed -> True
```

What to notice:

- A judge is just another prompt + model + parser chain; here it returns one word so parsing is trivial.
- **Give it a reference.** A judge with a reference answer is much more reliable than one without.
- **Force one word.** `Reply with exactly one word` removes the parsing problem; `.strip().upper()` handles stray whitespace/case.
- **A judge is not a proof.** It is a model, so it has its own error rate, and it can be talked into a wrong verdict by a persuasive answer. Treat a judge score as a signal, not a verdict - and run it more than once (or use a majority vote) if the decision matters.
- A judge is expensive compared with a unit test, and noisier. Use it where there is no fixed expected string: tone, helpfulness, or whether an answer is grounded in retrieved passages. For everything else, **assert on the value**.

<details>
<summary>Full runnable script: <code>01_judge.py</code></summary>

```python
import os

from dotenv import load_dotenv
from langchain_core.output_parsers import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate
from langchain_openai import ChatOpenAI

load_dotenv()

model = ChatOpenAI(
    base_url=os.environ["LAB_LLM_BASE_URL"],
    api_key=os.environ["LAB_LLM_API_KEY"],
    model=os.environ["LAB_LLM_MODEL"],
)

JUDGE_PROMPT = ChatPromptTemplate.from_template(
    "Question: {question}\nReference: {reference}\nCandidate: {candidate}\n"
    "Reply with exactly one word: CORRECT or INCORRECT."
)


def judge(question: str, reference: str, candidate: str) -> str:
    """Ask the model to grade an answer."""
    chain = JUDGE_PROMPT | model | StrOutputParser()
    verdict = chain.invoke(
        {"question": question, "reference": reference, "candidate": candidate}
    )
    return verdict.strip().upper()


correct = judge(
    "What is the capital of France?", "Paris", "The capital of France is Paris."
)
wrong = judge(
    "What is the capital of France?", "Paris", "The capital of France is Lyon."
)
print("correct answer ->", correct)
print("wrong answer ->", wrong)
print("verdicts parsed ->", correct in {"CORRECT", "INCORRECT"} and wrong in {"CORRECT", "INCORRECT"})

assert correct == "CORRECT"
assert wrong == "INCORRECT"
```

</details>

---

## 4. Which one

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

## 5. What to take away

- **`FakeListChatModel` is in `langchain_core.language_models.fake_chat_models`.** The `fake` module has the LLM fakes.
- **Fake-model tests are free and catch the wiring bugs,** which are most of the bugs.
- **A judge needs a reference answer** and a one-word output format.
- **A judge score is a signal.** Run it more than once if the decision matters.
- **Assert on the value wherever you can,** and reach for a judge only where you cannot.

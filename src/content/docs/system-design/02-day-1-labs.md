---
title: "Day 1: The Labs"
description: Four runnable scripts for Day 1 - a requirements lint, the sizing arithmetic, a weighted decision matrix, and a hexagonal boundary check
date: 2026-12-10
sidebar:
  order: 4
---

# Day 1: The Labs

> **Audience:** You have read [the Day 1 lesson](/system-design/01-solution-architecture-fundamentals/) and want the numbers to come from a script rather than from memory.

Four scripts, in `course/22_architecture/` in the learning repository. They
need nothing but the standard library, so they run offline and take a second
each.

```bash
uv run python course/22_architecture/00_requirements.py
uv run python course/22_architecture/01_sizing.py
uv run python course/22_architecture/02_decision_matrix.py
uv run python course/22_architecture/03_hexagonal.py
```

Every script below is shown in full, with the real output of one run printed
underneath it. Copy one block into a file and you have a working program.

---

## Table of Contents

1. [A requirements lint](#1-a-requirements-lint)
2. [Sizing the workload](#2-sizing-the-workload)
3. [A weighted decision matrix](#3-a-weighted-decision-matrix)
4. [Ports and dependency rules](#4-ports-and-dependency-rules)
5. [What to take away](#5-what-to-take-away)

---

## 1. A requirements lint

**The idea:** a non-functional requirement that carries no number cannot be
tested, sized or traded off. The script tags a catalogue of requirements and
rejects the vague ones - and shows what the rewrite looks like.

```bash
uv run python course/22_architecture/00_requirements.py
```

```python
"""Functional vs non-functional requirements, and a lint for vague NFRs.

    uv run python course/22_architecture/00_requirements.py

The case study is an enterprise document platform: employees upload documents,
search them, and ask questions in natural language.

A requirement is FUNCTIONAL when it says what the system does. It is
NON-FUNCTIONAL when it says how well the system does it.

The second half of the script is the useful part. A non-functional
requirement that cannot be measured cannot be tested, cannot be sized, and
cannot be traded off against cost. The lint finds the ones that fail, and
shows what the rewrite looks like.
"""

from __future__ import annotations

import re
from dataclasses import dataclass


@dataclass(frozen=True)
class Requirement:
    kind: str  # "functional" or "non-functional"
    text: str
    rewrite: str = ""  # how to make a vague requirement measurable


# The catalogue for the document platform. Everything the platform must do
# (capabilities) and everything it must be (qualities).
CATALOGUE: list[Requirement] = [
    Requirement("functional", "Employees can upload PDF, DOCX, XLSX and image files."),
    Requirement("functional", "Employees can search documents by keyword."),
    Requirement("functional", "Employees can ask a question and get an answer with citations."),
    Requirement("functional", "The system generates a summary for every uploaded document."),
    Requirement("functional", "Administrators can manage users, roles and document permissions."),
    Requirement("functional", "A user only sees documents they are authorized to view."),
    Requirement("non-functional", "Search returns results within 2 seconds at p95."),
    Requirement("non-functional", "The platform supports 500 concurrent users."),
    Requirement("non-functional", "The platform is available 99.9% of the time each month."),
    Requirement("non-functional", "Data is encrypted at rest and in transit."),
    Requirement(
        "non-functional",
        "The platform recovers from a single component failure without losing uploaded documents.",
        rewrite="No uploaded document is lost. Unsaved uploads are recovered within 15 minutes (RPO 15 minutes, RTO 60 minutes).",
    ),
    Requirement(
        "non-functional",
        "The system must be fast.",
        rewrite="Search returns within 2 seconds at p95, and a question is answered within 10 seconds at p95.",
    ),
    Requirement(
        "non-functional",
        "The system should be scalable.",
        rewrite="Ten times today's document volume and traffic, with no redesign, verified by a load test.",
    ),
    Requirement(
        "non-functional",
        "The system must be secure.",
        rewrite="Documents encrypted at rest (AES-256) and in transit (TLS 1.3). Every read is checked against the user's permissions.",
    ),
    Requirement(
        "non-functional",
        "The system must be reliable.",
        rewrite="No uploaded document is lost, and a failed processing job is retried automatically and lands in a dead-letter queue.",
    ),
    Requirement("non-functional", "The platform stays within 2,000 dollars of infrastructure cost per month."),
]

# Words that sound like a quality but commit to nothing. "Fast" is not a
# target - 2 seconds at p95 is.
VAGUE_WORDS = {
    "fast",
    "scalable",
    "secure",
    "reliable",
    "robust",
    "efficient",
    "user-friendly",
    "high-performance",
    "good",
    "nice",
    "flexible",
}

# A measurable requirement carries a number and a unit. The unit is what
# makes the number meaningful, so the lint looks for a number followed by a
# unit. The trailing guard stops "2 support" from counting as "2 seconds".
UNITS = (
    r"%|percent|ms|milliseconds?|s|sec|secs|seconds?|minutes?|hours?|days?|weeks?|"
    r"rps|qps|req/s|requests?/s|users?|concurrent|tb|gb|mb|kb|dollars?|"
    r"p50|p90|p95|p99|times?"
)
MEASURABLE = re.compile(r"\d[\d,._]*\s*(?:" + UNITS + r")(?![A-Za-z])", re.IGNORECASE)


def vague_terms(text: str) -> list[str]:
    """Return the vague quality words used in a requirement."""
    words = re.findall(r"[a-z][a-z-]*", text.lower())
    found = []
    for word in words:
        if word in VAGUE_WORDS and word not in found:
            found.append(word)
    return found


def is_measurable(text: str) -> bool:
    """True when the requirement carries a number with a unit."""
    return bool(MEASURABLE.search(text))


def main() -> None:
    # --- 1. the catalogue, tagged ---------------------------------------------
    print("== 1. the requirements catalogue ==")
    functional = [item for item in CATALOGUE if item.kind == "functional"]
    non_functional = [item for item in CATALOGUE if item.kind == "non-functional"]
    print(f"  functional      : {len(functional)}")
    print(f"  non-functional  : {len(non_functional)}")
    print()
    for item in functional:
        print(f"  FR  {item.text}")
    print()
    for item in non_functional:
        print(f"  NFR {item.text}")

    # --- 2. the lint on the non-functional ones ------------------------------
    print("\n== 2. linting the non-functional requirements ==")
    print("  A quality requirement has to carry a number with a unit.")
    print()
    for item in non_functional:
        terms = vague_terms(item.text)
        if is_measurable(item.text) and not terms:
            print(f"  OK        {item.text}")
        elif terms:
            print(f"  REJECTED  {item.text}")
            print(f"            vague: {', '.join(terms)}")
        else:
            print(f"  REJECTED  {item.text}")
            print("            no number, no unit")
        if item.rewrite:
            print(f"  REWRITE   {item.rewrite}")

    # --- 3. what a rejected requirement costs you ----------------------------
    print("\n== 3. why the rejected ones are a problem ==")
    print('  "The system must be fast" cannot be:')
    print("    - tested      - there is no pass or fail condition")
    print("    - sized       - you cannot estimate what it costs to satisfy")
    print("    - traded off  - fast enough at what scale?")
    print("    - defended    - you cannot prove it to a customer or an auditor")
    print()
    print('  "Search returns results within 2 seconds at p95" can be:')
    print("    - tested      - a load test with a percentile assertion")
    print("    - sized       - it tells you which database tier you need")
    print("    - traded off  - a cache buys it back for a fraction of the cost")
    print("    - defended    - it is a number you can put in a contract")

    # --- 4. the rule --------------------------------------------------------
    print("\n== 4. the rule ==")
    print("  Write every quality requirement as a number, a unit and a condition.")
    print("  If you cannot write it that way, you do not understand it yet.")
    print("  'Encrypted at rest and in transit' is not vague, but it is not")
    print("  testable either - it names a property, not a check.")


if __name__ == "__main__":
    main()
```

```
== 1. the requirements catalogue ==
  functional      : 6
  non-functional  : 10

  FR  Employees can upload PDF, DOCX, XLSX and image files.
  FR  Employees can search documents by keyword.
  FR  Employees can ask a question and get an answer with citations.
  FR  The system generates a summary for every uploaded document.
  FR  Administrators can manage users, roles and document permissions.
  FR  A user only sees documents they are authorized to view.

  NFR Search returns results within 2 seconds at p95.
  NFR The platform supports 500 concurrent users.
  NFR The platform is available 99.9% of the time each month.
  NFR Data is encrypted at rest and in transit.
  NFR The platform recovers from a single component failure without losing uploaded documents.
  NFR The system must be fast.
  NFR The system should be scalable.
  NFR The system must be secure.
  NFR The system must be reliable.
  NFR The platform stays within 2,000 dollars of infrastructure cost per month.

== 2. linting the non-functional requirements ==
  A quality requirement has to carry a number with a unit.

  OK        Search returns results within 2 seconds at p95.
  OK        The platform supports 500 concurrent users.
  OK        The platform is available 99.9% of the time each month.
  REJECTED  Data is encrypted at rest and in transit.
            no number, no unit
  REJECTED  The platform recovers from a single component failure without losing uploaded documents.
            no number, no unit
  REWRITE   No uploaded document is lost. Unsaved uploads are recovered within 15 minutes (RPO 15 minutes, RTO 60 minutes).
  REJECTED  The system must be fast.
            vague: fast
  REWRITE   Search returns within 2 seconds at p95, and a question is answered within 10 seconds at p95.
  REJECTED  The system should be scalable.
            vague: scalable
  REWRITE   Ten times today's document volume and traffic, with no redesign, verified by a load test.
  REJECTED  The system must be secure.
            vague: secure
  REWRITE   Documents encrypted at rest (AES-256) and in transit (TLS 1.3). Every read is checked against the user's permissions.
  REJECTED  The system must be reliable.
            vague: reliable
  REWRITE   No uploaded document is lost, and a failed processing job is retried automatically and lands in a dead-letter queue.
  OK        The platform stays within 2,000 dollars of infrastructure cost per month.

== 3. why the rejected ones are a problem ==
  "The system must be fast" cannot be:
    - tested      - there is no pass or fail condition
    - sized       - you cannot estimate what it costs to satisfy
    - traded off  - fast enough at what scale?
    - defended    - you cannot prove it to a customer or an auditor

  "Search returns results within 2 seconds at p95" can be:
    - tested      - a load test with a percentile assertion
    - sized       - it tells you which database tier you need
    - traded off  - a cache buys it back for a fraction of the cost
    - defended    - it is a number you can put in a contract

== 4. the rule ==
  Write every quality requirement as a number, a unit and a condition.
  If you cannot write it that way, you do not understand it yet.
  'Encrypted at rest and in transit' is not vague, but it is not
  testable either - it names a property, not a check.
```

**What to notice.** The two rejections that have no number - encryption and
recovery - are not vague, they are *untestable as written*. They name a
property rather than a check. That is a different problem, and it has a
different fix.

---

## 2. Sizing the workload

**The idea:** architecture is argued with numbers. This script does the
arithmetic for the document platform, and the numbers change the answer - they
rule out microservices and they justify a worker pool.

```bash
uv run python course/22_architecture/01_sizing.py
```

```python
"""Sizing the document platform: the arithmetic behind the architecture.

    uv run python course/22_architecture/01_sizing.py

Every architecture decision - a broker, a worker pool, a vector database, a
service boundary - has a number attached to it. This script does that
arithmetic for the case study, so the numbers in the article can be checked
by hand.

Everything is driven by the assumptions at the top. Change one and every
number below moves. That is the point: the architecture follows from the
assumptions, and the assumptions have to be written down.
"""

from __future__ import annotations

# --- assumptions ------------------------------------------------------------

EMPLOYEES = 5_000
PEAK_CONCURRENT_USERS = 500
DAILY_ACTIVE_RATE = 0.30
QUESTIONS_PER_ACTIVE_DAY = 4
PEAK_HOUR_SHARE = 0.20  # share of the day's volume landing in the peak hour
BURST_FACTOR = 8  # instantaneous peak over the peak-hour average

DOCUMENTS_PER_DAY = 200
AVERAGE_DOCUMENT_MB = 2
MAXIMUM_DOCUMENT_MB = 50

PAGES_PER_DOCUMENT = 20
TOKENS_PER_PAGE = 500
CHUNK_TOKENS = 800
CHUNK_OVERLAP_TOKENS = 100

EMBEDDING_DIMENSIONS = 1536
BYTES_PER_FLOAT = 4

QUESTIONS_PER_DAY = EMPLOYEES * DAILY_ACTIVE_RATE * QUESTIONS_PER_ACTIVE_DAY
PAGES_PER_DAY = DOCUMENTS_PER_DAY * PAGES_PER_DOCUMENT
TOKENS_PER_DOCUMENT = PAGES_PER_DOCUMENT * TOKENS_PER_PAGE
CHUNKS_PER_DOCUMENT = max(
    1,
    -(-(TOKENS_PER_DOCUMENT - CHUNK_OVERLAP_TOKENS) // (CHUNK_TOKENS - CHUNK_OVERLAP_TOKENS)),
)

# Prices move. They are written down here so the number can be recalculated
# when they do, instead of being quoted from memory.
DOLLARS_PER_MILLION_INPUT_TOKENS = 0.15
DOLLARS_PER_MILLION_OUTPUT_TOKENS = 0.60
DOLLARS_PER_MILLION_EMBEDDING_TOKENS = 0.02

INPUT_TOKENS_PER_QUESTION = 4_000
OUTPUT_TOKENS_PER_QUESTION = 300
SUMMARY_INPUT_TOKENS = TOKENS_PER_DOCUMENT
SUMMARY_OUTPUT_TOKENS = 300

DAYS_PER_MONTH = 30


def money(amount: float) -> str:
    """Format a dollar amount with two decimals."""
    return f"${amount:,.2f}"


def main() -> None:
    # --- 1. the traffic ------------------------------------------------------
    print("== 1. traffic ==")
    print(f"  employees                       {EMPLOYEES:,}")
    print(f"  daily active                    {int(EMPLOYEES * DAILY_ACTIVE_RATE):,}")
    print(f"  questions per day               {QUESTIONS_PER_DAY:,.0f}")
    print()
    peak_hour_questions = QUESTIONS_PER_DAY * PEAK_HOUR_SHARE
    peak_hour_rate = peak_hour_questions / 3600
    print(f"  questions in the peak hour      {peak_hour_questions:,.0f}")
    print(f"  sustained rate in that hour     {peak_hour_rate:.2f} requests/second")
    print(f"  instantaneous peak              {peak_hour_rate * BURST_FACTOR:.2f} requests/second")
    print(f"  concurrent users to design for  {PEAK_CONCURRENT_USERS:,}")
    print()
    print("  Two numbers, and they are different things.")
    print(f"  {PEAK_CONCURRENT_USERS:,} people may be online while only")
    print(f"  {peak_hour_rate * BURST_FACTOR:.2f} requests per second arrive.")
    print("  Sizing a server on concurrency alone over-provisions it.")

    # --- 2. the documents ----------------------------------------------------
    print("\n== 2. documents ==")
    daily_storage_gb = DOCUMENTS_PER_DAY * AVERAGE_DOCUMENT_MB / 1024
    print(f"  uploads per day                 {DOCUMENTS_PER_DAY:,}")
    print(f"  average size                    {AVERAGE_DOCUMENT_MB} MB (max {MAXIMUM_DOCUMENT_MB} MB)")
    print(f"  storage per day                 {daily_storage_gb:.2f} GB")
    print(f"  storage per year                {daily_storage_gb * 365:,.0f} GB")
    print(f"  storage per year, originals x3  {daily_storage_gb * 365 * 3:,.0f} GB")
    print("  (original file, extracted text and any previews)")

    # --- 3. the vectors ------------------------------------------------------
    print("\n== 3. vectors ==")
    chunks_per_day = DOCUMENTS_PER_DAY * CHUNKS_PER_DOCUMENT
    chunks_per_year = chunks_per_day * 365
    bytes_per_vector = EMBEDDING_DIMENSIONS * BYTES_PER_FLOAT
    print(f"  tokens per document             {TOKENS_PER_DOCUMENT:,}")
    print(f"  chunks per document             {CHUNKS_PER_DOCUMENT}")
    print(f"  chunks per day                  {chunks_per_day:,}")
    print(f"  chunks per year                 {chunks_per_year:,}")
    print(f"  bytes per vector                {bytes_per_vector:,} ({EMBEDDING_DIMENSIONS} dims x 4 bytes)")
    print(f"  raw vectors per year            {chunks_per_year * bytes_per_vector / 1024**3:.1f} GB")
    print(f"  with an HNSW index, budget 2x   {chunks_per_year * bytes_per_vector * 2 / 1024**3:.1f} GB")
    print()
    print("  A million vectors is a few gigabytes and a normal PostgreSQL")
    print("  box. A dedicated vector database is a separate system to run,")
    print("  secure, back up and watch - so it needs a reason.")

    # --- 4. the processing time ----------------------------------------------
    print("\n== 4. processing ==")
    minutes_per_document = 2
    minutes_per_day = DOCUMENTS_PER_DAY * minutes_per_document
    print(f"  budget per document             {minutes_per_document} minutes")
    print(f"  processing minutes per day      {minutes_per_day:,}")
    print(f"  hours of processing per day     {minutes_per_day / 60:.1f}")
    peak_documents = DOCUMENTS_PER_DAY * PEAK_HOUR_SHARE
    peak_minutes = peak_documents * minutes_per_document
    print(f"  documents in the peak hour      {peak_documents:.0f}")
    print(f"  processing minutes in that hour {peak_minutes:.0f} (only 60 available)")
    print(f"  workers needed just for the peak {peak_minutes / 60:.1f}")
    print(f"  workers with 2x headroom        {round(peak_minutes / 60 * 2)}")
    print()
    print("  This is the number that justifies a queue and a worker pool.")
    print("  A request that takes 2 minutes must not be an HTTP request.")

    # --- 5. the monthly bill -------------------------------------------------
    print("\n== 5. cost ==")
    monthly_questions = QUESTIONS_PER_DAY * DAYS_PER_MONTH
    monthly_summaries = DOCUMENTS_PER_DAY * DAYS_PER_MONTH

    question_input = monthly_questions * INPUT_TOKENS_PER_QUESTION
    question_output = monthly_questions * OUTPUT_TOKENS_PER_QUESTION
    summary_input = monthly_summaries * SUMMARY_INPUT_TOKENS
    summary_output = monthly_summaries * SUMMARY_OUTPUT_TOKENS

    question_cost = (
        question_input / 1_000_000 * DOLLARS_PER_MILLION_INPUT_TOKENS
        + question_output / 1_000_000 * DOLLARS_PER_MILLION_OUTPUT_TOKENS
    )
    summary_cost = (
        summary_input / 1_000_000 * DOLLARS_PER_MILLION_INPUT_TOKENS
        + summary_output / 1_000_000 * DOLLARS_PER_MILLION_OUTPUT_TOKENS
    )
    embedding_tokens = chunks_per_day * CHUNK_TOKENS * DAYS_PER_MONTH
    embedding_cost = embedding_tokens / 1_000_000 * DOLLARS_PER_MILLION_EMBEDDING_TOKENS

    print(f"  questions per month             {monthly_questions:,.0f}")
    print(f"  input tokens per month          {(question_input + summary_input):,.0f}")
    print(f"  output tokens per month         {(question_output + summary_output):,.0f}")
    print(f"  embedding tokens per month      {embedding_tokens:,.0f}")
    print()
    print(f"  answers                         {money(question_cost)}")
    print(f"  summaries                       {money(summary_cost)}")
    print(f"  embeddings                      {money(embedding_cost)}")
    print(f"  model spend per month           {money(question_cost + summary_cost + embedding_cost)}")
    print()
    print("  At this scale the model is not the expensive part. The fixed cost")
    print("  of running the platform - databases, workers, a queue, monitoring -")
    print("  is. That is the argument against splitting this into services.")

    # --- 6. what changes at 10x and 100x --------------------------------------
    print("\n== 6. the same platform at 10x and 100x ==")
    for multiplier in (1, 10, 100):
        model_spend = (question_cost + summary_cost + embedding_cost) * multiplier
        vector_gb = chunks_per_year * bytes_per_vector * multiplier / 1024**3
        print(
            f"  {multiplier:>3}x  model spend {money(model_spend):>12}"
            f"   vectors {vector_gb:>8.1f} GB"
            f"   uploads/day {DOCUMENTS_PER_DAY * multiplier:,}"
        )
    print()
    print("  The model cost grows linearly. The infrastructure cost does not -")
    print("  it grows in steps, and a bigger machine is cheaper than more")
    print("  machines. Find the step before you split the system.")


if __name__ == "__main__":
    main()
```

```
== 1. traffic ==
  employees                       5,000
  daily active                    1,500
  questions per day               6,000

  questions in the peak hour      1,200
  sustained rate in that hour     0.33 requests/second
  instantaneous peak              2.67 requests/second
  concurrent users to design for  500

  Two numbers, and they are different things.
  500 people may be online while only
  2.67 requests per second arrive.
  Sizing a server on concurrency alone over-provisions it.

== 2. documents ==
  uploads per day                 200
  average size                    2 MB (max 50 MB)
  storage per day                 0.39 GB
  storage per year                143 GB
  storage per year, originals x3  428 GB
  (original file, extracted text and any previews)

== 3. vectors ==
  tokens per document             10,000
  chunks per document             15
  chunks per day                  3,000
  chunks per year                 1,095,000
  bytes per vector                6,144 (1536 dims x 4 bytes)
  raw vectors per year            6.3 GB
  with an HNSW index, budget 2x   12.5 GB

  A million vectors is a few gigabytes and a normal PostgreSQL
  box. A dedicated vector database is a separate system to run,
  secure, back up and watch - so it needs a reason.

== 4. processing ==
  budget per document             2 minutes
  processing minutes per day      400
  hours of processing per day     6.7
  documents in the peak hour      40
  processing minutes in that hour 80 (only 60 available)
  workers needed just for the peak 1.3
  workers with 2x headroom        3

  This is the number that justifies a queue and a worker pool.
  A request that takes 2 minutes must not be an HTTP request.

== 5. cost ==
  questions per month             180,000
  input tokens per month          780,000,000
  output tokens per month         55,800,000
  embedding tokens per month      72,000,000

  answers                         $140.40
  summaries                       $10.08
  embeddings                      $1.44
  model spend per month           $151.92

  At this scale the model is not the expensive part. The fixed cost
  of running the platform - databases, workers, a queue, monitoring -
  is. That is the argument against splitting this into services.

== 6. the same platform at 10x and 100x ==
    1x  model spend      $151.92   vectors      6.3 GB   uploads/day 200
   10x  model spend    $1,519.20   vectors     62.7 GB   uploads/day 2,000
  100x  model spend   $15,192.00   vectors    626.6 GB   uploads/day 20,000

  The model cost grows linearly. The infrastructure cost does not -
  it grows in steps, and a bigger machine is cheaper than more
  machines. Find the step before you split the system.
```

**What to notice.** Change `DAILY_ACTIVE_RATE` from 0.30 to 0.60 and re-run
it. Everything moves: the peak rate doubles, the model cost doubles, and the
question "is this still one application?" gets a different answer. That is
the point of writing the assumptions at the top of the file instead of
quoting the numbers from memory.

---

## 3. A weighted decision matrix

**The idea:** the CTO wants microservices. The script does not argue with the
CTO - it scores three options against today's assumptions, then re-scores
them against the assumptions we expect in eighteen months. The winner
changes, and that is the lesson.

```bash
uv run python course/22_architecture/02_decision_matrix.py
```

```python
"""A weighted decision matrix, and what happens when the assumptions change.

    uv run python course/22_architecture/02_decision_matrix.py

The CTO wants microservices. The script does not argue with the CTO - it
scores three options against today's assumptions, then re-scores them
against the assumptions we expect in eighteen months.

The point of the second score is that the answer changes. A decision that
cannot be re-derived is a decision nobody can defend.
"""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class Criterion:
    name: str
    weight: float
    what_it_means: str


# --- the criteria -----------------------------------------------------------

TODAY: list[Criterion] = [
    Criterion("Time to first release", 0.15, "How soon can the team ship something users can use?"),
    Criterion("Independent deployment", 0.20, "Can one part ship without shipping everything?"),
    Criterion("Independent scaling", 0.15, "Can the slow part get more machines without the rest?"),
    Criterion("Operational simplicity", 0.20, "How much do we have to run, watch and patch?"),
    Criterion("Transactional simplicity", 0.10, "How easy is a write that touches several things?"),
    Criterion("Failure isolation", 0.10, "What breaks when one part breaks?"),
    Criterion("Cost at this scale", 0.10, "What does the fixed infrastructure bill look like?"),
]

# The same criteria, re-weighted for the organisation we expect in eighteen
# months: three teams, forty engineers, and a deployment queue that is now
# the thing everyone complains about.
IN_EIGHTEEN_MONTHS: list[Criterion] = [
    Criterion("Time to first release", 0.05, "Less important once there are three teams."),
    Criterion("Independent deployment", 0.30, "The deployment queue is now the bottleneck."),
    Criterion("Independent scaling", 0.20, "The ingestion path and the query path have different profiles."),
    Criterion("Operational simplicity", 0.10, "The platform team can absorb the extra moving parts."),
    Criterion("Transactional simplicity", 0.05, "Cross-service transactions are already a known cost."),
    Criterion("Failure isolation", 0.20, "One crashing service must not take the platform down."),
    Criterion("Cost at this scale", 0.10, "Still a real constraint, but not the deciding one."),
]

# --- the options ------------------------------------------------------------
# Scores are 1 (poor) to 5 (excellent). A score is a judgement, and every
# judgement here is arguable - which is exactly why they belong in a
# document rather than in someone's head.

SCORES: dict[str, dict[str, int]] = {
    "Monolith": {
        "Time to first release": 5,
        "Independent deployment": 1,
        "Independent scaling": 1,
        "Operational simplicity": 5,
        "Transactional simplicity": 5,
        "Failure isolation": 2,
        "Cost at this scale": 5,
    },
    "Modular monolith + workers": {
        "Time to first release": 3,
        "Independent deployment": 3,
        "Independent scaling": 3,
        "Operational simplicity": 4,
        "Transactional simplicity": 4,
        "Failure isolation": 3,
        "Cost at this scale": 4,
    },
    "Microservices": {
        "Time to first release": 1,
        "Independent deployment": 5,
        "Independent scaling": 5,
        "Operational simplicity": 1,
        "Transactional simplicity": 1,
        "Failure isolation": 5,
        "Cost at this scale": 1,
    },
}


def score_options(criteria: list[Criterion]) -> dict[str, float]:
    """Weighted total for every option against the given criteria."""
    totals: dict[str, float] = {}
    for option, option_scores in SCORES.items():
        total = 0.0
        for criterion in criteria:
            score = option_scores[criterion.name]
            total += score * criterion.weight
        totals[option] = total
    return totals


SHORT_NAMES = {
    "Monolith": "Monolith",
    "Modular monolith + workers": "Modular+workers",
    "Microservices": "Microservices",
}


def print_table(criteria: list[Criterion], totals: dict[str, float]) -> None:
    """Print the weighted matrix and the ranking."""
    header = f"  {'criterion':<30}{'weight':>7}" + "".join(f"{SHORT_NAMES[name]:>16}" for name in SCORES)
    print(header)
    for criterion in criteria:
        row = f"  {criterion.name:<30}{criterion.weight:>7.2f}"
        for option in SCORES:
            score = SCORES[option][criterion.name]
            row += f"{score:>16}"
        print(row)
    print("  " + "-" * (37 + 16 * len(SCORES)))
    row = f"  {'weighted total':<30}{'':>7}"
    for option in SCORES:
        row += f"{totals[option]:>16.2f}"
    print(row)
    print()
    ranking = sorted(totals.items(), key=lambda pair: pair[1], reverse=True)
    for position, (option, total) in enumerate(ranking, start=1):
        print(f"  {position}. {option:<28} {total:.2f}")
    return None


def main() -> None:
    # --- 1. the criteria -----------------------------------------------------
    print("== 1. what we are scoring against ==")
    print("  Today: one team of six engineers, one product, requirements")
    print("  that change every sprint, and a platform that has to stay up.")
    print()
    for criterion in TODAY:
        print(f"  {criterion.weight:>5.2f}  {criterion.name}")
        print(f"         {criterion.what_it_means}")
    print()

    # --- 2. the score -------------------------------------------------------
    print("== 2. the score today ==")
    totals = score_options(TODAY)
    print_table(TODAY, totals)

    # --- 3. what the score means --------------------------------------------
    print("\n== 3. what the score says ==")
    winner = max(totals, key=totals.get)
    runner_up = sorted(totals.values(), reverse=True)[1]
    print(f"  {winner} wins, by {totals[winner] - runner_up:.2f} points.")
    print()
    print("  Not microservices. And not a plain monolith either - the modular")
    print("  monolith is the same process and the same deployment, but the")
    print("  code is split into modules that may not import each other.")
    print()
    print("  The distance between first and second is small. That means the")
    print("  decision is sensitive to the weights, so the weights have to be")
    print("  written down and argued about - not assumed.")

    # --- 4. the same question later -----------------------------------------
    print("\n== 4. the same question in eighteen months ==")
    print("  Three teams, forty engineers, and a deployment queue that is now")
    print("  the thing everyone complains about.")
    print()
    later_totals = score_options(IN_EIGHTEEN_MONTHS)
    print_table(IN_EIGHTEEN_MONTHS, later_totals)

    later_winner = max(later_totals, key=later_totals.get)
    print()
    print(f"  The winner is now {later_winner}.")
    if later_winner != winner:
        print(f"  It was {winner} before. Same criteria, different weights.")
    print()
    print("  The architecture that wins in eighteen months is not the one that")
    print("  ships in four weeks. It is the one that can be split into")
    print("  modules now, so that splitting it later is a deployment change")
    print("  and not a rewrite.")

    # --- 5. the rule --------------------------------------------------------
    print("\n== 5. the rule ==")
    print("  Do not argue with the CTO about microservices. Argue about the")
    print("  criteria, show the score, and ask which weights are wrong.")
    print("  If the answer is 'independent deployment, weight 0.30', then")
    print("  microservices is right - and you have earned the decision instead")
    print("  of been handed it.")


if __name__ == "__main__":
    main()
```

```
== 1. what we are scoring against ==
  Today: one team of six engineers, one product, requirements
  that change every sprint, and a platform that has to stay up.

   0.15  Time to first release
         How soon can the team ship something users can use?
   0.20  Independent deployment
         Can one part ship without shipping everything?
   0.15  Independent scaling
         Can the slow part get more machines without the rest?
   0.20  Operational simplicity
         How much do we have to run, watch and patch?
   0.10  Transactional simplicity
         How easy is a write that touches several things?
   0.10  Failure isolation
         What breaks when one part breaks?
   0.10  Cost at this scale
         What does the fixed infrastructure bill look like?

== 2. the score today ==
  criterion                      weight        Monolith Modular+workers   Microservices
  Time to first release            0.15               5               3               1
  Independent deployment           0.20               1               3               5
  Independent scaling              0.15               1               3               5
  Operational simplicity           0.20               5               4               1
  Transactional simplicity         0.10               5               4               1
  Failure isolation                0.10               2               3               5
  Cost at this scale               0.10               5               4               1
  -------------------------------------------------------------------------------------
  weighted total                                   3.30            3.40            2.80

  1. Modular monolith + workers   3.40
  2. Monolith                     3.30
  3. Microservices                2.80

== 3. what the score says ==
  Modular monolith + workers wins, by 0.10 points.

  Not microservices. And not a plain monolith either - the modular
  monolith is the same process and the same deployment, but the
  code is split into modules that may not import each other.

  The distance between first and second is small. That means the
  decision is sensitive to the weights, so the weights have to be
  written down and argued about - not assumed.

== 4. the same question in eighteen months ==
  Three teams, forty engineers, and a deployment queue that is now
  the thing everyone complains about.

  criterion                      weight        Monolith Modular+workers   Microservices
  Time to first release            0.05               5               3               1
  Independent deployment           0.30               1               3               5
  Independent scaling              0.20               1               3               5
  Operational simplicity           0.10               5               4               1
  Transactional simplicity         0.05               5               4               1
  Failure isolation                0.20               2               3               5
  Cost at this scale               0.10               5               4               1
  -------------------------------------------------------------------------------------
  weighted total                                   2.40            3.25            3.80

  1. Microservices                3.80
  2. Modular monolith + workers   3.25
  3. Monolith                     2.40

  The winner is now Microservices.
  It was Modular monolith + workers before. Same criteria, different weights.

  The architecture that wins in eighteen months is not the one that
  ships in four weeks. It is the one that can be split into
  modules now, so that splitting it later is a deployment change
  and not a rewrite.

== 5. the rule ==
  Do not argue with the CTO about microservices. Argue about the
  criteria, show the score, and ask which weights are wrong.
  If the answer is 'independent deployment, weight 0.30', then
  microservices is right - and you have earned the decision instead
  of been handed it.
```

**What to notice.** The margin today is 0.10 points - that is noise. The
honest reading of section 2 is *"the monolith and the modular monolith are
tied, and microservices loses"* - and the honest response to the CTO is to
go and find out what the weights should be. A decision that cannot be
re-derived is a decision nobody can defend.

---

## 4. Ports and dependency rules

**The idea:** hexagonal architecture is a claim that the core does not know
its adapters. The script makes the claim, checks it with `inspect.getsource`,
and then checks the import direction of a package layout - showing a layout
that passes and the same project after a deadline, which does not.

```bash
uv run python course/22_architecture/03_hexagonal.py
```

```python
"""Hexagonal architecture: the core does not know its adapters.

    uv run python course/22_architecture/03_hexagonal.py

Two ideas, one file each, and a check that runs both of them:

1. A port is a Protocol the domain owns. An adapter implements it. The use
   case never learns which one it got.
2. Dependencies point inward. The domain imports nothing; the application
   imports the domain; the infrastructure imports both.

The check at the end is the point of the whole pattern. "The core does not
know its adapters" is a claim you can verify in a test, instead of a habit
you hope somebody keeps.
"""

from __future__ import annotations

import inspect
from dataclasses import dataclass
from typing import Protocol


# --- 1. the port ------------------------------------------------------------
# The domain owns this interface. It is written in terms of what the
# business needs - "generate an answer" - not in terms of any provider.


class LLMProvider(Protocol):
    """A port: the capability the business needs from a language model."""

    async def generate(self, prompt: str) -> str:
        ...


# --- 2. the domain ----------------------------------------------------------


@dataclass(frozen=True)
class Question:
    text: str
    document_title: str


# --- 3. the use case --------------------------------------------------------
# It takes the port as a constructor argument. It has no idea which
# implementation it is talking to.


class AnswerQuestion:
    def __init__(self, provider: LLMProvider) -> None:
        self.provider = provider

    async def answer(self, question: Question) -> str:
        prompt = f"Answer using only this document: {question.document_title}\n{question.text}"
        return await self.provider.generate(prompt)


# --- 4. the adapters --------------------------------------------------------
# They live outside the core and know about the outside world. These two are
# stand-ins - they do not call anything, so the script runs offline.


class OpenAiAdapter:
    name = "openai"

    async def generate(self, prompt: str) -> str:
        return "[openai] an answer built from the retrieved chunks"


class OllamaAdapter:
    name = "ollama"

    async def generate(self, prompt: str) -> str:
        return "[ollama] an answer built from the retrieved chunks"


class BrokenAdapter:
    """An adapter that violates the port - it returns the wrong type."""

    name = "broken"

    async def generate(self, prompt: str) -> str:
        return 42  # type: ignore[return-value]


# --- 5. the composition root ------------------------------------------------
# The one place that knows about every adapter. This is where the choice is
# made, and it is the only place that changes when the provider changes.


def build_use_case(provider_name: str) -> AnswerQuestion:
    if provider_name == "openai":
        return AnswerQuestion(OpenAiAdapter())
    if provider_name == "ollama":
        return AnswerQuestion(OllamaAdapter())
    raise ValueError(f"unknown provider: {provider_name}")


# --- 6. the dependency rules ------------------------------------------------
# A layer may import itself and the layers inside it. Never the other way.

ALLOWED_IMPORTS = {
    "domain": {"domain"},
    "application": {"domain", "application"},
    "infrastructure": {"domain", "application", "infrastructure"},
}

LAYER_OF = {
    "domain": "domain",
    "application": "application",
    "infrastructure": "infrastructure",
}


@dataclass(frozen=True)
class Violation:
    importer: str
    imported: str
    rule: str


def layer_of(module_path: str) -> str:
    """The layer a module belongs to, taken from its package directory."""
    package = module_path.replace(".", "/").split("/")[0]
    return LAYER_OF[package]


def check_layout(layout: dict[str, list[str]]) -> list[Violation]:
    """Check a package layout for imports that point the wrong way."""
    violations: list[Violation] = []
    for importer, imports in layout.items():
        importer_layer = layer_of(importer)
        for imported in imports:
            imported_layer = layer_of(imported)
            if imported_layer not in ALLOWED_IMPORTS[importer_layer]:
                violations.append(
                    Violation(
                        importer=importer,
                        imported=imported,
                        rule=f"{importer_layer} may not import {imported_layer}",
                    )
                )
    return violations


# Two layouts. The first is what clean architecture looks like in a package
# tree. The second is what it looks like after a deadline.
GOOD_LAYOUT = {
    "domain/entities.py": [],
    "domain/ports.py": [],
    "application/answer_question.py": ["domain.entities", "domain.ports"],
    "infrastructure/openai_adapter.py": ["domain.ports"],
    "infrastructure/postgres_documents.py": ["domain.entities"],
}

BAD_LAYOUT = {
    "domain/entities.py": ["application.answer_question"],
    "application/answer_question.py": ["infrastructure.openai_adapter"],
    "infrastructure/openai_adapter.py": ["domain.ports"],
}


def main() -> None:
    # --- 1. the port and the adapters ----------------------------------------
    print("== 1. one use case, two adapters ==")
    question = Question(text="What is the leave policy?", document_title="HR Handbook")
    print(f"  question: {question.text}")
    print()
    for provider_name in ("openai", "ollama"):
        use_case = build_use_case(provider_name)
        answer = asyncio_run(use_case.answer(question))
        print(f"  {provider_name:<8} -> {answer}")
    print()
    print("  The use case is the same object in both runs. Only the adapter")
    print("  the composition root injected is different.")

    # --- 2. the check on the core -------------------------------------------
    print("\n== 2. does the core know its adapters? ==")
    core_source = inspect.getsource(AnswerQuestion)
    core_source += inspect.getsource(Question)
    forbidden = ["openai", "ollama", "httpx", "requests", "postgres", "boto3"]
    found = [name for name in forbidden if name in core_source.lower()]
    print("  scanning the core for provider names and SDKs...")
    if found:
        print(f"  FAILED  the core mentions: {', '.join(found)}")
        print("          the domain now depends on an infrastructure choice")
    else:
        print("  OK      the core mentions no provider and no SDK")
    print()
    print("  This is a test you can run in CI. It is the difference between")
    print("  'we keep our domain clean' and 'we keep our domain clean'.")

    # --- 3. the substitutability check --------------------------------------
    print("\n== 3. is the broken adapter substitutable? ==")
    broken = BrokenAdapter()
    answer = asyncio_run(broken.generate("hello"))
    print(f"  the broken adapter returned {answer!r}")
    print(f"  the port promises a str, so this is not a valid adapter")
    print("  A type checker (mypy) rejects this at commit time. A test that")
    print("  runs every adapter against the same contract rejects it at build")
    print("  time. Neither catches it at runtime, in production.")

    # --- 4. the dependency rules --------------------------------------------
    print("\n== 4. dependency direction ==")
    print("  allowed:")
    for layer, allowed in ALLOWED_IMPORTS.items():
        print(f"    {layer:<16} may import {', '.join(sorted(allowed))}")
    print()

    print("  a layout that follows the rules:")
    violations = check_layout(GOOD_LAYOUT)
    if violations:
        for violation in violations:
            print(f"    VIOLATION  {violation.importer} -> {violation.imported}")
    else:
        print("    OK, no violations")
    print()

    print("  the same project after a deadline:")
    violations = check_layout(BAD_LAYOUT)
    if violations:
        for violation in violations:
            print(f"    VIOLATION  {violation.importer} -> {violation.imported}")
            print(f"              {violation.rule}")
    print()
    print("  The second one still runs. It still passes its tests. Nothing")
    print("  breaks on the day the rule is broken - which is exactly why the")
    print("  rule has to be a check and not a convention.")

    # --- 5. the rule --------------------------------------------------------
    print("\n== 5. the rule ==")
    print("  Ports are owned by the core and implemented outside it.")
    print("  The core says what it needs; the adapters say how it is done.")
    print("  Check the direction in CI, so the answer never depends on")
    print("  how careful the last person to refactor was.")


def asyncio_run(coroutine):
    """Run one coroutine to completion. Avoids importing asyncio at the top."""
    import asyncio

    return asyncio.run(coroutine)


if __name__ == "__main__":
    main()
```

```
== 1. one use case, two adapters ==
  question: What is the leave policy?

  openai   -> [openai] an answer built from the retrieved chunks
  ollama   -> [ollama] an answer built from the retrieved chunks

  The use case is the same object in both runs. Only the adapter
  the composition root injected is different.

== 2. does the core know its adapters? ==
  scanning the core for provider names and SDKs...
  OK      the core mentions no provider and no SDK

  This is a test you can run in CI. It is the difference between
  'we keep our domain clean' and 'we keep our domain clean'.

== 3. is the broken adapter substitutable? ==
  the broken adapter returned 42
  the port promises a str, so this is not a valid adapter
  A type checker (mypy) rejects this at commit time. A test that
  runs every adapter against the same contract rejects it at build
  time. Neither catches it at runtime, in production.

== 4. dependency direction ==
  allowed:
    domain           may import domain
    application      may import application, domain
    infrastructure   may import application, domain, infrastructure

  a layout that follows the rules:
    OK, no violations

  the same project after a deadline:
    VIOLATION  domain/entities.py -> application.answer_question
              domain may not import application
    VIOLATION  application/answer_question.py -> infrastructure.openai_adapter
              application may not import infrastructure

  The second one still runs. It still passes its tests. Nothing
  breaks on the day the rule is broken - which is exactly why the
  rule has to be a check and not a convention.

== 5. the rule ==
  Ports are owned by the core and implemented outside it.
  The core says what it needs; the adapters say how it is done.
  Check the direction in CI, so the answer never depends on
  how careful the last person to refactor was.
```

**What to notice.** Section 4 is the argument for making architecture a
*check* rather than a convention. The broken layout in `BAD_LAYOUT` is not
broken code - it runs, it passes its tests, and nothing alerts anyone. The
only thing that catches it is a rule someone wrote down and automated. The
same idea applies to `import-linter` in a real project, and to the
`inspect.getsource` scan in section 2, which is a thirty-second version of
the same discipline.

---

## 5. What to take away

- **The lint in section 1 is a review technique, not a tool.** "Where is the
  number?" is the question to ask in every requirements review.
- **The arithmetic in section 2 is the argument.** 2.67 requests per second
  and $152 a month of tokens rule out microservices; 80 minutes of work in a
  60-minute peak hour justifies a worker pool.
- **The matrix in section 3 is how you answer a CTO.** Not "yes" or "no" -
  "here are the criteria, here is the score, which weights are wrong?".
- **The check in section 4 is how you keep an architecture.** A rule that is
  only written down is a rule that gets broken.

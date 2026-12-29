---
title: "LangGraph: Fault tolerance and retries"
description: Retry policies, error-state fallbacks, visible retry budgets, recursion limits and node caching for reliable LangGraph graphs
date: 2026-12-29
sidebar:
  order: 13
---

# LangGraph: Fault tolerance and retries

> **Audience:** Anyone moving a working LangGraph graph toward production and wanting failures to be handled on purpose instead of turning into hidden infinite loops.

Part of the [LangGraph course](/langgraph/00-course-map/). **Each lesson starts with a short focus snippet** that shows only the concept; the complete, runnable script is in the collapsible **Full runnable script** block in the same section — copy it into a new file, run it, and compare the output with the expected output shown above it.

Every retry mechanism is a loop with a budget. This lesson covers the tools LangGraph gives you to make that budget explicit: a declarative `RetryPolicy` on a node, routing a handled failure to a fallback with a conditional edge, writing the retry loop yourself when you need visibility, the recursion limit as a backstop rather than a plan, and optional node caching for deterministic work you do not need to repeat.

---

## Table of Contents

1. [Setup](#1-setup)
2. [Retrying a flaky node with RetryPolicy](#2-retrying-a-flaky-node-with-retrypolicy)
3. [Routing failures to a fallback](#3-routing-failures-to-a-fallback)
4. [A visible retry budget](#4-a-visible-retry-budget)
5. [The recursion limit is a backstop](#5-the-recursion-limit-is-a-backstop)
6. [Optional: cache deterministic nodes](#6-optional-cache-deterministic-nodes)
7. [What to take away](#7-what-to-take-away)

---

## 1. Setup

### Prerequisites

- Python 3.10 or newer
- [uv](https://docs.astral.sh/uv/) (or pip/venv — the imports are the same)
- **No API key or model endpoint is needed.** Every example on this page builds and runs a local LangGraph graph with mock data and simulated failures, with no model calls or network access.

### Install dependencies

```bash
uv init langgraph-retries-demo
cd langgraph-retries-demo
uv add langgraph
```

:::caution
These lessons need no `.env` file and no API key. If you extend an example to call a model or an external service, keep credentials in `.env` and never commit that file or paste a real key into code.
:::

:::note
The expected outputs below were captured from actual runs of the full scripts. Each full script has `assert` lines for deterministic verification. Focus snippets assume imports and helpers defined in the full script in the same section. Retry timing is disabled (`initial_interval=0`, `jitter=False`) in the scripts so runs are fast and deterministic; production retries normally use a non-zero interval with backoff and jitter.
:::

---

## 2. Retrying a flaky node with `RetryPolicy`

A flaky dependency fails once or twice and then succeeds. Instead of writing a retry loop inside the node, attach a `RetryPolicy` to the node with `add_node(...)` and let LangGraph repeat the call.

`01_retry_policy.py` — focus on attaching `RetryPolicy` to the flaky node (assumes `State`, `TransientError`, `calls`, `fail_times`, `builder` and the `RetryPolicy` import from the full script):

```python
class TransientError(Exception):
    pass

def flaky(state: State) -> dict:
    attempt = len(calls) + 1
    calls.append(attempt)
    if attempt <= fail_times:
        raise TransientError("temporary outage")
    return {"result": "fetched"}

builder.add_node("flaky", flaky, retry_policy=RetryPolicy(
    max_attempts=3, initial_interval=0, jitter=False, retry_on=TransientError))
```

Expected output (`uv run 01_retry_policy.py`, deterministic, no API key needed, full script below):

```text
attempt 1: fail
attempt 2: fail
attempt 3: ok
recovered: fetched attempts: 3
attempt 1: fail
attempt 2: fail
attempt 3: fail
gave up: TransientError attempts: 3
```

What to notice:

- **`max_attempts=3` means three total attempts, including the first one.** The recovered run prints attempts 1, 2 and 3; the second run fails all three times and stops. It does not mean "one try plus three retries".
- **`retry_on=TransientError` limits retries to the failures you expect to clear.** With the default `retry_on`, LangGraph's `default_retry_on` retries network/connection errors and most unclassified exceptions, but does not retry common programming errors such as `ValueError`, `TypeError`, `RuntimeError` or `LookupError`.
- **The timings are zeroed for the test, not for production.** The policy defaults are `initial_interval=0.5`, `backoff_factor=2.0`, `max_interval=128.0` and `jitter=True`; `initial_interval=0` with `jitter=False` makes this script finish immediately and print deterministic attempts.
- **Retrying happens around the node call, not the graph.** The routing logic and state update see one successful result; the node itself runs three times. That means the node must be safe to repeat - repeated writes, charges or side effects need an idempotency key or a different design.
- **When the budget is exhausted, the last exception is raised.** The script catches `TransientError` to print how many attempts were made. A caller can log it, fail the run, or route to a fallback as shown next.

<details>
<summary>Full runnable script: <code>01_retry_policy.py</code></summary>

```python
from typing import TypedDict

from langgraph.graph import END, START, StateGraph
from langgraph.types import RetryPolicy


class TransientError(Exception):
    pass


class State(TypedDict):
    result: str


def make_flaky(fail_times: int, calls: list[int]):
    def flaky(state: State) -> dict:
        attempt = len(calls) + 1
        calls.append(attempt)
        print(f"attempt {attempt}: {'fail' if attempt <= fail_times else 'ok'}")
        if attempt <= fail_times:
            raise TransientError("temporary outage")
        return {"result": "fetched"}

    return flaky


def build(fail_times: int):
    calls: list[int] = []
    builder = StateGraph(State)
    builder.add_node(
        "flaky",
        make_flaky(fail_times, calls),
        retry_policy=RetryPolicy(
            max_attempts=3,
            initial_interval=0,
            jitter=False,
            retry_on=TransientError,
        ),
    )
    builder.add_edge(START, "flaky")
    builder.add_edge("flaky", END)
    return builder.compile(), calls


graph, calls = build(fail_times=2)
result = graph.invoke({"result": ""})
print("recovered:", result["result"], "attempts:", len(calls))
assert result["result"] == "fetched" and len(calls) == 3

graph, calls = build(fail_times=5)
try:
    graph.invoke({"result": ""})
    raise AssertionError("expected failure")
except TransientError as exc:
    print("gave up:", type(exc).__name__, "attempts:", len(calls))
assert len(calls) == 3  # max_attempts includes the first try
```

</details>

---

## 3. Routing failures to a fallback

Some failures are permanent - a missing record, an unavailable data source, a rejected input. Retrying them forever wastes time. Catch the expected failure, write it into the state, and let a routing function send the graph to a fallback node.

`02_fallback_route.py` — focus on turning the failure into state and routing on it (assumes `State`, `DATA`, `fallback`, `builder`, `END` and the imports from the full script):

```python
def fetch(state: State) -> dict:
    try:
        if state["query"] not in DATA:
            raise LookupError(f"no data for {state['query']}")
        return {"result": DATA[state["query"]], "error": ""}
    except LookupError as exc:
        return {"error": str(exc)}

def route(state: State) -> str:
    return "fallback" if state["error"] else "done"

builder.add_conditional_edges("fetch", route, {"fallback": "fallback", "done": END})
```

Expected output (`uv run 02_fallback_route.py`, deterministic, no API key needed, full script below):

```text
ok: France | error: ''
failed: fallback for missing | error: 'no data for missing'
```

What to notice:

- **`fetch` handles the expected failure instead of letting it escape.** On a miss it returns `{"error": "no data for missing"}`; on success it returns the value and clears `error` to `""`. The graph keeps running in both cases.
- **`route` reads the error key and returns a route name.** The path map sends `"fallback"` to the fallback node and `"done"` straight to `END`. The failure path still ends normally, with a useful message instead of an exception traceback.
- **`error` is `NotRequired` because the initial invoke does not supply it.** `fetch` writes it before `route` reads it, and the annotation describes the shape of the input state honestly.
- **This is graph-level fallback, not retrying.** `RetryPolicy` repeats the same failing node up to its budget and re-raises if the budget runs out; a fallback route handles a failure the node has already converted into state and runs a different node. Use retries for transient failures and fallbacks for permanent ones - or combine them by handling the failure inside the node after its own retry budget.

  | | `RetryPolicy` on a node | Error state + conditional fallback |
  | --- | --- | --- |
  | Scope | Wraps one node's execution | Chooses the next graph node |
  | Trigger | Exception matching `retry_on` | State key checked by a routing function |
  | Recovery | Repeats the same node up to `max_attempts` | Runs a different node or ends gracefully |
  | When it fits | Temporary outage likely to clear | Permanent failure or alternate path needed |
  | When exhausted | Raises the last exception | Path ends normally at `END` |

<details>
<summary>Full runnable script: <code>02_fallback_route.py</code></summary>

```python
from typing import NotRequired, TypedDict

from langgraph.graph import END, START, StateGraph

DATA = {"paris": "France", "tokyo": "Japan"}


class State(TypedDict):
    query: str
    result: str
    error: NotRequired[str]


def fetch(state: State) -> dict:
    try:
        if state["query"] not in DATA:
            raise LookupError(f"no data for {state['query']}")
        return {"result": DATA[state["query"]], "error": ""}
    except LookupError as exc:
        return {"error": str(exc)}


def fallback(state: State) -> dict:
    return {"result": f"fallback for {state['query']}"}


def route(state: State) -> str:
    return "fallback" if state["error"] else "done"


builder = StateGraph(State)
builder.add_node("fetch", fetch)
builder.add_node("fallback", fallback)
builder.add_edge(START, "fetch")
builder.add_conditional_edges("fetch", route, {"fallback": "fallback", "done": END})
builder.add_edge("fallback", END)
graph = builder.compile()

ok = graph.invoke({"query": "paris", "result": ""})
print("ok:", ok["result"], "| error:", repr(ok["error"]))
assert ok["result"] == "France" and ok["error"] == ""

failed = graph.invoke({"query": "missing", "result": ""})
print("failed:", failed["result"], "| error:", repr(failed["error"]))
assert failed["result"] == "fallback for missing"
assert failed["error"] == "no data for missing"
```

</details>

---

## 4. A visible retry budget

Sometimes you want the retry loop in your own code: to inspect each failure, to retry a sequence of calls, or to return the attempt count and last error to the caller. Write the budget down explicitly.

`03_retry_budget.py` — focus on the bounded loop and its return value (assumes `MAX_ATTEMPTS`, and the prints from the full script are omitted here):

```python
MAX_ATTEMPTS = 3

def fetch_with_retry(query: str, fail_times: int) -> tuple[str | None, int, str]:
    """Try up to MAX_ATTEMPTS times; return (value, attempts, error)."""
    last_error = ""
    for attempt in range(1, MAX_ATTEMPTS + 1):
        if attempt <= fail_times:
            last_error = f"timeout on attempt {attempt}"
            continue
        return f"value for {query}", attempt, ""
    return None, MAX_ATTEMPTS, last_error
```

Expected output (`uv run 03_retry_budget.py`, deterministic, no API key needed, full script below):

```text
attempt 1: timeout on attempt 1
attempt 2: timeout on attempt 2
attempt 3: ok
recovered: value for report attempts: 3 error: ''
attempt 1: timeout on attempt 1
attempt 2: timeout on attempt 2
attempt 3: timeout on attempt 3
gave up: None attempts: 3 error: 'timeout on attempt 3'
```

What to notice:

- **`range(1, MAX_ATTEMPTS + 1)` is the budget.** The loop can execute at most three times; there is no `while True` and no unbounded retry. On persistent failure it returns `None`, the number of attempts used, and the last error.
- **The attempt count is visible to the caller.** Returning `(value, attempts, error)` lets you decide whether to use a fallback, report degraded service, or surface the failure - rather than hiding retries inside the function.
- **This is what `RetryPolicy` does for you, without the loop.** The manual version makes each attempt available to your code; `RetryPolicy` moves the same budget into the node declaration and adds interval, exponential backoff, jitter and exception filtering.

  | | Manual retry loop | `RetryPolicy` on a node |
  | --- | --- | --- |
  | Budget | `range(1, MAX_ATTEMPTS + 1)` | `max_attempts` (includes first try) |
  | Backoff/jitter | You implement it | Built in: `initial_interval`, `backoff_factor`, `max_interval`, `jitter` |
  | Which errors retry | Your `if`/`except` | `retry_on` |
  | Visibility | Every attempt in your code | Node retries; log/trace to observe |
  | Best for | Multi-call operations or custom handling | A single graph node with transient failures |

- **The script is backoff-free only to stay deterministic offline.** In production, sleeping between attempts with exponential backoff and jitter avoids hammering a struggling dependency; `RetryPolicy` already does that by default. Do not retry non-idempotent side effects blindly.

<details>
<summary>Full runnable script: <code>03_retry_budget.py</code></summary>

```python
MAX_ATTEMPTS = 3


def fetch_with_retry(query: str, fail_times: int) -> tuple[str | None, int, str]:
    """Try up to MAX_ATTEMPTS times; return (value, attempts, error)."""
    last_error = ""
    for attempt in range(1, MAX_ATTEMPTS + 1):
        if attempt <= fail_times:
            last_error = f"timeout on attempt {attempt}"
            print(f"attempt {attempt}: {last_error}")
            continue
        print(f"attempt {attempt}: ok")
        return f"value for {query}", attempt, ""
    return None, MAX_ATTEMPTS, last_error


value, attempts, error = fetch_with_retry("report", fail_times=2)
print("recovered:", value, "attempts:", attempts, "error:", repr(error))
assert value == "value for report" and attempts == 3 and error == ""

value, attempts, error = fetch_with_retry("report", fail_times=5)
print("gave up:", value, "attempts:", attempts, "error:", repr(error))
assert value is None and attempts == MAX_ATTEMPTS
assert error == "timeout on attempt 3"
```

</details>

---

## 5. The recursion limit is a backstop

A graph loop with no exit condition does not run forever: LangGraph stops it at the recursion limit and raises `GraphRecursionError`. That limit is a safety net, not a retry plan.

`04_recursion_limit.py` — focus on the unconditional loop edge and catching `GraphRecursionError` (assumes `State`, `tick`, `keep_going`, `calls`, `builder` and `START` from the full script):

```python
class State(TypedDict):
    steps: int

def tick(state: State) -> dict:
    step = state.get("steps", 0) + 1
    calls.append(step)
    return {"steps": step}

def keep_going(state: State) -> str:
    return "again"

builder.add_conditional_edges("tick", keep_going, {"again": "tick"})
```

Expected output (`uv run 04_recursion_limit.py`, deterministic, no API key needed, full script below):

```text
caught: GraphRecursionError
message: Recursion limit of 5 reached without hitting a stop condition. You can increase the limit by setting the `recursion_limit` config key.
tick calls: 5
```

What to notice:

- **The graph loops because `keep_going` always returns `"again"`.** Nothing in the state can end the loop. With `config={"recursion_limit": 5}`, `tick` ran 5 times and then LangGraph raised `GraphRecursionError` instead of looping forever.
- **Catch the error to fail gracefully, not to keep retrying.** Here the handler prints the first line of the exception message and the tick count. In an application you might log it, mark the run as failed, or return a controlled error to the caller - but you still need to fix the loop.
- **Raising `recursion_limit` does not fix anything.** It only lets a broken loop run longer and cost more. Give every loop a state-based exit condition, like the counter pattern in [loops and control flow](/langgraph/20-loops-and-control-flow/).
- **The full error message has extra troubleshooting lines.** The script asserts only the first line, which is the stable summary (`Recursion limit of 5 reached without hitting a stop condition...`).
- **This is separate from retrying a failing node.** `RetryPolicy` bounds repeated exceptions inside one node; `recursion_limit` bounds the number of graph steps a loop may take. You need explicit budgets for both.

<details>
<summary>Full runnable script: <code>04_recursion_limit.py</code></summary>

```python
from typing import TypedDict

from langgraph.errors import GraphRecursionError
from langgraph.graph import START, StateGraph


class State(TypedDict):
    steps: int


calls: list[int] = []


def tick(state: State) -> dict:
    step = state.get("steps", 0) + 1
    calls.append(step)
    return {"steps": step}


def keep_going(state: State) -> str:
    return "again"


builder = StateGraph(State)
builder.add_node("tick", tick)
builder.add_edge(START, "tick")
builder.add_conditional_edges("tick", keep_going, {"again": "tick"})
graph = builder.compile()

try:
    graph.invoke({"steps": 0}, config={"recursion_limit": 5})
    raise AssertionError("expected GraphRecursionError")
except GraphRecursionError as exc:
    message = str(exc).splitlines()[0]
    print("caught:", type(exc).__name__)
    print("message:", message)
    print("tick calls:", len(calls))
assert message == (
    "Recursion limit of 5 reached without hitting a stop condition. "
    "You can increase the limit by setting the `recursion_limit` config key."
)
assert len(calls) == 5
```

</details>

---

## 6. Optional: cache deterministic nodes

If a node is deterministic and expensive, and the same input occurs more than once, LangGraph can serve the second call from a cache instead of running the node again.

`05_cache_policy.py` — focus on attaching `CachePolicy` to the node and passing the cache to `compile` (assumes `expensive_lookup`, `builder`, `START`, `END`, `CachePolicy` and `InMemoryCache` from the full script):

```python
builder.add_node(
    "lookup",
    expensive_lookup,
    cache_policy=CachePolicy(ttl=60),
)
builder.add_edge(START, "lookup")
builder.add_edge("lookup", END)
graph = builder.compile(cache=InMemoryCache())
```

Expected output (`uv run 05_cache_policy.py`, deterministic, no API key needed, full script below):

```text
results: result for paris | result for paris | result for tokyo
node calls: ['paris', 'tokyo']
```

What to notice:

- **The second `paris` invocation did not run the node.** `calls` contains only `['paris', 'tokyo']`. The first `paris` call executed `expensive_lookup`, the second was served from the node cache, and `tokyo` was a new key so it executed.
- **The cache has two pieces.** `cache_policy=CachePolicy(ttl=60)` marks the node as cacheable with a 60-second time to live, and `compile(cache=InMemoryCache())` supplies the cache backend. The default key function derives the key from the node's input, which here is the query.
- **`InMemoryCache` is per process and not durable.** It disappears when the Python process exits and is not shared across workers. For durable state and resumable runs, use a checkpointer as covered in [memory](/langgraph/23-memory/).
- **Only cache nodes that are deterministic and safe to skip.** A cached node with side effects (writes, charges, external calls that must happen every time) will skip those effects on a hit. And a cache hit is not a retry: it avoids repeating work, it does not recover a failed call.

<details>
<summary>Full runnable script: <code>05_cache_policy.py</code></summary>

```python
from typing import TypedDict

from langgraph.cache.memory import InMemoryCache
from langgraph.graph import END, START, StateGraph
from langgraph.types import CachePolicy


class State(TypedDict):
    query: str
    result: str


calls: list[str] = []


def expensive_lookup(state: State) -> dict:
    calls.append(state["query"])
    return {"result": f"result for {state['query']}"}


builder = StateGraph(State)
builder.add_node(
    "lookup",
    expensive_lookup,
    cache_policy=CachePolicy(ttl=60),
)
builder.add_edge(START, "lookup")
builder.add_edge("lookup", END)
graph = builder.compile(cache=InMemoryCache())

first = graph.invoke({"query": "paris", "result": ""})
second = graph.invoke({"query": "paris", "result": ""})
third = graph.invoke({"query": "tokyo", "result": ""})
print("results:", first["result"], "|", second["result"], "|", third["result"])
print("node calls:", calls)
assert first["result"] == second["result"] == "result for paris"
assert third["result"] == "result for tokyo"
assert calls == ["paris", "tokyo"]  # second paris call was served from cache
```

</details>

---

## 7. What to take away

- **`RetryPolicy` is a declarative per-node budget.** `max_attempts` includes the first attempt; `initial_interval`, `backoff_factor`, `max_interval`, `jitter` and `retry_on` control timing and which exceptions retry.
- **Default retries target transient failures, not programming bugs.** Connection/network errors retry; `ValueError`, `TypeError`, `RuntimeError` and similar do not unless you configure `retry_on`.
- **Only retry nodes that are safe to repeat.** Retries rerun the node body; side effects need idempotency.
- **Exhausted retries raise the last exception.** Catch it to log or fail deliberately; use an error state plus conditional edge for permanent failures and fallback paths.
- **When you need per-attempt visibility or control, write the loop yourself.** Bound it with `range(1, MAX_ATTEMPTS + 1)` and return the attempt count and last error.
- **`recursion_limit` is a backstop, not a retry plan.** Catch `GraphRecursionError` for graceful reporting, then give loops a state-based exit condition.
- **Caching avoids repeated deterministic work.** `CachePolicy` plus `compile(cache=InMemoryCache())` skips duplicate node calls in one process; it is neither durable memory nor a retry mechanism.
- **Use logging and streaming to observe failures and retries.** For loops and exit conditions see [loops and control flow](/langgraph/20-loops-and-control-flow/); for durable checkpoints see [memory](/langgraph/23-memory/); for observing graph progress see [streaming](/langgraph/24-streaming/).

---
title: MCP Code Mode
description: How Code Mode replaces hundreds of MCP tool schemas with a single execute(code) interface the model writes against.
date: 2026-11-29
---

# MCP Code Mode: Orchestration as Code

> **Audience:** You have wired up an MCP server and called a tool by hand. You
> want to understand what changes when the model writes the orchestration code
> instead of choosing tools one at a time.

Connect three MCP servers — GitHub with 30 tools, Jira with 25, Slack with 20 —
and a traditional agent hands the model a catalog of **75 tool schemas**. Every
schema occupies context before the task even begins, and every result flows back
through the model's context window on the way to an answer.

**Code Mode changes the interface, not the tools.** Instead of 75 callable
functions, the agent exposes one: `execute(code)`. The model writes a small
JavaScript program that invokes those same tools, processes their results
locally, and returns only what matters.

This is a significant evolution in how coding agents interact with MCP servers.
Instead of exposing dozens or hundreds of MCP tools directly to the model, the
agent exposes a single execution interface and lets the model write code to
orchestrate those tools.

OpenCode is one of the prominent implementations of this approach, and its newer
versions use Code Mode by default for MCP servers.

---

## Table of Contents

1. [The Traditional MCP Approach](#1-the-traditional-mcp-approach)
2. [What Code Mode Changes](#2-what-code-mode-changes)
3. [Why It Works: The LLM Writes the Orchestration](#3-why-it-works-the-llm-writes-the-orchestration)
4. [The Benefits](#4-the-benefits)
5. [Code Mode, Tool Calling, and General Code Execution](#5-code-mode-tool-calling-and-general-code-execution)
6. [A Realistic Example: Kubernetes Troubleshooting Agent](#6-a-realistic-example-kubernetes-troubleshooting-agent)
7. [Trade-offs and Failure Modes](#7-trade-offs-and-failure-modes)
8. [The Architectural Shift](#8-the-architectural-shift)
9. [Evaluating Code Mode Against Traditional MCP](#9-evaluating-code-mode-against-traditional-mcp)
10. [Building Your Own Code Mode Layer](#10-building-your-own-code-mode-layer)

---

## 1. The Traditional MCP Approach

Suppose you connect three MCP servers:

- GitHub MCP — 30 tools
- Jira MCP — 25 tools
- Slack MCP — 20 tools

Traditionally, the model receives a tool catalog containing all these individual
tools.

```text
┌────────────────────────────────────────────┐
│              LLM / Agent                   │
│                                            │
│  Tool catalog exposed to model             │
│                                            │
│  GitHub: search issues, get PR, create     │
│          issue, list repos, ...            │
│  Jira:   search tickets, get ticket,       │
│          create ticket, update ticket, ...  │
│  Slack:  search messages, send message,    │
│          get channel, ...                  │
│                                            │
│  Model selects one tool → calls it →        │
│  receives result → reasons → calls next    │
└────────────────────────────────────────────┘
```

The model selects one tool, calls it, receives the result, reasons about the
result, and calls the next one.

### Example task

> Find the GitHub PR for issue ABC-123, check whether a corresponding Jira ticket
> exists, and post a summary in Slack.

The agent might do this:

1. Call GitHub `search_issues`.
2. Receive results and put them into context.
3. Call GitHub `get_pull_request`.
4. Receive PR details.
5. Call Jira `search_issues`.
6. Receive Jira results.
7. Reason about the results.
8. Call Slack `send_message`.

That is eight steps. Each one is a full **model → tool → model** round trip, and
each tool's output is pushed into the context window whether or not the model
needs all of it.

```mermaid
sequenceDiagram
    participant L as LLM
    participant G as GitHub MCP
    participant J as Jira MCP
    participant S as Slack MCP
    L->>G: search_issues
    G-->>L: 100 results → into context
    L->>G: get_pull_request
    G-->>L: PR details → into context
    L->>J: jira search_issues
    J-->>L: matches → into context
    L->>S: send_message
    S-->>L: ack → into context
    L->>L: final answer
```

Notice how many times the flow returns to the LLM. Every result is a detour
through the context window, and the model has to re-read the accumulated
context each time it decides what to do next.

This is the shape of essentially every tool-calling agent built so far, and for
a small number of tools it works fine. The problem is what happens as the tool
count grows.

---

## 2. What Code Mode Changes

Code Mode changes the interface presented to the LLM.

Instead of exposing every tool as a separate callable, the agent exposes an
execution environment where the model can write a small JavaScript program that
invokes MCP tools.

Here is the same task as a sequence diagram, for comparison with the one in
[section 1](#1-the-traditional-mcp-approach):

```mermaid
sequenceDiagram
    participant L as LLM
    participant R as Code Mode runtime
    participant G as GitHub MCP
    participant J as Jira MCP
    participant S as Slack MCP
    L->>R: execute(code)
    R->>G: search_issues
    G-->>R: results
    R->>J: jira search_issues
    J-->>R: results
    R->>S: send_message
    S-->>R: ack
    R-->>L: 20 filtered rows + summary
```

The LLM appears exactly twice — once to hand over the program, once to receive
the result. Everything in between happens inside the runtime, where filtering
and aggregation cost no tokens at all.

The generated program for the same task:

```javascript
const issues = await tools.github.search_issues({
  query: "ABC-123"
});

const pr = await tools.github.get_pull_request({
  number: issues[0].pr_number
});

const jira = await tools.jira.search_issues({
  query: "ABC-123"
});

await tools.slack.send_message({
  channel: "engineering",
  text: `PR: ${pr.title}\nJira: ${jira.length} matches`
});
```

The important difference is that the **LLM writes the orchestration code**. The
runtime executes that code, which can call MCP tools, process results,
conditionally invoke additional tools, and return a compact final result to the
model.

OpenCode's implementation uses a JavaScript execution environment and maps MCP
servers and their tools into callable functions in that environment.

Note what did **not** change:

- The MCP servers are the same servers, speaking the same protocol.
- The tools are the same tools, with the same schemas.
- The permissions are the same permissions — nested calls still go through the
  agent's own permission checks.

Only the shape of the surface the model talks to changed.

---

## 3. Why It Works: The LLM Writes the Orchestration

With traditional tool calling, the model itself orchestrates the workflow
step-by-step through repeated tool calls.

With Code Mode, it can generate an orchestration script.

### The traditional approach

```text
LLM
  │
  ├── Call tool A
  │     └── Return 100 records to LLM
  │
  ├── LLM examines records
  │
  ├── Call tool B for record 1
  │     └── Return result
  │
  ├── Call tool B for record 2
  │     └── Return result
  │
  ├── Call tool B for record 3
  │     └── Return result
  │
  └── LLM synthesizes everything
```

### The Code Mode approach

```text
LLM
  │
  └── Generate orchestration script
          │
          ├── Call tool A
          ├── Filter results locally
          ├── Loop over relevant records
          ├── Call tool B only where necessary
          ├── Aggregate results
          └── Return concise summary
                  │
                  ▼
                 LLM
```

The agent can perform **filtering, looping, conditional logic, aggregation, and
sequencing** inside the execution environment instead of making the model
participate in every intermediate step.

This is the crux. Software is simply better than an LLM at repeating operations,
filtering large datasets, performing deterministic transformations, aggregating
results, running independent operations concurrently, and executing conditional
workflows. The LLM is better at understanding intent, deciding *what workflow
should be performed*, and interpreting the final outcome.

Code Mode assigns each of those jobs to the party that is good at it.

---

## 4. The Benefits

### 4.1 Reduced context-window consumption

Imagine an MCP server exposes 100 tools, each with a fairly detailed schema.

In traditional MCP, the model may need to see a large tool catalog, potentially
consuming significant context before it even starts the task.

With Code Mode, the model can initially work with a smaller interface:

```text
execute(code)
search(query)
```

It can discover or search for the relevant tools as needed.

This is especially useful when you have many integrations — for example, GitHub,
Jira, Slack, databases, AWS, Kubernetes, observability platforms, and internal
company APIs.

The catalog no longer has to be *in* the context window. It can be *behind* it.

### 4.2 Fewer model round trips

Tool calls can be chained inside one generated script.

```javascript
const tickets = await tools.jira.search({
  query: "project = ABC AND status = Open"
});

const critical = tickets.filter(
  ticket => ticket.priority === "Critical"
);

const results = await Promise.all(
  critical.map(ticket =>
    tools.jira.get_issue({ id: ticket.id })
  )
);

return results.map(ticket => ({
  id: ticket.id,
  title: ticket.title,
  assignee: ticket.assignee
}));
```

Rather than making the LLM repeatedly call Jira tools and process each result,
the code handles the workflow.

Eight sequential model round trips collapse into roughly one: *write the
program*, *read the result*.

### 4.3 Filtering data before returning it to the LLM

This is probably one of the most important benefits.

Suppose a database tool returns 10,000 records.

**Without Code Mode:**

```text
Database MCP → 10,000 records → LLM context
```

**With Code Mode:**

```text
Database MCP → 10,000 records
                     │
              Generated code
                     │
          Filter / aggregate / transform
                     │
             20 relevant records
                     │
                     ▼
                    LLM
```

The model doesn't necessarily need to see the raw data. The execution environment
can process it and return only what is relevant.

This is where Code Mode stops being a latency optimisation and starts being a
**cost** optimisation. Ten thousand records do not have to be tokenised, billed,
or attended to.

### 4.4 Parallel tool calls

Code Mode makes it natural to use JavaScript concurrency:

```javascript
const [github, jira, slack] = await Promise.all([
  tools.github.search_issues({ query: "bug" }),
  tools.jira.search_issues({ query: "bugs" }),
  tools.slack.search_messages({ query: "production bug" })
]);

return {
  github_count: github.length,
  jira_count: jira.length,
  slack_count: slack.length
};
```

This can potentially reduce wall-clock latency compared with sequential execution
— assuming the underlying MCP tools support parallel requests safely.

That assumption matters. Parallelism is only safe for reads. Two concurrent
`send_message` calls to the same channel can interleave into an unreadable
thread, and the runtime is not in a position to know that — that is a property of
the tools, not of the code.

---

## 5. Code Mode, Tool Calling, and General Code Execution

Is Code Mode just "giving the agent Python or JavaScript"?

Not exactly. There are three distinct concepts:

| Concept | Purpose |
| --- | --- |
| **Tool calling** | LLM selects and invokes a tool |
| **Code Mode** | LLM writes code that orchestrates tools and processes results |
| **General code execution** | LLM runs arbitrary code for tasks such as calculations, scripts, file processing, etc. |

MCP Code Mode is specifically intended to make **tool orchestration
programmatic**.

The environment is usually restricted. For example, OpenCode's Code Mode runtime
does not simply give the generated script unrestricted filesystem access, imports,
or timers. The script accesses capabilities through the provided tool catalog,
while nested tool calls still have their own permission enforcement.

This distinction is worth being precise about, because it is the difference
between Code Mode and a general-purpose code execution sandbox. In Code Mode the
generated program is not a free agent with a shell — it is a program whose
vocabulary is the tool catalog, and whose capabilities are bounded by the
permissions already granted to those tools.

---

## 6. A Realistic Example: Kubernetes Troubleshooting Agent

This is particularly interesting for Kubernetes AI-agent experiments.

Suppose your agent has access to:

- Kubernetes MCP
- Prometheus MCP
- Grafana MCP
- Logs MCP

The user asks:

> Why is the application in the `practice` namespace experiencing errors?

### The traditional tool-calling workflow

```text
LLM
 ├── Get pods
 ├── Analyze pod output
 ├── Get deployments
 ├── Analyze deployment output
 ├── Get events
 ├── Analyze events
 ├── Query Prometheus
 ├── Analyze metrics
 ├── Search logs
 └── Form conclusion
```

The model repeatedly receives intermediate results and decides the next action.

If you are not yet fluent in the Kubernetes objects involved, the
[Pods](/kubernetes/04-pods/), [Deployments](/kubernetes/06-deployments/),
[Services](/kubernetes/07-services/) and [Ingress](/kubernetes/09-ingress/)
notes in this knowledge base cover exactly the surface this agent touches — and
they are built around a local kind lab you can run yourself.

### The Code Mode workflow

The model could generate a script conceptually similar to:

```javascript
const [pods, deployments, events] = await Promise.all([
  tools.kubernetes.get_pods({
    namespace: "practice"
  }),

  tools.kubernetes.get_deployments({
    namespace: "practice"
  }),

  tools.kubernetes.get_events({
    namespace: "practice"
  })
]);

const unhealthyPods = pods.filter(
  pod => pod.status !== "Running"
);

const problematicDeployments = deployments.filter(
  deployment =>
    deployment.ready_replicas !== deployment.desired_replicas
);

const relevantEvents = events.filter(
  event =>
    event.type === "Warning"
);

let metrics = null;

if (unhealthyPods.length > 0 ||
    problematicDeployments.length > 0) {

  metrics = await tools.prometheus.query({
    query: "..."
  });
}

return {
  unhealthyPods,
  problematicDeployments,
  warningEvents: relevantEvents,
  metrics
};
```

The agent can:

1. Collect multiple types of data concurrently.
2. Filter the data programmatically.
3. Decide whether further investigation is necessary.
4. Call additional tools conditionally.
5. Return a summarized result to the LLM.

That is a very natural architecture for a **Kubernetes diagnostic agent**.

Look closely at step 3. The Prometheus call is *conditional* — it only happens
if the pod or deployment filters turned up something. In the traditional
workflow, the model often queries metrics unconditionally because it cannot
express "only if", and because every extra call is just another round trip it
has to justify in prose. Here the condition is a plain `if` statement, evaluated
in the runtime, at zero model cost.

That is the real win. Not "fewer steps" — **decisions that do not need a model**.

---

## 7. Trade-offs and Failure Modes

It is not automatically better in every situation.

### Generated code can be wrong

The LLM may generate incorrect orchestration logic. In traditional tool calling,
a wrong call is a wrong call — visible, attributable, easy to spot. In Code Mode,
a wrong `filter` predicate can silently drop the one record that mattered, and
the agent returns a confident, plausible, wrong answer.

This failure mode is nastier because it is **invisible in the output**. A missing
row is not an error; it is an absence, and the model has no way to know it was
never fetched.

### Debugging becomes more complex

You're debugging the LLM's decisions *and* its generated program. There are two
layers of indirection now, and the logs need to capture both.

### Permission boundaries matter

Code execution must not bypass tool permissions or expose sensitive capabilities.
The sandbox is the security boundary, and it has to hold even when the generated
code is wrong.

### Side effects become easier to chain

One script could perform multiple operations, so authorization for write
operations is important. A single `execute` call that reads three things and
writes one thing is harder to review than three separate visible tool calls.

### Observability matters

You want logs of the generated code, MCP calls, parameters, results, errors and
execution duration. Without this, a Code Mode agent is a black box that is
*more* opaque than a traditional one, not less.

### Not all workflows need it

For a simple task like "get the status of ticket ABC-123", direct tool calling
may be simpler. Writing a program to call one tool is ceremony, and a
well-behaved single call has no orchestration problem to solve.

OpenCode's documentation emphasizes that Code Mode does not remove the
permissions of underlying tools; nested calls still follow their permission
rules.

---

## 8. The Architectural Shift

The interesting change is this:

### From tool-oriented agents to programmatic agents

**Earlier generation**

```text
LLM → Tool → LLM → Tool → LLM → Tool → LLM
```

**Newer approach**

```text
LLM → Generate orchestration program → Execute program against tools
     → Return results → LLM
```

Instead of the LLM being responsible for every individual step of orchestration,
it can **write a small program that performs the orchestration**.

That is a powerful shift because software is generally much better than an LLM
at:

- Repeating operations
- Filtering large datasets
- Performing deterministic transformations
- Aggregating results
- Running independent operations concurrently
- Executing conditional workflows

The LLM remains responsible for understanding intent, deciding *what workflow
should be performed*, writing the orchestration, and interpreting the final
outcome.

A useful way to think about it: the model stops being the *executor* and becomes
the *compiler*. It emits a program once, and that program does the tedious,
repetitive, deterministic work that would otherwise consume turn after turn of
the model's attention.

---

## 9. Evaluating Code Mode Against Traditional MCP

Given an interest in building custom agents, MCP servers, agent evaluation and
Kubernetes troubleshooting agents, it is worth paying close attention to this
architecture.

You could experiment with **three different MCP interaction models** and evaluate
them against identical tasks:

| Architecture | Tool interaction | Main characteristic |
| --- | --- | --- |
| Direct MCP | Individual tool calls | Simple, transparent |
| Tool orchestration | LLM repeatedly invokes tools | Flexible but many round trips |
| Code Mode | LLM writes a program to orchestrate tools | Programmatic orchestration and data processing |

You could benchmark them on the same 50–100 tasks.

Measure:

- Task success rate
- Number of LLM turns
- Number of tool calls
- Total latency
- Token consumption
- Cost
- Correctness of tool arguments
- Recovery from tool failures
- Security violations
- Unnecessary tool calls

**My recommendation:** learn the concept and build a small prototype yourself.
Don't just use OpenCode's implementation. Build a minimal Code Mode layer for
your own MCP-based agent — perhaps using JavaScript or Python as the
orchestration language — and compare it with traditional MCP tool calling.

That would be a very valuable agent architecture experiment and a strong
practical project for your AI-agent engineering skills.

---

## 10. Building Your Own Code Mode Layer

If you want to go further, this is how a minimal Code Mode layer is put
together.

### The three pieces

```text
┌──────────────────────────────────────────────────┐
│  1. TOOL CATALOG                                │
│     Flatten all MCP servers into one namespace   │
│     tools.<server>.<tool>(args)                  │
└───────────────────┬──────────────────────────────┘
                    │  descriptions, schemas
                    ▼
┌──────────────────────────────────────────────────┐
│  2. TOOL DISCOVERY                              │
│     search(query) → matching tool names          │
│     Lets the model find tools without them all   │
│     being in the context window                  │
└───────────────────┬──────────────────────────────┘
                    │  resolved tool list
                    ▼
┌──────────────────────────────────────────────────┐
│  3. SANDBOXED RUNTIME                           │
│     execute(code)                                │
│     No filesystem, no imports, no timers         │
│     Nested tool calls go through normal          │
│     permission checks                            │
└──────────────────────────────────────────────────┘
```

### The runtime loop

```javascript
async function execute(code) {
  const sandbox = createSandbox({
    // Only these are reachable from the generated program.
    tools: buildToolProxy(permissionChecker),
  });

  const result = await sandbox.run(code);
  return serialize(result);
}
```

The `buildToolProxy` is the security-critical piece: every call the generated
program makes must pass through the same permission gate that a direct tool call
would pass through. If the proxy short-circuits that check, Code Mode becomes a
privilege escalation path and nothing else about it matters.

### The discovery layer

If your catalog is large, give the model a `search(query)` function rather than
dumping every schema into context:

```javascript
async function search(query) {
  return catalog
    .filter(t => t.name.includes(query) ||
                 t.description.includes(query))
    .map(t => ({ name: t.name, description: t.description }));
}
```

The model searches, finds what it needs, and writes code against just those
tools. This is what makes the context savings in section 4.1 real rather than
theoretical.

### What to measure first

Before optimising anything, instrument the obvious counters: generated programs
per task, MCP calls per program, tokens per task, and — critically — **how often
a program returns a result the model then had to repair**. That last number is
the leading indicator of whether Code Mode is helping or quietly making your
agent wrong.

---

## Summary

Code Mode replaces a catalog of tool schemas with a single `execute(code)`
interface that the model writes against. The MCP servers, the tools, and the
permissions are unchanged; only the surface the model talks to is different.

The trade is straightforward: you give up one-step-at-a-time transparency and
easy attribution of a bad call, and you gain context savings, fewer round trips,
data filtering before it reaches the model, and natural parallelism. The model
stops orchestrating and starts *writing* — and code is a far better orchestrator
of repetitive, conditional, concurrent work than a language model is.

The architecture is worth understanding and worth prototyping yourself. Build the
smallest version that works, measure it against traditional MCP tool calling on
the same tasks, and let the numbers decide whether it belongs in your stack.

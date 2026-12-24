---
title: "Day 1: Solution Architecture Fundamentals"
description: How a business problem becomes an architecture decision - functional and non-functional requirements, monolith or microservices, hexagonal and clean architecture, SOLID, and architecture decision records
date: 2026-12-10
sidebar:
  order: 3
---

# Day 1: Solution Architecture Fundamentals

> **Audience:** A Python developer who can build a feature but has never had to defend why the system around it is shaped the way it is.
>
> **Time:** about eight hours. **Labs:** four scripts, included in [section 12](#12-labs) of this article.

Part of [the 20-Day Architecture Sprint](/system-design/00-course-map/).

Today is the day the question changes.

**A software developer asks:** "How do I implement this feature?"

**A solution architect asks:** "What is the best overall solution to this business problem, given cost, scalability, security, reliability and maintainability?"

Both questions are legitimate. Only one of them is asked in the interview.

---

## Table of Contents

1. [The question that changes](#1-the-question-that-changes)
2. [The architecture decision process](#2-the-architecture-decision-process)
3. [Functional and non-functional requirements](#3-functional-and-non-functional-requirements)
4. [Sizing: the numbers behind the diagram](#4-sizing-the-numbers-behind-the-diagram)
5. [Architectural styles](#5-architectural-styles)
6. [Inside the application: layered, hexagonal, clean](#6-inside-the-application-layered-hexagonal-clean)
7. [SOLID, applied](#7-solid-applied)
8. [Architecture decision records](#8-architecture-decision-records)
9. [The assignment](#9-the-assignment)
10. [The interview round](#10-the-interview-round)
11. [Self-assessment](#11-self-assessment)
12. [Labs](#12-labs)
13. [What to take away](#13-what-to-take-away)

---

## 1. The question that changes

A company approaches you with this requirement:

> We want to build an enterprise platform where employees can upload documents,
> search them, and ask questions using AI.

As a Python developer, the first four things in your head are FastAPI, LangGraph,
PostgreSQL and pgvector. They are not wrong. They are simply **answers to a
question nobody asked yet**, and they cost you the ability to have a different
answer later.

As an architect, the first four things in your head are:

| # | Question | Why it changes the architecture |
| --- | --- | --- |
| 1 | How many employees? | Sets the scale that decides monolith versus microservices |
| 2 | How many documents, and how large? | Decides object storage versus a database, and the queue design |
| 3 | What file types? | Decides the extraction pipeline, and whether OCR is in scope |
| 4 | How fast must an answer arrive? | Decides synchronous versus asynchronous, and the latency budget |
| 5 | Are the documents confidential? | Decides encryption, key management and audit |
| 6 | How is per-document access controlled? | Decides whether authorization lives in the query, the database, or the retrieval layer |
| 7 | What if the LLM provider is down? | Decides whether there is a fallback, a queue, or a degraded mode |
| 8 | What is the budget? | Decides managed services versus self-hosted, and whether the answer is "yes" at all |
| 9 | AWS, Azure or on-premises? | Decides the queue, the storage, the vector search and the deploy story |
| 10 | What does it cost if it is down for an hour? | Decides the availability target and the recovery design |

Notice that **not one of those questions has a technology in it.** That is the
shift. The technology is the last step of a process, not the first.

### The cost of skipping this

A plausible story, and it happens constantly: the team picks microservices
because it is what the new senior engineer wants to work on, splits the
ingestion path into three services with their own databases, and now every
search needs a fan-out join across three services with eventual consistency
and no transaction. The feature that took two weeks now takes two months, and
the bug that appears only when the notification service is late is not
reproducible.

None of that was caused by microservices being a bad idea. It was caused by
choosing an architecture before knowing what problem it was solving.

### What "thinking like an architect" actually means

It is not knowing more technologies. It is three specific habits:

1. **Interrogate the requirement before you design for it.** Most requirements
   are stated as a solution in disguise. "We need microservices" is a decision
   masquerading as a requirement, and your job is to find the requirement
   underneath it - usually *we need to deploy the ingestion path without
   waiting for the API release cycle*.
2. **Turn every requirement into something you can test.** If you cannot say
   how you would know it was met, it is not a requirement yet.
3. **Name the cost of your decision.** Every architecture choice buys something
   and pays for it. An answer without a trade-off is not an answer, it is a
   preference.

---

## 2. The architecture decision process

This is the spine of the day, and it is the spine of the interview.

```mermaid
flowchart LR
    BR["1. Business requirements"] --> TR["2. Technical requirements"]
    TR --> AD["3. Architecture design"]
    AD --> TS["4. Technology selection"]
    TS --> IV["5. Implementation and validation"]
    IV -. "feedback: what we learned" .-> BR
```

### 1. Business requirements

What problem are we solving, for whom, and what does success look like in the
business's language?

"Employees waste six hours a day finding documents" is a business requirement.
"Build a RAG pipeline" is not - it is a solution, and it is the architect's
job to produce it, not the stakeholder's.

### 2. Technical requirements

Functional and non-functional, both measurable. This is section 3.

### 3. Architecture design

Components, how data flows between them, the integrations, and the deployment
topology. This is where the styles in section 5 come in.

### 4. Technology selection

Python, FastAPI, PostgreSQL, pgvector, Kafka, AWS, Kubernetes. Chosen last,
and chosen against criteria you wrote down in step 2.

### 5. Implementation and validation

Deployment, testing, monitoring, and the optimisation loop. **Validation feeds
back into step 1** - which is why the diagram has an arrow back. An
architecture that has never been load-tested is a guess.

### The deliverable of each stage

| Stage | Produces |
| --- | --- |
| Business requirements | A problem statement, a list of users, and the cost of getting it wrong |
| Technical requirements | A requirements catalogue: FR-numbers and NFR-numbers, each testable |
| Architecture design | A component diagram, a data flow, a deployment view, and the ADRs behind the significant choices |
| Technology selection | A scored comparison against the criteria, with the rejected options written down |
| Implementation and validation | Dashboards with the NFRs on them, and the incident log that feeds the next iteration |

### Quality attribute scenarios

The most senior thing you can do with a non-functional requirement is write it
as a **scenario** - six parts, each of which must be filled in:

| Part | Example |
| --- | --- |
| **Stimulus** | A user uploads a 40 MB PDF |
| **Environment** | Normal operation, 500 concurrent users |
| **Artifact** | The upload endpoint |
| **Response** | Returns a job id in under 500 ms; processing continues asynchronously |
| **Measure** | 99% of uploaded documents are searchable within 5 minutes |

The measure is what makes it a requirement. The rest is what makes it
*actionable* - and notice that the response and the measure are the reason
you need a queue, a worker pool, and an idempotent pipeline. The requirement
produced the architecture.

---

## 3. Functional and non-functional requirements

This is the most frequently tested concept in a solution architecture
interview, and the reason it comes up so often is that it is where most
developers' answers turn vague.

### Functional requirements - what the system does

- Users can upload PDF, DOCX, XLSX and image files.
- Users can search documents by keyword.
- Users can ask questions in natural language and get an answer with citations.
- The system generates a summary for each uploaded document.
- Administrators manage users, roles and document permissions.
- Users only access documents they are authorized to view.

These describe **capabilities**. A functional requirement is satisfied when
the capability is there and behaves correctly.

### Non-functional requirements - how well the system does it

| Quality | Example requirement | How it is measured |
| --- | --- | --- |
| Performance | Search returns within 2 seconds at p95 | Load test with a percentile assertion |
| Scalability | Supports 500 concurrent users | Concurrency test at the target |
| Availability | 99.9% monthly | Error budget, from real traffic |
| Security | Encrypted at rest and in transit; access checked per request | Automated policy check plus audit log |
| Reliability | No uploaded document is lost; RPO 15 minutes, RTO 60 minutes | Failure injection and a restore drill |
| Maintainability | Modules are independently testable and deployable | A build check, not a sentence |
| Observability | Centralised logs, metrics and traces; SLOs alert | The alert fires correctly during a drill |
| Cost | Within $2,000 of infrastructure spend per month | The bill, and a budget alert |

### The measurable rule

> "The system should be fast" is not a requirement.
> "95% of search requests complete within 2 seconds at 1,000 concurrent users" is.

A non-functional requirement should be **measurable**. That single rule fixes
most of the trouble in a requirements review, and it is worth being able to
say out loud in an interview:

> "A non-functional requirement has to be measurable, because an NFR you
> cannot measure is an NFR you cannot test, cannot size, and cannot trade off
> against cost. If I cannot put a number on it, I do not understand it well
> enough to design for it."

The lab for this is a tiny linter - it reads a requirements catalogue and
rejects the vague ones, and shows the rewrite. The full script and its output
are in [Lab 1](#1-a-requirements-lint).

### Which NFR drives which architectural decision

This mapping is the real skill. An architect who knows "performance drives
caching and indexing" is useful; one who knows *which* NFR drives *which*
decision can defend the design.

| Non-functional requirement | Architectural response |
| --- | --- |
| Answers within 10 seconds | Asynchronous pipeline; retrieval is synchronous, generation is not on the request path |
| 500 concurrent users | Horizontal scaling of the API tier; connection pooling; no shared in-process state |
| 99.9% availability | Multi-zone database, stateless API tier, health checks, graceful degradation when the LLM is down |
| Document-level authorization | Authorization data must be part of the retrieval query - a filter, not a post-filter |
| 2 minutes per document, 200 documents a day | A broker and a worker pool; the upload request returns immediately |
| Within budget | Managed services at this scale; self-hosting only where it is cheaper or required |
| No document lost | Object storage with versioning; an outbox so the write and the event cannot disagree |

That last row is the one people miss. "No document is lost" is a *data*
requirement, and it dictates a storage design (versioned object storage) and a
*messaging* design (transactional outbox). You cannot get it by being careful.

---

## 4. Sizing: the numbers behind the diagram

Architecture is argued with numbers. The lab computes the numbers for the
document platform, and they change the answer.

Assumptions for the case study: 5,000 employees, 500 concurrent users,
200 documents uploaded per day averaging 2 MB, documents of 20 pages,
800-token chunks, 1,536-dimension embeddings, and 4 questions per active user
per day.

```text
peak traffic          1,200 questions in the peak hour
                      0.33 requests/second sustained, 2.67 at the burst peak
storage               143 GB/year of originals, ~428 GB with text and previews
vectors               1,095,000 chunks/year = 6.3 GB of vectors, ~12.5 GB indexed
processing            400 minutes/day, and 80 minutes in the peak hour where only 60 exist
model spend           $152/month at current volume
```

Three things fall out of that arithmetic, and each one is an architectural
decision:

**The traffic is tiny.** 2.67 requests per second at the peak does not need
a service mesh, twelve replicas, or a message bus for the request path. It
needs one well-sized application and a database. If you reach for
microservices at this number, you are buying complexity you will not use.

**The model is not the expensive part.** $152 a month of tokens against a
$2,000 infrastructure budget. The fixed cost - the database, the workers, the
queue, the monitoring - dominates. That is the strongest argument against
splitting the system into services, because each service adds fixed cost and
the variable cost is already trivial.

**The processing is the real constraint.** 80 minutes of work in a 60-minute
peak hour means one worker is not enough. This is the number that justifies a
broker and a worker pool - not "microservices are more scalable", but "a
document takes two minutes to process, so the work cannot live inside the
request".

And because the model cost grows linearly while infrastructure cost grows in
steps, the question at 10x is "which step are we on?", not "which
architecture do we migrate to".

The full arithmetic is in [Lab 2](#2-sizing-the-workload).

---

## 5. Architectural styles

### 5.1 Monolith

One application, one deployment, all the business capabilities inside it.

```mermaid
flowchart TB
    Client["Web client"] --> API["FastAPI"]
    API --> Users["Users module"]
    API --> Docs["Documents module"]
    API --> Search["Search module"]
    Users --> DB[("PostgreSQL")]
    Docs --> DB
    Search --> DB
```

**Advantages:** simple to start, trivial local debugging, one deployment, low
operational cost, real transactions across the whole domain.

**Disadvantages:** the whole application scales together, one broken module can
take everything down, the codebase grows until changing anything is risky, and
different teams end up sharing one release train.

**Is a monolith always bad? No.** A **modular monolith** - one deployment,
internally split into modules with enforced boundaries - is frequently the
right answer, especially when the product is small, the team is small, and the
requirements change every sprint. It gives you most of the modularity of
services without the network, without the distributed transactions, and
without the operational tax.

### 5.2 Modular monolith

The same monolith, but the modules are not allowed to reach into each other.
The boundaries are code, not convention - you enforce them with a build check.

```text
app/
├── documents/        # owns the document aggregate and its tables
│   ├── domain/
│   ├── application/
│   └── infrastructure/
├── search/           # owns indexing and retrieval
├── identity/         # owns users, roles, permissions
└── platform/         # shared technical code only - logging, config, db session
```

Two rules make it work:

1. **Modules never import each other.** They communicate through explicit
   interfaces, which is what makes the later split into services a
   configuration change rather than a rewrite.
2. **Shared code is technical, not domain.** A `platform/` package may hold a
   logger and a database session. It may not hold a business rule. The moment
   it does, you have a distributed monolith - every service importing the same
   shared library and deploying in lockstep.

In Python the boundary check is a build step. `import-linter` encodes the
rules as contracts; a hand-rolled `ast` scan does the same in about thirty
lines. The lab does the second one, and shows a layout that passes and a
layout that does not - [Lab 4](#4-ports-and-dependency-rules).

### 5.3 Microservices

Independently deployable services, usually organised around business
capabilities, each owning its data.

```mermaid
flowchart TB
    Client["Web client"] --> GW["API Gateway"]
    GW --> U["User service"]
    GW --> D["Document service"]
    GW --> S["Search service"]
    U --> UDB[("User DB")]
    D --> DDB[("Document DB")]
    S --> SDB[("Vector DB")]
```

**Advantages:** independent deployment and scaling, clear ownership per
service, technology freedom per service, and real failure isolation when it is
designed for.

**Disadvantages - and this is the part to memorise:**

| You get | You pay |
| --- | --- |
| Independent deployment | Every call can fail, and now it is over the network |
| Independent scaling | No more joins; data is copied or fetched across services |
| Independent data ownership | No cross-service transactions; you need sagas and eventual consistency |
| Failure isolation | Partial failures, retries, idempotency, timeouts, circuit breakers |
| Team autonomy | Distributed debugging, distributed deploys, and the on-call burden of more moving parts |

That table is the **distributed systems tax**. It is not a bug and it is not
avoidable - it is the price of the entry fee, and it should be quoted from
memory when someone asks you about microservices.

### 5.4 Monolith versus microservices

| Dimension | Monolith | Microservices |
| --- | --- | --- |
| Deployment | Together | Independently |
| Scaling | Whole application | Per service |
| Communication | In-process | Network |
| Data | Often one database | Service-owned |
| Complexity | Lower at first | Higher from day one |
| Operations | Simpler | More demanding |
| Best fit | Small or moderate systems | Complex systems with independently evolving parts |

### 5.5 The senior-level answer

The scenario: you join a company with a monolithic application containing 30
modules. The CTO asks you to migrate everything to microservices.

> "I would not recommend an immediate migration without understanding the
> business and technical drivers. First I would assess the deployment
> bottlenecks, the scaling requirements, the team ownership, the module
> coupling and the operational maturity. If independent deployment or scaling
> is genuinely required, I would incrementally extract suitable business
> capabilities using a strangler pattern."

Then say what *specifically* you would extract and why, because "suitable
business capabilities" is where the answer gets marked. A good example:

> "The document ingestion path is the first candidate. It has a different
> scaling profile from the query path - it is bursty, slow, and long-running
> - it can own its own database, and it is bounded by a clear interface:
> `DocumentUploaded`. Extracting it does not require a distributed transaction
> if the document service owns the document record and publishes the event."

That is the shape of a good answer: **a named candidate, a named reason, a
named interface, and a named next step.** Section 10 goes through this
question in full.

### 5.6 Event-driven architecture

Components communicate by publishing and consuming events.

```mermaid
flowchart LR
    Doc["Document service"] -->|"DocumentUploaded"| Broker[("Message broker")]
    Broker --> OCR["OCR worker"]
    Broker --> Emb["Embedding worker"]
    Broker --> Not["Notification worker"]
```

When an employee uploads a document:

1. The document service stores the file.
2. It publishes a `DocumentUploaded` event.
3. An OCR service consumes it.
4. An embedding service consumes it and writes vectors.
5. A notification service tells the user it is ready.

**Why not just do all of that inside the upload request?** Because processing
takes up to two minutes. A client that holds a connection open for two
minutes will time out, and if the client retries, you process the document
twice. The queue gives you three things at once: the request returns in
milliseconds, the work scales independently, and a failure can be retried
without the user noticing.

Technologies: Kafka, AWS SQS, AWS SNS, RabbitMQ.

**The concepts that matter** - and Day 3 goes through them properly:

- **At-least-once delivery** is the realistic default. Exactly-once is a
  marketing word; what you get is at-least-once plus idempotent consumers.
- **Idempotent consumers** - the same event processed twice must produce the
  same result as once. Deduplicate by event id, not by hope.
- **Dead-letter queues** - where the poison messages go, and who looks at them.
- **Retry policies** with exponential backoff and jitter.
- **Event ordering** - only where you need it, and only where the broker can
  guarantee it (SQS FIFO gives ordering per message group; a plain queue
  gives nothing).
- **Eventual consistency** - and the user-visible consequences of it.
- **The outbox pattern** - how you publish an event reliably from a
  transactional database without the dual-write problem.

---

## 6. Inside the application: layered, hexagonal, clean

These three organise the code *inside* a component. They are not alternatives
to the styles above - a service can be hexagonal, and a monolith can be
layered.

### 6.1 Layered

Four layers, each with one job.

| Layer | Responsibility | Typical contents |
| --- | --- | --- |
| Presentation | HTTP APIs, controllers | FastAPI routers, request/response models |
| Application | Use cases and orchestration | `UploadDocument`, `AnswerQuestion` |
| Domain | Business rules | Entities, value objects, policies |
| Infrastructure | Everything external | PostgreSQL, S3, the LLM SDK, the queue |

```text
app/
├── api/
│   └── document_routes.py
├── application/
│   └── upload_document.py
├── domain/
│   └── document.py
└── infrastructure/
    ├── postgres_repository.py
    └── s3_storage.py
```

The rule: the API layer does not contain business logic. It parses the
request, calls a use case, and shapes the response. Everything that is a
*rule* - "a document over 50 MB is rejected", "only an admin can change
permissions" - lives in the domain, where it can be tested without a
database.

The weakness of plain layering: the layer *above* still tends to know about
the layer *below*. Application code imports the S3 SDK, and then swapping S3
for Azure Blob means editing the use case.

### 6.2 Hexagonal - ports and adapters

The central idea: **your business logic does not depend on external
infrastructure.** The domain owns an interface - a *port* - and adapters
outside the core implement it.

```mermaid
flowchart LR
    subgraph Core["The core"]
        UC["AnswerQuestion"]
        PORT["LLMProvider - the port"]
    end
    HTTP["FastAPI route"] --> UC
    UC --> PORT
    OPENAI["OpenAI adapter"] -. "implements" .-> PORT
    OLLAMA["Ollama adapter"] -. "implements" .-> PORT
    PG["Postgres adapter"] -. "implements" .-> PORT
```

In Python, a port is a `Protocol`:

```python
from typing import Protocol


class LLMProvider(Protocol):
    """The capability the business needs from a language model."""

    async def generate(self, prompt: str) -> str:
        ...
```

The use case takes the port and knows nothing else:

```python
class AnswerQuestion:
    def __init__(self, provider: LLMProvider) -> None:
        self.provider = provider

    async def answer(self, question: Question) -> str:
        prompt = f"Answer using only this document: {question.document_title}\n{question.text}"
        return await self.provider.generate(prompt)
```

Switching from OpenAI to a self-hosted Ollama model is now a change in one
place - the **composition root**, the single function that wires the
adapters together:

```python
def build_use_case(provider_name: str) -> AnswerQuestion:
    if provider_name == "openai":
        return AnswerQuestion(OpenAiAdapter())
    if provider_name == "ollama":
        return AnswerQuestion(OllamaAdapter())
    raise ValueError(f"unknown provider: {provider_name}")
```

The composition root is the only place in the codebase allowed to know about
every adapter. That is what makes it a single point of change rather than a
scattered one.

**The payoff is testability.** The core can be tested with a fake, with no
network, no database and no API key:

```python
class StubProvider:
    async def generate(self, prompt: str) -> str:
        return "the answer"
```

That is the argument for hexagonal architecture, and it is worth saying out
loud in an interview: *not* "it is cleaner", but "it lets me test the
business rules in milliseconds, so I can run a hundred of them on every
commit".

**And it can be checked.** "The core does not know its adapters" is a claim
you can verify with `inspect.getsource` and a list of forbidden names - the
lab does exactly that - or with `import-linter` contracts in a real project.

### 6.3 Clean architecture

Clean architecture takes the same idea and organises the whole system around
business rules. The dependency rule:

> **Dependencies point inward.** Outer layers depend on inner abstractions.
> The domain depends on nothing.

```mermaid
flowchart TB
    subgraph Outer["Frameworks and Drivers"]
        FW["FastAPI"]
        PGD[("PostgreSQL")]
        SDK["LLM SDK"]
    end
    subgraph Adapters["Interface Adapters"]
        AD["Controllers"]
        REPO["Repository implementations"]
    end
    subgraph UseCases["Application Use Cases"]
        UC["UploadDocument and AnswerQuestion"]
    end
    subgraph Inner["Domain Rules"]
        DR["Document and PermissionPolicy"]
    end
    Outer --> Adapters --> UseCases --> Inner
```

Compared with hexagonal, clean architecture is stricter and more explicit
about the layers, and it draws the boundary around the *business rules*
rather than around the *application*.

### 6.4 Which one?

| Architecture | Main purpose | Use it when |
| --- | --- | --- |
| Layered | Organise responsibilities | Small applications, or a starting point |
| Hexagonal | Isolate the core from external systems | Anything that talks to more than one external system, or will |
| Clean | Protect the business rules | Long-lived systems with complex domain rules and several teams |

**They are not mutually exclusive.** A system can use layered folder
organisation, hexagonal dependency rules, and a clean-architecture vocabulary
for where each thing belongs. In practice most good Python systems do
exactly that - and the honest answer in an interview is that the *names*
matter less than the *boundary* you can state and defend:

> "The rule I enforce is that the domain imports nothing from outside itself.
> Whether we call that hexagonal or clean is vocabulary; the test is whether
> the boundary survives a change of provider, of database, or of framework."

---

## 7. SOLID, applied

SOLID is not a style guideline - it is five decisions about where coupling is
allowed.

| Principle | Meaning | Practical interpretation |
| --- | --- | --- |
| **S** - Single Responsibility | One reason to change | Extraction, storage and summarisation are three components |
| **O** - Open/Closed | Open for extension, closed for modification | A new LLM provider is added, not edited in |
| **L** - Liskov Substitution | Subtypes must be substitutable | Every storage adapter honours the same contract |
| **I** - Interface Segregation | Prefer small interfaces | Separate read and write repository ports |
| **D** - Dependency Inversion | Depend on abstractions | Inject an `LLMProvider`, not an `OpenAIClient` |

### The violation

```python
class DocumentProcessor:
    def process(self, file):
        text = extract_text(file)          # extraction
        vectors = embed(text)              # embedding
        store_in_postgres(vectors)         # storage
        send_notification(user)            # notification
        summary = summarise(text)          # summarisation
        return summary
```

Five reasons to change in one class. It cannot be tested without a database,
an embedding provider, a notification service and a model. And every one of
those dependencies is invisible in its signature.

### The fix

```python
class DocumentProcessor:
    def __init__(
        self,
        extractor: TextExtractor,
        embedder: EmbeddingService,
        repository: VectorRepository,
        notifier: NotificationService,
        summariser: Summariser,
    ) -> None:
        self.extractor = extractor
        self.embedder = embedder
        self.repository = repository
        self.notifier = notifier
        self.summariser = summariser

    async def process(self, document: Document) -> ProcessingResult:
        text = self.extractor.extract(document)
        vectors = await self.embedder.embed(text)
        await self.repository.replace(document.id, vectors)
        summary = await self.summariser.summarise(text)
        await self.notifier.notify(document.owner, summary)
        return ProcessingResult(summary=summary, chunks=len(vectors))
```

Now every dependency is visible in the signature, every one can be faked, and
the class has one reason to change: the *order* of the pipeline. Adding a
sixth step is a new constructor argument, not an edit to five responsibilities.

### SOLID at architectural scale

SOLID is not only about classes - it is a set of rules about *components*:

| Principle | At module scale | At service scale |
| --- | --- | --- |
| SRP | A module owns one business capability | A service owns one business capability |
| OCP | New providers are new adapters | New capabilities are new services, not edits to old ones |
| LSP | All adapters satisfy the port contract | Every service implements the same published interface |
| ISP | Narrow ports - `DocumentReader`, `DocumentWriter` | Small, focused APIs; no god endpoints |
| DIP | The composition root wires everything | The API gateway routes to interfaces, not to implementations |

**Where SOLID stops being helpful.** Solid principles are not a licence to
build an interface for everything. A `Protocol` with one implementation and no
plausible second one is ceremony: it costs a file, an indirection, and a
question at every call site ("is this an interface or a class?"). The test is
not "is this SOLID" - it is "will this thing change for a reason I can name".

Two rules of thumb that survive interviews:

1. **Abstract at the boundary you know will move.** You know the LLM provider
   might change. You do not know that your logger will.
2. **Pay the abstraction cost where the change is likely, not where it is
   theoretically possible.**

---

## 8. Architecture decision records

A senior architect does not just make decisions - they make them *legible*.
An **ADR** is a short document that records a decision and, more importantly,
the reasoning, so that a future reader can tell whether the decision still
holds.

### The template

Nygard's original form is six questions:

1. What decision needs to be made?
2. What options were considered?
3. What criteria matter?
4. What decision was selected?
5. Why?
6. What are the consequences and trade-offs?

MADR adds status, date, and the ability to supersede an earlier decision.

### A worked example

```text
ADR-001 · Accepted · 2026-12-10

Context
  The platform needs transactional metadata storage and semantic retrieval
  over document chunks.

Options considered
  - PostgreSQL with pgvector
  - MongoDB with vector search
  - A dedicated vector database (Qdrant, for example)

Decision
  PostgreSQL with pgvector for the first implementation.

Reasoning
  - Relational metadata and vectors in one system
  - The team already operates PostgreSQL
  - One backup, one set of credentials, one thing to secure
  - Real transactions across metadata and permissions
  - The sizing says 1.1M chunks/year - about 6 GB of vectors, which is a
    normal PostgreSQL box, not a distributed vector cluster

Trade-offs
  - A dedicated vector system may retrieve better at larger scale and has
    richer filtering primitives; we accept that for now
  - HNSW index memory and build time must be benchmarked at 5x the expected
    volume before we commit to this for two years
  - If we outgrow it, the vectors move to a dedicated store and the
    repository port absorbs the change - which is why the port exists

Revisit when
  Chunk count passes 20M, or p95 retrieval exceeds 500 ms
```

Three things make this a good ADR rather than a note:

- **It says why the rejected options were rejected.** "A dedicated vector
  database is not selected because the sizing says 6 GB" is an argument.
  "We do not need a vector database" is not.
- **It names the trigger.** "Revisit when chunk count passes 20M" turns the
  decision from a preference into a testable bet.
- **It names the exit.** The vectors are behind a repository port, so
  migrating is an adapter change - which is the whole point of the port.

### When to write one

Write an ADR when a decision is **expensive to reverse**, **contested**, or
**load-bearing for other decisions**. That is roughly: your database, your
message broker, your deployment model, your authentication approach, your
service boundaries.

Do not write one for "we are using FastAPI because we know it". The cost of
an ADR is attention, and attention is the scarce resource.

---

## 9. The assignment

### The case study

A company wants a document intelligence platform for 5,000 employees.

- Employees upload PDF, DOCX, XLSX and image files.
- Users can search documents.
- Users can ask questions using natural language.
- AI generates document summaries.
- Document processing can take up to 2 minutes.
- Employees only access documents they are authorized to view.
- 500 concurrent users.
- Expected growth over the next two years.

### The five questions

**Q1 - Requirements.** Five functional requirements, five non-functional
requirements.

**Q2 - Architecture selection.** Monolith, microservices, or modular monolith
with asynchronous workers? Why?

**Q3 - Application architecture.** Layered, hexagonal or clean? Can you
combine them?

**Q4 - Component selection.** Backend API, document storage, metadata
database, vector database, message broker, AI orchestration framework,
authentication. Justify each.

**Q5 - Trade-offs.** Two important trade-offs you anticipate.

### A model answer

This is what a senior-level answer looks like. Compare it with your own -
not to copy it, but to see how much of it you could have produced on the day.

#### Q1 - Requirements

*Functional:*

| # | Requirement |
| --- | --- |
| FR-1 | An employee can upload a PDF, DOCX, XLSX or image file of up to 50 MB, and receives a job id immediately |
| FR-2 | An employee can search documents by keyword and see only documents they are authorized to view |
| FR-3 | An employee can ask a question in natural language and receive an answer with citations to source documents |
| FR-4 | The platform generates and stores a summary for every uploaded document |
| FR-5 | An administrator can grant and revoke per-user and per-group access to a document |

*Non-functional:*

| # | Requirement | Why it is measurable |
| --- | --- | --- |
| NFR-1 | Search returns within 2 seconds at p95 with 500 concurrent users | Percentile and load, both explicit |
| NFR-2 | A question is answered within 10 seconds at p95 | Same |
| NFR-3 | 99.9% monthly availability, measured as the fraction of successful requests | An error budget |
| NFR-4 | No uploaded document is lost; RPO 15 minutes, RTO 60 minutes | Recovery objectives |
| NFR-5 | Every stored document is encrypted at rest and in transit, and every read is authorised against the user's permissions | Names a property and the check |
| NFR-6 | Infrastructure spend stays under $2,000/month at current volume | A budget |

A note on FR-5 and NFR-5: the functional requirement is *the capability*, the
non-functional is *the property that must hold*. Keeping them separate is what
lets you test one against the other.

#### Q2 - Architecture selection

**Modular monolith with asynchronous workers.**

The reasoning is the sizing, not the fashion:

- At 2.67 peak requests per second, a single well-sized application with
  horizontal scaling handles the request path comfortably. Microservices would
  not be more scalable here; they would add network calls, distributed
  transactions and duplicated fixed cost to a system whose variable cost is
  $152 a month.
- The one genuinely asynchronous workload - extraction, embedding,
  summarisation - is separated behind a queue, which is where the scaling
  requirement actually lives. That is a worker pool, not a service boundary.
- The team is small enough that three services would mean three on-call
  rotations. The operational tax is paid immediately; the benefit is not.
- The modules are separate with enforced boundaries, so extraction into real
  services later is a deployment change rather than a rewrite.

What would change the answer: if two teams were to own the ingestion and
query paths separately and deploy on different schedules, independent
deployment would become worth the tax.

#### Q3 - Application architecture

**Hexagonal, inside a clean-architecture vocabulary.**

- **Ports in the domain:** `DocumentRepository`, `VectorStore`, `LLMProvider`,
  `ObjectStorage`, `AuthorizationPolicy`.
- **Adapters outside:** PostgreSQL, pgvector, S3, the model SDK, OIDC.
- **Use cases in the application layer:** `UploadDocument`, `AnswerQuestion`,
  `GenerateSummary`.
- **FastAPI routes in the outermost layer:** parse, call a use case, shape the
  response. No business rules.

The three combine naturally: layered folders *organise* the code, hexagonal
ports *invert* the dependencies, clean architecture *names* the boundaries and
puts the business rules in the middle. The rule I would enforce in CI is that
the domain imports nothing from outside itself.

#### Q4 - Component selection

| Concern | Choice | Why |
| --- | --- | --- |
| Backend API | FastAPI + Uvicorn, deployed on ECS Fargate or Kubernetes | Async by default, typed, cheap to run, and the team knows it |
| Document storage | S3 (or equivalent object storage), versioned | Files are large, immutable, and cheap; versioning gives the "no document lost" property |
| Metadata database | PostgreSQL | Relational data - users, permissions, document metadata, audit - with real transactions |
| Vector database | pgvector in the same PostgreSQL | 1.1M chunks/year is about 6 GB. One system to secure, back up and watch. Revisit past 20M chunks |
| Message broker | SQS (standard) for the ingestion queue | Managed, no cluster to run, and the workload is a work queue rather than an event log. Kafka only if we need replay or ordering |
| AI orchestration | LangGraph, with the model call behind the `LLMProvider` port | The graph earns its place if the flow needs retries, checkpoints or human review; the port means we can fall back to a plain chain, or to a different provider, without touching the use cases |
| Authentication | OIDC (Entra ID or the company's IdP) + JWT verification at the edge | Offloads password, MFA and lifecycle to a system that already does it |
| Authorization | PostgreSQL row-level security plus an explicit permission filter in the retrieval query | Document-level access must be part of the query, not a filter applied afterwards |

The authorisation row is the one people skip, so it is worth being able to
justify: if you retrieve the top 10 chunks and *then* remove the ones the
user cannot see, you return three results and leak the existence of seven.
The permission filter has to be inside the retrieval query.

Two details that would come up in the review:

**Row-level security as the second line of defence.** The application filters
by permission, and the database refuses to return a row the user may not see
even if the application has a bug:

```sql
CREATE POLICY document_access ON documents
USING (
    tenant_id = current_setting('app.tenant_id')::uuid
    AND (
        owner_id = current_setting('app.user_id')::uuid
        OR current_setting('app.role') IN ('admin', 'legal')
    )
);
```

**The graph needs durable checkpoints.** A document can take two minutes to
process, so the LangGraph run must survive a worker restart. LangGraph's
durability modes cover this: `sync` writes a checkpoint before the next step
starts, `async` writes while the next step runs, and `exit` only writes when
the run finishes. The ingestion graph uses `sync` - a two-minute run that
loses its state on a crash is a document that never finishes processing.

#### Q5 - Two trade-offs

**Trade-off 1 - pgvector now, a dedicated vector store later.** One database
means simpler operations, one backup, one set of credentials, and real
transactions between permissions and chunks. The cost is that we are betting
the retrieval performance requirement on a benchmark we have not run yet.
pgvector's HNSW index has a memory cost and a build time that only show up at
scale, so the plan is to benchmark at 5x the expected two-year volume and
revisit the ADR at 20M chunks. Mitigation: everything goes through a
`VectorStore` port, so the migration is an adapter.

**Trade-off 2 - Modularity without the network.** The modular monolith gives
us the *shape* of services - clear boundaries, no shared database tables
across modules - without paying the distributed systems tax. The cost is that
until we actually extract a service, a cross-module change still means one
deployment. That is a real constraint: if the ingestion path needs to ship a
hotfix at 2am without waiting for the API release cycle, the modular monolith
is the wrong answer, and the first extraction should be the ingestion path
specifically.

#### Rubric for your own answer

Score yourself 0-3 on each, honestly:

| Area | 0 | 1 | 2 | 3 |
| --- | --- | --- | --- | --- |
| Requirements | Vague | Some measurable | All measurable | Measurable and tied to a design decision |
| Architecture choice | Asserted | Justified by principle | Justified by numbers | Justified by numbers, with the condition that would change it |
| Application architecture | Named | Explained | Explained with the dependency rule | Explained with the rule and how it is enforced |
| Component choices | Listed | Justified | Justified with a rejected alternative | Justified with a rejected alternative and a revisit trigger |
| Trade-offs | None | One | Two, both real | Two, both with mitigations and exit conditions |

Anything at 0 or 1 is where to spend tomorrow.

---

## 10. The interview round

### The question

> You are appointed as a Solution Architect at a company. The company
> currently has a monolithic Python application with 30 modules. The CTO asks
> you to migrate the entire application to microservices because they believe
> microservices are more scalable.
>
> Would you recommend this migration? Why or why not?

### What a strong answer contains

| Element | Why it is there |
| --- | --- |
| Reframes rather than answering yes/no | The question contains a false premise - that microservices *are* more scalable. Correct it gently and move on |
| Names what to investigate first | Proves you would find out rather than assume |
| Lists decision factors | Shows the decision is made on evidence |
| Recommends something concrete | An architect who only asks questions has not done the job |
| Gives a migration plan | The CTO asked for a migration; give him a safer one |
| Defines success metrics | Otherwise nobody will know whether it worked |

### What to investigate first

1. **The deployment bottleneck.** How often do you deploy? How long does the
   pipeline take? How many releases are queued? If the answer is "daily, five
   minutes", deployment independence is not the problem.
2. **The scaling profile.** Which module actually needs more capacity? Measure
   CPU, memory and latency per module. If it is all the same, independent
   scaling buys nothing.
3. **The team topology.** How many teams, how are they organised, do they
   release together? Microservices map to teams; one team does not need them.
4. **The coupling.** Which of the 30 modules actually change together? High
   coupling is a *modelling* problem, and splitting a tightly coupled domain
   into services produces distributed monoliths - network calls with the
   latency of a function call and none of the safety.
5. **The operational maturity.** Is there CI/CD, monitoring, tracing, an
   on-call rotation? Microservices multiply the number of things that page
   someone at 3am.
6. **The incident history.** What broke last year, and why? The pain you are
   solving should be named.

### The factors that decide it

| Pushes towards services | Pushes towards a modular monolith |
| --- | --- |
| Several teams, one release train | One team, or teams that release together |
| A module with a genuinely different scaling profile | Uniform load across modules |
| Unstable boundaries - the domain keeps changing | Stable, well-understood domain |
| Platform team exists to own the operations | No dedicated operations capacity |
| Independent deployment is a measured bottleneck | Deployment is not the pain |

### The recommendation

> "I would not recommend migrating the whole application to microservices
> now. I would recommend a modular monolith with enforced module boundaries,
> and I would extract one service at a time, starting with the module that
> has the strongest evidence behind it. Microservices are a way to buy
> independent deployment and independent scaling - and neither is currently a
> measured problem for us, so right now we would be paying the distributed
> systems tax for a benefit nobody has quantified."

Then the specifics: which module, and why.

### The migration plan

1. **Make the boundaries real before making them networked.** Enforce module
   boundaries in the monolith with an import check in CI. The modules that
   survive that check are the candidates for extraction; the ones that do not
   are the ones that were actually one thing.
2. **Pick the first extraction deliberately.** Good candidates: a module with a
   different scaling profile, a module with a slow external dependency, a
   module with a clear interface, or a module another team already owns.
   The strangler pattern puts the new service in front of the old code and
   routes a slice of traffic to it.
3. **Give the extracted service its own data.** A service that shares a
   database with the monolith has not been extracted, it has been
   distributed - you have added a network call and kept the coupling.
4. **Do not distribute a transaction.** Move the data with the boundary so
   that the write stays local.
5. **Measure before and after.** Deployment frequency, lead time, incident
   count, and cost. If the numbers do not move, stop - and write the ADR
   that says so.

### The 60-second version

If the interviewer wants it short:

> "Not yet, and not all at once. Microservices buy independent deployment and
> independent scaling, so the first thing I would check is whether either is
> actually a measured problem - how often you deploy, how long the pipeline
> takes, which module needs more capacity, and how many teams you have. One
> team and one release train does not need a service boundary; it needs
> enforced module boundaries inside the monolith, which is much cheaper and
> reversible.
>
> If the evidence points that way, I would extract one capability at a time
> with the strangler pattern, give it its own data, and measure deployment
> frequency and incident rate before and after. I would not migrate 30
> modules - I would migrate the one that the evidence names."

### Common traps

| Trap | Why it costs you marks |
| --- | --- |
| Answering "yes" or "no" immediately | The question is not a yes/no question; the marks are in the reasoning |
| Agreeing that microservices are more scalable | The premise is wrong in general - they are more *independently* scalable |
| "It depends" with no dependency named | You have not thought about it |
| No migration plan | The CTO asked for a migration; give him a safe one |
| No success metrics | Nobody can tell whether it worked |
| Talking only about technology | The question is about a decision, not a stack |

### Questions to ask back

An architect who asks questions is doing the job. A few worth having ready:

- How many teams are on this, and how do they release today?
- What did the last incident cost us?
- What does the infrastructure bill look like now?
- If we do nothing for a year, what hurts most?
- What is the deadline, and what is driving it?

### Four more interview questions

| # | Question | What a strong answer contains |
| --- | --- | --- |
| 1 | How would you decide between SQL and a document store for a new service? | Criteria before options: query shape, transaction needs, growth pattern, existing operational skills, and the cost of a second datastore to run |
| 2 | Explain the CAP theorem to a product manager | Not the theorem - the trade-off: under a network partition you choose consistency or availability, and you say which, for which operation, and what the product consequence is |
| 3 | How do you handle a third-party API that is slow or down? | Timeout, circuit breaker, retry with backoff and jitter, a cached or degraded response, and the user-visible behaviour of each |
| 4 | Your service is slow in production. What now? | Measure before changing anything: percentiles per endpoint, a trace, a dependency hypothesis, then a fix and a regression test |

---

## 11. Self-assessment

Ten questions. Answers at the bottom of each option - no, that does not work
in HTML. The quiz below checks itself.

<div class="quiz" data-answers="b,b,c,b,c,b,c,c,b,b,c">
	<fieldset class="quiz__q">
		<legend><strong>Q1.</strong> Which of these is a functional requirement?</legend>
		<label><input type="radio" name="q1" value="a"> Search returns within 2 seconds at p95</label>
		<label><input type="radio" name="q1" value="b"> Employees can upload PDF and DOCX files</label>
		<label><input type="radio" name="q1" value="c"> The platform is scalable</label>
		<label><input type="radio" name="q1" value="d"> The system recovers from a single component failure</label>
	</fieldset>
	<fieldset class="quiz__q">
		<legend><strong>Q2.</strong> Why is "the system must be fast" a problem?</legend>
		<label><input type="radio" name="q2" value="a"> It is too vague to be a requirement at all</label>
		<label><input type="radio" name="q2" value="b"> It cannot be tested, sized or traded off against cost</label>
		<label><input type="radio" name="q2" value="c"> Fast systems are always expensive</label>
		<label><input type="radio" name="q2" value="d"> It should be a functional requirement instead</label>
	</fieldset>
	<fieldset class="quiz__q">
		<legend><strong>Q3.</strong> Which requirement is already measurable?</legend>
		<label><input type="radio" name="q3" value="a"> The system should be reliable</label>
		<label><input type="radio" name="q3" value="b"> The system must be secure</label>
		<label><input type="radio" name="q3" value="c"> The platform is available 99.9% of the time each month</label>
		<label><input type="radio" name="q3" value="d"> The system should handle growth</label>
	</fieldset>
	<fieldset class="quiz__q">
		<legend><strong>Q4.</strong> Why does document processing go on a queue instead of inside the upload request?</legend>
		<label><input type="radio" name="q4" value="a"> Because HTTP cannot do long work</label>
		<label><input type="radio" name="q4" value="b"> Because processing takes up to 2 minutes, which is longer than a sensible request, and the work can then retry and scale on its own</label>
		<label><input type="radio" name="q4" value="c"> Because queues are cheaper than threads</label>
		<label><input type="radio" name="q4" value="d"> Because FastAPI does not support file processing</label>
	</fieldset>
	<fieldset class="quiz__q">
		<legend><strong>Q5.</strong> Which statement about microservices is accurate?</legend>
		<label><input type="radio" name="q5" value="a"> They are always more scalable than a monolith</label>
		<label><input type="radio" name="q5" value="b"> They remove network failures from the design</label>
		<label><input type="radio" name="q5" value="c"> They replace in-process calls with network calls, and every one of those can fail</label>
		<label><input type="radio" name="q5" value="d"> They need no operational tooling</label>
	</fieldset>
	<fieldset class="quiz__q">
		<legend><strong>Q6.</strong> In hexagonal architecture, what is a port?</legend>
		<label><input type="radio" name="q6" value="a"> A TCP port on a server</label>
		<label><input type="radio" name="q6" value="b"> An interface owned by the core and implemented by adapters outside it</label>
		<label><input type="radio" name="q6" value="c"> An HTTP endpoint</label>
		<label><input type="radio" name="q6" value="d"> A database connection pool</label>
	</fieldset>
	<fieldset class="quiz__q">
		<legend><strong>Q7.</strong> Which dependency direction is correct?</legend>
		<label><input type="radio" name="q7" value="a"> The domain imports the infrastructure</label>
		<label><input type="radio" name="q7" value="b"> The application imports the infrastructure</label>
		<label><input type="radio" name="q7" value="c"> The infrastructure imports the application and the domain</label>
		<label><input type="radio" name="q7" value="d"> Everything imports the API layer</label>
	</fieldset>
	<fieldset class="quiz__q">
		<legend><strong>Q8.</strong> Which principle says a subtype must be usable wherever its parent type is expected?</legend>
		<label><input type="radio" name="q8" value="a"> Single Responsibility</label>
		<label><input type="radio" name="q8" value="b"> Open/Closed</label>
		<label><input type="radio" name="q8" value="c"> Liskov Substitution</label>
		<label><input type="radio" name="q8" value="d"> Interface Segregation</label>
	</fieldset>
	<fieldset class="quiz__q">
		<legend><strong>Q9.</strong> What is the main value of an ADR?</legend>
		<label><input type="radio" name="q9" value="a"> It proves the decision turned out to be correct</label>
		<label><input type="radio" name="q9" value="b"> It records the options, the reasoning and the consequences, so the decision can be revisited</label>
		<label><input type="radio" name="q9" value="c"> It stops anyone from changing the decision</label>
		<label><input type="radio" name="q9" value="d"> Auditors require one for every change</label>
	</fieldset>
	<fieldset class="quiz__q">
		<legend><strong>Q10.</strong> In the sizing lab, which number justified the queue and the worker pool?</legend>
		<label><input type="radio" name="q10" value="a"> 500 concurrent users</label>
		<label><input type="radio" name="q10" value="b"> 2.67 requests per second at the burst peak</label>
		<label><input type="radio" name="q10" value="c"> 80 minutes of processing in the peak hour, where only 60 exist</label>
		<label><input type="radio" name="q10" value="d"> 1,095,000 chunks per year</label>
	</fieldset>
	<div class="quiz__bar">
		<button type="button" class="quiz__check">Check my answers</button>
		<span class="quiz__count" aria-live="polite">0/10 answered</span>
	</div>
	<p class="quiz__score" aria-live="polite" hidden></p>
</div>

<script>
	(() => {
		const quiz = document.querySelector('.quiz');
		if (!quiz) return;
		const answers = quiz.dataset.answers.split(',');
		const questions = [...quiz.querySelectorAll('.quiz__q')];
		const count = quiz.querySelector('.quiz__count');
		const score = quiz.querySelector('.quiz__score');
		const updateCount = () => {
			const answered = questions.filter((q) => q.querySelector('input:checked')).length;
			count.textContent = `${answered}/${questions.length} answered`;
		};
		quiz.addEventListener('change', updateCount);
		quiz.querySelector('.quiz__check').addEventListener('click', () => {
			let correct = 0;
			questions.forEach((q, i) => {
				const picked = q.querySelector('input:checked');
				const ok = picked !== null && picked.value === answers[i];
				if (ok) correct += 1;
				q.dataset.result = picked ? (ok ? 'correct' : 'wrong') : 'unanswered';
			});
			score.hidden = false;
			score.textContent = `${correct}/${questions.length} correct. The answers are explained below.`;
		});
		updateCount();
	})();
</script>

**The answers.**

1. **B** - uploading documents is a capability, so it is functional. The other
   three describe qualities.
2. **B** - "fast" cannot be tested, sized or traded off. Note that it is not
   *vague* in the sense of being unclear - it is vague in the specific sense
   of carrying no target.
3. **C** - 99.9% of the time each month is a number, a unit and a condition.
   "Reliable", "secure" and "handle growth" are none of those.
4. **B** - two minutes is longer than a sensible HTTP request, so the client
   times out and retries, and the document gets processed twice. The queue
   also lets the work scale and retry independently.
5. **C** - this is the distributed systems tax. Microservices do not remove
   failure; they move it from a stack trace into a network.
6. **B** - the port is owned by the core and implemented outside it. The whole
   point is that the core does not know which implementation it got.
7. **C** - dependencies point inward. The infrastructure knows about the
   application and the domain; neither knows about the infrastructure.
8. **C** - Liskov Substitution. If an adapter cannot honour the contract, it
   is not a valid adapter - the `BrokenAdapter` in [Lab 4](#4-ports-and-dependency-rules) shows what that looks like.
9. **B** - an ADR records the reasoning so the decision can be revisited. It
   is not proof, and it is not a lock.
10. **C** - 80 minutes of processing in a 60-minute peak hour is the
    constraint that forces a queue and a worker pool. 500 concurrent users
    and 2.67 requests per second argue *against* microservices.

---

## 12. Labs

Four scripts, all included here in the main article. They need nothing but the
standard library, so they run offline and take a second each. Copy a full
script into a file with the name shown, then run it with `uv run`.

The four scripts are a requirements lint, the sizing arithmetic, a weighted
decision matrix, and a hexagonal boundary check. Each is reproduced in full
with the real output of one run underneath it.

---

### 1. A requirements lint

**The idea:** a non-functional requirement that carries no number cannot be
tested, sized or traded off. The script tags a catalogue of requirements and
rejects the vague ones - and shows what the rewrite looks like.

```bash
uv run python 00_requirements.py
```

<details>
<summary><code>00_requirements.py</code> — full script</summary>

```python
"""Functional vs non-functional requirements, and a lint for vague NFRs.

    uv run python 00_requirements.py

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

</details>

```text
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

### 2. Sizing the workload

**The idea:** architecture is argued with numbers. This script does the
arithmetic for the document platform, and the numbers change the answer - they
rule out microservices and they justify a worker pool.

```bash
uv run python 01_sizing.py
```

<details>
<summary><code>01_sizing.py</code> — full script</summary>

```python
"""Sizing the document platform: the arithmetic behind the architecture.

    uv run python 01_sizing.py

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

</details>

```text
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

### 3. A weighted decision matrix

**The idea:** the CTO wants microservices. The script does not argue with the
CTO - it scores three options against today's assumptions, then re-scores
them against the assumptions we expect in eighteen months. The winner
changes, and that is the lesson.

```bash
uv run python 02_decision_matrix.py
```

<details>
<summary><code>02_decision_matrix.py</code> — full script</summary>

```python
"""A weighted decision matrix, and what happens when the assumptions change.

    uv run python 02_decision_matrix.py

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

</details>

```text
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

### 4. Ports and dependency rules

**The idea:** hexagonal architecture is a claim that the core does not know
its adapters. The script makes the claim, checks it with `inspect.getsource`,
and then checks the import direction of a package layout - showing a layout
that passes and the same project after a deadline, which does not.

```bash
uv run python 03_hexagonal.py
```

<details>
<summary><code>03_hexagonal.py</code> — full script</summary>

```python
"""Hexagonal architecture: the core does not know its adapters.

    uv run python 03_hexagonal.py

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

</details>

```text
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

### 5. What the labs show

- **The lint in section 1 is a review technique, not a tool.** "Where is the
  number?" is the question to ask in every requirements review.
- **The arithmetic in section 2 is the argument.** 2.67 requests per second
  and $152 a month of tokens rule out microservices; 80 minutes of work in a
  60-minute peak hour justifies a worker pool.
- **The matrix in section 3 is how you answer a CTO.** Not "yes" or "no" -
  "here are the criteria, here is the score, which weights are wrong?".
- **The check in section 4 is how you keep an architecture.** A rule that is
  only written down is a rule that gets broken.


---

## 13. What to take away

- **A solution architect starts with the problem.** The technology is the last
  step, and choosing it first is how you end up defending a decision you never
  made.
- **A non-functional requirement is a number, a unit and a condition.** If you
  cannot write it that way, you do not understand it well enough to design for
  it.
- **Every requirement maps to a decision.** "Two minutes per document" is why
  there is a queue; "500 concurrent users" is why there is a connection pool.
- **The numbers decide the architecture.** 2.67 requests per second and $152 a
  month of tokens do not justify microservices. 80 minutes of work in a
  60-minute peak hour does justify a worker pool.
- **Monolith, modular monolith and microservices are answers to different
  questions.** Ask which question is actually being asked.
- **Ports and adapters are about testability.** The core imports nothing, so
  the business rules are tested in milliseconds - and the boundary can be
  checked in CI.
- **Every decision has a cost, and the cost is what you say out loud.** "I
  chose pgvector because the sizing says 6 GB, and I will revisit at 20M
  chunks" is a complete answer.

### Tomorrow - Day 2

Domain modelling and use cases: turning the requirements catalogue into a
model the business recognises, and writing use cases that are worth testing.

---

**Continue:** [Day 2: System Design Fundamentals](/system-design/03-system-design-fundamentals/) - scaling, load balancing, caching, rate limiting and capacity planning. The four Day 1 lab scripts are in [section 12](#12-labs) above.

---
title: "Day 5: End-to-End Solution Architecture"
description: Requirements engineering and measurable NFRs, C4 modelling, logical and deployment architecture, security, reliability, observability, cost estimation, ADRs, and the solution architecture document
date: 2026-12-23
sidebar:
  order: 13
---

# Day 5: End-to-End Solution Architecture

> **Audience:** A Python developer moving into a senior / architect role who has to turn a business problem into a complete technical architecture, document it, and defend the decisions in an architecture review or interview. Senior / Architect level, Day 5 of 20.
>
> **Time:** about 9 hours.

Part of [the 20-Day Architecture Sprint](/system-design/00-course-map/).

**Today's objective:** Learn how to take a business problem, convert it into a technical architecture, make technology decisions, document the design, and defend your decisions in an architecture review or interview.

Days 1–4 covered architecture fundamentals, system design, distributed systems and databases. Today, we bring those concepts together.

By the end of today, you should be able to answer this interview question confidently:

> "You are the solution architect. A customer wants to build an enterprise AI-powered document intelligence platform. How would you design the complete solution?"

---

## Table of Contents

1. [The solution architect's responsibility](#1-the-solution-architects-responsibility)
2. [Convert requirements into measurable NFRs](#2-convert-requirements-into-measurable-nfrs)
3. [Architecture modelling – C4 Model](#3-architecture-modelling--c4-model)
4. [Design the complete architecture](#4-design-the-complete-architecture)
5. [Technology selection and trade-offs](#5-technology-selection-and-trade-offs)
6. [Security architecture](#6-security-architecture)
7. [Reliability and resilience architecture](#7-reliability-and-resilience-architecture)
8. [Deployment architecture](#8-deployment-architecture)
9. [Observability architecture](#9-observability-architecture)
10. [Cost estimation and capacity planning](#10-cost-estimation-and-capacity-planning)
11. [Architecture Decision Records (ADR)](#11-architecture-decision-records-adr)
12. [Solution Architecture Document (SAD)](#12-solution-architecture-document-sad)
13. [Practical project – Design the enterprise platform](#13-practical-project--design-the-enterprise-platform)
14. [Interview preparation – Architecture questions](#14-interview-preparation--architecture-questions)
15. [One interview challenge – Let's do it interactively](#15-one-interview-challenge--lets-do-it-interactively)
16. [Suggested study schedule for Day 5](#16-suggested-study-schedule-for-day-5)
17. [What you should be able to do after Day 5](#17-what-you-should-be-able-to-do-after-day-5)

---

## 1. The solution architect's responsibility

A solution architect is not simply someone who knows many technologies.

A solution architect translates business objectives into a technical solution that is:

- Functionally correct.
- Scalable and reliable.
- Secure and compliant.
- Maintainable and operable.
- Financially viable.
- Aligned with the organisation's technology strategy.

Consider this business request:

> "We want to build an AI-powered platform where employees can upload documents, ask questions about them, and receive answers with citations."

A developer might immediately suggest:

- FastAPI
- LangChain
- PostgreSQL
- pgvector
- Redis
- React

An architect should not start there.

First, understand the business problem.

### 1.1 Ask the right questions

**Business questions**

1. Who are the users?
2. What business problem are we solving?
3. How many customers or organisations will use the platform?
4. What is the expected business value?
5. Is this an internal application or a commercial SaaS product?
6. What is the expected budget and delivery timeline?

**Functional questions**

1. Which document formats are supported?
2. Can users upload documents in bulk?
3. Can users search across multiple documents?
4. Should answers include citations?
5. Can users share documents with other users?
6. Do we need conversation history?
7. Do we need audit trails?

**Non-functional questions**

1. How many concurrent users?
2. What is the expected response time?
3. What is the availability requirement?
4. What is the maximum document-processing time?
5. What are the data-retention requirements?
6. Does the platform need to support air-gapped deployments?
7. What are the disaster recovery requirements?

**Architect's responsibility:** Convert vague requirements into measurable architectural constraints.

---

## 2. Convert requirements into measurable NFRs

NFR means Non-Functional Requirement.

A requirement such as "the system should be fast" is not useful until we quantify it.

Consider these example requirements for our document intelligence platform:

| Requirement              | Target                             |
| ------------------------ | ---------------------------------- |
| Availability             | 99.9%                              |
| API latency              | P95 below 300 ms for ordinary APIs |
| AI response time         | P95 below 8 seconds                |
| Concurrent users         | 5,000                              |
| Document volume          | 10 million                         |
| Tenant isolation         | Strict isolation                   |
| Recovery Point Objective | 15 minutes                         |
| Recovery Time Objective  | 1 hour                             |
| Security                 | Encryption in transit and at rest  |

These are illustrative targets, not universal recommendations.

### 2.1 Understand availability mathematically

Availability:

$$
\text{Availability} = \frac{\text{Uptime}}{\text{Total Time}}
$$

Approximate annual downtime:

| Availability | Annual downtime    |
| ------------ | ------------------ |
| 99%          | 3.65 days          |
| 99.9%        | 8 hours 46 minutes |
| 99.95%       | 4 hours 23 minutes |
| 99.99%       | 52.6 minutes       |
| 99.999%      | 5.26 minutes       |

An architect must understand that moving from 99.9% to 99.99% can significantly increase infrastructure and operational costs.

### 2.2 Understand RPO and RTO

**RPO – Recovery Point Objective**

Maximum acceptable data loss measured in time.

Example: RPO of 15 minutes means the organisation accepts losing at most 15 minutes of recent data.

**RTO – Recovery Time Objective**

Maximum acceptable time to restore the service.

Example: RTO of 1 hour means the service should be restored within one hour after a disaster.

**Interview question:** If a customer requires RPO = 0 and RTO = 5 minutes, what architectural and operational implications would you investigate?

Think about synchronous replication, failover automation, backups, dependencies and the actual failure scenarios covered.

---

## 3. Architecture modelling – C4 Model

The C4 model is an excellent way to communicate architecture at different levels of abstraction.

C4 stands for:

1. Context
2. Containers
3. Components
4. Code

You don't need to show all four levels in every architecture document. Select the levels that help your audience understand the design.

### 3.1 Level 1 – System Context Diagram

This explains the system's relationship with users and external systems.

Reference diagram: [System context diagram | C4 model](https://images.openai.com/static-rsc-4/9fYHbefVR3-muiZkDFlOdy0mAJgeUJqreqa1FvTSpfalh3Bws02Lq7QC17AtYqUiIV5XLgHrUJNVE1HSPzr8J2OuGdfK8Ge-oJRNrgu0I3J2gONQBxLCA-KDyXaH6Xbr2IJfu7Cpd1mfPbGiT6N_Fd8T5oIkMnnxOG1w0KCI9rs?purpose=inline) and [c4model.com](https://c4model.com/diagrams/system-context?utm_source=chatgpt.com).

For our example:

- Employees use the document intelligence platform.
- Administrators manage users and permissions.
- The platform interacts with an identity provider.
- The platform uses an LLM provider.
- The platform may integrate with enterprise document storage.

The key question:

**What is inside our system boundary, and what is outside it?**

```mermaid
flowchart LR
    Emp["Employees"] --> Platform["Document Intelligence Platform"]
    Admin["Administrators"] --> Platform
    Platform --> IdP["Identity Provider"]
    Platform --> LLM["LLM Provider"]
    Platform --> Storage["Enterprise Document Storage"]
```

### 3.2 Level 2 – Container Diagram

A container in C4 does not necessarily mean a Docker container. It means a separately deployable or executable unit, such as an application, database or message broker.

Reference diagram: [Mastering Software Architecture Visualization: A Comprehensive Guide to C4 Container Diagrams](https://images.openai.com/static-rsc-4/r7-LmP6LIHdb1Q15sNLroljGwscwwOPjJbiaUj5HKhpfokzt69b5EoEbw0HX_fgh6QFNmZog8m3I_IY3neE9GwhunP5TLTxbHJPy189ts3akabhV_8wvOgonGrKyHZ_ereOQoMxfAilarGDoRPQFQiYQYaKLxRy_WMoe9Bf3A_A?purpose=inline) and [visual-paradigm.com](https://www.visual-paradigm.com/guide/mastering-software-architecture-visualization-a-comprehensive-guide-to-c4-container-diagrams/?utm_source=chatgpt.com).

Our platform might contain:

| Container                | Responsibility                   |
| ------------------------ | -------------------------------- |
| Web application          | User interface                   |
| API service              | Authentication and business APIs |
| Ingestion worker         | Document processing              |
| Retrieval service        | Document retrieval               |
| AI orchestration service | LLM and agent workflows          |
| PostgreSQL               | Metadata and vectors             |
| Object storage           | Original documents               |
| Redis                    | Cache and temporary state        |
| Message broker           | Asynchronous processing          |

### 3.3 Level 3 – Component Diagram

Now zoom into one container.

For example, the API service:

- Authentication component
- Tenant management component
- Document management component
- Conversation component
- Authorization component
- Repository component

### 3.4 Level 4 – Code

This describes classes, interfaces and implementation details.

You generally don't need a full code-level diagram in an enterprise solution architecture document. Use it when a specific complex component requires deeper explanation.

**Important:** Don't confuse C4 containers with Kubernetes containers. They are different concepts.

---

## 4. Design the complete architecture

Let's design the actual platform.

### 4.1 High-level architecture

Reference: [System Design Deep Dive: How to Design an Enterprise RAG Assistant (like NotionAI)](https://images.openai.com/static-rsc-4/BovIN4JyiGfnORARB9L50hh2q1z8QXXCiB-kHbFgu5Xb6Kt4BEADx6OgBmN1xz3OwOdkE7VhU4fbcR9_lc0M4-YNCDGdUmI995snP5iqwcIEkaVQvGL1KdoXL0zvr7IT9VZ2VzawLEqbaM7ZSJmgCx6vt6l08cdLLuAdCRWiF0o?purpose=inline) and [linkedin.com](https://www.linkedin.com/pulse/system-design-deep-dive-how-enterprise-rag-assistant-like-chaskar-guysc?utm_source=chatgpt.com).

The following is our proposed logical architecture:

**Users / Enterprise Applications**

Web UI, API clients, integrations

**Load Balancer / API Gateway**

TLS, authentication, rate limiting, routing

**API Service**

Document APIs, users, tenants, conversations

**AI Orchestration**

Retrieval, prompts, agents, LLM calls

**Data and Messaging Layer**

PostgreSQL + pgvector · Object storage · Redis · Message broker

**External / Infrastructure Services**

LLM provider · Identity provider · Monitoring · Backup and recovery

This is a logical architecture. We will refine it into deployment architecture later.

```mermaid
flowchart TB
    Users["Users / Enterprise Applications<br/>Web UI, API clients, integrations"]
    LB["Load Balancer / API Gateway<br/>TLS, authentication, rate limiting, routing"]
    API["API Service<br/>Document APIs, users, tenants, conversations"]
    AI["AI Orchestration<br/>Retrieval, prompts, agents, LLM calls"]
    Data["Data and Messaging Layer<br/>PostgreSQL + pgvector · Object storage · Redis · Message broker"]
    Ext["External / Infrastructure Services<br/>LLM provider · Identity provider · Monitoring · Backup and recovery"]

    Users --> LB --> API
    API --> AI
    API --> Data
    AI --> Data
    AI --> Ext
```

### 4.2 Document ingestion flow

Let's understand how a document moves through the system.

1. User uploads a document.
2. API validates the request and authorisation.
3. Original document is stored in object storage.
4. Metadata and ingestion status are stored in PostgreSQL.
5. An ingestion event is published.
6. A worker extracts text.
7. Text is divided into chunks.
8. Embeddings are generated.
9. Chunks and vectors are persisted.
10. Document status is updated.

Example:

```plaintext
POST /documents
      |
      v
Validate request and permissions
      |
      v
Store original document
      |
      v
Create document metadata
      |
      v
Publish ingestion event
      |
      v
Worker extracts text
      |
      v
Chunk document
      |
      v
Generate embeddings
      |
      v
Store chunks and vectors
      |
      v
Mark document as READY
```

```mermaid
flowchart TB
    A["POST /documents"] --> B["Validate request and permissions"]
    B --> C["Store original document"]
    C --> D["Create document metadata"]
    D --> E["Publish ingestion event"]
    E --> F["Worker extracts text"]
    F --> G["Chunk document"]
    G --> H["Generate embeddings"]
    H --> I["Store chunks and vectors"]
    I --> J["Mark document as READY"]
```

**Architectural decision:** Document ingestion should be asynchronous.

Why?

- Document extraction may take several seconds or minutes.
- Embedding generation can be expensive.
- The user should not have to hold an HTTP connection open.
- Workers can scale independently.
- Failed jobs can be retried.

The API can return `202 Accepted` with a document ID and processing status.

### 4.3 Query flow

When a user asks:

"Summarise our employee leave policy."

The flow could be:

1. Authenticate user.
2. Resolve tenant and user permissions.
3. Convert question into an embedding.
4. Retrieve relevant document chunks.
5. Apply tenant and document-level filters.
6. Construct the LLM prompt.
7. Generate an answer.
8. Return citations and response metadata.
9. Record telemetry and audit events.

Important architectural consideration:

**Authorisation must happen during retrieval, not only at the API entry point.**

Otherwise, a user might receive information from documents they are not authorised to access.

```mermaid
flowchart TB
    A["Authenticate user"] --> B["Resolve tenant and user permissions"]
    B --> C["Convert question into an embedding"]
    C --> D["Retrieve relevant document chunks"]
    D --> E["Apply tenant and document-level filters"]
    E --> F["Construct the LLM prompt"]
    F --> G["Generate an answer"]
    G --> H["Return citations and response metadata"]
    H --> I["Record telemetry and audit events"]
```

---

## 5. Technology selection and trade-offs

An architect must justify technology choices instead of choosing tools because they are popular.

Let's evaluate our stack.

| Layer            | Proposed technology                | Reason                                                |
| ---------------- | ---------------------------------- | ----------------------------------------------------- |
| Backend          | FastAPI                            | Python ecosystem and API development                  |
| Database         | PostgreSQL                         | Relational consistency and mature ecosystem           |
| Vector search    | pgvector                           | Keep metadata and vector retrieval together initially |
| Cache            | Redis                              | Low-latency cache and temporary state                 |
| Object storage   | S3-compatible storage              | Large document storage                                |
| Messaging        | SQS / RabbitMQ / Kafka             | Asynchronous processing based on deployment needs     |
| AI orchestration | LangGraph                          | Explicit stateful workflows                           |
| Embeddings       | Sentence Transformers / hosted API | Model flexibility                                     |
| Deployment       | Kubernetes                         | Workload orchestration and scaling                    |
| Observability    | OpenTelemetry                      | Traces, metrics and logs                              |

These are proposed choices, not mandatory technologies.

### 5.1 Why PostgreSQL + pgvector?

Advantages:

- Relational data and vector data in one database.
- Transactions between related metadata operations.
- SQL filtering.
- Familiar backup and recovery tooling.
- Less operational complexity for an initial deployment.

Potential limitations:

- Very large vector workloads may require specialised infrastructure.
- Vector indexes and relational indexes need careful tuning.
- Heavy ingestion can affect query performance.
- Multi-tenant filtering requires careful indexing and authorisation design.

### 5.2 Why not immediately use microservices?

Suppose we start with 15 microservices.

We introduce:

- Network communication.
- Distributed tracing.
- Service discovery.
- Deployment complexity.
- More failure points.
- Data consistency challenges.
- Additional operational overhead.

A modular monolith may be the better starting point.

You can split independently deployable services when scaling requirements, ownership boundaries or release independence justify it.

**Architectural principle:** Introduce complexity to solve a demonstrated problem, not a hypothetical one.

### 5.3 Build vs Buy vs Integrate

For each capability, evaluate whether to:

- Build it internally.
- Buy an existing commercial solution.
- Integrate an open-source or third-party component.

For example:

| Capability       | Possible decision                            |
| ---------------- | -------------------------------------------- |
| Authentication   | Integrate enterprise identity provider       |
| Document parsing | Buy or integrate existing libraries          |
| AI orchestration | Build using established frameworks           |
| Vector search    | Use pgvector initially                       |
| Monitoring       | Integrate an existing observability platform |

Evaluate total cost of ownership, vendor lock-in, data residency, support, customisation and operational burden.

---

## 6. Security architecture

Security is not something to add at the end.

It must be designed into the architecture.

### 6.1 Authentication vs Authorisation

**Authentication:** Who are you?

**Authorisation:** What are you allowed to do?

Example:

A user successfully authenticates through the enterprise identity provider.

However, that does not automatically mean they can access every document in the tenant.

You need authorisation at multiple levels:

- Tenant-level access.
- User-level access.
- Role-based permissions.
- Document-level permissions.
- API-level permissions.

### 6.2 Security layers

**Network security**

- TLS
- Network segmentation
- Private subnets
- Firewall rules

**Identity security**

- OAuth 2.0 / OpenID Connect
- Role-based access control
- Short-lived access tokens
- Service identities

**Data security**

- Encryption at rest
- Encryption in transit
- Tenant isolation
- Secrets management
- Retention and deletion policies

**AI-specific security**

- Prompt injection protection
- Sensitive data filtering
- Tool permission boundaries
- Retrieval authorisation
- Output validation

### 6.3 Multi-tenant isolation

Suppose there are 500 customers using the platform.

Customer A must never access Customer B's documents.

Possible approaches:

1. Separate database per tenant.
2. Separate schema per tenant.
3. Shared schema with `tenant_id`.
4. Hybrid model for high-value or regulated tenants.

For a shared PostgreSQL database, you could use Row-Level Security (RLS), application-level authorisation and tenant-aware indexes.

Do not rely only on a frontend filter or a tenant ID supplied by the user.

The server must establish the authenticated tenant context and enforce it consistently.

### 6.4 Threat modelling

Learn the STRIDE model:

| Threat                 | Meaning                       | Example                       |
| ---------------------- | ----------------------------- | ----------------------------- |
| Spoofing               | Pretending to be someone else | Stolen credentials            |
| Tampering              | Modifying data                | Changing a document           |
| Repudiation            | Denying an action             | No audit trail                |
| Information disclosure | Exposing data                 | Cross-tenant document leakage |
| Denial of service      | Making service unavailable    | API flooding                  |
| Elevation of privilege | Gaining higher permissions    | User becoming admin           |

For today's assignment, identify at least one threat for each category.

---

## 7. Reliability and resilience architecture

A system is not reliable just because every service is running.

It must continue operating when dependencies fail.

### 7.1 Failure scenarios

Consider these scenarios:

- PostgreSQL becomes unavailable.
- Redis becomes unavailable.
- LLM provider times out.
- Message broker is unavailable.
- A worker crashes while processing a document.
- A network partition occurs.
- An embedding model returns invalid output.

For each failure, decide:

1. What does the user experience?
2. Can the operation be retried?
3. Is the operation idempotent?
4. Is there a fallback?
5. How is the failure detected?
6. How does the system recover?

### 7.2 Example resilience strategy

| Component      | Failure strategy                       |
| -------------- | -------------------------------------- |
| API service    | Multiple replicas and health checks    |
| PostgreSQL     | HA configuration, backups, PITR        |
| Redis          | Replication or graceful degradation    |
| Message broker | Durable messages and retry policy      |
| Worker         | Retry, idempotency, dead-letter queue  |
| LLM provider   | Timeout, bounded retry, fallback model |
| Object storage | Replication and backup policy          |

### 7.3 Graceful degradation

Imagine the LLM provider is unavailable.

Should the entire platform stop working?

Not necessarily.

Possible behaviour:

- Users can still upload documents.
- Documents can still be queued for processing.
- Metadata and document management APIs continue working.
- Search functionality may remain available if it does not require the unavailable LLM.
- AI-generated answers return a controlled temporary-unavailability response.

This is graceful degradation.

---

## 8. Deployment architecture

Logical architecture tells us what components exist.

Deployment architecture tells us where and how they run.

Reference: [Surviving 10K Concurrent Users: The Ultimate DevOps Scaling Playbook | by Zudonu Osomudeya | Medium](https://images.openai.com/static-rsc-4/bTeNW7ZoEACOXP1eN-R7Psw_tw8fDbCtpKB7RGKSV4XWVU4S5DOuwxEvTP7FK_A6SZo9Il8qLurdlBQamaMHcjz8nIPQilSsJyIUWnkNKsBts8fRC6fcSqVhIKtpoWtqDdyQzaeNsEzs92TsP3nIN-LT3MhFq4Mx-tLNA4Guf5I?purpose=inline) and [medium.com](https://medium.com/%40osomudeyazudonu/surviving-10k-concurrent-users-the-ultimate-devops-scaling-playbook-6e2d61c089d4?utm_source=chatgpt.com).

Example production deployment:

| Component        | Deployment                                  |
| ---------------- | ------------------------------------------- |
| API              | Kubernetes deployment, multiple replicas    |
| AI orchestration | Separate deployment                         |
| Ingestion worker | Independently scalable deployment           |
| PostgreSQL       | Managed database or dedicated HA deployment |
| Redis            | Managed or HA deployment                    |
| Message broker   | Managed or clustered deployment             |
| Object storage   | Cloud or enterprise S3-compatible storage   |
| Observability    | Centralised metrics, logs and traces        |

### 8.1 Stateless vs stateful services

Stateless services:

- API servers.
- Retrieval APIs.
- Some orchestration services.

Stateful services:

- PostgreSQL.
- Redis, depending on usage.
- Kafka or other persistent brokers.
- Object storage.

Stateless services are generally easier to scale horizontally.

Stateful services require additional consideration around persistence, replication, recovery and data consistency.

### 8.2 Scaling strategy

For example:

- Scale API replicas based on CPU, memory and request rate.
- Scale workers based on queue depth and processing latency.
- Scale embedding workers based on throughput and GPU availability.
- Scale retrieval based on query volume and database performance.

Do not scale everything based on CPU alone.

---

## 9. Observability architecture

You cannot operate a production system effectively if you cannot understand what it is doing.

Three pillars:

**Logs**

What happened?

**Metrics**

How much / how often?

**Traces**

Where did time go?

### 9.1 Metrics to monitor

**API**

- Request rate.
- Error rate.
- P50, P95 and P99 latency.
- CPU and memory utilisation.

**Database**

- Active connections.
- Query latency.
- Lock waits.
- Cache hit ratio.
- Replication lag.

**Message broker**

- Queue depth.
- Consumer lag.
- Retry count.
- Dead-letter messages.

**AI system**

- LLM latency.
- Token consumption.
- Cost per request.
- Retrieval latency.
- Retrieval relevance.
- Tool execution failures.
- Hallucination and groundedness evaluation metrics.

For AI systems, infrastructure health alone is insufficient. You also need to monitor answer quality.

---

## 10. Cost estimation and capacity planning

A solution architect must understand the financial implications of their architecture.

Suppose we have:

- 5,000 concurrent users.
- 100,000 AI queries per day.
- Average 3,000 input tokens per query.
- Average 500 output tokens per query.

Daily token consumption:

$$
\text{Input} = 100{,}000 \times 3{,}000 = 300\text{M}
$$

$$
\text{Output} = 100{,}000 \times 500 = 50\text{M}
$$

Monthly, assuming 30 days:

- Input: 9 billion tokens.
- Output: 1.5 billion tokens.

If an LLM provider charges different rates for input and output tokens:

$$
\text{MonthlyCost} = (\text{InputTokens} \times \text{InputRate}) + (\text{OutputTokens} \times \text{OutputRate})
$$

Use the provider's actual pricing and account for caching, retries, model selection and traffic variation.

### 10.1 Cost optimisation opportunities

- Use smaller models for simpler tasks.
- Cache reusable results where safe.
- Reduce unnecessary prompt context.
- Use semantic retrieval instead of passing entire documents.
- Batch embedding requests.
- Use asynchronous processing.
- Route requests to models based on complexity.
- Monitor token consumption per tenant.

**Architect's mindset:** The cheapest architecture is not necessarily the best architecture. The objective is to meet business requirements at an acceptable total cost.


### 10.2 Runnable lab — `day5_numbers.py`

Save this script as `day5_numbers.py` and run it. It turns the numbers in this
section into output you can defend: the downtime budget behind 99.9%, the daily
and monthly token volumes, and the monthly token cost at the rates you pass in.

```bash
uv run python day5_numbers.py
```

<details>
<summary><code>day5_numbers.py</code> — full script</summary>

```python
"""Day 5 lab: availability, token volume and LLM cost for the platform.

    uv run python day5_numbers.py

The defaults match the enterprise document intelligence platform used in the
Day 5 lesson. Pass --input-rate and --output-rate using your provider's actual
price per million tokens.
"""

from __future__ import annotations

import argparse


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--availability", type=float, default=99.9,
                        help="availability target as a percentage (default: 99.9)")
    parser.add_argument("--queries-per-day", type=int, default=100_000)
    parser.add_argument("--input-tokens", type=int, default=3_000,
                        help="average input tokens per AI query")
    parser.add_argument("--output-tokens", type=int, default=500,
                        help="average output tokens per AI query")
    parser.add_argument("--input-rate", type=float, default=3.0,
                        help="USD per million input tokens (example default: 3.0)")
    parser.add_argument("--output-rate", type=float, default=15.0,
                        help="USD per million output tokens (example default: 15.0)")
    parser.add_argument("--days-per-month", type=int, default=30)
    return parser.parse_args()


def main() -> None:
    args = parse_args()

    downtime_fraction = 1 - args.availability / 100
    annual_minutes = 365 * 24 * 60 * downtime_fraction
    monthly_minutes = args.days_per_month * 24 * 60 * downtime_fraction

    print(f"== Availability target: {args.availability:g}% ==")
    print(f"  annual downtime budget : {annual_minutes / 60:.2f} hours "
          f"({annual_minutes:.1f} minutes)")
    print(f"  monthly downtime budget: {monthly_minutes:.1f} minutes "
          f"({args.days_per_month}-day month)")
    print()

    daily_input = args.queries_per_day * args.input_tokens
    daily_output = args.queries_per_day * args.output_tokens
    monthly_input = daily_input * args.days_per_month
    monthly_output = daily_output * args.days_per_month
    monthly_cost = (
        monthly_input / 1_000_000 * args.input_rate
        + monthly_output / 1_000_000 * args.output_rate
    )

    print(f"== AI query volume: {args.queries_per_day:,} queries/day ==")
    print(f"  average rate            : {args.queries_per_day / 86_400:.2f} queries/sec")
    print(f"  daily input tokens      : {daily_input / 1_000_000:.2f}M")
    print(f"  daily output tokens     : {daily_output / 1_000_000:.2f}M")
    print(f"  monthly input tokens    : {monthly_input / 1_000_000_000:.2f}B")
    print(f"  monthly output tokens   : {monthly_output / 1_000_000_000:.2f}B")
    print(f"  monthly token cost      : ${monthly_cost:,.2f}")
    print("  (using the rates passed with --input-rate and --output-rate)")
    print()

    print("== What the numbers say ==")
    print(f"  99.9% allows about {monthly_minutes:.0f} minutes of downtime per month;")
    print("  an error budget is a design input, not a slogan.")
    print(f"  {args.queries_per_day / 86_400:.2f} queries/sec on average is small;")
    print("  the architecture is driven by peaks, ingestion and data volume.")


if __name__ == "__main__":
    main()
```

</details>

Example run with the default targets and example token rates:

```text
== Availability target: 99.9% ==
  annual downtime budget : 8.76 hours (525.6 minutes)
  monthly downtime budget: 43.2 minutes (30-day month)

== AI query volume: 100,000 queries/day ==
  average rate            : 1.16 queries/sec
  daily input tokens      : 300.00M
  daily output tokens     : 50.00M
  monthly input tokens    : 9.00B
  monthly output tokens   : 1.50B
  monthly token cost      : $49,500.00
  (using the rates passed with --input-rate and --output-rate)

== What the numbers say ==
  99.9% allows about 43 minutes of downtime per month;
  an error budget is a design input, not a slogan.
  1.16 queries/sec on average is small;
  the architecture is driven by peaks, ingestion and data volume.
```

Pass your provider's actual rates with `--input-rate` and `--output-rate`
(USD per million tokens). The script also accepts `--availability`,
`--queries-per-day`, `--input-tokens` and `--output-tokens`.

---

## 11. Architecture Decision Records (ADR)

Every important architecture decision should have a documented rationale.

An ADR captures:

- Context.
- Decision.
- Alternatives considered.
- Consequences.
- Status.

### Example: Choosing PostgreSQL + pgvector

Accepted – Example

**ADR-001: Use PostgreSQL with pgvector for initial vector storage**

**Context**

The platform needs relational metadata, tenant-level filtering and vector similarity search.

**Decision**

Use PostgreSQL with pgvector for the initial release.

**Alternatives**

- Dedicated vector database.
- Elasticsearch / OpenSearch vector search.
- Separate relational and vector databases.

**Reasons**

- Reduces operational complexity.
- Supports SQL filtering.
- Keeps metadata and vectors in one platform.
- Leverages existing PostgreSQL operational expertise.

**Consequences**

- Simpler initial deployment.
- Requires vector index and query performance monitoring.
- May need migration to a dedicated vector system as scale or workload characteristics evolve.

### Why ADRs matter

Six months later, someone might ask:

"Why did we choose pgvector instead of a dedicated vector database?"

An ADR gives the team the original reasoning and trade-offs.

---

## 12. Solution Architecture Document (SAD)

A Solution Architecture Document is one of the most important deliverables for a solution architect.

A typical structure:

| Section                     | Content                                           |
| --------------------------- | ------------------------------------------------- |
| 1. Executive summary        | Business problem and proposed solution            |
| 2. Scope                    | In-scope and out-of-scope                         |
| 3. Requirements             | Functional and non-functional                     |
| 4. Assumptions              | Known assumptions and constraints                 |
| 5. Context diagram          | System boundaries and external actors             |
| 6. Logical architecture     | Services and relationships                        |
| 7. Data architecture        | Database, storage and data flows                  |
| 8. Integration architecture | APIs, events and external systems                 |
| 9. Security architecture    | Authentication, authorisation and data protection |
| 10. Deployment architecture | Infrastructure and deployment topology            |
| 11. Reliability             | HA, DR, backup and recovery                       |
| 12. Observability           | Logs, metrics, traces and alerts                  |
| 13. Technology decisions    | Selected technologies and ADRs                    |
| 14. Risks                   | Risks, mitigation and dependencies                |
| 15. Cost estimation         | Infrastructure and operational costs              |
| 16. Migration plan          | Delivery phases and rollout strategy              |

This is the kind of document you should be able to produce and defend in a senior architecture interview.

---

## 13. Practical project – Design the enterprise platform

Main Day 5 assignment.

Now you will apply everything from Days 1–5.

### Business scenario

A company wants to build a multi-tenant enterprise AI document intelligence platform.

Requirements:

| Parameter        | Requirement                             |
| ---------------- | --------------------------------------- |
| Customers        | 500 organisations                       |
| Users            | 100,000                                 |
| Concurrent users | 5,000                                   |
| Documents        | 10 million                              |
| Document formats | PDF, DOCX, XLSX, TXT                    |
| AI queries       | 100,000 per day                         |
| Availability     | 99.9%                                   |
| API latency      | P95 below 300 ms for ordinary APIs      |
| AI response      | P95 below 8 seconds                     |
| Deployment       | Cloud and customer-managed environments |
| Security         | Strict tenant isolation                 |
| Processing       | Asynchronous ingestion                  |
| Recovery         | RPO 15 minutes, RTO 1 hour              |

### Your deliverables

**Task 1 – Requirements**

Write down:

- Functional requirements.
- Non-functional requirements.
- Business assumptions.
- Technical constraints.

**Task 2 – Architecture diagrams**

Prepare:

- C4 Level 1 – Context diagram.
- C4 Level 2 – Container diagram.
- Deployment architecture diagram.

**Task 3 – Component design**

Define:

- API service.
- Ingestion worker.
- AI orchestration service.
- Retrieval service.
- Database.
- Messaging layer.
- Object storage.

**Task 4 – Technology selection**

Select technologies and explain why.

**Task 5 – Security**

Explain:

- Authentication.
- Authorisation.
- Tenant isolation.
- Document-level access control.
- Encryption.
- Audit logging.

**Task 6 – Reliability**

Explain how you handle:

- Database failure.
- Message broker failure.
- LLM provider failure.
- Worker crash.
- Network partition.

**Task 7 – Cost**

Estimate the main cost categories:

- Compute.
- Database.
- Storage.
- Messaging.
- LLM.
- Monitoring.

**Task 8 – Architecture decisions**

Write at least five ADRs.

---

## 14. Interview preparation – Architecture questions

These are the questions I expect a senior solution architect to reason through.

1. When would you choose a modular monolith over microservices?
2. How do you design a multi-tenant SaaS platform with strict data isolation?
3. How do you achieve 99.99% availability?
4. How would you design a platform that supports both cloud and air-gapped deployments?
5. How do you decide between Kafka, RabbitMQ and Redis Streams?
6. How do you prevent a single external LLM provider from becoming a single point of failure?
7. How do you design an architecture that can scale from 100 to 100,000 users?
8. How do you estimate infrastructure costs before implementation?
9. How do you handle conflicting requirements, such as low latency and strong consistency?
10. How do you communicate architecture trade-offs to non-technical stakeholders?

---

## 15. One interview challenge – Let's do it interactively

Architecture interview.

**Scenario**

You have designed an AI-powered document platform using PostgreSQL, pgvector, Redis, FastAPI and an LLM provider.

Six months after launch, the business reports:

- Customer count has increased significantly.
- AI query latency has increased from 3 seconds to 15 seconds.
- PostgreSQL CPU is consistently above 90%.
- Some customers report slow document ingestion.
- Infrastructure costs have doubled.

**You are the solution architect.**

What would you do?

Don't jump immediately to adding more servers or introducing microservices.

Structure your response around:

1. Investigation.
2. Root-cause analysis.
3. Short-term mitigation.
4. Long-term architectural changes.
5. Cost optimisation.

---

## 16. Suggested study schedule for Day 5

| Time       | Activity                          |
| ---------- | --------------------------------- |
| 1 hour     | Requirements engineering and NFRs |
| 1.5 hours  | C4 architecture modelling         |
| 1.5 hours  | End-to-end architecture design    |
| 1 hour     | Security and reliability          |
| 1 hour     | Deployment and observability      |
| 1 hour     | Cost estimation and ADRs          |
| 1.5 hours  | Practical architecture assignment |
| 30 minutes | Interview challenge               |

---

## 17. What you should be able to do after Day 5

You should now be able to take a business problem and produce a complete first-pass solution architecture, including:

- Requirements and NFRs.
- C4 diagrams.
- Logical and deployment architecture.
- Technology selection and trade-offs.
- Security and reliability design.
- Cost estimation.
- ADRs and a Solution Architecture Document.

**My recommendation:** Don't rush to Day 6 without attempting the architecture assignment. The objective is not to memorise architecture terminology; it is to develop the ability to make and defend architecture decisions.

Start by answering the interview challenge in [Section 15](#15-one-interview-challenge--lets-do-it-interactively). I'll review your response as an architecture interviewer, identify gaps, and challenge your decisions one at a time.

---

**Continue:** [The 20-Day Architecture Sprint](/system-design/00-course-map/) - Day 6, [Agentic AI Fundamentals and Architecture](/agents/agentic-ai-fundamentals/).

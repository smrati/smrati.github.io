---
title: The 20-Day Architecture Sprint
description: Twenty days from requirements to distributed systems - one topic a day, each with a lab and an interview question
date: 2026-12-10
sidebar:
  order: 2
---

# The 20-Day Architecture Sprint

> **Audience:** A Python developer who wants to be able to design a system and defend the design in an interview.

Twenty days, twenty topics, roughly eight hours each. Every day has the same
shape:

1. **The concept** - what it is, when it applies, and how it fails.
2. **A lab** - a script you run, so the numbers in the lesson are measured rather than remembered.
3. **An assignment** - a design problem with no single right answer.
4. **An interview question** - answered out loud, because reading about an answer is not the same as producing one.

The sprint is ordered. Day 1 asks what you are building. Day 20 asks you to
defend the whole thing.

---

## Table of Contents

1. [How the sprint is built](#1-how-the-sprint-is-built)
2. [The days so far](#2-the-days-so-far)
3. [Day 1 to Day 9](#3-day-1-to-day-9)
4. [The rules](#4-the-rules)

---

## 1. How the sprint is built

**Every day's lab code lives in its main article.** Copy a script out of the
lesson, save it with the filename shown, and run it. The Day 1 and Day 2 labs
need nothing but the standard library, so they run offline:

```bash
uv run python 00_requirements.py
```

**The rule that makes the sprint work:** write the answer down. A decision you
cannot write down is a decision you cannot defend, and in an interview the
defending is the whole job.

Each day's design decisions end up as an **Architecture Decision Record** - a
short document with the context, the options, the choice and the consequences.
The sprint collects them. By Day 20 they are a portfolio of reasoning, which is
far more impressive in an interview than a list of technologies.

---

## 2. The days so far

This index lists the days whose articles are published. Future days are added
when their article is written, using that article as the source of truth.

| Day | Topic | What it settles |
| --- | --- | --- |
| 1 | [Solution Architecture Fundamentals](/system-design/01-solution-architecture-fundamentals/) | How a business problem becomes an architecture decision |
| 2 | [System Design Fundamentals](/system-design/03-system-design-fundamentals/) | Scaling, load balancing, caching, rate limiting, and the database bottleneck |
| 3 | [Distributed Systems & Event-Driven Architecture](/system-design/08-distributed-systems-event-driven-architecture/) | Events, brokers, delivery semantics, the outbox pattern |
| 4 | [Database Architecture & Advanced PostgreSQL](/system-design/10-database-architecture-and-postgresql/) | PostgreSQL internals, indexing, MVCC, pooling, replication, partitioning, and pgvector |
| 5 | [End-to-End Solution Architecture](/system-design/11-end-to-end-solution-architecture/) | Requirements-to-architecture, C4 diagrams, security, reliability, cost, trade-offs, and the solution design document |
| 6 | [Agentic AI Fundamentals and Architecture](/agents/agentic-ai-fundamentals/) | LLM workflows versus agents, ReAct, tool calling, memory and state, single versus multi-agent, LangGraph, MCP, production concerns |
| 7 | [Advanced RAG: Production-Grade Retrieval Augmented Generation](/rag/advanced-rag/) | Ingestion, chunking, embeddings, pgvector, retrieval strategies, reranking, evaluation and multi-tenant security |
| 8 | [Advanced Agentic AI with LangGraph](/agents/advanced-agentic-ai-langgraph/) | Planning, routing, tool execution, state management, persistence, human approval, error recovery and multi-agent orchestration |
| 9 | [Advanced RAG and Agentic RAG](/rag/agentic-rag/) | Query routing, query transformation, hybrid retrieval, multi-hop reasoning, Graph RAG, agentic retrieval with LangGraph, security, evaluation and production architecture |

**Next up:** Day 10 - Production Agentic AI Systems: agent evaluation, observability, reliability, security, guardrails, human-in-the-loop, model selection, cost optimisation and deployment strategies.

---

## 3. Day 1 to Day 9

**Day 1 - Solution Architecture Fundamentals.**

- The [lesson](/system-design/01-solution-architecture-fundamentals/) - requirements, architectural styles, layered/hexagonal/clean, SOLID, ADRs, and the interview round.
- The labs are in [the lesson, section 12](/system-design/01-solution-architecture-fundamentals/#12-labs) - four runnable scripts: a requirements lint, the sizing arithmetic, a weighted decision matrix, and a hexagonal boundary check.

Day 1 ends with an interview question that has no clean yes or no answer:

> You are appointed as a Solution Architect. The company has a monolithic Python
> application with 30 modules. The CTO asks you to migrate the entire
> application to microservices because they believe microservices are more
> scalable. Would you recommend this migration? Why or why not?

**Day 2 - System Design Fundamentals.**

- The [lesson](/system-design/03-system-design-fundamentals/) - scaling, load balancing, caching, API gateways, rate limiting, sync versus async, database bottlenecks, and capacity estimation.
- The labs are in [the lesson, section 16](/system-design/03-system-design-fundamentals/#16-labs) - a load balancing simulation, the three cache failure modes, a rate limiter comparison, and the capacity arithmetic.

Day 2 ends with this:

> Your FastAPI application handles 500 requests per second on a single server.
> Traffic increases to 5,000 requests per second, and the application starts
> showing high CPU, slow database queries and request timeouts. As a Solution
> Architect, how would you approach this problem?

**Day 3 - Distributed Systems & Event-Driven Architecture.**

- The [lesson](/system-design/08-distributed-systems-event-driven-architecture/) - distributed systems and partial failure, sync versus async, Kafka, SQS, SNS and RabbitMQ, delivery guarantees, idempotency, retries and DLQs, backpressure, circuit breakers, bulkheads, eventual consistency, Saga and the transactional outbox.
- The assignment - design an order processing system, and build a document-processing pipeline with FastAPI and Redis Streams.

Day 3 ends with a payment-processing failure scenario:

> A payment event is published to Kafka. Your consumer receives the event,
> successfully updates the database, but crashes before committing the Kafka
> offset. When the consumer restarts, Kafka delivers the same event again.
> How would you prevent the customer from being charged twice?

**Day 4 - Database Architecture & Advanced PostgreSQL.**

- The [lesson](/system-design/10-database-architecture-and-postgresql/) - PostgreSQL internals and query execution, B-tree, Hash, GIN, GiST and BRIN indexes, MVCC, transactions and isolation levels, locks and deadlocks, connection pooling and PgBouncer, replication and high availability, partitioning and sharding, query tuning, PostgreSQL vs MySQL vs MongoDB, and pgvector for AI applications.
- The assignments - a PostgreSQL performance lab, a database concurrency lab, and an AI database architecture design for a multi-tenant RAG platform.

Day 4 ends with a database architecture scenario:

> You're responsible for a PostgreSQL database powering an enterprise SaaS
> application with 50 million document records, 500 concurrent application
> connections, 90% read traffic, CPU consistently above 90%, some queries
> taking 5–10 seconds, storage growing by 200 GB per month, and a 99.99%
> availability requirement. The CTO asks you to redesign the database
> architecture. How would you investigate the bottleneck, handle connections,
> design HA and recovery, and avoid unnecessary operational complexity?

**Day 5 - End-to-End Solution Architecture.**

- The [lesson](/system-design/11-end-to-end-solution-architecture/) - requirements engineering and measurable NFRs, C4 modelling, logical and deployment architecture, technology selection and trade-offs, security and reliability, observability, cost estimation, ADRs, and the Solution Architecture Document.
- The assignment - design an enterprise AI document intelligence platform for 500 organisations, 100,000 users, 5,000 concurrent users and 10 million documents, with at least five ADRs.

Day 5 ends with a plateau scenario:

> You have designed an AI-powered document platform using PostgreSQL,
> pgvector, Redis, FastAPI and an LLM provider. Six months after launch,
> customer count has increased significantly, AI query latency has increased
> from 3 seconds to 15 seconds, PostgreSQL CPU is consistently above 90%, some
> customers report slow document ingestion, and infrastructure costs have
> doubled. You are the solution architect. What would you do?

**Day 6 - Agentic AI Fundamentals and Architecture.**

- The [lesson](/agents/agentic-ai-fundamentals/) - LLM workflows versus agents, the ReAct loop, tool calling, memory and state, single versus multi-agent architecture, LangGraph, MCP, production concerns and agent evaluation.
- The assignments - build a tool-calling agent, build a LangGraph agent, add human approval, and design the architecture for an AI-powered IT support agent.

Day 6 ends with an architecture choice for a customer support agent that reads tickets, searches history and documentation, identifies root causes, recommends resolutions, and updates tickets automatically:

> Would you design this as a single agent, a multi-agent system, or a
> deterministic workflow with an agent embedded inside it?

**Day 7 - Advanced RAG: Production-Grade Retrieval Augmented Generation.**

- The [lesson](/rag/advanced-rag/) - ingestion, chunking strategies, embeddings and similarity metrics, pgvector and vector indexes, dense, sparse and hybrid retrieval, RRF, reranking, query transformation, advanced RAG architectures, multi-tenant security, production architecture, evaluation and failure modes.
- The assignment - build an advanced RAG system with ingestion, pgvector retrieval, hybrid search, reranking, multi-tenant filtering and evaluation.

Day 7 ends with a production failure scenario for a 10-million-document pgvector platform: irrelevant answers, missed product error codes, outdated citations, retrieval latency up from 200 ms to 2 seconds, 40% higher token consumption, and one reported cross-tenant access:

> You are the AI Solution Architect responsible for fixing the platform.
> Explain your investigation and remediation strategy across retrieval quality,
> dense versus sparse search, reranking, versioning, database performance,
> authorisation, context optimisation, and evaluation.

**Day 8 - Advanced Agentic AI with LangGraph.**

- The [lesson](/agents/advanced-agentic-ai-langgraph/) - LangChain versus LangGraph, state and reducers, nodes and conditional edges, tool calling, planning and task decomposition, parallel execution, checkpointing and idempotency, human-in-the-loop interrupts, retries and fallbacks, multi-agent orchestration, production architecture, observability, evaluation and agent security.
- The assignment - build a production-style incident investigation agent that reads an incident, searches historical incidents, retrieves documentation with RAG, analyses logs, determines the likely root cause, requests human approval, updates the ticket and writes the investigation report.

Day 8 ends with an architecture choice for an agent that retrieves from PostgreSQL, searches a knowledge base, analyses application logs, generates a root-cause report and updates a support ticket after human approval:

> Would you implement this as one graph with multiple nodes, a supervisor graph
> with multiple specialised subgraphs, or a single agent with multiple tools?
> Which architecture would you choose, and why?

**Day 9 - Advanced RAG and Agentic RAG.**

- The [lesson](/rag/agentic-rag/) - traditional versus advanced versus agentic RAG, query routing and retrieval routing, query rewriting, contextual rewriting, expansion, multi-query, HyDE, decomposition and step-back prompting, dense and sparse retrieval with RRF and cross-encoder reranking, multi-hop retrieval planning, evidence aggregation and conflicting evidence, retrieval budgets and stopping conditions, Graph RAG with entity resolution and traversal, an Agentic RAG workflow built with LangGraph, PostgreSQL and pgvector retrieval with tenant and document ACLs, retrieval and answer-generation evaluation, agentic RAG security, and the production architecture.
- The assignments - five hands-on assignments: an advanced retrieval benchmark over 100 technical documents, a multi-hop Agentic RAG workflow in LangGraph, a Graph RAG knowledge graph compared against vector-only retrieval, security testing across two tenants, and a 50-question evaluation suite comparing five RAG architectures on accuracy and cost.

Day 9 ends with a design challenge for an enterprise knowledge assistant serving 500 organisations, 100,000 users, 10 million documents and 100,000 queries per day, with PostgreSQL and pgvector, a knowledge graph for service dependencies, historical ticket and application log retrieval, document-level permissions, evidence-backed answers and 99.9% availability:

> Draw the complete architecture, explain exactly what happens when a user asks
> a complex question, decide when to use vector search, BM25, SQL, graph
> traversal and live APIs, describe agent behaviour and stopping conditions, and
> cover security, evaluation, reliability and the trade-offs behind every
> component you chose.

All nine days share the same shape, and it is worth noticing what that shape
teaches: **measure, find the constraint, relieve it, re-measure.** Day 1 is
where you decide the shape. Day 2 is where you find out whether it was
right. Day 3 is where the system stops being one process and failure becomes
the normal case. Day 4 is where you look inside the shared dependency almost
every system has - the database. Day 5 is where all of it becomes one
defensible solution design. Day 6 is where the model stops answering once and
starts choosing actions - and where the architecture has to decide how much
autonomy to allow. Day 7 is where the knowledge those agents depend on becomes
a retrieval system you have to tune, secure and measure. Day 8 is where that
agent becomes a system you can pause, resume, retry, secure and observe.
Day 9 is where retrieval stops being a fixed pipeline and becomes a set of
decisions - which source, which query, how many hops, when to stop - and
where you have to bound, secure and measure those decisions.

**Companion notes.**

- [The OSI model](/system-design/05-the-osi-model/) - the seven layers, what each one is responsible for, and why the Layer 4 and Layer 7 load-balancing vocabulary above is named after this stack.
- [NGINX as a reverse proxy](/system-design/06-nginx-reverse-proxy/) - one public address in front of a frontend, an API and an AI service in separate containers: `nginx.conf`, Docker DNS, TLS termination, upstream load balancing, and reverse versus forward proxy.
- [Caching strategies in system design](/system-design/07-caching-strategies/) - the four patterns, cache layers, TTL and eviction, invalidation, stampedes, consistency models, Redis, production architecture, AI and RAG caching, monitoring, and interview questions.
- [Kafka delivery guarantees](/system-design/09-kafka-acks-and-delivery-guarantees/) - `acks=all`, ISR and `min.insync.replicas`, one topic with four independent consumer groups, transactional outbox, idempotency, retries, dead-letter topics, workflow completion tracking, and replay beyond Kafka retention.

---

## 4. The rules

- **Run the labs.** Every lesson carries its runnable scripts. An article with unmeasured numbers is a blog post.
- **Write the answer.** The assignment and the interview answer both go in your own words.
- **Say the trade-off out loud.** Every decision has one. If you cannot name the cost, you have not made a decision - you have made a preference.
- **Nothing here is a law.** Monoliths, microservices, hexagonal, clean - they are tools. The interview is not testing whether you picked the fashionable one. It is testing whether you can say *why*, and *what it costs*.

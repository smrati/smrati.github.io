---
title: Overview
description: Notes on system design, solution architecture and distributed systems.
sidebar:
  order: 1
---

Notes on solution architecture and distributed systems live in this section.

## What you will learn

| Step | Topic |
| --- | --- |
| 1 | [The 20-Day Architecture Sprint](/system-design/00-course-map/) |
| 2 | [Day 1: Solution Architecture Fundamentals](/system-design/01-solution-architecture-fundamentals/) |
| 3 | [Day 1: The Labs](/system-design/02-day-1-labs/) |
| 4 | [Day 2: System Design Fundamentals](/system-design/03-system-design-fundamentals/) |
| 5 | [Day 2: The Labs](/system-design/04-day-2-labs/) |
| 6 | [The OSI Model](/system-design/05-the-osi-model/) |
| 7 | [NGINX as a Reverse Proxy](/system-design/06-nginx-reverse-proxy/) |
| 8 | [Caching Strategies in System Design](/system-design/07-caching-strategies/) |
| 9 | [Day 3: Distributed Systems & Event-Driven Architecture](/system-design/08-distributed-systems-event-driven-architecture/) |
| 10 | [Kafka Delivery Guarantees: acks=all, ISR and Consumer Groups](/system-design/09-kafka-acks-and-delivery-guarantees/) |
| 11 | [Day 4: Database Architecture & Advanced PostgreSQL](/system-design/10-database-architecture-and-postgresql/) |
| 12 | [Day 5: End-to-End Solution Architecture](/system-design/11-end-to-end-solution-architecture/) |
| 13 | [Day 6: Agentic AI Fundamentals and Architecture](/agents/agentic-ai-fundamentals/) |
| 14 | [Day 7: Advanced RAG: Production-Grade Retrieval Augmented Generation](/rag/advanced-rag/) |

Day 1 turns a business requirement into an architecture decision:
functional and non-functional requirements, monolith versus microservices,
layered, hexagonal and clean architecture, SOLID applied to components, and
architecture decision records.

Day 2 makes that decision meet reality: vertical and horizontal scaling,
load balancing and health checks, caching strategies and the three ways a
cache fails, API gateways, rate limiting algorithms, synchronous versus
asynchronous processing, database bottlenecks, and back-of-the-envelope
capacity estimation.

Day 3 moves from one process to a distributed system: partial failure,
synchronous versus asynchronous communication, Kafka, SQS, SNS and RabbitMQ,
delivery guarantees, idempotent consumers, retries and dead-letter queues,
backpressure and load shedding, circuit breakers, bulkheads, eventual
consistency, Saga and the transactional outbox pattern.

The course continues into advanced agentic AI with LangGraph, security,
reliability, observability, deployment, scaling, cost, disaster recovery and
testing.

[The OSI Model](/system-design/05-the-osi-model/) is a companion note: the
seven layers, what each one is responsible for, and why the "Layer 4" and
"Layer 7" in Day 2's load-balancing vocabulary are named after this stack.

[NGINX as a Reverse Proxy](/system-design/06-nginx-reverse-proxy/) is the
hands-on companion: one public address in front of a frontend, an API and an
AI service in separate containers, with the `nginx.conf` that does the
routing, Docker DNS, TLS termination and upstream load balancing.

[Caching Strategies in System Design](/system-design/07-caching-strategies/) is
the deep dive behind Day 2's caching section: the four patterns, cache layers,
TTL and eviction, invalidation, stampedes, consistency, Redis in practice, and
caching for AI and RAG applications.

[Kafka Delivery Guarantees: acks=all, ISR and Consumer Groups](/system-design/09-kafka-acks-and-delivery-guarantees/)
is the deep dive behind Day 3's Kafka and reliability sections: what
`acks=all`, ISR and `min.insync.replicas` guarantee, one event topic with four
independent consumer groups, transactional outbox with CDC, idempotent
consumers, retries and dead-letter topics, workflow completion tracking, and
durable replay beyond Kafka retention.

[Day 4: Database Architecture & Advanced PostgreSQL](/system-design/10-database-architecture-and-postgresql/)
covers PostgreSQL internals and query execution, index types, MVCC and
isolation, locks and deadlocks, connection pooling and PgBouncer, replication
and failover, partitioning and sharding, query tuning, PostgreSQL vs MySQL vs
MongoDB, and pgvector for AI applications.

[Day 5: End-to-End Solution Architecture](/system-design/11-end-to-end-solution-architecture/)
brings Days 1-4 together: measurable NFRs, C4 diagrams, logical and
deployment architecture, technology trade-offs, security and multi-tenant
isolation, resilience, observability, cost estimation, ADRs and the Solution
Architecture Document.

[Day 6: Agentic AI Fundamentals and Architecture](/agents/agentic-ai-fundamentals/)
moves beyond traditional LLM applications: agent versus workflow, the ReAct
loop, tool calling, autonomy and human-in-the-loop, memory and state,
single-agent versus multi-agent architecture, LangGraph orchestration, MCP,
production reliability, security, observability, cost, and agent evaluation.

[Day 7: Advanced RAG: Production-Grade Retrieval Augmented Generation](/rag/advanced-rag/)
covers document ingestion, chunking, embeddings and similarity metrics,
pgvector and vector indexing, dense, sparse and hybrid retrieval, reranking,
query transformation, context construction, advanced RAG architectures,
multi-tenant security, production architecture, evaluation and failure modes.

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

Day 1 turns a business requirement into an architecture decision:
functional and non-functional requirements, monolith versus microservices,
layered, hexagonal and clean architecture, SOLID applied to components, and
architecture decision records.

Day 2 makes that decision meet reality: vertical and horizontal scaling,
load balancing and health checks, caching strategies and the three ways a
cache fails, API gateways, rate limiting algorithms, synchronous versus
asynchronous processing, database bottlenecks, and back-of-the-envelope
capacity estimation.

The course continues into event-driven architecture, domain and data
modelling, caching, consistency, API design, security, reliability,
observability, deployment, scaling, cost, disaster recovery and testing.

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

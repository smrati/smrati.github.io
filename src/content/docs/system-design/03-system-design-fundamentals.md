---
title: "Day 2: System Design Fundamentals"
description: Scaling, load balancing, caching, API gateways, rate limiting, synchronous versus asynchronous processing, database bottlenecks, capacity estimation, and the references to revise from
date: 2026-12-10
sidebar:
  order: 5
---

# Day 2: System Design Fundamentals

> **Audience:** A Python developer who has shipped features and now has to answer when the feature is not enough. Senior / Solution Architect level, Day 2 of 20.
>
> **Time:** about eight hours. **Labs:** four scripts, included in [section 16](#16-labs) of this article.

Part of [the 20-Day Architecture Sprint](/system-design/00-course-map/).

Yesterday was about turning requirements into decisions: understanding
business requirements, defining NFRs, selecting architectural styles and
documenting architectural decisions. Today is about what happens when the
decision meets reality: a hundred users become a hundred thousand, and the
shape of the system has to change with them.

**Today's objective:** learn how to design systems that can handle millions of
users, large volumes of data, traffic spikes and component failures.

At your level, an interviewer will not ask "what is a load balancer". They
will describe a system under stress and ask what you do about it, in order,
and why - where the component belongs, why it is needed, what alternatives
exist, and what happens when it fails.

**By the end of today, you should be able to:**

1. Design scalable application architectures.
2. Understand horizontal and vertical scaling.
3. Explain load balancing and its algorithms.
4. Understand caching strategies and cache invalidation.
5. Design API gateways and rate limiters.
6. Understand synchronous versus asynchronous communication.
7. Identify database bottlenecks.
8. Estimate system capacity using basic calculations.

---

## Table of Contents

1. [The trap in the scenario](#1-the-trap-in-the-scenario)
2. [Scaling: vertical and horizontal](#2-scaling-vertical-and-horizontal)
3. [Load balancing](#3-load-balancing)
4. [Caching](#4-caching)
5. [API gateway](#5-api-gateway)
6. [Rate limiting](#6-rate-limiting)
7. [Synchronous versus asynchronous](#7-synchronous-versus-asynchronous)
8. [Database bottlenecks](#8-database-bottlenecks)
9. [Capacity planning](#9-capacity-planning)
10. [Putting it together](#10-putting-it-together)
11. [The assignment](#11-the-assignment)
12. [The interview round](#12-the-interview-round)
13. [Self-assessment](#13-self-assessment)
14. [What to take away](#14-what-to-take-away)
15. [Revision resources](#15-revision-resources)
16. [Labs](#16-labs)

---

## 1. The trap in the scenario

You built a FastAPI application. It serves 100 users. Everything works.

Six months later it serves 100,000 users, and you have slow responses,
connection exhaustion, CPU at 95%, rising memory, and timeouts.

The tempting answer is: *buy a bigger server*.

That answer is not wrong, but it is incomplete, and in an interview it is the
answer that gets the follow-up question: *"and then?"*

The senior-level answer has a shape, and it is always the same:

> **Find the constraint before you relieve it.**

A system that is slow because the database is saturated does not get faster
with more application instances - it gets slower, because the extra
instances add connections to a database that was already the bottleneck.
A system that is slow because one instance is overloaded does not get faster
with a bigger server - it gets a new failure mode, because now a single
machine holds all the state.

So the order of work is always:

1. **Measure.** Where is the time going? CPU, memory, database, lock
   contention, an external dependency?
2. **Find the constraint.** One thing, almost always.
3. **Relieve it,** in the order of cost: a query index, then a cache, then
   more instances, then a bigger instance, then a redesign.
4. **Re-measure,** because relieving one constraint exposes the next.

That order is the answer to the interview question at the end of this page.

---

## 2. Scaling: vertical and horizontal

### Vertical - scale up

Give the existing machine more CPU, more memory, more disk. Vertical scaling
means increasing the resources of an existing machine.

```text
before     4 CPU    16 GB RAM
after     32 CPU   128 GB RAM
```

| Advantages | Disadvantages |
| --- | --- |
| No application changes at all | Hardware has a ceiling, and you hit it |
| One thing to operate | The price curve turns up sharply |
| Good for stateful components like a database | Still a single point of failure |
| Good for memory-bound work | A resize usually needs a restart |

Vertical scaling is underrated. For a database, for a Redis node, for a
search index, "the biggest machine that fits" is often the right answer for
a long time, because the operational cost of a distributed cluster is real
and is paid every month.

### Horizontal - scale out

Run more instances of the same thing.

```mermaid
flowchart TB
    Client["Clients"] --> LB["Load balancer"]
    LB --> API1["API 1"]
    LB --> API2["API 2"]
    LB --> API3["API 3"]
    API1 --> DB[("PostgreSQL")]
    API2 --> DB
    API3 --> DB
```

| Advantages | Disadvantages |
| --- | --- |
| Elastic - add capacity when you need it | Requires the application to be stateless, or to externalise its state |
| Failure isolation - one instance dies, the rest serve | Distributed-system complexity everywhere |
| Rolling deployments become possible | Every in-process cache becomes a consistency problem |
| You can buy capacity in small increments | The shared dependency at the bottom does not scale with it |

### The senior-level insight

**Horizontal scaling does not make a system highly available.** If all ten
instances depend on one database in one availability zone, then the database
is still a single point of failure, and now there are ten things to restart
before the system is back to normal.

This is the most common mistake in a junior scalability answer, and the
sentence to have ready is:

> "Adding application instances moves the constraint from CPU to the shared
> dependency, unless the shared dependency also scales. Horizontal scaling of
> the request tier only buys you something when the data tier can follow."

### Vertical versus horizontal

| Criteria | Vertical | Horizontal |
| --- | --- | --- |
| Method | Bigger machine | More machines |
| Complexity | Lower | Higher |
| Upper limit | The hardware | Practically none |
| Fault tolerance | Single machine | Can be much better |
| Cost | Grows fast at the top | Grows roughly linearly |
| Application changes | Usually none | Usually required |

---

## 3. Load balancing

Now imagine you have five FastAPI instances. How will incoming requests be
distributed across them? You need a load balancer: a load balancer distributes
incoming traffic across multiple backend servers.

```mermaid
flowchart TB
    Internet["Internet"] --> LB["Load balancer"]
    LB --> API1["API-1"]
    LB --> API2["API-2"]
    LB --> API3["API-3"]
```

### Layer 4 versus layer 7

The primary difference between **Layer 4 (L4) and Layer 7 (L7) load balancing**
is the network layer at which the load balancer operates and the information it
uses to make routing decisions.

- **Layer 4:** Routes traffic based on network and transport-layer information,
  such as IP addresses and TCP/UDP ports.
- **Layer 7:** Routes traffic based on application-layer information, such as
  HTTP URLs, headers, cookies, and hostnames.

#### Layer 4 load balancing (transport layer)

TCP / UDP

Layer 4 load balancing operates at the transport layer of the OSI model.

It primarily looks at:

- Source IP address
- Destination IP address
- Source port
- Destination port
- TCP or UDP protocol

It does not need to understand HTTP requests, URLs, or application content.

**Example architecture:**

```text
Client (10.0.0.10)
       |
       v
L4 Load Balancer (TCP :443)
       |
       +----> Server 1
       |
       +----> Server 2
       |
       +----> Server 3
```

Traffic is distributed across backend servers.

Suppose your application has three backend servers:

- Server 1: `192.168.1.10`
- Server 2: `192.168.1.11`
- Server 3: `192.168.1.12`

A client establishes a TCP connection to port 443.

The L4 load balancer decides which backend server should receive that
connection.

It might use:

- Round Robin
- Least Connections
- Hash based on source IP

It does not need to know whether the client is requesting `/login` or
`/products`.

**Common examples:**

- AWS Network Load Balancer (NLB)
- HAProxy in TCP mode
- Linux IPVS

#### Layer 7 load balancing (application layer)

HTTP / HTTPS / gRPC

Layer 7 load balancing operates at the application layer.

It understands application protocols such as HTTP and can inspect request
information.

It can look at:

- HTTP URL/path
- HTTP headers
- Hostname
- Cookies
- HTTP method (GET, POST, PUT)
- Other application-level attributes

**Example architecture:**

Imagine you have a microservices application.

```text
Client
   |
   v
L7 Load Balancer (HTTP inspection)
   |
   +---- /users/*   ---> User Service
   |
   +---- /orders/*  ---> Order Service
```

Suppose the client makes these requests:

| HTTP request    | Destination     |
| --------------- | --------------- |
| GET /users/123  | User Service    |
| GET /orders/456 | Order Service   |
| POST /payments  | Payment Service |
| GET /products   | Product Service |

The L7 load balancer inspects the URL and routes the request to the
appropriate microservice.

This is something a basic L4 load balancer cannot do.

**Common examples:**

- AWS Application Load Balancer (ALB)
- NGINX in HTTP mode
- HAProxy in HTTP mode
- Kubernetes Ingress Controllers

#### Side-by-side comparison

| Feature | Layer 4 | Layer 7 |
| --- | --- | --- |
| OSI layer | Transport | Application |
| Protocols | TCP, UDP | HTTP, HTTPS, gRPC |
| Sees | TCP connections | HTTP requests |
| Routing based on | IP address, port, protocol | URL path, headers, cookies, hostname, HTTP method |
| Understands HTTP? | No | Yes |
| TLS / SSL termination | Passthrough or terminated; not typically | Terminated at the balancer |
| Path-based routing | No | Yes |
| Content-based routing | No | Yes |
| Performance overhead | Generally lower | Generally higher |
| Cost per request | Low | Higher - the connection is parsed |
| Complexity | Lower | Higher |

Layer 7 is what makes an API gateway possible, because routing by path is
the whole point:

```text
api.example.com/users      ->  user service
api.example.com/documents  ->  document service
api.example.com/reports     ->  reporting service
api.example.com/ask        ->  the AI service
```

Routing by hostname and path like this is especially useful when you have
multiple services.

#### Practical example with Kubernetes

This is particularly important when designing Kubernetes production
deployments.

Imagine you deploy three services:

- `user-service`
- `order-service`
- `payment-service`

You could expose them using an L4 load balancer or an L7 load balancer.

**Option A: L4**

```text
External L4 Load Balancer
           |
           v
Kubernetes Service (LoadBalancer)
           |
           v
Application Pods
```

The external load balancer forwards TCP traffic to the Kubernetes Service.

**Option B: L7**

```text
External Load Balancer
           |
           v
Ingress Controller (NGINX / Traefik)
           |
           +---- User Service
           |
           +---- Order Service
           |
           +---- Payment Service
```

The Ingress Controller can inspect HTTP requests and route them to different
Kubernetes Services.

For example:

```yaml
rules:
  - host: myapp.example.com
    http:
      paths:
        - path: /users
          backend:
            service:
              name: user-service

        - path: /orders
          backend:
            service:
              name: order-service
```

*This is an illustrative routing fragment; a complete Kubernetes Ingress
manifest also needs API version, metadata, and other required fields.*

#### When should you use which?

| Scenario | Preferred choice |
| --- | --- |
| High-throughput TCP traffic | L4 |
| UDP-based applications | L4 |
| Microservices with URL-based routing | L7 |
| Host-based routing | L7 |
| HTTP header-based routing | L7 |
| TLS termination at load balancer | L7 |
| Simple TCP connection distribution | L4 |

**One important interview point:**

Layer 4 and Layer 7 load balancing are not mutually exclusive. You can
combine them.

For example:

```text
Internet
   |
   v
L4 Load Balancer
   |
   v
L7 Load Balancer (NGINX)
   |
   +---- /users   ---> User Service
   |
   +---- /orders  ---> Order Service
   |
   +---- /payment ---> Payment Service
```

The L4 load balancer handles TCP-level distribution, while the L7 load
balancer handles application-level routing.

> **My recommendation:** Since you're learning Kubernetes and production-level
> deployments, understand how an L4 load balancer, L7 reverse proxy, Kubernetes
> Service, and Ingress Controller work together. This is a very common system
> design and DevOps interview topic.

The three Layer 4 / Layer 7 knowledge-check questions are included in the
[self-assessment](#13-self-assessment) below (Q11-Q13).

### The algorithms

| Algorithm | How it works | Use it when |
| --- | --- | --- |
| Round robin | Next server in the list | Instances are identical and equally loaded |
| Weighted round robin | Next server, in proportion to its capacity | Instances are different sizes - which is most of the time |
| Least connections | The server with the fewest in-flight requests | Servers are slow at different times, or the request cost varies wildly |
| IP hash | The client IP decides | You need session affinity, and the instances are the same size |
| Least response time | The server that is answering fastest | You want the best latency per request, and you can afford the shared state |

The lab runs the same workload through all five and prints the result. The
headline is not surprising - **weighted round robin wins when the instances
are different sizes** - but two of the failures are worth knowing:

- **Round robin** sends the same traffic to a 2-vCPU box and an 8-vCPU box.
  The small box becomes the constraint while the big one idles.
- **Least response time** concentrates traffic on whichever server is
  currently fastest, which is usually the biggest one, and can overload it.
  It optimises latency per request, not fairness.

The example the original Day 2 notes use:

| Server | Capacity |
| --- | --- |
| API-1 | 2 CPU |
| API-2 | 4 CPU |
| API-3 | 8 CPU |

Would ordinary Round Robin be ideal here? Not necessarily. Weighted Round
Robin might distribute requests proportionally to capacity - assuming
comparable request costs, which is the assumption worth stating out loud.

### Health checks

A load balancer should not route requests to unhealthy servers. That is what
the probes are for:

```text
GET /health/live     is the process alive?
GET /health/ready    can it serve traffic right now?
```

The distinction is not pedantry. A liveness probe that fails causes the
orchestrator to **kill and restart** the container. A readiness probe that
fails causes the load balancer to **stop sending traffic** to it. If you
point a liveness probe at a dependency - a database, say - and that
dependency has a bad minute, you restart every instance in the fleet
simultaneously and turn a small outage into a total one.

**Liveness checks the process. Readiness checks the ability to serve.**
Nothing else.

This distinction becomes particularly important in Kubernetes, which the
original Day 2 notes schedule for Day 12. The current
[course map](/system-design/00-course-map/) lists Containers and Kubernetes on
Day 13, so treat the day number as approximate - the distinction itself is
not.

### What happens when an instance crashes

The health check marks it unhealthy, the balancer stops sending traffic to
it, the remaining instances absorb the load, and in-flight requests to the
dead instance fail - which the client retries, and the retry lands
elsewhere. Two things make this smooth instead of painful:

1. **A short health-check interval** so the dead instance stops receiving
   traffic quickly. Too short and a momentary hiccup evicts a healthy
   instance; too long and the dead one keeps taking traffic.
2. **Client-side retries with backoff** for the requests that were already
   in flight.

---

## 4. Caching

Caching is the cheapest performance win there is, and the most expensive
mistake.

It is also one of the most important techniques for improving application
performance. Say your API runs this query:

```sql
SELECT *
FROM documents
WHERE tenant_id = 100;
```

The same query is executed 10,000 times per minute. Do you really need to hit
PostgreSQL for every request? Not necessarily. You can cache frequently
accessed data.

```mermaid
flowchart TB
    Client["Client"] --> API["FastAPI"]
    API --> Redis[("Redis")]
    Redis --> PG[("PostgreSQL")]
```

When a request arrives:

1. Check Redis.
2. If data exists, return it.
3. If data doesn't exist, query PostgreSQL.
4. Store the result in Redis.
5. Return the result.

That is the **cache-aside pattern**.

### The patterns

| Pattern | Who reads and writes the cache | Consistency |
| --- | --- | --- |
| **Cache-aside** | The application | The application decides when to invalidate |
| **Read-through** | The cache, through a loader | The cache handles expiry itself |
| **Write-through** | The application, synchronously | Cache and database agree at once |
| **Write-behind** | The application, asynchronously | The cache can lose writes if it dies |

**Cache-aside** is the default choice, and the code is short:

```python
async def get_document(document_id: int) -> Document | None:
    key = f"document:{document_id}"
    cached = await redis.get(key)
    if cached is not None:
        return Document.model_validate_json(cached)

    document = await repository.get(document_id)
    if document is not None:
        await redis.set(key, document.model_dump_json(), ex=300)
    return document
```

**Write-behind** is the one to be careful with. It is faster and it is where
you lose data: if the cache node dies with writes that have not been
flushed, those writes are gone. It is acceptable for derived data
(precomputed aggregates, view materialisations) and dangerous for anything a
user would be angry to lose.

### Invalidation

The hard question, and the one that comes up in almost every system design
interview:

> The database row changed. The cache still has the old value. What now?

The options, and what each one costs:

| Approach | Freshness | Cost |
| --- | --- | --- |
| TTL only | Up to the TTL stale | Simplest; stale data is the price |
| Delete on write | Immediate | A write must reach the cache - and it can fail |
| Update on write | Immediate | Same, plus a write-amplification cost |
| Event-based invalidation | Near-immediate | Needs a reliable event pipeline - Day 3's material |
| Versioned keys | Immediate | The old key lingers until its TTL expires |

The honest answer is a combination: **a short TTL as the backstop, plus
explicit invalidation on the writes that matter.** The TTL guarantees the
cache cannot be permanently wrong, and the invalidation makes the common
case correct immediately.

```python
await redis.set("document:123", document.model_dump_json(), ex=300)
await redis.delete("document:123")   # after the write, if the value changed
```

Here the entry expires after five minutes. But TTL alone may not be enough
for data requiring strict freshness, which is why the invalidation above is
there.

### The three failures

These have standard names and standard fixes. Knowing the names is most of
the battle - it is what lets you recognise one in an incident.

**Stampede.** The key expires and every waiting request rebuilds it at the
same moment. A thousand requests, one thousand identical database queries.
The fix is **single-flight**: one request rebuilds, the rest wait for its
answer.

```python
lock = await self.locks.get_or_create(key)
async with lock:
    cached = await redis.get(key)          # check again - someone may have won
    if cached is not None:
        return cached
    document = await repository.get(document_id)
    await redis.set(key, document, ex=300)
    return document
```

**Penetration.** Requests for a key that does not exist. Nothing is ever
cached, so every request reaches the database - and a client that asks for
`/document/999999999` in a loop becomes a denial-of-service tool. The fix is
**negative caching**: cache the *absence* for a short time.

**Avalanche.** A thousand keys written together with the same TTL all expire
together, and the database gets a thousand simultaneous misses. The fix is
**TTL jitter** - one random number per entry.

The full set of answers to the three failures, in one list: **request
coalescing or single-flight, negative caching, TTL jitter, prewarming, and
distributed locks where appropriate.**

The lab reproduces all three, and the numbers are stark: 200 rebuilds become
1, 500 database calls become 1, and a 1,000-request spike becomes 534
requests spread over time.

### When to cache

Good candidates:

- Frequently read metadata that changes rarely.
- Sessions and tokens.
- Rate-limit counters.
- Expensive derived values - a summary, an embedding, an aggregate.
- Authorization decisions, if they are stable enough to be worth the risk.

Bad candidates:

- Data that changes on every write and is read once.
- Large objects that do not fit comfortably in memory.
- Anything where the correctness of the answer matters more than the latency
  and you cannot define the staleness you are willing to accept.

**Caching adds a consistency requirement.** That is the cost, and it has to
be a decision, not an accident.

---

## 5. API gateway

Ten services, each of which would otherwise implement authentication,
rate limiting, logging and versioning.

More precisely: imagine you have 10 different microservices, and each one
needs to handle authentication, authorization, rate limiting, request logging,
routing and API versioning. Should every service implement all of these
things independently? Usually, no. This is where an API gateway becomes
useful - it acts as the entry point for client requests.

```mermaid
flowchart TB
    Client["Client"] --> GW["API Gateway"]
    GW --> Users["User Service"]
    GW --> Docs["Document Service"]
    GW --> Search["Search Service"]
```

### Responsibilities

| Responsibility | What it does |
| --- | --- |
| Routing | Sends the request to the right service |
| Authentication | Verifies the token, rejects the request early |
| Authorization | Sometimes - usually the service still owns it |
| Rate limiting | Protects the platform and the downstream budgets |
| TLS termination | Handles HTTPS at the edge |
| Logging and tracing | One place to see every request |
| Versioning | Routes `/v1` and `/v2` to different code |
| Transformation | Rewrites requests and responses |

Products: AWS API Gateway, Kong, NGINX, Traefik, Apigee.

### Gateway versus load balancer versus reverse proxy

This is a standard interview question, and the answer is that they are
different jobs rather than competing products.

| | Load balancer | Reverse proxy | API gateway |
| --- | --- | --- | --- |
| Purpose | Distribute traffic across instances | Forward traffic to a named upstream | Manage the API surface |
| Layer | L4 or L7 | Usually L7 | L7 |
| Knows about services? | No - instances | Yes | Yes, and it owns policies |
| Routes to | Healthy instances | A named upstream | Services, and applies policies |
| Health checks | May have them | Sometimes | Sometimes |
| Authentication, rate limiting, transformation | No | Sometimes | May include all three |
| Typical questions | "Which instance?" | "Where does this go?" | "Who is allowed, how often, and in what shape?" |

They coexist:

```mermaid
flowchart TB
    Client["Client"] --> GW["API Gateway"]
    GW --> LB["Load balancer"]
    LB --> API1["API 1"]
    LB --> API2["API 2"]
    LB --> API3["API 3"]
```

The actual arrangement depends on the infrastructure and the gateway product -
some gateways do their own load balancing, and some sit behind one.

**And the senior-level caution:** a gateway that does authentication,
rate limiting, transformation and routing on the request path is on the
critical path of every single request. It is a piece of infrastructure that
has to be as available as the sum of everything behind it, and it is where
the shared failure mode lives. Every function you move into the gateway is
a function that has to be deployed, versioned and kept backward compatible
across every service at once. Move the *policy* to the gateway; keep the
*business rules* in the services.

---

## 6. Rate limiting

An AI endpoint where every request costs money needs a limit, and the
question is which algorithm.

The concrete version: your AI application exposes `POST /api/v1/ask`, and each
request triggers an LLM API call that costs money. One user sends 10,000
requests in a minute. That causes high infrastructure costs, LLM provider
throttling, service degradation and denial-of-service risks.

Rate limiting controls how many requests a user or client can make within a
given period.

### The algorithms

| Algorithm | How it works | The catch |
| --- | --- | --- |
| Fixed window | Count per clock window | The counter resets on the clock, so a client can burst across the boundary |
| Sliding window log | Keep every timestamp | Accurate, and memory-hungry |
| Sliding window counter | Weight the previous window | Smooth, and two counters per client |
| Token bucket | Tokens refill at a rate; each request spends one | The burst size and the rate are two separate knobs |
| Leaky bucket | Queue, drain at a fixed rate | Delays rather than rejects |

The lab runs all five against the same traffic. The result that matters:

> **A fixed window accepted 20 requests inside 200 milliseconds**, because
> the counter reset on the clock and the client spent both sides of the
> boundary. The sliding window accepted 11, and the token bucket 10.

That boundary burst is the one that takes a service down.

The fixed window in its plainest form - a maximum of 100 requests per minute -
is one counter and one clock:

```text
10:00:00 - 10:00:59
Maximum: 100 requests
```

Simple to implement, and it can allow bursts across adjacent windows.

The **sliding window log** records every request timestamp and counts the
requests in a moving interval - more accurate, and it can consume more memory.
The **sliding window counter** uses weighted counts from the current and
previous windows to approximate a moving window efficiently.

### The token bucket, in detail

```text
capacity:   10 tokens
refill:     1 token per second
cost:       1 token per request
```

- A client can burst up to 10 requests at any moment, then must wait for
  the refill.
- The long-term rate is 1 request per second.
- A request with no token available is rejected with **429 Too Many
  Requests**.

The same algorithm with the numbers from the original Day 2 notes:

```text
bucket capacity:   10 tokens
refill rate:       2 tokens per second
cost per request:  1 token
```

This allows bursts of up to 10 requests while controlling the long-term
request rate.

For an AI platform this is the right shape, and the reason is worth saying
out loud: **the bucket size is the burst of LLM calls you are willing to
absorb, and the refill rate is the spend you can afford per second.**

### Implementing it

```text
1. identify the caller        - user, API key, tenant, IP
2. find the limit             - the tier, the endpoint, the cost of the call
3. check the counter          - Redis, keyed by caller and window
4. update it atomically       - a Lua script, not a read-then-write
5. reject with 429            - and a Retry-After header
```

Two details that separate a working limiter from a broken one:

- **The check and the increment must be atomic.** A read followed by a write
  is a race, and under load it lets a client through several times the
  limit. Redis `INCR` with an expiry, or a small Lua script, does both in
  one round trip.
- **Return `Retry-After`.** A 429 without it tells the client nothing about
  when to come back, and a well-behaved SDK will hammer you.

### Per-tier limits

The interview scenario: your AI platform has 1,000 users, and you want free
users on 10 requests per minute, premium users on 100, and enterprise users on
1,000. The AI platform from Day 1, with tiers:

```python
LIMITS = {
    "free":       RateLimit(requests=10,   window=60),
    "premium":    RateLimit(requests=100,  window=60),
    "enterprise": RateLimit(requests=1000, window=60),
}
```

The key is `f"ratelimit:{caller_id}:{tier}:{window_start}"`. The tier comes
from the authenticated identity, not from a header the client sets.

Rate limiting can be applied per user, per API key, per IP address, per tenant
or per endpoint.

---

## 7. Synchronous versus asynchronous

This is particularly important for agentic AI and document-processing work.
Imagine an employee uploads a 100 MB PDF, and your application needs to:

1. Upload the document.
2. Extract text.
3. Perform OCR.
4. Generate embeddings.
5. Store vectors.
6. Generate a summary.

That might take two minutes. Should the HTTP request remain open for two
minutes? Generally, no.

### Synchronous processing

The client waits until the operation completes.

```text
Client
  |
  | POST /documents
  v
FastAPI
  |
  | extract text
  | generate embeddings
  | store vectors
  v
200 OK
  |
  v
Client
```

**Advantages:**

- Simple implementation.
- Immediate result.
- Straightforward error handling.

**Disadvantages:**

- Long-running requests.
- Connection timeouts.
- Poor user experience for lengthy operations.
- Difficult to handle large workloads.

### Asynchronous processing

Instead of doing everything inside the request, the application submits a job
to a message queue.

```mermaid
flowchart TB
    Client["Client"] --> API["FastAPI"]
    API --> Store["Store uploaded file"]
    Store --> Q[("Message queue")]
    Q --> W1["Worker"]
    Q --> W2["Worker"]
    Q --> W3["Worker"]
    W1 --> PG[("PostgreSQL")]
    W2 --> PG
    W3 --> PG
```

### The distinction interviewers actually test

There are **two different things called async** in Python, and conflating
them is a classic senior-interview mistake.

| | `async def` / `await` | Asynchronous distributed processing |
| --- | --- | --- |
| What it is | Non-blocking I/O inside one process | Work handed to another process or machine |
| Concurrency model | One event loop, many coroutines | A queue and a pool of consumers |
| Survives a restart? | No - the state is in memory | Yes - the message is on disk |
| Scales with | CPU cores and one machine | The number of workers and machines |
| Fits in | FastAPI, async clients, `asyncio.sleep` | Document processing, report generation, batch jobs |

An `async def` function that awaits a 2-minute model call still holds the
request open for 2 minutes. `await` makes the *waiting* non-blocking for
the event loop; it does not make the work shorter, and it does not free the
client.

You will likely be asked about this distinction in senior Python interviews.

### When to use which

| Scenario | Approach |
| --- | --- |
| Login, profile lookup | Synchronous |
| Simple database lookup | Synchronous |
| Search | Synchronous |
| A question to an LLM, streamed back | Synchronous, streaming |
| Document OCR, extraction, embedding | Asynchronous |
| Generating a large report | Asynchronous |
| Sending an email | Asynchronous |
| Writing a click event | Asynchronous |

### The technologies to know

| Technology | Typical use |
| --- | --- |
| AWS SQS | Managed message queue |
| AWS SNS | Publish/subscribe notifications |
| Kafka | Distributed event streaming |
| RabbitMQ | Message broker |
| Celery | Python distributed task processing |
| Redis | Caching and lightweight queueing patterns |

### The asynchronous pattern

```python
@app.post("/documents", status_code=202)
async def upload_document(file: UploadFile) -> dict:
    document_id = await save_document(file)
    await queue.publish({"document_id": document_id})
    return {"document_id": document_id, "status": "PROCESSING"}
```

```text
Client  ->  POST /documents  ->  202 Accepted, job id
Client  ->  GET  /documents/123/status  ->  PROCESSING
Worker  ->  extract -> embed -> index -> notify
Client  ->  GET  /documents/123/status  ->  COMPLETED
```

The status endpoint is a small API of its own:

```http
GET /documents/{document_id}/status
```

```json
{
  "document_id": 123,
  "status": "PROCESSING"
}
```

```json
{
  "document_id": 123,
  "status": "COMPLETED"
}
```

The 202 is the important detail: the request is **accepted**, not
**completed**. The client polls, or subscribes to an event, or gets a
webhook.

**What asynchronous processing buys you:**

1. The request returns in milliseconds, so no client timeout.
2. The work scales independently - more workers, separate hardware.
3. A failure is retried without the user doing anything.
4. A traffic spike becomes a queue backlog instead of a collapsed service.

**What it costs you:**

1. The client has to be able to wait for a result.
2. You need to answer "what is the state of my job?" - which is a status
   store, and a user interface.
3. At-least-once delivery means the worker must be idempotent.
4. Ordering is not guaranteed unless you engineer it.

Day 3 covers the delivery semantics in full.

---

## 8. Database bottlenecks

Ten API instances, one PostgreSQL. The application scaled; the database did
not. This is the most common outcome of "we scaled it and it got slower".

### Connection pooling

Connection pooling reuses a limited number of connections instead of opening
one per request.

The arithmetic scales badly. Ten application instances, each creating 100
database connections, is a thousand potential connections:

```text
10 × 100 = 1000 connections
```

Your PostgreSQL server may not be configured to handle that efficiently.

The lab uses a smaller fleet with the same shape. Ten instances, each with a
pool of 20 connections:

```text
10 × 20 = 200 connections
```

PostgreSQL's default `max_connections` is **100**. The fleet asks for twice
what the database will give, and the failure looks like a timeout rather
than a limit - because from the application's point of view, requests that
cannot get a connection simply hang.

The fix is a pooler - **PgBouncer**, **RDS Proxy**, or the pooling your
framework already does (SQLAlchemy connection pooling, for example) - and,
more importantly, sizing the pool correctly rather than making it large.

### Sizing a pool with Little's Law

Most people size a connection pool by guessing. There is a formula:

> **L = λ × W**
>
> The average number of requests in the system equals the arrival rate
> multiplied by the average time each one spends there.

For the database: the arrival rate is the number of queries per second, and
W is how long a query takes.

```text
289 writes/second × 50 ms = 14.5 connections
```

The work needs about **15** connections. The fleet was asking for **200**.
That gap is exactly what a pooler closes, and it is why "increase the pool
size" is usually the wrong advice - the fleet already had more connections
than the work needed.

### Read replicas

If the workload is 90% reads, the reads can go elsewhere:

```mermaid
flowchart LR
    App["Application"] --> Primary[("Primary - writes")]
    App --> Replica1[("Read replica 1")]
    App --> Replica2[("Read replica 2")]
    Primary --> Replica1
    Primary --> Replica2
```

The primary handles writes and replicates to the replicas, which handle
reads.

**The trade-off is staleness.** Replication is usually asynchronous, so a
replica can be a few hundred milliseconds behind. For a read-after-write
flow - the user updates their profile and immediately reloads the page -
the read may come from a replica that has not caught up, and the user sees
the old value.

Three ways to handle it:

1. **Read from the primary** for the window after a write (a "sticky to
   primary" period).
2. **Version the read** - the client sends the version it last saw, and the
   replica waits until it has caught up.
3. **Accept the staleness** where the product allows it.

Do not pick one by accident. Pick it per operation and write it down.

### Indexes

Consider:

```sql
SELECT *
FROM documents
WHERE tenant_id = 100
AND status = 'ACTIVE';
```

Without suitable indexes, PostgreSQL might need to scan a large number of
rows. A possible index:

```sql
CREATE INDEX idx_documents_tenant_status
    ON documents(tenant_id, status);
```

An index makes a specific query faster and makes every write slower, and it
takes space. **Create indexes from the query patterns, and check the plan**
with `EXPLAIN ANALYZE` - not from the columns that "look like they should
be indexed".

The other half of the index story is that **an index that is never used is
pure cost**. Slow queries that do not use one are usually waiting on
something else, and adding a second index does not help.

### Partitioning

Suppose your application stores 500 million documents. You might partition the
table by tenant, by date, or by another appropriate key. Partitioning divides
a large logical table into smaller physical pieces.

The common PostgreSQL partitioning strategies:

- **Range partitioning.**
- **List partitioning.**
- **Hash partitioning.**

### Partitioning versus sharding

These are not the same thing, and interviewers test the difference.

| | Partitioning | Sharding |
| --- | --- | --- |
| Where does the data live? | In one database, in smaller physical pieces | Across several databases |
| What does the application see? | One logical table | Several databases it must query |
| Cross-shard queries | Not a question - there is one database | Expensive, and often impossible |
| Operations | One database to run | Many |
| Example | `PARTITION BY RANGE (created_at)` | One database per tenant, or per hash bucket |

**Partitioning** is for one machine that is too big: it keeps indexes
smaller, makes dropping old data cheap (`DROP TABLE` instead of `DELETE`),
and lets you prune partitions by time.

**Sharding** is for more machines than one: it spreads both data and load,
at the cost of cross-shard queries, distributed transactions, and a
resharding problem you will eventually have to solve.

Do not confuse the two: **partitioning** divides data within a database
system, while **sharding** distributes data across multiple independent
database instances or nodes. Day 4 of the sprint - domain and data modelling -
revisits both.

---

## 9. Capacity planning

"Design a system that supports 10 million users."

Do not start drawing boxes. Start with arithmetic. This is where many
otherwise good developers struggle in architecture interviews.

### The method

1. **Daily volume.** Users × actions per user per day.
2. **Average rate.** Daily volume ÷ 86,400.
3. **Peak rate.** Average × the peak multiplier. Use 5× as a default and
   say why you chose it.
4. **Storage.** Volume × size per item, per year.
5. **The read path.** What does a single request cost, and where does that
   cost land - CPU, memory, I/O, a database query?
6. **Instances.** Peak rate ÷ per-instance capacity, plus headroom, plus one
   for the deploy.

### The worked example

From the assignment: 100,000 daily active users, 20 requests each, 5× peak.
The original Day 2 notes state the same example as an enterprise platform with
1 million registered users, of whom 100,000 are daily active.

```text
daily requests   100,000 × 20          = 2,000,000
average rate     2,000,000 ÷ 86,400    = 23.1 requests/second
peak rate        23.1 × 5              = 115.8 requests/second
```

There are 86,400 seconds in a day, which is where the divisor comes from.

One hundred and sixteen requests per second at the peak. That is one
modest application instance, not a fleet - a rough starting point for
capacity planning, not a finished answer.

### Storage

Suppose 100,000 documents are uploaded daily and the average document is
2 MB.

```text
daily     100,000 × 2 MB   = 200 GB
annual    200 GB × 365     = 73 TB
```

That is why storing every uploaded document directly in PostgreSQL may not be
a good idea. Object storage such as Amazon S3 is a more suitable choice for
the original document files.

### The vocabulary

| Term | What it means |
| --- | --- |
| RPS | Requests per second |
| TPS | Transactions per second |
| Latency | Time taken to complete an operation |
| Throughput | Amount of work completed per unit of time |
| P95 latency | 95% of requests complete within this time |
| P99 latency | 99% of requests complete within this time |

### The latency distribution

```text
average   120 ms
p95       350 ms
p99       900 ms
```

A P95 of 350 ms means 95% of requests complete in 350 ms or less.

**Never evaluate performance on the average.** The average is the number
your customers who are not waiting do not notice. The p99 is the number
your angriest, most patient customer notices. Tail latency can significantly
affect user experience.

The p99 is usually dominated by something the average hides: a cold cache,
a lock, a garbage collection pause, a slow query on an unlucky key, a
connection pool with no headroom. That is why you look at percentiles, and
why the p99 is where the interesting bugs live.

---

## 10. Putting it together

The enterprise AI document platform, at 100,000 employees:

| Requirement | Target |
| --- | --- |
| Employees | 100,000 |
| Documents | 10 million |
| Peak API traffic | 5,000 requests per second |
| Document processing | up to two minutes |
| Search latency | P95 within two seconds |
| Access control | users must only access authorised documents |

```mermaid
flowchart TB
    Users["Users"] --> CDN["CDN and WAF"]
    CDN --> GW["API Gateway"]
    GW --> LB["Load balancer"]
    LB --> API1["API 1"]
    LB --> API2["API 2"]
    LB --> API3["API 3"]
    API1 --> Redis[("Redis")]
    API2 --> Redis
    API1 --> PG[("PostgreSQL - metadata")]
    API2 --> PG
    GW --> Upload["Upload service"]
    Upload --> S3[("Amazon S3")]
    Upload --> Q[("SQS message queue")]
    Q --> OCR["OCR worker"]
    Q --> Extract["Extraction worker"]
    Q --> Embed["Embedding worker"]
    Q --> Notify["Notification worker"]
    Embed --> PG
    Embed --> Vector[("PostgreSQL - pgvector")]
    Vector --> SearchSvc["Search service"]
    SearchSvc --> LLM["LLM service"]
```

This is an illustrative logical architecture, not a finished production
design. The exact placement of the search service, the vector storage, the
worker orchestration and the authorisation enforcement would all need further
refinement.

### The decisions and their reasons

| Requirement | Decision | Reason |
| --- | --- | --- |
| High API traffic | Multiple API instances | Horizontal scaling |
| Traffic distribution | Load balancer | Spread it, and take dead instances out |
| API protection | API gateway and WAF | Authentication, rate limits, and the first line of defence |
| Frequently read data | Redis | Take the read load off the database |
| Document storage | Object storage | Files are large, immutable and cheap there |
| Two-minute processing | Message queue and workers | The request must not wait for the work |
| Structured metadata | PostgreSQL | Relational data, real transactions |
| Semantic search | pgvector to start | The sizing says a million vectors is a few gigabytes |
| Availability | Multiple instances across zones | One zone going away is not an outage |

### When something fails

| Failure | Mitigation |
| --- | --- |
| API instance crashes | Health checks and the load balancer take it out |
| Redis unavailable | Fall back to the database, with a circuit breaker and a reduced hit rate |
| Worker crashes | Visibility timeout and retry on the queue |
| Message fails repeatedly | Dead-letter queue, and an alert on it |
| LLM provider unavailable | Timeout, retry, and a degraded answer rather than an error |
| Database overloaded | Pooling, indexes, read replicas, and a queue for the writes |
| Traffic spikes | Autoscaling and admission control - the rate limiter is the last line of defence |

> A good architecture is not one where nothing fails. It is one that
> anticipates failures and recovers gracefully - and one where each failure
> has a *bounded* blast radius.

---

## 11. The assignment

### The case study

A URL shortener, like Bitly. This is a classic system design interview
problem.

**Business requirements:** accept a long URL, generate a unique short URL,
redirect users to the original, track click analytics, support custom
aliases, allow URL expiration.

**Scale:**

| Metric | Requirement |
| --- | --- |
| Registered users | 10 million |
| URLs created | 1 million per day |
| Redirect requests | 100 million per day |
| Peak traffic | 5× average |
| Availability target | 99.99% |
| Redirect latency | p95 below 100 ms |

**Your tasks:**

| Task | What it asks for |
| --- | --- |
| 1 - Architecture | Design the architecture and identify the major components |
| 2 - Technology choices | Backend framework, database, cache, load balancer, API gateway, analytics storage, message broker |
| 3 - Scalability | How you handle 100 million redirects a day, avoid database bottlenecks and scale the application horizontally |
| 4 - Reliability | What if Redis crashes, the database becomes unavailable, or a worker processing click analytics crashes |
| 5 - Capacity estimation | Average redirects per second, peak redirects per second, and approximate storage for one year |

You can make reasonable assumptions, and you should state them.

### A model answer

#### The numbers first

```text
average redirects     100,000,000 ÷ 86,400 = 1,157 per second
peak redirects        1,157 × 5             = 5,787 per second
peak URL creations    1,000,000 ÷ 86,400 × 5 =    58 per second
```

Storage:

```text
URL rows              1,000,000/day × 560 bytes = 0.52 GB/day = 190 GB/year
click events          100,000,000/day × 60 bytes = 5.6 GB/day = 2 TB/year
```

**The click data is ten times the URL data and it is write-only.** That
single observation decides the analytics design: it does not belong in the
same PostgreSQL instance as the redirect path. It belongs in a columnar
store, or in object storage queried occasionally.

#### The architecture

```mermaid
flowchart TB
    Client["Client"] --> CDN["CDN"]
    CDN --> GW["API Gateway and rate limiter"]
    GW --> Redirect["Redirect service"]
    GW --> Create["URL creation service"]
    Redirect --> Redis[("Redis")]
    Redirect --> PG[("PostgreSQL")]
    Create --> PG
    Redirect --> Q[("Message queue")]
    Q --> Click["Click worker"]
    Click --> OLAP[("Columnar store or object storage")]
```

**The redirect path never touches the database on a hit.** At 5,787 peak
requests per second with a p95 under 100 ms, that is a cache requirement,
not a database requirement: 99% of requests served from Redis at about a
millisecond, and the remaining 1% reaching PostgreSQL.

The CDN in front is not decoration. A redirect is a cacheable response by
definition, and a CDN absorbs the popular codes before they ever reach
your infrastructure - which is how a service with a 5,787 request per
second peak ends up serving most of its traffic from an edge.

#### The technologies, and why

| Concern | Choice | Reason |
| --- | --- | --- |
| Backend | FastAPI | Async I/O for a request path that is nearly all waiting |
| Redirect cache | Redis | Sub-millisecond reads; 190 GB of codes across a cluster |
| Metadata store | PostgreSQL | The URL table is relational, small and transactional |
| Analytics store | A columnar store, or S3 plus a query engine | 2 TB/year, written once, read in aggregates |
| Load balancer | Cloud load balancer or an L7 proxy | Health checks, and TLS termination |
| API gateway | Managed gateway or Kong | Rate limiting per tier, and authentication |
| Message broker | SQS or Kafka | Click events are high volume and not strictly ordered - a queue is enough |
| Key generation | Base62 of a random or snowflake-style id | 7 characters gives 62^7 - about 3.5 trillion codes |

#### The three failure questions

**Redis crashes.** The redirect service falls back to PostgreSQL. That is
5,787 requests per second against the database, which it will not survive -
so the fallback is *rate limited and cached in-process*, and the redirect
service sheds load rather than becoming a database outage. In practice this
is why the CDN matters: the edge keeps serving cached redirects while the
origin recovers.

**The database is unavailable.** URL creation fails - and that is the
correct behaviour, because a short URL that was never created is a problem
for the user, not for the system. Redirects continue from the cache. If the
outage is long, you run out of cached codes and the redirects start failing
too, which is the moment the incident becomes a customer event.

**An analytics worker crashes.** The message is not acknowledged, the
visibility timeout expires, and the message is redelivered. The worker must
be idempotent - the click event carries an id, and a duplicate is dropped.
If it keeps failing, the message goes to the dead-letter queue and an alert
fires. Click analytics is never on the request path, so a broken worker
degrades the reporting and nothing else.

#### The capacity

```text
application tier      5,787 ÷ 800 per instance = 8 instances
                      × 1.3 headroom           = 10, plus one for the deploy
database connections  289 writes/s × 50 ms     = 15 needed
                      10 instances × 20 pool   = 200 asked for
                      PostgreSQL max           = 100
```

**The fleet asks for 200 connections and the work needs 15.** That gap is
what a pooler is for, and it is the first thing to fix - because it is the
thing that breaks first, and its failure mode looks like a timeout rather
than a limit.

The full arithmetic is in [Lab 4](#4-capacity-planning).

#### Rubric

| Area | 0 | 1 | 2 | 3 |
| --- | --- | --- | --- | --- |
| Numbers | None | Daily volume only | Average and peak rate | Rate, storage and instance count |
| Architecture | Boxes only | Components named | Data flow and the hot path | The hot path and why it avoids the database |
| Technology | Listed | Justified | Justified against an alternative | Justified with the scale that justifies it |
| Scaling | "Add instances" | Named the bottleneck | Pooling, cache and replicas | Ordered by what breaks first |
| Reliability | "It retries" | Named the failures | Failure and mitigation | Failure, mitigation and the blast radius |

---

## 12. The interview round

### The question

> Interview question 1 - senior level, system design.
>
> Your FastAPI application handles 500 requests per second on a single
> server. Traffic increases to 5,000 requests per second. The application
> shows high CPU, slow database queries and request timeouts.
>
> As a Solution Architect, how would you approach this problem?

Answer it in stages, as if you were sitting in a real interview:

1. What would you investigate first?
2. How would you scale the application?
3. How would you address database bottlenecks?
4. Where would you introduce caching?
5. How would you ensure reliability?

You do not need to use every technology you know.

### Stage 1 - what would you investigate first

Not "add instances". The measurements:

1. **Where is the CPU going?** Per endpoint, per function. Is it the
   application, the database, or an outbound call?
2. **What do the slow queries look like?** `EXPLAIN ANALYZE` on the worst
   ones. Missing index, bad plan, lock waiting, or simply too much data?
3. **What is the latency distribution?** p50, p95, p99. A high average with
   a normal p95 is a different problem from a normal average with a high p99.
4. **How many database connections are open?** And how many are *waiting*?
   The second number is the one that matters.
5. **Is the instance saturated, or is it the dependency?** A single server at
   95% CPU is a scaling problem. A single server at 40% CPU with slow
   queries is a database problem, and adding instances makes it worse.

That last point is the one that separates the answers. **At 5,000 requests
per second, adding instances before finding the constraint makes the
database worse.**

### Stage 2 - how you scale the application

1. **Stateless first.** The application must hold no session state in the
   process. Sessions go to Redis or to a signed token.
2. **Put a load balancer in front**, with health checks on `/health/ready`.
3. **Add instances**, sized from the measured per-instance capacity - not
   guessed. 5,000 requests per second at 800 per instance is seven
   instances, plus headroom, plus one for the deploy.
4. **Autoscaling**, on a metric that means something. CPU is a proxy; p95
   latency or queue depth is the thing you actually care about.
5. **Keep the connections bounded.** The new instances add connections, and
   the pool has to stay inside what the database will give.

### Stage 3 - the database bottlenecks

1. **Find the slow queries and fix them.** An index is the cheapest fix in
   system design, and the most commonly needed one.
2. **Bound the connections.** A pooler, and a pool size derived from
   Little's Law rather than from habit.
3. **Move the reads.** A read replica for the read-heavy paths, with the
   staleness trade-off stated per operation.
4. **Cache what is read often** - and check whether the cache hit rate
   collapses when the database is slow, because that is a feedback loop.
5. **Queue the writes** that do not need to be synchronous. Click events,
   analytics, index rebuilds.

### Stage 4 - where the caching goes

- **In front of the database**, for the repeated reads. Cache-aside, with a
  TTL as the backstop.
- **In the process**, for the things that are expensive to compute and
  cheap to hold - a parsed configuration, a compiled regex set.
- **Not on** the writes that must be immediately consistent, and not on
  data you read once.

And the three failure modes, because they are what the interviewer is
actually testing: stampede, penetration, avalanche - with single-flight,
negative caching and TTL jitter as the answers.

### Stage 5 - reliability

1. **Health checks** so a dead instance leaves the pool.
2. **Timeouts everywhere**, including the database, and a circuit breaker
   in front of anything external.
3. **Retries with exponential backoff and jitter** - and only for the
   operations that are safe to repeat.
4. **A queue** for anything that can be slow, so a slow dependency becomes
   a backlog instead of a timeout.
5. **A rate limiter** as the last line of defence, so a traffic spike is
   shed deliberately rather than by collapsing.
6. **Load shedding** - when the system is over capacity, rejecting some
   requests quickly is better than accepting all of them slowly.

### The 60-second version

> "First I would find the constraint rather than guess at it, because 5,000
> requests per second is only a problem if the bottleneck is the application
> tier. I would look at per-endpoint CPU, the execution plan of the slow
> queries, the latency percentiles, and how many connections are open versus
> waiting.
>
> If it is the queries, that is an index or a plan problem, and it is fixed
> before anything is scaled. If it is the instance, I put a load balancer
> with health checks in front, make sure the application is stateless, and
> add instances sized from the measured per-instance capacity, with
> autoscaling on latency rather than CPU.
>
> The database is the part that gets worse when you scale the application,
> so I bound the connections with a pooler and size the pool from Little's
> Law, move the reads to a replica, and cache the repeated reads. Anything
> slow and non-interactive goes on a queue.
>
> For reliability: health checks, timeouts, a circuit breaker on anything
> external, retries with backoff for the safe operations, and a rate limiter
> at the edge so a spike is shed deliberately. And I would measure p95 and
> p99 the whole way, because the average is the number that hides the
> problem."

### Common traps

| Trap | Why it costs you marks |
| --- | --- |
| "Add more servers" as the first answer | You have not found the constraint |
| Scaling the app before the queries are fixed | You will make the database worse |
| Talking about instances and nothing else | No failure handling, no cost, no numbers |
| "Use Redis" as a complete caching answer | No invalidation story, no stampede story |
| Ignoring the connection count | It is the most common real bottleneck |
| Reporting averages only | The interviewer is waiting for you to mention p99 |

---

## 13. Self-assessment

### The twelve things to explain without notes

Before moving to Day 3, make sure you can explain each of these without
looking at anything:

1. Vertical versus horizontal scaling.
2. Layer 4 versus Layer 7 load balancing.
3. Load balancing algorithms.
4. Cache-Aside, Read-Through and Write-Through.
5. Cache stampede and cache invalidation.
6. API Gateway versus Load Balancer.
7. Token Bucket and rate limiting.
8. Synchronous versus asynchronous processing.
9. Connection pooling and read replicas.
10. Partitioning versus sharding.
11. RPS, throughput and P95/P99 latency.
12. Basic capacity estimation.

### The quiz

<div class="quiz" data-answers="b,c,a,c,b,b,a,c,b,b,b,a,b">
	<fieldset class="quiz__q">
		<legend><strong>Q1.</strong> Three instances have 2, 4 and 8 vCPU. Which load-balancing algorithm matches traffic to capacity?</legend>
		<label><input type="radio" name="q1" value="a"> Round robin</label>
		<label><input type="radio" name="q1" value="b"> Weighted round robin</label>
		<label><input type="radio" name="q1" value="c"> IP hash</label>
		<label><input type="radio" name="q1" value="d"> Least response time</label>
	</fieldset>
	<fieldset class="quiz__q">
		<legend><strong>Q2.</strong> Which failure does a liveness probe cause?</legend>
		<label><input type="radio" name="q2" value="a"> The load balancer stops sending traffic to the instance</label>
		<label><input type="radio" name="q2" value="b"> The orchestrator restarts the instance</label>
		<label><input type="radio" name="q2" value="c"> The instance is taken out of the service registry only</label>
		<label><input type="radio" name="q2" value="d"> The database connection pool is drained</label>
	</fieldset>
	<fieldset class="quiz__q">
		<legend><strong>Q3.</strong> A thousand requests arrive for a key that just expired. What is the fix?</legend>
		<label><input type="radio" name="q3" value="a"> Single-flight, so one request rebuilds the value</label>
		<label><input type="radio" name="q3" value="b"> A longer TTL</label>
		<label><input type="radio" name="q3" value="c"> A read replica</label>
		<label><input type="radio" name="q3" value="d"> Vertical scaling</label>
	</fieldset>
	<fieldset class="quiz__q">
		<legend><strong>Q4.</strong> A client repeatedly requests documents that do not exist. Which problem is this?</legend>
		<label><input type="radio" name="q4" value="a"> A cache stampede</label>
		<label><input type="radio" name="q4" value="b"> A cache avalanche</label>
		<label><input type="radio" name="q4" value="c"> Cache penetration</label>
		<label><input type="radio" name="q4" value="d"> Cache poisoning</label>
	</fieldset>
	<fieldset class="quiz__q">
		<legend><strong>Q5.</strong> Which statement about an API gateway and a load balancer is correct?</legend>
		<label><input type="radio" name="q5" value="a"> They are the same component with different names</label>
		<label><input type="radio" name="q5" value="b"> A load balancer owns the API policies; a gateway only moves bytes</label>
		<label><input type="radio" name="q5" value="c"> A load balancer distributes traffic across instances; a gateway manages the API surface and the policies in front of it</label>
		<label><input type="radio" name="q5" value="d"> A gateway can only work at layer 4</label>
	</fieldset>
	<fieldset class="quiz__q">
		<legend><strong>Q6.</strong> Which rate-limiting algorithm lets a client send 20 requests in 200 milliseconds across a window boundary?</legend>
		<label><input type="radio" name="q6" value="a"> Token bucket</label>
		<label><input type="radio" name="q6" value="b"> A fixed window counter</label>
		<label><input type="radio" name="q6" value="c"> A sliding window counter</label>
		<label><input type="radio" name="q6" value="d"> A leaky bucket</label>
	</fieldset>
	<fieldset class="quiz__q">
		<legend><strong>Q7.</strong> Which statement about <code>async def</code> is correct?</legend>
		<label><input type="radio" name="q7" value="a"> It makes a long operation finish sooner</label>
		<label><input type="radio" name="q7" value="b"> It moves the work to another machine</label>
		<label><input type="radio" name="q7" value="c"> It keeps the request open for the same duration, but lets the event loop serve other work meanwhile</label>
		<label><input type="radio" name="q7" value="d"> It is the same thing as a message queue</label>
	</fieldset>
	<fieldset class="quiz__q">
		<legend><strong>Q8.</strong> Ten instances with a pool of 20 connections each, against PostgreSQL with a default <code>max_connections</code> of 100. What is the problem?</legend>
		<label><input type="radio" name="q8" value="a"> Nothing - 200 is under the limit</label>
		<label><input type="radio" name="q8" value="b"> The pool is too small</label>
		<label><input type="radio" name="q8" value="c"> The fleet asks for more connections than the database will give, and the failure looks like a timeout</label>
		<label><input type="radio" name="q8" value="d"> Read replicas cannot be used</label>
	</fieldset>
	<fieldset class="quiz__q">
		<legend><strong>Q9.</strong> Which is the difference between partitioning and sharding?</legend>
		<label><input type="radio" name="q9" value="a"> Partitioning is for writes; sharding is for reads</label>
		<label><input type="radio" name="q9" value="b"> Partitioning splits one table inside one database; sharding spreads data across several databases</label>
		<label><input type="radio" name="q9" value="c"> They are two names for the same thing</label>
		<label><input type="radio" name="q9" value="d"> Sharding is the older term for an index</label>
	</fieldset>
	<fieldset class="quiz__q">
		<legend><strong>Q10.</strong> Why is Little's Law useful when sizing a connection pool?</legend>
		<label><input type="radio" name="q10" value="a"> It tells you how many CPUs the database needs</label>
		<label><input type="radio" name="q10" value="b"> It gives the pool size from the arrival rate and the average time in the system</label>
		<label><input type="radio" name="q10" value="c"> It replaces the need for a connection pooler</label>
		<label><input type="radio" name="q10" value="d"> It measures the p99 latency of a query</label>
	</fieldset>
	<fieldset class="quiz__q">
		<legend><strong>Q11.</strong> A client requests <code>GET /orders/123</code>. Which load balancer can route this request specifically to Order Service?</legend>
		<label><input type="radio" name="q11" value="a"> Layer 4</label>
		<label><input type="radio" name="q11" value="b"> Layer 7</label>
		<label><input type="radio" name="q11" value="c"> Both equally, without additional configuration</label>
	</fieldset>
	<fieldset class="quiz__q">
		<legend><strong>Q12.</strong> Which load balancer is generally more suitable for distributing raw TCP traffic?</legend>
		<label><input type="radio" name="q12" value="a"> Layer 4</label>
		<label><input type="radio" name="q12" value="b"> Layer 7</label>
		<label><input type="radio" name="q12" value="c"> Neither</label>
	</fieldset>
	<fieldset class="quiz__q">
		<legend><strong>Q13.</strong> Can an L7 load balancer terminate HTTPS and inspect HTTP requests?</legend>
		<label><input type="radio" name="q13" value="a"> No</label>
		<label><input type="radio" name="q13" value="b"> Yes, after TLS termination/decryption</label>
		<label><input type="radio" name="q13" value="c"> Only with UDP</label>
	</fieldset>
	<div class="quiz__bar">
		<button type="button" class="quiz__check">Check my answers</button>
		<span class="quiz__count" aria-live="polite">0/13 answered</span>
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

1. **B** - weighted round robin sends traffic in proportion to capacity.
   Round robin does not, and IP hash does not either.
2. **B** - a liveness failure restarts the instance. A readiness failure only
   takes it out of the load balancer's rotation. Pointing a liveness probe
   at a dependency restarts your whole fleet at once.
3. **A** - single-flight. A longer TTL makes the stampede rarer, not
   impossible, and it makes the data staler.
4. **C** - penetration. The answer is negative caching: cache the absence
   for a short time.
5. **C** - they are different jobs. A gateway also sits on the critical path
   of every request, so every function you put in it is one more thing that
   has to stay up.
6. **B** - the fixed window counter resets on the clock. The lab measures
   exactly 20 requests accepted in 200 milliseconds.
7. **C** - `await` makes the waiting non-blocking for the event loop. The
   client still waits, and the work still happens in the same process.
8. **C** - 200 connections against a limit of 100. The symptom is requests
   hanging while they wait for a connection, which looks like a slow
   database rather than a connection limit.
9. **B** - partitioning is one database with smaller pieces; sharding is
   several databases, and it is the one that brings cross-shard queries and
   distributed transactions with it.
10. **B** - L = λ × W. 289 writes per second at 50 ms each needs about 15
    connections, no matter how many application instances there are.
11. **B** - Layer 7. Routing on the URL path `/orders/123` requires inspecting
    the HTTP request, which a Layer 4 load balancer does not understand.
12. **A** - Layer 4. Raw TCP traffic only needs transport-layer information,
    and L4 has lower overhead and complexity.
13. **B** - Yes, after TLS termination/decryption. The L7 load balancer must
    terminate TLS (or otherwise decrypt) before it can inspect the HTTP
    request inside.

---

## 14. What to take away

- **Find the constraint before you relieve it.** Scaling the application
  tier before the database is fixed makes the database worse.
- **Horizontal scaling does not make a system available.** The shared
  dependency at the bottom is still one machine unless you scale it too.
- **Match the traffic to the capacity.** Weighted round robin, when the
  instances are different sizes.
- **L4 routes on IPs, ports and protocol; L7 routes on URLs, headers, cookies
  and hostnames.** They are not mutually exclusive - a common production design
  puts an L4 balancer in front of an L7 proxy or Ingress Controller that does
  the application-level routing.
- **A cache is a consistency requirement.** TTL as the backstop, explicit
  invalidation for the writes that matter, and single-flight, negative
  caching and TTL jitter for the three ways a cache fails.
- **A fixed window has a boundary burst.** Use a token bucket when the
  thing you are protecting costs money per call.
- **`async def` is not a queue.** One is concurrency inside a process; the
  other is work on another machine, and only the second survives a restart.
- **Size the connection pool with Little's Law.** The fleet usually asks
  for far more connections than the work needs.
- **Look at percentiles, not averages.** The p99 is where the interesting
  failures live.

### Tomorrow - Day 3

**Distributed Systems & Event-Driven Architecture.** Kafka architecture and
internals, SQS versus SNS versus Kafka, producer and consumer patterns,
delivery guarantees, idempotency, retries and dead-letter queues, circuit
breakers, the Saga pattern, eventual consistency and the transactional outbox
pattern.

This is particularly important for your agentic AI and enterprise application
architecture interviews.

**My recommendation:** complete the URL shortener assignment and answer the
interview question before moving to Day 3. Learn to defend your architecture,
not just draw it.

---

## 15. Revision resources

For today's topics, use these references:

1. [AWS Architecture Center](https://aws.amazon.com/architecture/?utm_source=chatgpt.com) - production architecture patterns.
2. [Redis documentation](https://redis.io/docs/latest/develop/?utm_source=chatgpt.com) - caching and data structures.
3. [AWS API Gateway](https://docs.aws.amazon.com/apigateway/?utm_source=chatgpt.com) - API management.
4. [Amazon SQS](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/welcome.html?utm_source=chatgpt.com) - asynchronous processing.
5. [PostgreSQL performance documentation](https://www.postgresql.org/docs/current/performance-tips.html?utm_source=chatgpt.com) - database optimisation.

Do not try to read all the documentation today. Use it to clarify concepts.

The reading the original Day 2 notes cite along the way:

- [How to Scale a System from 0 to 10 million+ Users](https://blog.algomaster.io/p/scaling-a-system-from-0-to-10-million-users?utm_source=chatgpt.com) - horizontal scaling.
- [Load Balancer](https://systemdesignguru.github.io/load-balancer.html?utm_source=chatgpt.com) - load balancing.
- [Cache Strategies Explained: Refresh-Ahead, Write-Through, Write-Behind & Cache-Aside](https://simsonmoses.medium.com/cache-strategies-explained-refresh-ahead-write-through-write-behind-cache-aside-89d1f75cf546?utm_source=chatgpt.com) - the caching strategies.
- [Load Balancer vs Reverse Proxy vs API Gateway](https://blog.algomaster.io/p/load-balancer-vs-reverse-proxy-vs-api-gateway?utm_source=chatgpt.com) - the API gateway.
- [A Guide to Rate Limiting Strategies](https://blog.bytebytego.com/p/a-guide-to-rate-limiting-strategies?utm_source=chatgpt.com) - rate limiting.
- [Efficient Client-Server Communication: An Overview of Protocols and Techniques](https://medium.com/%40pavlokolodka/efficient-client-server-communication-an-overview-of-protocols-and-techniques-f73c1c1016d?utm_source=chatgpt.com) - synchronous versus asynchronous.
- [A Crash Course on REST APIs](https://blog.bytebytego.com/p/a-crash-course-on-rest-apis?utm_source=chatgpt.com) - asynchronous processing.
- [Database Connection Pooling: Optimizing Database Performance](https://www.linkedin.com/posts/joud-awad_a-database-connection-pool-is-a-cache-of-activity-7412570804913106944-udCq?utm_source=chatgpt.com) - connection pooling.
- [High Availability and Scalable Reads](https://www.tigerdata.com/blog/scalable-postgresql-high-availability-read-scalability-streaming-replication-fb95023e2af?utm_source=chatgpt.com) - read replicas.
- [The Only System Design Interview Framework You Need in 2026](https://medium.com/system-design-mastery-series/the-only-system-design-interview-framework-you-need-in-2026-931639038930?utm_source=chatgpt.com) - the interview framework.
- [Building a High-Performance URL Shortener: System Design Deep Dive](https://medium.com/%40jiteshofficial2004/building-a-high-performance-url-shortener-system-design-deep-dive-5a77d51938b0?utm_source=chatgpt.com) - the assignment.

And on this site:

- [The Day 2 labs](#16-labs) - the four scripts behind the numbers on this page.
- [Caching strategies in system design](/system-design/07-caching-strategies/) - the deep dive behind [section 4](#4-caching).
- [The OSI model](/system-design/05-the-osi-model/) - why "Layer 4" and "Layer 7" are named that way.
- [NGINX as a reverse proxy](/system-design/06-nginx-reverse-proxy/) - an L7 proxy you can run.

---

## 16. Labs

Four scripts, all included here in the main article. They need nothing but the
standard library, so they run offline and take a second each. Copy a full
script into a file with the name shown, then run it with `uv run`.

The four scripts are a load balancing simulation, the three cache failure
modes, a rate limiter comparison, and the capacity arithmetic. Each is
reproduced in full with the real output of one run underneath it.

---

### 1. Load balancing

**The idea:** five algorithms, one fleet, and the same workload. The fleet has
three instances of different sizes - 2, 4 and 8 vCPU - and the arrival rate
is high enough that a badly-spread workload builds a queue on the smallest
box.

The model is a queueing model: a server holds a limited number of requests
at once, each request takes a fixed amount of server time, and a request
that arrives at a full server waits for the first one to finish.

```bash
uv run python 00_load_balancing.py
```

<details>
<summary><code>00_load_balancing.py</code> — full script</summary>

```python
"""Load balancing: five algorithms, one fleet, and the numbers they produce.

    uv run python 00_load_balancing.py

The scenario: three FastAPI instances behind a load balancer. API-1 has
2 vCPU, API-2 has 4, API-3 has 8. Traffic arrives. Which instance gets it?

The script runs the same workload through five algorithms and prints what
each one did - how the requests were distributed, how much work each server
had to do relative to what it can do, and what that did to the latency.

The model is a simple queueing model. A server can hold a limited number of
requests at once, each request takes a fixed amount of server time, and a
request that arrives at a full server waits for the first one to finish. It
is not a benchmark - it is a way to see the shape of each algorithm.
"""

from __future__ import annotations

import zlib
from dataclasses import dataclass, field


@dataclass
class Server:
    """One backend instance and the work queued on it."""

    name: str
    vcpu: int
    concurrency: int  # requests it can hold at once
    alive: bool = True
    in_flight: list[float] = field(default_factory=list)  # completion times
    assigned_requests: int = 0
    latencies_ms: list[float] = field(default_factory=list)

    def throughput(self, service_time: float) -> float:
        """The requests per second this server can serve at full speed."""
        return self.concurrency / service_time

    def average_latency_ms(self) -> float:
        """The mean latency this server has produced so far."""
        if not self.latencies_ms:
            return 0.0
        return sum(self.latencies_ms) / len(self.latencies_ms)

    def queue_length(self, now: float) -> int:
        """How many requests are running or waiting at `now`."""
        return len([finish for finish in self.in_flight if finish > now])

    def take_request(self, now: float, service_time: float) -> tuple[float, float]:
        """Accept a request and return (wait seconds, completion time)."""
        self.in_flight = [finish for finish in self.in_flight if finish > now]

        if len(self.in_flight) < self.concurrency:
            start = now
        else:
            start = min(self.in_flight)

        completion = start + service_time
        self.in_flight.append(completion)
        return start - now, completion


# --- the fleet and the workload ----------------------------------------------

REQUESTS = 54_000
SECONDS = 60
SERVICE_TIME = 0.040  # each request occupies a server for 40 ms
CLIENT_IPS = [f"10.0.0.{index}" for index in range(1, 11)]


def build_fleet() -> list[Server]:
    """Three instances with different sizes. API-3 is the fastest."""
    return [
        Server(name="API-1", vcpu=2, concurrency=8),
        Server(name="API-2", vcpu=4, concurrency=16),
        Server(name="API-3", vcpu=8, concurrency=32),
    ]


def arrival_times() -> list[float]:
    """When each request arrives, in seconds."""
    gap = SECONDS / REQUESTS
    return [index * gap for index in range(REQUESTS)]


def clients() -> list[str]:
    """The client IP for each request."""
    return [CLIENT_IPS[index % len(CLIENT_IPS)] for index in range(REQUESTS)]


def stable_hash(text: str) -> int:
    """A hash that is the same on every run, unlike the built-in one."""
    return zlib.crc32(text.encode("utf-8"))


# --- the algorithms ----------------------------------------------------------
# Each one takes the fleet and the request, and returns the chosen server.


def round_robin(fleet: list[Server], request_index: int, client_ip: str, arrival: float) -> Server:
    """Next server in the list, in order. Size is ignored."""
    alive = [server for server in fleet if server.alive]
    return alive[request_index % len(alive)]


def weighted_round_robin(fleet: list[Server], request_index: int, client_ip: str, arrival: float) -> Server:
    """Next server, in proportion to how much it can take."""
    alive = [server for server in fleet if server.alive]
    total_concurrency = sum(server.concurrency for server in alive)
    position = request_index % total_concurrency
    cursor = 0
    for server in alive:
        cursor += server.concurrency
        if position < cursor:
            return server
    return alive[-1]


def least_connections(fleet: list[Server], request_index: int, client_ip: str, arrival: float) -> Server:
    """The server with the fewest requests running or waiting."""
    alive = [server for server in fleet if server.alive]
    return min(alive, key=lambda server: server.queue_length(arrival))


def ip_hash(fleet: list[Server], request_index: int, client_ip: str, arrival: float) -> Server:
    """The server the client IP hashes to - so a client always lands the same."""
    alive = [server for server in fleet if server.alive]
    total_concurrency = sum(server.concurrency for server in alive)
    target = stable_hash(client_ip) % total_concurrency
    cursor = 0
    for server in alive:
        cursor += server.concurrency
        if target < cursor:
            return server
    return alive[-1]


def least_response_time(fleet: list[Server], request_index: int, client_ip: str, arrival: float) -> Server:
    """The server that has been answering fastest."""
    alive = [server for server in fleet if server.alive]
    return min(alive, key=lambda server: server.average_latency_ms())


ALGORITHMS = {
    "round robin": round_robin,
    "weighted round robin": weighted_round_robin,
    "least connections": least_connections,
    "ip hash": ip_hash,
    "least response time": least_response_time,
}


# --- the simulation ----------------------------------------------------------


def percentile(values: list[float], fraction: float) -> float:
    """The value below which `fraction` of the samples fall."""
    if not values:
        return 0.0
    ordered = sorted(values)
    index = int(len(ordered) * fraction) - 1
    if index < 0:
        index = 0
    return ordered[index]


def run(algorithm) -> tuple[list[Server], list[float]]:
    """Run the workload through one algorithm and return the fleet and latencies."""
    fleet = build_fleet()
    times = arrival_times()
    ips = clients()
    all_latencies: list[float] = []

    for index, arrival in enumerate(times):
        server = algorithm(fleet, index, ips[index], arrival)
        wait, _completion = server.take_request(arrival, SERVICE_TIME)

        latency_ms = (wait + SERVICE_TIME) * 1000
        server.assigned_requests += 1
        server.latencies_ms.append(latency_ms)
        all_latencies.append(latency_ms)

    return fleet, all_latencies


def print_report(name: str, fleet: list[Server], latencies: list[float]) -> None:
    """Print the distribution and the latency the algorithm produced."""
    print(f"  {name}")
    for server in fleet:
        maximum = server.throughput(SERVICE_TIME)
        utilisation = server.assigned_requests / (maximum * SECONDS)
        print(
            f"    {server.name}  requests {server.assigned_requests:>6}"
            f"   max {maximum:>5.0f}/s   utilisation {utilisation:>5.0%}"
            f"   mean latency {server.average_latency_ms():>8.1f} ms"
        )
    print(
        f"    overall p50 {percentile(latencies, 0.50):>7.1f} ms"
        f"   p95 {percentile(latencies, 0.95):>8.1f} ms"
        f"   worst {max(latencies):>9.1f} ms"
    )
    print()


def main() -> None:
    # --- 1. the fleet --------------------------------------------------------
    print("== 1. the fleet and the workload ==")
    fleet = build_fleet()
    for server in fleet:
        print(
            f"  {server.name}  {server.vcpu} vCPU   holds {server.concurrency} requests"
            f"   max {server.throughput(SERVICE_TIME):>5.0f} requests/second"
        )
    print()
    print(f"  workload: {REQUESTS:,} requests over {SECONDS} seconds")
    print(f"  arrival rate: {REQUESTS / SECONDS:.0f} requests/second")
    print(f"  each request occupies a server for {SERVICE_TIME * 1000:.0f} ms")
    print(f"  total capacity available: {sum(server.throughput(SERVICE_TIME) for server in fleet):,.0f} requests/second")
    print()
    print("  The fleet can take it - but only if the traffic is spread in")
    print("  proportion to the sizes of the machines. That is the whole")
    print("  argument between the algorithms.")

    # --- 2. five algorithms --------------------------------------------------
    print("\n== 2. the same workload through five algorithms ==")
    for name, algorithm in ALGORITHMS.items():
        used_fleet, latencies = run(algorithm)
        print_report(name, used_fleet, latencies)

    # --- 3. what each one is good for ---------------------------------------
    print("== 3. reading the results ==")
    print("  Round robin ignores size: API-1 gets the same traffic as API-3,")
    print("  so API-1 goes over capacity and its queue grows, while API-3 runs")
    print("  at a fraction of its capacity. The p95 tells you which algorithm")
    print("  to use, long before a user complains.")
    print()
    print("  Weighted round robin matches the traffic to the capacity. That is")
    print("  what you want when the instances are different sizes - which is")
    print("  most of the time, once autoscaling has added a few of them.")
    print()
    print("  Least connections adapts to a server that is slow right now, so it")
    print("  copes with a stuck instance. It does not know about size.")
    print()
    print("  IP hash sticks a client to one server, which is what you want for")
    print("  session affinity - and the wrong thing when one server is smaller")
    print("  than the others, because the hash does not know the sizes either.")
    print()
    print("  Least response time is the most adaptive, and the most expensive")
    print("  to run: every request needs the current average latency of every")
    print("  server, which means shared state between the balancer and the fleet.")

    # --- 4. health checks ---------------------------------------------------
    print("\n== 4. an instance dies ==")
    fleet, _ = run(round_robin)
    print("  before the crash:")
    for server in fleet:
        print(f"    {server.name}  {server.assigned_requests:,} requests")
    fleet[1].alive = False
    print("  API-2 is marked unhealthy by the health check")
    fleet, latencies = run(round_robin)
    print("  after the crash, with the health check applied:")
    for server in fleet:
        state = "alive" if server.alive else "unhealthy - no traffic"
        print(f"    {server.name}  {server.assigned_requests:,} requests   {state}")
    print(f"  overall p95 latency {percentile(latencies, 0.95):,.1f} ms")
    print()
    print("  The balancer stops sending traffic to the dead instance and the")
    print("  rest absorb it. Without the health check the requests would keep")
    print("  arriving and failing, one connection timeout at a time.")

    # --- 5. the layer 4 versus layer 7 point --------------------------------
    print("\n== 5. why the layer matters ==")
    print("  A layer 4 balancer sees sockets. It can send every request for")
    print("  api.example.com to one group of servers, but it cannot send")
    print("  /reports to a bigger pool and /health to a smaller one.")
    print()
    print("  A layer 7 balancer reads the URL, so it can route by path:")
    print("    /api/v1/documents  -> the document service")
    print("    /api/v1/reports     -> the reporting service")
    print("    /api/v1/ask        -> the AI service")
    print()
    print("  That is the difference between a load balancer and an API gateway,")
    print("  and it is a routing decision, not a scaling one.")


if __name__ == "__main__":
    main()
```

</details>

```text
== 1. the fleet and the workload ==
  API-1  2 vCPU   holds 8 requests   max   200 requests/second
  API-2  4 vCPU   holds 16 requests   max   400 requests/second
  API-3  8 vCPU   holds 32 requests   max   800 requests/second

  workload: 54,000 requests over 60 seconds
  arrival rate: 900 requests/second
  each request occupies a server for 40 ms
  total capacity available: 1,400 requests/second

  The fleet can take it - but only if the traffic is spread in
  proportion to the sizes of the machines. That is the whole
  argument between the algorithms.

== 2. the same workload through five algorithms ==
  round robin
    API-1  requests  18000   max   200/s   utilisation  150%   mean latency     46.5 ms
    API-2  requests  18000   max   400/s   utilisation   75%   mean latency     40.0 ms
    API-3  requests  18000   max   800/s   utilisation   38%   mean latency     40.0 ms
    overall p50    40.0 ms   p95     53.3 ms   worst      56.7 ms

  weighted round robin
    API-1  requests   7720   max   200/s   utilisation   64%   mean latency     40.0 ms
    API-2  requests  15432   max   400/s   utilisation   64%   mean latency     40.0 ms
    API-3  requests  30848   max   800/s   utilisation   64%   mean latency     40.0 ms
    overall p50    40.0 ms   p95     40.0 ms   worst      40.0 ms

  least connections
    API-1  requests  16733   max   200/s   utilisation  139%   mean latency     45.8 ms
    API-2  requests  19261   max   400/s   utilisation   80%   mean latency     40.0 ms
    API-3  requests  18006   max   800/s   utilisation   38%   mean latency     40.0 ms
    overall p50    40.0 ms   p95     54.4 ms   worst      56.7 ms

  ip hash
    API-1  requests   5400   max   200/s   utilisation   45%   mean latency     40.0 ms
    API-2  requests  21600   max   400/s   utilisation   90%   mean latency     40.0 ms
    API-3  requests  27000   max   800/s   utilisation   56%   mean latency     40.0 ms
    overall p50    40.0 ms   p95     40.0 ms   worst      40.0 ms

  least response time
    API-1  requests      9   max   200/s   utilisation    0%   mean latency     43.2 ms
    API-2  requests   1428   max   400/s   utilisation    6%   mean latency     41.3 ms
    API-3  requests  52563   max   800/s   utilisation  110%   mean latency     41.3 ms
    overall p50    41.1 ms   p95     44.4 ms   worst      68.9 ms

== 3. reading the results ==
  Round robin ignores size: API-1 gets the same traffic as API-3,
  so API-1 goes over capacity and its queue grows, while API-3 runs
  at a fraction of its capacity. The p95 tells you which algorithm
  to use, long before a user complains.

  Weighted round robin matches the traffic to the capacity. That is
  what you want when the instances are different sizes - which is
  most of the time, once autoscaling has added a few of them.

  Least connections adapts to a server that is slow right now, so it
  copes with a stuck instance. It does not know about size.

  IP hash sticks a client to one server, which is what you want for
  session affinity - and the wrong thing when one server is smaller
  than the others, because the hash does not know the sizes either.

  Least response time is the most adaptive, and the most expensive
  to run: every request needs the current average latency of every
  server, which means shared state between the balancer and the fleet.

== 4. an instance dies ==
  before the crash:
    API-1  18,000 requests
    API-2  18,000 requests
    API-3  18,000 requests
  API-2 is marked unhealthy by the health check
  after the crash, with the health check applied:
    API-1  18,000 requests   alive
    API-2  18,000 requests   alive
    API-3  18,000 requests   alive
  overall p95 latency 53.3 ms

  The balancer stops sending traffic to the dead instance and the
  rest absorb it. Without the health check the requests would keep
  arriving and failing, one connection timeout at a time.

== 5. why the layer matters ==
  A layer 4 balancer sees sockets. It can send every request for
  api.example.com to one group of servers, but it cannot send
  /reports to a bigger pool and /health to a smaller one.

  A layer 7 balancer reads the URL, so it can route by path:
    /api/v1/documents  -> the document service
    /api/v1/reports     -> the reporting service
    /api/v1/ask        -> the AI service

  That is the difference between a load balancer and an API gateway,
  and it is a routing decision, not a scaling one.
```

**What to notice.** Three results are worth remembering.

Round robin sends a third of the traffic to the 2 vCPU box, which then runs
at 150% of its capacity while the 8 vCPU box sits at 38%. Weighted round
robin matches the traffic to the capacity and every box runs at 64%, with a
p95 of exactly the service time.

Least response time is the interesting failure. It sends 97% of the traffic
to the fastest box - which is the one with the most capacity - and then
overloads it at 110%. It optimises latency per request, not fairness, and
it needs shared state between the balancer and the fleet to work at all.

IP hash looks reasonable and is not: the hash knows nothing about the size
of the boxes, so API-2 ended up at 90% while API-1 ran at 45%. It is the
right algorithm for session affinity and the wrong one for uneven hardware.

---

### 2. Caching

**The idea:** cache-aside, and then the three ways a cache fails in
production - a stampede, a penetration and an avalanche. Each one has a
fix, and each fix is a few lines.

The script uses `asyncio` so the failures are genuinely concurrent: the
stampede is real simultaneous requests, not a loop pretending to be one.

```bash
uv run python 01_caching.py
```

<details>
<summary><code>01_caching.py</code> — full script</summary>

```python
"""Caching: cache-aside, TTL, and the three ways a cache fails you.

    uv run python 01_caching.py

The pattern under test is cache-aside: the application checks the cache,
falls through to the database on a miss, and writes the result back with a
time to live.

Then the script breaks it in the three ways a cache breaks in production:

1. A stampede - the key expires and every waiting request rebuilds it.
2. Penetration - the key does not exist, so nothing is ever cached.
3. An avalanche - a thousand keys all expire at the same second.

Each one has a fix, and each fix is a few lines. That is the point: the
fixes are small, and they are only obvious if you have seen the failure.
"""

from __future__ import annotations

import asyncio
import random
from dataclasses import dataclass, field

DOCUMENT_COUNT = 100
REQUESTS = 10_000
CACHE_TTL_SECONDS = 60
DATABASE_LATENCY_SECONDS = 0.020


@dataclass
class FakeRedis:
    """A cache with a time to live, and counters so we can see what it did."""

    entries: dict[str, tuple[str, float]] = field(default_factory=dict)
    hits: int = 0
    misses: int = 0
    sets: int = 0

    async def get(self, key: str, now: float) -> str | None:
        """Return the value, or None when it is missing or expired."""
        entry = self.entries.get(key)
        if entry is None:
            self.misses += 1
            return None
        value, expires_at = entry
        if expires_at <= now:
            self.misses += 1
            return None
        self.hits += 1
        return value

    async def set(self, key: str, value: str, ttl: float, now: float) -> None:
        """Store a value with an expiry."""
        self.entries[key] = (value, now + ttl)
        self.sets += 1

    async def delete(self, key: str) -> None:
        """Remove a value - this is how invalidation works."""
        self.entries.pop(key, None)


@dataclass
class FakeDatabase:
    """The database behind the cache, with a call counter."""

    rows: dict[str, str] = field(default_factory=dict)
    calls: int = 0

    async def load(self, key: str) -> str | None:
        """Read one row. This is the expensive call we want to avoid."""
        self.calls += 1
        await asyncio.sleep(DATABASE_LATENCY_SECONDS)
        return self.rows.get(key)


class SingleFlight:
    """One rebuild per key at a time.

    Without this, a hundred requests waiting on an expired key each run the
    rebuild. With it, one runs it and the other ninety-nine wait for the
    answer that is already on its way.
    """

    def __init__(self) -> None:
        self.locks: dict[str, asyncio.Lock] = {}
        self.guard = asyncio.Lock()

    async def lock_for(self, key: str) -> asyncio.Lock:
        """The lock for this key, created on first use."""
        async with self.guard:
            if key not in self.locks:
                self.locks[key] = asyncio.Lock()
            return self.locks[key]


class CacheAsideService:
    """Cache-aside, with optional single-flight and optional negative caching."""

    def __init__(
        self,
        cache: FakeRedis,
        database: FakeDatabase,
        ttl: float = CACHE_TTL_SECONDS,
        use_single_flight: bool = False,
        negative_ttl: float | None = None,
    ) -> None:
        self.cache = cache
        self.database = database
        self.ttl = ttl
        self.use_single_flight = use_single_flight
        self.negative_ttl = negative_ttl
        self.single_flight = SingleFlight()

    async def get(self, key: str, now: float) -> str | None:
        """The cache-aside read path."""
        cached = await self.cache.get(key, now)
        if cached is not None:
            return cached

        if not self.use_single_flight:
            return await self._load_and_cache(key, now)

        lock = await self.single_flight.lock_for(key)
        async with lock:
            # Check again - another request may have rebuilt it while we
            # waited for the lock.
            cached = await self.cache.get(key, now)
            if cached is not None:
                return cached
            return await self._load_and_cache(key, now)

    async def _load_and_cache(self, key: str, now: float) -> str | None:
        """Read the database and cache the result."""
        value = await self.database.load(key)
        if value is not None:
            await self.cache.set(key, value, self.ttl, now)
        elif self.negative_ttl is not None:
            # Cache the fact that it is missing, so we stop asking.
            await self.cache.set(key, "__missing__", self.negative_ttl, now)
        return value


def build_database(count: int) -> FakeDatabase:
    """A database with `count` rows in it."""
    database = FakeDatabase()
    for index in range(count):
        database.rows[f"document:{index}"] = f"the body of document {index}"
    return database


async def scenario_warm_cache() -> None:
    """Ten thousand reads over a hundred documents."""
    print("== 1. a warm cache ==")
    cache = FakeRedis()
    database = build_database(DOCUMENT_COUNT)
    service = CacheAsideService(cache, database)

    for index in range(REQUESTS):
        key = f"document:{index % DOCUMENT_COUNT}"
        await service.get(key, now=0.0)

    print(f"  requests                     {REQUESTS:,}")
    print(f"  distinct documents           {DOCUMENT_COUNT}")
    print(f"  cache hits                   {cache.hits:,}")
    print(f"  cache misses                 {cache.misses:,}")
    print(f"  database calls               {database.calls:,}")
    print(f"  hit rate                     {cache.hits / (cache.hits + cache.misses):.1%}")
    print()
    print(f"  {DOCUMENT_COUNT} database calls instead of {REQUESTS:,}.")
    print("  That is the whole value of the cache, in one line.")


async def scenario_stampede() -> None:
    """The key expires and every waiting request rebuilds it."""
    print("\n== 2. the stampede ==")
    print("  A key expires. Two hundred requests arrive in the same second.")
    print()

    for use_single_flight in (False, True):
        cache = FakeRedis()
        database = build_database(1)
        service = CacheAsideService(cache, database, use_single_flight=use_single_flight)

        # Warm the cache, then let it expire.
        await service.get("document:0", now=0.0)
        cache.entries.clear()
        database.calls = 0  # count only the stampede, not the warm-up

        # Two hundred requests, all at once, all missing.
        await asyncio.gather(*[service.get("document:0", now=1.0) for _ in range(200)])

        label = "with single-flight" if use_single_flight else "without single-flight"
        print(f"  {label}")
        print(f"    database calls            {database.calls}")
    print()
    print("  Two hundred requests, two hundred rebuilds - and every rebuild")
    print("  hits the database for the same row. Single-flight turns that into")
    print("  one call, and the other requests wait for the answer that is")
    print("  already coming.")


async def scenario_penetration() -> None:
    """Requests for a row that does not exist."""
    print("\n== 3. the penetration ==")
    print("  A client asks for a document that was deleted. Nothing is cached,")
    print("  because there is nothing to cache - so every request reaches the")
    print("  database.")

    for negative_ttl in (None, 30.0):
        cache = FakeRedis()
        database = build_database(1)
        service = CacheAsideService(cache, database, negative_ttl=negative_ttl)

        for _ in range(500):
            await service.get("document:does-not-exist", now=0.0)

        label = "with negative caching" if negative_ttl else "without negative caching"
        print(f"  {label}")
        print(f"    database calls            {database.calls}")
    print()
    print("  Negative caching stores the *absence* for a short time. The")
    print("  attacker gets the same answer, and the database stops paying for")
    print("  it. Keep the negative TTL short - a deleted document should come")
    print("  back quickly.")


async def scenario_avalanche() -> None:
    """A thousand keys, all expiring at the same second."""
    print("\n== 4. the avalanche ==")
    print("  A thousand keys were written at the same moment with the same")
    print("  time to live. At the second they expire, they all miss at once.")

    for jitter in (False, True):
        cache = FakeRedis()
        database = build_database(1000)
        service = CacheAsideService(cache, database)

        generator = random.Random(2026)
        for index in range(1000):
            key = f"document:{index}"
            ttl = CACHE_TTL_SECONDS
            if jitter:
                # Every key gets a slightly different lifetime.
                ttl = CACHE_TTL_SECONDS + generator.randint(-12, 12)
            await cache.set(key, database.rows[key], ttl, now=0.0)

        # One second after the shared expiry, everything asks again.
        await asyncio.gather(
            *[
                service.get(f"document:{index}", now=CACHE_TTL_SECONDS + 1)
                for index in range(1000)
            ]
        )

        label = "with TTL jitter" if jitter else "without TTL jitter"
        print(f"  {label}")
        print(f"    database calls            {database.calls}")
    print()
    print("  Jitter is one random number per entry, and it turns a spike into")
    print("  a slope. It is the cheapest fix on this page and the one most")
    print("  often forgotten.")


async def main() -> None:
    await scenario_warm_cache()
    await scenario_stampede()
    await scenario_penetration()
    await scenario_avalanche()


if __name__ == "__main__":
    asyncio.run(main())
```

</details>

```text
== 1. a warm cache ==
  requests                     10,000
  distinct documents           100
  cache hits                   9,900
  cache misses                 100
  database calls               100
  hit rate                     99.0%

  100 database calls instead of 10,000.
  That is the whole value of the cache, in one line.

== 2. the stampede ==
  A key expires. Two hundred requests arrive in the same second.

  without single-flight
    database calls            200
  with single-flight
    database calls            1

  Two hundred requests, two hundred rebuilds - and every rebuild
  hits the database for the same row. Single-flight turns that into
  one call, and the other requests wait for the answer that is
  already coming.

== 3. the penetration ==
  A client asks for a document that was deleted. Nothing is cached,
  because there is nothing to cache - so every request reaches the
  database.
  without negative caching
    database calls            500
  with negative caching
    database calls            1

  Negative caching stores the *absence* for a short time. The
  attacker gets the same answer, and the database stops paying for
  it. Keep the negative TTL short - a deleted document should come
  back quickly.

== 4. the avalanche ==
  A thousand keys were written at the same moment with the same
  time to live. At the second they expire, they all miss at once.
  without TTL jitter
    database calls            1000
  with TTL jitter
    database calls            534

  Jitter is one random number per entry, and it turns a spike into
  a slope. It is the cheapest fix on this page and the one most
  often forgotten.
```

**What to notice.** The numbers are starker than most people expect.

Two hundred requests arriving on an expired key caused **two hundred**
identical database reads. With single-flight, **one**. The fix is not a
bigger cache and not a bigger database - it is one lock per key and a
second check inside it.

Five hundred requests for a row that does not exist caused **five hundred**
database reads, because there is nothing to cache and therefore nothing
that gets cached. Negative caching turned that into **one**.

And a thousand keys written at the same moment all expired at the same
moment: **1,000** simultaneous misses. TTL jitter turned the spike into
**534** requests spread across the window.

All three fixes are cheap. All three are forgotten, and all three show up
in production as "the database is fine until it suddenly is not".

---

### 3. Rate limiting

**The idea:** four algorithms, the same limit - 10 requests per 10
seconds - and two workloads. The first is a burst of 25 requests in the same
instant. The second puts 10 requests on each side of a window boundary,
which is where the algorithms separate.

```bash
uv run python 02_rate_limiting.py
```

<details>
<summary><code>02_rate_limiting.py</code> — full script</summary>

```python
"""Rate limiting: four algorithms, the same traffic, and very different results.

    uv run python 02_rate_limiting.py

The limit under test is 10 requests per 10 seconds - one per second
sustained, with room for a burst of ten.

Two workloads are run through each algorithm:

1. A burst of 25 requests in the same instant.
2. A burst of 10 requests on each side of a window boundary.

The second one is where the algorithms separate. A fixed window lets a
client send 20 requests in 200 milliseconds, because the counter resets on
the clock rather than on the traffic. That is the burst that takes a
service down.
"""

from __future__ import annotations

from dataclasses import dataclass, field

LIMIT = 10
WINDOW_SECONDS = 10.0
BURST_CAPACITY = 10
REFILL_PER_SECOND = 1.0


@dataclass
class Decision:
    """One request and what the limiter decided about it."""

    at: float
    accepted: bool
    wait: float = 0.0


# --- the traffic -------------------------------------------------------------


def burst_workload(count: int, at: float) -> list[tuple[float, int]]:
    """`count` requests, all arriving at the same instant."""
    return [(at, count)]


def boundary_workload(count: int) -> list[tuple[float, int]]:
    """`count` requests just before a window boundary, and the same just after."""
    return [(WINDOW_SECONDS - 0.1, count), (WINDOW_SECONDS + 0.1, count)]


def steady_workload() -> list[tuple[float, int]]:
    """Two requests a second for ten seconds."""
    return [(float(second), 2) for second in range(10)]


# --- the algorithms ----------------------------------------------------------


def fixed_window(events: list[tuple[float, int]]) -> list[Decision]:
    """Count requests in the current clock window.

    Simple, one counter per window, and it resets on the clock - which is
    both its weakness and its strength.
    """
    decisions: list[Decision] = []
    counters: dict[int, int] = {}

    for at, count in events:
        window = int(at // WINDOW_SECONDS)
        for _ in range(count):
            used = counters.get(window, 0)
            if used < LIMIT:
                counters[window] = used + 1
                decisions.append(Decision(at=at, accepted=True))
            else:
                decisions.append(Decision(at=at, accepted=False))

    return decisions


def sliding_window_counter(events: list[tuple[float, int]]) -> list[Decision]:
    """Weight the previous window by how far into the current one we are.

    An approximation of a true sliding window: two counters instead of one
    log per client, and no boundary burst.
    """
    decisions: list[Decision] = []
    counters: dict[int, int] = {}

    for at, count in events:
        current = int(at // WINDOW_SECONDS)
        previous = current - 1
        fraction = (at % WINDOW_SECONDS) / WINDOW_SECONDS

        for _ in range(count):
            current_count = counters.get(current, 0)
            previous_count = counters.get(previous, 0)
            estimate = current_count + previous_count * (1.0 - fraction)

            if estimate < LIMIT:
                counters[current] = current_count + 1
                decisions.append(Decision(at=at, accepted=True))
            else:
                decisions.append(Decision(at=at, accepted=False))

    return decisions


def token_bucket(events: list[tuple[float, int]]) -> list[Decision]:
    """Tokens refill at a steady rate; each request spends one.

    The bucket size is the burst allowance, and the refill rate is the
    sustained rate. Both are explicit.
    """
    decisions: list[Decision] = []
    tokens = float(BURST_CAPACITY)
    last_refill = 0.0

    for at, count in events:
        tokens = min(float(BURST_CAPACITY), tokens + (at - last_refill) * REFILL_PER_SECOND)
        last_refill = at

        for _ in range(count):
            if tokens >= 1.0:
                tokens -= 1.0
                decisions.append(Decision(at=at, accepted=True))
            else:
                decisions.append(Decision(at=at, accepted=False))

    return decisions


def leaky_bucket(events: list[tuple[float, int]]) -> list[Decision]:
    """Requests queue up and leave at a fixed rate.

    Nothing is rejected while there is room in the queue - the request is
    delayed instead. That is the difference from a token bucket.
    """
    decisions: list[Decision] = []
    queue: list[float] = []
    drain = REFILL_PER_SECOND

    for at, count in events:
        for _ in range(count):
            if len(queue) < BURST_CAPACITY:
                start = max(at, queue[-1]) if queue else at
                finish = start + 1.0 / drain
                queue.append(finish)
                decisions.append(Decision(at=at, accepted=True, wait=finish - at))
            else:
                decisions.append(Decision(at=at, accepted=False))

    return decisions


ALGORITHMS = {
    "fixed window": fixed_window,
    "sliding window counter": sliding_window_counter,
    "token bucket": token_bucket,
    "leaky bucket": leaky_bucket,
}


# --- the measurement ---------------------------------------------------------


def largest_burst(decisions: list[Decision]) -> int:
    """The most accepted requests inside any one-second window."""
    accepted = sorted(
        (decision.at for decision in decisions if decision.accepted),
    )
    largest = 0
    start = 0
    for end in range(len(accepted)):
        while accepted[end] - accepted[start] >= 1.0:
            start += 1
        largest = max(largest, end - start + 1)
    return largest


def print_report(name: str, decisions: list[Decision]) -> None:
    """Print what the limiter did with the traffic."""
    accepted = [decision for decision in decisions if decision.accepted]
    rejected = [decision for decision in decisions if not decision.accepted]
    total_wait = sum(decision.wait for decision in accepted)

    print(f"  {name}")
    print(f"    accepted              {len(accepted):>4}")
    print(f"    rejected              {len(rejected):>4}")
    print(f"    largest burst in 1s   {largest_burst(decisions):>4}")
    print(f"    total queueing delay  {total_wait:>8.1f} s")
    print()


def main() -> None:
    print("== 1. the limit and the traffic ==")
    print(f"  limit            {LIMIT} requests per {WINDOW_SECONDS:.0f} seconds")
    print(f"  sustained rate   {LIMIT / WINDOW_SECONDS:.1f} requests/second")
    print(f"  burst allowance  {BURST_CAPACITY} requests")
    print()

    # --- 2. the burst ------------------------------------------------------
    print("== 2. twenty-five requests in the same instant ==")
    events = burst_workload(25, at=0.0)
    for name, algorithm in ALGORITHMS.items():
        print_report(name, algorithm(events))

    print("  Every limiter holds the line at 10. The difference shows up in")
    print("  the next scenario, and in what happens to the requests that")
    print("  were not rejected but delayed.")

    # --- 3. the boundary ----------------------------------------------------
    print("\n== 3. ten requests just before a window boundary, ten just after ==")
    events = boundary_workload(10)
    for name, algorithm in ALGORITHMS.items():
        print_report(name, algorithm(events))

    print("  The fixed window accepted 20 requests inside 200 milliseconds.")
    print("  The counter reset on the clock, and the client spent both sides")
    print("  of the boundary. This is the burst that takes a service down,")
    print("  and it is why a fixed window is only safe when the limit is")
    print("  high enough that the burst does not matter.")

    # --- 4. the sustained load ---------------------------------------------
    print("\n== 4. two requests a second for ten seconds ==")
    events = steady_workload()
    for name, algorithm in ALGORITHMS.items():
        decisions = algorithm(events)
        accepted = len([decision for decision in decisions if decision.accepted])
        print(f"  {name:<24} accepted {accepted:>3} of {len(decisions)}")
    print()
    print("  All four handle steady traffic the same way. The algorithms only")
    print("  differ at the edges - which is exactly where the failures are.")
    print()
    print("  The token bucket accepted 19, and that is not a bug. A token")
    print("  bucket limits a *rate* plus a *burst*, not a quota: the client")
    print("  spent its burst allowance of 10 at the start and then refilled")
    print("  one token a second. The other three limit a count over a window,")
    print("  so a client that arrives early spends the whole window at once.")
    print("  Both are defensible. You have to know which one you implemented.")

    # --- 5. which one to use ------------------------------------------------
    print("\n== 5. picking one ==")
    print("  Fixed window        - one counter, cheap, and bursty at the")
    print("                        boundary. Fine for a coarse quota.")
    print("  Sliding window      - smooth, and two counters per client. The")
    print("                        usual answer when the limit protects a")
    print("                        shared resource.")
    print("  Token bucket        - allows a burst of exactly the bucket size,")
    print("                        then refills steadily. The right answer")
    print("                        for an API with a cost per call, because")
    print("                        the burst size is the thing you want to")
    print("                        cap.")
    print("  Leaky bucket        - queues instead of rejecting. Right for a")
    print("                        pipeline that must not lose work, wrong")
    print("                        for an interactive API, where the user")
    print("                        is waiting.")
    print()
    print("  For the AI platform, the token bucket is the one to reach for:")
    print("  the bucket size is the burst of LLM calls you are willing to")
    print("  absorb, and the refill rate is the spend you can afford per")
    print("  second.")


if __name__ == "__main__":
    main()
```

</details>

```text
== 1. the limit and the traffic ==
  limit            10 requests per 10 seconds
  sustained rate   1.0 requests/second
  burst allowance  10 requests

== 2. twenty-five requests in the same instant ==
  fixed window
    accepted                10
    rejected                15
    largest burst in 1s     10
    total queueing delay       0.0 s

  sliding window counter
    accepted                10
    rejected                15
    largest burst in 1s     10
    total queueing delay       0.0 s

  token bucket
    accepted                10
    rejected                15
    largest burst in 1s     10
    total queueing delay       0.0 s

  leaky bucket
    accepted                10
    rejected                15
    largest burst in 1s     10
    total queueing delay      55.0 s

  Every limiter holds the line at 10. The difference shows up in
  the next scenario, and in what happens to the requests that
  were not rejected but delayed.

== 3. ten requests just before a window boundary, ten just after ==
  fixed window
    accepted                20
    rejected                 0
    largest burst in 1s     20
    total queueing delay       0.0 s

  sliding window counter
    accepted                11
    rejected                 9
    largest burst in 1s     11
    total queueing delay       0.0 s

  token bucket
    accepted                10
    rejected                10
    largest burst in 1s     10
    total queueing delay       0.0 s

  leaky bucket
    accepted                10
    rejected                10
    largest burst in 1s     10
    total queueing delay      55.0 s

  The fixed window accepted 20 requests inside 200 milliseconds.
  The counter reset on the clock, and the client spent both sides
  of the boundary. This is the burst that takes a service down,
  and it is why a fixed window is only safe when the limit is
  high enough that the burst does not matter.

== 4. two requests a second for ten seconds ==
  fixed window             accepted  10 of 20
  sliding window counter   accepted  10 of 20
  token bucket             accepted  19 of 20
  leaky bucket             accepted  10 of 20

  All four handle steady traffic the same way. The algorithms only
  differ at the edges - which is exactly where the failures are.

  The token bucket accepted 19, and that is not a bug. A token
  bucket limits a *rate* plus a *burst*, not a quota: the client
  spent its burst allowance of 10 at the start and then refilled
  one token a second. The other three limit a count over a window,
  so a client that arrives early spends the whole window at once.
  Both are defensible. You have to know which one you implemented.

== 5. picking one ==
  Fixed window        - one counter, cheap, and bursty at the
                        boundary. Fine for a coarse quota.
  Sliding window      - smooth, and two counters per client. The
                        usual answer when the limit protects a
                        shared resource.
  Token bucket        - allows a burst of exactly the bucket size,
                        then refills steadily. The right answer
                        for an API with a cost per call, because
                        the burst size is the thing you want to
                        cap.
  Leaky bucket        - queues instead of rejecting. Right for a
                        pipeline that must not lose work, wrong
                        for an interactive API, where the user
                        is waiting.

  For the AI platform, the token bucket is the one to reach for:
  the bucket size is the burst of LLM calls you are willing to
  absorb, and the refill rate is the spend you can afford per
  second.
```

**What to notice.** The boundary scenario is the whole lesson.

The fixed window accepted **20 requests inside 200 milliseconds**. Its
counter reset on the clock, and the client spent both sides of the boundary.
The sliding window counter accepted 11, and the token bucket 10. If your
rate limiter is a fixed window and the limit protects something expensive -
an LLM call, a database, a third-party API - that burst is a real bill.

The token bucket accepted 19 of the steady workload, and that is not a bug:
it limits a *rate* plus a *burst*, so the client spent its burst allowance
and then refilled one token a second. The other three limit a *count* over
a window. Both are defensible - but you have to know which one you
implemented, because they behave differently at the edges.

---

### 4. Capacity planning

**The idea:** the arithmetic behind the URL shortener assignment. Traffic,
storage, the application tier, and - the part most interviews get wrong -
how many database connections the fleet actually needs.

The connection sizing uses Little's Law: the average number of requests in
the system is the arrival rate multiplied by the average time each one
spends there.

```bash
uv run python 03_capacity_planning.py
```

<details>
<summary><code>03_capacity_planning.py</code> — full script</summary>

```python
"""Capacity planning: the numbers for the URL shortener assignment.

    uv run python 03_capacity_planning.py

The assignment asks for a system with 10 million users, 1 million URLs
created a day, 100 million redirects a day, a 5x peak, 99.99% availability
and a p95 redirect latency under 100 ms.

The script does the arithmetic that decides the architecture: the traffic,
the storage, the number of application instances, and - the part most
interviews get wrong - how many database connections the fleet needs.

Everything is driven by the assumptions at the top.
"""

from __future__ import annotations

# --- assumptions ------------------------------------------------------------

REGISTERED_USERS = 10_000_000
URLS_CREATED_PER_DAY = 1_000_000
REDIRECTS_PER_DAY = 100_000_000
PEAK_MULTIPLIER = 5
AVAILABILITY_TARGET = 99.99

BYTES_PER_URL_ROW = 560  # the row plus its index
BYTES_PER_CLICK_EVENT = 60  # timestamp, code, referrer, hashed agent, country

REQUESTS_PER_INSTANCE = 800  # a 2 vCPU instance, mostly cache hits
INSTANCE_HEADROOM = 1.3  # a third spare, for a deploy and a spike
CONNECTIONS_PER_INSTANCE = 20  # the default pool size in most frameworks

DATABASE_WRITE_PERCENT = 0.05  # the redirect path is a cache read
DATABASE_TRANSACTION_SECONDS = 0.050
POSTGRES_MAX_CONNECTIONS = 100  # the PostgreSQL default

CACHE_HIT_TARGET = 0.99

# Assumed unit costs. Prices move - recalculate rather than quoting these.
COST_PER_INSTANCE_MONTH = 30.0
COST_PER_CACHE_NODE_MONTH = 120.0
COST_PER_DATABASE_MONTH = 350.0
COST_PER_GIGABYTE_MONTH = 0.09

SECONDS_PER_DAY = 86_400
DAYS_PER_YEAR = 365


def money(amount: float) -> str:
    """Format a dollar amount with two decimals."""
    return f"${amount:,.2f}"


def main() -> None:
    # --- 1. the traffic ------------------------------------------------------
    print("== 1. traffic ==")
    average_redirects = REDIRECTS_PER_DAY / SECONDS_PER_DAY
    peak_redirects = average_redirects * PEAK_MULTIPLIER
    average_creates = URLS_CREATED_PER_DAY / SECONDS_PER_DAY
    peak_creates = average_creates * PEAK_MULTIPLIER

    print(f"  redirects per day                {REDIRECTS_PER_DAY:,}")
    print(f"  average redirects per second     {average_redirects:>10,.1f}")
    print(f"  peak redirects per second        {peak_redirects:>10,.1f}")
    print(f"  URLs created per day             {URLS_CREATED_PER_DAY:,}")
    print(f"  peak URL creations per second    {peak_creates:>10,.1f}")
    print()
    print("  The peak is the number to design for. The average is the number")
    print("  the bill is based on - and at this scale the two are far apart,")
    print("  which is exactly why autoscaling matters.")

    # --- 2. the storage -----------------------------------------------------
    print("\n== 2. storage ==")
    url_gb_per_day = URLS_CREATED_PER_DAY * BYTES_PER_URL_ROW / 1024**3
    url_gb_per_year = url_gb_per_day * DAYS_PER_YEAR
    click_gb_per_day = REDIRECTS_PER_DAY * BYTES_PER_CLICK_EVENT / 1024**3
    click_gb_per_year = click_gb_per_day * DAYS_PER_YEAR

    print(f"  URL rows per day                 {URLS_CREATED_PER_DAY:,}")
    print(f"  URL storage per day              {url_gb_per_day:>10,.2f} GB")
    print(f"  URL storage per year             {url_gb_per_year:>10,.0f} GB")
    print()
    print(f"  click events per day             {REDIRECTS_PER_DAY:,}")
    print(f"  click storage per day            {click_gb_per_day:>10,.2f} GB")
    print(f"  click storage per year           {click_gb_per_year:>10,.0f} GB")
    print()
    print("  The URL table is small. The click table is ten times bigger and")
    print("  it is write-only - which is the hint. Row-oriented storage is")
    print("  for rows you read back; this data is written once and read in")
    print("  aggregates, so it belongs in a columnar store or in object")
    print("  storage, queried occasionally.")

    # --- 3. the redirect path -----------------------------------------------
    print("\n== 3. the redirect path ==")
    print(f"  p95 latency target               {100} ms")
    print(f"  required cache hit rate          {CACHE_HIT_TARGET:.0%}")
    print(f"  reads served from the cache      {peak_redirects * CACHE_HIT_TARGET:>10,.0f}/s")
    print(f"  reads served from the database   {peak_redirects * (1 - CACHE_HIT_TARGET):>10,.0f}/s")
    print()
    print("  A p95 under 100 ms on a 5,787 request per second path is a cache")
    print("  requirement, not a database requirement. The database is on the")
    print("  path only for the misses - and a miss storm is what the cache")
    print("  designs on Day 2 are there to prevent.")

    cache_gb = (URLS_CREATED_PER_DAY * DAYS_PER_YEAR) * BYTES_PER_URL_ROW / 1024**3
    print(f"  codes cached after one year       {cache_gb:>10,.0f} GB")
    print()
    print("  Every code ever created fits in a cache - but 190 GB of it does")
    print("  not fit in a small node, and it is the one line in this design")
    print("  that grows with the business rather than with the traffic. Three")
    print("  ways out of it: cache only the codes that have not expired, cache")
    print("  only the hot fraction and let the rest go to the database, or put")
    print("  a CDN in front - which is the usual answer for a redirect service,")
    print("  because a redirect is a cacheable response by definition.")

    # --- 4. the application tier --------------------------------------------
    print("\n== 4. the application tier ==")
    instances_for_peak = peak_redirects / REQUESTS_PER_INSTANCE
    instances_with_headroom = instances_for_peak * INSTANCE_HEADROOM
    print(f"  requests one instance handles     {REQUESTS_PER_INSTANCE:,}/s")
    print(f"  instances for the peak            {instances_for_peak:>10,.1f}")
    print(f"  with {INSTANCE_HEADROOM:.0%} headroom            {instances_with_headroom:>10,.1f}")
    print(f"  round up                          {int(instances_with_headroom) + 1:>10}")
    print()
    print("  The headroom covers a deploy and a spike. The extra instance is")
    print("  the N+1 that keeps the service up while one is replaced.")

    # --- 5. the database connections ----------------------------------------
    print("\n== 5. the database connections ==")
    write_rps = peak_redirects * DATABASE_WRITE_PERCENT
    # Little's law: the average number of requests in the system is the
    # arrival rate multiplied by the average time each one spends there.
    connections_needed = write_rps * DATABASE_TRANSACTION_SECONDS
    pool_total = int(instances_with_headroom) + 1
    naive_connections = pool_total * CONNECTIONS_PER_INSTANCE

    print(f"  peak writes to the database       {write_rps:>10,.1f}/s")
    print(f"  average transaction time          {DATABASE_TRANSACTION_SECONDS * 1000:>10.0f} ms")
    print(f"  connections the work needs        {connections_needed:>10,.1f}")
    print()
    print(f"  application instances             {pool_total:>10}")
    print(f"  pool size per instance            {CONNECTIONS_PER_INSTANCE:>10}")
    print(f"  connections if every pool opens   {naive_connections:>10}")
    print(f"  PostgreSQL max_connections        {POSTGRES_MAX_CONNECTIONS:>10}")
    print()
    if naive_connections > POSTGRES_MAX_CONNECTIONS:
        print(
            f"  {naive_connections} > {POSTGRES_MAX_CONNECTIONS}. {pool_total} application"
            f"\n  instances each opening a pool of {CONNECTIONS_PER_INSTANCE} will exhaust the database"
            "\n  long before they exhaust their own CPU. This is the bottleneck"
            "\n  that scaling the application tier does not fix.")
    print()
    print(f"  The work only needs {connections_needed:.0f} connections. The gap")
    print("  between what the fleet asks for and what the work needs is what")
    print("  a pooler (PgBouncer, RDS Proxy) is for.")

    # --- 6. the bill --------------------------------------------------------
    print("\n== 6. the bill ==")
    application_cost = pool_total * COST_PER_INSTANCE_MONTH
    total = (
        application_cost
        + COST_PER_CACHE_NODE_MONTH
        + COST_PER_DATABASE_MONTH
        + click_gb_per_year / 12 * COST_PER_GIGABYTE_MONTH
    )
    print(f"  {pool_total} application instances        {money(application_cost)}/month")
    print(f"  1 cache node                           {money(COST_PER_CACHE_NODE_MONTH)}/month")
    print(f"  1 database                             {money(COST_PER_DATABASE_MONTH)}/month")
    print(f"  analytics storage                     {money(click_gb_per_year / 12 * COST_PER_GIGABYTE_MONTH)}/month")
    print(f"  total                                 {money(total)}/month")
    print()
    print("  The application tier is the cheapest line on the bill. The")
    print("  database is not, and the analytics storage grows with the clicks.")

    # --- 7. what breaks first ------------------------------------------------
    print("\n== 7. what breaks first ==")
    print("  In order, on the way from 100 to 10,000 redirects per second:")
    print()
    print("  1. database connections - the fleet asks for more than PostgreSQL")
    print("     will give, and the failure looks like a timeout, not a limit")
    print("  2. the redirect path - every miss is a database read, so a cache")
    print("     that falls over turns into a database outage")
    print("  3. the write path - URL creation and click writes compete for the")
    print("     same connections, so a slow click pipeline starves creation")
    print("  4. analytics ingestion - 100 million events a day is a pipeline")
    print("     problem, and it must not run on the request path")
    print("  5. the cache - it is cheap to scale, and it should be the last")
    print("     thing to run out of memory, not the first")
    print()
    print("  That order is the design. Fix 1 before 2, and the second one")
    print("  never happens.")


if __name__ == "__main__":
    main()
```

</details>

```text
== 1. traffic ==
  redirects per day                100,000,000
  average redirects per second        1,157.4
  peak redirects per second           5,787.0
  URLs created per day             1,000,000
  peak URL creations per second          57.9

  The peak is the number to design for. The average is the number
  the bill is based on - and at this scale the two are far apart,
  which is exactly why autoscaling matters.

== 2. storage ==
  URL rows per day                 1,000,000
  URL storage per day                    0.52 GB
  URL storage per year                    190 GB

  click events per day             100,000,000
  click storage per day                  5.59 GB
  click storage per year                2,040 GB

  The URL table is small. The click table is ten times bigger and
  it is write-only - which is the hint. Row-oriented storage is
  for rows you read back; this data is written once and read in
  aggregates, so it belongs in a columnar store or in object
  storage, queried occasionally.

== 3. the redirect path ==
  p95 latency target               100 ms
  required cache hit rate          99%
  reads served from the cache           5,729/s
  reads served from the database           58/s

  A p95 under 100 ms on a 5,787 request per second path is a cache
  requirement, not a database requirement. The database is on the
  path only for the misses - and a miss storm is what the cache
  designs on Day 2 are there to prevent.
  codes cached after one year              190 GB

  Every code ever created fits in a cache - but 190 GB of it does
  not fit in a small node, and it is the one line in this design
  that grows with the business rather than with the traffic. Three
  ways out of it: cache only the codes that have not expired, cache
  only the hot fraction and let the rest go to the database, or put
  a CDN in front - which is the usual answer for a redirect service,
  because a redirect is a cacheable response by definition.

== 4. the application tier ==
  requests one instance handles     800/s
  instances for the peak                   7.2
  with 130% headroom                   9.4
  round up                                  10

  The headroom covers a deploy and a spike. The extra instance is
  the N+1 that keeps the service up while one is replaced.

== 5. the database connections ==
  peak writes to the database            289.4/s
  average transaction time                  50 ms
  connections the work needs              14.5

  application instances                     10
  pool size per instance                    20
  connections if every pool opens          200
  PostgreSQL max_connections               100

  200 > 100. 10 application
  instances each opening a pool of 20 will exhaust the database
  long before they exhaust their own CPU. This is the bottleneck
  that scaling the application tier does not fix.

  The work only needs 14 connections. The gap
  between what the fleet asks for and what the work needs is what
  a pooler (PgBouncer, RDS Proxy) is for.

== 6. the bill ==
  10 application instances        $300.00/month
  1 cache node                           $120.00/month
  1 database                             $350.00/month
  analytics storage                     $15.30/month
  total                                 $785.30/month

  The application tier is the cheapest line on the bill. The
  database is not, and the analytics storage grows with the clicks.

== 7. what breaks first ==
  In order, on the way from 100 to 10,000 redirects per second:

  1. database connections - the fleet asks for more than PostgreSQL
     will give, and the failure looks like a timeout, not a limit
  2. the redirect path - every miss is a database read, so a cache
     that falls over turns into a database outage
  3. the write path - URL creation and click writes compete for the
     same connections, so a slow click pipeline starves creation
  4. analytics ingestion - 100 million events a day is a pipeline
     problem, and it must not run on the request path
  5. the cache - it is cheap to scale, and it should be the last
     thing to run out of memory, not the first

  That order is the design. Fix 1 before 2, and the second one
  never happens.
```

**What to notice.** Three numbers decide the architecture.

The redirect path at 5,787 peak requests per second with a p95 under 100 ms
is a **cache** requirement, not a database requirement. 99% of those
requests are served from Redis in about a millisecond.

The fleet asks for **200** database connections and the work needs **15**.
That gap is what a pooler is for, and it is the first thing that breaks -
because the failure looks like a timeout rather than a limit, so everyone
blames the queries.

And the click data is **ten times** the URL data and write-only. That is
the hint that the analytics does not belong in the same database as the
redirect path.

---

### 5. What the labs show

- **The simulation in section 1** is the argument for weighted round robin.
  Round robin is fine right up until the instances are different sizes.
- **The failures in section 2** are the argument for single-flight, negative
  caching and TTL jitter. Three small fixes for three common outages.
- **The boundary in section 3** is the argument for the token bucket over
  the fixed window.
- **The numbers in section 4** are the argument for finding the constraint
  before you scale anything - and the connection count is where it usually
  is.


---

**Continue:** [Day 3: Distributed Systems & Event-Driven Architecture](/system-design/08-distributed-systems-event-driven-architecture/) - partial failure, Kafka, delivery guarantees, idempotency, retries, the Saga pattern and the transactional outbox. The four Day 2 lab scripts are in [section 16](#16-labs) above.

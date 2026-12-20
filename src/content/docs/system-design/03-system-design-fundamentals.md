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
> **Time:** about eight hours. **Lab:** four scripts in `course/23_system_design/` - see [the labs](/system-design/04-day-2-labs/).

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

The full arithmetic is in [the labs](/system-design/04-day-2-labs/#4-capacity-planning).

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

- [The Day 2 labs](/system-design/04-day-2-labs/) - the four scripts behind the numbers on this page.
- [Caching strategies in system design](/system-design/07-caching-strategies/) - the deep dive behind [section 4](#4-caching).
- [The OSI model](/system-design/05-the-osi-model/) - why "Layer 4" and "Layer 7" are named that way.
- [NGINX as a reverse proxy](/system-design/06-nginx-reverse-proxy/) - an L7 proxy you can run.

---

**Continue:** [Day 2 labs](/system-design/04-day-2-labs/) - the load
balancer simulation, the cache failure modes, the rate limiter comparison
and the capacity arithmetic, with the full scripts and their real output.

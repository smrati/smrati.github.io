---
title: Caching Strategies in System Design
description: The four caching patterns, cache layers, TTL and eviction, invalidation, stampedes, consistency, Redis, and how to defend a caching design in a system design interview
date: 2026-12-20
sidebar:
  order: 9
---

# Caching Strategies in System Design

> **Audience:** A Python developer who has read [Day 2: System Design Fundamentals](/system-design/03-system-design-fundamentals/#4-caching) and now wants the full picture - implementation and system design - well enough to explain and defend caching decisions in a solution architect interview.

Caching is one of the most important concepts in backend engineering, distributed systems, and solution architecture.

Whether you are designing a REST API, an AI application, an e-commerce platform, or a distributed microservices architecture, caching can significantly improve:

- Application response time.
- Database performance.
- System throughput.
- Infrastructure utilization.
- Scalability.
- User experience.

However, caching also introduces challenges involving data consistency, cache invalidation, concurrency, and reliability.

The goal of this article is to help you understand caching from both an **implementation perspective and a system design perspective**, so you can confidently explain and defend caching decisions in solution architect interviews.

A companion note to [the 20-Day Architecture Sprint](/system-design/00-course-map/) and to [Day 2: System Design Fundamentals](/system-design/03-system-design-fundamentals/#4-caching), which introduces the four patterns and the three ways a cache fails at lesson pace. [The Day 2 labs](/system-design/03-system-design-fundamentals/#2-caching) run the three failure modes as scripts.

---

## Table of Contents

1. [What is caching?](#1-what-is-caching)
2. [Understanding the different cache layers](#2-understanding-the-different-cache-layers)
3. [The four fundamental caching strategies](#3-the-four-fundamental-caching-strategies)
4. [Comparing all four caching strategies](#4-comparing-all-four-caching-strategies)
5. [Important caching concepts you must understand](#5-important-caching-concepts-you-must-understand)
6. [Common caching problems in distributed systems](#6-common-caching-problems-in-distributed-systems)
7. [Cache consistency models](#7-cache-consistency-models)
8. [Cache invalidation strategies in microservices](#8-cache-invalidation-strategies-in-microservices)
9. [Redis as a distributed caching solution](#9-redis-as-a-distributed-caching-solution)
10. [Advanced caching strategies](#10-advanced-caching-strategies)
11. [How to design a production caching architecture](#11-how-to-design-a-production-caching-architecture)
12. [Caching in AI and RAG applications](#12-caching-in-ai-and-rag-applications)
13. [How to monitor a caching system](#13-how-to-monitor-a-caching-system)
14. [Caching best practices](#14-caching-best-practices)
15. [Common system design interview questions](#15-common-system-design-interview-questions)
16. [Practical exercises](#16-practical-exercises)
17. [Final mental model: how to choose a caching strategy](#17-final-mental-model-how-to-choose-a-caching-strategy)

---

## 1. What is caching?

Caching is the process of temporarily storing frequently accessed data in a faster storage layer so that subsequent requests can retrieve that data without accessing the original data source.

Consider a typical application architecture:

```mermaid
flowchart LR
    Client["Client - Browser / Mobile App / API Consumer"] --> App["Application Server - FastAPI / Django / Node.js"]
    App --> Cache["Cache Layer (Redis) - Fast data retrieval"]
    Cache -- "cache miss only" --> DB[("Primary Database - PostgreSQL / MySQL")]
```

Without caching, every application request might access the database.

With caching:

1. The application receives a request.
2. It checks whether the requested data exists in the cache.
3. If available, it returns the cached data.
4. Otherwise, it retrieves the data from the database.
5. It stores the retrieved data in the cache.
6. Subsequent requests can use the cached copy.

This reduces repeated database queries.

### 1.1 Why do we need caching?

Imagine an application that receives 10,000 requests per second.

Suppose every request executes the following database query:

```sql
SELECT *
FROM products
WHERE product_id = 101;
```

If the same product is requested frequently, executing this query repeatedly is wasteful.

Instead, we can retrieve the product once, store it in Redis, and serve subsequent requests from Redis.

Consider these illustrative response times:

| Operation | Approximate latency |
| --- | --- |
| CPU memory access | Nanoseconds |
| Redis access over network | Sub-millisecond to a few milliseconds |
| Database query | A few milliseconds to tens of milliseconds |
| External API call | Tens to hundreds of milliseconds |

Actual latency depends on infrastructure, network distance, query complexity, and load.

**Important:** A cache is not necessarily a replacement for a database. It is generally an additional layer that reduces the load on the primary data source.

---

## 2. Understanding the different cache layers

Before learning cache strategies, understand where caching can happen.

Caching is not limited to Redis.

### 2.1 Client-side caching

Data is cached inside the client application.

Examples:

- Browser cache.
- Mobile application cache.
- Local application storage.

For example, a browser may cache CSS, JavaScript, fonts, and images.

Advantages:

- Reduces network requests.
- Improves page loading speed.
- Reduces server load.

Disadvantages:

- Cached data can become outdated.
- Cache invalidation can be difficult.
- You have limited control over some client caches.

HTTP caching headers are particularly important here:

```http
Cache-Control: public, max-age=3600
ETag: "abc123"
Last-Modified: Sat, 19 Dec 2026 10:00:00 GMT
```

Important HTTP directives:

| Directive | Meaning |
| --- | --- |
| `max-age` | Maximum freshness lifetime |
| `no-cache` | Revalidate before reuse |
| `no-store` | Do not store the response |
| `private` | Only private caches should store it |
| `public` | Shared caches may store it |
| `s-maxage` | Freshness lifetime for shared caches |

Notice that `no-cache` does not mean "never store." It means the cached response must be revalidated before reuse.

### 2.2 Application-level caching

The application explicitly caches data in memory or an external cache.

Examples:

- Python dictionary.
- LRU cache.
- Redis.
- Memcached.

Python example:

```python
from functools import lru_cache


@lru_cache(maxsize=100)
def get_configuration(config_name: str):
    print("Fetching configuration")
    return load_configuration(config_name)
```

The second call with the same argument can return the cached result.

This is an example of in-process caching.

### 2.3 Distributed caching

A distributed cache is shared across multiple application instances.

Imagine you have four FastAPI application instances:

- Application 1
- Application 2
- Application 3
- Application 4

If each application uses its own Python dictionary as a cache, the data is not automatically shared.

Redis solves this by providing a shared cache accessible to all application instances.

Advantages:

- Shared cache across instances.
- Better scalability.
- Centralized cache management.
- Supports distributed deployments.

Disadvantages:

- Additional network dependency.
- Network latency.
- Cache infrastructure needs monitoring and availability planning.

### 2.4 Database-level caching

Databases also use caching internally.

Examples:

- PostgreSQL shared buffers.
- Operating system page cache.
- MySQL buffer pool.

These caches store frequently accessed database pages in memory.

An important distinction:

**Application caching stores application-level objects or query results. Database caching generally stores database pages and related internal data structures.**

Both can work together.

---

## 3. The four fundamental caching strategies

This is the most important section.

There are four commonly discussed caching patterns:

1. Cache-Aside.
2. Read-Through.
3. Write-Through.
4. Write-Behind / Write-Back.

Let's understand each one through architecture, execution flow, Python examples, advantages, disadvantages, and real-world use cases.

### 3.1 Cache-Aside (Lazy Loading)

Very commonly used.

Cache-Aside is a caching strategy in which the application itself manages the cache.

The application is responsible for:

- Checking the cache.
- Fetching data from the database on a cache miss.
- Populating the cache.
- Returning the result.

The cache does not automatically know how to retrieve data from the database.

#### Architecture

```mermaid
flowchart LR
    App["Application"] -->|"1 check cache"| Redis["Redis"]
    Redis -->|"hit: return value"| App
    App -->|"miss: query database"| DB[("PostgreSQL")]
    DB -->|"document"| App
    App -->|"store with TTL"| Redis
```

#### Execution flow

**Scenario A: Cache hit**

1. Client requests document 101.
2. Application checks Redis.
3. Redis contains document 101.
4. Redis returns the document.
5. Application responds to the client.

**Scenario B: Cache miss**

1. Client requests document 101.
2. Application checks Redis.
3. Redis does not contain document 101.
4. Application queries PostgreSQL.
5. PostgreSQL returns document 101.
6. Application stores document 101 in Redis.
7. Application responds to the client.

#### Python implementation

```python
import json
from typing import Any


async def get_document(
    document_id: int,
) -> dict[str, Any] | None:
    cache_key = f"document:{document_id}"

    # Step 1: Check cache
    cached = await redis.get(cache_key)
    if cached is not None:
        return json.loads(cached)

    # Step 2: Fetch from database
    document = await repository.get(document_id)

    # Step 3: Populate cache
    if document is not None:
        await redis.set(
            cache_key,
            json.dumps(document),
            ex=300,
        )

    return document
```

Here, `300` represents a TTL of 300 seconds (5 minutes).

#### What is TTL?

TTL stands for Time To Live.

It defines how long a cache entry remains valid before expiration.

For example:

```python
await redis.set(
    "document:101",
    json.dumps(document),
    ex=300,
)
```

Redis automatically expires the entry after five minutes unless it is refreshed.

#### What happens when data changes?

Suppose document 101 is updated in PostgreSQL.

The old value might still exist in Redis.

This creates stale data.

A common solution is cache invalidation.

```python
async def update_document(
    document_id: int,
    payload: dict[str, Any],
):
    await repository.update(
        document_id,
        payload,
    )
    await redis.delete(
        f"document:{document_id}"
    )
```

The next read will retrieve the updated document from PostgreSQL and repopulate Redis.

#### Advantages

- Simple to implement.
- Application controls caching decisions.
- Only requested data gets cached.
- Works well with Redis and Memcached.
- Cache failures can potentially be handled by falling back to the database.

#### Disadvantages

- Application must manage cache operations.
- Cache miss introduces additional latency.
- Cache and database can become inconsistent.
- Multiple application services must follow the same invalidation rules.

#### When should you use it?

Use Cache-Aside when:

- Read operations are frequent.
- Some data is accessed much more often than other data.
- You need flexible caching logic.
- You want to control TTL and invalidation at the application level.

Examples:

- Product information.
- User profiles.
- Configuration data.
- Frequently accessed documents.
- Reference/master data.

### 3.2 Read-Through Cache

In Read-Through caching, the application asks the cache for data, and the cache is responsible for fetching missing data from the underlying database.

The application does not explicitly query the database on every cache miss.

#### Architecture

```mermaid
flowchart LR
    App["Application"] -->|"get key"| Cache["Cache"]
    Cache -->|"hit: return value"| App
    Cache -->|"miss: invoke loader"| Loader["Loader"]
    Loader -->|"query"| DB[("PostgreSQL")]
    DB -->|"document"| Loader
    Loader -->|"store and return"| Cache
```

#### Execution flow

1. Application requests document 101 from the cache.
2. Cache checks whether document 101 exists.
3. If present, cache returns it.
4. If absent, the cache invokes a configured loader.
5. Loader retrieves document 101 from PostgreSQL.
6. Cache stores the result.
7. Cache returns the document to the application.

#### Example

Conceptually, the application code looks like:

```python
async def get_document(
    document_id: int,
):
    return await cache.get(
        key=f"document:{document_id}",
        loader=lambda: repository.get(document_id),
    )
```

The `cache.get()` implementation is responsible for invoking the loader on a miss.

This is illustrative pseudocode; a standard Redis client does not automatically provide this behavior.

A simplified implementation:

```python
import json
from typing import Any, Awaitable, Callable


async def read_through(
    key: str,
    loader: Callable[[], Awaitable[Any]],
    ttl: int = 300,
) -> Any:
    cached = await redis.get(key)
    if cached is not None:
        return json.loads(cached)

    data = await loader()
    if data is not None:
        await redis.set(
            key,
            json.dumps(data),
            ex=ttl,
        )
    return data
```

Usage:

```python
async def get_document(document_id: int):
    return await read_through(
        key=f"document:{document_id}",
        loader=lambda: repository.get(document_id),
    )
```

#### Advantages

- Application code becomes simpler.
- Cache loading logic is centralized.
- Consistent cache behavior.
- Multiple applications can reuse the same caching abstraction.

#### Disadvantages

- Requires a cache implementation supporting loader integration.
- Cache misses still require database access.
- The cache layer becomes responsible for database loading.
- You need to consider concurrency when multiple requests miss simultaneously.

#### Cache-Aside vs Read-Through

| Cache-Aside | Read-Through |
| --- | --- |
| Application manages cache misses | Cache manages cache misses |
| Application queries database | Cache invokes loader |
| More application-level control | Centralized loading logic |
| Simple to implement with Redis | Requires loader abstraction or cache provider |

**Interview tip:** The key difference is not whether data is cached after a miss. Both patterns can do that. The difference is which component is responsible for loading the missing data.

### 3.3 Write-Through Cache

Write-Through is a strategy where every write operation updates the cache and the backing database synchronously through the cache mechanism.

The write is considered successful only after the required synchronous writes have completed successfully.

#### Architecture

```mermaid
flowchart LR
    App["Application"] -->|"1 write"| Cache["Cache"]
    Cache -->|"2 update"| DB[("Database")]
    Cache -->|"3 update stored value"| Cache
    Cache -->|"4 both succeeded: success"| App
```

#### Execution flow

Suppose a user updates their profile.

1. Application sends an update to the cache layer.
2. Cache updates the database.
3. Cache updates its own stored value.
4. Once both required operations succeed, the application returns success.

The exact ordering depends on the implementation.

#### Example

Conceptual implementation:

```python
async def update_document(
    document_id: int,
    payload: dict,
):
    cache_key = f"document:{document_id}"

    # Persist to database
    await repository.update(
        document_id,
        payload,
    )

    # Update cache
    await redis.set(
        cache_key,
        json.dumps(payload),
        ex=300,
    )

    return payload
```

This example demonstrates the desired behavior, but note that it is application-orchestrated synchronous dual writing rather than a fully integrated cache-provider implementation.

#### Why use Write-Through?

Consider an application where users frequently read their own updated profiles.

With Cache-Aside, the application may need to invalidate the old cache entry and load the new value on the next read.

With Write-Through, the updated value is immediately written to the cache as part of the write operation.

#### Advantages

- Cache is updated immediately after a successful write.
- Subsequent reads can access fresh cached data.
- Reduces cache misses following writes.
- Useful for frequently read and frequently updated data.

#### Disadvantages

- Write latency increases.
- Every write involves cache and database work.
- More complicated failure handling.
- Cache and database writes are not automatically atomic across two independent systems.

#### Important consistency problem

What happens if the database update succeeds but the Redis update fails?

Now the database contains the new value, but Redis still contains the old value.

You need a retry, invalidation, or reconciliation mechanism.

A common alternative is to invalidate the cache after a successful database transaction.

#### When should you use it?

- User account information.
- Frequently read configuration data.
- Inventory metadata.
- Data where fresh reads immediately after writes are important.

### 3.4 Write-Behind / Write-Back Cache

Write-Behind caching takes a different approach.

Instead of immediately persisting every write to the database, the cache accepts the write first and persists it asynchronously.

Higher durability complexity.

#### Architecture

```mermaid
flowchart LR
    App["Application"] -->|"1 write"| Cache["Cache"]
    Cache -->|"2 store value"| Cache
    Cache -->|"3 acknowledge"| App
    Cache -->|"4 collect pending writes"| Worker["Background process"]
    Worker -->|"5 persist"| DB[("Database")]
    Worker -->|"6 mark persisted"| Cache
```

#### Execution flow

1. Application submits a write request.
2. Cache stores the updated value.
3. Cache acknowledges the write.
4. A background process collects pending writes.
5. Background process writes them to the database.
6. Cache marks the write as persisted.

#### Example

Conceptual implementation:

```python
async def update_document(
    document_id: int,
    payload: dict,
):
    cache_key = f"document:{document_id}"

    # Update cache immediately
    await redis.set(
        cache_key,
        json.dumps(payload),
    )

    # Schedule asynchronous persistence
    await write_queue.publish({
        "document_id": document_id,
        "payload": payload,
    })

    return payload
```

A background worker processes the queue:

```python
async def process_document_update(event):
    await repository.update(
        event["document_id"],
        event["payload"],
    )
```

This is an architectural illustration, not a production-safe implementation.

A production system needs durable event storage, retry policies, idempotent processing, monitoring, and recovery mechanisms.

#### Advantages

- Very fast write acknowledgment.
- Database writes can be batched.
- Can reduce database write pressure.
- Useful for high-volume workloads.

#### Disadvantages

- Data can be lost if acknowledged writes are not durably recorded.
- Database may temporarily contain stale data.
- More complicated recovery and retry logic.
- Ordering of writes becomes important.
- Eventual consistency is introduced.

#### When should you use it?

Examples:

- High-volume telemetry ingestion.
- Analytics counters.
- Click tracking.
- Metrics aggregation.
- Some event-processing workloads.

Avoid it for data where losing an acknowledged write would be unacceptable unless the architecture provides durable acknowledgment and recovery.

---

## 4. Comparing all four caching strategies

Let's consolidate the concepts.

| Characteristic | Cache-Aside | Read-Through | Write-Through | Write-Behind |
| --- | --- | --- | --- | --- |
| Primary focus | Reads | Reads | Writes | Writes |
| Cache miss handling | Application | Cache | Not applicable | Not applicable |
| Database read | Application | Cache loader | Depends on read strategy | Depends on read strategy |
| Database write | Application | Not applicable | Synchronous | Asynchronous |
| Write latency | Normal DB write | Normal DB write | Higher | Lower |
| Consistency | Requires invalidation | Requires invalidation | Better read freshness | Eventual consistency |
| Complexity | Low | Medium | Medium | High |

An important point: these strategies are not mutually exclusive.

You can combine them.

For example, an application can use:

- Read-Through for reading.
- Write-Through for updating.
- TTL for automatic expiration.
- Cache invalidation for specific changes.

You can also implement Cache-Aside for reads and asynchronous database persistence for selected writes, although that combination needs careful consistency design.

---

## 5. Important caching concepts you must understand

Knowing the four strategies is not enough to design a production-grade caching system.

There are several other concepts that solution architects are expected to understand.

### 5.1 Cache Hit and Cache Miss

A cache hit occurs when requested data is available in the cache.

A cache miss occurs when requested data is not available in the cache.

Consider this example:

You receive 1,000 requests.

- 900 requests are served from Redis.
- 100 requests go to PostgreSQL.

Cache hit ratio:

$$
\text{Hit Ratio} = \frac{\text{Cache Hits}}{\text{Total Requests}}
$$

$$
= \frac{900}{1000} \times 100 = 90\%
$$

**Example cache performance:** 90% cache hit ratio - 900 cache hits, 100 cache misses.

A higher hit ratio generally means the cache is serving more requests.

However, a high hit ratio does not automatically mean your application is performing well. You must also measure latency, throughput, memory usage, and database load.

### 5.2 Cache Eviction Policies

What happens when your cache runs out of memory?

Redis cannot keep unlimited data in memory.

It needs an eviction policy to decide which keys should be removed when memory limits are reached.

Common policies include:

| Policy | Meaning |
| --- | --- |
| noeviction | Reject writes when memory limit is reached |
| allkeys-lru | Evict least recently used keys |
| volatile-lru | Evict least recently used keys with TTL |
| allkeys-lfu | Evict least frequently used keys |
| volatile-lfu | Evict least frequently used keys with TTL |
| allkeys-random | Evict random keys |
| volatile-random | Evict random keys with TTL |
| volatile-ttl | Evict keys with the shortest remaining TTL |

#### LRU - Least Recently Used

LRU removes the data that has not been accessed for the longest time.

Example:

Suppose your cache has capacity for three keys.

Initially:

```text
A, B, C
```

Then someone accesses A.

```text
B, C, A
```

Now D arrives.

B is the least recently used entry, so it gets evicted.

New cache:

```text
C, A, D
```

#### LFU - Least Frequently Used

LFU removes data that has been accessed least frequently.

Example:

| Key | Access count |
| --- | --- |
| A | 100 |
| B | 5 |
| C | 80 |
| D | 2 |

If the cache needs to evict an entry, D is a likely candidate.

The exact implementation can account for aging and approximate frequency.

#### LRU vs LFU

| LRU | LFU |
| --- | --- |
| Based on recent usage | Based on access frequency |
| Good for changing access patterns | Good for stable popularity patterns |
| Recently accessed items survive | Frequently accessed items survive |

**Interview question:** Which is better, LRU or LFU?

There is no universally correct answer.

- LRU is useful when recent access is a good predictor of future access.
- LFU is useful when a relatively small set of items remains popular over time.

### 5.3 Cache Expiration and TTL

TTL determines how long a cache entry remains valid.

Example:

```python
await redis.set(
    "user:101",
    json.dumps(user),
    ex=600,
)
```

The entry expires after 600 seconds.

Why do we need TTL?

Suppose a user's profile changes in the database, but the application forgets to invalidate Redis.

TTL ensures that the outdated entry will eventually expire.

However, TTL is not a complete cache invalidation strategy.

For important data, you should combine TTL with explicit invalidation or updates.

#### TTL Jitter

Imagine you cache 100,000 product records with exactly the same TTL of 300 seconds.

They were all inserted around the same time.

After five minutes, many entries may expire together.

The next requests could cause a sudden burst of database traffic.

This is called a synchronized expiration problem.

A solution is TTL jitter.

Instead of using a fixed TTL, introduce a random variation.

```python
import random

base_ttl = 300
ttl = base_ttl + random.randint(0, 60)

await redis.set(
    cache_key,
    value,
    ex=ttl,
)
```

Now entries expire at slightly different times.

### 5.4 Cache Invalidation

Cache invalidation means removing or updating cached data when its underlying source changes.

This is one of the most difficult problems in caching.

Consider:

```text
PostgreSQL:
User 101 → Name = Alice

Redis:
User 101 → Name = Alice
```

Now the user changes their name.

```text
PostgreSQL:
User 101 → Name = Alicia

Redis:
User 101 → Name = Alice
```

The cache contains stale data.

There are several approaches.

**Approach 1: Explicit deletion**

```python
await repository.update_user(
    user_id,
    payload,
)
await redis.delete(f"user:{user_id}")
```

**Approach 2: Update the cache**

```python
await repository.update_user(
    user_id,
    payload,
)
await redis.set(
    f"user:{user_id}",
    json.dumps(payload),
    ex=300,
)
```

**Approach 3: TTL-based expiration**

Allow the entry to expire naturally.

**Approach 4: Event-driven invalidation**

Whenever a database update happens, publish an event.

For example:

```mermaid
flowchart TB
    Updated["User updated"] --> Event["Event published"]
    Event --> Broker["Message broker"]
    Broker --> Consumer["Cache invalidation consumer"]
    Consumer --> Delete["Redis key deleted"]
```

This is useful in microservices architectures where multiple services share or maintain cached representations of the same data.

But there is a critical consideration: publishing an event after a database commit can fail.

A transactional outbox pattern can help:

1. Update business data in a database transaction.
2. Insert an event into an outbox table in the same transaction.
3. A background publisher reads the outbox.
4. Publish the event to the message broker.
5. Consumers invalidate their caches.
6. Mark the event as processed.

This avoids relying on two independent operations succeeding together.

---

## 6. Common caching problems in distributed systems

This section is particularly important for system design interviews.

### 6.1 Cache Stampede (Thundering Herd)

Imagine a popular product page.

A product is cached in Redis.

Thousands of users are requesting the product.

Suddenly, the cache entry expires.

What happens?

All thousands of requests may observe a cache miss and simultaneously query PostgreSQL.

This can overwhelm the database.

This is called a cache stampede or thundering herd.

#### Solutions

**1. Distributed locking**

Allow only one request to fetch the missing data.

```python
lock_key = f"lock:document:{document_id}"
lock_acquired = await redis.set(
    lock_key,
    "1",
    nx=True,
    ex=10,
)
```

If the lock is acquired, that request fetches the database record and populates the cache.

Other requests can wait briefly, retry the cache, or use an existing stale value.

In production, lock release must be ownership-safe: use a unique token and delete the lock only if the token still matches. A fixed expiration also requires handling operations that outlive the lease.

**2. Stale-while-revalidate**

Return slightly stale data while refreshing the cache in the background.

This is especially useful for data where a short period of staleness is acceptable.

**3. TTL jitter**

Avoid simultaneous expiration of large numbers of entries.

**4. Request coalescing**

Combine multiple simultaneous requests for the same missing key into one database request within an application instance.

### 6.2 Cache Penetration

Cache penetration occurs when requests repeatedly ask for data that does not exist.

Example:

```http
GET /users/999999
```

Suppose user 999999 does not exist.

The application checks Redis.

Redis returns a miss.

PostgreSQL also returns no record.

If this happens repeatedly, every request hits the database.

#### Solution: Negative caching

Cache the fact that the record does not exist.

```python
NOT_FOUND = "__NOT_FOUND__"


async def get_user(user_id: int):
    key = f"user:{user_id}"
    cached = await redis.get(key)
    if cached == NOT_FOUND:
        return None
    if cached is not None:
        return json.loads(cached)

    user = await repository.get_user(user_id)
    if user is None:
        await redis.set(
            key,
            NOT_FOUND,
            ex=30,
        )
        return None

    await redis.set(
        key,
        json.dumps(user),
        ex=300,
    )
    return user
```

Here, nonexistent users are cached for 30 seconds.

Use shorter TTLs for negative entries because a previously nonexistent record may be created later.

### 6.3 Cache Avalanche

A cache avalanche occurs when many cache entries expire or become unavailable around the same time, causing a large amount of traffic to reach the backing database.

Causes include:

- Large-scale synchronized TTL expiration.
- Redis outage.
- Cache cluster failure.
- Incorrect cache configuration.

#### Solutions

- TTL jitter.
- Cache warming.
- Database connection pooling.
- Rate limiting.
- Circuit breakers.
- Graceful degradation.
- Replicated cache infrastructure.

#### Cache Stampede vs Penetration vs Avalanche

| Problem | What happens? | Typical solution |
| --- | --- | --- |
| Stampede | Many requests fetch the same missing key | Locking, request coalescing |
| Penetration | Requests repeatedly fetch nonexistent keys | Negative caching, input validation |
| Avalanche | Many keys expire or cache becomes unavailable | TTL jitter, resilience, cache warming |

Remember these three concepts. They are frequently discussed in distributed caching interviews.

---

## 7. Cache consistency models

Caching introduces another important question:

**How fresh must cached data be?**

Not every application requires the same level of consistency.

### 7.1 Strong consistency

The system attempts to ensure that reads reflect completed writes according to the chosen consistency guarantees.

For example:

A banking application updates an account balance.

The application should not return an outdated balance merely because an old value remains in Redis.

A cache should not be the authoritative source for a critical balance.

### 7.2 Eventual consistency

The cache and database may temporarily contain different values.

However, if no new updates occur and the synchronization process succeeds, they eventually converge.

Example:

```text
Time T1:
Database = 100
Cache    = 100

Time T2:
Database = 150
Cache    = 100

Time T3:
Database = 150
Cache    = 150
```

Between T2 and T3, readers might see stale data.

This can be acceptable for:

- Product ratings.
- Analytics dashboards.
- View counts.
- Recommendation metadata.

### 7.3 Read-after-write consistency

This is particularly important in user-facing applications.

Suppose a user updates their profile.

Immediately afterward, they request their profile again.

They expect to see the updated value.

One approach is:

1. Commit the database transaction.
2. Invalidate or update the cache.
3. Return the successful response only after the cache action succeeds, or use a reliable invalidation mechanism.
4. Ensure subsequent reads cannot use an older cached value.

For stronger guarantees, an application may bypass the cache for the immediate read or use versioned cache entries.

---

## 8. Cache invalidation strategies in microservices

In a distributed architecture, multiple services may access the same underlying information.

Imagine three services:

- User Service
- Order Service
- Notification Service

All three use user information.

If the User Service updates a user's email address, other services might have outdated cached copies.

There are several architectural approaches.

### Strategy A: Shared cache

All services use the same Redis cluster.

Advantages:

- One centralized cache.
- Reduced duplication.

Disadvantages:

- Services become coupled to shared cache schemas and key conventions.
- Cache outages can affect multiple services.
- Access control and ownership become harder.

### Strategy B: Independent service caches

Each service maintains its own cache.

Advantages:

- Better service isolation.
- Independent cache policies.
- Services control their own cached data.

Disadvantages:

- Duplicate cached information.
- More complicated invalidation.

### Strategy C: Event-driven cache invalidation

A service publishes events when data changes.

Other services subscribe and invalidate or update their local caches.

For example:

```mermaid
flowchart TB
    US["User Service"] --> Tx["Database transaction"]
    Tx --> Outbox["Outbox event"]
    Outbox --> Kafka["Kafka"]
    Kafka --> Order["Order Service"]
    Kafka --> Notif["Notification Service"]
    Order --> OrderInvalidate["Invalidate cache"]
    Notif --> NotifInvalidate["Invalidate cache"]
```

This architecture supports eventual consistency.

**Architectural recommendation:** Prefer service-owned data and service-owned cache policies rather than allowing multiple services to directly modify one another's cached data.

---

## 9. Redis as a distributed caching solution

Now let's connect the theoretical concepts to a technology you can use in production.

Redis is widely used as a distributed cache.

It supports:

- Strings.
- Hashes.
- Lists.
- Sets.
- Sorted sets.
- Streams.
- Expiration and eviction.
- Atomic operations.
- Pub/Sub.
- Transactions and Lua scripting.

### 9.1 Redis data structures for caching

| Redis structure | Example use case |
| --- | --- |
| String | Cache API responses or serialized objects |
| Hash | Cache user profiles |
| Set | Cache unique permissions |
| Sorted Set | Leaderboards and rankings |
| List | Simple queues |
| Stream | Event processing |

Example: storing a user profile using a Redis Hash.

```python
await redis.hset(
    "user:101",
    mapping={
        "name": "Alice",
        "email": "alice@example.com",
        "role": "admin",
    },
)
```

Retrieving it:

```python
user = await redis.hgetall("user:101")
```

Example: storing a serialized API response:

```python
await redis.set(
    "product:101",
    json.dumps({
        "id": 101,
        "name": "Laptop",
        "price": 75000,
    }),
    ex=300,
)
```

### 9.2 Cache key design

Cache key design is extremely important.

Poorly designed keys can cause collisions, invalidation problems, and difficult debugging.

Examples:

```text
user:101
product:101
order:101
```

For more complex applications:

```text
user:101:profile
user:101:permissions
product:101:details
product:101:inventory
```

For tenant-based applications:

```text
tenant:acme:user:101
tenant:globex:user:101
```

This helps prevent data from different tenants from being mixed.

For user-specific cached responses, include relevant authorization or query dimensions in the key.

For example:

```text
tenant:acme:user:101:permissions:v2
```

**Important:** Never rely on a cache key as an authorization mechanism. Always enforce access control independently.

### 9.3 Cache serialization

Redis generally stores byte-oriented values.

Your Python objects need serialization before storage.

Common options:

| Format | Advantages | Disadvantages |
| --- | --- | --- |
| JSON | Human-readable, interoperable | Larger payload |
| MessagePack | Compact, efficient | Less human-readable |
| Protobuf | Strong schemas, compact | Requires schema management |
| Pickle | Convenient for Python | Unsafe with untrusted data and Python-specific |

For most Python REST APIs, JSON is a reasonable starting point.

Avoid blindly deserializing untrusted data using Python Pickle.

### 9.4 Cache connection pooling

Opening a new Redis connection for every request is inefficient.

Instead, reuse connections through a connection pool.

Example using `redis-py`:

```python
import redis.asyncio as redis

redis_client = redis.Redis(
    host="localhost",
    port=6379,
    db=0,
    decode_responses=True,
    max_connections=50,
)
```

The connection pool manages reusable connections.

In a FastAPI application, you would typically initialize the Redis client during application startup and close it during shutdown.

### 9.5 Cache failure handling

What happens if Redis becomes unavailable?

A poorly designed application may fail every request, even though PostgreSQL is still operational.

A resilient Cache-Aside implementation can fall back to the database.

Conceptually:

```python
async def get_document(document_id: int):
    key = f"document:{document_id}"

    try:
        cached = await redis_client.get(key)
        if cached is not None:
            return json.loads(cached)
    except RedisError:
        # Log cache failure and continue
        pass

    document = await repository.get(document_id)
    if document is not None:
        try:
            await redis_client.set(
                key,
                json.dumps(document),
                ex=300,
            )
        except RedisError:
            # Database result is still available
            pass

    return document
```

This illustrates graceful degradation.

However, there is an important production issue:

If Redis goes down, all traffic may suddenly reach PostgreSQL.

Therefore, cache fallback must be accompanied by:

- Database capacity planning.
- Connection pool limits.
- Rate limiting.
- Circuit breakers.
- Request timeouts.
- Load shedding where appropriate.

A cache outage should not automatically become a database outage.

---

## 10. Advanced caching strategies

The four fundamental patterns are only the beginning. Here are additional approaches worth knowing.

### 10.1 Cache Warming

Cache warming means proactively populating a cache before users request the data.

For example, suppose an e-commerce application expects heavy traffic during a major sale.

You can prepopulate Redis with:

- Popular products.
- Product categories.
- Promotional offers.
- Configuration data.

Architecture:

```text
Application Startup / Scheduled Job
               |
               v
       Fetch popular data
               |
               v
         PostgreSQL
               |
               v
             Redis
               |
               v
         User requests
```

Benefits:

- Reduces initial cache misses.
- Avoids sudden database pressure.
- Improves response times during predictable traffic spikes.

### 10.2 Refresh-Ahead Cache

In Refresh-Ahead caching, frequently accessed entries are refreshed before their TTL expires.

Suppose a product cache has a TTL of 300 seconds.

Instead of waiting for expiration, the system refreshes it after 240 seconds.

```text
Time 0:       Cache populated
Time 240:     Refresh starts
Time 245:     New value stored
Time 300:     Original expiration would have occurred
```

This can reduce cache misses.

However, refreshing every cached item unnecessarily can increase database load.

Refresh-Ahead is most useful when you can identify frequently accessed entries.

### 10.3 Multi-Level Caching (L1 and L2)

This is an important architecture concept.

Instead of having just one cache, you use multiple cache layers.

- L1: Local in-process memory.
- L2: Distributed cache such as Redis.
- L3: Primary database.

```text
Client
  |
  v
Application Instance
  |
  +---- L1: Local Memory
  |
  +---- L2: Redis
  |
  +---- L3: PostgreSQL
```

Read flow:

1. Check local memory.
2. If absent, check Redis.
3. If absent, query PostgreSQL.
4. Populate Redis.
5. Populate local memory.
6. Return the result.

#### Why use multiple cache layers?

Local memory can be extremely fast because it avoids a network call.

Redis provides shared caching across application instances.

PostgreSQL provides durable storage.

#### The challenge: Cache consistency

Imagine two application instances:

```text
Application A:
L1 = Alice

Application B:
L1 = Alice

Redis:
Alice
```

Application A updates the name to Alicia.

```text
Application A:
L1 = Alicia

Application B:
L1 = Alice

Redis:
Alicia
```

Application B still has stale data in its local cache.

You need a local-cache invalidation mechanism, such as:

- Pub/Sub invalidation events.
- Short local TTLs.
- Version-based cache keys.
- Explicit refresh mechanisms.

Multi-level caching is powerful, but consistency becomes more complicated.

### 10.4 CDN Caching

A Content Delivery Network caches content at geographically distributed edge locations.

Examples include:

- Cloudflare.
- Amazon CloudFront.
- Akamai.

Imagine your application server is in Mumbai, but a user accesses your website from London.

Without a CDN, static resources might need to travel from the origin server to London.

With CDN caching, frequently requested resources can be served from a nearby edge location.

Typical cached content:

- Images.
- CSS.
- JavaScript.
- Videos.
- Public static files.
- Cacheable API responses.

CDN caching is particularly useful for geographically distributed applications.

---

## 11. How to design a production caching architecture

Let's take a practical system design problem.

**Problem:** Design a product catalogue service that supports 100,000 requests per minute.

Assumptions:

- Product data is stored in PostgreSQL.
- Reads are much more frequent than writes.
- Product details can tolerate a short period of staleness.
- Multiple application instances run behind a load balancer.

### Proposed architecture

#### Step 1: Identify cacheable data

Not everything needs caching.

Cache:

- Product details.
- Categories.
- Brand information.
- Public product descriptions.

Potentially avoid caching, or use special policies for:

- Real-time inventory.
- Payment status.
- Financial transactions.
- User-specific authorization information.

#### Step 2: Choose the cache strategy

For product details, Cache-Aside is a reasonable choice.

Why?

- Read-heavy workload.
- Frequently accessed products.
- Simple implementation.
- Flexible invalidation.

#### Step 3: Design cache keys

```text
product:{product_id}
category:{category_id}
brand:{brand_id}
```

#### Step 4: Define TTL

Example:

| Data | Example TTL |
| --- | --- |
| Product details | 5 minutes |
| Categories | 30 minutes |
| Brand information | 30 minutes |
| Inventory | Very short TTL or authoritative lookup |

These are starting points, not universal values.

#### Step 5: Implement invalidation

When product information changes:

1. Commit the update to PostgreSQL.
2. Publish a reliable invalidation event.
3. Delete the corresponding Redis key.
4. The next request loads the latest committed record.

#### Step 6: Prevent cache stampedes

For extremely popular products:

- Use request coalescing.
- Introduce distributed locking if needed.
- Use TTL jitter.
- Consider stale-while-revalidate.

#### Step 7: Monitor performance

Monitor:

- Cache hit ratio.
- Cache miss ratio.
- Redis latency.
- Redis memory consumption.
- Evictions.
- Database query volume.
- Database CPU.
- Application response latency.

#### Step 8: Plan for failure

Define what happens when:

- Redis is unavailable.
- PostgreSQL is unavailable.
- The cache contains stale data.
- A large number of keys expire simultaneously.
- The application receives a sudden traffic spike.

This is what separates an implementation-level caching decision from a proper system design decision.

---

## 12. Caching in AI and RAG applications

Since modern backend systems increasingly incorporate LLMs and retrieval pipelines, caching is also very important in AI applications.

Consider a RAG architecture:

```mermaid
flowchart TB
    Question["User Question"] --> Embedding["Embedding Model"]
    Embedding --> VectorDB[("Vector Database")]
    VectorDB --> Docs["Retrieved Documents"]
    Docs --> LLM["LLM"]
    LLM --> Answer["Generated Answer"]
```

Several stages can benefit from caching.

| Cache type | What is cached? |
| --- | --- |
| Embedding cache | Embeddings for repeated input text |
| Retrieval cache | Retrieved documents for repeated queries |
| LLM response cache | Previous model responses |
| Prompt cache | Reusable prompt prefixes, depending on provider |
| Metadata cache | Document metadata and permissions |
| Tool-result cache | Results from external tool calls |

### Example A: Embedding cache

Suppose the same question is submitted repeatedly.

Generating embeddings repeatedly wastes computation.

You can cache the embedding using a key based on the normalized text and embedding model version.

```python
async def get_embedding(text: str):
    key = f"embedding:v2:{hash_text(text)}"
    cached = await redis.get(key)
    if cached:
        return json.loads(cached)

    embedding = await embedding_model.aembed_query(
        text
    )
    await redis.set(
        key,
        json.dumps(embedding),
        ex=86400,
    )
    return embedding
```

In production, use a collision-resistant hash such as SHA-256 rather than Python's built-in `hash()`, which is not stable across processes by default.

### Example B: LLM response caching

Suppose the application receives:

```text
What is Kubernetes?
```

The LLM generates an answer.

If the same question arrives again, you may return the cached answer.

But your cache key must account for more than the question.

For example:

```text
question
+ system prompt version
+ model name
+ model parameters
+ conversation context
+ retrieved document versions
+ user permissions
```

Otherwise, you might return an answer generated using a different prompt, model, or authorization context.

### Example C: Retrieval caching

In RAG systems, you can cache retrieved documents.

However, consider these challenges:

- The vector index may change.
- Documents may be updated or deleted.
- User permissions may change.
- Different tenants may have different document access.
- Retrieval parameters may differ.

Therefore, retrieval cache keys should include relevant index, tenant, filter, and authorization context.

**Important architectural lesson:** In AI applications, caching can save expensive GPU computation and external API costs, but careless caching can cause incorrect or unauthorized responses.

---

## 13. How to monitor a caching system

A production caching system needs proper observability.

These are the metrics I would expect a solution architect to discuss.

| Metric | What it tells you |
| --- | --- |
| Cache hit ratio | How often cache serves requests |
| Cache miss ratio | How often backing storage is accessed |
| Cache latency | Time spent retrieving cached data |
| Eviction count | How often keys are removed due to memory pressure |
| Memory utilization | How much cache memory is consumed |
| Key expiration rate | How frequently keys expire |
| Database query rate | Whether caching reduces database traffic |
| Connection utilization | Whether Redis connections are exhausted |
| Error rate | Whether cache operations are failing |

### Useful Redis commands

```bash
# Check Redis server information
redis-cli INFO

# Check memory consumption
redis-cli INFO memory

# Check statistics
redis-cli INFO stats

# Monitor cache configuration
redis-cli CONFIG GET maxmemory

# Check a key's TTL
redis-cli TTL product:101

# Check the value of a key
redis-cli GET product:101
```

For production monitoring, consider:

- Prometheus.
- Grafana.
- Redis Exporter.
- OpenTelemetry.
- Application-level metrics.

Avoid using `KEYS *` on large production Redis instances because it can block Redis while scanning the keyspace. Use `SCAN` for incremental inspection instead.

---

## 14. Caching best practices

Here is a practical checklist to remember when designing caching systems.

**Production caching checklist:**

1. Cache frequently accessed data rather than everything.
2. Define appropriate TTL values for different data types.
3. Use explicit invalidation for important updates.
4. Design predictable and unique cache keys.
5. Use TTL jitter to prevent synchronized expiration.
6. Implement negative caching where appropriate.
7. Prevent cache stampedes for popular keys.
8. Handle Redis failures gracefully.
9. Protect tenant and user-specific cached data.
10. Monitor hit ratio, latency, memory, and evictions.
11. Plan for cache warming after restarts or outages.
12. Avoid caching sensitive data without appropriate security controls.
13. Use durable queues and retries for asynchronous writes.
14. Make background write processing idempotent.

---

## 15. Common system design interview questions

These are questions worth preparing after completing this article.

### Fundamentals

**Q1. What is caching, and why do we need it?**

Explain how caching reduces repeated computation, network calls, and database access.

**Q2. What is the difference between Cache-Aside and Read-Through?**

Explain who manages cache misses.

**Q3. What is the difference between Write-Through and Write-Behind?**

Explain synchronous versus asynchronous persistence.

**Q4. What is TTL?**

Explain expiration and why it is important.

**Q5. What is the difference between LRU and LFU?**

Explain recency versus frequency.

### Distributed systems

**Q6. What happens when Redis goes down?**

Discuss fallback, circuit breakers, database capacity, and graceful degradation.

**Q7. What is a cache stampede?**

Explain why simultaneous cache misses overload the database and how to prevent it.

**Q8. How do you maintain consistency between Redis and PostgreSQL?**

Discuss invalidation, TTL, event-driven approaches, and transactional outbox.

**Q9. How would you design a distributed cache for multiple application instances?**

Discuss Redis, replication, clustering, connection pooling, and failure handling.

**Q10. How would you prevent stale data in a multi-level cache?**

Discuss L1 invalidation, Pub/Sub, TTL, and versioning.

### Advanced architecture

**Q11. When would you use Write-Behind instead of Write-Through?**

Discuss high-volume asynchronous workloads and durability requirements.

**Q12. How do you design caching for a multi-tenant SaaS application?**

Discuss tenant-aware keys, authorization isolation, and cache invalidation.

**Q13. How would you cache LLM responses in a RAG application?**

Discuss model versions, prompt versions, retrieved documents, user permissions, and cache-key construction.

**Q14. What is the difference between CDN caching and Redis caching?**

Discuss edge delivery versus application data caching.

**Q15. How would you design a caching layer for a system receiving one million requests per minute?**

Discuss workload characterization, cache hit ratio, Redis scaling, hot keys, sharding, database capacity, and resilience.

---

## 16. Practical exercises

Reading about caching is not enough. I recommend implementing these exercises in Python with FastAPI, Redis, and PostgreSQL.

### Hands-on caching lab

Progressive exercises to convert the concepts into implementation skills.

**Exercise 1: Implement Cache-Aside**

Create a GET endpoint that checks Redis, queries PostgreSQL on a miss, and stores the result with a TTL.

**Exercise 2: Implement cache invalidation**

Create a PUT endpoint that updates PostgreSQL and invalidates the corresponding Redis key.

**Exercise 3: Implement negative caching**

Cache nonexistent product IDs for 30 seconds.

**Exercise 4: Implement Read-Through**

Create a reusable `cache.get(key, loader)` abstraction.

**Exercise 5: Implement Write-Through**

Update the database and cache synchronously, including failure handling.

**Exercise 6: Implement Write-Behind**

Use a durable message queue and a background worker to persist updates asynchronously.

**Exercise 7: Prevent cache stampede**

Implement request coalescing or distributed locking for a popular product.

**Exercise 8: Build cache monitoring**

Measure hit ratio, miss ratio, Redis latency, and database query count.

**Exercise 9: Implement multi-level caching**

Combine local in-memory caching with Redis and PostgreSQL.

**Exercise 10: Design an AI response cache**

Cache RAG responses using model, prompt, tenant, and document version information.

---

## 17. Final mental model: how to choose a caching strategy

When designing a system, don't start by asking, "Should I use Redis?"

Start by asking these questions:

1. Is my workload read-heavy or write-heavy?
2. How frequently does the underlying data change?
3. How stale can the data be?
4. What happens if cached data is lost?
5. How expensive is it to retrieve or compute the original data?
6. Is the cache shared across application instances?
7. What happens if the cache becomes unavailable?

Then use this decision framework:

**Caching strategy selection**

| Question | Answer | Strategy |
| --- | --- | --- |
| Read-heavy workload? | Yes | Cache-Aside or Read-Through |
| Read-heavy workload? | Write-heavy | Evaluate write patterns |

**For writes:**

- Need updated cache immediately? Consider Write-Through.
- Can tolerate delayed persistence? Consider Write-Behind.
- Need simple consistency management? Consider database writes followed by cache invalidation.

**Add production protections:** TTL · Invalidation · Eviction · Stampede protection · Monitoring · Failure handling

### What I want you to remember for interviews

If you remember only these eight points, you will have a strong foundation:

1. **Cache-Aside:** Application manages cache reads and misses.
2. **Read-Through:** Cache manages fetching missing data.
3. **Write-Through:** Cache and backing store are updated synchronously.
4. **Write-Behind:** Cache accepts writes and backing-store persistence happens asynchronously.
5. **TTL:** Controls how long cached data remains available.
6. **Cache invalidation:** Keeps cached data from remaining stale indefinitely.
7. **Cache stampede:** Prevents simultaneous misses from overwhelming the database.
8. **Distributed caching:** Allows multiple application instances to share cached data.

My recommendation is to implement Cache-Aside, cache invalidation, negative caching, and stampede protection first. These will give you the strongest practical foundation before moving to the more complicated patterns.

**Next learning step:** Build a complete FastAPI + Redis + PostgreSQL caching project, implementing all four strategies and deliberately introducing cache failures, stale data, and concurrent requests to understand how these systems behave in production.

---

## Further reading

The source guide cites these external articles:

- [The Foundation of REST API: HTTP - ByteByteGo Newsletter](https://blog.bytebytego.com/p/the-foundation-of-rest-api-http)
- [Redis Caching: Unlocking Hyper-Performance and Scalability in Modern Architectures](https://www.linkedin.com/pulse/redis-caching-unlocking-hyper-performance-scalability-shankar-ghate-0ayyf)
- [Redis Caching Strategies for High-Performance Applications | by Bakti Pratama | Medium](https://baktiayp.medium.com/redis-caching-strategies-for-high-performance-applications-01de386e6e43)
- [SDC#17 - Database Caching Strategies - by Saurabh Dashora](https://newsletter.systemdesigncodex.com/p/database-caching-strategies)
- [12 Caching Patterns Every Engineer Should Know: From Cache-Aside to Bloom Filters](https://designgurus.substack.com/p/12-caching-patterns-in-one-visual)
- [Distributed Cache 도입기 (3): RDB 조회 90% 감소시키기](https://channel.io/ko/team/blog/articles/tech-cache-rdb-4cc0bbf4)
- [How I Built a Two-Level Cache to Serve Millions of Lookups in Under a Millisecond - DEV Community](https://dev.to/lalithagovada/how-i-built-a-two-level-cache-to-serve-millions-of-lookups-in-under-a-millisecond-47hg)
- [System Design Notes - Samir Paul](https://samirpaulb.github.io/posts/system-design/)
- [The Cache Stampede That Took Down Our API · InterviewCrafted](https://interviewcrafted.com/real-engineering-stories/cache-stampede-outage)

---

**Related:** [Day 2: System Design Fundamentals](/system-design/03-system-design-fundamentals/#4-caching) ·
[Day 2: System Design Fundamentals](/system-design/03-system-design-fundamentals/#2-caching) ·
[The OSI Model](/system-design/05-the-osi-model/) ·
[NGINX as a Reverse Proxy](/system-design/06-nginx-reverse-proxy/)

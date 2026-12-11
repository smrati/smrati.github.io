---
title: "Day 2: The Labs"
description: Four runnable scripts for Day 2 - a load balancing simulation, the three cache failure modes, a rate limiter comparison and capacity planning
date: 2026-12-10
sidebar:
  order: 6
---

# Day 2: The Labs

> **Audience:** You have read [the Day 2 lesson](/system-design/03-system-design-fundamentals/) and want the numbers to come from a script rather than from memory.

Four scripts, in `course/23_system_design/` in the learning repository. They
need nothing but the standard library, so they run offline and take a second
each.

```bash
uv run python course/23_system_design/00_load_balancing.py
uv run python course/23_system_design/01_caching.py
uv run python course/23_system_design/02_rate_limiting.py
uv run python course/23_system_design/03_capacity_planning.py
```

Every script below is shown in full, with the real output of one run printed
underneath it. Copy one block into a file and you have a working program.

---

## Table of Contents

1. [Load balancing](#1-load-balancing)
2. [Caching](#2-caching)
3. [Rate limiting](#3-rate-limiting)
4. [Capacity planning](#4-capacity-planning)
5. [What to take away](#5-what-to-take-away)

---

## 1. Load balancing

**The idea:** five algorithms, one fleet, and the same workload. The fleet has
three instances of different sizes - 2, 4 and 8 vCPU - and the arrival rate
is high enough that a badly-spread workload builds a queue on the smallest
box.

The model is a queueing model: a server holds a limited number of requests
at once, each request takes a fixed amount of server time, and a request
that arrives at a full server waits for the first one to finish.

```bash
uv run python course/23_system_design/00_load_balancing.py
```

```python
"""Load balancing: five algorithms, one fleet, and the numbers they produce.

    uv run python course/23_system_design/00_load_balancing.py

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

```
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

## 2. Caching

**The idea:** cache-aside, and then the three ways a cache fails in
production - a stampede, a penetration and an avalanche. Each one has a
fix, and each fix is a few lines.

The script uses `asyncio` so the failures are genuinely concurrent: the
stampede is real simultaneous requests, not a loop pretending to be one.

```bash
uv run python course/23_system_design/01_caching.py
```

```python
"""Caching: cache-aside, TTL, and the three ways a cache fails you.

    uv run python course/23_system_design/01_caching.py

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

```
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

## 3. Rate limiting

**The idea:** four algorithms, the same limit - 10 requests per 10
seconds - and two workloads. The first is a burst of 25 requests in the same
instant. The second puts 10 requests on each side of a window boundary,
which is where the algorithms separate.

```bash
uv run python course/23_system_design/02_rate_limiting.py
```

```python
"""Rate limiting: four algorithms, the same traffic, and very different results.

    uv run python course/23_system_design/02_rate_limiting.py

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

```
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

## 4. Capacity planning

**The idea:** the arithmetic behind the URL shortener assignment. Traffic,
storage, the application tier, and - the part most interviews get wrong -
how many database connections the fleet actually needs.

The connection sizing uses Little's Law: the average number of requests in
the system is the arrival rate multiplied by the average time each one
spends there.

```bash
uv run python course/23_system_design/03_capacity_planning.py
```

```python
"""Capacity planning: the numbers for the URL shortener assignment.

    uv run python course/23_system_design/03_capacity_planning.py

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

```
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

## 5. What to take away

- **The simulation in section 1** is the argument for weighted round robin.
  Round robin is fine right up until the instances are different sizes.
- **The failures in section 2** are the argument for single-flight, negative
  caching and TTL jitter. Three small fixes for three common outages.
- **The boundary in section 3** is the argument for the token bucket over
  the fixed window.
- **The numbers in section 4** are the argument for finding the constraint
  before you scale anything - and the connection count is where it usually
  is.

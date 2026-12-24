---
title: "Day 4: Database Architecture & Advanced PostgreSQL"
description: PostgreSQL internals and query execution, B-tree, Hash, GIN, GiST and BRIN indexes, MVCC, transactions, locks, connection pooling and PgBouncer, replication and failover, partitioning and sharding, query tuning, PostgreSQL vs MySQL vs MongoDB, and pgvector for AI applications
date: 2026-12-22
sidebar:
  order: 12
---

# Day 4: Database Architecture & Advanced PostgreSQL

> **Audience:** A Python developer who already uses PostgreSQL and FastAPI and now needs to understand what happens inside the database, why it becomes a bottleneck, and how to design it for millions of records and thousands of concurrent users. Senior / Solution Architect level, Day 4 of 20.
>
> **Time:** about 8–9 hours.

Part of [the 20-Day Architecture Sprint](/system-design/00-course-map/).

Today we're going to study databases from an architecture and production engineering perspective.

This is an especially important day because PostgreSQL is already part of your technical stack, and you prefer PostgreSQL with pgvector for your AI applications.

I don't want you to spend today learning basic SQL. I want you to understand what happens internally when an application sends a database query, why databases become bottlenecks, and how to design databases that support millions of records and thousands of concurrent users.

**Today's central question: How do you design, scale, secure and operate a database for a production-grade enterprise application?**

**Today's learning objectives.** By the end of today, you should be able to:

1. Explain PostgreSQL architecture and query execution.
2. Understand indexes: B-tree, Hash, GIN, GiST and BRIN.
3. Understand MVCC, transactions and isolation levels.
4. Explain locks and deadlocks.
5. Understand connection pooling and PgBouncer.
6. Design database replication and high availability.
7. Understand partitioning and sharding.
8. Troubleshoot slow queries.
9. Compare PostgreSQL, MySQL and MongoDB.
10. Understand pgvector and vector database architecture.

---

## Table of Contents

1. [PostgreSQL internals](#1-postgresql-internals)
2. [Database indexing](#2-database-indexing)
3. [MVCC, transactions and isolation levels](#3-mvcc-transactions-and-isolation-levels)
4. [Database connection pooling](#4-database-connection-pooling)
5. [Database replication and high availability](#5-database-replication-and-high-availability)
6. [Database partitioning and sharding](#6-database-partitioning-and-sharding)
7. [Database performance optimization](#7-database-performance-optimization)
8. [PostgreSQL vs MySQL vs MongoDB](#8-postgresql-vs-mysql-vs-mongodb)
9. [PostgreSQL and pgvector for AI applications](#9-postgresql-and-pgvector-for-ai-applications)
10. [Complete database architecture case study](#10-complete-database-architecture-case-study)
11. [Practical assignments](#11-practical-assignments)
12. [Senior-level database interview questions](#12-senior-level-database-interview-questions)
13. [Your Day 4 timetable](#13-your-day-4-timetable)
14. [Learning resources](#14-learning-resources)
15. [Completion tracker](#15-completion-tracker)
16. [Your Day 4 interview challenge](#16-your-day-4-interview-challenge)
17. [Coming up: Day 5](#17-coming-up-day-5)
18. [What to take away](#18-what-to-take-away)

---

## 1. PostgreSQL internals

Let's start with the architecture of PostgreSQL.

You already know how to connect to PostgreSQL and execute queries.

But what happens internally when your FastAPI application executes:

```sql
SELECT *
FROM documents
WHERE document_id = 1001;
```

Understanding this process helps you diagnose performance problems.

### 1.1 PostgreSQL architecture

PostgreSQL uses a process-based architecture.

Its major components include:

| Component         | Responsibility                                                        |
| ----------------- | --------------------------------------------------------------------- |
| Postmaster        | Main server process that manages connections and background processes |
| Backend process   | Handles a client connection                                           |
| Shared buffers    | Shared memory cache for database pages                                |
| WAL               | Write-Ahead Log for durability and recovery                           |
| Checkpointer      | Ensures dirty pages are written to storage                            |
| Background writer | Helps write dirty shared-buffer pages                                 |
| WAL writer        | Writes WAL buffers to WAL files                                       |
| Autovacuum        | Performs vacuum and analyze maintenance                               |
| Storage files     | Persist tables and indexes                                            |

#### What happens when a client connects?

1. Your FastAPI application opens a PostgreSQL connection.
2. PostgreSQL accepts the connection.
3. A backend process handles the session.
4. The client sends SQL.
5. PostgreSQL parses and analyzes the query.
6. The planner chooses an execution plan.
7. The executor runs the plan.
8. Results are returned to the client.

### 1.2 Query execution lifecycle

Let's take:

```sql
SELECT name, email
FROM users
WHERE user_id = 100;
```

PostgreSQL performs several operations.

```mermaid
flowchart TB
    A["SQL query received<br/>Client sends SQL"] --> B["Parser<br/>Checks SQL syntax"]
    B --> C["Analyzer<br/>Resolves tables, columns and types"]
    C --> D["Rewriter<br/>Applies rewrite rules"]
    D --> E["Planner / Optimizer<br/>Selects an execution plan"]
    E --> F["Executor<br/>Runs the selected plan"]
    F --> G["Result returned<br/>Rows sent to client"]
```

The most important part for performance is the query planner.

It decides whether to:

- Perform a sequential scan.
- Use an index scan.
- Use an index-only scan.
- Use a bitmap scan.
- Join tables using different algorithms.

### 1.3 Sequential scan vs index scan

Imagine you have 10 million users.

```sql
SELECT *
FROM users
WHERE email = 'user@example.com';
```

Without an appropriate index, PostgreSQL may scan the table to find the matching row.

This is called a sequential scan.

With an index:

```sql
CREATE INDEX idx_users_email
ON users(email);
```

PostgreSQL can use the index to locate the matching row more efficiently.

However, an index isn't always faster.

For example, if you're selecting 80% of the rows, a sequential scan might be cheaper than accessing an index and then fetching many table pages.

**Architectural lesson:** Indexes are optimization structures, not guarantees that every query will be faster.

### 1.4 EXPLAIN and EXPLAIN ANALYZE

This is something you should become comfortable with.

Use:

```sql
EXPLAIN
SELECT *
FROM users
WHERE email = 'user@example.com';
```

This shows the planner's estimated execution strategy.

For actual execution:

```sql
EXPLAIN ANALYZE
SELECT *
FROM users
WHERE email = 'user@example.com';
```

It executes the query and shows actual timing and row counts.

For more detail:

```sql
EXPLAIN (ANALYZE, BUFFERS)
SELECT *
FROM users
WHERE email = 'user@example.com';
```

This also gives information about buffer activity.

Look for:

- Sequential Scan on a large table.
- High actual execution time.
- Large differences between estimated and actual rows.
- Excessive shared-buffer reads.
- Expensive nested-loop operations.

Be careful: `EXPLAIN ANALYZE` executes the query. Don't casually run it against production statements that modify data.

---

## 2. Database indexing

Indexes are among the most important database performance concepts.

Let's understand the different index types.

### 2.1 What is a database index?

An index is an additional data structure that helps PostgreSQL find rows without scanning the entire table.

Imagine a book.

Without an index, you might need to read every page to find a particular topic.

With an index, you can jump to the relevant page.

Database indexes work on a similar principle.

### 2.2 B-tree index

B-tree is PostgreSQL's default and most commonly used index type.

Example:

```sql
CREATE INDEX idx_users_email
ON users(email);
```

Suitable for:

- Equality comparisons.
- Range queries.
- Sorting.
- Prefix searches in suitable collations and operator classes.

Examples:

```sql
WHERE email = 'abc@example.com'
```

```sql
WHERE age > 30
```

```sql
WHERE created_at BETWEEN
      '2026-01-01' AND '2026-12-31'
```

```sql
ORDER BY created_at
```

B-tree is generally your first choice for ordinary scalar columns.

### 2.3 Hash index

Hash indexes are designed for equality comparisons.

Example:

```sql
CREATE INDEX idx_users_external_id
ON users USING HASH(external_id);
```

Suitable for:

```sql
WHERE external_id = 'ABC123'
```

However, B-tree is usually the more versatile default choice.

Hash indexes don't support range queries or ordinary ordering.

### 2.4 GIN index

GIN stands for Generalized Inverted Index.

It is useful when one database row contains multiple searchable values.

Typical use cases:

- JSONB.
- Arrays.
- Full-text search.

Example:

```sql
CREATE INDEX idx_documents_metadata
ON documents
USING GIN(metadata);
```

Query:

```sql
SELECT *
FROM documents
WHERE metadata @> '{"department": "Finance"}';
```

Another example:

```sql
CREATE INDEX idx_documents_search
ON documents
USING GIN(
    to_tsvector('english', content)
);
```

This supports PostgreSQL full-text search.

**Remember:** GIN is useful for finding rows based on elements within composite values.

### 2.5 GiST index

GiST stands for Generalized Search Tree.

It supports various specialized data types and search operations.

Typical applications:

- Geospatial queries.
- Geometric data.
- Range types.
- Certain similarity search operations.

For example, with PostGIS, GiST indexes are commonly used for spatial searches.

### 2.6 BRIN index

BRIN stands for Block Range Index.

It stores summaries of values across ranges of physical table blocks.

It is particularly useful for very large tables where values correlate with physical row order.

Example:

```sql
CREATE INDEX idx_events_created
ON events USING BRIN(created_at);
```

Suitable for:

- Large append-oriented tables.
- Time-series data.
- Data physically correlated with timestamps.

BRIN indexes are much smaller than many B-tree indexes, but they are less precise and can return extra candidate rows that need rechecking.

### 2.7 Index comparison

| Index  | Best suited for                        |
| ------ | -------------------------------------- |
| B-tree | Equality, range and sorting            |
| Hash   | Equality                               |
| GIN    | JSONB, arrays, full-text               |
| GiST   | Spatial, ranges, specialized operators |
| BRIN   | Large physically correlated datasets   |

### 2.8 Composite indexes

Suppose you frequently execute:

```sql
SELECT *
FROM documents
WHERE tenant_id = 100
AND status = 'ACTIVE'
ORDER BY created_at DESC;
```

You can create:

```sql
CREATE INDEX idx_documents_tenant_status_created
ON documents(
    tenant_id,
    status,
    created_at DESC
);
```

The order of columns matters.

For B-tree indexes, leading columns are especially important for determining which query conditions can efficiently use the index.

Consider:

```sql
CREATE INDEX idx_users_country_city
ON users(country, city);
```

This is generally useful for:

```sql
WHERE country = 'India'
```

And:

```sql
WHERE country = 'India'
AND city = 'Delhi'
```

But may not be useful for efficiently supporting:

```sql
WHERE city = 'Delhi'
```

alone.

### 2.9 Partial indexes

Suppose 95% of documents have status `COMPLETED`, but you frequently query pending documents.

Instead of indexing every row:

```sql
CREATE INDEX idx_pending_documents
ON documents(created_at)
WHERE status = 'PENDING';
```

This creates an index only for rows satisfying the predicate.

Partial indexes can save space and improve performance for targeted workloads.

### 2.10 Covering indexes and index-only scans

Suppose:

```sql
SELECT document_id, status
FROM documents
WHERE tenant_id = 100;
```

You can create:

```sql
CREATE INDEX idx_documents_covering
ON documents(tenant_id)
INCLUDE(document_id, status);
```

The index contains the search key plus the additional output columns.

PostgreSQL may be able to answer the query using an index-only scan, depending on visibility-map information.

### Important interview question

Does adding more indexes always improve database performance?

Absolutely not.

Indexes:

- Consume disk space.
- Increase write overhead.
- Need maintenance.
- Can increase cache pressure.

A good database architect indexes based on actual query patterns.

---

## 3. MVCC, transactions and isolation levels

This is one of the most important PostgreSQL internals topics.

### 3.1 What is MVCC?

MVCC stands for Multi-Version Concurrency Control.

PostgreSQL uses MVCC to allow concurrent transactions to read and modify data while reducing read-write blocking.

The basic idea is that updates create new row versions rather than simply overwriting the old version in place.

Imagine two transactions:

- Transaction A is reading a user's balance.
- Transaction B is updating the balance.

With MVCC, Transaction A can continue seeing the row version visible to its snapshot while Transaction B creates a new version.

This allows many read and write operations to proceed concurrently.

#### Why does MVCC matter?

- Readers generally don't block writers.
- Writers generally don't block readers.
- Each transaction sees a consistent snapshot according to its isolation level.
- Old row versions need to be cleaned up eventually.

This leads to another important concept: VACUUM.

### 3.2 What is VACUUM?

Because updates and deletes create dead row versions, PostgreSQL needs to reclaim space and make storage reusable.

VACUUM cleans up dead tuples that are no longer needed by any active transaction.

Example:

```sql
VACUUM users;
```

For updating planner statistics:

```sql
ANALYZE users;
```

Combined:

```sql
VACUUM ANALYZE users;
```

PostgreSQL's autovacuum processes tables automatically based on configured thresholds and other conditions.

Don't routinely disable autovacuum. Poor vacuum management can lead to:

- Table bloat.
- Index bloat.
- Poor query performance.
- Transaction ID wraparound risks.

### 3.3 ACID properties

Every architect should know ACID.

| Property    | Meaning                                                                       |
| ----------- | ----------------------------------------------------------------------------- |
| Atomicity   | All operations succeed or none do                                             |
| Consistency | Transactions preserve defined data integrity rules                            |
| Isolation   | Concurrent transactions follow the selected isolation guarantees              |
| Durability  | Committed transactions survive failures according to durability configuration |

Example: bank transfer:

```sql
BEGIN;

UPDATE accounts
SET balance = balance - 1000
WHERE account_id = 1;

UPDATE accounts
SET balance = balance + 1000
WHERE account_id = 2;

COMMIT;
```

Both updates should succeed together.

If the transaction fails before commit, PostgreSQL rolls back the changes.

### 3.4 Transaction isolation levels

PostgreSQL supports these standard isolation levels:

1. Read Uncommitted.
2. Read Committed.
3. Repeatable Read.
4. Serializable.

However, PostgreSQL implements Read Uncommitted as Read Committed.

#### A. Read Committed

This is PostgreSQL's default isolation level.

Each statement sees a snapshot of data committed before that statement began.

Example:

Transaction A:

```sql
BEGIN;

SELECT balance
FROM accounts
WHERE account_id = 1;
```

Transaction B:

```sql
UPDATE accounts
SET balance = 5000
WHERE account_id = 1;

COMMIT;
```

If Transaction A executes another SELECT after B commits, it may see the new balance.

#### B. Repeatable Read

The transaction uses a stable snapshot established by its first non-transaction-control statement.

Repeated reads see the same snapshot, although serialization anomalies are still possible.

#### C. Serializable

The strongest standard isolation level.

PostgreSQL uses Serializable Snapshot Isolation to detect transactions that cannot safely be considered equivalent to some serial execution order.

It may abort a transaction with a serialization failure.

Your application must be prepared to retry the entire transaction.

#### Isolation level comparison

| Level           | Main characteristic                                             |
| --------------- | --------------------------------------------------------------- |
| Read Committed  | Fresh snapshot per statement                                    |
| Repeatable Read | Stable transaction snapshot                                     |
| Serializable    | Behaves like serial execution, with possible transaction aborts |

#### Common concurrency anomalies

**Dirty read:** Reading uncommitted changes from another transaction.

**Non-repeatable read:** Reading the same row twice and getting different committed values.

**Phantom read:** Repeating a query and seeing a different set of qualifying rows.

**Lost update:** One concurrent update overwrites another operation's intended change.

Understanding these is essential for database architecture interviews.

### 3.5 Locks and deadlocks

Suppose two transactions update the same account.

PostgreSQL uses locks to coordinate conflicting operations.

Common lock types include:

- Row-level locks.
- Table-level locks.
- Advisory locks.

Example:

```sql
BEGIN;

SELECT *
FROM accounts
WHERE account_id = 100
FOR UPDATE;
```

This locks the selected row against conflicting modifications until the transaction completes.

#### What is a deadlock?

Imagine:

Transaction A locks Row 1 and waits for Row 2.

Transaction B locks Row 2 and waits for Row 1.

Neither can proceed.

This is a deadlock.

PostgreSQL detects deadlocks and aborts one transaction to break the cycle.

How do you reduce deadlocks?

- Acquire locks in a consistent order.
- Keep transactions short.
- Avoid unnecessary locks.
- Use appropriate indexes.
- Implement retries for deadlock victims.

---

## 4. Database connection pooling

This is particularly important for Python applications using FastAPI and PostgreSQL.

### 4.1 The connection problem

Imagine you have:

- 20 FastAPI instances.
- Each instance handles 100 concurrent requests.
- Each request opens its own database connection.

Potential database connections:

$$ 20 \times 100 = 2000 $$

PostgreSQL has a finite connection capacity.

Too many connections can cause:

- Memory consumption.
- Context-switching overhead.
- Connection exhaustion.
- Increased latency.
- Database instability.

You need connection pooling.

### 4.2 What is connection pooling?

Connection pooling maintains a collection of reusable database connections.

Instead of opening a new connection for every request, the application borrows an existing connection from the pool and returns it after use.

```mermaid
flowchart TB
    Req["FastAPI Requests"] --> Pool["Connection Pool<br/>Connection 1<br/>Connection 2<br/>Connection 3<br/>Connection 4"]
    Pool --> PG[("PostgreSQL")]
```

### 4.3 SQLAlchemy connection pooling

You can configure a connection pool in SQLAlchemy.

```python
from sqlalchemy.ext.asyncio import (
    create_async_engine
)

engine = create_async_engine(
    "postgresql+asyncpg://user:password@localhost/app",
    pool_size=10,
    max_overflow=5,
    pool_timeout=30,
    pool_recycle=1800,
    pool_pre_ping=True
)
```

What do these settings mean?

| Parameter     | Meaning                                  |
| ------------- | ---------------------------------------- |
| `pool_size`   | Number of persistent connections         |
| `max_overflow`| Additional temporary connections         |
| `pool_timeout`| Maximum wait for a connection            |
| `pool_recycle`| Recycle connections after configured age |
| `pool_pre_ping`| Check connection health before use      |

Remember that these settings apply to an individual engine/pool, not globally across your entire application.

### 4.4 What is PgBouncer?

PgBouncer is a lightweight connection pooler that sits between applications and PostgreSQL.

```mermaid
flowchart TB
    A1["FastAPI Instance 1"] --> PgB["PgBouncer"]
    A2["FastAPI Instance 2"] --> PgB
    A3["FastAPI Instance 3"] --> PgB
    PgB --> C1["Conn 1"]
    PgB --> C2["Conn 2"]
    PgB --> C3["Conn 3"]
    C1 --> PG[("PostgreSQL")]
    C2 --> PG
    C3 --> PG
```

PgBouncer supports different pooling modes.

| Mode        | Explanation                                   |
| ----------- | --------------------------------------------- |
| Session     | Connection assigned for entire client session |
| Transaction | Connection assigned for transaction duration  |
| Statement   | Connection assigned for a single statement    |

Transaction pooling is particularly useful for applications with many short-lived transactions.

However, it has compatibility considerations. Features relying on persistent session state, such as certain session-level settings and prepared-statement behaviour, need careful configuration and testing.

**Interview question: What's the difference between SQLAlchemy pooling and PgBouncer?**

SQLAlchemy pooling manages connections within an application process.

PgBouncer manages connections centrally between multiple application clients and PostgreSQL.

They can work together.

---

## 5. Database replication and high availability

Now imagine your PostgreSQL server crashes.

Your entire application becomes unavailable.

How do you prevent this?

One approach is database replication.

### 5.1 What is replication?

Replication means maintaining copies of database data on other database servers.

PostgreSQL supports streaming replication using WAL records.

```mermaid
flowchart TB
    App["Application"] --> Primary[("Primary DB")]
    Primary -->|"WAL Stream"| Standby1[("Standby 1")]
    Primary -->|"WAL Stream"| Standby2[("Standby 2")]
```

The primary handles writes.

Standby servers continuously receive and replay WAL records.

### 5.2 Physical replication

Physical replication copies changes at the storage/page level through WAL.

It is commonly used for:

- High availability.
- Read-only standby servers.
- Disaster recovery.

PostgreSQL supports streaming replication in asynchronous and synchronous configurations.

#### Asynchronous replication

The primary doesn't wait for the standby to confirm every transaction.

Advantages:

- Lower write latency.
- Less dependency on standby availability.

Disadvantage:

- A failover can lose recently committed transactions that weren't replicated.

#### Synchronous replication

The primary waits for acknowledgement according to the configured synchronous replication policy.

Advantages:

- Stronger durability guarantees across replicas.
- Lower risk of losing acknowledged transactions.

Disadvantages:

- Higher write latency.
- Availability may be affected if required synchronous standbys are unavailable.

Important: `synchronous_commit` settings and synchronous standby configuration determine precisely what acknowledgement means.

### 5.3 Automatic failover

Suppose the primary database crashes.

A standby can be promoted to become the new primary.

A production architecture may contain:

```mermaid
flowchart TB
    App["Application"] --> Endpoint["DB Endpoint"]
    Endpoint --> Controller["HA Controller"]
    Controller --> Primary[("Primary Database")]
    Controller --> Standby[("Standby Database")]
```

Technologies you should know:

- Patroni.
- etcd or Consul.
- HAProxy.
- pg_auto_failover.
- Managed database failover capabilities.

A production HA solution needs more than replication. It needs:

- Failure detection.
- Leader election or promotion coordination.
- Prevention of split-brain.
- Endpoint management.
- Recovery procedures.
- Monitoring and backups.

### 5.4 Read replicas

You can also use replicas to distribute read-heavy traffic.

Example:

```text
Application
    |
    +-------- Write --------> Primary DB
    |
    +-------- Read ---------> Read Replica 1
    |
    +-------- Read ---------> Read Replica 2
```

This is useful when your application has many reads and relatively fewer writes.

However, asynchronous replicas may be behind the primary.

For example:

1. User creates a document.
2. Primary database commits the document.
3. Application immediately queries a read replica.
4. Replica hasn't received the latest change yet.
5. The document temporarily appears missing.

This is replication lag.

Solutions include:

- Read recent writes from primary.
- Route reads based on consistency requirements.
- Monitor replication lag.
- Use synchronous replication when appropriate.

### 5.5 Replication vs backup

Very important interview distinction.

Replication is not backup.

Suppose a user accidentally deletes a million records.

That deletion can be replicated to your standby.

Both databases now contain the deleted state.

Backups protect against:

- Accidental deletion.
- Corruption.
- Ransomware.
- Logical mistakes.
- Disaster recovery scenarios.

PostgreSQL backup approaches include:

- Logical backups using `pg_dump`.
- Physical backups.
- Continuous WAL archiving.
- Point-in-time recovery (PITR).

A serious production architecture should define RPO and RTO.

| Term | Meaning                                       |
| ---- | --------------------------------------------- |
| RPO  | Maximum acceptable data loss measured in time |
| RTO  | Maximum acceptable recovery time              |

Example:

- RPO = 5 minutes.
- RTO = 30 minutes.

The architecture should be designed and tested to meet those targets.

---

## 6. Database partitioning and sharding

Imagine your application has a documents table with 500 million records.

Queries are becoming slow, indexes are getting large and maintenance is becoming difficult.

You might consider partitioning.

### 6.1 What is partitioning?

Partitioning divides one logical table into smaller physical partitions.

PostgreSQL supports declarative partitioning.

Imagine:

```text
documents
    |
    +---- documents_2025
    |
    +---- documents_2026
    |
    +---- documents_2027
```

Your application can still query the parent table:

```sql
SELECT *
FROM documents
WHERE created_at >= '2026-01-01'
AND created_at < '2027-01-01';
```

PostgreSQL can eliminate partitions that cannot contain matching rows.

This is called partition pruning.

### 6.2 Range partitioning

Useful for dates and numeric ranges.

```sql
CREATE TABLE events (
    event_id BIGINT,
    created_at DATE NOT NULL,
    event_type TEXT
)
PARTITION BY RANGE(created_at);
```

Create partitions:

```sql
CREATE TABLE events_2026_01
PARTITION OF events
FOR VALUES FROM ('2026-01-01')
TO ('2026-02-01');

CREATE TABLE events_2026_02
PARTITION OF events
FOR VALUES FROM ('2026-02-01')
TO ('2026-03-01');
```

Useful for:

- Logs.
- Audit records.
- Time-series data.
- Large historical datasets.

### 6.3 List partitioning

Useful when data belongs to known categories.

Example: Region-based partitioning.

```sql
CREATE TABLE customers (
    customer_id BIGINT,
    region TEXT NOT NULL
)
PARTITION BY LIST(region);
```

```sql
CREATE TABLE customers_india
PARTITION OF customers
FOR VALUES IN ('INDIA');

CREATE TABLE customers_us
PARTITION OF customers
FOR VALUES IN ('USA');
```

### 6.4 Hash partitioning

Useful when you want to distribute records across partitions using a hash function.

```sql
CREATE TABLE users (
    user_id BIGINT,
    name TEXT
)
PARTITION BY HASH(user_id);
```

```sql
CREATE TABLE users_p0
PARTITION OF users
FOR VALUES WITH (MODULUS 4, REMAINDER 0);

CREATE TABLE users_p1
PARTITION OF users
FOR VALUES WITH (MODULUS 4, REMAINDER 1);

CREATE TABLE users_p2
PARTITION OF users
FOR VALUES WITH (MODULUS 4, REMAINDER 2);

CREATE TABLE users_p3
PARTITION OF users
FOR VALUES WITH (MODULUS 4, REMAINDER 3);
```

### 6.5 What is sharding?

Partitioning usually divides data within one PostgreSQL database cluster.

Sharding distributes data across multiple independent database nodes.

Example:

```mermaid
flowchart TB
    App["Application"] --> Router["Shard Router"]
    Router --> S1[("Shard 1<br/>Users 1-100k")]
    Router --> S2[("Shard 2<br/>Users 100k-200k")]
    Router --> S3[("Shard 3<br/>Users 200k-300k")]
```

You might shard based on:

- Tenant ID.
- Customer ID.
- Geographic region.
- Hash of user ID.

### Partitioning vs sharding

| Feature                 | Partitioning                                     | Sharding                                  |
| ----------------------- | ------------------------------------------------ | ----------------------------------------- |
| Data distribution       | Within a database system                         | Across independent database nodes         |
| Management              | Generally simpler                                | More complex                              |
| Cross-partition queries | Often transparent                                | Can require distributed coordination      |
| Scaling                 | Primarily data organization and query efficiency | Horizontal data capacity and throughput   |
| Transactions            | Local database transactions                      | Distributed transactions can be difficult |

### When should you introduce sharding?

Not just because a table has millions of rows.

First investigate:

- Index design.
- Query optimization.
- Connection pooling.
- Partitioning.
- Read replicas.
- Hardware capacity.
- Caching.

Sharding introduces significant operational complexity. It should be driven by real limitations.

---

## 7. Database performance optimization

Now let's discuss how you actually troubleshoot a slow production database.

Suppose your FastAPI application has become slow.

The database is consuming 90% CPU.

What would you do?

Don't immediately increase server resources.

Use a structured troubleshooting process.

### 7.1 Step 1: Identify slow queries

PostgreSQL provides `pg_stat_statements`.

This extension tracks query execution statistics.

Enable it through your PostgreSQL configuration and extension setup.

```sql
CREATE EXTENSION IF NOT EXISTS pg_stat_statements;
```

Example query:

```sql
SELECT
    query,
    calls,
    total_exec_time,
    mean_exec_time,
    rows
FROM pg_stat_statements
ORDER BY total_exec_time DESC
LIMIT 10;
```

This helps identify queries consuming the most total execution time.

You can also examine:

- Slow query logs.
- Query frequency.
- Average execution time.
- Shared block reads and hits.

### 7.2 Step 2: Examine execution plans

Use:

```sql
EXPLAIN (ANALYZE, BUFFERS)
SELECT *
FROM documents
WHERE tenant_id = 100;
```

Look for:

- Sequential scans on large tables.
- Expensive joins.
- Large sorts.
- Incorrect row estimates.
- Excessive disk reads.

### 7.3 Step 3: Fix indexing

Check whether the query has suitable indexes.

For example:

```sql
CREATE INDEX idx_documents_tenant
ON documents(tenant_id);
```

Don't create an index without understanding the query workload.

### 7.4 Step 4: Reduce unnecessary data retrieval

Bad:

```sql
SELECT *
FROM documents;
```

Better:

```sql
SELECT document_id, title, status
FROM documents
WHERE tenant_id = 100;
```

Return only the columns your application needs.

This reduces:

- Disk access.
- Network transfer.
- Memory consumption.
- Serialization overhead.

### 7.5 Step 5: Avoid N+1 queries

Imagine you fetch 100 documents.

Then, for every document, you fetch its owner separately.

That's 101 database queries.

This is the N+1 query problem.

Instead, use a join or batch query.

```sql
SELECT
    d.document_id,
    d.title,
    u.name
FROM documents d
JOIN users u
ON d.owner_id = u.user_id;
```

You can also use appropriate eager loading in SQLAlchemy.

### 7.6 Step 6: Optimize pagination

Offset pagination:

```sql
SELECT *
FROM documents
ORDER BY document_id
LIMIT 20 OFFSET 100000;
```

This can become expensive because PostgreSQL may need to scan and discard many rows.

For large datasets, consider keyset pagination.

```sql
SELECT *
FROM documents
WHERE document_id > 100000
ORDER BY document_id
LIMIT 20;
```

The next request uses the last document ID from the previous page.

Keyset pagination is efficient when the ordering key is indexed and the ordering semantics are suitable.

### 7.7 Step 7: Review database configuration

Important PostgreSQL configuration parameters include:

| Parameter            | Purpose                                          |
| -------------------- | ------------------------------------------------ |
| `shared_buffers`     | PostgreSQL shared memory cache                   |
| `work_mem`           | Memory available for certain query operations    |
| `maintenance_work_mem`| Memory for maintenance operations               |
| `max_connections`    | Maximum concurrent connections                   |
| `effective_cache_size`| Planner estimate of available cache             |
| `wal_buffers`        | WAL buffer memory                                |
| `checkpoint_timeout` | Maximum interval between timed checkpoints       |
| `max_wal_size`       | WAL size target influencing checkpoint frequency |

Don't blindly increase these settings.

For example, `work_mem` can be allocated multiple times during a complex query and across many concurrent sessions. Setting it too high can exhaust memory.

Tune based on workload, machine resources and measurement.

---

## 8. PostgreSQL vs MySQL vs MongoDB

A Solution Architect must be able to choose the right database based on requirements.

### 8.1 PostgreSQL

PostgreSQL is an advanced open-source relational database.

Strengths:

- ACID transactions.
- Complex SQL.
- Rich indexing.
- JSONB.
- Extensibility.
- Strong data integrity.
- pgvector support.

Best suited for:

- Enterprise applications.
- Financial systems.
- Complex relational data.
- Analytics workloads of suitable scale.
- AI applications needing relational metadata and vector retrieval.

### 8.2 MySQL

MySQL is a widely used relational database.

Strengths:

- Mature ecosystem.
- Broad application support.
- InnoDB transactions.
- Replication capabilities.
- Widely available managed hosting.

Best suited for:

- Web applications.
- Traditional transactional applications.
- Existing MySQL-based platforms.

### 8.3 MongoDB

MongoDB is a document-oriented database.

Instead of primarily storing data in relational tables, it stores BSON documents.

Example:

```json
{
  "user_id": 1001,
  "name": "Alex",
  "preferences": {
    "theme": "dark",
    "language": "en"
  },
  "skills": [
    "Python",
    "AI",
    "Docker"
  ]
}
```

Strengths:

- Flexible document model.
- Natural fit for nested data.
- Horizontal scaling options.
- Rich document querying.

Best suited for:

- Flexible document-oriented data.
- Rapidly evolving data structures.
- Applications where document access patterns fit the model.

### Comparison

| Criteria      | PostgreSQL                 | MySQL                         | MongoDB                              |
| ------------- | -------------------------- | ----------------------------- | ------------------------------------ |
| Data model    | Relational                 | Relational                    | Document                             |
| Transactions  | Strong                     | Strong with InnoDB            | Multi-document support               |
| Schema        | Structured, can use JSONB  | Structured                    | Flexible                             |
| Complex joins | Excellent                  | Supported                     | Different document-oriented approach |
| JSON support  | Excellent                  | Supported                     | Native document model                |
| Vector search | pgvector extension         | Product/version dependent     | Atlas Vector Search                  |
| Best fit      | Complex relational systems | Web and transactional systems | Document-centric systems             |

**Interview advice:** Don't say PostgreSQL is always better than MongoDB or MySQL. Explain the workload and the reason for your selection.

---

## 9. PostgreSQL and pgvector for AI applications

This is especially relevant to your Agentic AI Engineer ambitions.

You should understand how to use PostgreSQL as both a relational database and a vector search engine.

### 9.1 What is an embedding?

An embedding is a numerical representation of content, typically generated by an embedding model.

For example:

```text
"How do I reset my password?"
```

Might become a vector:

```text
[0.12, -0.43, 0.78, 0.21, ...]
```

The vector captures semantic information in a numerical representation.

Similar meanings should generally have nearby vectors according to the model's embedding space.

### 9.2 What is pgvector?

pgvector is a PostgreSQL extension that adds vector storage and similarity search capabilities.

You can store:

- Document metadata.
- Document chunks.
- Embeddings.
- User and tenant information.
- Access-control metadata.

All in PostgreSQL.

### 9.3 Installing pgvector

For an environment where pgvector is already installed:

```sql
CREATE EXTENSION IF NOT EXISTS vector;
```

Create a table:

```sql
CREATE TABLE document_chunks (
    chunk_id BIGSERIAL PRIMARY KEY,
    document_id BIGINT NOT NULL,
    tenant_id BIGINT NOT NULL,
    content TEXT NOT NULL,
    embedding VECTOR(1536)
);
```

The dimension must match your embedding model.

For example, 1536 is appropriate only for a model that actually returns 1536-dimensional embeddings.

### 9.4 Similarity search

pgvector supports multiple distance operators.

| Operator | Meaning                |
| -------- | ---------------------- |
| `<->`    | L2 distance            |
| `<#>`    | Negative inner product |
| `<=>`    | Cosine distance        |

Example:

```sql
SELECT
    chunk_id,
    content
FROM document_chunks
ORDER BY embedding <=> '[0.1, 0.2, 0.3, ...]'
LIMIT 5;
```

This returns the nearest vectors using cosine distance.

### 9.5 Vector indexes

For larger datasets, you may need vector indexes.

pgvector supports:

- HNSW.
- IVFFlat.

#### HNSW

Hierarchical Navigable Small World.

An approximate nearest-neighbour index based on a multi-layer graph.

```sql
CREATE INDEX idx_document_embeddings
ON document_chunks
USING hnsw (embedding vector_cosine_ops);
```

Advantages:

- High-quality approximate retrieval.
- Good query performance.
- Doesn't require a training phase.

Trade-offs:

- Higher memory consumption.
- Index construction can be expensive.
- More storage overhead.

#### IVFFlat

Uses clustering to organize vectors into lists.

```sql
CREATE INDEX idx_document_ivfflat
ON document_chunks
USING ivfflat (embedding vector_cosine_ops)
WITH (lists = 100);
```

You tune the number of lists and query-time probes based on dataset size and retrieval requirements.

#### HNSW vs IVFFlat

| Feature  | HNSW                          | IVFFlat                                               |
| -------- | ----------------------------- | ----------------------------------------------------- |
| Search   | Approximate nearest neighbour | Approximate nearest neighbour                         |
| Build    | Graph construction            | Cluster/list construction                             |
| Training | No separate training step     | Requires suitable data distribution for clustering    |
| Memory   | Usually higher                | Often lower                                           |
| Tuning   | Graph parameters              | Lists and probes                                      |
| Good for | High-quality retrieval        | Suitable workloads where lower index overhead matters |

Don't select an index purely based on popularity. Benchmark recall, latency, memory and index build cost on representative data.

### 9.6 Multi-tenant vector search

Imagine your platform has 500 companies.

Users from Company A must never retrieve documents from Company B.

A naive vector search:

```sql
SELECT *
FROM document_chunks
ORDER BY embedding <=> $1
LIMIT 10;
```

This doesn't enforce tenant isolation.

You should include authorization filtering:

```sql
SELECT
    chunk_id,
    content
FROM document_chunks
WHERE tenant_id = $2
ORDER BY embedding <=> $1
LIMIT 10;
```

For stronger security, consider:

- PostgreSQL Row-Level Security.
- Tenant-scoped database roles or application context.
- Carefully controlled query paths.
- Appropriate indexes.
- Tests for cross-tenant data leakage.

**Important:** Never rely solely on an LLM prompt to enforce document access permissions.

Authorization must be enforced by the application and data-access layer.

### 9.7 When is pgvector enough?

Use PostgreSQL with pgvector when:

- You already use PostgreSQL.
- Your vector dataset is manageable within your infrastructure.
- You need relational metadata and vector search together.
- You want fewer infrastructure components.
- Your retrieval performance meets requirements.

Consider a dedicated vector database when:

- Your vector workload has specialized scaling needs.
- You need features not adequately supported by your PostgreSQL deployment.
- Your indexing and retrieval workload requires independent scaling.
- Benchmarks demonstrate a meaningful advantage.

---

## 10. Complete database architecture case study

Let's put everything together.

Imagine you're designing a multi-tenant enterprise SaaS platform.

### Business requirements

- 10,000 enterprise customers.
- 1 million users.
- 100 million documents.
- High read traffic.
- Document metadata and vector embeddings.
- Strict tenant isolation.
- 99.99% availability target.
- Disaster recovery capability.

### Proposed database architecture

```mermaid
flowchart TB
    App["FastAPI Application"] --> PgB["PgBouncer"]
    PgB["PgBouncer"] --> Primary[("PostgreSQL Primary DB")]
    Primary --> RR1[("Read Replica")]
    Primary --> RR2[("Read Replica")]
    Primary -->|"WAL Replication"| Standby1[("Standby 1")]
    Primary -->|"WAL Replication"| Standby2[("Standby 2")]
    App --> Redis[("Redis<br/>Cache")]
    App --> S3[("S3<br/>Document Files")]
    Primary --> PGV["pgvector<br/>Embedding Storage and Retrieval"]
```

Additional components: Redis (cache), S3 (document files), pgvector (embedding storage and retrieval).

### Technology decisions

| Requirement             | Technology                                 |
| ----------------------- | ------------------------------------------ |
| Relational metadata     | PostgreSQL                                 |
| Vector retrieval        | pgvector                                   |
| Connection pooling      | PgBouncer                                  |
| Caching                 | Redis                                      |
| Document storage        | S3                                         |
| High availability       | PostgreSQL replication + failover manager  |
| Backup                  | Physical backup + WAL archiving            |
| Large historical tables | Partitioning                               |
| Query monitoring        | `pg_stat_statements`                       |
| Access control          | PostgreSQL RLS + application authorization |

### Important architectural decisions

**Decision 1: Why PostgreSQL instead of MongoDB?**

The platform has relational entities, transactional requirements and complex access-control relationships. PostgreSQL also supports JSONB and vector search.

**Decision 2: Why S3 instead of storing documents as database BLOBs?**

Object storage is generally more suitable for large files, independent file lifecycle management and scalable storage.

**Decision 3: Why PgBouncer?**

The application may have many concurrent connections across multiple instances. PgBouncer helps manage database connection pressure.

**Decision 4: Why read replicas?**

To distribute read-heavy workloads without putting all read traffic on the primary.

**Decision 5: Why partitioning?**

Large historical document and audit tables can benefit from partition pruning and easier maintenance.

**Decision 6: Why not immediately introduce sharding?**

Because PostgreSQL optimization, partitioning and read replicas may meet the workload requirements with much lower operational complexity.

This is the kind of reasoning you should demonstrate in your interviews.

---

## 11. Practical assignments

I want you to complete three assignments.

The first two assignments are runnable from this article. Start PostgreSQL
with the pgvector extension once:

```bash
docker run --rm --name day4-pg -e POSTGRES_PASSWORD=postgres -p 5432:5432 -d pgvector/pgvector:pg16
```

Wait until `pg_isready` reports ready:

```bash
docker exec day4-pg pg_isready -U postgres
```

Set the connection string used by the commands below:

```bash
export DATABASE_URL="postgresql://postgres:postgres@localhost:5432/postgres"
```

Stop and remove the container when you are finished:

```bash
docker rm -f day4-pg
```

### Assignment 1 — PostgreSQL performance lab

Create a table with at least 1 million records.

You can use generated test data.

```sql
CREATE TABLE users (
    user_id BIGSERIAL PRIMARY KEY,
    name TEXT,
    email TEXT,
    city TEXT,
    created_at TIMESTAMP DEFAULT NOW()
);
```

Populate it with generated records.

Then perform these experiments:

1. Query without an index.
2. Examine the execution plan.
3. Add a B-tree index.
4. Run the same query.
5. Compare execution plans.
6. Create a composite index.
7. Test a partial index.
8. Compare write performance with and without indexes.

Use:

```sql
EXPLAIN (ANALYZE, BUFFERS)
SELECT *
FROM users
WHERE city = 'Delhi';
```

**Deliverable:** A short performance report containing execution plans and observations.


#### Full script — `01_performance_lab.sql`

Save this as `01_performance_lab.sql`, then run it against the Docker
PostgreSQL instance:

```bash
psql "$DATABASE_URL" -f 01_performance_lab.sql
```

<details>
<summary><code>01_performance_lab.sql</code> — full script</summary>

```sql
\timing on

DROP TABLE IF EXISTS users;
CREATE TABLE users (
    user_id BIGSERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    city TEXT NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

\echo '== Creating 1,000,000 rows =='
INSERT INTO users (name, email, city, created_at)
SELECT
    'User ' || g,
    'user' || g || '@example.com',
    (ARRAY['Delhi', 'Mumbai', 'Bengaluru', 'Pune', 'Chennai'])[1 + (g % 5)],
    NOW() - ((g % 365) || ' days')::interval
FROM generate_series(1, 1_000_000) AS g;
ANALYZE users;

\echo '== 1. Sequential scan without a secondary index =='
EXPLAIN (ANALYZE, BUFFERS)
SELECT *
FROM users
WHERE city = 'Delhi';

\echo '== 2. B-tree index on city =='
CREATE INDEX idx_users_city ON users (city);
ANALYZE users;
EXPLAIN (ANALYZE, BUFFERS)
SELECT *
FROM users
WHERE city = 'Delhi';

\echo '== 3. Composite index on (city, created_at) =='
DROP INDEX IF EXISTS idx_users_city;
CREATE INDEX idx_users_city_created_at ON users (city, created_at);
ANALYZE users;
EXPLAIN (ANALYZE, BUFFERS)
SELECT user_id, email
FROM users
WHERE city = 'Delhi'
ORDER BY created_at DESC
LIMIT 20;

\echo '== 4. Partial index for Delhi queries =='
DROP INDEX IF EXISTS idx_users_city_created_at;
CREATE INDEX idx_users_delhi ON users (created_at)
WHERE city = 'Delhi';
ANALYZE users;
EXPLAIN (ANALYZE, BUFFERS)
SELECT user_id, email
FROM users
WHERE city = 'Delhi'
ORDER BY created_at DESC
LIMIT 20;

\echo '== 5. Write cost with and without a secondary index =='
DROP INDEX IF EXISTS idx_users_delhi;
\timing on
INSERT INTO users (name, email, city, created_at)
SELECT
    'NoIndex ' || g,
    'noindex' || g || '@example.com',
    'Delhi',
    NOW()
FROM generate_series(1, 100_000) AS g;

CREATE INDEX idx_users_city ON users (city);
INSERT INTO users (name, email, city, created_at)
SELECT
    'Indexed ' || g,
    'indexed' || g || '@example.com',
    'Delhi',
    NOW()
FROM generate_series(1, 100_000) AS g;
```

</details>

The script creates one million rows, records plans without an index, adds a
B-tree, composite and partial index, and compares 100,000-row inserts with and
without a secondary index. On a typical laptop the unindexed insert is roughly
twice as fast as the indexed insert; the exact timings depend on the machine.

### Assignment 2 — Database concurrency lab

Create a bank account table.

```sql
CREATE TABLE accounts (
    account_id INT PRIMARY KEY,
    balance NUMERIC(12, 2)
);
```

Insert two accounts.

Open two different PostgreSQL sessions.

Experiment with:

1. Concurrent updates.
2. Row-level locks.
3. `SELECT FOR UPDATE`.
4. Deadlocks.
5. Transaction rollback.
6. Isolation levels.

**Deliverable:** Explain how PostgreSQL prevents inconsistent updates and what happens when transactions conflict.


#### Full script — `02_concurrency_lab.py`

Add the driver and save this as `02_concurrency_lab.py`:

```bash
uv add "psycopg[binary]"
uv run python 02_concurrency_lab.py
```

<details>
<summary><code>02_concurrency_lab.py</code> — full script</summary>

```python
from __future__ import annotations

import os
import threading
import time

import psycopg

DATABASE_URL = os.environ.get(
    "DATABASE_URL", "postgresql://postgres:postgres@localhost:5432/postgres"
)


def connect() -> psycopg.Connection:
    return psycopg.connect(DATABASE_URL, autocommit=False)


def reset_accounts() -> None:
    with connect() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS accounts (
                account_id INT PRIMARY KEY,
                balance NUMERIC(12, 2) NOT NULL
            )
            """
        )
        conn.execute("TRUNCATE accounts")
        conn.execute(
            "INSERT INTO accounts (account_id, balance) VALUES (1, 1000), (2, 1000)"
        )
        conn.commit()


def balance(account_id: int) -> str:
    with connect() as conn:
        value = conn.execute(
            "SELECT balance FROM accounts WHERE account_id = %s", (account_id,)
        ).fetchone()
        assert value is not None
        return str(value[0])


def lost_update_without_lock() -> None:
    reset_accounts()
    first, second = connect(), connect()
    try:
        first_balance = first.execute(
            "SELECT balance FROM accounts WHERE account_id = 1"
        ).fetchone()[0]
        second_balance = second.execute(
            "SELECT balance FROM accounts WHERE account_id = 1"
        ).fetchone()[0]

        first.execute(
            "UPDATE accounts SET balance = %s WHERE account_id = 1",
            (first_balance - 100,),
        )
        first.commit()
        second.execute(
            "UPDATE accounts SET balance = %s WHERE account_id = 1",
            (second_balance - 100,),
        )
        second.commit()

        print("== 1. Concurrent update without SELECT FOR UPDATE ==")
        print(f"  two transactions read {first_balance} and {second_balance}")
        print(f"  both subtract 100; final balance: {balance(1)} (expected 800)")
    finally:
        first.close()
        second.close()


def serialized_with_for_update() -> None:
    reset_accounts()
    first, second = connect(), connect()
    print("\n== 2. SELECT FOR UPDATE serializes the two transactions ==")
    result: dict[str, object] = {}

    def second_transaction() -> None:
        started = time.monotonic()
        row = second.execute(
            "SELECT balance FROM accounts WHERE account_id = 1 FOR UPDATE"
        ).fetchone()
        assert row is not None
        waited = time.monotonic() - started
        second.execute(
            "UPDATE accounts SET balance = %s WHERE account_id = 1",
            (row[0] - 100,),
        )
        second.commit()
        result["waited"] = waited

    try:
        row = first.execute(
            "SELECT balance FROM accounts WHERE account_id = 1 FOR UPDATE"
        ).fetchone()
        assert row is not None
        first.execute(
            "UPDATE accounts SET balance = %s WHERE account_id = 1",
            (row[0] - 100,),
        )

        worker = threading.Thread(target=second_transaction)
        worker.start()
        time.sleep(0.5)
        print(f"  second transaction is waiting for the row lock: {worker.is_alive()}")
        first.commit()
        worker.join()
        print(f"  second transaction waited {result['waited']:.2f}s")
        print(f"  both subtract 100; final balance: {balance(1)} (expected 800)")
    finally:
        first.close()
        second.close()


def deadlock_demo() -> None:
    reset_accounts()
    print("\n== 3. A deadlock is detected and one transaction is rolled back ==")
    barriers = threading.Barrier(2)
    errors: list[str] = []

    def transfer(conn: psycopg.Connection, from_id: int, to_id: int) -> None:
        try:
            conn.execute(
                "SELECT balance FROM accounts WHERE account_id = %s FOR UPDATE",
                (from_id,),
            )
            barriers.wait()
            conn.execute(
                "SELECT balance FROM accounts WHERE account_id = %s FOR UPDATE",
                (to_id,),
            )
            conn.commit()
        except psycopg.errors.DeadlockDetected as error:
            conn.rollback()
            errors.append(type(error).__name__)
        finally:
            conn.close()

    first, second = connect(), connect()
    threads = [
        threading.Thread(target=transfer, args=(first, 1, 2)),
        threading.Thread(target=transfer, args=(second, 2, 1)),
    ]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    print(f"  deadlock errors caught: {errors or ['none']}")
    print("  one transaction rolled back; the other committed")


def rollback_demo() -> None:
    reset_accounts()
    with connect() as conn:
        try:
            conn.execute(
                "UPDATE accounts SET balance = balance - 100 WHERE account_id = 1"
            )
            raise RuntimeError("simulated application error after the update")
        except RuntimeError:
            conn.rollback()
    print("\n== 4. Explicit rollback leaves the balance unchanged ==")
    print(f"  account 1 balance after rollback: {balance(1)} (expected 1000)")


if __name__ == "__main__":
    print("Connected to", DATABASE_URL.rsplit("/", 1)[0] + "/...")
    lost_update_without_lock()
    serialized_with_for_update()
    deadlock_demo()
    rollback_demo()
```

</details>

The runnable script demonstrates four outcomes from the assignment:

```text
== 1. Concurrent update without SELECT FOR UPDATE ==
  two transactions read 1000.00 and 1000.00
  both subtract 100; final balance: 900.00 (expected 800)

== 2. SELECT FOR UPDATE serializes the two transactions ==
  second transaction is waiting for the row lock: True
  second transaction waited 0.57s
  both subtract 100; final balance: 800.00 (expected 800)

== 3. A deadlock is detected and one transaction is rolled back ==
  deadlock errors caught: ['DeadlockDetected']
  one transaction rolled back; the other committed

== 4. Explicit rollback leaves the balance unchanged ==
  account 1 balance after rollback: 1000.00 (expected 1000)
```

### Assignment 3 — Design an AI database architecture

Design the database layer for a multi-tenant RAG platform.

Include:

- Users.
- Tenants.
- Documents.
- Document chunks.
- Embeddings.
- Conversations.
- Messages.
- Audit logs.

Think about:

- Table relationships.
- Primary and foreign keys.
- Indexes.
- Tenant isolation.
- Vector search.
- Partitioning.
- Backups.
- Replication.

**Deliverable:** An ER diagram and SQL schema.

---

## 12. Senior-level database interview questions

These are the questions I would prioritise for your ₹40 LPA target.

### PostgreSQL internals

1. Explain PostgreSQL architecture.
2. What happens internally when a SQL query executes?
3. What is the difference between sequential scan and index scan?
4. Explain MVCC.
5. Why does PostgreSQL need VACUUM?
6. What are dead tuples?
7. What is the difference between VACUUM and VACUUM FULL?
8. What is WAL?

### Indexing

9. Explain B-tree and GIN indexes.
10. When would you use GiST?
11. What is a BRIN index?
12. What is a composite index?
13. How does column ordering affect composite indexes?
14. What is a partial index?
15. What is an index-only scan?
16. Why can too many indexes hurt performance?

### Transactions

17. Explain ACID.
18. Explain PostgreSQL isolation levels.
19. What is a dirty read?
20. What is a phantom read?
21. How does PostgreSQL handle concurrent transactions?
22. What causes deadlocks?
23. How would you troubleshoot a deadlock?

### Scaling and high availability

24. Explain connection pooling.
25. PgBouncer vs SQLAlchemy connection pooling?
26. Explain primary-replica replication.
27. Synchronous vs asynchronous replication?
28. What is replication lag?
29. Replication vs backup?
30. Explain RPO and RTO.
31. Partitioning vs sharding?
32. When would you introduce database sharding?

### AI database architecture

33. How does pgvector work?
34. HNSW vs IVFFlat?
35. How would you design multi-tenant vector search?
36. How would you optimize vector search latency?
37. PostgreSQL with pgvector vs dedicated vector database?
38. How would you ensure document-level authorization in RAG?

---

## 13. Your Day 4 timetable

| Time        | Subject                      |
| ----------- | ---------------------------- |
| 7:00–8:30   | PostgreSQL internals         |
| 8:30–10:00  | Indexing                     |
| 10:00–12:00 | MVCC, transactions and locks |
| 12:00–1:00  | Revision                     |
| 2:00–3:00   | Connection pooling           |
| 3:00–4:00   | Replication and HA           |
| 4:00–5:00   | Partitioning and sharding    |
| 5:00–6:00   | Performance optimization     |
| 6:30–7:30   | pgvector                     |
| 8:00–8:30   | Interview practice           |

---

## 14. Learning resources

I recommend these official resources:

| Subject              | Resource                                                                                                     |
| -------------------- | ------------------------------------------------------------------------------------------------------------ |
| PostgreSQL internals | [PostgreSQL internals](https://www.postgresql.org/docs/current/internals.html?utm_source=chatgpt.com)        |
| Indexes              | [PostgreSQL indexing](https://www.postgresql.org/docs/current/indexes.html?utm_source=chatgpt.com)           |
| Transactions         | [Transaction isolation](https://www.postgresql.org/docs/current/transaction-iso.html?utm_source=chatgpt.com) |
| Performance          | [Performance tips](https://www.postgresql.org/docs/current/performance-tips.html?utm_source=chatgpt.com)     |
| Replication          | [High availability](https://www.postgresql.org/docs/current/high-availability.html?utm_source=chatgpt.com)   |
| PgBouncer            | [PgBouncer documentation](https://www.pgbouncer.org/config.html?utm_source=chatgpt.com)                      |
| pgvector             | [pgvector documentation](https://github.com/pgvector/pgvector?utm_source=chatgpt.com)                        |
| MongoDB              | [MongoDB documentation](https://www.mongodb.com/docs/?utm_source=chatgpt.com)                                |

### Reading cited in the original Day 4 notes

- [PostgreSQL을 소개합니다](https://kimdubi.github.io/postgresql/pg_intro2/?utm_source=chatgpt.com) - PostgreSQL architecture.
- [COMP 163 - Database Management Systems](https://se4cps.github.io/lab/comp-163/?utm_source=chatgpt.com) - sequential and index scans.
- [Demystifying PostgreSQL MVCC](https://medium.com/%40ngukerian/demystifying-postgresql-mvcc-f42fbfa9b227?utm_source=chatgpt.com) - MVCC.
- [Why Database Deadlocks Happen — And How Databases Recover from Them](https://medium.com/%40gurucoding528/why-database-deadlocks-happen-and-how-databases-recover-from-them-e8106ec5fe74?utm_source=chatgpt.com) - deadlocks.
- [Understanding Connection Pooling in PostgreSQL (In the Simplest Way Possible)](https://dev.to/raj_247/understanding-connection-pooling-in-postgresql-in-the-simplest-way-possible-o5m?utm_source=chatgpt.com) - connection pooling.
- [Open sourcing our fork of PgBouncer](https://blog.cloudflare.com/open-sourcing-our-fork-of-pgbouncer/?utm_source=chatgpt.com) - PgBouncer.
- [PostgreSQL Streaming Replication - a Deep Dive](https://severalnines.com/blog/postgresql-streaming-replication-deep-dive?utm_source=chatgpt.com) - streaming replication.
- [RDS PostgreSQL Performance Optimization Through Shared_Buffers Parameter Tuning](https://medium.com/%40raymondafuye/rds-postgresql-performance-optimization-through-shared-buffers-parameter-tuning-bed8dd257f95?utm_source=chatgpt.com) - failover and tuning.
- [PostgreSQL Tutorial: Maintaining and Tuning Large Tables](https://www.rockdata.net/tutorial/tune-large-tables/?utm_source=chatgpt.com) - partitioning large tables.
- [System Design Concepts](https://newsletter.systemdesign.one/p/system-design-concepts?utm_source=chatgpt.com) - sharding.
- [PostgreSQL as an AI Database, Vector Search, RAG, and What Actually Works in Production](https://medium.com/%40support_41628/postgresql-as-an-ai-database-vector-search-rag-and-what-actually-works-in-production-a73e04054aa7?utm_source=chatgpt.com) - pgvector.
- [Deploy PgBouncer using Charmhub](https://charmhub.io/pgbouncer?utm_source=chatgpt.com) - the case study architecture.
- [The Only System Design Interview Framework You Need in 2026](https://medium.com/system-design-mastery-series/the-only-system-design-interview-framework-you-need-in-2026-931639038930?utm_source=chatgpt.com) - Day 5 preview.

On this site:

- [Day 2: System Design Fundamentals](/system-design/03-system-design-fundamentals/#8-database-bottlenecks) - connection pooling, replicas, partitioning versus sharding and capacity planning.
- [Day 3: Distributed Systems & Event-Driven Architecture](/system-design/08-distributed-systems-event-driven-architecture/) - the previous lesson and the transactional outbox / idempotency context around the database.
- [Day 1: Solution Architecture Fundamentals](/system-design/01-solution-architecture-fundamentals/) - pgvector sizing and architecture decisions.

---

## 15. Completion tracker

**Day 4 knowledge tracker: 0/20**

- [ ] PostgreSQL architecture and query lifecycle
- [ ] Query planner and `EXPLAIN ANALYZE`
- [ ] Sequential scan vs index scan
- [ ] B-tree and Hash indexes
- [ ] GIN, GiST and BRIN indexes
- [ ] Composite, partial and covering indexes
- [ ] MVCC and VACUUM
- [ ] ACID and isolation levels
- [ ] Locks and deadlocks
- [ ] Connection pooling and PgBouncer
- [ ] Physical replication and WAL
- [ ] Synchronous vs asynchronous replication
- [ ] Read replicas and replication lag
- [ ] Backup, PITR, RPO and RTO
- [ ] Range, List and Hash partitioning
- [ ] Database sharding
- [ ] Query optimization and N+1
- [ ] PostgreSQL vs MySQL vs MongoDB
- [ ] pgvector, HNSW and IVFFlat
- [ ] Multi-tenant vector search

---

## 16. Your Day 4 interview challenge

Let's finish with a realistic senior Solution Architect scenario.

**Senior architect challenge — Difficulty: Advanced**

**Scenario:**

You're responsible for a PostgreSQL database powering an enterprise SaaS application.

Current situation:

- 50 million document records.
- 500 concurrent application connections.
- 90% read traffic and 10% write traffic.
- Database CPU utilization is consistently above 90%.
- Some queries take 5–10 seconds.
- Database storage is growing by 200 GB per month.
- The application needs 99.99% availability.

**The CTO asks you to redesign the database architecture.**

Explain your approach:

1. How would you investigate the performance bottleneck?
2. What indexing strategy would you consider?
3. Would you introduce read replicas?
4. How would you handle 500 concurrent connections?
5. Would you introduce partitioning or sharding?
6. How would you design high availability and disaster recovery?
7. How would you ensure that your solution doesn't create unnecessary operational complexity?

---

## 17. Coming up: Day 5

Next module: **End-to-End Solution Architecture**

We'll take everything you've learned in Days 1–4 and apply it to a complete enterprise system.

Topics:

- Requirements-to-architecture translation.
- Architecture diagrams and C4 model.
- Component and deployment architecture.
- Security architecture.
- Reliability and scalability.
- Technology selection.
- Cost estimation.
- Architecture trade-offs.
- Writing a professional solution design document.

**Major deliverable:** A complete enterprise solution architecture document that you can use as an interview portfolio piece.

**My recommendation for today:** Spend the most hands-on time on PostgreSQL indexing, MVCC, connection pooling, replication and pgvector. These are areas where knowing the terminology isn't enough. You should be able to explain what happens internally and demonstrate it with SQL.

And remember: at senior architect level, the best answer isn't always the most complicated database architecture. It's the simplest architecture that reliably satisfies the business requirements.

---

## 18. What to take away

- **Understand what happens inside PostgreSQL.** The planner picks the plan; `EXPLAIN (ANALYZE, BUFFERS)` shows what actually happened.
- **Index for query patterns, not every column.** B-tree is the versatile default; Hash for equality; GIN for composite values; GiST for specialized data; BRIN for large correlated tables.
- **Indexes are a trade-off.** They consume disk, slow writes, need maintenance and add cache pressure.
- **MVCC lets readers and writers coexist.** Dead row versions are cleaned by VACUUM; don't disable autovacuum.
- **Deadlocks are a lock-ordering problem.** PostgreSQL aborts a victim; keep transactions short and retry.
- **Pool connections twice when needed.** SQLAlchemy pools inside the process; PgBouncer pools centrally; transaction pooling has session-state caveats.
- **Replication is not backup.** Define RPO and RTO; test PITR; use replicas for read scaling and be aware of replication lag.
- **Partition before you shard.** Sharding is driven by real limits after indexing, tuning, caching, replicas and partitioning have been considered.
- **Troubleshoot in order.** `pg_stat_statements` → execution plans → indexes → fewer columns → joins over N+1 → keyset pagination → configuration.
- **Choose the database for the workload.** Don't say PostgreSQL is always better than MongoDB or MySQL.
- **pgvector keeps relational metadata and embeddings together** when your scale and performance require it; benchmark HNSW vs IVFFlat rather than picking by popularity, and enforce tenant isolation in the query layer, never in the prompt.

---

**Continue:** [The 20-Day Architecture Sprint](/system-design/00-course-map/) - Day 5, End-to-End Solution Architecture.

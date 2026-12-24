---
title: "Day 3: Distributed Systems & Event-Driven Architecture"
description: Distributed systems and partial failure, synchronous versus asynchronous communication, Kafka, SQS, SNS and RabbitMQ, delivery guarantees, idempotency, retries, dead-letter queues, backpressure, circuit breakers, bulkheads, eventual consistency, Saga and the transactional outbox pattern
date: 2026-12-22
sidebar:
  order: 10
---

# Day 3: Distributed Systems & Event-Driven Architecture

> **Audience:** A Python developer who already knows FastAPI, AWS, Redis, Docker and PostgreSQL and now has to connect them in a distributed production environment. Senior / Solution Architect level, Day 3 of 20.
>
> **Time:** about 8–9 hours.

Part of [the 20-Day Architecture Sprint](/system-design/00-course-map/).

Today we're going to study one of the most important subjects for a Solution Architect, Agentic AI Engineer and Forward Deployed Engineer.

**Distributed systems are the foundation of modern cloud applications, microservices, enterprise platforms and large-scale AI applications.**

You already know Python, FastAPI, AWS, Redis, Docker and PostgreSQL. Today, we're going to connect these technologies and understand how they work together in a distributed production environment.

**By the end of today, you should be able to:** design an event-driven architecture, explain message delivery guarantees, handle failures, and defend your architectural decisions in an interview.

**Today's learning objectives:**

1. Understand distributed systems and their challenges.
2. Understand synchronous versus asynchronous communication in distributed applications.
3. Master message brokers and event-driven architecture.
4. Understand Kafka architecture and internals.
5. Compare Kafka, AWS SQS, SNS and RabbitMQ.
6. Understand message delivery guarantees.
7. Implement idempotent consumers.
8. Understand retries, dead-letter queues and backpressure.
9. Learn circuit breakers and bulkheads.
10. Understand eventual consistency, Saga and transactional outbox patterns.

---

## Table of Contents

1. [Understanding distributed systems](#1-understanding-distributed-systems)
2. [Communication patterns](#2-communication-patterns)
3. [Event-driven architecture](#3-event-driven-architecture)
4. [Message brokers: Kafka, SQS, SNS and RabbitMQ](#4-message-brokers-kafka-sqs-sns-and-rabbitmq)
5. [Message delivery guarantees](#5-message-delivery-guarantees)
6. [Idempotency](#6-idempotency)
7. [Retries and dead-letter queues](#7-retries-and-dead-letter-queues)
8. [Backpressure and load shedding](#8-backpressure-and-load-shedding)
9. [Circuit breaker](#9-circuit-breaker)
10. [Bulkhead](#10-bulkhead)
11. [Eventual consistency](#11-eventual-consistency)
12. [Saga pattern](#12-saga-pattern)
13. [Transactional outbox](#13-transactional-outbox)
14. [Putting everything together](#14-putting-everything-together)
15. [Practical Python implementation](#15-practical-python-implementation)
16. [Interview concepts](#16-interview-concepts)
17. [Assignments](#17-assignments)
18. [Interview questions](#18-interview-questions)
19. [Daily timetable](#19-daily-timetable)
20. [Completion checklist](#20-completion-checklist)
21. [Recommended official learning resources](#21-recommended-official-learning-resources)
22. [What comes on Day 4?](#22-what-comes-on-day-4)
23. [Day 3 interview challenge](#23-day-3-interview-challenge)
24. [What to take away](#24-what-to-take-away)

---

## 1. Understanding distributed systems

### 1.1 What is a distributed system?

A distributed system is a collection of independent computers or processes that communicate over a network and work together to provide a service.

Imagine an enterprise application with the following services:

```mermaid
flowchart TB
    Client["Client"] --> GW["API Gateway"]
    GW --> User["User Service"]
    GW --> Doc["Document Service"]
    GW --> Pay["Payment Service"]
    User --> UserDB[("User DB")]
    Doc --> DocDB[("Document DB")]
    Pay --> PayDB[("Payment DB")]
```

Each service may run:

- On a different machine.
- In a different container.
- In a different Kubernetes pod.
- In a different availability zone.
- Potentially in a different region.

They communicate using HTTP, gRPC or messaging systems.

This gives us several benefits:

- Independent deployment.
- Independent scaling.
- Better separation of responsibilities.
- Technology flexibility.
- Potentially better fault isolation.

But it introduces a new category of problems.

### 1.2 Why distributed systems are difficult

Consider a simple operation:

An employee submits a document-processing request.

The API calls a document service, which calls an OCR service, which calls an embedding service, which writes to a database.

What can go wrong?

| Problem            | Example                                                |
| ------------------ | ------------------------------------------------------ |
| Network failure    | Service A cannot reach Service B                       |
| Latency            | Service B takes 20 seconds to respond                  |
| Partial failure    | OCR succeeds, embedding fails                          |
| Duplicate requests | Client retries an operation                            |
| Message loss       | A poorly configured consumer loses work                |
| Data inconsistency | Two services hold different versions of data           |
| Service overload   | One service receives more requests than it can process |
| Clock differences  | Different servers have different system clocks         |

**Important principle: In distributed systems, you must assume that failures will happen.**

You cannot design an architecture that assumes every network request succeeds.

You need to design for failure.

### 1.3 Partial failure

This is one of the most important concepts.

Imagine:

```text
API Service
    |
    v
Document Service  ---> Success
    |
    v
OCR Service       ---> Success
    |
    v
Embedding Service ---> Failure
```

The first two operations succeeded, but the third failed.

Your application is now in a partially completed state.

What should happen?

Possible approaches:

1. Retry embedding generation.
2. Store processing state.
3. Send the failed operation to a retry queue.
4. Alert operations if the failure persists.
5. Resume from the last successful checkpoint.

This is much better than restarting the entire document-processing workflow.

For long-running AI workflows, this concept becomes particularly important. You can use checkpoints to resume work after failures.

### 1.4 Network calls are not reliable function calls

Consider:

```python
result = user_service.get_user(user_id)
```

This looks like a normal function call.

But if `user_service` is another application, several things can happen:

- The network connection fails.
- The request times out.
- The server receives the request but the response gets lost.
- The server processes the request twice because of a retry.
- The server is overloaded.

This is why distributed calls need:

- Connection timeouts.
- Request timeouts.
- Retry policies.
- Circuit breakers.
- Idempotency.
- Observability.

Don't treat remote calls like local Python function calls.

---

## 2. Communication patterns

There are two major communication approaches in distributed applications.

### 2.1 Synchronous communication

The caller sends a request and waits for the response.

```text
Service A
    |
    | HTTP Request
    v
Service B
    |
    | Process request
    |
    | HTTP Response
    v
Service A
```

Technologies:

- REST APIs.
- gRPC.
- GraphQL.

Example:

```python
import httpx

async def get_user(user_id: int):
    async with httpx.AsyncClient(
        timeout=5.0
    ) as client:
        response = await client.get(
            f"http://user-service/users/{user_id}"
        )
        response.raise_for_status()
        return response.json()
```

Advantages:

- Simple request-response model.
- Immediate result.
- Easy to understand and debug initially.

Disadvantages:

- Caller depends on the availability of the called service.
- Latency accumulates across service calls.
- Failures can propagate.
- Long-running operations are problematic.

#### Example: Latency accumulation

Suppose Service A calls three services sequentially:

| Service          | Latency |
| ---------------- | ------- |
| User Service     | 100 ms  |
| Document Service | 200 ms  |
| Search Service   | 300 ms  |

Total latency:

$$ 100 + 200 + 300 = 600\text{ ms} $$

If each service experiences additional network delay, overall latency increases.

This is called a dependency chain.

### 2.2 Asynchronous communication

In asynchronous communication, the producer sends a message to a broker or queue and doesn't need to wait for the consumer to finish processing it.

```mermaid
flowchart TB
    Producer["Producer"] -->|"Publish message"| Broker["Message Broker"]
    Broker -->|"Deliver message"| Consumer["Consumer"]
```

Example:

A document upload API publishes an event:

```json
{
  "event_id": "evt-101",
  "event_type": "DocumentUploaded",
  "document_id": 123,
  "tenant_id": 10
}
```

The OCR worker processes it later.

Advantages:

- Reduced coupling.
- Better workload buffering.
- Independent scaling.
- Better support for long-running processing.
- Producers and consumers can operate independently.

Disadvantages:

- More complicated error handling.
- Eventual consistency.
- Duplicate messages are possible.
- Harder end-to-end debugging.
- Requires monitoring queues and consumers.

### 2.3 Synchronous vs asynchronous

| Dimension        | Synchronous               | Asynchronous                |
| ---------------- | ------------------------- | --------------------------- |
| Communication    | Request-response          | Message-based               |
| Caller waits     | Yes                       | Usually no                  |
| Coupling         | Higher temporal coupling  | Lower temporal coupling     |
| Latency          | Immediate result possible | Delayed processing possible |
| Failure handling | Often immediate           | Often retry-based           |
| Best use         | User queries              | Background processing       |

**Architectural rule:** Use synchronous communication when the caller needs an immediate answer. Use asynchronous communication when work can be processed independently.

Don't make everything asynchronous. It adds complexity unnecessarily.

---

## 3. Event-driven architecture

This is one of today's most important topics.

### 3.1 What is Event-Driven Architecture?

Event-driven architecture (EDA) is a software architecture in which components communicate by publishing and consuming events.

An event represents something that has already happened.

Examples:

- UserRegistered.
- DocumentUploaded.
- PaymentCompleted.
- OrderPlaced.
- InvoiceGenerated.

Notice the naming convention: these are generally past-tense business facts.

An event is different from a command.

| Event              | Command                 |
| ------------------ | ----------------------- |
| Something happened | Something should happen |
| Past tense         | Action-oriented         |
| Usually a fact     | Expresses intent        |
| DocumentUploaded   | ProcessDocument         |

This distinction matters.

### 3.2 Basic EDA architecture

```mermaid
flowchart TB
    Doc["Document Service"] -->|"DocumentUploaded"| Broker["Event Broker"]
    Broker --> OCR["OCR Service"]
    Broker --> Embed["Embedding Service"]
    Broker --> Notify["Notification Service"]
```

When the document service publishes `DocumentUploaded`, multiple independent consumers can react to it.

The document service doesn't need to know the internal implementation of each consumer.

This is called loose coupling.

### 3.3 Event-driven workflow example

Let's build a document-processing workflow.

Step 1: User uploads a document.

Step 2: Document service stores the original file in object storage.

Step 3: Document service publishes `DocumentUploaded`.

Step 4: OCR service extracts text.

Step 5: OCR service publishes `TextExtracted`.

Step 6: Embedding service generates embeddings.

Step 7: Embedding service publishes `EmbeddingGenerated`.

Step 8: Indexing service stores searchable content.

Step 9: Notification service informs the user.

#### Why is this architecture useful?

Imagine OCR takes 40 seconds and embedding generation takes another 20 seconds.

With synchronous processing, the API could remain occupied for a long time.

With asynchronous processing:

- API responds quickly.
- Workers process documents independently.
- Failed stages can be retried.
- Different stages can scale independently.

### 3.4 Event choreography vs orchestration

This is a common senior-level interview topic.

#### Choreography

Each service reacts to events and publishes new events.

There is no central controller.

```mermaid
flowchart TB
    Doc["Document Service"] -->|"DocumentUploaded"| OCR["OCR Service"]
    OCR -->|"TextExtracted"| Embed["Embedding Service"]
    Embed -->|"EmbeddingGenerated"| Index["Indexing Service"]
```

Advantages:

- Loose coupling.
- No central coordinator.
- Easy to add independent event subscribers.

Disadvantages:

- Complex workflows become difficult to understand.
- Business process visibility can be poor.
- Debugging cross-service flows is harder.

#### Orchestration

A central orchestrator controls the workflow.

```mermaid
flowchart TB
    Orch["Workflow Orchestrator"] --> OCR["OCR Service"]
    Orch --> Embed["Embedding Service"]
    OCR --> Index["Indexing Service"]
    Embed --> Index
```

Advantages:

- Central workflow visibility.
- Easier to manage complex business processes.
- Explicit failure and retry handling.

Disadvantages:

- Orchestrator can become complex.
- Tighter dependency on the workflow coordinator.

#### When to choose which?

For a simple workflow with independent reactions, choreography may work well.

For a complex workflow involving conditional execution, compensation, approvals and retries, orchestration is often easier to manage.

This distinction is particularly relevant when designing LangGraph-based agent workflows.

---

## 4. Message brokers: Kafka, SQS, SNS and RabbitMQ

Now let's understand the infrastructure that makes asynchronous communication possible.

A message broker acts as an intermediary between producers and consumers.

It receives messages, stores or routes them, and makes them available to consumers.

There are several popular technologies, but they solve somewhat different problems.

### 4.1 Apache Kafka

Kafka is a distributed event streaming platform designed to handle high-volume, durable, ordered event streams.

#### Kafka architecture

Understand these components carefully.

**1. Producer**

An application that publishes messages to Kafka.

Example: Document Service publishes `DocumentUploaded`.

**2. Broker**

A Kafka server that stores and serves messages.

A Kafka cluster normally consists of multiple brokers.

**3. Topic**

A logical category or stream of events.

Examples:

```text
document-uploaded
document-processed
payment-completed
user-registered
```

**4. Partition**

A topic is divided into partitions to enable parallelism and scalability.

For example:

```text
Topic: document-uploaded

Partition 0: Event 1, Event 4, Event 7
Partition 1: Event 2, Event 5, Event 8
Partition 2: Event 3, Event 6, Event 9
```

Each partition is an ordered, append-only log.

Kafka guarantees ordering within a partition, not across all partitions of a topic.

**5. Consumer**

An application that reads messages from Kafka.

**6. Consumer Group**

A group of consumers that collaboratively process a topic.

For example:

```text
Topic: documents

Partition 0 ---> Consumer 1
Partition 1 ---> Consumer 2
Partition 2 ---> Consumer 3
```

Within one consumer group, a partition is assigned to only one consumer at a time.

If you have three partitions and five consumers, at most three consumers can actively consume those partitions in parallel.

#### Why are partitions important?

They provide:

- Parallel processing.
- Horizontal scalability.
- Distributed storage.
- Consumer throughput.

But partitioning also introduces design decisions.

You need to select an appropriate partition key.

For example:

```text
key = tenant_id
```

This ensures that events for a particular tenant are routed to the same partition, generally preserving their relative order.

However, a very large tenant may create a hot partition.

Therefore, partition-key selection is an important architecture decision.

### 4.2 Kafka offsets

Every message in a partition has an offset.

Example:

```text
Partition 0

Offset 0 -> DocumentUploaded
Offset 1 -> DocumentUploaded
Offset 2 -> DocumentDeleted
Offset 3 -> DocumentUpdated
```

A consumer tracks its position in the partition using offsets.

After processing messages, the consumer commits offsets.

Why is this important?

Imagine a consumer processes a message but crashes before committing its offset.

After restarting, it may process the same message again.

This is one reason consumers must be designed to handle duplicates.

### 4.3 Kafka replication

Kafka can replicate partitions across multiple brokers.

For example:

```text
Partition 0

Broker 1: Leader
Broker 2: Follower
Broker 3: Follower
```

The leader handles reads and writes for that partition, while followers replicate its data.

If the leader fails, an eligible in-sync replica can become the new leader.

Important terms:

- Replication factor.
- Leader replica.
- Follower replica.
- ISR (In-Sync Replicas).
- Acknowledgement settings (`acks`).

For example, `acks=all` means the producer waits for acknowledgement from the current in-sync replica set according to Kafka's replication rules.

For durability, replication factor, `min.insync.replicas` and producer acknowledgement settings should be considered together.

The deep dive on [Kafka delivery guarantees](/system-design/09-kafka-acks-and-delivery-guarantees/) works through the three-broker acknowledgement settings, ISR, and how one event topic fans out to multiple independent consumer groups.

#### Kafka delivery and retention

Kafka retains messages according to configured retention policies, even after consumers have read them.

This is different from a traditional queue where successful processing commonly removes or acknowledges a message.

Because Kafka retains event history, consumers can often replay events by resetting offsets.

This is useful for:

- Rebuilding search indexes.
- Reprocessing events.
- Creating new analytics consumers.
- Recovering from certain processing errors.

### 4.4 Kafka implementation using Python

You can use `confluent-kafka` for Python.

Install:

```bash
uv add confluent-kafka
```

Producer:

```python
import json
from confluent_kafka import Producer

producer = Producer({
    "bootstrap.servers": "localhost:9092"
})

def delivery_report(error, message):
    if error:
        print(f"Delivery failed: {error}")
    else:
        print(
            f"Delivered to {message.topic()} "
            f"partition {message.partition()}"
        )

event = {
    "event_id": "evt-101",
    "event_type": "DocumentUploaded",
    "document_id": 123
}

producer.produce(
    topic="document-events",
    key="123",
    value=json.dumps(event),
    callback=delivery_report
)

producer.flush()
```

Consumer:

```python
import json
from confluent_kafka import Consumer

consumer = Consumer({
    "bootstrap.servers": "localhost:9092",
    "group.id": "document-processors",
    "auto.offset.reset": "earliest",
    "enable.auto.commit": False
})

consumer.subscribe(["document-events"])

try:
    while True:
        message = consumer.poll(1.0)
        if message is None:
            continue
        if message.error():
            print(message.error())
            continue

        event = json.loads(message.value())
        print("Received:", event)

        # Process event successfully here.

        consumer.commit(
            message=message,
            asynchronous=False
        )
```

For production, add bounded retries, exception handling, schema validation, graceful shutdown, monitoring and a failure-handling strategy. Don't commit offsets before successful processing unless your design deliberately supports that behaviour.

### 4.5 Amazon SQS

SQS is a fully managed message queuing service.

You don't need to operate Kafka brokers yourself.

Architecture:

```mermaid
flowchart TB
    API["Document API"] -->|"Send message"| SQS[("AWS SQS")]
    SQS -->|"Receive message"| Worker["Worker Service"]
    Worker --> Process["Process Document"]
```

#### Important SQS concepts

**1. Queue**

Stores messages until consumers process and delete them.

**2. Visibility Timeout**

When a consumer receives a message, the message becomes temporarily invisible to other consumers.

Suppose:

- Visibility timeout = 60 seconds.
- Worker receives message.
- Worker starts processing.

Other consumers won't normally receive that message during the visibility period.

If the worker successfully processes it, it deletes the message.

If the worker crashes and doesn't delete it, the message can become available again after the visibility timeout.

**3. Dead-Letter Queue**

Messages that repeatedly fail can be moved to a separate queue after the configured receive-count threshold.

**4. Long Polling**

Instead of repeatedly asking whether messages exist, the consumer can wait for messages for a configured period.

This reduces unnecessary API requests.

#### Standard vs FIFO queues

| Feature    | Standard                  | FIFO                                       |
| ---------- | ------------------------- | ------------------------------------------ |
| Throughput | High, virtually unlimited | Higher than older FIFO limits, but bounded |
| Ordering   | Best effort               | Ordered within message group               |
| Duplicates | Possible                  | Deduplication supported                    |
| Main use   | General workloads         | Ordered processing and deduplication needs |

FIFO queues can provide deduplication within their supported deduplication scope and time window, but application-level idempotency is still important.

### 4.6 Amazon SNS

SNS is a publish-subscribe messaging service.

One publisher can send a message to multiple subscribers.

Example:

```mermaid
flowchart TB
    Doc["Document Service"] --> Topic["SNS Topic"]
    Topic --> Q1[("SQS 1")] --> OCR["OCR"]
    Topic --> Q2[("SQS 2")] --> Analytics["Analytics"]
    Topic --> Q3[("SQS 3")] --> Notification["Notification"]
```

When a document event is published:

- OCR receives the message.
- Analytics receives the message.
- Notification receives the message.

Each subscriber can process it independently.

This is called the fan-out pattern.

SNS supports multiple subscription types, including SQS, Lambda, HTTP/S and other AWS-supported endpoints.

### 4.7 RabbitMQ

RabbitMQ is a message broker that supports multiple messaging protocols and flexible routing.

Important components:

- Producer.
- Exchange.
- Binding.
- Routing key.
- Queue.
- Consumer.

#### How RabbitMQ routing works

The producer sends a message to an exchange.

The exchange decides which queues should receive the message.

For example:

```mermaid
flowchart TB
    Producer["Producer"] --> Exchange["Exchange"]
    Exchange -->|"routing key: document.uploaded"| OCRQ["OCR Queue"]
    Exchange -->|"routing key: document.deleted"| CleanupQ["Cleanup Queue"]
```

Types of exchanges:

| Exchange | Behaviour                       |
| -------- | ------------------------------- |
| Direct   | Exact routing-key match         |
| Fanout   | Broadcast to bound queues       |
| Topic    | Pattern-based routing           |
| Headers  | Routes based on message headers |

RabbitMQ is particularly useful for task queues and flexible message routing.

### 4.8 Kafka vs SQS vs SNS vs RabbitMQ

This is an important interview comparison.

| Feature           | Kafka                  | SQS                        | SNS                                       | RabbitMQ                           |
| ----------------- | ---------------------- | -------------------------- | ----------------------------------------- | ---------------------------------- |
| Primary model     | Event streaming        | Message queue              | Pub/sub                                   | Message broker                     |
| Message retention | Configurable retention | Until deletion/expiry      | Delivery to subscribers                   | Queue-based                        |
| Replay            | Native offset-based    | Not general-purpose replay | Not general-purpose replay                | Not typical                        |
| Ordering          | Per partition          | FIFO queue support         | Depends on subscription and configuration | Depends on queue and configuration |
| Scaling           | Distributed partitions | Managed scaling            | Managed fan-out                           | Cluster-based                      |
| Operations        | More involved          | AWS managed                | AWS managed                               | Self-managed or managed            |
| Typical use       | Event streams          | Background jobs            | Event distribution                        | Complex routing                    |

#### How should you choose?

**Choose Kafka when:**

- You need high-throughput event streaming.
- You need event replay.
- Multiple consumer groups need independent access to event history.
- You need stream processing.

**Choose SQS when:**

- You need a managed task queue.
- You want background workers.
- You want simpler AWS-native operations.
- You need retry and DLQ capabilities.

**Choose SNS when:**

- You want to distribute events to multiple subscribers.
- You need a straightforward fan-out mechanism.

**Choose RabbitMQ when:**

- You need flexible routing.
- You need traditional message broker capabilities.
- You have complex queue-based workflows.

**Senior architect insight:** Don't introduce Kafka just because your application uses microservices. For many business applications, SQS and SNS provide a simpler and more cost-effective solution.

---

## 5. Message delivery guarantees

Now we reach one of the most important topics in distributed systems.

Imagine your payment service publishes an event:

```json
{
  "event_id": "evt-1001",
  "event_type": "PaymentCompleted",
  "payment_id": 5001,
  "amount": 5000
}
```

The consumer receives this event and updates the order.

But what if something fails?

Understanding message delivery guarantees helps us reason about these situations.

### 5.1 At-most-once delivery

A message is delivered zero or one time.

It may be lost, but it won't be intentionally redelivered.

Example:

```text
Producer
   |
   v
Message Broker
   |
   v
Consumer
   |
Process message
   |
Commit offset
```

If the consumer commits before processing and then crashes, the message might never be processed.

**Use case:** Some low-value telemetry or data where occasional loss is acceptable.

### 5.2 At-least-once delivery

A message is delivered one or more times.

Duplicates are possible.

Example:

```text
Consumer receives message
          |
          v
     Process message
          |
          v
         Crash
          |
          v
  Message becomes available
          |
          v
  Consumer processes again
```

This is common in distributed messaging systems.

The solution is idempotent processing.

### 5.3 Exactly-once processing

This is often misunderstood.

There is an important difference between:

- Exactly-once message delivery.
- Exactly-once processing effects.

In distributed systems, guaranteeing exactly-once effects across independent services and databases is difficult.

Kafka supports exactly-once processing semantics for specific Kafka transactional workflows, but that doesn't automatically guarantee exactly-once external database updates, emails or payment operations.

For external side effects, you still need careful coordination and idempotency.

#### Example

Suppose you process a payment event.

The consumer updates the order status:

```sql
UPDATE orders
SET status = 'PAID'
WHERE order_id = 5001;
```

Executing the same status update twice might be harmless in this simple case.

But suppose the consumer adds money to an account:

```sql
UPDATE accounts
SET balance = balance + 5000
WHERE account_id = 100;
```

Processing twice would incorrectly add ₹10,000.

This is why idempotency is critical.

---

## 6. Idempotency

### 6.1 What is idempotency?

An operation is idempotent if executing it multiple times produces the same intended effect as executing it once.

Mathematically:

$$ f(f(x)) = f(x) $$

For example:

Setting an order status to `PAID` is generally idempotent.

Adding ₹5,000 to an account balance is not inherently idempotent.

### 6.2 Implementing idempotency

Suppose you receive an event:

```json
{
  "event_id": "evt-1001",
  "event_type": "PaymentCompleted",
  "payment_id": 5001
}
```

You can maintain a processed-event table.

```sql
CREATE TABLE processed_events (
    event_id VARCHAR(100) PRIMARY KEY,
    processed_at TIMESTAMP DEFAULT NOW()
);
```

Your consumer should atomically claim the event and apply the business update in the same database transaction.

```python
async def process_payment_event(
    event: dict
) -> None:
    async with database.transaction():
        inserted = await database.fetchval(
            """
            INSERT INTO processed_events(event_id)
            VALUES ($1)
            ON CONFLICT DO NOTHING
            RETURNING event_id
            """,
            event["event_id"]
        )
        if inserted is None:
            return

        await database.execute(
            """
            UPDATE orders
            SET status = 'PAID'
            WHERE payment_id = $1
            """,
            event["payment_id"]
        )
```

If the transaction fails, both the event record and the business update roll back.

If the transaction succeeds but the consumer crashes before acknowledging the message, the message may be delivered again. The duplicate is detected by the unique event ID.

This provides idempotent business effects within that database transaction.

### Important interview point

Idempotency keys should be:

- Unique and stable.
- Scoped appropriately.
- Persisted for a suitable period.
- Checked atomically with the business operation.

A simple in-memory Python set is not sufficient when you have multiple workers or application instances.

---

## 7. Retries and dead-letter queues

Failures are unavoidable. The important question is how you recover.

### 7.1 Retry mechanisms

Suppose your worker calls an external OCR service.

The OCR service is temporarily unavailable.

Should your worker immediately abandon the task?

No. You can retry.

But retries must be designed carefully.

#### Exponential backoff

The retry delay increases exponentially.

A typical formula:

$$ \text{Delay} = \min(\text{MaxDelay}, \text{BaseDelay} \times 2^n) $$

Where:

- BaseDelay = initial delay.
- n = retry attempt number.
- MaxDelay = maximum allowed delay.

Example:

| Attempt | Delay      |
| ------- | ---------- |
| 1       | 1 second   |
| 2       | 2 seconds  |
| 3       | 4 seconds  |
| 4       | 8 seconds  |
| 5       | 16 seconds |

Add random jitter so that thousands of workers don't retry simultaneously.

#### Python example

```python
import asyncio
import random

async def call_ocr_service():
    base_delay = 1.0
    max_delay = 30.0
    max_retries = 5

    for attempt in range(max_retries):
        try:
            return await ocr_client.process()
        except TemporaryServiceError:
            if attempt == max_retries - 1:
                raise

            delay = min(
                max_delay,
                base_delay * (2 ** attempt)
            )
            delay += random.uniform(0, 0.5)
            await asyncio.sleep(delay)
```

Production code should distinguish transient errors from permanent failures.

Examples:

| Error                   | Retry?                                 |
| ----------------------- | -------------------------------------- |
| Network timeout         | Usually                                |
| HTTP 503                | Usually                                |
| HTTP 429                | Usually, respecting Retry-After        |
| Invalid document format | No                                     |
| Missing required field  | No                                     |
| Authentication failure  | Usually not without fixing credentials |

### 7.2 Dead-Letter Queue (DLQ)

What happens if a message fails five times?

You shouldn't keep retrying forever.

Move it to a Dead-Letter Queue.

```mermaid
flowchart TB
    Q[("Main Queue")] --> Worker["Worker"]
    Worker -->|"Processing fails"| Policy["Retry policy"]
    Policy -->|"Maximum attempts reached"| DLQ[("Dead Letter Queue")]
    DLQ --> Investigate["Investigation / Replay"]
```

A DLQ helps you:

- Isolate problematic messages.
- Investigate failures.
- Avoid infinite retries.
- Replay messages after fixing the issue.

Important: A DLQ is not a substitute for error monitoring. You need alerts when messages enter the DLQ.

### 7.3 Poison messages

A poison message is a message that consistently causes processing failure.

For example:

```json
{
  "document_id": null,
  "tenant_id": "INVALID"
}
```

The worker may fail every time it processes this message.

A good system should:

1. Validate messages.
2. Identify permanent failures.
3. Retry only transient failures.
4. Move persistent failures to DLQ.
5. Record useful diagnostic information.

---

## 8. Backpressure and load shedding

This is a very important senior-level concept.

Imagine:

- Your API publishes 10,000 messages per second.
- Your workers process only 2,000 messages per second.

What happens?

The queue keeps growing.

Eventually:

- Processing latency increases.
- Memory or storage usage grows.
- Users wait longer.
- Costs increase.

This is a backpressure problem.

### 8.1 What is backpressure?

Backpressure is a mechanism that prevents a faster producer from overwhelming a slower consumer or downstream system.

Possible approaches:

- Limit producer request rates.
- Increase consumer concurrency.
- Autoscale workers.
- Apply bounded queues.
- Reject or defer excess requests.
- Prioritize important messages.
- Slow down producers when consumers cannot keep up.

### 8.2 Queue depth monitoring

Suppose your queue contains:

| Metric                 | Value  |
| ---------------------- | ------ |
| Incoming messages/sec  | 10,000 |
| Processed messages/sec | 8,000  |
| Net growth/sec         | 2,000  |

After 60 seconds:

$$ 2000 \times 60 = 120,000 $$

Your queue has accumulated an additional 120,000 messages.

You should monitor:

- Queue depth.
- Oldest message age.
- Consumer lag.
- Processing duration.
- Failed messages.
- Throughput.

For Kafka, consumer lag is particularly important.

### 8.3 Load shedding

Sometimes the system must reject low-priority work to protect critical operations.

For example:

- Accept payment confirmation events.
- Prioritize user-facing requests.
- Temporarily defer analytics jobs.
- Reject excess non-essential AI summarization requests.

This is better than allowing the entire platform to become unavailable.

---

## 9. Circuit breaker

Let's say your AI application depends on an external LLM provider.

The provider becomes unavailable.

Your application keeps making requests.

Every request waits for 30 seconds and times out.

This causes:

- Thread or connection exhaustion.
- Increased latency.
- Cascading failures.
- Resource consumption.

You need a circuit breaker.

### 9.1 What is a circuit breaker?

A circuit breaker prevents repeated calls to a failing downstream service.

It has three states.

**Closed:** Requests are allowed. Failures are monitored.

**Open:** The failure threshold is reached. Requests are rejected immediately or routed to a fallback without calling the failing service.

**Half-Open:** After a waiting period, a limited number of test requests are allowed. If they succeed, the circuit closes. If they fail, it opens again.

### 9.2 Example

Suppose:

- Failure threshold = 5 consecutive failures.
- Open duration = 30 seconds.
- Half-open test requests = 1.

```text
CLOSED
  |
  | 5 failures
  v
OPEN
  |
  | Wait 30 seconds
  v
HALF-OPEN
  |
  +---- Success ----> CLOSED
  |
  +---- Failure ----> OPEN
```

### 9.3 Python implementation using a library

You can use a library such as `aiobreaker`.

Conceptually:

```python
from aiobreaker import CircuitBreaker

llm_breaker = CircuitBreaker(
    fail_max=5,
    timeout_duration=30
)
```

The actual library API and timeout configuration should be checked against the version you install.

### Circuit breaker vs retry

These are not the same.

| Retry                         | Circuit breaker                         |
| ----------------------------- | --------------------------------------- |
| Attempts an operation again   | Stops repeated calls to failing service |
| Useful for transient failures | Useful for persistent failures          |
| Can increase downstream load  | Protects downstream service             |
| Usually operates per request  | Tracks failure state over time          |

They can be used together, but avoid aggressive retries while a circuit is open.

---

## 10. Bulkhead

This is another resilience pattern.

Imagine your application has:

- User APIs.
- Document processing.
- AI inference.
- Analytics.

Suppose AI inference consumes all available connections and workers.

Now even user login and basic document listing become unavailable.

This is resource contention.

The bulkhead pattern isolates resources so failure or overload in one area doesn't bring down the entire application.

```mermaid
flowchart TB
    App["Application"] --> User["User Pool"]
    App --> Doc["Document Pool"]
    App --> AI["AI Pool"]
    User --> UWorkers["Workers"]
    Doc --> DWorkers["Workers"]
    AI --> AWorkers["Workers"]
```

You can implement isolation through:

- Separate worker pools.
- Separate queues.
- Dedicated thread pools.
- Connection pool limits.
- Resource quotas.
- Independent services.

**Interview insight:** Circuit breakers prevent calls to unhealthy dependencies. Bulkheads isolate resources so that one workload cannot exhaust everything.

---

## 11. Eventual consistency

This concept is essential in distributed systems.

Suppose you have two services:

- Order Service.
- Analytics Service.

The order service stores a new order.

It publishes an `OrderCreated` event.

The analytics service receives the event and updates its database.

There may be a delay between these operations.

During that delay, the two systems temporarily contain different information.

This is eventual consistency.

### 11.1 Strong consistency vs eventual consistency

| Strong consistency                                                          | Eventual consistency                          |
| --------------------------------------------------------------------------- | --------------------------------------------- |
| Reads reflect the latest committed write according to the consistency model | Replicas or consumers may temporarily lag     |
| Easier to reason about                                                      | More complex application logic                |
| Can require coordination                                                    | Can improve availability and throughput       |
| Useful for critical transactional operations                                | Useful for distributed asynchronous workflows |

#### Example

An employee uploads a document.

The upload API immediately returns:

```json
{
  "document_id": 123,
  "status": "PROCESSING"
}
```

The document metadata exists, but the vector index may not yet contain the document.

If the employee searches immediately, the document may not appear.

This is acceptable if the product clearly communicates processing status.

But it might not be acceptable for a payment balance.

**Architectural lesson:** Consistency requirements must be defined per business operation.

Don't assume every part of a system needs strong consistency.

### 11.2 Read-your-writes consistency

This is an important consistency concept.

If a user writes data and then immediately reads it, they expect to see their own change.

For example:

A user creates a document and immediately opens it.

Even if your system uses asynchronous indexing, the document metadata should be available through the authoritative data store.

You can provide read-your-writes behaviour by routing relevant reads to the primary database or using another mechanism that ensures the latest update is visible.

---

## 12. Saga pattern

Now let's understand a more advanced distributed transaction problem.

Imagine an e-commerce application.

When a user places an order:

1. Order Service creates an order.
2. Payment Service processes payment.
3. Inventory Service reserves stock.
4. Shipping Service creates a shipment.

What if payment succeeds but inventory reservation fails?

You have a partial transaction.

In a traditional relational database, you might use one ACID transaction.

But across independent microservices and separate databases, a single local database transaction cannot atomically cover everything.

This is where the Saga pattern comes in.

### 12.1 What is Saga?

A Saga is a sequence of local transactions across multiple services.

Each successful step has a corresponding compensating action to help undo or offset its business effect if a later step fails.

Example:

| Step | Operation         | Compensation      |
| ---- | ----------------- | ----------------- |
| 1    | Create order      | Cancel order      |
| 2    | Charge payment    | Refund payment    |
| 3    | Reserve inventory | Release inventory |
| 4    | Create shipment   | Cancel shipment   |

Suppose step 3 fails.

The Saga may execute:

```text
Create Order        SUCCESS
       |
Charge Payment     SUCCESS
       |
Reserve Inventory  FAILURE
       |
Refund Payment     COMPENSATION
       |
Cancel Order       COMPENSATION
```

A compensation is not necessarily a literal rollback.

For example, refunding a payment is a new business transaction, not erasing the original charge from history.

### 12.2 Choreography-based Saga

Services coordinate through events.

```text
OrderCreated
     |
Payment Service
     |
PaymentCompleted
     |
Inventory Service
     |
InventoryReserved
     |
Shipping Service
```

Failures trigger compensating events.

### 12.3 Orchestration-based Saga

A central orchestrator controls the transaction.

```mermaid
flowchart TB
    Orchestrator["Saga Orchestrator"] --> Order["Order Service"]
    Orchestrator --> Payment["Payment Service"]
    Orchestrator --> Inventory["Inventory Service"]
```

The orchestrator knows the workflow and invokes each step.

#### Choreography vs orchestration

| Choreography                  | Orchestration                       |
| ----------------------------- | ----------------------------------- |
| Decentralized                 | Central coordinator                 |
| Services react to events      | Orchestrator directs execution      |
| Less central control          | Clear workflow visibility           |
| Can become difficult to trace | Easier workflow monitoring          |
| Suitable for simpler flows    | Suitable for complex business flows |

**Senior-level insight:** Saga provides business-level transaction coordination. It does not provide the same atomicity as a single database transaction.

---

## 13. Transactional outbox

This is one of the most important patterns to understand for production-grade event-driven architecture.

Consider this implementation:

```python
await database.save_document(document)
await kafka.publish(
    "DocumentUploaded",
    event
)
```

What happens if the database write succeeds but Kafka publishing fails?

Your document exists, but no event was published.

Your downstream processing never starts.

This is called the dual-write problem.

### 13.1 The problem

```text
Application
    |
    +----> PostgreSQL WRITE SUCCESS
    |
    +----> Kafka PUBLISH FAILURE
```

Now your system is inconsistent.

### 13.2 Solution: Transactional Outbox

Instead of writing to the database and broker independently, write both the business record and an event record into the same database transaction.

Architecture:

```mermaid
flowchart TB
    App["Application"] --> PG[("PostgreSQL")]
    PG --> Docs["Documents"]
    PG --> Outbox["Outbox"]
    Outbox --> Relay["Outbox Relay"]
    Relay --> Kafka["Kafka"]
    Kafka --> Consumer["Consumer"]
```

#### Step 1: Database transaction

```sql
BEGIN;

INSERT INTO documents (
    document_id,
    status
)
VALUES (
    123,
    'UPLOADED'
);

INSERT INTO outbox_events (
    event_id,
    event_type,
    payload
)
VALUES (
    'evt-101',
    'DocumentUploaded',
    '{"document_id":123}'
);

COMMIT;
```

Both writes succeed or fail together.

#### Step 2: Outbox relay

A separate process reads unpublished events from the outbox table and publishes them to Kafka.

#### Step 3: Mark event as published

After successful broker acknowledgement, the relay marks the event as published.

But there is a subtle failure scenario:

What if Kafka accepts the event, but the relay crashes before marking the outbox row as published?

The relay may publish the same event again.

Therefore, the consumer must still be idempotent.

**Very important:** Transactional Outbox solves the database-and-message dual-write problem, but it does not magically guarantee exactly-once end-to-end processing.

---

## 14. Putting everything together

Now let's combine these concepts into an architecture you might be asked to design in an interview.

### Case study: Enterprise document processing platform

#### Business requirements

- Employees upload documents.
- Documents can be large.
- OCR and embedding generation take time.
- Multiple downstream services need document events.
- Failed processing must be recoverable.
- Documents must not be processed twice.
- The platform must scale as usage grows.

#### Proposed architecture

```mermaid
flowchart TB
    Client["Client"] --> GW["API Gateway"]
    GW --> API["FastAPI"]
    API --> S3[("Amazon S3 - original file")]
    API --> PG[("PostgreSQL - metadata")]
    PG --> Outbox["Outbox Table"]
    Outbox --> Relay["Outbox Relay"]
    Relay --> SNS["SNS Topic"]
    SNS --> SQSOCR[("SQS OCR")]
    SNS --> SQSEmbed[("SQS Embed")]
    SNS --> SQSNotify[("SQS Notify")]
    SQSOCR --> OCR["OCR Worker"]
    SQSEmbed --> Embed["Embedding Worker"]
    SQSNotify --> Notify["Notification Worker"]
    OCR --> PGVector[("PostgreSQL + pgvector")]
    Embed --> PGVector
```

#### Why these choices?

| Component          | Technology        | Reason                        |
| ------------------ | ----------------- | ----------------------------- |
| API                | FastAPI           | Lightweight Python API        |
| File storage       | S3                | Scalable object storage       |
| Metadata           | PostgreSQL        | Relational data               |
| Event publishing   | SNS               | Fan-out                       |
| Message queue      | SQS               | Independent processing queues |
| Processing         | Python workers    | Independent scaling           |
| Vector search      | pgvector          | Semantic retrieval            |
| Reliability        | DLQ + retries     | Failure recovery              |
| Consistency        | Outbox pattern    | Reliable event publishing     |
| Duplicate handling | Idempotency table | Prevent duplicate effects     |

#### Now let's examine failure scenarios

**Scenario 1: OCR worker crashes**

- SQS message becomes visible again after the visibility timeout.
- Another worker receives the message.
- Idempotency logic checks whether processing already completed.
- Processing resumes or safely skips completed work.

**Scenario 2: Embedding service is unavailable**

- Worker applies bounded exponential backoff.
- Persistent failures move to the DLQ.
- An alert is generated.
- The messages can be replayed after recovery.

**Scenario 3: SNS publishing fails**

- The outbox record remains unpublished.
- The relay retries.
- The event is eventually published.
- Consumers handle potential duplicate delivery.

**Scenario 4: Embedding workers cannot keep up**

- Queue depth and oldest message age increase.
- Autoscaling adds workers within resource limits.
- Admission controls or prioritization protect the platform.

**Scenario 5: LLM provider becomes unavailable**

- Circuit breaker opens.
- New requests are rejected, deferred or routed to a supported fallback.
- The rest of the platform continues operating.

This is the kind of reasoning I expect in a senior-level architecture interview.

---

## 15. Practical Python implementation

Let's implement a complete, runnable version of the event-driven document
processing workflow. Everything you need is in this section: the dependency
setup, the API producer, the worker consumer, and the commands to run them.
Copy each file into a folder with the name shown and run the commands.

We'll use:

- FastAPI as the producer.
- Redis Streams as a lightweight message-streaming component.
- A Python worker as the consumer, using a consumer group so it can retry and
  reclaim pending messages.
- A dead-letter stream for events that exhaust their retries.

For this exercise, we'll use Redis Streams to keep the implementation
manageable. Remember, Redis Streams is not a replacement for Kafka in every
workload.

### 15.1 Setup

Create a project, add the dependencies, and start Redis with Docker:

```bash
uv init day3-pipeline
cd day3-pipeline
uv add fastapi uvicorn redis
docker run --rm --name day3-redis -p 6379:6379 -d redis:7-alpine
```

### 15.2 Producer — `producer.py`

Save this file as `producer.py`. It exposes `POST /documents` and writes one
`DocumentUploaded` event to the `document-events` stream with `XADD`.

```python
from __future__ import annotations

from uuid import uuid4

from fastapi import FastAPI
from redis.asyncio import Redis

STREAM = "document-events"

redis: Redis = Redis(host="localhost", port=6379, decode_responses=True)
app = FastAPI(title="Document ingestion producer")


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/documents")
async def upload_document(document_id: int, fail: bool = False) -> dict[str, str]:
    event_id = str(uuid4())
    event = {
        "event_id": event_id,
        "event_type": "DocumentUploaded",
        "document_id": str(document_id),
        "fail": "1" if fail else "0",
    }
    message_id = await redis.xadd(STREAM, event)
    return {
        "event_id": event_id,
        "message_id": message_id,
        "status": "ACCEPTED",
    }
```

The optional `fail` query parameter exists only so you can trigger the
failure path for the retry and dead-letter demonstration.

### 15.3 Consumer — `worker.py`

Save this file as `worker.py`. The worker creates the consumer group, reads
events with `XREADGROUP`, acknowledges successful work with `XACK`, retries a
failed event up to three times, moves poison events to
`document-events-dlq`, and skips duplicate `event_id` values using a
processed-event key.

```python
from __future__ import annotations

import asyncio
from datetime import datetime, timezone

from redis.asyncio import Redis
from redis.exceptions import ResponseError

STREAM = "document-events"
GROUP = "document-workers"
CONSUMER = "worker-1"
DLQ = "document-events-dlq"
MAX_ATTEMPTS = 3


def log(message: str) -> None:
    stamp = datetime.now(timezone.utc).strftime("%H:%M:%S")
    print(f"[{stamp}] {message}", flush=True)


async def initialize_group(redis: Redis) -> None:
    try:
        await redis.xgroup_create(STREAM, GROUP, id="0", mkstream=True)
    except ResponseError as error:
        if "BUSYGROUP" not in str(error):
            raise


async def process_document(event: dict[str, str]) -> None:
    document_id = event["document_id"]
    if event.get("fail") == "1":
        raise RuntimeError(f"simulated OCR failure for document {document_id}")
    await asyncio.sleep(0.05)
    log(f"processed document {document_id} (event {event['event_id']})")


async def handle_message(
    redis: Redis, message_id: str, fields: dict[str, str]
) -> None:
    event_id = fields["event_id"]
    processed_key = f"processed:{event_id}"

    if await redis.exists(processed_key):
        log(f"duplicate event {event_id}; skipping")
        await redis.xack(STREAM, GROUP, message_id)
        return

    attempts = int(fields.get("attempt", "0")) + 1

    try:
        await process_document(fields)
    except Exception as error:
        if attempts < MAX_ATTEMPTS:
            retry_fields = {
                **fields,
                "attempt": str(attempts),
                "last_error": str(error),
            }
            await redis.xadd(STREAM, retry_fields)
            log(f"retry {attempts}/{MAX_ATTEMPTS} scheduled for event {event_id}")
        else:
            dead_fields = {
                **fields,
                "attempts": str(attempts),
                "error": str(error),
            }
            await redis.xadd(DLQ, dead_fields)
            log(f"event {event_id} moved to {DLQ} after {attempts} attempts")
        await redis.xack(STREAM, GROUP, message_id)
        return

    await redis.set(processed_key, "1", ex=86_400)
    await redis.xack(STREAM, GROUP, message_id)
    log(f"acknowledged event {event_id}")


async def recover_pending(redis: Redis) -> list[tuple[str, dict[str, str]]]:
    """Reclaim messages left pending by a crashed worker."""
    try:
        result = await redis.xautoclaim(
            STREAM, GROUP, CONSUMER, min_idle_time=60_000, start_id="0-0", count=10
        )
    except ResponseError:
        return []
    messages = result[1] or []
    return [(mid, fields) for mid, fields in messages if fields is not None]


async def main() -> None:
    redis: Redis = Redis(host="localhost", port=6379, decode_responses=True)
    await initialize_group(redis)
    log(f"worker listening on {STREAM}")

    try:
        while True:
            for message_id, fields in await recover_pending(redis):
                await handle_message(redis, message_id, fields)

            batches = await redis.xreadgroup(
                GROUP, CONSUMER, streams={STREAM: ">"}, count=10, block=2_000
            )
            if not batches:
                continue
            for _, messages in batches:
                for message_id, fields in messages:
                    await handle_message(redis, message_id, fields)
    finally:
        await redis.aclose()


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        log("worker stopped")
```

### 15.4 Run the producer and consumer

Open three terminals in the `day3-pipeline` folder.

Terminal 1 — start the FastAPI producer:

```bash
uv run uvicorn producer:app --port 8000
```

Terminal 2 — start the background worker:

```bash
uv run python worker.py
```

Terminal 3 — submit one normal document and one that fails processing:

```bash
curl -s -X POST "http://127.0.0.1:8000/documents?document_id=123"
curl -s -X POST "http://127.0.0.1:8000/documents?document_id=999&fail=true"
```

The worker prints output like this. The normal event is processed and
acknowledged; the failing event exhausts its three attempts and lands in the
dead-letter stream:

```text
[15:48:44] worker listening on document-events
[15:48:47] processed document 123 (event 47f79368-f25e-4123-afdb-294128b37a8c)
[15:48:47] acknowledged event 47f79368-f25e-4123-afdb-294128b37a8c
[15:48:47] retry 1/3 scheduled for event 332b57d6-2dc0-4a97-bd1b-813a319f667a
[15:48:47] retry 2/3 scheduled for event 332b57d6-2dc0-4a97-bd1b-813a319f667a
[15:48:47] event 332b57d6-2dc0-4a97-bd1b-813a319f667a moved to document-events-dlq after 3 attempts
```

Inspect the dead-letter stream from another terminal:

```bash
docker exec day3-redis redis-cli XLEN document-events-dlq
docker exec day3-redis redis-cli XRANGE document-events-dlq - +
```

Stop Redis when you are finished:

```bash
docker rm -f day3-redis
```

#### What is happening here?

1. FastAPI publishes a message with `XADD`.
2. Redis Stream stores the message.
3. The worker reads the message through a consumer group with `XREADGROUP`.
4. The worker processes the document.
5. The worker records the processed `event_id` and acknowledges the message
   with `XACK`.
6. A failing event is retried and, after three attempts, moved to the
   dead-letter stream.
7. `XAUTOCLAIM` reclaims messages that were delivered to a crashed worker and
   left pending.

An unacknowledged message remains pending in the consumer group's pending-entry
list.

For production, use a durable idempotency table in the same database
transaction as the business update, and add monitoring and alerting on stream
length, pending count and dead-letter depth. The Redis key used here is a
learning stand-in, not a cross-service transaction. This is a learning
implementation, not a complete production queue system.

---

## 16. Interview concepts

Let's consolidate a few concepts that frequently appear in senior-level interviews.

| Concept         | What you should remember                                                                            |
| --------------- | --------------------------------------------------------------------------------------------------- |
| CAP theorem     | Under a network partition, a distributed system must trade off between consistency and availability |
| PACELC          | Also considers latency vs consistency when there is no partition                                    |
| ACID            | Atomicity, Consistency, Isolation, Durability                                                       |
| BASE            | Basically Available, Soft state, Eventual consistency                                               |
| CQRS            | Separates command and query models                                                                  |
| Event sourcing  | Stores changes as a sequence of events                                                              |
| Saga            | Coordinates distributed business transactions                                                       |
| Outbox          | Reliably publishes database changes as events                                                       |
| Idempotency     | Repeated execution has the same intended effect                                                     |
| Backpressure    | Controls overload between producers and consumers                                                   |
| Circuit breaker | Stops repeated calls to failing dependencies                                                        |
| Bulkhead        | Isolates resources and failure domains                                                              |

### 16.1 CAP theorem

CAP stands for:

- Consistency
- Availability
- Partition tolerance

When a network partition occurs, a distributed system must choose between consistency and availability for the affected operation.

This doesn't mean you simply label an entire database "CP" or "AP" and stop thinking.

Real systems have different consistency guarantees across operations and configurations.

### 16.2 CQRS

CQRS means Command Query Responsibility Segregation.

It separates the model used to change data from the model used to read data.

```mermaid
flowchart TB
    Client["Client"] --> API["API Layer"]
    API --> Commands["Commands"]
    API --> Queries["Queries"]
    Commands --> WriteModel["Write Model"]
    Queries --> ReadModel["Read Model"]
    WriteModel --> PG[("PostgreSQL")]
    WriteModel --> Events["Events"]
    Events --> ReadUpdate["Read Model Update"]
    ReadModel --> ReadDB[("Read Database")]
```

Why use it?

Suppose a system has:

- 10,000 writes per minute.
- 1 million reads per minute.

You may want to optimize the read model separately.

But CQRS adds complexity and is not necessary for every CRUD application.

### 16.3 Event sourcing

Event sourcing stores changes as an ordered history of events rather than relying solely on the latest state of a record.

For example:

```text
AccountCreated
MoneyDeposited(5000)
MoneyWithdrawn(1000)
MoneyDeposited(2000)
```

Current balance:

$$ 5000 - 1000 + 2000 = 6000 $$

You can reconstruct the state by replaying the events.

Advantages:

- Historical audit trail.
- State reconstruction.
- Event-driven integration.

Disadvantages:

- Complex event versioning.
- Replay and snapshot management.
- More complicated querying.
- Operational overhead.

**Important:** Event-driven architecture does not automatically mean event sourcing. You can publish events while maintaining conventional database tables as your source of truth.

---

## 17. Assignments

I want you to complete two exercises today.

### Assignment 1: Design an order processing system

Imagine you're designing an e-commerce platform.

Requirements:

1. Customers place orders.
2. Payment is processed independently.
3. Inventory is reserved.
4. Shipping is initiated after successful payment and inventory reservation.
5. Customers receive notifications.
6. The system must handle duplicate messages.
7. Failed operations must be recoverable.

Your tasks:

- Draw the architecture.
- Identify the services.
- Decide between Kafka, SQS, SNS and RabbitMQ.
- Design the event flow.
- Implement idempotency.
- Explain how retries and DLQs work.
- Explain how you would implement Saga.

**Deliverable:** One architecture diagram and an explanation of the complete workflow.

### Assignment 2: Build a document processing pipeline

Using Python, FastAPI and Redis Streams:

1. Create an API to submit documents.
2. Publish document events.
3. Implement a background consumer.
4. Simulate document processing.
5. Implement acknowledgement.
6. Add failure handling.
7. Add duplicate-event protection.
8. Demonstrate how failed messages can be recovered.

**Deliverable:** A working producer-consumer application.

---

## 18. Interview questions

These are the questions I want you to practise answering aloud.

### Distributed systems

1. What makes distributed systems difficult?
2. What is partial failure?
3. Why are network calls fundamentally different from local function calls?
4. How do you prevent cascading failures?
5. Explain CAP theorem with a practical example.

### Kafka and messaging

6. Explain Kafka architecture.
7. What is a Kafka partition?
8. What is a consumer group?
9. How does Kafka maintain ordering?
10. What happens when a Kafka consumer crashes?
11. Kafka vs SQS: When would you choose each?
12. What is the difference between SNS and SQS?
13. What is consumer lag?

### Reliability

14. Explain at-most-once and at-least-once delivery.
15. Is exactly-once processing really possible?
16. How do you implement idempotency?
17. What is a dead-letter queue?
18. Explain exponential backoff.
19. What is backpressure?
20. Explain circuit breaker and bulkhead patterns.

### Architecture

21. Explain eventual consistency.
22. What is Saga?
23. Choreography vs orchestration?
24. What is the transactional outbox pattern?
25. What is the difference between CQRS and event sourcing?

### Advanced scenario questions

26. How would you process 10 million events per day?
27. How would you handle a consumer that is slower than the producer?
28. How would you guarantee that a payment isn't processed twice?
29. How would you recover from a partially completed distributed transaction?
30. How would you design a reliable event-driven AI document processing platform?

---

## 19. Daily timetable

| Time       | Activity                            |
| ---------- | ----------------------------------- |
| 7:00–9:00  | Distributed systems fundamentals    |
| 9:30–11:30 | Kafka, SQS, SNS and RabbitMQ        |
| 11:30–1:00 | Delivery guarantees and idempotency |
| 2:00–3:30  | Resilience patterns and consistency |
| 3:30–5:00  | Saga and transactional outbox       |
| 5:00–6:00  | Python hands-on implementation      |
| 6:30–7:30  | Architecture assignment             |
| 8:00–8:30  | Interview questions and revision    |

---

## 20. Completion checklist

**Day 3 knowledge tracker: 0/20**

- [ ] Distributed systems fundamentals
- [ ] Partial failures and network reliability
- [ ] Synchronous vs asynchronous communication
- [ ] Event-driven architecture
- [ ] Choreography vs orchestration
- [ ] Kafka brokers, topics and partitions
- [ ] Consumer groups and offsets
- [ ] Kafka replication and delivery
- [ ] SQS Standard vs FIFO
- [ ] SNS fan-out and RabbitMQ exchanges
- [ ] At-most-once and at-least-once delivery
- [ ] Idempotent consumers
- [ ] Retries and exponential backoff
- [ ] Dead-letter queues
- [ ] Backpressure and load shedding
- [ ] Circuit breaker and bulkhead
- [ ] Eventual consistency
- [ ] Saga pattern
- [ ] Transactional outbox
- [ ] CQRS and event sourcing

---

## 21. Recommended official learning resources

- [Apache Kafka documentation](https://kafka.apache.org/documentation/?utm_source=chatgpt.com)
- [AWS SQS documentation](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/welcome.html?utm_source=chatgpt.com)
- [AWS SNS documentation](https://docs.aws.amazon.com/sns/latest/dg/welcome.html?utm_source=chatgpt.com)
- [RabbitMQ tutorials](https://www.rabbitmq.com/tutorials?utm_source=chatgpt.com)
- [Transactional Outbox pattern](https://microservices.io/patterns/data/transactional-outbox.html?utm_source=chatgpt.com)
- [Saga pattern](https://microservices.io/patterns/data/saga.html?utm_source=chatgpt.com)

### Reading cited in the original Day 3 notes

- [Microservices Communication: Synchronous and Asynchronous Explained in Simple Words](https://medium.com/javarevisited/microservices-communication-synchronous-and-asynchronous-explained-in-simple-words-8e66c2351c88?utm_source=chatgpt.com) - synchronous versus asynchronous communication.
- [A Guide to Async Patterns in API Design](https://blog.bytebytego.com/p/a-guide-to-async-patterns-in-api?utm_source=chatgpt.com) - async patterns.
- [50 System Design Patterns Every Engineer Should Know in 90 Minutes (2026 Edition)](https://designgurus.substack.com/p/50-system-design-patterns-every-engineer?utm_source=chatgpt.com) - event-driven patterns.
- [Guidance for Intelligent Document Processing on AWS](https://aws.amazon.com/solutions/guidance/intelligent-document-processing-on-aws/?utm_source=chatgpt.com) - the document-processing workflow.
- [All things Kafka](https://dev.to/alamfatima1999/all-things-kafka-3cdb?utm_source=chatgpt.com) - Kafka.
- [KIP-848: A New Consumer Rebalance Protocol for Apache Kafka 4.0](https://www.confluent.co.uk/blog/kip-848-consumer-rebalance-protocol/?utm_source=chatgpt.com) - consumer groups and rebalancing.
- [Amazon Simple Queue Service (SQS): A Comprehensive Tutorial](https://www.datacamp.com/tutorial/amazon-sqs?utm_source=chatgpt.com) - SQS.
- [Mastering AWS SQS + SNS: Scalable, Event-Driven Architectures with Spring Boot](https://medium.com/%40andersonmeurerr/mastering-aws-sqs-sns-scalable-event-driven-architectures-with-spring-boot-%EF%B8%8F-80515746e877?utm_source=chatgpt.com) - SNS fan-out.
- [RabbitMQ Cluster using AWS Peer Discovery](https://sugandhpasricha.medium.com/rabbitmq-cluster-using-aws-peer-discovery-b400cde152dc?utm_source=chatgpt.com) - RabbitMQ.
- [How to Use Amazon SQS Dead-Letter Queues to Capture and Replay Failed Messages](https://medium.com/%40jvishnuprasad/how-to-use-amazon-sqs-dead-letter-queues-to-capture-and-replay-failed-messages-283f3e6aeb5c?utm_source=chatgpt.com) - dead-letter queues.
- [How to Solve Producer Consumer Problem with Backpressure?](https://newsletter.scalablethread.com/p/how-to-solve-producer-consumer-problem?utm_source=chatgpt.com) - backpressure.
- [Designing for Failure: Mastering Timeouts, Retries, and Circuit Breakers](https://systemdr.systemdrd.com/p/designing-for-failure-mastering-timeouts?utm_source=chatgpt.com) - circuit breakers.
- [Making REST Microservices Resilient: Bulkhead, Retry & Circuit Breaker in Practice](https://dev.to/athulmr/making-rest-microservices-resilient-bulkhead-retry-circuit-breaker-in-practice-1mpl?utm_source=chatgpt.com) - bulkheads.
- [Mastering Data Consistency Across Microservices](https://blog.bytebytego.com/p/mastering-data-consistency-across?utm_source=chatgpt.com) - eventual consistency.
- [Cloud-native data patterns - .NET](https://learn.microsoft.com/es-es/dotnet/architecture/cloud-native/distributed-data?utm_source=chatgpt.com) - data consistency and sagas.
- [5 Kafka Design Patterns Every Backend Engineer Should Know](https://codingplainenglish.medium.com/5-kafka-design-patterns-every-backend-engineer-should-know-e7544b26e4b5?utm_source=chatgpt.com) - the transactional outbox.
- [Processing over 50 Million Documents with AWS Serverless: An Intelligent Document Processing Success Story](https://www.virtuability.com/blog/2025-11-01-processing-over-50-million-documents-with-aws-serverless-an-intelligent-document-processing-success-story/?utm_source=chatgpt.com) - the case study.
- [System Design Interview Cheat Sheet: The 12 API Design Patterns You Need to Know](https://designgurus.substack.com/p/12-essential-api-design-patterns?utm_source=chatgpt.com) - CQRS.
- [PostgreSQL: Architecture — A Visual Guide to Internals](https://medium.com/%40reetesh043/postgresql-architecture-a-visual-guide-to-internals-ee5b24b52a30?utm_source=chatgpt.com) - Day 4 preview.

---

## 22. What comes on Day 4?

Next learning module: **[Day 4 — Database Architecture & Advanced PostgreSQL](/system-design/10-database-architecture-and-postgresql/)**

We will cover:

1. PostgreSQL internals and query execution.
2. B-tree, GIN, GiST and HNSW indexes.
3. Transactions and isolation levels.
4. MVCC and locking.
5. Connection pooling and PgBouncer.
6. Replication and high availability.
7. Partitioning and sharding.
8. Database performance optimization.
9. PostgreSQL vs MongoDB vs MySQL.
10. pgvector and production vector database architecture.

Before we move forward, there is one realistic interview scenario to test your understanding.

---

## 23. Day 3 interview challenge

**Senior architect level**

**Scenario:**

You have designed an event-driven payment processing platform.

A payment event is published to Kafka. Your consumer receives the event, successfully updates the database, but crashes before committing the Kafka offset.

When the consumer restarts, Kafka delivers the same event again.

**Question: How would you prevent the customer from being charged twice?**

Explain:

- Why did this happen?
- What delivery guarantee is involved?
- How would you implement idempotency?
- Would Kafka's exactly-once semantics solve this problem completely?

**My expectation:** Don't just memorise Kafka, SQS and design patterns. Understand what happens when things fail, why they fail, and how your architecture recovers.

That is what separates someone who knows technologies from someone who can architect production systems.

---

## 24. What to take away

- **Assume failure.** Networks drop, responses get lost, processes crash mid-work, and consumers restart from a committed offset that is behind the database write.
- **Partial failure is the normal case.** Checkpoint long-running AI and document workflows so a failed stage resumes instead of starting over.
- **Choose sync for answers, async for work.** Don't make everything asynchronous - it adds complexity unnecessarily.
- **Use the broker that fits the workload.** Kafka for event streams and replay, SQS for managed task queues, SNS for fan-out, RabbitMQ for flexible routing.
- **At-least-once means idempotent consumers.** Claim the event ID and apply the business update in the same database transaction.
- **Retry transient failures with exponential backoff and jitter; move persistent failures to a DLQ and alert on it.**
- **Protect the system.** Backpressure and load shedding keep queues bounded; circuit breakers stop calling a failing dependency; bulkheads stop one workload exhausting shared resources.
- **Consistency is per operation.** Eventual consistency is fine for search indexing, not for a payment balance; read-your-writes matters when the user reads their own write.
- **Sagas coordinate distributed business transactions** with compensating actions - not a literal rollback.
- **Transactional Outbox solves the dual-write problem**, but consumers still need idempotency.
- **Quantify the overload.** 10,000 in and 8,000 out is a net growth of 2,000 per second - 120,000 messages after 60 seconds.

---

**Continue:** [The 20-Day Architecture Sprint](/system-design/00-course-map/) - Day 4, Database Architecture & Advanced PostgreSQL.

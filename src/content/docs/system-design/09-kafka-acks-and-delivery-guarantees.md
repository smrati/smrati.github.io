---
title: "Kafka Delivery Guarantees: acks=all, ISR and Consumer Groups"
description: What acks=all, min.insync.replicas and ISR actually guarantee, how to fan out one Kafka event to four independent consumer groups, and where Kafka's delivery guarantee stops
date: 2026-12-22
sidebar:
  order: 11
---

# Kafka Delivery Guarantees: acks=all, ISR and Consumer Groups

> **Audience:** A Python developer who has read [Day 3: Distributed Systems & Event-Driven Architecture](/system-design/08-distributed-systems-event-driven-architecture/) and wants to defend Kafka durability, fan-out and delivery guarantees in a Solution Architect interview.

This is a companion note to [Day 3: Distributed Systems & Event-Driven Architecture](/system-design/08-distributed-systems-event-driven-architecture/) and [the 20-Day Architecture Sprint](/system-design/00-course-map/). It answers one interview question in depth: what does `acks=all` actually give you, and how do you reliably deliver one business event to four downstream services?

---

## Table of Contents

1. [What acks=all means](#1-what-acksall-means)
2. [A three-broker example](#2-a-three-broker-example)
3. [The three acknowledgement settings](#3-the-three-acknowledgement-settings)
4. [What is ISR?](#4-what-is-isr)
5. [Why configure min.insync.replicas?](#5-why-configure-mininsyncreplicas)
6. [Recommended production configuration](#6-recommended-production-configuration)
7. [Interview-ready answer](#7-interview-ready-answer)
8. [One topic and four consumer groups](#8-one-topic-and-four-consumer-groups)
9. [Ensuring all four consumer groups receive the event](#9-ensuring-all-four-consumer-groups-receive-the-event)
10. [What if one consumer repeatedly fails?](#10-what-if-one-consumer-repeatedly-fails)
11. [Should you create separate topics per service?](#11-should-you-create-separate-topics-per-service)
12. [What if the business requires all four to complete?](#12-what-if-the-business-requires-all-four-to-complete)
13. [The final recommended architecture](#13-the-final-recommended-architecture)
14. [The interview answer](#14-the-interview-answer)
15. [Taking the Kafka question further](#15-taking-the-kafka-question-further)
16. [At-least-once delivery to all four groups](#16-at-least-once-delivery-to-all-four-groups)
17. [Configuration for independent delivery](#17-configuration-for-independent-delivery)
18. [Conditions for the guarantee](#18-conditions-for-the-guarantee)
19. [When retention is not enough](#19-when-retention-is-not-enough)
20. [The precise architect answer](#20-the-precise-architect-answer)
21. [What to take away](#21-what-to-take-away)
22. [References](#22-references)

---

## 1. What acks=all means

`acks=all` is a Kafka producer configuration that tells Kafka:

> **"Consider a message successfully written only after all currently required in-sync replicas (ISR) have acknowledged receiving it."**

It is primarily used to improve message durability and reduce the risk of losing messages when a broker fails.

Let's understand with an example.

---

## 2. A three-broker example

Imagine a Kafka cluster with 3 brokers.

You have a topic with replication factor 3.

Suppose Partition 0 has:

| Broker   | Role     |
| -------- | -------- |
| Broker 1 | Leader   |
| Broker 2 | Follower |
| Broker 3 | Follower |

When a producer publishes an event, it sends it to the leader (Broker 1).

The leader replicates the message to the followers.

---

## 3. The three acknowledgement settings

Kafka supports three producer acknowledgement settings.

### A. `acks=0`

Producer doesn't wait for any broker acknowledgement.

```json
{
  "acks": 0
}
```

- Producer sends the message.
- Doesn't wait for confirmation.
- Highest potential throughput.
- Highest risk of message loss.

### B. `acks=1`

Producer waits for the leader broker to acknowledge the message.

```json
{
  "acks": 1
}
```

Example:

1. Producer sends message to Broker 1.
2. Broker 1 writes the message to its local log.
3. Broker 1 acknowledges the producer.
4. Broker 2 and Broker 3 might not have replicated it yet.

What if Broker 1 crashes before replication?

The acknowledged message could be lost.

### C. `acks=all`

Producer waits for acknowledgement from all currently required in-sync replicas.

```json
{
  "acks": "all"
}
```

For example:

1. Producer sends message to Broker 1.
2. Broker 1 writes the message.
3. Broker 2 replicates and acknowledges.
4. Broker 3 replicates and acknowledges.
5. Kafka acknowledges the producer.

This provides stronger durability.

---

## 4. What is ISR?

ISR stands for **In-Sync Replicas**.

These are follower replicas that are sufficiently caught up with the partition leader.

An important distinction:

`acks=all` does not necessarily mean every replica configured for that partition must acknowledge.

It means all replicas currently in the ISR must acknowledge, subject to Kafka's replication configuration.

---

## 5. Why configure min.insync.replicas?

This is where the real architectural decision comes in.

Suppose you configure:

```properties
replication.factor=3
min.insync.replicas=2
```

And your producer uses:

```json
{
  "acks": "all"
}
```

This means:

- Three replicas are configured.
- At least two in-sync replicas must be available for the write to succeed.
- If only one ISR remains, Kafka rejects the write rather than accepting a write with insufficient replication.

**Example: three replicas**

| Broker 1 | Broker 2 | Broker 3 | ISR count | Result |
| --- | --- | --- | --- | --- |
| Leader | Follower | Follower | 3 ISR | Write succeeds |
| Leader | Follower | Out of ISR | 2 ISR | Write succeeds |
| Leader | Out of ISR | Out of ISR | 1 ISR | Write fails with an insufficient replicas error |

---

## 6. Recommended production configuration

For a typical production workload where durability matters:

```python
producer_config = {
    "bootstrap.servers": "localhost:9092",
    "acks": "all",
    "enable.idempotence": True,
    "retries": 2147483647
}
```

And on the broker/topic side:

```properties
replication.factor=3
min.insync.replicas=2
```

`enable.idempotence=True` helps prevent duplicate records in Kafka caused by producer retries, within its supported guarantees.

Note that `acks=all` and idempotence solve different problems:

- `acks=all`: Stronger acknowledgement and durability.
- `enable.idempotence`: Prevents duplicate Kafka records caused by producer retries.

---

## 7. Interview-ready answer

If an interviewer asks what `acks=all` does, say:

> "`acks=all` configures the Kafka producer to wait for acknowledgement from all in-sync replicas before considering a write successful. When combined with replication factor 3 and min.insync.replicas 2, it requires at least two in-sync replicas to acknowledge the write. This improves durability, although it can reduce availability when insufficient replicas are available."

**One important takeaway:** `acks=all` improves producer-to-Kafka durability. It does not guarantee that every consumer group successfully processes the message.

---

## 8. One topic and four consumer groups

For the scenario in the original notes, the recommendation is one business event topic with four independent consumer groups, combined with durable publishing, independent offset management, retries, and idempotent processing.

You generally do not need four separate topics just because four services need to consume the same event.

However, there is an important distinction:

- Kafka can durably store an event and make it available to all four consumer groups.
- Kafka cannot guarantee that all four services successfully complete their business operations merely because the event was published.

To achieve reliable business processing, you need to design the complete event delivery and processing architecture. Let's design it as we would in a Solution Architect interview.

### Recommended architecture

Imagine an application generates an event called `ORDER_CONFIRMED`.

Four services need to react to it:

1. Payment Service
2. Notification/Broadcast Service
3. Email Service
4. Slack Integration Service

Start with this architecture:

| Consumer | Consumer group |
| --- | --- |
| Payment Service | `payment-group` |
| Broadcast Service | `broadcast-group` |
| Email Service | `email-group` |
| Slack Service | `slack-group` |

All four groups independently subscribe to `order-events`.

```mermaid
flowchart TB
    Producer["Order Service"] -->|"ORDER_CONFIRMED"| Topic["Kafka topic: order-events"]
    Topic --> Payment["Payment Service<br/>payment-group"]
    Topic --> Broadcast["Broadcast Service<br/>broadcast-group"]
    Topic --> Email["Email Service<br/>email-group"]
    Topic --> Slack["Slack Service<br/>slack-group"]
```

This gives us independent processing.

For example:

- Payment Service can process an event successfully.
- Email Service can be temporarily unavailable.
- Slack Service can process the event successfully.
- Broadcast Service can retry without affecting the other three.

Each group maintains its own offsets.

The failure of one consumer group does not stop the other consumer groups from processing the event.

---

## 9. Ensuring all four consumer groups receive the event

There are several layers of protection.

### Layer A: reliable event publishing

First, the producer must reliably publish the event.

I recommend:

```python
producer_config = {
    "bootstrap.servers": "kafka:9092",
    "acks": "all",
    "enable.idempotence": True
}
```

And configure the topic with:

```properties
replication.factor=3
min.insync.replicas=2
```

This protects against many broker and producer retry failure scenarios.

But there is another problem.

Imagine your Order Service does the following:

1. Saves an order in PostgreSQL.
2. Publishes `ORDER_CONFIRMED` to Kafka.

What if PostgreSQL successfully saves the order, but Kafka is unavailable?

Now you have an order in the database, but no event in Kafka.

To solve this, use the Transactional Outbox Pattern.

1. Order Service starts a database transaction.
2. Saves the order.
3. Saves an event in the outbox table.
4. Commits both changes in the same database transaction.
5. A CDC process, such as Debezium, reads the outbox.
6. The event is published to Kafka.

Now, even if Kafka is temporarily unavailable, the event remains safely stored in the database and can be published later.

### Layer B: independent consumer groups

Every service must have its own consumer group.

This is essential.

For example:

```text
Topic: order-events
    |
    |------ payment-group
    |          |
    |          Payment Service
    |
    |------ broadcast-group
    |          |
    |          Broadcast Service
    |
    |------ email-group
    |          |
    |          Email Service
    |
    |------ slack-group
               |
               Slack Service
```

Suppose Slack Service is down for two hours.

The other three services continue processing.

When Slack Service recovers, it resumes from its committed offset, provided the event is still retained and the group offset is available.

### Layer C: commit offsets only after successful processing

This is extremely important.

Consider Email Service:

```python
message = consumer.poll(1.0)
if message is not None:
    try:
        send_email(message.value())
        consumer.commit(message)
    except Exception:
        # Do not commit a failed message
        pass
```

The principle is:

**Process successfully first, commit the offset afterwards.**

If the service crashes before committing, Kafka can deliver the event again.

That means duplicates are possible.

Therefore, every consumer should implement idempotency.

For example, maintain a processed-events table:

| event_id | consumer | status |
| --- | --- | --- |
| EVT-1001 | payment | completed |
| EVT-1001 | email | completed |
| EVT-1001 | slack | pending |
| EVT-1001 | broadcast | completed |

Each service checks whether it has already processed that event.

The event ID must be unique, and the business operation plus the processed-event record should be committed atomically where possible.

For external systems such as Slack and email providers, use their idempotency facilities if available, or maintain a delivery ledger and reconciliation mechanism. A local database transaction cannot make an arbitrary external API call exactly-once.

---

## 10. What if one consumer repeatedly fails?

Let's say:

- Payment succeeds.
- Broadcast succeeds.
- Email succeeds.
- Slack fails because the Slack API is unavailable.

We don't want Slack failure to affect other services.

I would implement an independent retry mechanism for every consumer group.

For example:

```mermaid
flowchart TB
    Group["slack-group"] --> Service["Slack Service"]
    Service --> Failed["Processing failed"]
    Failed --> Retry["Retry mechanism"]
    Retry --> R1["Retry 1"]
    Retry --> R2["Retry 2"]
    Retry --> R3["Retry 3"]
    R1 --> DLQ[("Dead Letter Topic")]
    R2 --> DLQ
    R3 --> DLQ
    DLQ --> Alert["Alert / Manual investigation"]
```

You might have:

- `slack-retry`
- `slack-dlq`
- `email-retry`
- `email-dlq`

These are examples of supporting topics, not necessarily the primary business event topics.

One important implementation detail: don't block a partition indefinitely with one failing event. Use controlled retries, delayed retry handling, and carefully manage offset commits and ordering.

Also, don't put an event into a DLQ and treat it as successfully delivered. It still requires eventual recovery or explicit business resolution.

---

## 11. Should you create separate topics per service?

This is your main architectural question.

My recommendation is to start with one topic and multiple consumer groups.

| Design | Recommendation |
| --- | --- |
| One topic, four consumer groups | Recommended starting point |
| Four topics, one per service | Usually unnecessary |
| One topic, one consumer group shared by all four services | Incorrect for independent fan-out |

Why?

Because Kafka already provides independent event consumption through consumer groups.

Creating four topics for the same event introduces:

- Duplicate event publishing.
- More topic management.
- More producer complexity.
- More operational overhead.

However, separate topics make sense when services have genuinely different requirements.

For example:

| Topic | Reason to separate |
| --- | --- |
| `payment-events` | Sensitive financial events, access controls and retention |
| `notification-events` | Notification-specific lifecycle |
| `audit-events` | Long retention and compliance |
| `analytics-events` | High-volume analytical processing |

Think about topics as logical business event streams, not as queues dedicated to individual consumers.

---

## 12. What if the business requires all four to complete?

This is an important distinction.

Suppose your business requirement is:

> An order is considered fully processed only when Payment, Broadcast, Email and Slack have all completed successfully.

Now independent consumer groups alone are insufficient.

You need a workflow orchestration or completion-tracking mechanism.

For example, create a workflow tracking table:

**event_delivery_status**

| Event ID | Payment | Broadcast | Email | Slack |
| --- | --- | --- | --- | --- |
| EVT-1001 | Done | Done | Done | Pending |
| EVT-1002 | Done | Done | Done | Done |

Each service updates its own completion status after successful processing.

A workflow coordinator monitors the statuses.

When all four are complete:

```python
if all([
    payment_completed,
    broadcast_completed,
    email_completed,
    slack_completed
]):
    mark_order_processing_complete()
```

In production, this should be implemented with durable state transitions, unique event IDs, idempotent status updates and recovery handling rather than relying on in-memory variables.

You can implement this using:

- A custom workflow coordinator.
- A state machine.
- Temporal.
- AWS Step Functions.
- A Saga orchestration pattern, if the workflow involves business transactions and compensating actions.

One nuance: sending an email or Slack message is generally a side effect, not a transactional business operation. Payment may require compensation or reconciliation if subsequent steps fail.

Also, decide whether Slack and email are genuinely mandatory for order completion. Usually, payment and inventory are business-critical, while notification delivery is eventually consistent. Making an order dependent on Slack availability can unnecessarily reduce business availability.

---

## 13. The final recommended architecture

For your use case, I would design it like this:

```mermaid
flowchart TB
    Order["Order Service"] --> Outbox["PostgreSQL + Transactional Outbox"]
    Outbox --> Kafka["Apache Kafka<br/>order-events<br/>Replicated, durable event stream"]
    Kafka --> Payment["Payment Service<br/>payment-group<br/>Independent"]
    Kafka --> Broadcast["Broadcast Service<br/>broadcast-group<br/>Independent"]
    Kafka --> Email["Email Service<br/>email-group<br/>Independent"]
    Kafka --> Slack["Slack Service<br/>slack-group<br/>Independent"]
    Payment --> Results["Independent processing results"]
    Broadcast --> Results
    Email --> Results
    Slack --> Results
    Results --> Tracker["Workflow / Completion Tracker<br/>Tracks four independent delivery statuses"]
```

My recommended design decisions:

| Requirement | Solution |
| --- | --- |
| Reliable event publishing | Transactional Outbox |
| Multiple independent consumers | Separate consumer groups |
| Broker failure protection | Replication + `acks=all` |
| Consumer crash recovery | Manual offset commits |
| Duplicate protection | Idempotent processing |
| Temporary processing failures | Retry mechanism |
| Permanent processing failures | Dead-letter topics |
| Track all four completions | Workflow coordinator |
| Long-term replay | Appropriate retention / external archive |

---

## 14. The interview answer

If I were you, I would explain it this way:

> "I would use an event-driven architecture with a single business event topic and independent consumer groups for each downstream service.
>
> The producer would use the Transactional Outbox Pattern to ensure that database changes and event publishing are reliably coordinated.
>
> Each consumer group would maintain independent offsets, allowing Payment, Email, Slack and Broadcast services to process events independently.
>
> I would implement at-least-once processing with manual offset commits, idempotent consumers, retry mechanisms and dead-letter topics.
>
> If the business requires confirmation that all four services have completed processing, I would introduce a workflow coordinator that tracks the completion status of each consumer independently.
>
> This gives us loose coupling, fault isolation, scalability and reliable event processing."

---

## 15. Taking the Kafka question further

There is an interesting architectural problem to think about:

Suppose the Payment Service has successfully processed EVT-1001 and committed its Kafka offset.

But the Email Service is down for three days.

When Email Service comes back, it should process all pending events.

How would you design the system so that the Email Service can recover independently without affecting Payment Service, and without losing events even if Kafka's retention period expires?

This takes us into an important distinction between Kafka as an event transport platform and a durable business event store.

**Yes, you can architect Kafka to provide at-least-once delivery independently to all four consumer groups.** But there is an important qualification: Kafka does not provide an unconditional guarantee that every consumer group will eventually receive every event, regardless of retention, configuration or failures.

Let's distinguish the two things.

- **Delivery guarantee:** Each consumer group can read an event at least once.
- **Processing guarantee:** Each consumer group successfully completes its business operation.

You are asking for the first one.

---

## 16. At-least-once delivery to all four groups

Yes, with the appropriate configuration and operating assumptions.

Your architecture:

```mermaid
flowchart TB
    Order["Order Service<br/>Producer"] --> Kafka["Kafka: order-events<br/>Replicated event log"]
    Kafka --> Payment["payment-group<br/>Independent offset"]
    Kafka --> Broadcast["broadcast-group<br/>Independent offset"]
    Kafka --> Email["email-group<br/>Independent offset"]
    Kafka --> Slack["slack-group<br/>Independent offset"]
```

Each group independently reads the same retained event stream.

Suppose Kafka stores event `EVT-1001`.

| Consumer group | Status |
| --- | --- |
| Payment | Consumed |
| Broadcast | Consumed |
| Email | Not yet consumed |
| Slack | Not yet consumed |

Kafka retains the event. Email and Slack can consume it later.

Payment's consumption does not delete the event for the other groups.

---

## 17. Configuration for independent delivery

### Producer configuration

```python
producer_config = {
    "bootstrap.servers": "kafka:9092",
    "acks": "all",
    "enable.idempotence": True
}
```

### Kafka topic configuration

```properties
replication.factor=3
min.insync.replicas=2
```

### Consumer configuration

For each of the four services:

```python
consumer_config = {
    "bootstrap.servers": "kafka:9092",
    "group.id": "email-group",
    "enable.auto.commit": False,
    "auto.offset.reset": "earliest"
}
```

Each service must have a different `group.id`.

Commit its offset only after successfully handling the event.

`auto.offset.reset=earliest` helps a new group with no valid committed offset start from the earliest retained event.

---

## 18. Conditions for the guarantee

This is the most important part of the answer.

| Condition | Why it matters |
| --- | --- |
| Durable producer publishing | Prevents acknowledged events from being easily lost |
| Replication | Protects against broker failures |
| Separate consumer groups | Gives each service independent progress |
| Appropriate retention | Keeps events available while consumers are offline |
| Correct offset management | Prevents skipping unprocessed events |
| Consumer recovery | Allows disconnected consumers to resume |
| Idempotency | Handles duplicate deliveries safely |

There is one subtle but important limitation:

Suppose Kafka retention is seven days and the Email Service remains offline for ten days.

The event might have expired before Email Service comes back.

Kafka cannot guarantee delivery of that event anymore.

Also, `acks=all` does not mean the producer waits for all four consumer groups to receive the event. It only concerns replication acknowledgements.

---

## 19. When retention is not enough

If your requirement is:

> Every event must eventually be delivered to all four consumer groups, even if a service remains offline beyond Kafka's retention period.

Then I would introduce a durable event archive or delivery ledger outside Kafka.

For example:

- PostgreSQL stores event delivery obligations and completion positions.
- Kafka transports events.
- Each consumer group independently tracks its progress.
- A recovery mechanism republishes missing events if Kafka retention has expired.

Alternatively, retain the original events in durable object storage and use it for replay.

This is a stronger architecture than relying on Kafka retention alone.

---

## 20. The precise architect answer

I would say:

> "Yes, Kafka supports at-least-once consumption independently across multiple consumer groups. Each group maintains its own committed offsets, so one consumer group's progress does not affect another. With durable producer publishing, replication, appropriate retention and correct offset management, we can ensure that each group can consume every retained event at least once, assuming eventual recovery and no loss of the retained data. If we need guarantees beyond Kafka's retention window, I would introduce an external durable event archive and replay mechanism."

**One final distinction to remember:** Kafka guarantees neither simultaneous delivery nor successful processing by all four services. It provides independent access to the retained event log, from which each group can consume and recover independently.

---

## 21. What to take away

- **`acks=all` means all currently required in-sync replicas acknowledge** — not every configured replica, and not every consumer.
- **`min.insync.replicas` is the availability/durability trade** — with replication factor 3 and minimum 2, the write succeeds with 2 ISR and fails with 1 ISR.
- **`acks=all` and `enable.idempotence` solve different problems** — durability of the Kafka write versus duplicate records from producer retries.
- **One business event topic with four consumer groups** is the default fan-out design; separate topics are for genuinely different business streams.
- **Transactional Outbox closes the database-and-Kafka dual-write gap**; CDC such as Debezium publishes from the outbox.
- **Commit offsets after successful processing**, and make every consumer idempotent because retries cause duplicates.
- **Retries and dead-letter topics are per consumer group.** A DLQ is not successful delivery — it needs recovery or business resolution.
- **Independent groups give independent progress, not guaranteed completion.** If the business requires all four to finish, add a workflow coordinator or orchestration.
- **The delivery guarantee is bounded by retention and configuration.** If services can be offline longer than retention, use an external durable event archive or delivery ledger.

---

---

## 22. References

Cited in the original notes:

- [Kafka Replication and High Availability | Conduktor](https://www.conduktor.io/glossary/kafka-replication-and-high-availability?utm_source=chatgpt.com) - Kafka replication, ISR and the three-broker example.
- `linkedin.com` - the consumer-group architecture and workflow-completion discussion.
- `sdcourse.substack.com` - the per-consumer retry and dead-letter topic flow.

On this site:

- [Day 3: Distributed Systems & Event-Driven Architecture](/system-design/08-distributed-systems-event-driven-architecture/) - the parent lesson on Kafka, delivery guarantees, idempotency, retries and the transactional outbox.
- [Caching Strategies in System Design](/system-design/07-caching-strategies/) - the companion-note format and the outbox mention in the invalidation section.

---

**Continue:** [The 20-Day Architecture Sprint](/system-design/00-course-map/) - Day 4, Database Architecture & Advanced PostgreSQL.

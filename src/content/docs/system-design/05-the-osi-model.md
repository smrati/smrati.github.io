---
title: The OSI Model
description: The seven layers of the OSI model, what each one is responsible for, and the four layers that matter for DevOps, Kubernetes and system design interviews
date: 2026-12-20
sidebar:
  order: 7
---

# The OSI Model

> **Audience:** A Python developer who keeps meeting the words "Layer 4" and "Layer 7" and wants the framework underneath them.

The **OSI model (Open Systems Interconnection model)** is a conceptual framework that explains how data travels from one computer to another over a network.

It divides network communication into **7 layers**, where each layer has a specific responsibility.

Think of it as a way of breaking down the complex process of network communication into smaller, understandable pieces.

A companion note to [the 20-Day Architecture Sprint](/system-design/00-course-map/) and to [Day 2: System Design Fundamentals](/system-design/03-system-design-fundamentals/), which is where the Layer 4 and Layer 7 vocabulary comes from.

---

## Table of Contents

1. [The 7 layers of the OSI model](#1-the-7-layers-of-the-osi-model)
2. [Real-world example: opening Google in your browser](#2-real-world-example-opening-google-in-your-browser)
3. [Why this matters for load balancing](#3-why-this-matters-for-load-balancing)
4. [What to remember for interviews](#4-what-to-remember-for-interviews)
5. [What to take away](#5-what-to-take-away)

---

## 1. The 7 layers of the OSI model

The stack runs from layer 7, where the application protocols live, down to layer 1, where the cables and radio waves are.

| # | Layer | What lives here | What it does |
| --- | --- | --- | --- |
| **7** | Application | HTTP, HTTPS, DNS, FTP | Your browser sends an HTTP request. |
| **6** | Presentation | Encryption, compression, encoding | TLS encryption, data encoding. |
| **5** | Session | Session establishment and management | Managing communication sessions. |
| **4** | Transport | TCP, UDP | Port numbers, reliable delivery. |
| **3** | Network | IP, routing | Finding the destination IP and route. |
| **2** | Data Link | Ethernet, MAC addresses | Communication within a local network. |
| **1** | Physical | Cables, signals, radio waves | Sending electrical or radio signals. |

A useful way to remember them:

| Layers | Job |
| --- | --- |
| Layers 1–3 | Moving data across networks. |
| Layer 4 | Managing end-to-end transport. |
| Layers 5–7 | Managing application communication. |

Read the first table downwards and you are following a request on its way out of your machine. Read it upwards and you are following the same request arriving somewhere else. The next section walks one request through all seven.

---

## 2. Real-world example: opening Google in your browser

Suppose you type `https://www.google.com` into Chrome.

Here's what happens:

| Layer | What happens |
| --- | --- |
| 7. Application | Browser creates an HTTP request. |
| 6. Presentation | Data encryption/encoding is handled. |
| 5. Session | Communication session is managed. |
| 4. Transport | TCP manages reliable delivery. |
| 3. Network | IP determines where packets need to go. |
| 2. Data Link | Ethernet/Wi-Fi handles local network delivery. |
| 1. Physical | Bits travel through cables or radio signals. |

The receiving server processes the data in the reverse direction.

```mermaid
flowchart TB
    subgraph Sender["Your machine - down the stack"]
        C7["7 Application"] --> C6["6 Presentation"]
        C6 --> C5["5 Session"]
        C5 --> C4["4 Transport"]
        C4 --> C3["3 Network"]
        C3 --> C2["2 Data Link"]
        C2 --> C1["1 Physical"]
    end
    subgraph Receiver["The receiving server - back up the stack"]
        S1["1 Physical"] --> S2["2 Data Link"]
        S2 --> S3["3 Network"]
        S3 --> S4["4 Transport"]
        S4 --> S5["5 Session"]
        S5 --> S6["6 Presentation"]
        S6 --> S7["7 Application"]
    end
    C1 --> S1
```

*Note: Real-world TCP/IP networking doesn't implement all seven OSI layers as separate components. The OSI model is primarily a conceptual reference.*

---

## 3. Why this matters for load balancing

If you have read [Layer 4 versus layer 7](/system-design/03-system-design-fundamentals/#layer-4-versus-layer-7) in Day 2, the terminology now has a home. "Layer 4" and "Layer 7" are not two unrelated products - they are two places in this stack, and the layer decides what information a load balancer gets to use.

| | Layer 4 | Layer 7 |
| --- | --- | --- |
| Layer in the OSI model | Transport Layer | Application Layer |
| Protocols | TCP / UDP | HTTP / HTTPS |
| The load balancer makes decisions using | IP addresses, ports and transport protocols | URLs, HTTP headers, hostnames and cookies |

That is the whole difference in one table: a Layer 4 load balancer decides from the transport-layer information, and a Layer 7 load balancer decides from the application-layer information. [the load balancing lab in Day 2](/system-design/03-system-design-fundamentals/#1-load-balancing) show what that difference buys you in practice.

---

## 4. What to remember for interviews

The OSI model is a conceptual networking framework, not a strict implementation blueprint.

You should particularly understand these four layers for DevOps, Kubernetes and system design interviews:

1. **Layer 2:** MAC addresses, Ethernet, switches.
2. **Layer 3:** IP addresses, routers, routing.
3. **Layer 4:** TCP, UDP, ports, L4 load balancing.
4. **Layer 7:** HTTP, HTTPS, reverse proxies, L7 load balancing.

**My suggestion:** Learn Layers 2, 3, 4 and 7 in depth first. They will help you understand Kubernetes networking, Docker networking, NGINX, Ingress, firewalls and load balancers.

---

## 5. What to take away

- **The OSI model is a conceptual framework, not an implementation blueprint.** Real-world TCP/IP networking doesn't implement all seven layers as separate components.
- **Seven layers, three jobs.** Layers 1–3 move data across networks, layer 4 manages end-to-end transport, and layers 5–7 manage application communication.
- **Layer 4 and Layer 7 load balancing are named after this stack.** Layer 4 decides on IP addresses, ports and transport protocols; Layer 7 decides on URLs, HTTP headers, hostnames and cookies.
- **For DevOps, Kubernetes and system design interviews, learn layers 2, 3, 4 and 7 first.** They are the ones behind Kubernetes networking, Docker networking, NGINX, Ingress, firewalls and load balancers.

---

**Related:** [Day 2: System Design Fundamentals](/system-design/03-system-design-fundamentals/) ·
[Day 2: System Design Fundamentals](/system-design/03-system-design-fundamentals/) ·
[Kubernetes: Services](/kubernetes/07-services/) ·
[Kubernetes: Ingress](/kubernetes/09-ingress/)

---
title: NGINX as a Reverse Proxy
description: How one public address reaches a frontend, an API and an AI service in separate containers - nginx.conf, Docker DNS, TLS termination, load balancing, and reverse versus forward proxy
date: 2026-12-20
sidebar:
  order: 8
---

# NGINX as a Reverse Proxy

> **Audience:** A Python developer who can build a FastAPI service and now has to put several of them behind one public address.

Let's understand **how NGINX Reverse Proxy works using a real-world production application architecture**, without relying on any company-specific examples.

Imagine you're building a customer support platform with the following components:

- Vue.js frontend.
- Python FastAPI backend.
- PostgreSQL database.
- AI service for processing user queries.
- File service for managing attachments.

You deploy these components in separate Docker containers.

The question is: **How does a user's browser communicate with all these services without knowing where each service is running?**

This is where NGINX Reverse Proxy becomes useful.

A companion note to [the 20-Day Architecture Sprint](/system-design/00-course-map/) and to [Day 2: System Design Fundamentals](/system-design/03-system-design-fundamentals/), which is where the load-balancing and reverse-proxy vocabulary comes from.

---

## Table of Contents

1. [Understanding the architecture](#1-understanding-the-architecture)
2. [Let's follow actual user requests](#2-lets-follow-actual-user-requests)
3. [Implementing this using NGINX](#3-implementing-this-using-nginx)
4. [How NGINX knows what `backend` means](#4-how-nginx-knows-what-backend-means)
5. [Where SSL/TLS termination fits](#5-where-ssltls-termination-fits)
6. [NGINX as a load balancer](#6-nginx-as-a-load-balancer)
7. [Reverse proxy vs forward proxy](#7-reverse-proxy-vs-forward-proxy)
8. [Test your understanding](#8-test-your-understanding)
9. [What should you learn next?](#9-what-should-you-learn-next)
10. [What to take away](#10-what-to-take-away)

---

## 1. Understanding the architecture

Imagine your application is available at:

`https://support.example.com`

A user opens this URL in their browser.

Behind the scenes, your architecture looks like this:

```mermaid
flowchart TB
    Browser["User's Browser - support.example.com"] --> NGINX["NGINX Reverse Proxy - entry point - port 443 HTTPS"]
    NGINX --> Frontend["Vue.js Frontend - port 3000"]
    NGINX --> Backend["FastAPI Backend - port 8000"]
    NGINX --> AI["AI Service - port 8001"]
    Backend --> PG[("PostgreSQL - port 5432")]
```

| Component | Where it sits |
| --- | --- |
| User's Browser | `support.example.com` |
| NGINX Reverse Proxy | Entry point, port 443 (HTTPS) |
| Vue.js Frontend | Port 3000 |
| FastAPI Backend | Port 8000 |
| AI Service | Port 8001 |
| PostgreSQL | Port 5432 |

PostgreSQL is accessed by the backend, not directly by the browser.

The important thing is that the user only knows one address:

`https://support.example.com`

The user doesn't need to know that FastAPI runs on port 8000 or the AI service runs on port 8001.

NGINX handles directing traffic to the right destination.

---

## 2. Let's follow actual user requests

Suppose a user performs three different actions.

### Scenario A: User opens the application

The browser sends:

```http
GET / HTTP/1.1
Host: support.example.com
```

NGINX receives this request and determines that `/` belongs to the frontend.

It forwards the request to:

`http://frontend:3000/`

The Vue.js frontend responds with the application HTML.

### Scenario B: User checks their support tickets

The frontend makes an API request:

```http
GET /api/tickets/123
Host: support.example.com
Authorization: Bearer <token>
```

NGINX sees `/api/` and forwards the request to:

`http://backend:8000/api/tickets/123`

FastAPI processes the request, queries PostgreSQL, and returns JSON.

NGINX forwards that response to the browser.

### Scenario C: User asks the AI assistant a question

The browser sends:

```http
POST /ai/chat
Content-Type: application/json

{
  "question": "Summarize my open tickets"
}
```

NGINX sees `/ai/` and forwards the request to:

`http://ai-service:8001/ai/chat`

The AI service processes the request and returns the response.

### How NGINX decides where to send requests

| Request | Routes to |
| --- | --- |
| `GET /` | Frontend :3000 |
| `/api/tickets/123` | FastAPI :8000 |
| `/ai/chat` | AI Service :8001 |

This is called **request routing**.

NGINX isn't executing your business logic. It decides where the incoming HTTP request should go.

---

## 3. Implementing this using NGINX

Imagine all three services are running in Docker containers on the same Docker network.

You configure NGINX using a file called `nginx.conf`.

```nginx
server {
    listen 80;

    server_name support.example.com;

    # Frontend
    location / {
        proxy_pass http://frontend:3000;
    }

    # Backend API
    location /api/ {
        proxy_pass http://backend:8000;
    }

    # AI service
    location /ai/ {
        proxy_pass http://ai-service:8001;
    }
}
```

Let's understand the important parts.

### A. Server block

```nginx
server {
    listen 80;
    server_name support.example.com;
}
```

This tells NGINX:

- Listen for incoming HTTP requests on port 80.
- Handle requests for `support.example.com`.

### B. Location block

```nginx
location /api/ {
    proxy_pass http://backend:8000;
}
```

This tells NGINX:

"When a request comes in whose path starts with `/api/`, forward it to the backend service."

### C. Proxy pass

```nginx
proxy_pass http://backend:8000;
```

This specifies the destination of the request.

One important detail: the trailing slash in `proxy_pass` can change how NGINX forwards the original URI.

In this example, because there is no trailing slash after port 8000, `/api/tickets/123` retains its original path when forwarded.

---

## 4. How NGINX knows what `backend` means

You might have noticed:

```nginx
proxy_pass http://backend:8000;
```

Where did `backend` come from?

We're using Docker Compose.

Docker Compose creates a network where containers can communicate using their service names.

For example:

```yaml
services:

  nginx:
    image: nginx:latest
    ports:
      - "80:80"
    volumes:
      - ./nginx.conf:/etc/nginx/conf.d/default.conf
    depends_on:
      - frontend
      - backend
      - ai-service

  frontend:
    image: my-frontend
    expose:
      - "3000"

  backend:
    image: my-backend
    expose:
      - "8000"

  ai-service:
    image: my-ai-service
    expose:
      - "8001"
```

Docker's internal DNS resolves:

- `frontend` → frontend container IP
- `backend` → backend container IP
- `ai-service` → AI container IP

NGINX can communicate with these containers without knowing their actual IP addresses.

This is one of the reasons reverse proxies work so well with containerized applications.

---

## 5. Where SSL/TLS termination fits

Let's extend our example to HTTPS.

Instead of:

```text
Browser → NGINX (HTTP) → Backend
```

We use:

```text
Browser → NGINX (HTTPS) → Backend (HTTP)
```

NGINX configuration:

```nginx
server {
    listen 443 ssl;

    server_name support.example.com;

    ssl_certificate /etc/nginx/certs/cert.pem;
    ssl_certificate_key /etc/nginx/certs/private.key;

    location /api/ {
        proxy_pass http://backend:8000;
    }
}
```

The process:

1. Browser establishes an encrypted HTTPS connection with NGINX.
2. NGINX decrypts the incoming request.
3. NGINX routes it to FastAPI.
4. FastAPI processes the request.
5. NGINX sends the response back to the browser over HTTPS.

This is TLS termination at NGINX.

**Security consideration:** If NGINX forwards plain HTTP to the backend, traffic between them is not encrypted. Production environments may use HTTPS between NGINX and backend services as well. This is called TLS re-encryption.

---

## 6. NGINX as a load balancer

NGINX is not just a reverse proxy. It can also act as a load balancer.

Suppose your FastAPI application becomes popular and you deploy three backend instances:

- Backend 1
- Backend 2
- Backend 3

You can configure NGINX like this:

```nginx
upstream backend_servers {
    server backend1:8000;
    server backend2:8000;
    server backend3:8000;
}

server {
    listen 80;

    location /api/ {
        proxy_pass http://backend_servers;
    }
}
```

Now NGINX can distribute incoming API requests across these three backend instances.

By default, NGINX uses weighted round-robin distribution for this upstream configuration.

```mermaid
flowchart TB
    NGINX["NGINX - Reverse Proxy + Load Balancer"] --> B1["Backend 1 - port 8000"]
    NGINX --> B2["Backend 2 - port 8000"]
    NGINX --> B3["Backend 3 - port 8000"]
```

---

## 7. Reverse proxy vs forward proxy

One final concept worth understanding.

| Forward Proxy | Reverse Proxy |
| --- | --- |
| Sits in front of clients | Sits in front of servers |
| Represents clients | Represents backend servers |
| Controls outgoing client traffic | Controls incoming application traffic |
| Can hide client identities | Can hide backend infrastructure |

Examples:

- Forward proxy: A company routes employees' internet traffic through a proxy server.
- Reverse proxy: An application routes all incoming traffic through NGINX before reaching backend services.

---

## 8. Test your understanding

Four questions. The quiz below checks itself.

<div class="quiz" data-answers="b,b,a,b">
	<fieldset class="quiz__q">
		<legend><strong>Q1.</strong> A user visits <code>/api/tickets</code>. Which component decides that this request should go to FastAPI?</legend>
		<label><input type="radio" name="q1" value="a"> Vue.js</label>
		<label><input type="radio" name="q1" value="b"> NGINX</label>
		<label><input type="radio" name="q1" value="c"> PostgreSQL</label>
	</fieldset>
	<fieldset class="quiz__q">
		<legend><strong>Q2.</strong> Why does the browser not need to know that FastAPI runs on port 8000?</legend>
		<label><input type="radio" name="q2" value="a"> Because PostgreSQL hides it</label>
		<label><input type="radio" name="q2" value="b"> Because NGINX acts as the single public entry point</label>
		<label><input type="radio" name="q2" value="c"> Because Docker exposes every port publicly</label>
	</fieldset>
	<fieldset class="quiz__q">
		<legend><strong>Q3.</strong> You deploy three instances of FastAPI. Can NGINX distribute requests among them?</legend>
		<label><input type="radio" name="q3" value="a"> Yes</label>
		<label><input type="radio" name="q3" value="b"> No</label>
	</fieldset>
	<fieldset class="quiz__q">
		<legend><strong>Q4.</strong> Does NGINX execute the business logic of your FastAPI application?</legend>
		<label><input type="radio" name="q4" value="a"> Yes</label>
		<label><input type="radio" name="q4" value="b"> No, it forwards requests to the application</label>
	</fieldset>
	<div class="quiz__bar">
		<button type="button" class="quiz__check">Check my answers</button>
		<span class="quiz__count" aria-live="polite">0/4 answered</span>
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

1. **B** - NGINX examines the URL path and applies its location routing rules.
2. **B** - The browser communicates with the public NGINX address. NGINX
   handles internal routing.
3. **A** - NGINX supports upstream groups that distribute requests across
   multiple backend instances.
4. **B** - FastAPI executes business logic. NGINX handles proxying, routing
   and potentially load balancing.

---

## 9. What should you learn next?

For production-level deployments and Kubernetes interviews, I'd suggest this progression:

1. NGINX as a reverse proxy.
2. NGINX as a load balancer.
3. NGINX Ingress Controller in Kubernetes.
4. Kubernetes Services (ClusterIP, NodePort, LoadBalancer).
5. How external traffic enters a Kubernetes cluster.

Two of those already have pages here: [Ingress](/kubernetes/09-ingress/) and [Services](/kubernetes/07-services/).

**A particularly useful hands-on exercise:** Build this architecture locally using Docker Compose (Vue.js + FastAPI + PostgreSQL + NGINX), then migrate the same architecture to Kubernetes. This will connect networking theory with actual deployment experience.

---

## 10. What to take away

- **One public address.** The user only knows `https://support.example.com`. NGINX decides where each request goes.
- **Routing is by path.** `GET /` goes to the frontend on port 3000, `/api/` to FastAPI on port 8000, `/ai/` to the AI service on port 8001. That is request routing.
- **NGINX does not run your business logic.** It decides where the incoming HTTP request should go; FastAPI and the AI service do the work.
- **The trailing slash in `proxy_pass` matters.** With no trailing slash after port 8000, `/api/tickets/123` retains its original path when forwarded.
- **Service names are the addresses.** Docker Compose DNS resolves `frontend`, `backend` and `ai-service` to container IPs, so NGINX never needs the actual IP addresses.
- **TLS termination happens at NGINX.** The browser speaks HTTPS to NGINX and NGINX speaks HTTP to the backend - which is unencrypted, and TLS re-encryption is the production answer.
- **NGINX is also a load balancer.** An `upstream` group distributes requests across backend instances, weighted round-robin by default.
- **A reverse proxy sits in front of servers; a forward proxy sits in front of clients.**

---

**Related:** [Day 2: System Design Fundamentals](/system-design/03-system-design-fundamentals/) ·
[The OSI Model](/system-design/05-the-osi-model/) ·
[Kubernetes: Services](/kubernetes/07-services/) ·
[Kubernetes: Ingress](/kubernetes/09-ingress/)

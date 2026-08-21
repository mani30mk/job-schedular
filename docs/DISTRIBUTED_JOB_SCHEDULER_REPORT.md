# Distributed Job Scheduler — Technical Report & Assignment Submission

> **Project Title:** Production-Grade Distributed Job Scheduling Platform  
> **GitHub Repository:** [https://github.com/mani30mk/job-schedular](https://github.com/mani30mk/job-schedular)  
> **Tech Stack:** Node.js, Express, TypeScript, MongoDB (Mongoose), Redis (ioredis), React, Vite, Socket.io, Recharts, Vitest  
> **Repository Deliverables:** System Architecture, ER Diagram, Database Design, API Reference, Concurrency & Reliability Analysis, Design Decisions, Automated Test Suite  

---

## Table of Contents

1. [Executive Summary & System Architecture](#1-executive-summary--system-architecture)
2. [Database Design & ER Diagram](#2-database-design--er-diagram)
3. [Core Capabilities & Job Lifecycle](#3-core-capabilities--job-lifecycle)
4. [Concurrency, Atomic Claiming & Reliability](#4-concurrency-atomic-claiming--reliability)
5. [Worker Pool, Heartbeats & Graceful Shutdown](#5-worker-pool-heartbeats--graceful-shutdown)
6. [REST API Documentation](#6-rest-api-documentation)
7. [Frontend Dashboard & Observability](#7-frontend-dashboard--observability)
8. [Architectural Decisions & Trade-Offs](#8-architectural-decisions--trade-offs)
9. [Automated Testing & Verification](#9-automated-testing--verification)
10. [Setup & Deployment Guide](#10-setup--deployment-guide)

---

## 1. Executive Summary & System Architecture

The **Distributed Job Scheduler** is a high-throughput, fault-tolerant background job execution platform designed to execute asynchronous tasks across horizontally scalable worker instances.

### 1.1 Architecture Diagram

```mermaid
graph TB
    subgraph ClientLayer["🖥️ Frontend & Clients"]
        Dashboard["React + Vite Dashboard<br/>(Socket.io Realtime + 3s Polling Fallback)"]
    end

    subgraph APILayer["⚡ REST API Cluster (Express + TypeScript)"]
        Router["Express Router & Middleware<br/>(Auth, TenantScope, Zod)"]
        AuthMod["Auth Module (JWT)"]
        ProjMod["Projects & Queues Module"]
        JobMod["Jobs & DLQ Module"]
        Supervisor["Stale-Worker Recovery Loop<br/>(Independent 30s Supervisor)"]
        SocketServer["Socket.io Server<br/>(@socket.io/redis-adapter)"]
    end

    subgraph DataLayer["💾 Shared Data & Coordination Layer"]
        MongoDB[("MongoDB 7.0<br/>• Users & Projects<br/>• Queues & RetryPolicies<br/>• Jobs & JobExecutions<br/>• DLQ & Heartbeats")]
        Redis[("Redis 7.0<br/>• SET NX EX Pre-Locks<br/>• Sliding-Window Rate Limiting<br/>• Pub/Sub Event Broadcast")]
    end

    subgraph WorkerLayer["⚙️ Distributed Worker Pool (N Replicas)"]
        W1["Worker Instance 1<br/>(Poll / Claim / Execute / Heartbeat)"]
        W2["Worker Instance 2<br/>(Poll / Claim / Execute / Heartbeat)"]
        WN["Worker Instance N<br/>(Auto-scaled via Docker)"]
    end

    Dashboard <-->|REST API + WebSockets| APILayer
    APILayer <-->|Mongoose ODM| MongoDB
    APILayer <-->|ioredis / Socket Adapter| Redis
    WorkerLayer <-->|Atomic findOneAndUpdate| MongoDB
    WorkerLayer <-->|Distributed Locks & Pub/Sub| Redis
```

### 1.2 Component Responsibilities

1. **API Server (`server/src/server.ts`)**:
   - Manages authentication, tenant isolation, and CRUD operations for projects, queues, and jobs.
   - Enforces request validation via Zod schemas.
   - Runs an independent supervisor process for stale worker recovery.
   - Emits real-time state changes to connected clients over Socket.io.

2. **Background Workers (`server/src/worker/index.ts`)**:
   - Autonomous Node.js processes running concurrently.
   - Polls MongoDB queues and atomically claims jobs via a 3-phase locking mechanism.
   - Executes jobs with bounded concurrency limits.
   - Dispatches heartbeats every 10s and manages graceful shutdown on SIGTERM/SIGINT.

3. **Data & Cache Layer**:
   - **MongoDB**: Primary document store with transactional cascades, compound indexing for O(1) job claims, and TTL auto-expiring heartbeat logs.
   - **Redis**: Low-latency distributed locks (`SET NX EX`), sliding-window rate limiters, and Pub/Sub event broadcasting across worker instances.

4. **Web Dashboard (`client/src/`)**:
   - Interactive UI providing queue management, job dispatching, live worker telemetry, execution history inspection, and Dead Letter Queue management.

---

## 2. Database Design & ER Diagram

### 2.1 Entity Relationship Diagram

```mermaid
erDiagram
    USERS ||--o{ PROJECTS : "owns (1:N)"
    PROJECTS ||--o{ QUEUES : "contains (1:N)"
    QUEUES ||--|| RETRY_POLICIES : "configures (1:1)"
    QUEUES ||--o{ JOBS : "enqueues (1:N)"
    JOBS ||--o{ JOB_EXECUTIONS : "records attempts (1:N)"
    WORKERS ||--o{ JOBS : "claims & runs (1:N)"
    WORKERS ||--o{ JOB_EXECUTIONS : "executes (1:N)"
    WORKERS ||--o{ WORKER_HEARTBEATS : "dispatches (1:N)"
    QUEUES ||--o{ DEAD_LETTER_QUEUE : "captures failed (1:N)"
    JOBS ||--o| DEAD_LETTER_QUEUE : "exhausted to (1:1)"

    USERS {
        ObjectId _id PK
        String email UK "Unique indexed email"
        String password "Bcrypt hash"
        String name
        String role "admin | user"
        Date createdAt
        Date updatedAt
    }

    PROJECTS {
        ObjectId _id PK
        String name
        String description
        ObjectId userId FK "Indexed reference to Users"
        Date createdAt
        Date updatedAt
    }

    QUEUES {
        ObjectId _id PK
        String name
        ObjectId projectId FK "Indexed reference to Projects"
        String description
        Number concurrency "Max concurrent jobs per worker"
        Boolean isPaused "Pause/Resume flag"
        Number priority "Queue priority weight"
        ObjectId retryPolicyId FK "Reference to RetryPolicy"
        Number rateLimitPerMinute "Sliding-window limit"
        Date createdAt
        Date updatedAt
    }

    RETRY_POLICIES {
        ObjectId _id PK
        ObjectId queueId FK "Reference to Queue"
        String strategy "fixed | linear | exponential"
        Number baseDelay "Initial delay in ms"
        Number maxDelay "Upper bound delay in ms"
        Number maxRetries "Maximum execution retries"
        Boolean jitter "Random ±25% dispersion"
        Date createdAt
        Date updatedAt
    }

    JOBS {
        ObjectId _id PK
        ObjectId queueId FK "Indexed reference to Queues"
        String type "immediate | delayed | scheduled | recurring | batch"
        String status "queued | scheduled | claimed | running | completed | failed | dead"
        String name
        Mixed payload "Arbitrary task data or webhook config"
        Number priority "Job-level priority (higher = first)"
        Date run_at "Target execution timestamp"
        String cronExpression "Cron syntax for recurring tasks"
        ObjectId workerId FK "Assigned Worker"
        Date claimedAt
        Date startedAt
        Date completedAt
        Number attemptCount "Number of executions attempted"
        Number maxRetries "Retry ceiling"
        String idempotencyKey UK "Unique sparse index"
        Mixed result "Execution output"
        String error "Last failure message"
        Date createdAt
        Date updatedAt
    }

    JOB_EXECUTIONS {
        ObjectId _id PK
        ObjectId jobId FK "Indexed reference to Jobs"
        ObjectId workerId FK "Reference to Worker"
        Number attempt "Attempt number (1, 2, 3...)"
        String status "running | completed | failed"
        Date startedAt
        Date finishedAt
        Number duration "Duration in ms"
        Mixed result "Execution response"
        String error "Stack trace / error message"
        Date createdAt
    }

    WORKERS {
        ObjectId _id PK
        String name UK "Unique worker identifier"
        String hostname "Host machine name"
        Number pid "Process ID"
        String status "idle | active | dead"
        Number currentJobs "Active job counter"
        Number maxConcurrency "Concurrency limit"
        Date lastHeartbeat "Latest ping timestamp"
        Date startedAt
        Date stoppedAt
        Date createdAt
        Date updatedAt
    }

    WORKER_HEARTBEATS {
        ObjectId _id PK
        ObjectId workerId FK "Reference to Worker"
        Number currentJobs
        Number memoryUsage "Heap usage in MB"
        Number cpuUsage "CPU load average"
        Date timestamp "TTL index (expires in 24 hours)"
    }

    DEAD_LETTER_QUEUE {
        ObjectId _id PK
        ObjectId originalJobId FK "Reference to Job"
        ObjectId queueId FK "Reference to Queue"
        String name
        String type
        Mixed payload
        String error "Terminal failure reason"
        Number attemptCount "Total failed attempts"
        Date failedAt
        Date retriedAt
        Boolean isRetried "Replay status flag"
        Date createdAt
    }
```

### 2.2 Schema Normalization & Indexing Strategy

| Collection | Key Index | Type | Purpose |
|---|---|---|---|
| `jobs` | `{ queueId: 1, status: 1, priority: -1, run_at: 1 }` | Compound | **The Critical Claim Index**: Allows workers to query and claim the next highest priority due job in O(log N) time. |
| `jobs` | `{ idempotencyKey: 1 }` | Unique Sparse | Guarantees strict at-most-once job creation without indexing null values. |
| `jobs` | `{ workerId: 1, status: 1 }` | Compound | Fast retrieval of stuck jobs during worker crash recovery and graceful shutdown. |
| `job_executions` | `{ jobId: 1, attempt: 1 }` | Compound | Provides instant chronological execution audit trails per job. |
| `worker_heartbeats`| `{ timestamp: 1 }` | TTL (86400s) | MongoDB engine automatically purges heartbeat documents older than 24 hours. |
| `queues` | `{ projectId: 1, name: 1 }` | Unique Compound | Enforces unique queue identifiers within a single project. |
| `users` | `{ email: 1 }` | Unique | High-performance user authentication lookup. |

### 2.3 Cascading Deletion & Transactional Integrity
When a parent entity (such as a Project or Queue) is deleted, all dependent resources (Queues, Jobs, Executions, DLQ records, and Retry Policies) are deleted within a **MongoDB Session Transaction** (`session.withTransaction`). This ensures atomic all-or-nothing execution with zero risk of orphaned documents.

---

## 3. Core Capabilities & Job Lifecycle

### 3.1 Supported Job Types

1. **Immediate Jobs**: Enqueued with `status: 'queued'` and `run_at: new Date()`, processed immediately by the next available worker.
2. **Delayed Jobs**: Enqueued with `status: 'scheduled'` and `run_at: Date.now() + delayMs`.
3. **Scheduled Jobs**: Enqueued with `status: 'scheduled'` and a specific future ISO timestamp `runAt`. A supervisor loop promotes them to `queued` once `run_at <= Date.now()`.
4. **Recurring (Cron) Jobs**: Created with a standard 5 or 6-field cron expression. Workers utilize `croner` with distributed locks to spawn concrete job instances while preventing duplicate spawns.
5. **Batch Jobs**: Bulk-ingested via a single REST payload (up to 1,000 jobs) inserted atomically via `Job.insertMany`.

### 3.2 Job Lifecycle State Machine

```
   ┌────────────────────────────────────────────────────────┐
   │                                                        │
   ▼                                                        │
[Queued] ──(Promote)──► [Scheduled]                         │ (Manual Retry)
   │                           │                            │
   │ (Worker Claim)            │ (run_at <= now)            │
   ▼                           ▼                            │
[Claimed] ◄────────────────────┘                            │
   │                                                        │
   │ (Start Execution)                                      │
   ▼                                                        │
[Running] ───────────► [Completed] ─────────────────────────┤
   │                                                        │
   │ (Execution Error)                                      │
   ▼                                                        │
[Failed] ──(Retries Remaining)──► (Calculate Backoff Delay) ─┘
   │
   │ (Retries Exhausted)
   ▼
[Dead] ──► Moved to Dead Letter Queue (DLQ)
   │
   └──────► (Manual DLQ Replay) ──► New [Queued] Job Instance
```

### 3.3 State Machine Validation Guard
All updates pass through a Mongoose hook (`server/src/utils/jobStateMachine.ts`) that enforces valid transitions. Any illegal transition (e.g. `completed → running`) is rejected with an HTTP `409 INVALID_STATE_TRANSITION`.

---

## 4. Concurrency, Atomic Claiming & Reliability

### 4.1 Three-Phase Atomic Claim Protocol

To eliminate race conditions and avoid double execution across dozens of parallel workers, the platform implements a high-performance 3-phase claiming protocol:

```
[Worker Loop]
      │
      ▼
1. FIND CANDIDATE ────► MongoDB findOne({ status: 'queued', run_at: <= now })
      │                 Sort by priority DESC, run_at ASC (Read-only, non-blocking)
      ▼
2. REDIS PRE-LOCK ────► Redis SET lock:job:<id> <workerId> EX 15 NX
      │                 • If lock failed: Another worker is claiming it → SKIP IMMEDIATELY
      │                 • If lock acquired: Proceed to state mutation
      ▼
3. ATOMIC MUTATION ───► MongoDB findOneAndUpdate({ _id: id, status: 'queued' },
                        { $set: { status: 'claimed', workerId, claimedAt } })
                        • Atomically locks document at database level
                        • Guarantees exactly one winner
```

### 4.2 Retry Strategies with Jitter

When a job fails, the next execution timestamp is calculated according to the queue's retry policy:

- **Fixed Delay**: $\text{Delay} = \text{BaseDelay}$
- **Linear Backoff**: $\text{Delay} = \text{BaseDelay} \times \text{Attempt}$
- **Exponential Backoff**: $\text{Delay} = \text{BaseDelay} \times 2^{\text{Attempt}}$
- **Full Jitter**: Applies a random dispersion of $\pm 25\%$ to the calculated delay to prevent thundering herd problems on downstream services.
- **Max Delay Cap**: All computed delays are capped at `maxDelay`.

### 4.3 Rate Limiting & Distributed Locking
- **Sliding-Window Rate Limiter**: Implemented via Redis sorted sets (`ZADD` / `ZREMRANGEBYSCORE`). Ensures queues never exceed `rateLimitPerMinute`.
- **Distributed Locking**: Redis `SET NX EX` wrapper (`redisLock.withLock`) coordinates recurring cron job evaluation and scheduled job promotions across multiple worker instances.

---

## 5. Worker Pool, Heartbeats & Graceful Shutdown

### 5.1 Heartbeat Monitoring & Stale Worker Recovery

```
Worker Process                             API Server (Independent Supervisor)
  │                                                      │
  ├─ Send Heartbeat (every 10s)                          ├─ Runs every 30s
  │  (Updates CPU, Memory, Jobs)                         │  (Independent of workers)
  │                                                      │
  ▼                                                      ▼
[Worker Record Updated]                     [Scan: lastHeartbeat < now - 60s]
                                                         │
                                             ┌───────────┴───────────┐
                                             ▼                       ▼
                                      Worker: 'dead'           Worker: 'dead'
                                    Job in 'claimed'         Job in 'running'
                                             │                       │
                                             ▼                       ▼
                                     Requeue Immediately    Calculate Backoff /
                                     (No attempt penalty)   Move to DLQ if max retries
```

### 5.2 Graceful Shutdown Handling

On receiving `SIGTERM` or `SIGINT`:
1. **Stop Polling**: Worker stops pulling new jobs from queues.
2. **In-Flight Drain**: Waits up to 30s for active jobs to finish.
3. **Emergency Requeue**: If any jobs remain running after the timeout, they are requeued to MongoDB.
4. **Deregistration**: Marks worker status as `dead` and cleanly closes database and Redis connections.

---

## 6. REST API Documentation

All protected routes require `Authorization: Bearer <token>`.

### 6.1 Authentication (`/api/auth`)

- `POST /api/auth/register` — Register new user (`name`, `email`, `password`).
- `POST /api/auth/login` — Authenticate and receive `accessToken` & `refreshToken`.
- `POST /api/auth/refresh` — Issue fresh access token from refresh token.

### 6.2 Projects (`/api/projects`)

- `POST /api/projects` — Create project.
- `GET /api/projects` — List user projects (paginated).
- `GET /api/projects/:id` — Retrieve project metadata.
- `PATCH /api/projects/:id` — Update project.
- `DELETE /api/projects/:id` — Cascade delete project and all associated queues & jobs.

### 6.3 Queues (`/api/queues` & `/api/projects/:id/queues`)

- `POST /api/projects/:id/queues` — Create queue with custom concurrency, priority, rate limits, and retry policy.
- `GET /api/projects/:id/queues` — List queues in project.
- `GET /api/queues/:id` — Get queue details.
- `PATCH /api/queues/:id` — Update queue (pause/resume, concurrency limit).
- `DELETE /api/queues/:id` — Cascade delete queue.
- `GET /api/queues/:id/stats` — Real-time queue breakdown (jobs count, success rate, avg duration).
- `GET /api/queues/:id/throughput` — Hourly throughput data for charts.

### 6.4 Jobs (`/api/jobs` & `/api/queues/:id/jobs`)

- `POST /api/queues/:id/jobs` — Create job (`immediate`, `delayed`, `scheduled`, `recurring`, `batch`). Supports `Idempotency-Key` header.
- `GET /api/jobs` — Filter jobs by `status`, `queue_id`, `type` with pagination.
- `GET /api/jobs/:id` — Job details including payload and result.
- `GET /api/jobs/:id/executions` — Chronological execution audit trail.
- `POST /api/jobs/:id/retry` — Manually retry a failed/completed job.
- `GET /api/stats/overview` — Dashboard summary metrics.

### 6.5 Workers (`/api/workers`)

- `GET /api/workers` — List all registered workers and statuses.
- `GET /api/workers/:id` — Worker details and active metrics.
- `GET /api/workers/:id/heartbeats` — Historical CPU/Memory telemetry.

### 6.6 Dead Letter Queue (`/api/dlq`)

- `GET /api/dlq` — List terminal failures (filter by pending/retried).
- `GET /api/dlq/count` — Active DLQ job count.
- `POST /api/dlq/:id/retry` — Replay job from DLQ.

---

## 7. Frontend Dashboard & Observability

The web dashboard is built using **React 18, TypeScript, and Vite**, featuring a responsive dark mode interface with:

1. **Dashboard Overview**:
   - Real-time metric cards (Total Jobs, Completed, Running, Queued, Failed, DLQ, Active Workers).
   - Recharts visual charts for 24-hour job throughput and status distributions.
2. **Queue Manager**:
   - Create, edit, pause/resume queues, and adjust concurrency and rate limits on the fly.
3. **Job Explorer**:
   - Multi-filter table (`status`, `type`, `queue`), pagination, manual retry buttons, and modal inspector for raw payloads, results, and step-by-step execution histories.
4. **Worker Fleet Monitor**:
   - Visual load meters ($Current / Max$), hostnames, PIDs, uptime, and live heartbeat indicators.
5. **Dead Letter Queue Hub**:
   - Error inspect modal and one-click replay action to requeue failed tasks.
6. **Real-Time Synchronization**:
   - Direct Socket.io push notifications backed by Redis Pub/Sub, paired with a 3-second polling fallback.

---

## 8. Architectural Decisions & Trade-Offs

| # | Decision | Selected Approach | Alternative Considered | Trade-Off & Rationale |
|---|---|---|---|---|
| 1 | **Database Choice** | MongoDB (`findOneAndUpdate`) | PostgreSQL (`FOR UPDATE SKIP LOCKED`) | MERN stack with document-level atomicity. Combined with Redis pre-locks, provides equivalent concurrency safety. |
| 2 | **Process Architecture** | Independent Worker Processes | In-Process Background Workers | Separates HTTP traffic from compute-heavy execution. Allows workers to be scaled independently (`--scale worker=5`). |
| 3 | **Retry Policy Scope** | Per-Queue Policy | Per-Job Policy | Enforces consistent queue semantics; individual jobs can override `maxRetries`. |
| 4 | **Execution Engine** | Simulated Engine + HTTP Webhooks | Pure Mock Function | Supports both simulated tests with configurable delays/failure rates and real HTTP Webhook endpoints with timeout aborts. |
| 5 | **Realtime Updates** | Socket.io + Redis Pub/Sub + Polling Fallback | Pure Polling or Pure WebSocket | Redis Pub/Sub broadcasts state changes across multi-instance API deployments; polling ensures connectivity even behind strict corporate proxies. |
| 6 | **Heartbeat Retention** | MongoDB TTL Index (24h) | Manual Cron Deletion Script | Native database auto-purging requires zero maintenance overhead and prevents unbounded collection growth. |

---

## 9. Automated Testing & Verification

The project includes an automated test suite implemented with **Vitest and Supertest**:

### 9.1 Concurrency Verification (`server/tests/concurrency.test.ts`)
- Simulates **10 parallel workers racing to claim 20 queued jobs simultaneously**.
- **Result:** Exactly 20 unique claims made. Zero double-claims. Zero remaining queued jobs.

### 9.2 Retry Policy Verification (`server/tests/retry.test.ts`)
- Validates mathematical correctness of Fixed, Linear, and Exponential backoff formulas.
- Validates `maxDelay` ceiling enforcement and random jitter dispersion.

### 9.3 API Integration Tests (`server/tests/api.test.ts`)
- Comprehensive coverage of Auth, Tenant Scoping, Project CRUD, Queue Pause/Resume, Job creation for all 5 types, and Health endpoints.

```bash
# Run all tests
cd server && npm test
```

```text
 ✓ tests/retry.test.ts (5 tests)
 ✓ tests/concurrency.test.ts (2 tests)
 ✓ tests/api.test.ts (14 tests)

Test Files  3 passed (3)
     Tests  21 passed (21)
```

---

## 10. Setup & Deployment Guide

### Option A: Complete Docker Compose Deployment (Recommended)

Spins up MongoDB, Redis, API Server, 3 Worker instances, and React Client:

```bash
# 1. Clone & start cluster
docker-compose up --build

# 2. Scale worker instances dynamically
docker-compose up --scale worker=5
```

- **Frontend Dashboard:** http://localhost:3000
- **API Server:** http://localhost:5000
- **Health Check:** http://localhost:5000/api/health

### Option B: Local Development

```bash
# Terminal 1: Databases
docker run -d -p 27017:27017 -e MONGO_INITDB_ROOT_USERNAME=admin -e MONGO_INITDB_ROOT_PASSWORD=password123 mongo:7
docker run -d -p 6379:6379 redis:7-alpine

# Terminal 2: API Server
cd server
npm install
cp .env.example .env
npm run dev

# Terminal 3: Worker Process
cd server
npm run dev:worker

# Terminal 4: Frontend Client
cd client
npm install
npm run dev
```

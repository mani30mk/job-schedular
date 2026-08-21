# Distributed Job Scheduler — Architecture

## System Overview

```
┌──────────────────────────────────────────────────────────────────┐
│                         CLIENTS                                   │
│    ┌──────────────────────────────────────────────────────┐       │
│    │           React Dashboard (Vite)                      │       │
│    │   Login │ Dashboard │ Queues │ Jobs │ Workers │ DLQ   │       │
│    └────────────────────────┬─────────────────────────────┘       │
│                             │ Socket.io (WebSocket) + 3s Polling  │
├─────────────────────────────┼────────────────────────────────────┤
│                     REST API & SOCKET SERVER                      │
│    ┌────────────────────────┴─────────────────────────────┐       │
│    │         Express + Socket.io + TypeScript             │       │
│    │                                                        │       │
│    │  ┌─────────┐ ┌──────────┐ ┌──────┐ ┌──────┐ ┌─────┐ │       │
│    │  │  Auth   │ │ Projects │ │Queues│ │ Jobs │ │ DLQ │ │       │
│    │  │ (JWT)   │ │  CRUD    │ │ CRUD │ │ CRUD │ │     │ │       │
│    │  └─────────┘ └──────────┘ └──────┘ └──────┘ └─────┘ │       │
│    │                                                        │       │
│    │  Middleware: Auth │ TenantScope │ Zod │ ErrorHandler   │       │
│    │  Pub/Sub: Redis Adapter (EventBridge for Realtime)     │       │
│    └────────────────────────┬─────────────────────────────┘       │
│                             │                                     │
├─────────────────────────────┼────────────────────────────────────┤
│                      DATA LAYER                                   │
│    ┌────────────────────────┴─────────────────────────────┐       │
│    │                                                        │       │
│    │  ┌─────────────┐         ┌──────────────┐             │       │
│    │  │   MongoDB    │         │    Redis      │             │       │
│    │  │              │         │               │             │       │
│    │  │ • Users      │         │ • Dist. locks │             │       │
│    │  │ • Projects   │         │ • Rate limits │             │       │
│    │  │ • Queues     │         │ • Heartbeats  │             │       │
│    │  │ • Jobs       │         │   (fast path) │             │       │
│    │  │ • Executions │         │               │             │       │
│    │  │ • Workers    │         └──────────────┘             │       │
│    │  │ • DLQ        │                                       │       │
│    │  └─────────────┘                                       │       │
│    └────────────────────────────────────────────────────────┘       │
│                                                                    │
├──────────────────────────────────────────────────────────────────┤
│                    WORKER POOL (N instances)                      │
│    ┌──────────────────────────────────────────────────────┐       │
│    │              Worker Process (Node.js)                  │       │
│    │                                                        │       │
│    │  ┌──────────────┐  ┌───────────────┐  ┌────────────┐ │       │
│    │  │ Polling Loop │  │ Job Executor  │  │ Heartbeat  │ │       │
│    │  │ (1-2s)       │  │               │  │ (10s)      │ │       │
│    │  │              │  │ Claim → Run → │  │            │ │       │
│    │  │ findOneAnd   │  │ Complete/Fail │  │ Register   │ │       │
│    │  │ Update       │  │ → Retry/DLQ   │  │ Deregister │ │       │
│    │  └──────────────┘  └───────────────┘  └────────────┘ │       │
│    │                                                        │       │
│    │  ┌────────────────┐  ┌──────────────────────────────┐ │       │
│    │  │ Retry Strategy │  │ Graceful Shutdown             │ │       │
│    │  │ Fixed/Linear/  │  │ SIGTERM → finish jobs → exit │ │       │
│    │  │ Exponential    │  └──────────────────────────────┘ │       │
│    │  └────────────────┘                                    │       │
│    └──────────────────────────────────────────────────────┘       │
│     × N (scaled via docker-compose --scale worker=N)              │
└──────────────────────────────────────────────────────────────────┘
```

## Component Responsibilities

### Dashboard (React)
- Talks only to the REST API — never touches DB directly
- Polls every 3s for live data
- Pages: Login, Dashboard, Projects, Queues, Jobs, Workers, DLQ

### API Server (Express + TypeScript)
- Handles auth, validation, and CRUD for all entities
- Writes jobs into MongoDB — does NOT execute them
- Provides stats aggregation endpoints for the dashboard

### MongoDB
- Source of truth for all data
- Atomic `findOneAndUpdate` enables safe concurrent job claiming
- Compound index on `(queueId, status, priority, run_at)` for fast claim queries
- TTL index on heartbeats for automatic cleanup

### Redis
- Distributed locks (SET NX EX) for cross-worker coordination
- Per-queue sliding-window rate limiting
- Used to prevent duplicate cron job spawning

### Worker Pool
- Independent process(es) — separate entrypoint from API
- Polls MongoDB for jobs, atomically claims them
- Executes jobs with configurable concurrency
- Sends heartbeats every 10s
- Handles graceful shutdown (SIGTERM → drain → exit)
- Spawns recurring job instances via croner

## Key Design Decision: MongoDB vs PostgreSQL

The spec originally called for PostgreSQL's `SELECT ... FOR UPDATE SKIP LOCKED`. We use MongoDB's `findOneAndUpdate` instead, which provides document-level atomicity — only one worker can win the update for any given job. Combined with Redis distributed locks for queue-level coordination, this achieves equivalent safety guarantees.

## Deployment

All services are containerized and orchestrated via Docker Compose:
```bash
docker-compose up --build
docker-compose up --scale worker=5  # scale to 5 workers
```

## Stale Worker Recovery (API Server)

Dead-worker detection runs **independently in the API server process** (not inside any worker). This guarantees stuck jobs get requeued even if all workers crash simultaneously.

```
API Server
  └── setInterval(30s)
       └── detectAndRecoverStaleWorkers()
            ├── Find workers with lastHeartbeat > 60s ago
            ├── Mark them as 'dead'
            └── Requeue their claimed/running jobs → 'queued'
```

This is also triggered during `GET /api/workers` (dashboard refresh).

## Job State Machine Guard

Every `findOneAndUpdate` on the Job model passes through a Mongoose pre-hook that validates the transition against a finite state machine (`jobStateMachine.ts`):

```
Allowed transitions:
  queued    → claimed, scheduled
  scheduled → queued
  claimed   → running, queued
  running   → completed, failed, queued
  completed → queued (manual retry)
  failed    → queued (retry), dead (DLQ)
  dead      → queued (DLQ retry)
```

Illegal transitions (e.g. `completed → running`) throw `409 INVALID_STATE_TRANSITION`.

## Tenant Isolation

MongoDB has no native row-level security. The `tenantScope` middleware enforces ownership checks on every resource-specific route:

```
Request → authMiddleware → tenantScope(resourceType) → controller
                              │
                              ├── 'project': Project.userId === req.userId
                              ├── 'queue':   Queue → Project.userId === req.userId
                              └── 'job':     Job → Queue → Project.userId === req.userId
```

Cross-tenant access returns `403 FORBIDDEN`.

## Idempotency

End-to-end duplicate prevention:
1. **HTTP layer**: `Idempotency-Key` header on `POST /queues/:id/jobs`
2. **Application layer**: `idempotencyKey` field in request body
3. **Database layer**: Unique sparse index on `jobs.idempotencyKey`

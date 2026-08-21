# Distributed Job Scheduler

> **GitHub Repository:** [https://github.com/mani30mk/job-schedular](https://github.com/mani30mk/job-schedular)

A production-grade distributed job scheduling system built with the MERN stack (MongoDB, Express, React, Node.js) plus Redis for distributed coordination.

## Features

- **5 Job Types**: Immediate, Delayed, Scheduled, Recurring (cron), Batch
- **Atomic Job Claiming**: MongoDB `findOneAndUpdate` ensures no double-execution
- **3 Retry Strategies**: Fixed, Linear, Exponential backoff (with jitter)
- **Dead Letter Queue**: Failed jobs are captured and retryable from the dashboard
- **Worker Pool**: Independent worker processes with configurable concurrency
- **Heartbeat Monitoring**: Workers send heartbeats; stale workers are detected and their jobs requeued
- **Graceful Shutdown**: SIGTERM → drain in-flight jobs → exit cleanly
- **Rate Limiting**: Per-queue Redis-based sliding window rate limiter
- **Distributed Locks**: Redis locks for cross-worker coordination
- **Real-time Dashboard**: React frontend with Socket.io push updates + live polling fallback, charts, and status monitoring
- **Event-Driven Pub/Sub**: Redis Pub/Sub adapter broadcasts worker job transitions across multi-instance API deployments
- **Three-Phase Atomic Claiming**: Redis SET NX EX pre-locking (SKIP LOCKED equivalent) + MongoDB `findOneAndUpdate`
- **JWT Authentication**: Access + refresh token pattern
- **Docker Compose**: One command to run the entire system
- **Transactional Cascade Deletes**: MongoDB sessions prevent orphaned records
- **Job State Machine Guard**: Rejects illegal status transitions at the data layer
- **Independent Stale-Worker Recovery**: API server detects dead workers even if all workers crash
- **Tenant Isolation**: MongoDB RLS-equivalent — ownership checks on all resource routes
- **Idempotency-Key HTTP Header**: End-to-end duplicate prevention via header + DB index

## Tech Stack

| Layer | Technology |
|---|---|
| Backend | Node.js + Express + TypeScript |
| Database | MongoDB (Mongoose) |
| Cache/Locks | Redis (ioredis) |
| Auth | JWT (access + refresh tokens) |
| Worker | Separate Node.js process, same codebase |
| Cron | croner |
| Frontend | React + TypeScript + Vite |
| Charts | Recharts |
| Validation | Zod |
| Testing | Vitest + Supertest |
| Containerization | Docker Compose |

## Quick Start

### Prerequisites
- Node.js 18+
- MongoDB (or Docker)
- Redis (or Docker)

### Option 1: Docker Compose (Recommended)

```bash
docker-compose up --build
```

This starts:
- **MongoDB** on port 27017
- **Redis** on port 6379
- **API Server** on port 5000
- **3 Worker instances**
- **React Dashboard** on port 3000

Scale workers:
```bash
docker-compose up --scale worker=5
```

### Option 2: Local Development

```bash
# Terminal 1: Start MongoDB & Redis (via Docker or locally)
docker run -d -p 27017:27017 -e MONGO_INITDB_ROOT_USERNAME=admin -e MONGO_INITDB_ROOT_PASSWORD=password123 mongo:7
docker run -d -p 6379:6379 redis:7-alpine

# Terminal 2: API Server
cd server
npm install
cp .env.example .env
npm run dev

# Terminal 3: Worker
cd server
npm run dev:worker

# Terminal 4: Frontend
cd client
npm install
npm run dev
```

- Dashboard: http://localhost:5173
- API: http://localhost:5000
- Health check: http://localhost:5000/api/health

## API Documentation

### Auth
| Method | Endpoint | Description |
|---|---|---|
| POST | `/api/auth/register` | Register a new user |
| POST | `/api/auth/login` | Login and get tokens |
| POST | `/api/auth/refresh` | Refresh access token |

### Projects
| Method | Endpoint | Description |
|---|---|---|
| POST | `/api/projects` | Create project |
| GET | `/api/projects` | List projects (paginated) |
| GET | `/api/projects/:id` | Get project by ID |
| PATCH | `/api/projects/:id` | Update project |
| DELETE | `/api/projects/:id` | Delete project (cascades) |

### Queues
| Method | Endpoint | Description |
|---|---|---|
| POST | `/api/projects/:id/queues` | Create queue in project |
| GET | `/api/projects/:id/queues` | List queues in project |
| GET | `/api/queues/:id` | Get queue by ID |
| PATCH | `/api/queues/:id` | Update queue (pause/resume, concurrency) |
| DELETE | `/api/queues/:id` | Delete queue (cascades) |
| GET | `/api/queues/:id/stats` | Get queue statistics |
| GET | `/api/queues/:id/throughput` | Get throughput data for charts |

### Jobs
| Method | Endpoint | Description |
|---|---|---|
| POST | `/api/queues/:id/jobs` | Create job (immediate/delayed/scheduled/recurring/batch) |
| GET | `/api/jobs` | List jobs (filter by status, queue, type; paginated) |
| GET | `/api/jobs/:id` | Get job details |
| GET | `/api/jobs/:id/executions` | Get execution history |
| POST | `/api/jobs/:id/retry` | Manually retry a job |
| GET | `/api/stats/overview` | Dashboard overview stats |

### Workers
| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/workers` | List all workers |
| GET | `/api/workers/:id` | Get worker details |
| GET | `/api/workers/:id/heartbeats` | Get heartbeat history |

### Dead Letter Queue
| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/dlq` | List DLQ entries |
| GET | `/api/dlq/count` | Get DLQ count |
| POST | `/api/dlq/:id/retry` | Retry from DLQ |

### All endpoints require JWT authentication (except `/api/auth/*` and `/api/health`).
Pagination: `?page=1&limit=20`
Error format: `{ error: { code, message, details? } }`

## Testing

```bash
cd server

# Run all tests
npm test

# Run specific test suites
npx vitest run tests/concurrency.test.ts   # Atomic claiming test
npx vitest run tests/retry.test.ts          # Retry strategy tests
npx vitest run tests/api.test.ts            # API integration tests
```

## Project Structure

```
job-schedular/
├── docker-compose.yml
├── server/
│   ├── src/
│   │   ├── config/          # DB, Redis, env validation
│   │   ├── models/          # Mongoose schemas (9 models)
│   │   ├── middleware/      # Auth, validation, error handling, tenant isolation
│   │   ├── modules/         # Feature modules (auth, projects, queues, jobs, workers, dlq)
│   │   ├── worker/          # Worker process (claim, execute, retry, heartbeat, shutdown)
│   │   ├── utils/           # Redis lock, rate limiter, pagination, logger, state machine
│   │   ├── app.ts           # Express setup
│   │   └── server.ts        # API entrypoint
│   └── tests/               # Concurrency, retry, and API tests
├── client/
│   └── src/
│       ├── api/             # Axios client with JWT interceptors
│       ├── context/         # Auth context
│       ├── components/      # Layout, Sidebar, Header
│       ├── pages/           # Dashboard, Projects, Queues, Jobs, Workers, DLQ
│       └── hooks/           # usePolling
└── docs/
    ├── DISTRIBUTED_JOB_SCHEDULER_REPORT.md  # Complete Technical & Assignment Report
    ├── architecture.md                      # System architecture + recovery + tenant isolation
    ├── er-diagram.md                        # Mermaid ER diagram & index definitions
    └── design-decisions.md                  # 13 trade-offs + locked decisions + glossary
```

## Job Lifecycle

```
Queued → Scheduled → Claimed → Running → Completed
                         ↓         ↓
                      Failed → (retry) → Queued
                         ↓
                   Dead Letter Queue (retries exhausted)
```

## License

MIT

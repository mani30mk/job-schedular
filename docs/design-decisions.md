# Design Decisions

## 1. MongoDB instead of PostgreSQL

**Decision**: Use MongoDB's `findOneAndUpdate` instead of PostgreSQL's `SELECT ... FOR UPDATE SKIP LOCKED`.

**Reasoning**: The user requested a MERN stack. MongoDB's `findOneAndUpdate` is atomic at the document level — when two workers race for the same job, only one succeeds. This is combined with Redis distributed locks for extra safety at the queue level.

**Trade-off**: PostgreSQL's `SKIP LOCKED` is slightly more efficient under very high contention because losing workers skip immediately instead of the MongoDB driver serializing operations. However, for the scale this project targets (hundreds of jobs/second, not millions), MongoDB's approach is equally safe and performant.

## 2. Separate Worker Process

**Decision**: Worker is a separate Node.js entrypoint (`src/worker/index.ts`) from the API server (`src/server.ts`), sharing the same codebase.

**Reasoning**: This is what "distributed" means — the API and workers can be scaled independently. Docker Compose can run `--scale worker=5` without affecting the API. It also demonstrates clear separation of concerns (API handles HTTP, workers handle execution).

## 3. Retry Policy per Queue (not per Job)

**Decision**: `RetryPolicy` is a 1-to-1 relationship with `Queue`. Jobs inherit their queue's retry policy.

**Reasoning**: Per-queue policies are simpler and sufficient for most use cases. All jobs in an "email-notifications" queue should retry the same way. Per-job overrides would add complexity without proportional value. The `maxRetries` field on individual jobs allows limited per-job customization.

## 4. Simulated Job Execution

**Decision**: Jobs execute via a configurable simulation (delay + random success/failure) rather than actual HTTP webhooks.

**Reasoning**: This makes the system immediately demonstrable without requiring external services. The payload can control behavior:
- `{ "duration": 2000 }` — simulate a 2s task
- `{ "failRate": 0.5 }` — 50% chance of failure (great for testing retries)
- `{ "error": "custom error" }` — always fail

The architecture supports adding real webhook execution later by modifying `executeJob.ts`.

## 5. Event-Driven Realtime with Socket.io + Redis Pub/Sub (with Polling Fallback)

**Decision**: Real-time push updates via Socket.io backed by `@socket.io/redis-adapter` and Redis Pub/Sub, with 3-second HTTP polling as a resilient network fallback.

**Reasoning**: Workers publish `job-updates` events to Redis on state changes. The API server cluster subscribes and broadcasts `job:state_changed` to connected React clients. If WebSockets are blocked by proxies or disconnected, polling guarantees zero data staleness.

## 6. Redis for Locks and Rate Limiting (not just MongoDB)

**Decision**: Use Redis for distributed locks and rate limiting even though MongoDB exists.

**Reasoning**:
- **Distributed locks**: Redis's `SET NX EX` is purpose-built for this. Used to prevent duplicate cron job spawning and coordinate queue-level operations.
- **Rate limiting**: Redis's sorted sets enable efficient sliding-window rate limiting without hammering MongoDB.
- MongoDB is optimized for document persistence, not high-frequency ephemeral operations.

## 7. TTL Index for Heartbeat Cleanup

**Decision**: `WorkerHeartbeat` has a MongoDB TTL index (`expireAfterSeconds: 86400`) that auto-deletes records older than 24 hours.

**Reasoning**: Without this, the heartbeats collection grows unbounded. The spec specifically warns about this. MongoDB's TTL index handles it automatically without a separate cleanup job.

## 8. Job Status as String Enum (not separate tables)

**Decision**: `job.status` is a string enum on the job document rather than a separate state table.

**Reasoning**: MongoDB doesn't have native enums, but Mongoose schema validation enforces the allowed values. Keeping status on the job document means the critical claim query (`findOneAndUpdate` with `status: 'queued'`) reads a single collection, maximizing query performance.

## 9. Cascade Deletion Strategy

**Decision**: Deleting a project cascades to queues → jobs → executions → DLQ. Implemented in application code, not database-level cascades.

**Reasoning**: MongoDB doesn't have built-in cascading. The application code explicitly deletes related documents in parallel for performance. This also allows us to log the cascade for audit purposes if needed.

## 10. Idempotency Keys

**Decision**: Jobs have an optional `idempotencyKey` field with a unique sparse index.

**Reasoning**: Prevents duplicate job creation — critical for recurring jobs where the scheduler might run twice. The sparse index means only non-null keys are enforced as unique, so most jobs (without keys) don't pay the index cost.

## 11. Transactional Cascade Deletes

**Decision**: Wrap cascade deletions (project → queues → jobs → executions → DLQ) in a MongoDB session/transaction.

**Reasoning**: Previously, cascades ran across multiple parallel `deleteMany` calls without transactional safety. If the process crashed mid-cascade, orphaned records (e.g. jobs without a queue, executions without a job) would be left behind. Using `session.withTransaction()` guarantees all-or-nothing deletion — either everything is cleaned up, or nothing is.

**Trade-off**: Requires a MongoDB replica set (transactions aren't available on standalone instances). For local development without a replica set, the transaction will error. Docker Compose already provisions MongoDB as a replica set, so this is a non-issue in the intended deployment path.

## 12. Two-Phase Claim/Start Split

**Decision**: Separate the job claim (`claimed` status) from job start (`running` status) into two explicit phases in `executeJob.ts`.

**Reasoning**: The original implementation collapsed claim and start — a job jumped from `claimed` to `running` in one motion. This made it impossible to distinguish two different failure modes:
- **Claimed but never started**: Worker died right after claiming, before any execution began. Recovery: immediately requeue — no side effects occurred.
- **Started but never finished**: Worker died mid-execution. Recovery: requeue, but the job may have partial side effects.

The stale-worker recovery process can now treat these two cases differently in the future (e.g. requiring manual intervention for `running` jobs with side effects).

## 13. Explicit State Machine Guard

**Decision**: Add a `pre('findOneAndUpdate')` Mongoose middleware hook that validates every status transition against a finite state machine map (`jobStateMachine.ts`).

**Reasoning**: Without this, an illegal transition (e.g. `completed → running`) would silently succeed — the `findOneAndUpdate` would happily update the status field to any string in the enum. The state machine guard catches this at the data layer, throwing a `409 INVALID_STATE_TRANSITION` error before the update reaches MongoDB. This is cheap insurance against a bug quietly corrupting job state.

**Trade-off**: Adds one extra read query per status update (to fetch current status). At the scale this project targets, the overhead is negligible — and the safety is worth it.

---

## Locked Decisions

The following decisions are settled and not to be relitigated:

| # | Decision | Rationale Reference |
|---|---|---|
| 1 | MongoDB over PostgreSQL | Decision #1 — `findOneAndUpdate` atomicity is sufficient |
| 3 | Retry policy per-queue, not per-job | Decision #3 — `maxRetries` on individual jobs provides per-job override |
| 4 | Simulated execution, not real webhooks | Decision #4 — demonstrability over production completeness |
| 5 | Polling over WebSockets | Decision #5 — can upgrade later without touching data layer |
| 8 | Status as string enum, not separate table | Decision #8 — single-collection claim query performance |

---

## Glossary

| Term | Meaning | Disambiguation |
|---|---|---|
| **`scheduled` (status)** | A job status — the job has a future `run_at` and hasn't been promoted to `queued` yet | Not the same as the `scheduled` job type |
| **`scheduled` (job type)** | A job type — created with a specific datetime via `runAt` field | Not the same as the `scheduled` status; a job can have type `scheduled` and status `queued` after promotion |
| **`claimed`** | A worker has locked the job via `findOneAndUpdate` — no other worker can touch it | Distinct from `running` — the worker has the lock but hasn't started execution yet |
| **`running`** | The worker is actively executing the job's payload | Distinct from `claimed` — execution has begun |
| **`dead`** | Job that has exhausted all retries and been moved to the Dead Letter Queue | The `dead` status on a job document; the DLQ is a separate collection that stores the full context |
| **Retry policy** | Configuration object (strategy, baseDelay, maxDelay, maxRetries, jitter) — 1-to-1 with a Queue | Jobs inherit their queue's retry policy; `maxRetries` on the job allows per-job override |
| **Idempotency key** | A unique identifier preventing duplicate job creation | Can be set via the `idempotencyKey` body field or the `Idempotency-Key` HTTP header |

# ER Diagram — MongoDB Collections

```mermaid
erDiagram
    USERS {
        ObjectId _id PK
        String email UK
        String password
        String name
        String role
        Date createdAt
        Date updatedAt
    }

    PROJECTS {
        ObjectId _id PK
        String name
        String description
        ObjectId userId FK
        Date createdAt
        Date updatedAt
    }

    QUEUES {
        ObjectId _id PK
        String name
        ObjectId projectId FK
        String description
        Number concurrency
        Boolean isPaused
        Number priority
        ObjectId retryPolicyId FK
        Number rateLimitPerMinute
        Date createdAt
        Date updatedAt
    }

    RETRY_POLICIES {
        ObjectId _id PK
        ObjectId queueId FK
        String strategy
        Number baseDelay
        Number maxDelay
        Number maxRetries
        Boolean jitter
        Date createdAt
        Date updatedAt
    }

    JOBS {
        ObjectId _id PK
        ObjectId queueId FK
        String type
        String status
        String name
        Mixed payload
        Number priority
        Date run_at
        String cronExpression
        ObjectId workerId FK
        Date claimedAt
        Date startedAt
        Date completedAt
        Number attemptCount
        Number maxRetries
        String idempotencyKey UK
        Mixed result
        String error
        Date createdAt
        Date updatedAt
    }

    JOB_EXECUTIONS {
        ObjectId _id PK
        ObjectId jobId FK
        ObjectId workerId FK
        Number attempt
        String status
        Date startedAt
        Date finishedAt
        Number duration
        Mixed result
        String error
        Date createdAt
    }

    WORKERS {
        ObjectId _id PK
        String name UK
        String hostname
        Number pid
        String status
        Number currentJobs
        Number maxConcurrency
        Date lastHeartbeat
        Date startedAt
        Date stoppedAt
        Date createdAt
        Date updatedAt
    }

    WORKER_HEARTBEATS {
        ObjectId _id PK
        ObjectId workerId FK
        Number currentJobs
        Number memoryUsage
        Number cpuUsage
        Date timestamp
    }

    DEAD_LETTER_QUEUE {
        ObjectId _id PK
        ObjectId originalJobId FK
        ObjectId queueId FK
        String name
        String type
        Mixed payload
        String error
        Number attemptCount
        Date failedAt
        Date retriedAt
        Boolean isRetried
        Date createdAt
    }

    USERS ||--o{ PROJECTS : "owns"
    PROJECTS ||--o{ QUEUES : "contains"
    QUEUES ||--|| RETRY_POLICIES : "has"
    QUEUES ||--o{ JOBS : "contains"
    JOBS ||--o{ JOB_EXECUTIONS : "has attempts"
    WORKERS ||--o{ JOBS : "claims"
    WORKERS ||--o{ JOB_EXECUTIONS : "executes"
    WORKERS ||--o{ WORKER_HEARTBEATS : "sends"
    JOBS ||--o| DEAD_LETTER_QUEUE : "moved to"
    QUEUES ||--o{ DEAD_LETTER_QUEUE : "contains"
```

## Key Indexes

| Collection | Index | Purpose |
|---|---|---|
| `jobs` | `{ queueId: 1, status: 1, priority: -1, run_at: 1 }` | The claim query — most critical index |
| `jobs` | `{ idempotencyKey: 1 }` (unique, sparse) | Prevent duplicate job creation |
| `jobs` | `{ workerId: 1, status: 1 }` | Find jobs by worker for graceful shutdown |
| `job_executions` | `{ jobId: 1, attempt: 1 }` | Execution history lookup |
| `worker_heartbeats` | `{ timestamp: 1 }` (TTL: 24h) | Auto-cleanup old heartbeats |
| `worker_heartbeats` | `{ workerId: 1, timestamp: -1 }` | Recent heartbeats per worker |
| `users` | `{ email: 1 }` (unique) | Login lookup |
| `queues` | `{ projectId: 1, name: 1 }` (unique) | Unique queue names per project |
| `projects` | `{ userId: 1, name: 1 }` (unique) | Unique project names per user |

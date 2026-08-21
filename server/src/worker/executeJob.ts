import { Job, IJob, JobExecution, DeadLetterQueue } from '../models';
import { calculateNextRunAt, getRetryPolicyForQueue } from './retryStrategy';
import { rateLimiter } from '../utils/rate-limiter';
import { Queue } from '../models';
import { logger } from '../utils/logger';
import { publishJobStateChange } from '../websocket/eventBridge';

/**
 * Execute a claimed job.
 * Handles the full lifecycle: running → completed/failed → retry/DLQ
 */
export async function executeJob(job: IJob, workerId: string): Promise<void> {
  const startTime = Date.now();

  // ── Phase 1: Record intent (still in 'claimed' state) ──────────────
  // If the worker crashes here, the job stays 'claimed' — recoverable differently
  // from a job that was already 'running'.
  const execution = await JobExecution.create({
    jobId: job._id,
    workerId,
    attempt: job.attemptCount + 1,
    status: 'running',
    startedAt: new Date(),
  });

  // ── Phase 2: Transition claimed → running ──────────────────────────
  // Only now does the job become 'running'. A separate recovery process
  // can detect jobs stuck in 'claimed' (worker died before reaching here)
  // vs. 'running' (worker died mid-execution).
  await Job.findByIdAndUpdate(job._id, {
    $set: {
      status: 'running',
      startedAt: new Date(),
      attemptCount: job.attemptCount + 1,
    },
  });

  // Publish: claimed → running
  await publishJobStateChange({
    jobId: job._id.toString(),
    queueId: job.queueId.toString(),
    from: 'claimed',
    to: 'running',
    workerId,
    timestamp: new Date().toISOString(),
  });

  try {
    // Check rate limit for the queue
    const queue = await Queue.findById(job.queueId);
    if (queue && queue.rateLimitPerMinute > 0) {
      const { allowed } = await rateLimiter.checkLimit(
        `queue:${queue._id}`,
        queue.rateLimitPerMinute
      );
      if (!allowed) {
        // Rate limited — put back in queue with a small delay
        logger.warn(`Rate limited — requeueing job ${job._id}`, {
          queueId: queue._id.toString(),
        });
        await Job.findByIdAndUpdate(job._id, {
          $set: {
            status: 'queued',
            workerId: null,
            claimedAt: null,
            startedAt: null,
            run_at: new Date(Date.now() + 5000), // retry in 5s
          },
          $inc: { attemptCount: -1 }, // don't count this as an attempt
        });
        await JobExecution.findByIdAndDelete(execution._id);
        return;
      }
    }

    // --- Simulate job execution ---
    // In a real system, this would be:
    // - An HTTP webhook call to a user-defined URL
    // - A function/script execution
    // - A message publish to another queue
    // Here we simulate with payload-configurable behavior.
    const result = await simulateJobExecution(job);

    // Success: mark completed
    const duration = Date.now() - startTime;

    await Promise.all([
      Job.findByIdAndUpdate(job._id, {
        $set: {
          status: 'completed',
          completedAt: new Date(),
          result,
          error: null,
        },
      }),
      JobExecution.findByIdAndUpdate(execution._id, {
        $set: {
          status: 'completed',
          finishedAt: new Date(),
          duration,
          result,
        },
      }),
    ]);

    logger.info(`Job completed: ${job._id} (${job.name}) in ${duration}ms`);

    // Publish: running → completed
    await publishJobStateChange({
      jobId: job._id.toString(),
      queueId: job.queueId.toString(),
      from: 'running',
      to: 'completed',
      workerId,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    const duration = Date.now() - startTime;
    const errorMessage = (error as Error).message;

    // Update execution record
    await JobExecution.findByIdAndUpdate(execution._id, {
      $set: {
        status: 'failed',
        finishedAt: new Date(),
        duration,
        error: errorMessage,
      },
    });

    logger.warn(`Job failed: ${job._id} (${job.name}) — ${errorMessage}`);

    // Check if retries are exhausted
    const currentAttempt = job.attemptCount + 1;

    if (currentAttempt >= job.maxRetries) {
      // Move to DLQ
      await Promise.all([
        Job.findByIdAndUpdate(job._id, {
          $set: {
            status: 'dead',
            error: errorMessage,
            completedAt: new Date(),
          },
        }),
        DeadLetterQueue.create({
          originalJobId: job._id,
          queueId: job.queueId,
          name: job.name,
          type: job.type,
          payload: job.payload,
          error: errorMessage,
          attemptCount: currentAttempt,
        }),
      ]);

      logger.error(`Job moved to DLQ: ${job._id} (${job.name}) after ${currentAttempt} attempts`);

      // Publish: running → dead
      await publishJobStateChange({
        jobId: job._id.toString(),
        queueId: job.queueId.toString(),
        from: 'running',
        to: 'dead',
        workerId,
        timestamp: new Date().toISOString(),
      });
    } else {
      // Retry: calculate next run_at based on retry policy
      const retryPolicy = await getRetryPolicyForQueue(job.queueId.toString());

      const nextRunAt = retryPolicy
        ? calculateNextRunAt(retryPolicy, currentAttempt)
        : new Date(Date.now() + 5000); // fallback: 5s

      await Job.findByIdAndUpdate(job._id, {
        $set: {
          status: 'queued',
          workerId: null,
          claimedAt: null,
          startedAt: null,
          run_at: nextRunAt,
          error: errorMessage,
        },
      });

      logger.info(
        `Job queued for retry: ${job._id} attempt ${currentAttempt + 1}/${job.maxRetries}, next run at ${nextRunAt.toISOString()}`
      );

      // Publish: running → queued (retry)
      await publishJobStateChange({
        jobId: job._id.toString(),
        queueId: job.queueId.toString(),
        from: 'running',
        to: 'queued',
        workerId,
        timestamp: new Date().toISOString(),
      });
    }
  }
}

/**
 * Execute job based on payload:
 * - Real Webhook: { url: "https://api.example.com/endpoint", method: "POST", data: { ... } }
 * - Simulated task: { duration: 2000, failRate: 0.2 }
 * - Forced failure: { error: "Database timeout" }
 */
async function simulateJobExecution(job: IJob): Promise<Record<string, any>> {
  const payload = job.payload || {};

  // 1. Real HTTP Webhook Dispatch
  if (payload.url || payload.webhook) {
    const targetUrl = payload.url || payload.webhook;
    const method = (payload.method || 'POST').toUpperCase();
    const timeout = payload.timeout || 15000;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);

    try {
      const fetchResponse = await fetch(targetUrl, {
        method,
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'JobScheduler-Worker/1.0',
          ...(payload.headers || {}),
        },
        body: method !== 'GET' && method !== 'HEAD'
          ? JSON.stringify(payload.data || payload.body || {})
          : undefined,
        signal: controller.signal,
      });
      clearTimeout(timer);

      const responseText = await fetchResponse.text();
      let responseBody: any;
      try {
        responseBody = JSON.parse(responseText);
      } catch {
        responseBody = responseText.slice(0, 500); // truncate long text
      }

      if (!fetchResponse.ok) {
        throw new Error(`Webhook failed with HTTP ${fetchResponse.status}: ${fetchResponse.statusText}`);
      }

      return {
        type: 'webhook',
        url: targetUrl,
        method,
        status: fetchResponse.status,
        statusText: fetchResponse.statusText,
        response: responseBody,
        executedAt: new Date().toISOString(),
      };
    } catch (err: any) {
      clearTimeout(timer);
      throw new Error(err.name === 'AbortError' ? `Webhook timed out after ${timeout}ms` : err.message);
    }
  }

  // 2. Simulated Execution
  const duration = payload.duration || Math.floor(Math.random() * 1000) + 300;
  await new Promise((resolve) => setTimeout(resolve, duration));

  // Force failure
  if (payload.error) {
    throw new Error(payload.error);
  }

  // Random failure rate
  const failRate = payload.failRate ?? 0.05;
  if (Math.random() < failRate) {
    throw new Error(`Simulated failure (failRate: ${failRate})`);
  }

  return {
    type: 'simulation',
    message: 'Job executed successfully',
    executedAt: new Date().toISOString(),
    durationMs: duration,
  };
}

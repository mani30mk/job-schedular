import { env } from '../config/env';
import { connectDB, disconnectDB } from '../config/db';
import { getRedis, disconnectRedis } from '../config/redis';
import { claimJob, promoteScheduledJobs } from './claimJob';
import { executeJob } from './executeJob';
import { sendHeartbeat, registerWorker } from './heartbeat';
import { setupGracefulShutdown } from './gracefulShutdown';
import { redisLock } from '../utils/redis-lock';
import { Job } from '../models';
import { Cron } from 'croner';
import { logger } from '../utils/logger';
import { v4 as uuidv4 } from 'uuid';

/**
 * Worker Process — Independent from the API server.
 * 
 * Responsibilities:
 * 1. Poll for jobs and claim them atomically
 * 2. Execute claimed jobs with concurrency limit
 * 3. Send heartbeats every 10s
 * 4. Promote scheduled jobs that are now due
 * 5. Spawn recurring (cron) job instances
 * 6. Handle graceful shutdown
 */

// In-memory state
let isPolling = true;
let activeJobs = 0;
let pollInterval: NodeJS.Timeout | null = null;
let heartbeatInterval: NodeJS.Timeout | null = null;
let workerId = '';

const workerName = `worker-${uuidv4().slice(0, 8)}`;

async function main() {
  logger.info(`\n⚙️  Starting worker: ${workerName}`);

  // Connect to databases
  await connectDB();
  getRedis();

  // Register this worker
  workerId = await registerWorker(workerName, env.WORKER_MAX_CONCURRENCY);

  // Setup graceful shutdown
  setupGracefulShutdown(
    workerId,
    () => { isPolling = false; },
    () => activeJobs,
    async () => {
      if (pollInterval) clearInterval(pollInterval);
      if (heartbeatInterval) clearInterval(heartbeatInterval);
      await disconnectDB();
      await disconnectRedis();
    }
  );

  // Start heartbeat
  heartbeatInterval = setInterval(async () => {
    await sendHeartbeat(workerId, activeJobs);
  }, env.WORKER_HEARTBEAT_INTERVAL);

  // Send initial heartbeat
  await sendHeartbeat(workerId, 0);

  // Start the polling loop
  logger.info(`🔄 Polling every ${env.WORKER_POLL_INTERVAL}ms (max concurrency: ${env.WORKER_MAX_CONCURRENCY})`);

  pollInterval = setInterval(async () => {
    if (!isPolling) return;

    try {
      // Promote scheduled jobs (one worker does this using a lock)
      await redisLock.withLock('promote-scheduled-jobs', async () => {
        await promoteScheduledJobs();
      }, 10);

      // Spawn recurring job instances (using lock to prevent duplicates)
      await redisLock.withLock('spawn-recurring-jobs', async () => {
        await spawnRecurringJobs();
      }, 10);

      // Claim and execute jobs up to concurrency limit
      while (isPolling && activeJobs < env.WORKER_MAX_CONCURRENCY) {
        const job = await claimJob(workerId);

        if (!job) {
          // No jobs available
          break;
        }

        // Execute the job asynchronously (don't await — allows concurrency)
        activeJobs++;
        executeJob(job, workerId)
          .catch((err) => {
            logger.error(`Unexpected error executing job ${job._id}`, {
              error: (err as Error).message,
            });
          })
          .finally(() => {
            activeJobs--;
          });
      }
    } catch (error) {
      logger.error('Error in polling loop', {
        error: (error as Error).message,
      });
    }
  }, env.WORKER_POLL_INTERVAL);

  logger.info('✅ Worker is running and polling for jobs\n');
}

/**
 * Spawn job instances for recurring (cron) jobs that are due.
 * Uses croner to calculate next run times.
 */
async function spawnRecurringJobs(): Promise<void> {
  try {
    const recurringJobs = await Job.find({
      type: 'recurring',
      status: 'scheduled',
      cronExpression: { $ne: null },
    });

    for (const recurringJob of recurringJobs) {
      try {
        const cron = new Cron(recurringJob.cronExpression!);
        const nextRun = cron.nextRun();

        if (!nextRun) continue;

        // Check if it's time to spawn a new instance
        const now = new Date();
        const timeDiff = nextRun.getTime() - now.getTime();

        // If the next run is within the poll interval, spawn it
        if (timeDiff <= env.WORKER_POLL_INTERVAL) {
          // Use idempotency to prevent double-spawning
          const idempotencyKey = `recurring:${recurringJob._id}:${nextRun.toISOString()}`;

          const existingJob = await Job.findOne({ idempotencyKey });
          if (!existingJob) {
            await Job.create({
              queueId: recurringJob.queueId,
              type: 'immediate',
              status: 'queued',
              name: `${recurringJob.name} [${nextRun.toISOString()}]`,
              payload: recurringJob.payload,
              priority: recurringJob.priority,
              run_at: nextRun,
              maxRetries: recurringJob.maxRetries,
              idempotencyKey,
            });

            logger.info(`Spawned recurring job instance: ${recurringJob.name}`, {
              nextRun: nextRun.toISOString(),
            });
          }
        }
      } catch (err) {
        logger.error(`Error processing recurring job ${recurringJob._id}`, {
          error: (err as Error).message,
        });
      }
    }
  } catch (error) {
    logger.error('Error spawning recurring jobs', {
      error: (error as Error).message,
    });
  }
}

// Start the worker
main().catch((error) => {
  logger.error('Fatal error starting worker', {
    error: (error as Error).message,
    stack: (error as Error).stack,
  });
  process.exit(1);
});

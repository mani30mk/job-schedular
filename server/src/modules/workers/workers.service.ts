import { Worker, WorkerHeartbeat, Job, DeadLetterQueue } from '../../models';
import { env } from '../../config/env';
import { PaginationOptions, createPaginatedResult } from '../../utils/pagination';
import { logger } from '../../utils/logger';
import { getRedis } from '../../config/redis';
import { getRetryPolicyForQueue, calculateNextRunAt } from '../../worker/retryStrategy';
import { publishJobStateChange } from '../../websocket/eventBridge';

export class WorkersService {
  /**
   * Detect dead workers and requeue/fail their stuck jobs.
   * Runs independently of any single worker — called by the API server on a 30s interval.
   * 
   * Differentiates failure modes:
   * 1. 'claimed' (died before execution): Requeued immediately with no attempt penalty.
   * 2. 'running' (died mid-execution): Handled via queue retry policy or moved to DLQ if maxRetries reached.
   */
  async detectAndRecoverStaleWorkers(): Promise<{ staleCount: number; requeuedJobs: number; dlqJobs: number }> {
    const deadThreshold = new Date(Date.now() - env.WORKER_DEAD_THRESHOLD);
    const redis = getRedis();

    // Find workers that missed heartbeats
    const staleWorkers = await Worker.find({
      status: { $ne: 'dead' },
      lastHeartbeat: { $lt: deadThreshold },
    });

    if (staleWorkers.length === 0) {
      return { staleCount: 0, requeuedJobs: 0, dlqJobs: 0 };
    }

    const staleIds = staleWorkers.map((w) => w._id);

    // 1. Mark workers as dead
    await Worker.updateMany(
      { _id: { $in: staleIds } },
      { $set: { status: 'dead' } }
    );

    // 2. Fetch all stuck jobs for these dead workers
    const stuckJobs = await Job.find({
      workerId: { $in: staleIds },
      status: { $in: ['claimed', 'running'] },
    });

    let requeuedCount = 0;
    let dlqCount = 0;

    for (const job of stuckJobs) {
      // Clear any Redis pre-claim lock
      await redis.del(`lock:job:${job._id}`);

      if (job.status === 'claimed') {
        // Claimed but never started: Safe to requeue immediately without attempt penalty
        await Job.findByIdAndUpdate(job._id, {
          $set: {
            status: 'queued',
            workerId: null,
            claimedAt: null,
            startedAt: null,
            run_at: new Date(),
          },
        });

        await publishJobStateChange({
          jobId: job._id.toString(),
          queueId: job.queueId.toString(),
          from: 'claimed',
          to: 'queued',
          workerId: 'supervisor',
          timestamp: new Date().toISOString(),
        });

        requeuedCount++;
      } else if (job.status === 'running') {
        // Died mid-execution: check if retries exhausted
        const errorMessage = 'Worker process terminated unexpectedly during execution (stale heartbeat)';

        if (job.attemptCount >= job.maxRetries) {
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
              attemptCount: job.attemptCount,
            }),
          ]);

          await publishJobStateChange({
            jobId: job._id.toString(),
            queueId: job.queueId.toString(),
            from: 'running',
            to: 'dead',
            workerId: 'supervisor',
            timestamp: new Date().toISOString(),
          });

          dlqCount++;
        } else {
          // Requeue with backoff
          const retryPolicy = await getRetryPolicyForQueue(job.queueId.toString());
          const nextRunAt = retryPolicy
            ? calculateNextRunAt(retryPolicy, job.attemptCount)
            : new Date(Date.now() + 5000);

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

          await publishJobStateChange({
            jobId: job._id.toString(),
            queueId: job.queueId.toString(),
            from: 'running',
            to: 'queued',
            workerId: 'supervisor',
            timestamp: new Date().toISOString(),
          });

          requeuedCount++;
        }
      }
    }

    logger.info(`🔍 Stale worker recovery: ${staleWorkers.length} dead workers marked, ${requeuedCount} jobs requeued, ${dlqCount} jobs moved to DLQ`, {
      deadWorkerIds: staleIds.map((id) => id.toString()),
    });

    return { staleCount: staleWorkers.length, requeuedJobs: requeuedCount, dlqJobs: dlqCount };
  }

  async findAll(pagination: PaginationOptions) {
    // Run stale-worker detection as part of listing
    await this.detectAndRecoverStaleWorkers();

    const [workers, total] = await Promise.all([
      Worker.find()
        .sort({ lastHeartbeat: -1 })
        .skip(pagination.skip)
        .limit(pagination.limit),
      Worker.countDocuments(),
    ]);

    return createPaginatedResult(workers, total, pagination);
  }

  async findById(workerId: string) {
    const worker = await Worker.findById(workerId);
    if (!worker) {
      throw Object.assign(new Error('Worker not found'), {
        statusCode: 404,
        code: 'NOT_FOUND',
      });
    }
    return worker;
  }

  async getHeartbeats(workerId: string, limit: number = 100) {
    const heartbeats = await WorkerHeartbeat.find({ workerId })
      .sort({ timestamp: -1 })
      .limit(limit);
    return heartbeats;
  }

  async getActiveCount() {
    const deadThreshold = new Date(Date.now() - env.WORKER_DEAD_THRESHOLD);
    return Worker.countDocuments({
      status: { $ne: 'dead' },
      lastHeartbeat: { $gte: deadThreshold },
    });
  }
}

export const workersService = new WorkersService();


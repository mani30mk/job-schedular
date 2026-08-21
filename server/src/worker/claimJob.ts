import { Job, IJob, Queue } from '../models';
import { getRedis } from '../config/redis';
import { logger } from '../utils/logger';

/**
 * Three-Phase Atomic Claim Protocol
 *
 * Step 1: findOne — identify a candidate job (read-only, no contention)
 * Step 2: Redis SET NX EX — per-job pre-lock (SKIP LOCKED equivalent)
 *         Losing workers skip immediately at Redis speed instead of
 *         waiting for MongoDB to serialize the findOneAndUpdate.
 * Step 3: findOneAndUpdate — atomic state mutation (claimed by exactly one worker)
 *
 * If Step 2 or Step 3 fails, the Redis lock is cleaned up.
 */
export async function claimJob(
  workerId: string,
  queueIds?: string[]
): Promise<IJob | null> {
  const redis = getRedis();

  try {
    // Build the filter
    const filter: Record<string, any> = {
      status: 'queued',
      run_at: { $lte: new Date() },
    };

    // Only claim from non-paused queues
    const pausedQueues = await Queue.find({ isPaused: true }).select('_id');
    const pausedQueueIds = pausedQueues.map((q) => q._id);

    if (queueIds && queueIds.length > 0) {
      filter.queueId = {
        $in: queueIds.filter((id) => !pausedQueueIds.some((pId) => pId.toString() === id)),
      };
    } else if (pausedQueueIds.length > 0) {
      filter.queueId = { $nin: pausedQueueIds };
    }

    // ── Step 1: Find candidate (read-only, no lock) ──────────────────
    const candidate = await Job.findOne(filter)
      .sort({ priority: -1, run_at: 1 })
      .select('_id')
      .lean();

    if (!candidate) return null;

    // ── Step 2: Redis pre-lock (SKIP LOCKED equivalent) ──────────────
    // If another worker already locked this job, skip immediately.
    // This is faster than letting MongoDB serialize the findOneAndUpdate.
    const lockKey = `lock:job:${candidate._id}`;
    let acquired = true;

    try {
      if (redis.status === 'ready' || redis.status === 'connect') {
        const lockRes = await redis.set(lockKey, workerId, 'EX', 15, 'NX');
        acquired = lockRes === 'OK';
      }
    } catch {
      // Redis offline: fallback directly to MongoDB document-level atomic claim
      acquired = true;
    }

    if (!acquired) {
      // Another worker beat us — skip without touching MongoDB
      return null;
    }

    // ── Step 3: Atomic state mutation ────────────────────────────────
    const job = await Job.findOneAndUpdate(
      {
        _id: candidate._id,
        status: 'queued', // Double-check — status may have changed between Step 1 and Step 3
      },
      {
        $set: {
          status: 'claimed',
          workerId: workerId,
          claimedAt: new Date(),
        },
      },
      {
        new: true,
      }
    );

    if (!job) {
      // Status race: another worker claimed via a different path. Release our lock.
      try {
        if (redis.status === 'ready' || redis.status === 'connect') {
          await redis.del(lockKey);
        }
      } catch {}
      return null;
    }

    logger.info(`Job claimed: ${job._id} (${job.name})`, {
      workerId,
      queueId: job.queueId.toString(),
    });

    return job;
  } catch (error) {
    logger.error('Error claiming job', {
      workerId,
      error: (error as Error).message,
    });
    return null;
  }
}

/**
 * Promote scheduled jobs that are now due.
 * Moves jobs from 'scheduled' to 'queued' when their run_at has passed.
 */
export async function promoteScheduledJobs(): Promise<number> {
  const result = await Job.updateMany(
    {
      status: 'scheduled',
      run_at: { $lte: new Date() },
      type: { $ne: 'recurring' }, // Recurring jobs are handled separately
    },
    {
      $set: { status: 'queued' },
    }
  );

  if (result.modifiedCount > 0) {
    logger.info(`Promoted ${result.modifiedCount} scheduled jobs to queued`);
  }

  return result.modifiedCount;
}

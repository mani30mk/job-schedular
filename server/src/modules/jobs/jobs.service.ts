import { Job, JobExecution, Queue, RetryPolicy, DeadLetterQueue } from '../../models';
import { CreateJobInput } from './jobs.validation';
import { PaginationOptions, createPaginatedResult } from '../../utils/pagination';
import mongoose from 'mongoose';

export class JobsService {
  /**
   * Create jobs — supports all 5 types:
   * - immediate: queued now
   * - delayed: queued with future run_at
   * - scheduled: queued at specific datetime
   * - recurring: creates a recurring job entry (worker's scheduler spawns instances)
   * - batch: creates multiple jobs atomically
   */
  async create(queueId: string, input: CreateJobInput) {
    const queue = await Queue.findById(queueId);
    if (!queue) {
      throw Object.assign(new Error('Queue not found'), {
        statusCode: 404,
        code: 'NOT_FOUND',
      });
    }

    // Get retry policy for default maxRetries
    const retryPolicy = await RetryPolicy.findOne({ queueId: queue._id });
    const maxRetries = input.maxRetries ?? retryPolicy?.maxRetries ?? 3;

    switch (input.type) {
      case 'immediate':
        return this.createImmediateJob(queueId, input, maxRetries);

      case 'delayed':
        return this.createDelayedJob(queueId, input, maxRetries);

      case 'scheduled':
        return this.createScheduledJob(queueId, input, maxRetries);

      case 'recurring':
        return this.createRecurringJob(queueId, input, maxRetries);

      case 'batch':
        return this.createBatchJobs(queueId, input, maxRetries);

      default:
        throw Object.assign(new Error('Invalid job type'), {
          statusCode: 400,
          code: 'INVALID_TYPE',
        });
    }
  }

  private async createImmediateJob(queueId: string, input: CreateJobInput, maxRetries: number) {
    const job = await Job.create({
      queueId,
      type: 'immediate',
      status: 'queued',
      name: input.name,
      payload: input.payload,
      priority: input.priority,
      run_at: new Date(),
      maxRetries,
      idempotencyKey: input.idempotencyKey || undefined,
    });
    return job;
  }

  private async createDelayedJob(queueId: string, input: CreateJobInput, maxRetries: number) {
    if (!input.delayMs || input.delayMs <= 0) {
      throw Object.assign(new Error('delayMs is required for delayed jobs'), {
        statusCode: 400,
        code: 'MISSING_DELAY',
      });
    }

    const job = await Job.create({
      queueId,
      type: 'delayed',
      status: 'scheduled',
      name: input.name,
      payload: input.payload,
      priority: input.priority,
      run_at: new Date(Date.now() + input.delayMs),
      maxRetries,
      idempotencyKey: input.idempotencyKey || undefined,
    });
    return job;
  }

  private async createScheduledJob(queueId: string, input: CreateJobInput, maxRetries: number) {
    if (!input.runAt) {
      throw Object.assign(new Error('runAt is required for scheduled jobs'), {
        statusCode: 400,
        code: 'MISSING_RUN_AT',
      });
    }

    const runAt = new Date(input.runAt);
    if (runAt <= new Date()) {
      throw Object.assign(new Error('runAt must be in the future'), {
        statusCode: 400,
        code: 'INVALID_RUN_AT',
      });
    }

    const job = await Job.create({
      queueId,
      type: 'scheduled',
      status: 'scheduled',
      name: input.name,
      payload: input.payload,
      priority: input.priority,
      run_at: runAt,
      maxRetries,
      idempotencyKey: input.idempotencyKey || undefined,
    });
    return job;
  }

  private async createRecurringJob(queueId: string, input: CreateJobInput, maxRetries: number) {
    if (!input.cronExpression) {
      throw Object.assign(new Error('cronExpression is required for recurring jobs'), {
        statusCode: 400,
        code: 'MISSING_CRON',
      });
    }

    // Validate cron expression format (basic check)
    const cronParts = input.cronExpression.trim().split(/\s+/);
    if (cronParts.length < 5 || cronParts.length > 6) {
      throw Object.assign(new Error('Invalid cron expression (expected 5-6 fields)'), {
        statusCode: 400,
        code: 'INVALID_CRON',
      });
    }

    const job = await Job.create({
      queueId,
      type: 'recurring',
      status: 'scheduled',
      name: input.name,
      payload: input.payload,
      priority: input.priority,
      run_at: new Date(),
      cronExpression: input.cronExpression,
      maxRetries,
      idempotencyKey: input.idempotencyKey || undefined,
    });
    return job;
  }

  private async createBatchJobs(queueId: string, input: CreateJobInput, maxRetries: number) {
    if (!input.batchItems || input.batchItems.length === 0) {
      throw Object.assign(new Error('batchItems is required for batch jobs'), {
        statusCode: 400,
        code: 'MISSING_BATCH_ITEMS',
      });
    }

    if (input.batchItems.length > 1000) {
      throw Object.assign(new Error('Maximum 1000 jobs per batch'), {
        statusCode: 400,
        code: 'BATCH_TOO_LARGE',
      });
    }

    const jobDocs = input.batchItems.map((item) => ({
      queueId: new mongoose.Types.ObjectId(queueId),
      type: 'batch' as const,
      status: 'queued' as const,
      name: item.name,
      payload: item.payload,
      priority: item.priority,
      run_at: new Date(),
      maxRetries,
    }));

    const jobs = await Job.insertMany(jobDocs);
    return { count: jobs.length, jobs };
  }

  /**
   * List jobs with filtering, sorting, and pagination.
   */
  async findAll(query: Record<string, any>, pagination: PaginationOptions) {
    const filter: Record<string, any> = {};

    if (query.status) {
      // Support comma-separated statuses
      const statuses = query.status.split(',');
      filter.status = statuses.length > 1 ? { $in: statuses } : statuses[0];
    }

    if (query.queue_id) {
      filter.queueId = query.queue_id;
    }

    if (query.type) {
      filter.type = query.type;
    }

    // Default sort: newest first
    const sortField = query.sort || '-createdAt';
    const sortObj: Record<string, 1 | -1> = {};
    if (sortField.startsWith('-')) {
      sortObj[sortField.slice(1)] = -1;
    } else {
      sortObj[sortField] = 1;
    }

    const [jobs, total] = await Promise.all([
      Job.find(filter)
        .populate('queueId', 'name')
        .sort(sortObj)
        .skip(pagination.skip)
        .limit(pagination.limit),
      Job.countDocuments(filter),
    ]);

    return createPaginatedResult(jobs, total, pagination);
  }

  /**
   * Get a single job with its execution history.
   */
  async findById(jobId: string) {
    const job = await Job.findById(jobId).populate('queueId', 'name projectId');
    if (!job) {
      throw Object.assign(new Error('Job not found'), {
        statusCode: 404,
        code: 'NOT_FOUND',
      });
    }
    return job;
  }

  /**
   * Get execution history for a job.
   */
  async getExecutions(jobId: string) {
    const executions = await JobExecution.find({ jobId })
      .sort({ attempt: -1 })
      .limit(50);
    return executions;
  }

  /**
   * Manually retry a failed/dead job — creates a new queued copy.
   */
  async retry(jobId: string) {
    const job = await Job.findById(jobId);
    if (!job) {
      throw Object.assign(new Error('Job not found'), {
        statusCode: 404,
        code: 'NOT_FOUND',
      });
    }

    if (!['failed', 'dead', 'completed'].includes(job.status)) {
      throw Object.assign(new Error('Job can only be retried from failed, dead, or completed status'), {
        statusCode: 400,
        code: 'INVALID_STATUS',
      });
    }

    // Reset job for retry
    job.status = 'queued';
    job.workerId = null;
    job.claimedAt = null;
    job.startedAt = null;
    job.completedAt = null;
    job.attemptCount = 0;
    job.run_at = new Date();
    job.error = null;
    job.result = null;
    await job.save();

    return job;
  }

  /**
   * Get overview stats for the dashboard.
   */
  async getOverviewStats() {
    const [statusCounts, recentThroughput, jobsByType] = await Promise.all([
      Job.aggregate([
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]),
      JobExecution.aggregate([
        {
          $match: {
            finishedAt: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
          },
        },
        {
          $group: {
            _id: {
              interval: {
                $subtract: [
                  { $minute: '$finishedAt' },
                  { $mod: [{ $minute: '$finishedAt' }, 5] },
                ],
              },
              hour: { $hour: '$finishedAt' },
              day: { $dayOfMonth: '$finishedAt' },
              month: { $month: '$finishedAt' },
            },
            completed: {
              $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] },
            },
            failed: {
              $sum: { $cond: [{ $eq: ['$status', 'failed'] }, 1, 0] },
            },
            timestamp: { $first: '$finishedAt' },
          },
        },
        { $sort: { timestamp: 1 } },
      ]),
      Job.aggregate([
        { $group: { _id: '$type', count: { $sum: 1 } } },
      ]),
    ]);

    const statusMap: Record<string, number> = {};
    statusCounts.forEach((s: any) => {
      statusMap[s._id] = s.count;
    });

    const totalJobs = Object.values(statusMap).reduce((a, b) => a + b, 0);

    return {
      totalJobs,
      statusBreakdown: {
        queued: statusMap['queued'] || 0,
        scheduled: statusMap['scheduled'] || 0,
        claimed: statusMap['claimed'] || 0,
        running: statusMap['running'] || 0,
        completed: statusMap['completed'] || 0,
        failed: statusMap['failed'] || 0,
        dead: statusMap['dead'] || 0,
      },
      throughput: recentThroughput,
      jobsByType: jobsByType.reduce((acc: Record<string, number>, t: any) => {
        acc[t._id] = t.count;
        return acc;
      }, {}),
    };
  }
}

export const jobsService = new JobsService();

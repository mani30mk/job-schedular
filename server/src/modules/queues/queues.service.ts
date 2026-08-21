import mongoose from 'mongoose';
import { Queue, RetryPolicy, Job, Project, DeadLetterQueue, JobExecution } from '../../models';
import { CreateQueueInput, UpdateQueueInput } from './queues.validation';
import { PaginationOptions, createPaginatedResult } from '../../utils/pagination';

export class QueuesService {
  async create(userId: string, projectId: string, input: CreateQueueInput) {
    // Verify project belongs to user
    const project = await Project.findOne({ _id: projectId, userId });
    if (!project) {
      throw Object.assign(new Error('Project not found'), {
        statusCode: 404,
        code: 'NOT_FOUND',
      });
    }

    // Create the queue
    const queue = await Queue.create({
      name: input.name,
      description: input.description,
      projectId,
      concurrency: input.concurrency,
      priority: input.priority,
      rateLimitPerMinute: input.rateLimitPerMinute,
    });

    // Create default retry policy
    const retryPolicyData: Record<string, any> = input.retryPolicy || {};
    const retryPolicy = await RetryPolicy.create({
      queueId: queue._id,
      strategy: retryPolicyData.strategy || 'exponential',
      baseDelay: retryPolicyData.baseDelay || 1000,
      maxDelay: retryPolicyData.maxDelay || 300000,
      maxRetries: retryPolicyData.maxRetries ?? 3,
      jitter: retryPolicyData.jitter ?? true,
    });

    // Link retry policy to queue
    queue.retryPolicyId = retryPolicy._id;
    await queue.save();

    return { ...queue.toObject(), retryPolicy };
  }

  async findAll(userId: string, pagination: PaginationOptions) {
    const userProjects = await Project.find({ userId }).select('_id');
    const projectIds = userProjects.map((p) => p._id);

    const [queues, total] = await Promise.all([
      Queue.find({ projectId: { $in: projectIds } })
        .populate('projectId', 'name')
        .populate('retryPolicyId')
        .sort({ createdAt: -1 })
        .skip(pagination.skip)
        .limit(pagination.limit),
      Queue.countDocuments({ projectId: { $in: projectIds } }),
    ]);

    return createPaginatedResult(queues, total, pagination);
  }

  async findByProject(userId: string, projectId: string, pagination: PaginationOptions) {
    // Verify project belongs to user
    const project = await Project.findOne({ _id: projectId, userId });
    if (!project) {
      throw Object.assign(new Error('Project not found'), {
        statusCode: 404,
        code: 'NOT_FOUND',
      });
    }

    const [queues, total] = await Promise.all([
      Queue.find({ projectId })
        .populate('retryPolicyId')
        .sort({ createdAt: -1 })
        .skip(pagination.skip)
        .limit(pagination.limit),
      Queue.countDocuments({ projectId }),
    ]);

    return createPaginatedResult(queues, total, pagination);
  }

  async findById(queueId: string) {
    const queue = await Queue.findById(queueId).populate('retryPolicyId');
    if (!queue) {
      throw Object.assign(new Error('Queue not found'), {
        statusCode: 404,
        code: 'NOT_FOUND',
      });
    }
    return queue;
  }

  async update(queueId: string, input: UpdateQueueInput) {
    const queue = await Queue.findByIdAndUpdate(
      queueId,
      { $set: input },
      { new: true, runValidators: true }
    ).populate('retryPolicyId');

    if (!queue) {
      throw Object.assign(new Error('Queue not found'), {
        statusCode: 404,
        code: 'NOT_FOUND',
      });
    }

    return queue;
  }

  async delete(queueId: string) {
    const queue = await Queue.findById(queueId);
    if (!queue) {
      throw Object.assign(new Error('Queue not found'), {
        statusCode: 404,
        code: 'NOT_FOUND',
      });
    }

    // Transactional cascade: all-or-nothing deletion prevents orphaned records
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        const jobs = await Job.find({ queueId }).session(session);
        const jobIds = jobs.map((j) => j._id);

        await Promise.all([
          JobExecution.deleteMany({ jobId: { $in: jobIds } }, { session }),
          DeadLetterQueue.deleteMany({ queueId }, { session }),
          Job.deleteMany({ queueId }, { session }),
          RetryPolicy.deleteMany({ queueId }, { session }),
          Queue.deleteOne({ _id: queueId }, { session }),
        ]);
      });
    } finally {
      await session.endSession();
    }

    return { message: 'Queue and all related data deleted successfully' };
  }

  async getStats(queueId: string) {
    const queue = await Queue.findById(queueId);
    if (!queue) {
      throw Object.assign(new Error('Queue not found'), {
        statusCode: 404,
        code: 'NOT_FOUND',
      });
    }

    const [statusCounts, dlqCount, recentExecutions] = await Promise.all([
      Job.aggregate([
        { $match: { queueId: queue._id } },
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]),
      DeadLetterQueue.countDocuments({ queueId: queue._id, isRetried: false }),
      JobExecution.aggregate([
        {
          $lookup: {
            from: 'jobs',
            localField: 'jobId',
            foreignField: '_id',
            as: 'job',
          },
        },
        { $unwind: '$job' },
        { $match: { 'job.queueId': queue._id, finishedAt: { $ne: null } } },
        {
          $group: {
            _id: null,
            avgDuration: { $avg: '$duration' },
            totalCompleted: {
              $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] },
            },
            totalFailed: {
              $sum: { $cond: [{ $eq: ['$status', 'failed'] }, 1, 0] },
            },
          },
        },
      ]),
    ]);

    const statusMap: Record<string, number> = {};
    statusCounts.forEach((s: any) => {
      statusMap[s._id] = s.count;
    });

    const execStats = recentExecutions[0] || {
      avgDuration: 0,
      totalCompleted: 0,
      totalFailed: 0,
    };

    const totalJobs = Object.values(statusMap).reduce((a, b) => a + b, 0);
    const successRate =
      execStats.totalCompleted + execStats.totalFailed > 0
        ? (execStats.totalCompleted / (execStats.totalCompleted + execStats.totalFailed)) * 100
        : 0;

    return {
      queueId,
      name: queue.name,
      isPaused: queue.isPaused,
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
      dlqCount,
      avgDurationMs: Math.round(execStats.avgDuration || 0),
      successRate: Math.round(successRate * 100) / 100,
    };
  }

  /**
   * Get throughput data for charts (jobs completed/failed per time bucket).
   */
  async getThroughput(queueId: string, hours: number = 24) {
    const since = new Date(Date.now() - hours * 60 * 60 * 1000);

    const throughput = await JobExecution.aggregate([
      {
        $lookup: {
          from: 'jobs',
          localField: 'jobId',
          foreignField: '_id',
          as: 'job',
        },
      },
      { $unwind: '$job' },
      {
        $match: {
          'job.queueId': new mongoose.Types.ObjectId(queueId),
          finishedAt: { $gte: since },
        },
      },
      {
        $group: {
          _id: {
            hour: { $hour: '$finishedAt' },
            day: { $dayOfMonth: '$finishedAt' },
            status: '$status',
          },
          count: { $sum: 1 },
          timestamp: { $first: '$finishedAt' },
        },
      },
      { $sort: { timestamp: 1 } },
    ]);

    return throughput;
  }
}

export const queuesService = new QueuesService();

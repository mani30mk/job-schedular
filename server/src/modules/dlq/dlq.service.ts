import { DeadLetterQueue, Job } from '../../models';
import { PaginationOptions, createPaginatedResult } from '../../utils/pagination';

export class DlqService {
  async findAll(query: Record<string, any>, pagination: PaginationOptions) {
    const filter: Record<string, any> = {};

    if (query.queue_id) {
      filter.queueId = query.queue_id;
    }

    if (query.is_retried !== undefined) {
      filter.isRetried = query.is_retried === 'true';
    } else {
      // Default: show only un-retried entries
      filter.isRetried = false;
    }

    const [entries, total] = await Promise.all([
      DeadLetterQueue.find(filter)
        .populate('queueId', 'name')
        .sort({ failedAt: -1 })
        .skip(pagination.skip)
        .limit(pagination.limit),
      DeadLetterQueue.countDocuments(filter),
    ]);

    return createPaginatedResult(entries, total, pagination);
  }

  async retry(dlqId: string) {
    const dlqEntry = await DeadLetterQueue.findById(dlqId);
    if (!dlqEntry) {
      throw Object.assign(new Error('DLQ entry not found'), {
        statusCode: 404,
        code: 'NOT_FOUND',
      });
    }

    if (dlqEntry.isRetried) {
      throw Object.assign(new Error('This DLQ entry has already been retried'), {
        statusCode: 400,
        code: 'ALREADY_RETRIED',
      });
    }

    // Create a new job from the DLQ entry
    const newJob = await Job.create({
      queueId: dlqEntry.queueId,
      type: dlqEntry.type,
      status: 'queued',
      name: `[Retry] ${dlqEntry.name}`,
      payload: dlqEntry.payload,
      priority: 0,
      run_at: new Date(),
      maxRetries: 3,
      attemptCount: 0,
    });

    // Mark DLQ entry as retried
    dlqEntry.isRetried = true;
    dlqEntry.retriedAt = new Date();
    await dlqEntry.save();

    return { dlqEntry, newJob };
  }

  async getCount() {
    return DeadLetterQueue.countDocuments({ isRetried: false });
  }
}

export const dlqService = new DlqService();

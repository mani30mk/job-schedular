import { z } from 'zod';

export const createJobSchema = z.object({
  name: z.string().min(1, 'Name is required').max(200),
  type: z.enum(['immediate', 'delayed', 'scheduled', 'recurring', 'batch']),
  payload: z.record(z.any()).optional().default({}),
  priority: z.number().int().min(-100).max(100).optional().default(0),
  maxRetries: z.number().int().min(0).max(50).optional(),

  // For delayed jobs
  delayMs: z.number().int().min(0).optional(),

  // For scheduled jobs
  runAt: z.string().datetime().optional(),

  // For recurring jobs
  cronExpression: z.string().optional(),

  // For batch jobs — array of sub-job payloads
  batchItems: z
    .array(
      z.object({
        name: z.string().min(1),
        payload: z.record(z.any()).optional().default({}),
        priority: z.number().int().min(-100).max(100).optional().default(0),
      })
    )
    .optional(),

  // Idempotency
  idempotencyKey: z.string().optional(),
});

export const listJobsQuerySchema = z.object({
  status: z.string().optional(),
  queue_id: z.string().optional(),
  type: z.string().optional(),
  page: z.string().optional(),
  limit: z.string().optional(),
  sort: z.string().optional(),
});

export type CreateJobInput = z.infer<typeof createJobSchema>;
export type ListJobsQuery = z.infer<typeof listJobsQuerySchema>;

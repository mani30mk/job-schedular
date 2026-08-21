import { z } from 'zod';

export const createQueueSchema = z.object({
  name: z.string().min(1, 'Name is required').max(100),
  description: z.string().max(500).optional().default(''),
  concurrency: z.number().int().min(1).max(1000).optional().default(10),
  priority: z.number().int().min(-100).max(100).optional().default(0),
  rateLimitPerMinute: z.number().int().min(0).optional().default(0),
  retryPolicy: z
    .object({
      strategy: z.enum(['fixed', 'linear', 'exponential']).optional().default('exponential'),
      baseDelay: z.number().int().min(100).optional().default(1000),
      maxDelay: z.number().int().min(100).optional().default(300000),
      maxRetries: z.number().int().min(0).max(50).optional().default(3),
      jitter: z.boolean().optional().default(true),
    })
    .optional(),
});

export const updateQueueSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  description: z.string().max(500).optional(),
  concurrency: z.number().int().min(1).max(1000).optional(),
  priority: z.number().int().min(-100).max(100).optional(),
  isPaused: z.boolean().optional(),
  rateLimitPerMinute: z.number().int().min(0).optional(),
});

export type CreateQueueInput = z.infer<typeof createQueueSchema>;
export type UpdateQueueInput = z.infer<typeof updateQueueSchema>;

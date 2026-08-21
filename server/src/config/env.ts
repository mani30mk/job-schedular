import { z } from 'zod';
import dotenv from 'dotenv';

dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().default(5000),

  // MongoDB
  MONGODB_URI: z.string().min(1).default('mongodb://localhost:27017/jobscheduler'),

  // Redis
  REDIS_URL: z.string().default('redis://localhost:6379'),

  // JWT
  JWT_SECRET: z.string().min(10).default('your-super-secret-jwt-key-change-in-production'),
  JWT_REFRESH_SECRET: z.string().min(10).default('your-refresh-secret-key-change-in-production'),
  JWT_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_IN: z.string().default('7d'),

  // Worker
  WORKER_POLL_INTERVAL: z.coerce.number().default(1000),
  WORKER_MAX_CONCURRENCY: z.coerce.number().default(5),
  WORKER_HEARTBEAT_INTERVAL: z.coerce.number().default(10000),
  WORKER_DEAD_THRESHOLD: z.coerce.number().default(60000),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('❌ Invalid environment variables:');
  console.error(parsed.error.format());
  process.exit(1);
}

export const env = parsed.data;

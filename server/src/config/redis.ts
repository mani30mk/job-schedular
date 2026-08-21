import Redis from 'ioredis';
import { env } from './env';

let redis: Redis | null = null;

let hasLoggedRedisWarning = false;

export function createRedisClient(): Redis {
  const client = new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
    lazyConnect: false,
    retryStrategy(times) {
      // Back off to 10s between reconnect attempts when Redis is offline to prevent spam
      return 10000;
    },
  });

  client.on('connect', () => {
    console.log('✅ Redis connected successfully');
    hasLoggedRedisWarning = false;
  });

  client.on('error', (err: any) => {
    // Suppress repeated connection noise when Redis is not running locally
    const isConnError = 
      err?.code === 'ECONNREFUSED' || 
      err?.message?.includes('ECONNREFUSED') || 
      err?.name === 'AggregateError' ||
      !err?.message;

    if (isConnError) {
      if (!hasLoggedRedisWarning) {
        console.log('ℹ️  Redis offline — running in standalone MongoDB mode (safe fallback)');
        hasLoggedRedisWarning = true;
      }
    } else {
      console.error('❌ Redis error:', err.message);
    }
  });

  client.on('reconnecting', () => {
    // Silent reconnecting
  });

  return client;
}

export function getRedis(): Redis {
  if (!redis) {
    redis = createRedisClient();
  }
  return redis;
}

export async function disconnectRedis(): Promise<void> {
  if (redis) {
    try {
      if (redis.status === 'ready' || redis.status === 'connect') {
        await redis.quit();
      } else {
        redis.disconnect();
      }
    } catch {
      redis.disconnect();
    }
    redis = null;
  }
}

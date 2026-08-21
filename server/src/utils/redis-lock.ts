import { getRedis } from '../config/redis';
import { logger } from './logger';

/**
 * Distributed lock using Redis SET NX EX pattern.
 * Prevents multiple workers from performing the same operation simultaneously.
 */
export class RedisLock {
  private redis = getRedis();

  /**
   * Acquire a distributed lock.
   * @param key - Lock identifier
   * @param ttlSeconds - Lock TTL in seconds (auto-release if holder crashes)
   * @param value - Unique value to identify the lock holder (for safe release)
   * @returns true if lock acquired, false if already held
   */
  async acquire(key: string, ttlSeconds: number = 30, value: string = ''): Promise<boolean> {
    try {
      if (this.redis.status !== 'ready' && this.redis.status !== 'connect') {
        return true; // Local single-node fallback: allow execution
      }
      const lockKey = `lock:${key}`;
      const lockValue = value || `${Date.now()}-${Math.random()}`;

      const result = await this.redis.set(lockKey, lockValue, 'EX', ttlSeconds, 'NX');

      if (result === 'OK') {
        logger.debug(`Lock acquired: ${key}`);
        return true;
      }

      return false;
    } catch {
      return true; // Fallback: allow execution
    }
  }

  async release(key: string, value: string): Promise<boolean> {
    try {
      if (this.redis.status !== 'ready' && this.redis.status !== 'connect') {
        return true;
      }
      const lockKey = `lock:${key}`;

      const script = `
        if redis.call("get", KEYS[1]) == ARGV[1] then
          return redis.call("del", KEYS[1])
        else
          return 0
        end
      `;

      const result = await this.redis.eval(script, 1, lockKey, value);

      if (result === 1) {
        logger.debug(`Lock released: ${key}`);
        return true;
      }

      return false;
    } catch {
      return true;
    }
  }

  /**
   * Execute a function while holding a lock. Automatically releases on completion.
   */
  async withLock<T>(
    key: string,
    fn: () => Promise<T>,
    ttlSeconds: number = 30
  ): Promise<T | null> {
    const lockValue = `${Date.now()}-${Math.random()}`;
    const acquired = await this.acquire(key, ttlSeconds, lockValue);

    if (!acquired) {
      logger.debug(`Could not acquire lock: ${key}`);
      return null;
    }

    try {
      return await fn();
    } finally {
      await this.release(key, lockValue);
    }
  }
}

export const redisLock = new RedisLock();

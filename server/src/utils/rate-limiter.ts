import { getRedis } from '../config/redis';
import { logger } from './logger';

/**
 * Redis-based sliding window rate limiter.
 * Uses sorted sets with timestamps for precise per-queue rate limiting.
 */
export class RateLimiter {
  private redis = getRedis();

  /**
   * Check if an action is allowed under the rate limit.
   * @param key - Rate limit identifier (e.g., queue ID)
   * @param maxRequests - Maximum number of requests in the window
   * @param windowMs - Time window in milliseconds (default: 60000 = 1 minute)
   * @returns { allowed: boolean, remaining: number, retryAfterMs: number }
   */
  async checkLimit(
    key: string,
    maxRequests: number,
    windowMs: number = 60000
  ): Promise<{ allowed: boolean; remaining: number; retryAfterMs: number }> {
    if (maxRequests <= 0) {
      // Rate limiting disabled
      return { allowed: true, remaining: Infinity, retryAfterMs: 0 };
    }

    try {
      if (this.redis.status !== 'ready' && this.redis.status !== 'connect') {
        return { allowed: true, remaining: maxRequests, retryAfterMs: 0 };
      }

      const rateLimitKey = `ratelimit:${key}`;
      const now = Date.now();
      const windowStart = now - windowMs;

      const pipeline = this.redis.pipeline();

      // Remove entries outside the window
      pipeline.zremrangebyscore(rateLimitKey, '-inf', windowStart);

      // Count current entries in window
      pipeline.zcard(rateLimitKey);

      // Add current request
      pipeline.zadd(rateLimitKey, now, `${now}-${Math.random()}`);

      // Set TTL on the key (cleanup)
      pipeline.pexpire(rateLimitKey, windowMs);

      const results = await pipeline.exec();

      const currentCount = (results?.[1]?.[1] as number) || 0;

      if (currentCount >= maxRequests) {
        // Over limit — calculate retry time
        const oldestEntries = await this.redis.zrange(rateLimitKey, 0, 0, 'WITHSCORES');
        const oldestTimestamp = oldestEntries.length >= 2 ? parseInt(oldestEntries[1]) : now;
        const retryAfterMs = Math.max(0, oldestTimestamp + windowMs - now);

        // Remove the entry we just added
        const members = await this.redis.zrangebyscore(rateLimitKey, now, now);
        if (members.length > 0) {
          await this.redis.zrem(rateLimitKey, members[members.length - 1]);
        }

        logger.debug(`Rate limit exceeded for ${key}: ${currentCount}/${maxRequests}`);

        return {
          allowed: false,
          remaining: 0,
          retryAfterMs,
        };
      }

      return {
        allowed: true,
        remaining: maxRequests - currentCount - 1,
        retryAfterMs: 0,
      };
    } catch {
      // If Redis offline, allow request
      return { allowed: true, remaining: maxRequests, retryAfterMs: 0 };
    }
  }
}

export const rateLimiter = new RateLimiter();

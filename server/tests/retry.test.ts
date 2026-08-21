import { describe, it, expect } from 'vitest';
import { calculateNextRunAt } from '../src/worker/retryStrategy';
import { IRetryPolicy } from '../src/models/RetryPolicy';

/**
 * Retry Strategy Tests — Validates all 3 strategies produce correct delay calculations.
 */

function makePolicy(overrides: Partial<IRetryPolicy> = {}): IRetryPolicy {
  return {
    strategy: 'exponential',
    baseDelay: 1000,
    maxDelay: 300000,
    maxRetries: 5,
    jitter: false, // disable jitter for deterministic tests
    ...overrides,
  } as IRetryPolicy;
}

describe('Retry Strategy — calculateNextRunAt', () => {
  describe('Fixed delay', () => {
    it('should always return baseDelay regardless of attempt count', () => {
      const policy = makePolicy({ strategy: 'fixed', baseDelay: 5000 });

      for (let attempt = 1; attempt <= 5; attempt++) {
        const now = Date.now();
        const nextRun = calculateNextRunAt(policy, attempt);
        const delay = nextRun.getTime() - now;

        // Allow 100ms tolerance for execution time
        expect(delay).toBeGreaterThanOrEqual(4900);
        expect(delay).toBeLessThanOrEqual(5200);
      }
    });
  });

  describe('Linear backoff', () => {
    it('should increase delay linearly with attempt count', () => {
      const policy = makePolicy({ strategy: 'linear', baseDelay: 1000 });

      const attempt1 = calculateNextRunAt(policy, 1);
      const attempt2 = calculateNextRunAt(policy, 2);
      const attempt3 = calculateNextRunAt(policy, 3);

      const now = Date.now();
      const delay1 = attempt1.getTime() - now;
      const delay2 = attempt2.getTime() - now;
      const delay3 = attempt3.getTime() - now;

      // Attempt 1: ~1000ms, Attempt 2: ~2000ms, Attempt 3: ~3000ms
      expect(delay1).toBeGreaterThanOrEqual(900);
      expect(delay1).toBeLessThanOrEqual(1200);

      expect(delay2).toBeGreaterThanOrEqual(1900);
      expect(delay2).toBeLessThanOrEqual(2200);

      expect(delay3).toBeGreaterThanOrEqual(2900);
      expect(delay3).toBeLessThanOrEqual(3200);
    });
  });

  describe('Exponential backoff', () => {
    it('should double delay each attempt', () => {
      const policy = makePolicy({ strategy: 'exponential', baseDelay: 1000 });

      const now = Date.now();
      const delays = [1, 2, 3, 4].map((attempt) => {
        const nextRun = calculateNextRunAt(policy, attempt);
        return nextRun.getTime() - now;
      });

      // Expected: 2000, 4000, 8000, 16000 (baseDelay * 2^attempt)
      expect(delays[0]).toBeGreaterThanOrEqual(1900);
      expect(delays[0]).toBeLessThanOrEqual(2200);

      expect(delays[1]).toBeGreaterThanOrEqual(3900);
      expect(delays[1]).toBeLessThanOrEqual(4200);

      expect(delays[2]).toBeGreaterThanOrEqual(7900);
      expect(delays[2]).toBeLessThanOrEqual(8200);

      expect(delays[3]).toBeGreaterThanOrEqual(15900);
      expect(delays[3]).toBeLessThanOrEqual(16200);
    });

    it('should cap delay at maxDelay', () => {
      const policy = makePolicy({
        strategy: 'exponential',
        baseDelay: 10000,
        maxDelay: 30000,
      });

      const now = Date.now();
      // Attempt 5: 10000 * 2^5 = 320000 > maxDelay (30000)
      const nextRun = calculateNextRunAt(policy, 5);
      const delay = nextRun.getTime() - now;

      expect(delay).toBeLessThanOrEqual(30200);
    });
  });

  describe('Jitter', () => {
    it('should add randomness when jitter is enabled', () => {
      const policy = makePolicy({ strategy: 'fixed', baseDelay: 10000, jitter: true });

      // Run multiple times and check that results vary
      const delays: number[] = [];
      const now = Date.now();
      for (let i = 0; i < 20; i++) {
        const nextRun = calculateNextRunAt(policy, 1);
        delays.push(nextRun.getTime() - now);
      }

      // With jitter ±25%, delays should be between 7500 and 12500
      const allSame = delays.every((d) => d === delays[0]);
      expect(allSame).toBe(false); // Delays should NOT all be identical

      delays.forEach((d) => {
        expect(d).toBeGreaterThanOrEqual(7000); // allow execution time tolerance
        expect(d).toBeLessThanOrEqual(13000);
      });
    });
  });
});

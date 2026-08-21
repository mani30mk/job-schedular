import { RetryPolicy, IRetryPolicy } from '../models';

/**
 * Calculate the next run_at time based on the retry strategy.
 * This is called when a job fails and needs to be retried.
 */
export function calculateNextRunAt(
  retryPolicy: IRetryPolicy,
  attemptCount: number
): Date {
  let delayMs: number;

  switch (retryPolicy.strategy) {
    case 'fixed':
      // Fixed delay: always the same wait time
      delayMs = retryPolicy.baseDelay;
      break;

    case 'linear':
      // Linear backoff: delay increases linearly with each attempt
      delayMs = retryPolicy.baseDelay * attemptCount;
      break;

    case 'exponential':
      // Exponential backoff: delay doubles each attempt
      delayMs = retryPolicy.baseDelay * Math.pow(2, attemptCount);
      break;

    default:
      delayMs = retryPolicy.baseDelay;
  }

  // Cap at maxDelay
  delayMs = Math.min(delayMs, retryPolicy.maxDelay);

  // Add jitter to avoid thundering herd
  if (retryPolicy.jitter) {
    // Add random jitter of ±25%
    const jitterRange = delayMs * 0.25;
    const jitter = (Math.random() * 2 - 1) * jitterRange;
    delayMs = Math.max(0, delayMs + jitter);
  }

  return new Date(Date.now() + delayMs);
}

/**
 * Get the retry policy for a queue.
 */
export async function getRetryPolicyForQueue(queueId: string): Promise<IRetryPolicy | null> {
  return RetryPolicy.findOne({ queueId });
}

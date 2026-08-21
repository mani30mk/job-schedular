import { JobStatus } from '../models/Job';

/**
 * Job State Machine — Pure Logic (no I/O)
 *
 * Defines the legal state transitions for a job's lifecycle.
 * Used as a guard to prevent invalid transitions from silently corrupting job state.
 *
 * Lifecycle:
 *   Queued → Scheduled → Claimed → Running → Completed
 *                            ↓         ↓
 *                         Failed → (retry) → Queued
 *                            ↓
 *                      Dead Letter Queue (retries exhausted)
 */

/**
 * Map of each status to its allowed next statuses.
 * If a transition isn't in this map, it's illegal.
 */
export const ALLOWED_TRANSITIONS: Record<JobStatus, JobStatus[]> = {
  queued:    ['claimed', 'scheduled'],          // claimed by worker, or re-scheduled
  scheduled: ['queued'],                         // promoted to queued when run_at passes
  claimed:   ['running', 'queued'],              // started execution, or requeued (worker died / rate-limited)
  running:   ['completed', 'failed', 'queued'],  // success, failure, or requeued (graceful shutdown)
  completed: ['queued'],                         // manual retry from dashboard
  failed:    ['queued', 'dead'],                 // retry → queued, or exhausted → dead
  dead:      ['queued'],                         // manual retry from DLQ
};

/**
 * Validate a state transition. Returns true if the transition is allowed.
 */
export function isValidTransition(from: JobStatus, to: JobStatus): boolean {
  const allowed = ALLOWED_TRANSITIONS[from];
  if (!allowed) return false;
  return allowed.includes(to);
}

/**
 * Validate a state transition. Throws a descriptive error if illegal.
 */
export function validateTransition(from: JobStatus, to: JobStatus): void {
  if (!isValidTransition(from, to)) {
    const allowed = ALLOWED_TRANSITIONS[from] || [];
    throw Object.assign(
      new Error(
        `Invalid job state transition: '${from}' → '${to}'. ` +
        `Allowed transitions from '${from}': [${allowed.join(', ')}]`
      ),
      {
        statusCode: 409,
        code: 'INVALID_STATE_TRANSITION',
      }
    );
  }
}

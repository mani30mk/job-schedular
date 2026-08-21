import { Job, Worker } from '../models';
import { deregisterWorker } from './heartbeat';
import { logger } from '../utils/logger';

/**
 * Graceful shutdown handler.
 * 
 * On SIGTERM/SIGINT:
 * 1. Stop polling for new jobs
 * 2. Wait for in-flight jobs to complete (with timeout)
 * 3. Requeue any jobs that didn't finish
 * 4. Deregister worker
 * 5. Exit
 */
export function setupGracefulShutdown(
  workerId: string,
  stopPolling: () => void,
  getActiveJobCount: () => number,
  cleanup: () => Promise<void>
): void {
  let isShuttingDown = false;

  const shutdown = async (signal: string) => {
    if (isShuttingDown) return;
    isShuttingDown = true;

    logger.info(`\n🛑 Received ${signal}. Starting graceful shutdown...`);

    // Step 1: Stop polling for new jobs
    stopPolling();
    logger.info('⏸️  Stopped polling for new jobs');

    // Step 2: Wait for in-flight jobs (max 30s)
    const maxWaitMs = 30000;
    const startTime = Date.now();

    while (getActiveJobCount() > 0 && Date.now() - startTime < maxWaitMs) {
      const remaining = getActiveJobCount();
      logger.info(`⏳ Waiting for ${remaining} in-flight job(s) to complete...`);
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }

    const remaining = getActiveJobCount();
    if (remaining > 0) {
      logger.warn(`⚠️  ${remaining} job(s) still running after timeout — requeueing`);

      // Requeue jobs that are still claimed/running by this worker
      await Job.updateMany(
        { workerId, status: { $in: ['claimed', 'running'] } },
        {
          $set: {
            status: 'queued',
            workerId: null,
            claimedAt: null,
            startedAt: null,
            run_at: new Date(),
          },
        }
      );
    }

    // Step 3: Deregister worker
    await deregisterWorker(workerId);

    // Step 4: Cleanup connections
    await cleanup();

    logger.info('✅ Graceful shutdown complete. Goodbye!');
    process.exit(0);
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  // Handle uncaught exceptions
  process.on('uncaughtException', async (error) => {
    logger.error('Uncaught exception in worker', {
      error: error.message,
      stack: error.stack,
    });
    await shutdown('uncaughtException');
  });

  process.on('unhandledRejection', async (reason) => {
    logger.error('Unhandled rejection in worker', {
      reason: String(reason),
    });
  });
}

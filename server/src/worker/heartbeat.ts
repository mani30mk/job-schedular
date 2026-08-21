import { Worker, WorkerHeartbeat } from '../models';
import { logger } from '../utils/logger';
import os from 'os';

/**
 * Send a heartbeat for this worker.
 * Updates the worker document and creates a heartbeat record.
 */
export async function sendHeartbeat(
  workerId: string,
  currentJobs: number
): Promise<void> {
  try {
    const memoryUsage = Math.round(process.memoryUsage().heapUsed / 1024 / 1024);
    const cpuUsage = Math.round(os.loadavg()[0] * 100) / 100;

    await Promise.all([
      // Update worker's last heartbeat
      Worker.findByIdAndUpdate(workerId, {
        $set: {
          lastHeartbeat: new Date(),
          currentJobs,
          status: currentJobs > 0 ? 'active' : 'idle',
        },
      }),

      // Create heartbeat record
      WorkerHeartbeat.create({
        workerId,
        currentJobs,
        memoryUsage,
        cpuUsage,
        timestamp: new Date(),
      }),
    ]);

    logger.debug(`Heartbeat sent`, { workerId, currentJobs, memoryUsage, cpuUsage });
  } catch (error) {
    logger.error('Failed to send heartbeat', {
      workerId,
      error: (error as Error).message,
    });
  }
}

/**
 * Register this worker in the database.
 */
export async function registerWorker(
  name: string,
  maxConcurrency: number
): Promise<string> {
  const worker = await Worker.findOneAndUpdate(
    { name },
    {
      $set: {
        hostname: os.hostname(),
        pid: process.pid,
        status: 'idle',
        currentJobs: 0,
        maxConcurrency,
        lastHeartbeat: new Date(),
        startedAt: new Date(),
        stoppedAt: null,
      },
    },
    { upsert: true, new: true }
  );

  logger.info(`Worker registered: ${name} (${worker._id})`, {
    hostname: os.hostname(),
    pid: process.pid,
    maxConcurrency,
  });

  return worker._id.toString();
}

/**
 * Deregister this worker (mark as stopped).
 */
export async function deregisterWorker(workerId: string): Promise<void> {
  await Worker.findByIdAndUpdate(workerId, {
    $set: {
      status: 'dead',
      stoppedAt: new Date(),
      currentJobs: 0,
    },
  });
  logger.info(`Worker deregistered: ${workerId}`);
}

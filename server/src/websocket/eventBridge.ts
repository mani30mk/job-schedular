import { getRedis, createRedisClient } from '../config/redis';
import { getSocketServer } from './socketServer';
import { logger } from '../utils/logger';

const JOB_UPDATES_CHANNEL = 'job-updates';

/**
 * Event payload published when a job's state changes.
 */
export interface JobStateEvent {
  jobId: string;
  queueId: string;
  from: string;
  to: string;
  workerId: string;
  timestamp: string;
}

/**
 * Publish a job state change event to Redis Pub/Sub.
 * Called from the worker process after each status transition.
 * The API server subscribes to this channel and emits to Socket.io clients.
 */
export async function publishJobStateChange(event: JobStateEvent): Promise<void> {
  // Always emit to local Socket.io instance directly (ensures instant UI updates even without Redis cluster)
  const io = getSocketServer();
  if (io) {
    io.emit('job:state_changed', event);
  }

  // Also publish to Redis Pub/Sub for multi-instance clusters
  try {
    const redis = getRedis();
    if (redis.status === 'ready' || redis.status === 'connect') {
      await redis.publish(JOB_UPDATES_CHANNEL, JSON.stringify(event));
    }
  } catch (error) {
    // Redis offline: local emit was already performed above
  }
}

/**
 * Subscribe to Redis job-updates channel and forward events to Socket.io clients.
 * Called once during API server startup.
 */
export function subscribeToJobUpdates(): void {
  try {
    const subscriber = createRedisClient();

    subscriber.subscribe(JOB_UPDATES_CHANNEL, (err?: Error | null) => {
      if (err) {
        logger.debug('Redis job-updates subscription pending connection');
        return;
      }
      logger.info(`📡 Subscribed to Redis channel: ${JOB_UPDATES_CHANNEL}`);
    });

    subscriber.on('message', (channel: string, message: string) => {
      if (channel !== JOB_UPDATES_CHANNEL) return;

      try {
        const event: JobStateEvent = JSON.parse(message);
        const io = getSocketServer();

        if (io) {
          io.emit('job:state_changed', event);
        }
      } catch (error) {
        logger.error('Failed to process job-updates message', {
          error: (error as Error).message,
        });
      }
    });
  } catch (err) {
    logger.debug('Redis subscriber initialization deferred');
  }
}

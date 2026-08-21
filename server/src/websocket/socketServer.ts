import { Server as HttpServer } from 'http';
import { Server as SocketServer } from 'socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import { getRedis, createRedisClient } from '../config/redis';
import { logger } from '../utils/logger';

let io: SocketServer | null = null;

/**
 * Initialize Socket.io server with Redis Pub/Sub adapter.
 *
 * The Redis adapter ensures that events published by any API server instance
 * are broadcast to clients connected to ALL instances — critical for
 * multi-instance deployments behind a load balancer.
 *
 * Events emitted to clients:
 *   - 'job:state_changed' — { jobId, queueId, from, to, workerId, timestamp }
 *   - 'worker:status_changed' — { workerId, status, timestamp }
 */
export function initSocketServer(httpServer: HttpServer): SocketServer {
  io = new SocketServer(httpServer, {
    cors: {
      origin: ['http://localhost:3000', 'http://localhost:5173'],
      credentials: true,
    },
    // Clients that lose connection will automatically reconnect
    pingTimeout: 60000,
    pingInterval: 25000,
  });

  // Attach Redis Pub/Sub adapter for multi-instance broadcasting
  try {
    const pubClient = createRedisClient();
    const subClient = createRedisClient();
    io.adapter(createAdapter(pubClient, subClient));
  } catch (err) {
    logger.warn('Redis adapter initialization deferred (single-instance memory adapter active)');
  }

  io.on('connection', (socket) => {
    logger.info(`🔌 Dashboard connected: ${socket.id}`);

    socket.on('disconnect', () => {
      logger.debug(`Dashboard disconnected: ${socket.id}`);
    });
  });

  logger.info('🔌 Socket.io server initialized');
  return io;
}

/**
 * Get the Socket.io server instance.
 * Returns null if not initialized (e.g., in worker process).
 */
export function getSocketServer(): SocketServer | null {
  return io;
}

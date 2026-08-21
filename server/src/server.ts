import http from 'http';
import app from './app';
import { env } from './config/env';
import { connectDB } from './config/db';
import { getRedis } from './config/redis';
import { workersService } from './modules/workers/workers.service';
import { initSocketServer } from './websocket/socketServer';
import { subscribeToJobUpdates } from './websocket/eventBridge';

const STALE_WORKER_CHECK_INTERVAL = 30000; // 30s

async function startServer() {
  try {
    // Connect to MongoDB
    await connectDB();

    // Initialize Redis connection
    getRedis();

    // Create HTTP server (shared between Express and Socket.io)
    const httpServer = http.createServer(app);

    // Initialize Socket.io with Redis Pub/Sub adapter
    initSocketServer(httpServer);

    // Subscribe to worker job-updates channel → emit to Socket.io clients
    subscribeToJobUpdates();

    // Start listening
    httpServer.listen(env.PORT, () => {
      console.log(`\n🚀 Job Scheduler API running on http://localhost:${env.PORT}`);
      console.log(`🔌 Socket.io attached (real-time events enabled)`);
      console.log(`📡 Environment: ${env.NODE_ENV}`);
      console.log(`🔗 Health check: http://localhost:${env.PORT}/api/health\n`);
    });

    // ── Independent stale-worker recovery ────────────────────────────
    // Runs in the API server process, NOT inside any worker.
    // If all workers crash, this still detects them and requeues stuck jobs.
    setInterval(async () => {
      try {
        await workersService.detectAndRecoverStaleWorkers();
      } catch (error) {
        console.error('Stale worker recovery error:', (error as Error).message);
      }
    }, STALE_WORKER_CHECK_INTERVAL);

  } catch (error) {
    console.error('❌ Failed to start server:', error);
    process.exit(1);
  }
}

startServer();



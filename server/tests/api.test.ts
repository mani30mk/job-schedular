import dotenv from 'dotenv';
dotenv.config();

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import supertest from 'supertest';
import mongoose from 'mongoose';
import app from '../src/app';
import { User, Project, Queue, Job, RetryPolicy } from '../src/models';

const TEST_MONGODB_URI = process.env.MONGODB_URI?.replace('/jobscheduler', '/jobscheduler_test') || 'mongodb://localhost:27017/jobscheduler_test';
const request = supertest(app);

describe('API Integration Tests', () => {
  let accessToken: string;
  let projectId: string;
  let queueId: string;

  beforeAll(async () => {
    await mongoose.connect(TEST_MONGODB_URI);
    await Promise.all([
      User.deleteMany({}),
      Project.deleteMany({}),
      Queue.deleteMany({}),
      Job.deleteMany({}),
      RetryPolicy.deleteMany({}),
    ]);
  });

  afterAll(async () => {
    await Promise.all([
      User.deleteMany({}),
      Project.deleteMany({}),
      Queue.deleteMany({}),
      Job.deleteMany({}),
      RetryPolicy.deleteMany({}),
    ]);
    await mongoose.disconnect();
    const { disconnectRedis } = await import('../src/config/redis');
    await disconnectRedis();
  });

  describe('Auth', () => {
    it('POST /api/auth/register — should register a new user', async () => {
      const res = await request.post('/api/auth/register').send({
        name: 'Test User',
        email: 'test@example.com',
        password: 'password123',
      });

      expect(res.status).toBe(201);
      expect(res.body.accessToken).toBeDefined();
      expect(res.body.refreshToken).toBeDefined();
      expect(res.body.user.email).toBe('test@example.com');
      accessToken = res.body.accessToken;
    });

    it('POST /api/auth/login — should login with correct credentials', async () => {
      const res = await request.post('/api/auth/login').send({
        email: 'test@example.com',
        password: 'password123',
      });

      expect(res.status).toBe(200);
      expect(res.body.accessToken).toBeDefined();
      accessToken = res.body.accessToken;
    });

    it('POST /api/auth/login — should reject wrong password', async () => {
      const res = await request.post('/api/auth/login').send({
        email: 'test@example.com',
        password: 'wrongpassword',
      });

      expect(res.status).toBe(401);
    });
  });

  describe('Projects', () => {
    it('POST /api/projects — should create a project', async () => {
      const res = await request
        .post('/api/projects')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ name: 'Test Project', description: 'A test project' });

      expect(res.status).toBe(201);
      expect(res.body.name).toBe('Test Project');
      projectId = res.body._id;
    });

    it('GET /api/projects — should list projects', async () => {
      const res = await request
        .get('/api/projects')
        .set('Authorization', `Bearer ${accessToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.length).toBe(1);
    });

    it('should reject unauthenticated requests', async () => {
      const res = await request.get('/api/projects');
      expect(res.status).toBe(401);
    });
  });

  describe('Queues', () => {
    it('POST /api/projects/:id/queues — should create a queue with retry policy', async () => {
      const res = await request
        .post(`/api/projects/${projectId}/queues`)
        .set('Authorization', `Bearer ${accessToken}`)
        .send({
          name: 'email-queue',
          concurrency: 5,
          retryPolicy: {
            strategy: 'exponential',
            baseDelay: 2000,
            maxRetries: 5,
          },
        });

      expect(res.status).toBe(201);
      expect(res.body.name).toBe('email-queue');
      expect(res.body.retryPolicy.strategy).toBe('exponential');
      queueId = res.body._id;
    });

    it('PATCH /api/queues/:id — should pause a queue', async () => {
      const res = await request
        .patch(`/api/queues/${queueId}`)
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ isPaused: true });

      expect(res.status).toBe(200);
      expect(res.body.isPaused).toBe(true);

      // Unpause for next tests
      await request
        .patch(`/api/queues/${queueId}`)
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ isPaused: false });
    });
  });

  describe('Jobs', () => {
    it('POST /api/queues/:id/jobs — should create an immediate job', async () => {
      const res = await request
        .post(`/api/queues/${queueId}/jobs`)
        .set('Authorization', `Bearer ${accessToken}`)
        .send({
          name: 'Send welcome email',
          type: 'immediate',
          payload: { to: 'user@example.com', template: 'welcome' },
          priority: 5,
        });

      expect(res.status).toBe(201);
      expect(res.body.status).toBe('queued');
      expect(res.body.type).toBe('immediate');
    });

    it('POST /api/queues/:id/jobs — should create a delayed job', async () => {
      const res = await request
        .post(`/api/queues/${queueId}/jobs`)
        .set('Authorization', `Bearer ${accessToken}`)
        .send({
          name: 'Delayed notification',
          type: 'delayed',
          delayMs: 60000,
          payload: { message: 'Hello after 1 minute' },
        });

      expect(res.status).toBe(201);
      expect(res.body.status).toBe('scheduled');
      expect(res.body.type).toBe('delayed');
    });

    it('POST /api/queues/:id/jobs — should create a recurring job', async () => {
      const res = await request
        .post(`/api/queues/${queueId}/jobs`)
        .set('Authorization', `Bearer ${accessToken}`)
        .send({
          name: 'Cleanup expired sessions',
          type: 'recurring',
          cronExpression: '0 * * * *',
          payload: { action: 'cleanup' },
        });

      expect(res.status).toBe(201);
      expect(res.body.type).toBe('recurring');
      expect(res.body.cronExpression).toBe('0 * * * *');
    });

    it('GET /api/jobs — should list jobs with filters', async () => {
      const res = await request
        .get('/api/jobs?status=queued')
        .set('Authorization', `Bearer ${accessToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.length).toBeGreaterThan(0);
      expect(res.body.pagination).toBeDefined();
    });

    it('GET /api/stats/overview — should return dashboard stats', async () => {
      const res = await request
        .get('/api/stats/overview')
        .set('Authorization', `Bearer ${accessToken}`);

      expect(res.status).toBe(200);
      expect(res.body.totalJobs).toBeGreaterThan(0);
      expect(res.body.statusBreakdown).toBeDefined();
    });
  });

  describe('Health', () => {
    it('GET /api/health — should return health status', async () => {
      const res = await request.get('/api/health');

      expect(res.status).toBe(200);
      expect(res.body.status).toBe('ok');
    });
  });
});

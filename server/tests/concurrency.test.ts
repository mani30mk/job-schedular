import dotenv from 'dotenv';
dotenv.config();

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import { Job, Queue, Project, User, RetryPolicy } from '../src/models';

const TEST_MONGODB_URI = process.env.MONGODB_URI?.replace('/jobscheduler', '/jobscheduler_test') || 'mongodb://localhost:27017/jobscheduler_test';

describe('Atomic Job Claiming — Concurrency Test', () => {
  let queueId: string;

  beforeAll(async () => {
    await mongoose.connect(TEST_MONGODB_URI);

    // Clean test data
    await Promise.all([
      Job.deleteMany({}),
      Queue.deleteMany({}),
      Project.deleteMany({}),
      User.deleteMany({}),
      RetryPolicy.deleteMany({}),
    ]);

    // Create test user, project, queue
    const user = await User.create({
      email: 'test@test.com',
      password: 'hashedpassword',
      name: 'Test User',
    });

    const project = await Project.create({
      name: 'Test Project',
      userId: user._id,
    });

    const queue = await Queue.create({
      name: 'test-queue',
      projectId: project._id,
      concurrency: 10,
    });

    queueId = queue._id.toString();

    await RetryPolicy.create({
      queueId: queue._id,
      strategy: 'exponential',
      baseDelay: 1000,
      maxDelay: 300000,
      maxRetries: 3,
      jitter: true,
    });
  });

  afterAll(async () => {
    await Promise.all([
      Job.deleteMany({}),
      Queue.deleteMany({}),
      Project.deleteMany({}),
      User.deleteMany({}),
      RetryPolicy.deleteMany({}),
    ]);
    await mongoose.disconnect();
    // Force-close any dangling Redis connections to prevent process hang
    const { disconnectRedis } = await import('../src/config/redis');
    await disconnectRedis();
  });

  it('should allow exactly one worker to claim each job when 10 workers race', async () => {
    const NUM_JOBS = 20;
    const NUM_WORKERS = 10;

    // Create jobs
    const jobDocs = Array.from({ length: NUM_JOBS }, (_, i) => ({
      queueId: new mongoose.Types.ObjectId(queueId),
      type: 'immediate' as const,
      status: 'queued' as const,
      name: `Concurrency Test Job ${i + 1}`,
      payload: { index: i },
      priority: 0,
      run_at: new Date(),
      maxRetries: 3,
    }));

    await Job.insertMany(jobDocs);

    // Simulate 10 workers all claiming simultaneously
    const claimResults: (any | null)[] = [];

    const claimJob = async (workerId: string): Promise<any[]> => {
      const claimed: any[] = [];
      // Each worker tries to claim as many jobs as possible
      while (true) {
        const job = await Job.findOneAndUpdate(
          {
            status: 'queued',
            queueId: new mongoose.Types.ObjectId(queueId),
            run_at: { $lte: new Date() },
          },
          {
            $set: {
              status: 'claimed',
              workerId: new mongoose.Types.ObjectId(),
              claimedAt: new Date(),
            },
          },
          {
            sort: { priority: -1, run_at: 1 },
            new: true,
          }
        );

        if (!job) break; // No more jobs to claim
        claimed.push(job);
      }
      return claimed;
    };

    // Launch all workers in parallel
    const workerPromises = Array.from({ length: NUM_WORKERS }, (_, i) =>
      claimJob(`worker-${i}`)
    );

    const results = await Promise.all(workerPromises);
    const allClaimed = results.flat();

    // ASSERTIONS:

    // 1. Total claimed jobs should equal total available jobs
    expect(allClaimed.length).toBe(NUM_JOBS);

    // 2. Each job ID should appear exactly once (no double-claims)
    const claimedIds = allClaimed.map((j) => j._id.toString());
    const uniqueIds = new Set(claimedIds);
    expect(uniqueIds.size).toBe(NUM_JOBS);

    // 3. No jobs should remain in 'queued' status
    const remainingQueued = await Job.countDocuments({
      queueId: new mongoose.Types.ObjectId(queueId),
      status: 'queued',
    });
    expect(remainingQueued).toBe(0);

    // 4. All jobs should be in 'claimed' status
    const claimedCount = await Job.countDocuments({
      queueId: new mongoose.Types.ObjectId(queueId),
      status: 'claimed',
    });
    expect(claimedCount).toBe(NUM_JOBS);

    console.log(`\n✅ Concurrency test passed!`);
    console.log(`   ${NUM_JOBS} jobs claimed by ${NUM_WORKERS} parallel workers`);
    console.log(`   ${uniqueIds.size} unique claims (expected: ${NUM_JOBS})`);
    console.log(`   0 double-claims ✓`);
    console.log(`   0 remaining queued jobs ✓\n`);
  });

  it('should return null when no jobs are available to claim', async () => {
    // All jobs were claimed in the previous test, so no jobs should be available
    const job = await Job.findOneAndUpdate(
      {
        status: 'queued',
        queueId: new mongoose.Types.ObjectId(queueId),
        run_at: { $lte: new Date() },
      },
      {
        $set: {
          status: 'claimed',
          claimedAt: new Date(),
        },
      },
      { new: true }
    );

    expect(job).toBeNull();
  });
});

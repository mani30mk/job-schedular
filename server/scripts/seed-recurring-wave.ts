import mongoose from 'mongoose';
import { User, Project, Queue, RetryPolicy, Job, JobExecution, Worker } from '../src/models';

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/jobscheduler';

async function seedWave() {
  console.log('Connecting to MongoDB...');
  await mongoose.connect(MONGODB_URI);
  console.log('Connected to MongoDB');

  // Find or create a worker record for execution logs
  let worker = await Worker.findOne({ status: 'active' });
  if (!worker) {
    worker = await Worker.findOne({});
  }
  const workerId = worker ? worker._id : new mongoose.Types.ObjectId();

  // 1. Find all registered users
  const users = await User.find({});
  if (users.length === 0) {
    console.log('No users found in DB.');
    await mongoose.disconnect();
    return;
  }

  console.log(`Found ${users.length} user(s): ${users.map((u) => u.name || u.email).join(', ')}`);

  for (const user of users) {
    console.log(`\nSetting up Queue & Recurring Wave for user: ${user.name} (${user.email})`);

    // 2. Find or create Project
    let project = await Project.findOne({ userId: user._id });
    if (!project) {
      project = await Project.create({
        name: 'Telemetry & Automation',
        description: 'Automated background tasks and telemetry',
        userId: user._id,
      });
      console.log(`✅ Created Project: "${project.name}"`);
    } else {
      console.log(`ℹ️ Using Project: "${project.name}"`);
    }

    // 3. Find or create Queue
    let queue = await Queue.findOne({ projectId: project._id, name: 'cron-worker-queue' });
    if (!queue) {
      queue = await Queue.create({
        name: 'cron-worker-queue',
        description: 'Continuous recurring task execution queue',
        projectId: project._id,
        concurrency: 5,
        priority: 10,
        rateLimitPerMinute: 0,
      });

      const retryPolicy = await RetryPolicy.create({
        queueId: queue._id,
        strategy: 'exponential',
        baseDelay: 1000,
        maxDelay: 60000,
        maxRetries: 3,
        jitter: true,
      });

      queue.retryPolicyId = retryPolicy._id;
      await queue.save();
      console.log(`✅ Created Queue: "${queue.name}" with Retry Policy`);
    } else {
      console.log(`ℹ️ Using Queue: "${queue.name}"`);
    }

    // 4. Create Recurring Job if not exists
    let recurringJob = await Job.findOne({ queueId: queue._id, type: 'recurring' });
    if (!recurringJob) {
      recurringJob = await Job.create({
        name: 'Telemetry Heartbeat (1m)',
        type: 'recurring',
        status: 'scheduled',
        queueId: queue._id,
        priority: 5,
        cronExpression: '*/1 * * * *',
        payload: { duration: 800, failRate: 0.15 },
        maxRetries: 3,
        run_at: new Date(),
      });
      console.log(`✅ Created Recurring Job: "${recurringJob.name}" (cron: */1 * * * *)`);
    } else {
      console.log(`ℹ️ Recurring Job already exists: "${recurringJob.name}"`);
    }

    // 5. Seed historical data points across recent intervals for an immediate continuous wave
    console.log('Seeding time-series data points for continuous area wave...');
    const now = Date.now();
    const intervals = [
      { offsetMin: 25, completed: 4, failed: 1 },
      { offsetMin: 20, completed: 7, failed: 2 },
      { offsetMin: 15, completed: 11, failed: 1 },
      { offsetMin: 10, completed: 16, failed: 3 },
      { offsetMin: 5, completed: 19, failed: 2 },
      { offsetMin: 1, completed: 14, failed: 1 },
    ];

    for (const point of intervals) {
      const time = new Date(now - point.offsetMin * 60 * 1000);

      // Create dummy completed executions
      for (let i = 0; i < point.completed; i++) {
        const dummyJob = await Job.create({
          name: `Heartbeat Sample -${point.offsetMin}m #${i + 1}`,
          type: 'immediate',
          status: 'completed',
          queueId: queue._id,
          priority: 0,
          payload: { duration: 400 },
          completedAt: time,
          run_at: time,
        });

        await JobExecution.create({
          jobId: dummyJob._id,
          workerId: workerId,
          attempt: 1,
          status: 'completed',
          startedAt: new Date(time.getTime() - 400),
          finishedAt: time,
          duration: 400,
          result: { success: true },
        });
      }

      // Create dummy failed executions
      for (let j = 0; j < point.failed; j++) {
        const dummyFailJob = await Job.create({
          name: `Failed Retry Sample -${point.offsetMin}m #${j + 1}`,
          type: 'immediate',
          status: 'failed',
          queueId: queue._id,
          priority: 0,
          payload: { duration: 200 },
          run_at: time,
        });

        await JobExecution.create({
          jobId: dummyFailJob._id,
          workerId: workerId,
          attempt: 1,
          status: 'failed',
          startedAt: new Date(time.getTime() - 200),
          finishedAt: time,
          duration: 200,
          error: 'Simulated Network Glitch (502)',
        });
      }
    }
    console.log(`✅ Generated smooth historical wave telemetry for user: ${user.name}`);
  }

  await mongoose.disconnect();
  console.log('\n🎉 ALL DONE! Continuous wave is ready on the Dashboard.');
}

seedWave().catch((err) => {
  console.error('Error seeding wave:', err);
  process.exit(1);
});

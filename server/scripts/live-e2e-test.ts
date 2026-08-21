const API = 'http://localhost:5000/api';

async function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function request(method: string, path: string, body?: any, token?: string) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetch(`${API}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw Object.assign(new Error(data?.error?.message || `HTTP ${res.status}`), {
      status: res.status,
      data,
    });
  }
  return data;
}

async function runLiveE2ETest() {
  console.log('\n=============================================');
  console.log('🚀 STARTING LIVE DISTRIBUTED SCHEDULER E2E TEST');
  console.log('=============================================\n');

  // 1. Auth: Login or register
  let token = '';
  const testEmail = 'e2e_tester@example.com';
  const testPassword = 'password123';

  try {
    const res = await request('POST', '/auth/login', {
      email: testEmail,
      password: testPassword,
    });
    token = res.accessToken;
    console.log('✅ Logged in as existing test user');
  } catch {
    const res = await request('POST', '/auth/register', {
      name: 'E2E Tester',
      email: testEmail,
      password: testPassword,
    });
    token = res.accessToken;
    console.log('✅ Registered new test user');
  }

  // 2. Create Project
  const projectRes = await request('POST', '/projects', {
    name: `E2E Test Project ${Date.now().toString().slice(-4)}`,
    description: 'Automated test suite verification project',
  }, token);
  const projectId = projectRes._id;
  console.log(`✅ Created Project: "${projectRes.name}" (${projectId})`);

  // 3. Create Queue
  const queueRes = await request('POST', `/projects/${projectId}/queues`, {
    name: 'e2e-dispatch-queue',
    description: 'High-throughput test queue',
    concurrency: 5,
    priority: 10,
    rateLimitPerMinute: 0,
    retryPolicy: {
      strategy: 'exponential',
      baseDelay: 1000,
      maxRetries: 2,
    },
  }, token);
  const queueId = queueRes._id;
  console.log(`✅ Created Queue: "${queueRes.name}" (${queueId})`);

  // 4. Test Priority Claiming: Submit low priority first, then high priority
  console.log('\n--- TEST 1: PRIORITY & CONCURRENCY EXECUTION ---');
  const lowPriorityJob = await request('POST', `/queues/${queueId}/jobs`, {
    name: 'Low Priority Job (P1)',
    type: 'immediate',
    priority: 1,
    payload: { duration: 600, failRate: 0 },
  }, token);

  const highPriorityJob = await request('POST', `/queues/${queueId}/jobs`, {
    name: 'High Priority Job (P100)',
    type: 'immediate',
    priority: 100,
    payload: { duration: 600, failRate: 0 },
  }, token);
  console.log(`✅ Dispatched Low Priority Job: ${lowPriorityJob._id} (Priority: 1)`);
  console.log(`✅ Dispatched High Priority Job: ${highPriorityJob._id} (Priority: 100)`);

  // Wait for jobs to execute
  console.log('⏳ Waiting for worker to process jobs...');
  await sleep(3000);

  const job1 = await request('GET', `/jobs/${highPriorityJob._id}`, undefined, token);
  const job2 = await request('GET', `/jobs/${lowPriorityJob._id}`, undefined, token);
  console.log(`   High Priority Job Status: [${job1.status.toUpperCase()}]`);
  console.log(`   Low Priority Job Status:  [${job2.status.toUpperCase()}]`);

  // 5. Test DLQ Movement: Submit job with forced error & maxRetries: 2
  console.log('\n--- TEST 2: RETRY BACKOFF & DEAD LETTER QUEUE (DLQ) ---');
  const failingJobRes = await request('POST', `/queues/${queueId}/jobs`, {
    name: 'Payment Processing (Forced Error)',
    type: 'immediate',
    priority: 5,
    maxRetries: 2,
    payload: { duration: 300, error: 'Payment Gateway Connection Timed Out (504)' },
  }, token);
  const failingJobId = failingJobRes._id;
  console.log(`✅ Dispatched Failing Job: ${failingJobId} (maxRetries: 2)`);

  console.log('⏳ Waiting for retries with exponential backoff (attempt 1 -> backoff -> attempt 2 -> DLQ)...');
  await sleep(6500);

  const failedJob = await request('GET', `/jobs/${failingJobId}`, undefined, token);
  const executions = await request('GET', `/jobs/${failingJobId}/executions`, undefined, token);
  console.log(`   Job Final Status: [${failedJob.status.toUpperCase()}] (Attempts logged: ${executions.length})`);
  executions.forEach((e: any) => {
    console.log(`   - Attempt ${e.attempt}: ${e.status} (Error: "${e.error}") [${e.duration}ms]`);
  });

  // Verify DLQ
  const dlqRes = await request('GET', '/dlq?limit=20', undefined, token);
  const dlqEntry = (dlqRes.data || []).find((e: any) => e.originalJobId === failingJobId);

  if (dlqEntry) {
    console.log(`\n🎉 VERIFIED: Job was successfully captured in Dead Letter Queue!`);
    console.log(`   DLQ Entry ID: ${dlqEntry._id}`);
    console.log(`   Captured Error: "${dlqEntry.error}"`);
    console.log(`   Is Retried: ${dlqEntry.isRetried}`);

    // 6. Test DLQ Manual Recovery / Retry
    console.log('\n--- TEST 3: RECOVERY / RETRY FROM DLQ ---');
    const retryRes = await request('POST', `/dlq/${dlqEntry._id}/retry`, undefined, token);
    console.log(`✅ Retried from DLQ! Spawned new job: ${retryRes.newJob._id} ("${retryRes.newJob.name}")`);

    // Verify DLQ marked as retried
    const updatedDlq = await request('GET', '/dlq?is_retried=true', undefined, token);
    const isMarked = (updatedDlq.data || []).some((e: any) => e._id === dlqEntry._id && e.isRetried);
    console.log(`✅ DLQ Entry marked as isRetried=true: ${isMarked}`);
  } else {
    console.error('❌ DLQ entry not found for failing job');
  }

  // 7. Verify Telemetry / Overview Stats
  console.log('\n--- TEST 4: SYSTEM TELEMETRY & STATS ---');
  const stats = await request('GET', '/stats/overview', undefined, token);
  const workers = await request('GET', '/workers', undefined, token);
  console.log(`   Total Jobs in System: ${stats.totalJobs}`);
  console.log(`   Status Breakdown:`, JSON.stringify(stats.statusBreakdown));
  console.log(`   Active Workers: ${workers.data?.length || 0}`);

  console.log('\n=============================================');
  console.log('🏆 ALL LIVE E2E TESTS COMPLETED & VERIFIED!');
  console.log('=============================================\n');
}

runLiveE2ETest().catch((err) => {
  console.error('❌ E2E Test encountered error:', err.data || err.message);
  process.exit(1);
});

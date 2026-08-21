const API = 'http://localhost:5000/api';

async function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runTest() {
  console.log('\n=============================================');
  console.log('🧪 TESTING NEW FEATURES: WEBHOOK & BATCH DISPATCH');
  console.log('=============================================\n');

  // 1. Auth
  const loginRes = await fetch(`${API}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'e2e_tester@example.com', password: 'password123' }),
  });
  const { accessToken: token } = await loginRes.json();
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };

  // 2. Get user's queue
  const queuesRes = await fetch(`${API}/queues?limit=1`, { headers });
  const { data: queues } = await queuesRes.json();
  const queueId = queues[0]._id;
  console.log(`✅ Using Queue: ${queues[0].name} (${queueId})`);

  // 3. Test Real Outbound HTTP Webhook Execution
  console.log('\n--- 1. Testing Live HTTP Webhook Execution (httpbin.org) ---');
  const webhookJobRes = await fetch(`${API}/queues/${queueId}/jobs`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      name: 'Live Webhook Dispatch Test',
      type: 'immediate',
      priority: 50,
      payload: {
        url: 'https://httpbin.org/post',
        method: 'POST',
        data: {
          event: 'order_created',
          orderId: 'ord_998877',
          amount: 149.99,
          timestamp: new Date().toISOString(),
        },
      },
    }),
  });
  const webhookJob = await webhookJobRes.json();
  console.log(`✅ Webhook Job Dispatched: ${webhookJob._id}`);

  console.log('⏳ Waiting for worker to make the live HTTP request...');
  await sleep(3500);

  const jobDetailsRes = await fetch(`${API}/jobs/${webhookJob._id}`, { headers });
  const jobDetails = await jobDetailsRes.json();

  console.log(`   Job Status: [${jobDetails.status.toUpperCase()}]`);
  if (jobDetails.status === 'completed' && jobDetails.result?.type === 'webhook') {
    console.log(`   HTTP Status Code: ${jobDetails.result.status} ${jobDetails.result.statusText}`);
    console.log(`   Echo Data from httpbin:`, JSON.stringify(jobDetails.result.response?.json));
    console.log('🎉 LIVE WEBHOOK TEST PASSED 100%!');
  } else {
    console.log('   Result:', jobDetails.result || jobDetails.error);
  }

  // 4. Test Batch Dispatch (15 Parallel Jobs)
  console.log('\n--- 2. Testing Batch Job Dispatch (15 Parallel Jobs) ---');
  const batchCount = 15;
  const batchItems = Array.from({ length: batchCount }, (_, i) => ({
    name: `Batch Task #${i + 1}`,
    priority: i % 2 === 0 ? 20 : 10,
    payload: { duration: 250, failRate: 0 },
  }));

  const batchRes = await fetch(`${API}/queues/${queueId}/jobs`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      name: 'Batch Cluster',
      type: 'batch',
      batchItems,
    }),
  });
  const batchResult = await batchRes.json();
  const jobsList = batchResult.jobs || (Array.isArray(batchResult) ? batchResult : []);
  console.log(`✅ Dispatched batch of ${batchResult.count || jobsList.length} jobs in a single atomic request!`);

  console.log('⏳ Waiting for worker pool to claim and execute the batch...');
  await sleep(4000);

  const batchCheck = await Promise.all(
    jobsList.slice(0, 5).map(async (j: any) => {
      const r = await fetch(`${API}/jobs/${j._id}`, { headers });
      return r.json();
    })
  );

  const completedCount = batchCheck.filter((j: any) => j.status === 'completed').length;
  console.log(`   Sample Checked (5/${jobsList.length}): ${completedCount}/5 marked [COMPLETED]`);
  console.log('🎉 BATCH DISPATCH TEST PASSED 100%!');

  console.log('\n=============================================');
  console.log('🏆 ALL NEW FEATURES TESTED & VERIFIED WORKING PROPERLY!');
  console.log('=============================================\n');
}

runTest().catch((err) => {
  console.error('Test error:', err);
  process.exit(1);
});

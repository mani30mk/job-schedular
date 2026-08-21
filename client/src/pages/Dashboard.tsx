import { useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  PieChart, Pie, Cell, Legend, AreaChart, Area,
} from 'recharts';
import {
  ListChecks, CheckCircle, XCircle, Clock, Server, AlertTriangle, Zap, TrendingUp,
  ArrowUpRight, ArrowDownRight, Layers, PlayCircle, ShieldCheck
} from 'lucide-react';
import api from '../api/client';
import { usePolling } from '../hooks/usePolling';
import { useSocket } from '../hooks/useSocket';

interface OverviewStats {
  totalJobs: number;
  statusBreakdown: Record<string, number>;
  throughput: Array<{ _id: any; completed: number; failed: number; timestamp: string }>;
  jobsByType: Record<string, number>;
}

const PASTEL_STATUS_COLORS: Record<string, string> = {
  queued: '#FCD34D',
  scheduled: '#C084FC',
  claimed: '#FBBF24',
  running: '#38BDF8',
  completed: '#34D399',
  failed: '#FB7185',
  dead: '#94A3B8',
};

const DEFAULT_STATS: OverviewStats = {
  totalJobs: 0,
  statusBreakdown: { queued: 0, scheduled: 0, claimed: 0, running: 0, completed: 0, failed: 0, dead: 0 },
  throughput: [],
  jobsByType: {},
};

export default function Dashboard() {
  const navigate = useNavigate();
  const [stats, setStats] = useState<OverviewStats | null>(null);
  const [workerCount, setWorkerCount] = useState(0);
  const [dlqCount, setDlqCount] = useState(0);

  const fetchData = useCallback(async () => {
    try {
      const [statsRes, workersRes, dlqRes] = await Promise.allSettled([
        api.get('/stats/overview'),
        api.get('/workers?limit=100'),
        api.get('/dlq/count'),
      ]);

      if (statsRes.status === 'fulfilled' && statsRes.value?.data) {
        setStats(statsRes.value.data);
      } else {
        setStats((prev) => prev || DEFAULT_STATS);
      }

      if (workersRes.status === 'fulfilled' && workersRes.value?.data) {
        const activeWorkers = (workersRes.value.data.data || []).filter(
          (w: any) => w.status !== 'dead'
        ).length;
        setWorkerCount(activeWorkers);
      }

      if (dlqRes.status === 'fulfilled' && dlqRes.value?.data) {
        setDlqCount(dlqRes.value.data.count || 0);
      }
    } catch (err) {
      console.error('Failed to fetch dashboard data', err);
      setStats((prev) => prev || DEFAULT_STATS);
    }
  }, []);

  // Real-time: refetch on any job state change via Socket.io
  // Polling (3s) remains as a network fallback
  useSocket({ onJobStateChanged: () => fetchData() });
  usePolling(fetchData, 3000);

  if (!stats) {
    return (
      <div className="loading-center">
        <div className="loading-spinner" />
      </div>
    );
  }

  const { statusBreakdown } = stats;
  const totalCompleted = statusBreakdown.completed || 0;
  const totalFailed = statusBreakdown.failed || 0;
  const totalRunning = statusBreakdown.running || 0;
  const totalQueued = statusBreakdown.queued || 0;

  const successRate = totalCompleted + totalFailed > 0
    ? (totalCompleted / (totalCompleted + totalFailed)) * 100
    : 100;

  const pieData = Object.entries(statusBreakdown)
    .filter(([_, count]) => count > 0)
    .map(([status, count]) => ({ name: status, value: count }));

  const throughputData = stats.throughput.map((t) => ({
    time: new Date(t.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    completed: t.completed,
    failed: t.failed,
  }));

  const formattedTotal = stats.totalJobs >= 1000
    ? (stats.totalJobs / 1000).toFixed(1) + 'k'
    : stats.totalJobs.toString();

  return (
    <div>
      <div className="page-header">
        <h1>Your queues & jobs overview</h1>
        <p>Real-time distributed scheduling telemetry and worker orchestration</p>
      </div>

      {/* Bento Grid (Matching reference layout) */}
      <div className="bento-dashboard-grid">
        {/* Left Column: Donut ring + 3 Pastel Cards */}
        <div className="bento-left-col">
          {/* Hero Donut Card */}
          <div className="donut-hero-card">
            <div className="donut-hero-inner">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={pieData.length > 0 ? pieData : [{ name: 'none', value: 1 }]}
                    cx="50%"
                    cy="50%"
                    innerRadius={70}
                    outerRadius={95}
                    paddingAngle={pieData.length > 1 ? 4 : 0}
                    dataKey="value"
                    stroke="none"
                  >
                    {pieData.length > 0 ? (
                      pieData.map((entry) => (
                        <Cell
                          key={entry.name}
                          fill={PASTEL_STATUS_COLORS[entry.name] || '#CBD5E1'}
                        />
                      ))
                    ) : (
                      <Cell fill="#E2E8F0" />
                    )}
                  </Pie>
                </PieChart>
              </ResponsiveContainer>
              <div className="donut-hero-center">
                <div className="donut-hero-value">{formattedTotal}</div>
                <div className="donut-hero-label">Total Jobs</div>
              </div>
            </div>
          </div>

          {/* Pastel Card 1: Completed Jobs (Pink) */}
          <div className="pastel-stat-card pink">
            <div className="pastel-stat-header">
              <div className="pastel-stat-title">
                <CheckCircle size={17} />
                <span>Jobs completed</span>
              </div>
              <div className="pastel-stat-badge">
                <ArrowUpRight size={13} />
                <span>{Math.round(successRate)}%</span>
              </div>
            </div>
            <div className="pastel-stat-amount">{totalCompleted.toLocaleString()}</div>
            <div className="pastel-stat-subtitle">Total successful executions</div>
          </div>

          {/* Pastel Card 2: Active / Queued (Blue) */}
          <div className="pastel-stat-card blue">
            <div className="pastel-stat-header">
              <div className="pastel-stat-title">
                <Zap size={17} />
                <span>In-flight workload</span>
              </div>
              <div className="pastel-stat-badge">
                <span>{totalRunning} running</span>
              </div>
            </div>
            <div className="pastel-stat-amount">{(totalRunning + totalQueued).toLocaleString()}</div>
            <div className="pastel-stat-subtitle">Active and pending queue items</div>
          </div>

          {/* Pastel Card 3: Dead Letter Queue (Yellow) */}
          <div className="pastel-stat-card yellow">
            <div className="pastel-stat-header">
              <div className="pastel-stat-title">
                <AlertTriangle size={17} />
                <span>Dead Letter Queue</span>
              </div>
              <div className="pastel-stat-badge">
                <span>DLQ</span>
              </div>
            </div>
            <div className="pastel-stat-amount">{dlqCount.toLocaleString()}</div>
            <div className="pastel-stat-subtitle">Exhausted retries requiring review</div>
          </div>
        </div>

        {/* Right Column: Top action cards + Throughput chart + Status breakdown */}
        <div className="bento-right-col">
          {/* Top Quick Actions Row */}
          <div className="top-action-row">
            <div className="action-worker-card">
              <div className="action-worker-top">
                <div className="action-worker-info">
                  <div className="action-worker-avatar cyan">
                    <Server size={22} />
                  </div>
                  <div>
                    <div className="action-worker-name">Worker Cluster</div>
                    <div className="action-worker-sub">{workerCount} active worker processes</div>
                  </div>
                </div>
                <div className="pill-time-badge blue">Online</div>
              </div>
              <button className="btn-pill-dark" onClick={() => navigate('/workers')}>
                Inspect Workers
              </button>
            </div>

            <div className="action-worker-card">
              <div className="action-worker-top">
                <div className="action-worker-info">
                  <div className="action-worker-avatar pink">
                    <Layers size={22} />
                  </div>
                  <div>
                    <div className="action-worker-name">Queue Engine</div>
                    <div className="action-worker-sub">Atomic claims & retry backoffs</div>
                  </div>
                </div>
                <div className="pill-time-badge pink">Healthy</div>
              </div>
              <button className="btn-pill-dark" onClick={() => navigate('/queues')}>
                Manage Queues
              </button>
            </div>
          </div>

          {/* Throughput Area Chart */}
          <div className="chart-card">
            <div className="chart-title">Throughput (Last 24h)</div>
            <ResponsiveContainer width="100%" height={230}>
              {throughputData.length > 0 ? (
                <AreaChart data={throughputData}>
                  <defs>
                    <linearGradient id="colorCompleted" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#34D399" stopOpacity={0.4} />
                      <stop offset="95%" stopColor="#34D399" stopOpacity={0.0} />
                    </linearGradient>
                    <linearGradient id="colorFailed" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#FB7185" stopOpacity={0.4} />
                      <stop offset="95%" stopColor="#FB7185" stopOpacity={0.0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#F1EFE9" />
                  <XAxis dataKey="time" stroke="#A1A1AA" fontSize={12} />
                  <YAxis stroke="#A1A1AA" fontSize={12} />
                  <Tooltip
                    contentStyle={{
                      background: '#18181B',
                      borderRadius: 14,
                      color: '#FFFFFF',
                      border: 'none',
                      boxShadow: '0 8px 24px rgba(0,0,0,0.12)',
                    }}
                  />
                  <Area type="monotone" dataKey="completed" stroke="#10B981" strokeWidth={2.5} fill="url(#colorCompleted)" />
                  <Area type="monotone" dataKey="failed" stroke="#F43F5E" strokeWidth={2.5} fill="url(#colorFailed)" />
                </AreaChart>
              ) : (
                <div className="empty-state" style={{ padding: '30px 20px' }}>
                  <p className="text-muted" style={{ fontSize: '0.85rem' }}>No throughput records yet. Real-time executions will appear here.</p>
                </div>
              )}
            </ResponsiveContainer>
          </div>

          {/* Status Breakdown Grid */}
          <div className="card">
            <div className="card-header">
              <span className="card-title">Detailed State Distribution</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: 12 }}>
              {Object.entries(statusBreakdown).map(([status, count]) => (
                <div
                  key={status}
                  style={{
                    padding: '16px 14px',
                    background: '#FAF8F5',
                    border: '1px solid #EFECE3',
                    borderRadius: 18,
                    textAlign: 'center',
                  }}
                >
                  <div style={{ fontFamily: 'Outfit, sans-serif', fontSize: '1.4rem', fontWeight: 800, color: PASTEL_STATUS_COLORS[status] || '#18181B' }}>
                    {count}
                  </div>
                  <div style={{ fontSize: '0.75rem', fontWeight: 600, color: '#71717A', textTransform: 'capitalize', marginTop: 4 }}>
                    {status}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

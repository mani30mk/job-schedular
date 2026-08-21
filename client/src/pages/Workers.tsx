import { useState, useCallback } from 'react';
import { Server, Cpu, HardDrive, Clock, Activity } from 'lucide-react';
import api from '../api/client';
import { usePolling } from '../hooks/usePolling';

interface WorkerData {
  _id: string;
  name: string;
  hostname: string;
  pid: number;
  status: string;
  currentJobs: number;
  maxConcurrency: number;
  lastHeartbeat: string;
  startedAt: string;
}

export default function Workers() {
  const [workers, setWorkers] = useState<WorkerData[]>([]);

  const fetchWorkers = useCallback(async () => {
    try {
      const { data } = await api.get('/workers?limit=100');
      setWorkers(data.data || []);
    } catch (err) {
      console.error('Failed to fetch workers', err);
    }
  }, []);

  usePolling(fetchWorkers, 3000);

  const formatTimeAgo = (dateStr: string) => {
    const diff = Date.now() - new Date(dateStr).getTime();
    if (diff < 1000) return 'just now';
    if (diff < 60000) return `${Math.floor(diff / 1000)}s ago`;
    if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
    return `${Math.floor(diff / 3600000)}h ago`;
  };

  const activeWorkers = workers.filter((w) => w.status !== 'dead');
  const deadWorkers = workers.filter((w) => w.status === 'dead');

  return (
    <div>
      <div className="page-header">
        <h1>Workers</h1>
        <p>Monitor worker instances and their health</p>
      </div>

      {/* Stats */}
      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-icon" style={{ background: 'rgba(16, 185, 129, 0.12)' }}>
            <Server size={22} color="#10b981" />
          </div>
          <div className="stat-value" style={{ color: '#34d399' }}>{activeWorkers.length}</div>
          <div className="stat-label">Active Workers</div>
        </div>
        <div className="stat-card">
          <div className="stat-icon" style={{ background: 'rgba(148, 163, 184, 0.12)' }}>
            <Server size={22} color="#94a3b8" />
          </div>
          <div className="stat-value" style={{ color: '#94a3b8' }}>{deadWorkers.length}</div>
          <div className="stat-label">Dead Workers</div>
        </div>
        <div className="stat-card">
          <div className="stat-icon" style={{ background: 'rgba(34, 211, 238, 0.12)' }}>
            <Activity size={22} color="#22d3ee" />
          </div>
          <div className="stat-value" style={{ color: '#22d3ee' }}>
            {workers.reduce((sum, w) => sum + w.currentJobs, 0)}
          </div>
          <div className="stat-label">Jobs Running</div>
        </div>
      </div>

      {/* Workers Grid */}
      {workers.length === 0 ? (
        <div className="card">
          <div className="empty-state">
            <Server size={48} className="empty-icon" />
            <h3>No workers registered</h3>
            <p>Start a worker process with <code>npm run dev:worker</code> to see it appear here.</p>
          </div>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(350px, 1fr))', gap: 16 }}>
          {workers.map((worker) => (
            <div key={worker._id} className="card">
              <div className="flex-between" style={{ marginBottom: 16 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <div style={{
                    width: 40,
                    height: 40,
                    borderRadius: 10,
                    background: worker.status === 'dead'
                      ? 'rgba(148,163,184,0.12)'
                      : worker.status === 'active'
                        ? 'rgba(16,185,129,0.12)'
                        : 'rgba(245,158,11,0.12)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}>
                    <Server size={20} color={
                      worker.status === 'dead' ? '#94a3b8' : worker.status === 'active' ? '#10b981' : '#f59e0b'
                    } />
                  </div>
                  <div>
                    <div style={{ fontWeight: 600, fontSize: '0.95rem' }}>{worker.name}</div>
                    <div className="text-sm text-muted">{worker.hostname}</div>
                  </div>
                </div>
                <span className={`status-badge ${worker.status}`}>{worker.status}</span>
              </div>

              {/* Load bar */}
              <div style={{ marginBottom: 16 }}>
                <div className="flex-between" style={{ marginBottom: 6 }}>
                  <span className="text-sm text-muted">Load</span>
                  <span className="text-sm" style={{ fontWeight: 600 }}>
                    {worker.currentJobs}/{worker.maxConcurrency}
                  </span>
                </div>
                <div style={{
                  width: '100%',
                  height: 6,
                  background: 'rgba(0,0,0,0.2)',
                  borderRadius: 3,
                  overflow: 'hidden',
                }}>
                  <div style={{
                    width: `${Math.min(100, (worker.currentJobs / worker.maxConcurrency) * 100)}%`,
                    height: '100%',
                    background: worker.currentJobs / worker.maxConcurrency > 0.8
                      ? 'linear-gradient(90deg, #f59e0b, #f43f5e)'
                      : 'linear-gradient(90deg, #06b6d4, #10b981)',
                    borderRadius: 3,
                    transition: 'width 0.5s ease',
                  }} />
                </div>
              </div>

              {/* Details */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div>
                  <div className="inline-flex text-sm text-muted">
                    <Cpu size={14} />
                    <span>PID: {worker.pid}</span>
                  </div>
                </div>
                <div>
                  <div className="inline-flex text-sm text-muted">
                    <Clock size={14} />
                    <span>Heartbeat: {formatTimeAgo(worker.lastHeartbeat)}</span>
                  </div>
                </div>
                <div style={{ gridColumn: '1 / -1' }}>
                  <div className="inline-flex text-sm text-muted">
                    <HardDrive size={14} />
                    <span>Started: {new Date(worker.startedAt).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

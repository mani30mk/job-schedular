import { useState, useCallback, useEffect } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { Plus, RefreshCw, Eye, ListChecks, Clock, AlertCircle } from 'lucide-react';
import api from '../api/client';
import { usePolling } from '../hooks/usePolling';

interface Job {
  _id: string;
  name: string;
  type: string;
  status: string;
  priority: number;
  attemptCount: number;
  maxRetries: number;
  queueId: any;
  run_at: string;
  createdAt: string;
  completedAt: string | null;
  error: string | null;
}

interface Pagination {
  page: number;
  totalPages: number;
  total: number;
  hasNext: boolean;
  hasPrev: boolean;
}

const JOB_STATUSES = ['all', 'queued', 'scheduled', 'claimed', 'running', 'completed', 'failed', 'dead'];
const JOB_TYPES = ['all', 'immediate', 'delayed', 'scheduled', 'recurring', 'batch'];

export default function Jobs() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const queueFilter = searchParams.get('queue_id') || '';

  const [jobs, setJobs] = useState<Job[]>([]);
  const [pagination, setPagination] = useState<Pagination | null>(null);
  const [statusFilter, setStatusFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [selectedJob, setSelectedJob] = useState<any>(null);
  const [executions, setExecutions] = useState<any[]>([]);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [queues, setQueues] = useState<any[]>([]);

  // Create job form
  const [createForm, setCreateForm] = useState({
    queueId: queueFilter,
    name: '',
    type: 'immediate',
    batchCount: 10,
    payload: '{\n  "duration": 1200,\n  "failRate": 0.1\n}',
    priority: 0,
    delayMs: 5000,
    runAt: '',
    cronExpression: '*/5 * * * *',
    maxRetries: 3,
  });

  const fetchJobs = useCallback(async () => {
    try {
      const params: Record<string, string> = { page: String(page), limit: '20' };
      if (statusFilter !== 'all') params.status = statusFilter;
      if (typeFilter !== 'all') params.type = typeFilter;
      if (queueFilter) params.queue_id = queueFilter;

      const { data } = await api.get('/jobs', { params });
      setJobs(data.data || []);
      setPagination(data.pagination);
    } catch (err) {
      console.error('Failed to fetch jobs', err);
    }
  }, [page, statusFilter, typeFilter, queueFilter]);

  usePolling(fetchJobs, 3000);

  const retryJob = async (jobId: string) => {
    try {
      await api.post(`/jobs/${jobId}/retry`);
      fetchJobs();
    } catch (err: any) {
      alert(err.response?.data?.error?.message || 'Failed to retry job');
    }
  };

  const viewJobDetail = async (jobId: string) => {
    try {
      const [jobRes, execRes] = await Promise.all([
        api.get(`/jobs/${jobId}`),
        api.get(`/jobs/${jobId}/executions`),
      ]);
      setSelectedJob(jobRes.data);
      setExecutions(execRes.data || []);
    } catch (err) {
      console.error('Failed to fetch job detail', err);
    }
  };

  const openCreateModal = async () => {
    try {
      // 1. Direct fast path: GET /queues
      let allQueues: any[] = [];
      try {
        const { data: queuesRes } = await api.get('/queues?limit=100');
        allQueues = (queuesRes.data || []).map((q: any) => ({
          ...q,
          projectName: q.projectId?.name || 'Default Project',
        }));
      } catch (err) {
        console.warn('Direct /queues failed, falling back to /projects query', err);
      }

      // 2. Fallback: query via /projects
      if (allQueues.length === 0) {
        const { data: projectsData } = await api.get('/projects?limit=100');
        for (const project of (projectsData.data || [])) {
          const { data: queuesData } = await api.get(`/projects/${project._id}/queues?limit=100`);
          for (const q of (queuesData.data || [])) {
            allQueues.push({ ...q, projectName: project.name });
          }
        }
      }

      setQueues(allQueues);
      if (allQueues.length > 0) {
        setCreateForm((f) => ({ ...f, queueId: f.queueId || allQueues[0]._id }));
      }
      setShowCreateModal(true);
    } catch (err) {
      console.error('Failed to fetch queues', err);
      setShowCreateModal(true);
    }
  };

  const createJob = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      let payload;
      try {
        payload = JSON.parse(createForm.payload);
      } catch {
        alert('Invalid JSON payload');
        return;
      }

      const body: any = {
        name: createForm.name,
        type: createForm.type,
        payload,
        priority: createForm.priority,
        maxRetries: createForm.maxRetries,
      };

      if (createForm.type === 'delayed') body.delayMs = createForm.delayMs;
      if (createForm.type === 'scheduled') body.runAt = createForm.runAt;
      if (createForm.type === 'recurring') body.cronExpression = createForm.cronExpression;
      if (createForm.type === 'batch') {
        body.batchItems = Array.from({ length: Math.min(createForm.batchCount || 10, 100) }, (_, i) => ({
          name: `${createForm.name} #${i + 1}`,
          payload,
          priority: createForm.priority,
        }));
      }

      await api.post(`/queues/${createForm.queueId}/jobs`, body);
      setShowCreateModal(false);
      setCreateForm({ queueId: createForm.queueId, name: '', type: 'immediate', batchCount: 10, payload: '{\n  "duration": 1200,\n  "failRate": 0.1\n}', priority: 0, delayMs: 5000, runAt: '', cronExpression: '*/5 * * * *', maxRetries: 3 });
      fetchJobs();
    } catch (err: any) {
      alert(err.response?.data?.error?.message || 'Failed to create job');
    }
  };

  const formatDate = (d: string | null) => {
    if (!d) return '—';
    return new Date(d).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  };

  return (
    <div>
      <div className="page-header flex-between">
        <div>
          <h1>Jobs</h1>
          <p>View and manage all jobs across queues</p>
        </div>
        <button className="btn btn-primary" onClick={openCreateModal}>
          <Plus size={18} /> New Job
        </button>
      </div>

      {/* Filters */}
      <div className="filters-bar">
        <span className="text-sm text-muted" style={{ fontWeight: 600 }}>Status:</span>
        {JOB_STATUSES.map((s) => (
          <button
            key={s}
            className={`filter-chip ${statusFilter === s ? 'active' : ''}`}
            onClick={() => { setStatusFilter(s); setPage(1); }}
          >
            {s === 'all' ? 'All' : s}
          </button>
        ))}
      </div>

      <div className="filters-bar" style={{ marginTop: -8 }}>
        <span className="text-sm text-muted" style={{ fontWeight: 600 }}>Type:</span>
        {JOB_TYPES.map((t) => (
          <button
            key={t}
            className={`filter-chip ${typeFilter === t ? 'active' : ''}`}
            onClick={() => { setTypeFilter(t); setPage(1); }}
          >
            {t === 'all' ? 'All' : t}
          </button>
        ))}
      </div>

      {/* Jobs Table */}
      <div className="data-table-container">
        <table className="data-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Type</th>
              <th>Status</th>
              <th>Queue</th>
              <th>Priority</th>
              <th>Attempts</th>
              <th>Scheduled</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {jobs.length === 0 ? (
              <tr>
                <td colSpan={8}>
                  <div className="empty-state" style={{ padding: 40 }}>
                    <ListChecks size={36} className="empty-icon" />
                    <h3>No jobs found</h3>
                    <p>Try adjusting your filters or create a new job.</p>
                  </div>
                </td>
              </tr>
            ) : (
              jobs.map((job) => (
                <tr key={job._id}>
                  <td>
                    <span style={{ fontWeight: 600 }} className="truncate" title={job.name}>
                      {job.name}
                    </span>
                  </td>
                  <td>
                    <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', textTransform: 'capitalize' }}>
                      {job.type}
                    </span>
                  </td>
                  <td>
                    <span className={`status-badge ${job.status}`}>{job.status}</span>
                  </td>
                  <td style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                    {job.queueId?.name || '—'}
                  </td>
                  <td>{job.priority}</td>
                  <td>{job.attemptCount}/{job.maxRetries}</td>
                  <td style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                    {formatDate(job.run_at)}
                  </td>
                  <td>
                    <div className="table-actions">
                      <button className="btn btn-ghost btn-icon btn-sm" onClick={() => viewJobDetail(job._id)} title="View details">
                        <Eye size={16} color="#60a5fa" />
                      </button>
                      {['failed', 'dead', 'completed'].includes(job.status) && (
                        <button className="btn btn-ghost btn-icon btn-sm" onClick={() => retryJob(job._id)} title="Retry job">
                          <RefreshCw size={16} color="#34d399" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>

        {/* Pagination */}
        {pagination && pagination.totalPages > 1 && (
          <div className="pagination">
            <div className="pagination-info">
              Showing page {pagination.page} of {pagination.totalPages} ({pagination.total} total)
            </div>
            <div className="pagination-buttons">
              <button className="pagination-btn" disabled={!pagination.hasPrev} onClick={() => setPage(page - 1)}>
                Previous
              </button>
              {Array.from({ length: Math.min(5, pagination.totalPages) }, (_, i) => {
                const p = Math.max(1, pagination.page - 2) + i;
                if (p > pagination.totalPages) return null;
                return (
                  <button key={p} className={`pagination-btn ${p === pagination.page ? 'active' : ''}`} onClick={() => setPage(p)}>
                    {p}
                  </button>
                );
              })}
              <button className="pagination-btn" disabled={!pagination.hasNext} onClick={() => setPage(page + 1)}>
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Job Detail Modal */}
      {selectedJob && (
        <div className="modal-overlay" onClick={() => setSelectedJob(null)}>
          <div className="modal slide-up" style={{ maxWidth: 640 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Job Details</h2>
              <button className="btn btn-ghost btn-icon" onClick={() => setSelectedJob(null)}>✕</button>
            </div>
            <div className="modal-body">
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 20 }}>
                <div>
                  <div className="text-sm text-muted" style={{ marginBottom: 4 }}>Name</div>
                  <div style={{ fontWeight: 600 }}>{selectedJob.name}</div>
                </div>
                <div>
                  <div className="text-sm text-muted" style={{ marginBottom: 4 }}>Status</div>
                  <span className={`status-badge ${selectedJob.status}`}>{selectedJob.status}</span>
                </div>
                <div>
                  <div className="text-sm text-muted" style={{ marginBottom: 4 }}>Type</div>
                  <div style={{ textTransform: 'capitalize' }}>{selectedJob.type}</div>
                </div>
                <div>
                  <div className="text-sm text-muted" style={{ marginBottom: 4 }}>Priority</div>
                  <div>{selectedJob.priority}</div>
                </div>
                <div>
                  <div className="text-sm text-muted" style={{ marginBottom: 4 }}>Attempts</div>
                  <div>{selectedJob.attemptCount} / {selectedJob.maxRetries}</div>
                </div>
                <div>
                  <div className="text-sm text-muted" style={{ marginBottom: 4 }}>Created</div>
                  <div style={{ fontSize: '0.85rem' }}>{formatDate(selectedJob.createdAt)}</div>
                </div>
              </div>

              {selectedJob.error && (
                <div style={{ background: 'rgba(244,63,94,0.08)', border: '1px solid rgba(244,63,94,0.2)', borderRadius: 10, padding: 14, marginBottom: 16 }}>
                  <div className="text-sm" style={{ fontWeight: 600, color: '#fb7185', marginBottom: 4 }}>Error</div>
                  <div style={{ fontSize: '0.85rem', color: '#fca5a5', fontFamily: 'monospace' }}>{selectedJob.error}</div>
                </div>
              )}

              {selectedJob.payload && Object.keys(selectedJob.payload).length > 0 && (
                <div style={{ marginBottom: 16 }}>
                  <div className="text-sm text-muted" style={{ marginBottom: 6, fontWeight: 600 }}>Payload</div>
                  <pre style={{ background: 'rgba(0,0,0,0.2)', borderRadius: 10, padding: 14, fontSize: '0.8rem', overflow: 'auto', maxHeight: 120, color: '#94a3b8' }}>
                    {JSON.stringify(selectedJob.payload, null, 2)}
                  </pre>
                </div>
              )}

              {/* Execution History */}
              <div>
                <div className="text-sm text-muted" style={{ marginBottom: 8, fontWeight: 600 }}>Execution History</div>
                {executions.length === 0 ? (
                  <div className="text-sm text-muted">No executions yet.</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {executions.map((exec: any) => (
                      <div key={exec._id} style={{
                        background: 'rgba(0,0,0,0.15)',
                        borderRadius: 10,
                        padding: '12px 14px',
                        borderLeft: `3px solid ${exec.status === 'completed' ? '#34d399' : exec.status === 'failed' ? '#fb7185' : '#22d3ee'}`,
                      }}>
                        <div className="flex-between">
                          <div className="inline-flex">
                            <span className={`status-badge ${exec.status}`}>{exec.status}</span>
                            <span className="text-sm text-muted">Attempt {exec.attempt}</span>
                          </div>
                          <span className="text-sm text-muted">
                            {exec.duration ? `${exec.duration}ms` : '—'}
                          </span>
                        </div>
                        {exec.error && (
                          <div style={{ fontSize: '0.8rem', color: '#fca5a5', marginTop: 6, fontFamily: 'monospace' }}>
                            {exec.error}
                          </div>
                        )}
                        <div className="text-sm text-muted" style={{ marginTop: 4 }}>
                          {formatDate(exec.startedAt)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <div className="modal-footer">
              {['failed', 'dead', 'completed'].includes(selectedJob.status) && (
                <button className="btn btn-primary btn-sm" onClick={() => { retryJob(selectedJob._id); setSelectedJob(null); }}>
                  <RefreshCw size={16} /> Retry
                </button>
              )}
              <button className="btn btn-secondary btn-sm" onClick={() => setSelectedJob(null)}>Close</button>
            </div>
          </div>
        </div>
      )}

      {/* Create Job Modal */}
      {showCreateModal && (
        <div className="modal-overlay" onClick={() => setShowCreateModal(false)}>
          <div className="modal slide-up" style={{ maxWidth: 560 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Create Job</h2>
              <button className="btn btn-ghost btn-icon" onClick={() => setShowCreateModal(false)}>✕</button>
            </div>
            <form onSubmit={createJob}>
              <div className="modal-body">
                <div className="form-group">
                  <label className="form-label">Queue</label>
                  {queues.length === 0 ? (
                    <div style={{
                      padding: '14px 16px',
                      background: '#FEF3C7',
                      border: '1px solid #FDE047',
                      borderRadius: 'var(--radius-md)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 12
                    }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <AlertCircle size={18} color="#B45309" />
                        <span style={{ fontSize: '0.85rem', color: '#92400E', fontWeight: 500 }}>
                          No queues found. Please create a queue first.
                        </span>
                      </div>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => { setShowCreateModal(false); navigate('/queues'); }}
                        style={{ background: '#FFFFFF', whiteSpace: 'nowrap', borderColor: '#FCD34D' }}
                      >
                        Create Queue
                      </button>
                    </div>
                  ) : (
                    <select
                      className="form-input form-select"
                      value={createForm.queueId}
                      onChange={(e) => setCreateForm({ ...createForm, queueId: e.target.value })}
                      required
                    >
                      <option value="" disabled>-- Select a Queue --</option>
                      {queues.map((q) => (
                        <option key={q._id} value={q._id}>
                          {q.projectName ? `${q.projectName} / ${q.name}` : q.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                <div className="form-group">
                  <label className="form-label">Job Name</label>
                  <input className="form-input" value={createForm.name} onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })} placeholder="e.g. Send welcome email" required />
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
                  <div className="form-group">
                    <label className="form-label">Type</label>
                    <select className="form-input form-select" value={createForm.type} onChange={(e) => setCreateForm({ ...createForm, type: e.target.value })}>
                      <option value="immediate">Immediate</option>
                      <option value="delayed">Delayed</option>
                      <option value="scheduled">Scheduled</option>
                      <option value="recurring">Recurring</option>
                      <option value="batch">Batch Dispatch (N jobs)</option>
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Priority</label>
                    <input type="number" className="form-input" value={createForm.priority} onChange={(e) => setCreateForm({ ...createForm, priority: parseInt(e.target.value) || 0 })} min={-100} max={100} />
                  </div>
                </div>

                {createForm.type === 'batch' && (
                  <div className="form-group">
                    <label className="form-label">Batch Size (Number of parallel jobs to create)</label>
                    <input
                      type="number"
                      className="form-input"
                      value={createForm.batchCount}
                      onChange={(e) => setCreateForm({ ...createForm, batchCount: Math.max(2, Math.min(parseInt(e.target.value) || 10, 100)) })}
                      min={2}
                      max={100}
                    />
                    <div className="text-sm text-muted" style={{ marginTop: 4 }}>Creates {createForm.batchCount || 10} concurrent jobs with sequential numbering.</div>
                  </div>
                )}

                {createForm.type === 'delayed' && (
                  <div className="form-group">
                    <label className="form-label">Delay (ms)</label>
                    <input type="number" className="form-input" value={createForm.delayMs} onChange={(e) => setCreateForm({ ...createForm, delayMs: parseInt(e.target.value) || 5000 })} min={0} />
                  </div>
                )}

                {createForm.type === 'scheduled' && (
                  <div className="form-group">
                    <label className="form-label">Run At</label>
                    <input type="datetime-local" className="form-input" value={createForm.runAt} onChange={(e) => setCreateForm({ ...createForm, runAt: new Date(e.target.value).toISOString() })} required />
                  </div>
                )}

                {createForm.type === 'recurring' && (
                  <div className="form-group">
                    <label className="form-label">Cron Expression</label>
                    <input className="form-input" value={createForm.cronExpression} onChange={(e) => setCreateForm({ ...createForm, cronExpression: e.target.value })} placeholder="*/5 * * * *" required />
                    <div className="text-sm text-muted" style={{ marginTop: 4 }}>e.g. "*/5 * * * *" = every 5 minutes</div>
                  </div>
                )}

                <div className="form-group">
                  <label className="form-label">Max Retries</label>
                  <input type="number" className="form-input" value={createForm.maxRetries} onChange={(e) => setCreateForm({ ...createForm, maxRetries: parseInt(e.target.value) || 3 })} min={0} max={50} />
                </div>

                <div className="form-group">
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                    <label className="form-label" style={{ marginBottom: 0 }}>Payload (JSON)</label>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        style={{ fontSize: '0.72rem', padding: '2px 8px', height: 24 }}
                        onClick={() => setCreateForm({ ...createForm, payload: JSON.stringify({ duration: 1500, failRate: 0.1 }, null, 2) })}
                      >
                        ⚡ Simulate
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        style={{ fontSize: '0.72rem', padding: '2px 8px', height: 24 }}
                        onClick={() => setCreateForm({ ...createForm, payload: JSON.stringify({ url: "https://httpbin.org/post", method: "POST", data: { ping: "pong", timestamp: new Date().toISOString() } }, null, 2) })}
                      >
                        🌐 Webhook
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        style={{ fontSize: '0.72rem', padding: '2px 8px', height: 24 }}
                        onClick={() => setCreateForm({ ...createForm, payload: JSON.stringify({ error: "Payment Gateway 504 Timeout", maxRetries: 2 }, null, 2) })}
                      >
                        💥 DLQ Error
                      </button>
                    </div>
                  </div>
                  <textarea className="form-input" value={createForm.payload} onChange={(e) => setCreateForm({ ...createForm, payload: e.target.value })} style={{ fontFamily: 'monospace', fontSize: '0.85rem' }} rows={4} />
                  <div className="text-sm text-muted" style={{ marginTop: 4 }}>
                    Supports live HTTP webhooks (`url`, `method`, `data`) or simulations (`duration`, `failRate`, `error`).
                  </div>
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setShowCreateModal(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={queues.length === 0}>
                  {queues.length === 0 ? 'Create Queue First' : 'Create Job'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

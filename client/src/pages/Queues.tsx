import { useState, useCallback, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus, Pause, Play, Trash2, Layers, BarChart3 } from 'lucide-react';
import api from '../api/client';
import { usePolling } from '../hooks/usePolling';

interface Queue {
  _id: string;
  name: string;
  description: string;
  projectId: any;
  concurrency: number;
  isPaused: boolean;
  priority: number;
  rateLimitPerMinute: number;
  retryPolicyId: any;
  createdAt: string;
}

interface Project {
  _id: string;
  name: string;
}

export default function Queues() {
  const [searchParams] = useSearchParams();
  const projectFilter = searchParams.get('project');

  const [queues, setQueues] = useState<Queue[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProject, setSelectedProject] = useState(projectFilter || '');
  const [showModal, setShowModal] = useState(false);
  const [loading, setLoading] = useState(false);

  // Form state
  const [form, setForm] = useState({
    name: '',
    description: '',
    concurrency: 10,
    priority: 0,
    rateLimitPerMinute: 0,
    retryStrategy: 'exponential',
    baseDelay: 1000,
    maxRetries: 3,
  });

  useEffect(() => {
    api.get('/projects?limit=100').then(({ data }) => {
      setProjects(data.data || []);
      if (!selectedProject && data.data?.length > 0) {
        setSelectedProject(data.data[0]._id);
      }
    });
  }, []);

  const fetchQueues = useCallback(async () => {
    if (!selectedProject) return;
    try {
      const { data } = await api.get(`/projects/${selectedProject}/queues?limit=100`);
      setQueues(data.data || []);
    } catch (err) {
      console.error('Failed to fetch queues', err);
    }
  }, [selectedProject]);

  usePolling(fetchQueues, 3000);

  const createQueue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProject) return;
    setLoading(true);
    try {
      await api.post(`/projects/${selectedProject}/queues`, {
        name: form.name,
        description: form.description,
        concurrency: form.concurrency,
        priority: form.priority,
        rateLimitPerMinute: form.rateLimitPerMinute,
        retryPolicy: {
          strategy: form.retryStrategy,
          baseDelay: form.baseDelay,
          maxRetries: form.maxRetries,
        },
      });
      setShowModal(false);
      setForm({ name: '', description: '', concurrency: 10, priority: 0, rateLimitPerMinute: 0, retryStrategy: 'exponential', baseDelay: 1000, maxRetries: 3 });
      fetchQueues();
    } catch (err: any) {
      alert(err.response?.data?.error?.message || 'Failed to create queue');
    } finally {
      setLoading(false);
    }
  };

  const togglePause = async (queueId: string, isPaused: boolean) => {
    try {
      await api.patch(`/queues/${queueId}`, { isPaused: !isPaused });
      fetchQueues();
    } catch (err: any) {
      alert(err.response?.data?.error?.message || 'Failed to update queue');
    }
  };

  const deleteQueue = async (queueId: string) => {
    if (!confirm('Delete this queue and all its jobs?')) return;
    try {
      await api.delete(`/queues/${queueId}`);
      fetchQueues();
    } catch (err: any) {
      alert(err.response?.data?.error?.message || 'Failed to delete queue');
    }
  };

  return (
    <div>
      <div className="page-header flex-between">
        <div>
          <h1>Queues</h1>
          <p>Manage job queues within your projects</p>
        </div>
        <button className="btn btn-primary" onClick={() => setShowModal(true)} disabled={!selectedProject}>
          <Plus size={18} />
          New Queue
        </button>
      </div>

      {/* Project filter */}
      <div className="filters-bar">
        <span className="text-sm text-muted" style={{ fontWeight: 600 }}>Project:</span>
        {projects.map((p) => (
          <button
            key={p._id}
            className={`filter-chip ${selectedProject === p._id ? 'active' : ''}`}
            onClick={() => setSelectedProject(p._id)}
          >
            {p.name}
          </button>
        ))}
      </div>

      {queues.length === 0 ? (
        <div className="card">
          <div className="empty-state">
            <Layers size={48} className="empty-icon" />
            <h3>No queues yet</h3>
            <p>{selectedProject ? 'Create your first queue in this project.' : 'Select a project first.'}</p>
          </div>
        </div>
      ) : (
        <div className="data-table-container">
          <table className="data-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Status</th>
                <th>Concurrency</th>
                <th>Priority</th>
                <th>Rate Limit</th>
                <th>Retry Strategy</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {queues.map((queue) => (
                <tr key={queue._id}>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <Layers size={16} color="#22d3ee" />
                      <span style={{ fontWeight: 600 }}>{queue.name}</span>
                    </div>
                  </td>
                  <td>
                    <span className={`status-badge ${queue.isPaused ? 'idle' : 'active'}`}>
                      {queue.isPaused ? 'Paused' : 'Active'}
                    </span>
                  </td>
                  <td>{queue.concurrency}</td>
                  <td>{queue.priority}</td>
                  <td>{queue.rateLimitPerMinute > 0 ? `${queue.rateLimitPerMinute}/min` : 'Unlimited'}</td>
                  <td style={{ textTransform: 'capitalize' }}>
                    {queue.retryPolicyId?.strategy || '—'}
                  </td>
                  <td>
                    <div className="table-actions">
                      <button
                        className="btn btn-ghost btn-icon btn-sm"
                        onClick={() => togglePause(queue._id, queue.isPaused)}
                        title={queue.isPaused ? 'Resume' : 'Pause'}
                      >
                        {queue.isPaused ? <Play size={16} color="#34d399" /> : <Pause size={16} color="#fbbf24" />}
                      </button>
                      <button
                        className="btn btn-ghost btn-icon btn-sm"
                        onClick={() => window.location.href = `/jobs?queue_id=${queue._id}`}
                        title="View jobs"
                      >
                        <BarChart3 size={16} color="#60a5fa" />
                      </button>
                      <button
                        className="btn btn-ghost btn-icon btn-sm"
                        onClick={() => deleteQueue(queue._id)}
                        title="Delete queue"
                      >
                        <Trash2 size={16} color="#fb7185" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Create Queue Modal */}
      {showModal && (
        <div className="modal-overlay" onClick={() => setShowModal(false)}>
          <div className="modal slide-up" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>New Queue</h2>
              <button className="btn btn-ghost btn-icon" onClick={() => setShowModal(false)}>✕</button>
            </div>
            <form onSubmit={createQueue}>
              <div className="modal-body">
                <div className="form-group">
                  <label className="form-label">Queue Name</label>
                  <input className="form-input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. email-notifications" required />
                </div>
                <div className="form-group">
                  <label className="form-label">Description</label>
                  <input className="form-input" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="What does this queue process?" />
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
                  <div className="form-group">
                    <label className="form-label">Concurrency</label>
                    <input type="number" className="form-input" value={form.concurrency} onChange={(e) => setForm({ ...form, concurrency: parseInt(e.target.value) || 10 })} min={1} max={1000} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Priority</label>
                    <input type="number" className="form-input" value={form.priority} onChange={(e) => setForm({ ...form, priority: parseInt(e.target.value) || 0 })} min={-100} max={100} />
                  </div>
                </div>
                <div className="form-group">
                  <label className="form-label">Rate Limit (per minute, 0 = unlimited)</label>
                  <input type="number" className="form-input" value={form.rateLimitPerMinute} onChange={(e) => setForm({ ...form, rateLimitPerMinute: parseInt(e.target.value) || 0 })} min={0} />
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 16 }}>
                  <div className="form-group">
                    <label className="form-label">Retry Strategy</label>
                    <select className="form-input form-select" value={form.retryStrategy} onChange={(e) => setForm({ ...form, retryStrategy: e.target.value })}>
                      <option value="fixed">Fixed</option>
                      <option value="linear">Linear</option>
                      <option value="exponential">Exponential</option>
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Base Delay (ms)</label>
                    <input type="number" className="form-input" value={form.baseDelay} onChange={(e) => setForm({ ...form, baseDelay: parseInt(e.target.value) || 1000 })} min={100} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Max Retries</label>
                    <input type="number" className="form-input" value={form.maxRetries} onChange={(e) => setForm({ ...form, maxRetries: parseInt(e.target.value) || 3 })} min={0} max={50} />
                  </div>
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setShowModal(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={loading}>
                  {loading ? 'Creating...' : 'Create Queue'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

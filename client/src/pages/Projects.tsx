import { useState, useCallback } from 'react';
import { Plus, Trash2, FolderKanban } from 'lucide-react';
import api from '../api/client';
import { usePolling } from '../hooks/usePolling';

interface Project {
  _id: string;
  name: string;
  description: string;
  createdAt: string;
}

export default function Projects() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [showModal, setShowModal] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [loading, setLoading] = useState(false);

  const fetchProjects = useCallback(async () => {
    try {
      const { data } = await api.get('/projects?limit=100');
      setProjects(data.data || []);
    } catch (err) {
      console.error('Failed to fetch projects', err);
    }
  }, []);

  usePolling(fetchProjects, 5000);

  const createProject = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      await api.post('/projects', { name, description });
      setShowModal(false);
      setName('');
      setDescription('');
      fetchProjects();
    } catch (err: any) {
      alert(err.response?.data?.error?.message || 'Failed to create project');
    } finally {
      setLoading(false);
    }
  };

  const deleteProject = async (id: string) => {
    if (!confirm('Delete this project and all its queues/jobs?')) return;
    try {
      await api.delete(`/projects/${id}`);
      fetchProjects();
    } catch (err: any) {
      alert(err.response?.data?.error?.message || 'Failed to delete project');
    }
  };

  return (
    <div>
      <div className="page-header flex-between">
        <div>
          <h1>Projects</h1>
          <p>Organize your queues and jobs into projects</p>
        </div>
        <button className="btn btn-primary" onClick={() => setShowModal(true)}>
          <Plus size={18} />
          New Project
        </button>
      </div>

      {projects.length === 0 ? (
        <div className="card">
          <div className="empty-state">
            <FolderKanban size={48} className="empty-icon" />
            <h3>No projects yet</h3>
            <p>Create your first project to start organizing queues and jobs.</p>
            <button className="btn btn-primary" onClick={() => setShowModal(true)} style={{ marginTop: 16 }}>
              <Plus size={18} />
              Create Project
            </button>
          </div>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: 16 }}>
          {projects.map((project) => (
            <div key={project._id} className="card" style={{ cursor: 'pointer' }}
              onClick={() => window.location.href = `/queues?project=${project._id}`}
            >
              <div className="flex-between" style={{ marginBottom: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <div style={{ width: 36, height: 36, borderRadius: 8, background: 'linear-gradient(135deg, rgba(6,182,212,0.15), rgba(16,185,129,0.15))', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <FolderKanban size={18} color="#22d3ee" />
                  </div>
                  <span style={{ fontWeight: 600, fontSize: '1rem' }}>{project.name}</span>
                </div>
                <button
                  className="btn btn-ghost btn-icon btn-sm"
                  onClick={(e) => { e.stopPropagation(); deleteProject(project._id); }}
                  title="Delete project"
                >
                  <Trash2 size={16} color="#fb7185" />
                </button>
              </div>
              <p className="text-muted text-sm">{project.description || 'No description'}</p>
              <div className="text-sm text-muted" style={{ marginTop: 12 }}>
                Created {new Date(project.createdAt).toLocaleDateString()}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create Modal */}
      {showModal && (
        <div className="modal-overlay" onClick={() => setShowModal(false)}>
          <div className="modal slide-up" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>New Project</h2>
              <button className="btn btn-ghost btn-icon" onClick={() => setShowModal(false)}>✕</button>
            </div>
            <form onSubmit={createProject}>
              <div className="modal-body">
                <div className="form-group">
                  <label className="form-label" htmlFor="project-name">Project Name</label>
                  <input
                    id="project-name"
                    className="form-input"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Email Service"
                    required
                  />
                </div>
                <div className="form-group">
                  <label className="form-label" htmlFor="project-desc">Description</label>
                  <textarea
                    id="project-desc"
                    className="form-input"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="What is this project for?"
                  />
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setShowModal(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={loading}>
                  {loading ? 'Creating...' : 'Create Project'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

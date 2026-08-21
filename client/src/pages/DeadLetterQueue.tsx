import { useState, useCallback } from 'react';
import { AlertTriangle, RefreshCw, Eye } from 'lucide-react';
import api from '../api/client';
import { usePolling } from '../hooks/usePolling';

interface DlqEntry {
  _id: string;
  originalJobId: string;
  queueId: any;
  name: string;
  type: string;
  payload: Record<string, any>;
  error: string;
  attemptCount: number;
  failedAt: string;
  isRetried: boolean;
  retriedAt: string | null;
}

export default function DeadLetterQueue() {
  const [entries, setEntries] = useState<DlqEntry[]>([]);
  const [showRetried, setShowRetried] = useState(false);
  const [selectedEntry, setSelectedEntry] = useState<DlqEntry | null>(null);

  const fetchDlq = useCallback(async () => {
    try {
      const { data } = await api.get('/dlq', {
        params: {
          limit: 100,
          is_retried: showRetried ? 'true' : 'false',
        },
      });
      setEntries(data.data || []);
    } catch (err) {
      console.error('Failed to fetch DLQ', err);
    }
  }, [showRetried]);

  usePolling(fetchDlq, 5000);

  const retryFromDlq = async (dlqId: string) => {
    try {
      await api.post(`/dlq/${dlqId}/retry`);
      fetchDlq();
      setSelectedEntry(null);
    } catch (err: any) {
      alert(err.response?.data?.error?.message || 'Failed to retry from DLQ');
    }
  };

  const formatDate = (d: string) => {
    return new Date(d).toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  };

  return (
    <div>
      <div className="page-header">
        <h1>Dead Letter Queue</h1>
        <p>Jobs that failed all retry attempts. Review and re-trigger them.</p>
      </div>

      {/* Filter */}
      <div className="filters-bar">
        <button
          className={`filter-chip ${!showRetried ? 'active' : ''}`}
          onClick={() => setShowRetried(false)}
        >
          Pending ({entries.filter((e) => !e.isRetried).length || '—'})
        </button>
        <button
          className={`filter-chip ${showRetried ? 'active' : ''}`}
          onClick={() => setShowRetried(true)}
        >
          Retried
        </button>
      </div>

      {entries.length === 0 ? (
        <div className="card">
          <div className="empty-state">
            <AlertTriangle size={48} className="empty-icon" />
            <h3>{showRetried ? 'No retried entries' : 'Dead Letter Queue is empty'}</h3>
            <p>{showRetried ? 'No entries have been retried yet.' : 'Great news! No jobs have exhausted their retries.'}</p>
          </div>
        </div>
      ) : (
        <div className="data-table-container">
          <table className="data-table">
            <thead>
              <tr>
                <th>Job Name</th>
                <th>Type</th>
                <th>Queue</th>
                <th>Attempts</th>
                <th>Error</th>
                <th>Failed At</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => (
                <tr key={entry._id}>
                  <td>
                    <div className="inline-flex">
                      <AlertTriangle size={14} color="#fb7185" />
                      <span style={{ fontWeight: 600 }}>{entry.name}</span>
                    </div>
                  </td>
                  <td style={{ textTransform: 'capitalize', color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
                    {entry.type}
                  </td>
                  <td style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
                    {entry.queueId?.name || '—'}
                  </td>
                  <td>{entry.attemptCount}</td>
                  <td>
                    <span
                      className="truncate"
                      style={{ maxWidth: 200, display: 'inline-block', color: '#fca5a5', fontSize: '0.8rem', fontFamily: 'monospace' }}
                      title={entry.error}
                    >
                      {entry.error}
                    </span>
                  </td>
                  <td style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                    {formatDate(entry.failedAt)}
                  </td>
                  <td>
                    <div className="table-actions">
                      <button
                        className="btn btn-ghost btn-icon btn-sm"
                        onClick={() => setSelectedEntry(entry)}
                        title="View details"
                      >
                        <Eye size={16} color="#60a5fa" />
                      </button>
                      {!entry.isRetried && (
                        <button
                          className="btn btn-ghost btn-icon btn-sm"
                          onClick={() => retryFromDlq(entry._id)}
                          title="Retry from DLQ"
                        >
                          <RefreshCw size={16} color="#34d399" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Detail Modal */}
      {selectedEntry && (
        <div className="modal-overlay" onClick={() => setSelectedEntry(null)}>
          <div className="modal slide-up" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>DLQ Entry Details</h2>
              <button className="btn btn-ghost btn-icon" onClick={() => setSelectedEntry(null)}>✕</button>
            </div>
            <div className="modal-body">
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 20 }}>
                <div>
                  <div className="text-sm text-muted" style={{ marginBottom: 4 }}>Job Name</div>
                  <div style={{ fontWeight: 600 }}>{selectedEntry.name}</div>
                </div>
                <div>
                  <div className="text-sm text-muted" style={{ marginBottom: 4 }}>Type</div>
                  <div style={{ textTransform: 'capitalize' }}>{selectedEntry.type}</div>
                </div>
                <div>
                  <div className="text-sm text-muted" style={{ marginBottom: 4 }}>Attempts</div>
                  <div>{selectedEntry.attemptCount}</div>
                </div>
                <div>
                  <div className="text-sm text-muted" style={{ marginBottom: 4 }}>Failed At</div>
                  <div style={{ fontSize: '0.85rem' }}>{formatDate(selectedEntry.failedAt)}</div>
                </div>
              </div>

              <div style={{ background: 'rgba(244,63,94,0.08)', border: '1px solid rgba(244,63,94,0.2)', borderRadius: 10, padding: 14, marginBottom: 16 }}>
                <div className="text-sm" style={{ fontWeight: 600, color: '#fb7185', marginBottom: 4 }}>Error</div>
                <div style={{ fontSize: '0.85rem', color: '#fca5a5', fontFamily: 'monospace' }}>
                  {selectedEntry.error}
                </div>
              </div>

              <div>
                <div className="text-sm text-muted" style={{ marginBottom: 6, fontWeight: 600 }}>Payload</div>
                <pre style={{ background: 'rgba(0,0,0,0.2)', borderRadius: 10, padding: 14, fontSize: '0.8rem', overflow: 'auto', maxHeight: 150, color: '#94a3b8' }}>
                  {JSON.stringify(selectedEntry.payload, null, 2)}
                </pre>
              </div>
            </div>
            <div className="modal-footer">
              {!selectedEntry.isRetried && (
                <button className="btn btn-primary btn-sm" onClick={() => retryFromDlq(selectedEntry._id)}>
                  <RefreshCw size={16} /> Retry Job
                </button>
              )}
              <button className="btn btn-secondary btn-sm" onClick={() => setSelectedEntry(null)}>Close</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

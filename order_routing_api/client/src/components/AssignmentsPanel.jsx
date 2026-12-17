import { useCallback, useEffect, useState } from 'react';

const filters = ['all', 'active', 'completed', 'cancelled'];

export default function AssignmentsPanel({ request, onChanged }) {
  const [status, setStatus] = useState('all');
  const [assignments, setAssignments] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const loadAssignments = useCallback(async () => {
    setBusy(true);
    setError('');
    const query = status === 'all' ? '' : `?status=${status}`;
    try {
      const { data } = await request(`/api/assignments${query}`);
      setAssignments(data.assignments || []);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }, [request, status]);

  useEffect(() => {
    loadAssignments();
  }, [loadAssignments]);

  async function changeAssignment(assignment, action) {
    const label = action === 'complete' ? 'complete' : 'cancel';
    if (!window.confirm(`${label[0].toUpperCase()}${label.slice(1)} order ${assignment.orderId}?`)) return;

    setError('');
    setBusy(true);
    try {
      await request(`/api/assignments/${encodeURIComponent(assignment.orderId)}${action === 'complete' ? '/complete' : ''}`, {
        method: action === 'complete' ? 'POST' : 'DELETE',
      });
      await loadAssignments();
      onChanged();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">ROUTING HISTORY</p>
          <h2>Assignments</h2>
          <p className="muted">Review routes and release resources when a job is finished.</p>
        </div>
        <button className="button quiet-button" type="button" onClick={loadAssignments} disabled={busy}>
          Refresh
        </button>
      </div>

      <div className="toolbar">
        <div className="segmented-control" role="tablist" aria-label="Assignment status">
          {filters.map((filter) => (
            <button
              className={status === filter ? 'selected' : ''}
              type="button"
              role="tab"
              aria-selected={status === filter}
              key={filter}
              onClick={() => setStatus(filter)}
            >
              {filter[0].toUpperCase() + filter.slice(1)}
            </button>
          ))}
        </div>
      </div>

      {error && <div className="notice error-notice" role="alert">{error}</div>}
      {busy && !assignments.length ? <p className="empty-state">Loading assignments…</p> : (
        <div className="assignment-list">
          {assignments.map((assignment) => (
            <article className="assignment-row" key={`${assignment.orderId}-${assignment.status}-${assignment.updatedAt}`}>
              <div className="assignment-main">
                <div className="assignment-id">
                  <strong>{assignment.orderId}</strong>
                  <span className={`status-badge badge-${assignment.status === 'active' ? 'success' : 'neutral'}`}>
                    {assignment.status}
                  </span>
                </div>
                <p>{assignment.reason}</p>
                <div className="assignment-meta">
                  <span>Driver <strong>{assignment.driverId}</strong></span>
                  <span>Truck <strong>{assignment.truckId}</strong></span>
                  <span>{Number(assignment.distanceKm).toFixed(1)} km</span>
                  <span>{Number(assignment.estimatedHours).toFixed(2)} hrs</span>
                </div>
              </div>
              {assignment.status === 'active' && (
                <div className="assignment-actions">
                  <button
                    className="button secondary-button"
                    type="button"
                    onClick={() => changeAssignment(assignment, 'complete')}
                    disabled={busy}
                  >
                    Complete
                  </button>
                  <button
                    className="button danger-button"
                    type="button"
                    onClick={() => changeAssignment(assignment, 'cancel')}
                    disabled={busy}
                  >
                    Cancel
                  </button>
                </div>
              )}
            </article>
          ))}
          {!assignments.length && !busy && <p className="empty-state">No assignments in this view yet.</p>}
        </div>
      )}
    </section>
  );
}

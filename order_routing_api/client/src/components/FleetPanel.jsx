import { useCallback, useEffect, useState } from 'react';

function StatusBadge({ children, tone = 'neutral' }) {
  return <span className={`status-badge badge-${tone}`}>{children}</span>;
}

export default function FleetPanel({ request }) {
  const [view, setView] = useState('drivers');
  const [availableOnly, setAvailableOnly] = useState(false);
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const loadFleet = useCallback(async () => {
    setBusy(true);
    setError('');
    const query = availableOnly ? '?availableOnly=true' : '';
    try {
      const { data } = await request(`/api/${view}${query}`);
      setRows(data[view] || []);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }, [availableOnly, request, view]);

  useEffect(() => {
    loadFleet();
  }, [loadFleet]);

  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">FLEET DIRECTORY</p>
          <h2>Drivers & trucks</h2>
          <p className="muted">Inspect depot, capacity and current availability.</p>
        </div>
        <button className="button quiet-button" type="button" onClick={loadFleet} disabled={busy}>
          Refresh
        </button>
      </div>

      <div className="toolbar">
        <div className="segmented-control" role="tablist" aria-label="Fleet type">
          <button
            className={view === 'drivers' ? 'selected' : ''}
            type="button"
            role="tab"
            aria-selected={view === 'drivers'}
            onClick={() => setView('drivers')}
          >
            Drivers
          </button>
          <button
            className={view === 'trucks' ? 'selected' : ''}
            type="button"
            role="tab"
            aria-selected={view === 'trucks'}
            onClick={() => setView('trucks')}
          >
            Trucks
          </button>
        </div>
        <label className="check-option compact-check">
          <input
            type="checkbox"
            checked={availableOnly}
            onChange={(event) => setAvailableOnly(event.target.checked)}
          />
          <span>Available only</span>
        </label>
      </div>

      {error && <div className="notice error-notice" role="alert">{error}</div>}
      {busy ? <p className="empty-state">Loading fleet…</p> : (
        <div className="table-scroll">
          {view === 'drivers' ? (
            <table>
              <thead>
                <tr><th>Driver</th><th>Depot</th><th>Licence</th><th>Rating</th><th>Hours today</th><th>Safety</th><th>Status</th></tr>
              </thead>
              <tbody>
                {rows.map((driver) => (
                  <tr key={driver.driverId}>
                    <td><strong>{driver.name}</strong><small>{driver.driverId}</small></td>
                    <td>{driver.depot}</td>
                    <td>{driver.licenceClass}</td>
                    <td><span className="rating">★ {Number(driver.rating).toFixed(1)}</span></td>
                    <td>{Number(driver.hoursDrivenToday).toFixed(1)} / 9 hrs</td>
                    <td>{driver.hazmatCertified ? 'Hazmat certified' : 'Standard'}</td>
                    <td>
                      <StatusBadge tone={driver.assignedOrderId ? 'warning' : driver.onDuty ? 'success' : 'neutral'}>
                        {driver.assignedOrderId ? `Assigned · ${driver.assignedOrderId}` : driver.onDuty ? 'On duty' : 'Off duty'}
                      </StatusBadge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <table>
              <thead>
                <tr><th>Truck</th><th>Depot</th><th>Payload</th><th>Volume</th><th>GVW</th><th>Equipment</th><th>Status</th></tr>
              </thead>
              <tbody>
                {rows.map((truck) => (
                  <tr key={truck.truckId}>
                    <td><strong>{truck.truckId}</strong><small>{truck.type}</small></td>
                    <td>{truck.depot}</td>
                    <td>{Number(truck.capacityKg).toLocaleString()} kg</td>
                    <td>{Number(truck.capacityM3).toFixed(1)} m³</td>
                    <td>{truck.gvwKg == null ? 'Unknown' : `${Number(truck.gvwKg).toLocaleString()} kg`}</td>
                    <td>{[truck.refrigerated && 'Reefer', truck.hazmatApproved && 'Hazmat'].filter(Boolean).join(' · ') || 'Standard'}</td>
                    <td>
                      <StatusBadge tone={truck.assignedOrderId ? 'warning' : truck.status === 'available' ? 'success' : 'neutral'}>
                        {truck.assignedOrderId ? `Assigned · ${truck.assignedOrderId}` : truck.status}
                      </StatusBadge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {!rows.length && <p className="empty-state">No {view} match this filter.</p>}
        </div>
      )}
    </section>
  );
}

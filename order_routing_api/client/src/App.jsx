import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from './api.js';
import AssignmentsPanel from './components/AssignmentsPanel.jsx';
import BatchRouteForm from './components/BatchRouteForm.jsx';
import FleetPanel from './components/FleetPanel.jsx';
import SingleOrderForm from './components/SingleOrderForm.jsx';

const navigation = [
  { id: 'overview', label: 'Overview', number: '01' },
  { id: 'route', label: 'Route order', number: '02' },
  { id: 'batch', label: 'Batch routing', number: '03' },
  { id: 'fleet', label: 'Fleet', number: '04' },
  { id: 'assignments', label: 'Assignments', number: '05' },
];

function MetricCard({ label, value, note, accent }) {
  return (
    <article className={`metric-card ${accent || ''}`}>
      <div className="metric-label"><span className="metric-mark" />{label}</div>
      <strong className="metric-value">{value}</strong>
      <span className="metric-note">{note}</span>
    </article>
  );
}

function Overview({ request, refreshKey, onNavigate }) {
  const [summary, setSummary] = useState({ drivers: [], trucks: [], assignments: [] });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);

  useEffect(() => {
    let active = true;
    setBusy(true);
    setError('');
    Promise.all([
      request('/api/drivers'),
      request('/api/trucks'),
      request('/api/assignments'),
    ]).then(([drivers, trucks, assignments]) => {
      if (active) {
        setSummary({
          drivers: drivers.data.drivers || [],
          trucks: trucks.data.trucks || [],
          assignments: assignments.data.assignments || [],
        });
      }
    }).catch((loadError) => {
      if (active) setError(loadError.message);
    }).finally(() => {
      if (active) setBusy(false);
    });

    return () => { active = false; };
  }, [refreshKey, request]);

  const availableDrivers = summary.drivers.filter((driver) => driver.onDuty && !driver.assignedOrderId).length;
  const availableTrucks = summary.trucks.filter((truck) => truck.status === 'available' && !truck.assignedOrderId).length;
  const activeAssignments = summary.assignments.filter((assignment) => assignment.status === 'active');
  const recentAssignments = summary.assignments.slice(0, 4);

  return (
    <div className="overview-content">
      <section className="welcome-strip">
        <div>
          <p className="eyebrow">TUESDAY · DISPATCH FLOOR</p>
          <h2>Ready for the next order?</h2>
          <p>Choose a route or review today's fleet at a glance.</p>
        </div>
        <button className="button light-button" type="button" onClick={() => onNavigate('route')}>
          Create a route <span aria-hidden="true">↗</span>
        </button>
        <div className="welcome-orbit orbit-one" />
        <div className="welcome-orbit orbit-two" />
      </section>

      {error && <div className="notice error-notice" role="alert">{error}</div>}

      <section className="metric-grid" aria-label="Fleet summary">
        <MetricCard label="Available drivers" value={busy ? '—' : availableDrivers} note={`${summary.drivers.length} in the fleet`} accent="metric-teal" />
        <MetricCard label="Available trucks" value={busy ? '—' : availableTrucks} note={`${summary.trucks.length} vehicles total`} accent="metric-blue" />
        <MetricCard label="Active assignments" value={busy ? '—' : activeAssignments.length} note="Resources currently reserved" accent="metric-amber" />
        <MetricCard label="Orders routed" value={busy ? '—' : summary.assignments.length} note="All assignment records" accent="metric-purple" />
      </section>

      <section className="overview-lower">
        <article className="panel quick-panel">
          <div className="panel-heading">
            <div><p className="eyebrow">WORKSPACE</p><h2>Dispatch tools</h2></div>
          </div>
          <div className="quick-links">
            <button type="button" onClick={() => onNavigate('route')}>
              <span className="quick-number">01</span><span><strong>Route an order</strong><small>Find the best driver and truck</small></span><b>↗</b>
            </button>
            <button type="button" onClick={() => onNavigate('batch')}>
              <span className="quick-number">02</span><span><strong>Route a batch</strong><small>Prioritize a group of orders</small></span><b>↗</b>
            </button>
            <button type="button" onClick={() => onNavigate('fleet')}>
              <span className="quick-number">03</span><span><strong>View the fleet</strong><small>Check drivers and equipment</small></span><b>↗</b>
            </button>
          </div>
        </article>

        <article className="panel recent-panel">
          <div className="panel-heading">
            <div><p className="eyebrow">LATEST ACTIVITY</p><h2>Recent assignments</h2></div>
            <button className="text-button" type="button" onClick={() => onNavigate('assignments')}>View all →</button>
          </div>
          <div className="recent-list">
            {recentAssignments.map((assignment) => (
              <div className="recent-item" key={`${assignment.orderId}-${assignment.status}-${assignment.updatedAt}`}>
                <span className={`status-dot ${assignment.status === 'active' ? 'success-dot' : 'neutral-dot'}`} />
                <div className="recent-copy">
                  <strong>{assignment.orderId}</strong>
                  <span>{assignment.driverId} · {assignment.truckId}</span>
                </div>
                <span className={`status-badge badge-${assignment.status === 'active' ? 'success' : 'neutral'}`}>
                  {assignment.status}
                </span>
              </div>
            ))}
            {!recentAssignments.length && !busy && <p className="empty-state">Your routed orders will show up here.</p>}
            {busy && <p className="empty-state">Loading activity…</p>}
          </div>
        </article>
      </section>
    </div>
  );
}

export default function App() {
  const [activePage, setActivePage] = useState('overview');
  const [refreshKey, setRefreshKey] = useState(0);
  const request = useCallback((path, options = {}) => apiRequest(path, options), []);

  function refreshData() {
    setRefreshKey((current) => current + 1);
  }

  const selectedNavigation = navigation.find((item) => item.id === activePage);

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-brand">
          <div className="brand-mark">N<span>↗</span></div>
          <div><strong>northstar</strong><small>LOGISTICS</small></div>
        </div>
        <div className="sidebar-label">DISPATCH</div>
        <nav className="main-navigation" aria-label="Main navigation">
          {navigation.map((item) => (
            <button
              type="button"
              key={item.id}
              className={activePage === item.id ? 'nav-item active' : 'nav-item'}
              onClick={() => setActivePage(item.id)}
            >
              <span className="nav-number">{item.number}</span>
              <span>{item.label}</span>
              {activePage === item.id && <span className="nav-arrow">↗</span>}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-status"><span className="status-dot success-dot" /><span>Open dispatcher workspace</span></div>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div>
            <p className="eyebrow">DISPATCH CONTROL / {selectedNavigation?.number}</p>
            <h1>{selectedNavigation?.label}</h1>
          </div>
          <div className="topbar-actions">
            <span className="api-indicator"><span className="status-dot success-dot" />No sign-in required</span>
          </div>
        </header>

        {activePage === 'overview' && (
          <Overview request={request} refreshKey={refreshKey} onNavigate={setActivePage} />
        )}
        {activePage === 'route' && <SingleOrderForm request={request} onRouted={refreshData} />}
        {activePage === 'batch' && <BatchRouteForm request={request} onRouted={refreshData} />}
        {activePage === 'fleet' && <FleetPanel request={request} />}
        {activePage === 'assignments' && <AssignmentsPanel request={request} onChanged={refreshData} />}
      </main>
    </div>
  );
}

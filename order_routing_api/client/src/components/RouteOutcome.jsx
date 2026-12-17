function AssignmentSummary({ assignment }) {
  return (
    <div className="assignment-summary">
      <div className="outcome-title">
        <span className="status-dot success-dot" />
        <div>
          <strong>Route confirmed</strong>
          <span>Order {assignment.orderId}</span>
        </div>
      </div>
      <div className="outcome-metrics">
        <div><span>Driver</span><strong>{assignment.driverId}</strong></div>
        <div><span>Truck</span><strong>{assignment.truckId}</strong></div>
        <div><span>Distance</span><strong>{Number(assignment.distanceKm).toFixed(1)} km</strong></div>
        <div><span>Est. time</span><strong>{Number(assignment.estimatedHours).toFixed(2)} hrs</strong></div>
        <div><span>Score</span><strong>{Number(assignment.score).toFixed(2)}</strong></div>
      </div>
      {assignment.reason && <p className="outcome-reason">{assignment.reason}</p>}
    </div>
  );
}

function UnroutableSummary({ blockingRules = [] }) {
  return (
    <div className="unroutable-summary">
      <div className="outcome-title">
        <span className="status-dot warning-dot" />
        <div>
          <strong>No valid pair found</strong>
          <span>Review the blocking rules below.</span>
        </div>
      </div>
      <ul className="blocking-list">
        {blockingRules.map((item) => (
          <li key={item.rule}>
            <strong>{item.rule}</strong>
            <span>{item.message || item.example}</span>
            {Number.isFinite(item.pairsBlocked) && (
              <em>{item.pairsBlocked} pair{item.pairsBlocked === 1 ? '' : 's'} blocked</em>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function RouteOutcome({ result }) {
  if (!result) return null;

  if (result.status === 'unroutable') {
    return <UnroutableSummary blockingRules={result.blockingRules} />;
  }
  if (result.assignment) return <AssignmentSummary assignment={result.assignment} />;
  return null;
}

export function AssignmentInline({ assignment }) {
  if (!assignment) return null;
  return (
    <span className="inline-assignment">
      {assignment.driverId} · {assignment.truckId} · {Number(assignment.distanceKm).toFixed(1)} km
    </span>
  );
}

import { useState } from 'react';
import OrderFields, { createEmptyOrder, toOrderPayload } from './OrderFields.jsx';
import { AssignmentInline } from './RouteOutcome.jsx';

export default function BatchRouteForm({ request, onRouted }) {
  const [orders, setOrders] = useState(() => [createEmptyOrder('BATCH')]);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  function updateOrder(rowId, event) {
    const { name, type, checked, value } = event.target;
    setOrders((current) => current.map((order) => (
      order.rowId === rowId
        ? { ...order, [name]: type === 'checkbox' ? checked : value }
        : order
    )));
  }

  function addOrder() {
    setOrders((current) => [...current, createEmptyOrder('BATCH')]);
  }

  function removeOrder(rowId) {
    setOrders((current) => current.filter((order) => order.rowId !== rowId));
  }

  async function submitBatch(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setResult(null);

    try {
      const { data } = await request('/api/orders/route-batch', {
        method: 'POST',
        body: { orders: orders.map(toOrderPayload) },
      });
      setResult(data);
      onRouted();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel form-panel">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">BATCH ROUTING</p>
          <h2>Route multiple orders</h2>
          <p className="muted">Express orders and orders with fewer options are considered first.</p>
        </div>
        <span className="panel-index">02</span>
      </div>

      <form onSubmit={submitBatch}>
        <div className="batch-orders">
          {orders.map((order, index) => (
            <article className="batch-order-card" key={order.rowId}>
              <div className="batch-order-heading">
                <div>
                  <span className="eyebrow">ORDER {String(index + 1).padStart(2, '0')}</span>
                  <strong>{order.orderId || 'New order'}</strong>
                </div>
                {orders.length > 1 && (
                  <button
                    className="button quiet-button"
                    type="button"
                    onClick={() => removeOrder(order.rowId)}
                    aria-label={`Remove order ${index + 1}`}
                  >
                    Remove
                  </button>
                )}
              </div>
              <OrderFields
                order={order}
                onChange={(event) => updateOrder(order.rowId, event)}
                compact
              />
            </article>
          ))}
        </div>

        <div className="batch-actions">
          <button
            className="button secondary-button"
            type="button"
            onClick={addOrder}
            disabled={orders.length >= 100}
          >
            + Add order
          </button>
          <button className="button primary-button" type="submit" disabled={busy || !orders.length}>
            {busy ? 'Routing batch…' : `Route ${orders.length} order${orders.length === 1 ? '' : 's'}`}
          </button>
        </div>
        {error && <div className="notice error-notice" role="alert">{error}</div>}
      </form>

      {result && (
        <div className="batch-results">
          <div className="batch-summary">
            <div><strong>{result.summary.routed}</strong><span>Routed</span></div>
            <div><strong>{result.summary.unroutable}</strong><span>Unroutable</span></div>
            <div><strong>{result.summary.total}</strong><span>Total</span></div>
          </div>
          <div className="batch-result-list">
            {result.results.map((item) => (
              <article className="batch-result" key={item.orderId}>
                <div className="batch-result-title">
                  <span className={`status-dot ${item.status === 'routed' ? 'success-dot' : 'warning-dot'}`} />
                  <strong>{item.orderId}</strong>
                  <span className={`status-badge ${item.status === 'routed' ? 'badge-success' : 'badge-warning'}`}>
                    {item.status}
                  </span>
                </div>
                {item.assignment
                  ? <AssignmentInline assignment={item.assignment} />
                  : <span className="muted">{item.blockingRules?.map((rule) => rule.rule).join(', ') || 'No valid pair'}</span>}
              </article>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

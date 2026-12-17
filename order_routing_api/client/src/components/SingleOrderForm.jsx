import { useState } from 'react';
import OrderFields, { createEmptyOrder, toOrderPayload } from './OrderFields.jsx';
import RouteOutcome from './RouteOutcome.jsx';

export default function SingleOrderForm({ request, onRouted }) {
  const [order, setOrder] = useState(() => createEmptyOrder());
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  function updateOrder(event) {
    const { name, type, checked, value } = event.target;
    setOrder((current) => ({ ...current, [name]: type === 'checkbox' ? checked : value }));
  }

  async function submitOrder(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setResult(null);

    try {
      const { data } = await request('/api/orders/route', {
        method: 'POST',
        body: toOrderPayload(order),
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
          <p className="eyebrow">NEW ROUTE</p>
          <h2>Route an order</h2>
          <p className="muted">Find the best valid driver and truck for this delivery.</p>
        </div>
        <span className="panel-index">01</span>
      </div>

      <form onSubmit={submitOrder}>
        <OrderFields order={order} onChange={updateOrder} />
        {error && <div className="notice error-notice" role="alert">{error}</div>}
        <div className="form-footer">
          <p>Routing checks capacity, safety rules, distance and driver hours.</p>
          <button className="button primary-button" type="submit" disabled={busy}>
            {busy ? 'Finding a match…' : 'Find best match'}
          </button>
        </div>
      </form>

      {result && <RouteOutcome result={result} />}
    </section>
  );
}

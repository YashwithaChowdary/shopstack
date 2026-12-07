import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, money, formatDate } from '../api.js';
import { Loading, ErrorBox, Empty, StatusBadge } from '../components.jsx';

export default function Orders() {
  const [state, setState] = useState({ status: 'loading' });
  const [reload, setReload] = useState(0);
  const [confirming, setConfirming] = useState(null);   // order id awaiting "yes, cancel"
  const [busy, setBusy] = useState(null);
  const [actionError, setActionError] = useState('');

  useEffect(() => {
    let cancelled = false;
    api('/orders')
      .then((data) => { if (!cancelled) setState({ status: 'ready', orders: data.orders }); })
      .catch((e) => { if (!cancelled) setState({ status: 'error', message: e.message }); });
    return () => { cancelled = true; };
  }, [reload]);

  async function cancel(id) {
    setBusy(id); setActionError('');
    try {
      await api(`/orders/${id}/cancel`, { method: 'POST' });
      setConfirming(null);
      setReload((n) => n + 1);
    } catch (e) { setActionError(e.message); } finally { setBusy(null); }
  }

  return (
    <>
      <h1>My orders</h1>
      {state.status === 'loading' && <Loading label="Loading your orders" />}
      {state.status === 'error' && <ErrorBox message={state.message} onRetry={() => { setState({ status: 'loading' }); setReload((n) => n + 1); }} />}
      {state.status === 'ready' && state.orders.length === 0 && (
        <Empty title="You have not ordered anything yet"><Link to="/" className="btn btn-primary">Browse the shop</Link></Empty>
      )}
      {actionError && <ErrorBox message={actionError} />}
      {state.status === 'ready' && (
        <div className="stack">
          {state.orders.map((o) => (
            <article key={o.id} className="card order">
              <header className="order-head">
                <div>
                  <h2>Order #{o.id}</h2>
                  <span className="muted small">{formatDate(o.created_at)} · {o.payment_ref}</span>
                </div>
                <StatusBadge status={o.status} />
              </header>
              <ul className="order-items">
                {o.items.map((i) => (
                  <li key={i.id}><span>{i.quantity} × {i.name}</span><span>{money(i.price_cents * i.quantity)}</span></li>
                ))}
              </ul>
              <footer className="order-foot">
                <span className="muted small">To {o.shipping_name}, {o.address}, {o.postal_code} {o.city}</span>
                <strong>Total {money(o.total_cents)}</strong>
              </footer>
              {o.status === 'paid' && (
                <div className="button-row">
                  {confirming === o.id ? (
                    <>
                      <span>Cancel this order?</span>
                      <button type="button" className="btn btn-danger btn-small" disabled={busy === o.id}
                        onClick={() => cancel(o.id)}>{busy === o.id ? 'Cancelling…' : 'Yes, cancel it'}</button>
                      <button type="button" className="btn btn-small" onClick={() => setConfirming(null)}>Keep order</button>
                    </>
                  ) : (
                    <button type="button" className="btn btn-small" onClick={() => setConfirming(o.id)}>Cancel order</button>
                  )}
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </>
  );
}

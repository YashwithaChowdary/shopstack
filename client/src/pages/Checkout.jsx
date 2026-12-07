import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, money } from '../api.js';
import { useAuth, useCart } from '../context.jsx';
import { ErrorBox, Empty } from '../components.jsx';

// Mirrors the server's rules so mistakes show up before the request is sent.
// The server checks everything again.
const RULES = {
  name: [2, 'Enter your full name'],
  address: [5, 'Enter your street address'],
  city: [2, 'Enter your city'],
  postalCode: [3, 'Enter your postal code'],
};

export default function Checkout() {
  const { user } = useAuth();
  const { items, subtotal, clear } = useCart();
  const [shipping, setShipping] = useState({ name: user.name, address: '', city: '', postalCode: '' });
  const [touched, setTouched] = useState({});
  const [simulateFailure, setSimulateFailure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [order, setOrder] = useState(null);

  const errors = {};
  for (const [field, [min, message]] of Object.entries(RULES)) {
    if (shipping[field].trim().length < min) errors[field] = message;
  }
  const valid = Object.keys(errors).length === 0;

  if (order) {
    return (
      <div className="card confirmation">
        <h1>Order placed</h1>
        <p className="order-number">Order number <strong>#{order.id}</strong></p>
        <p>Total charged (demo): <strong>{money(order.total_cents)}</strong></p>
        <p className="muted">Payment reference {order.payment_ref}. Sending to {order.shipping_name}, {order.address}, {order.postal_code} {order.city}.</p>
        <div className="button-row">
          <Link to="/orders" className="btn btn-primary">View my orders</Link>
          <Link to="/" className="btn">Keep shopping</Link>
        </div>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <>
        <h1>Checkout</h1>
        <Empty title="Your cart is empty"><Link to="/" className="btn btn-primary">Browse the shop</Link></Empty>
      </>
    );
  }

  async function submit(e) {
    e.preventDefault();
    setTouched({ name: true, address: true, city: true, postalCode: true });
    if (!valid) return;
    setBusy(true); setError('');
    try {
      // Only ids and quantities are sent. The server sets the prices.
      const data = await api('/orders', {
        method: 'POST',
        body: {
          items: items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
          shipping,
          payment: { method: 'demo', simulateFailure },
        },
      });
      clear();
      setOrder(data.order);
      window.scrollTo(0, 0);
    } catch (err) {
      setError(err.message);
    } finally { setBusy(false); }
  }

  const field = (name, label, autoComplete) => (
    <div className="field">
      <label htmlFor={`ship-${name}`}>{label}</label>
      <input id={`ship-${name}`} type="text" value={shipping[name]} autoComplete={autoComplete}
        aria-invalid={touched[name] && errors[name] ? 'true' : undefined}
        onChange={(e) => setShipping({ ...shipping, [name]: e.target.value })}
        onBlur={() => setTouched({ ...touched, [name]: true })} />
      {touched[name] && errors[name] && <span className="field-error">{errors[name]}</span>}
    </div>
  );

  return (
    <>
      <h1>Checkout</h1>
      <form className="split" onSubmit={submit} noValidate>
        <div className="stack">
          <section className="card form">
            <h2>Shipping address</h2>
            {field('name', 'Full name', 'name')}
            {field('address', 'Street address', 'street-address')}
            <div className="field-pair">
              {field('postalCode', 'Postal code', 'postal-code')}
              {field('city', 'City', 'address-level2')}
            </div>
          </section>
          <section className="card form">
            <h2>Payment</h2>
            <div className="notice notice-info">
              <span><strong>Demo payment.</strong> This store takes no card details and charges nothing. Placing the order only records it.</span>
            </div>
            <label className="check" htmlFor="pay-fail">
              <input id="pay-fail" type="checkbox" checked={simulateFailure}
                onChange={(e) => setSimulateFailure(e.target.checked)} />
              Simulate a failed payment
            </label>
          </section>
        </div>

        <aside className="card summary">
          <h2>Your order</h2>
          {items.map((i) => (
            <div key={i.productId} className="summary-row">
              <span>{i.quantity} × {i.name}</span><span>{money(i.price_cents * i.quantity)}</span>
            </div>
          ))}
          <div className="summary-row summary-total"><span>Total</span><span>{money(subtotal)}</span></div>
          {error && <ErrorBox message={error} />}
          <button type="submit" className="btn btn-primary btn-large btn-block" disabled={busy}>
            {busy ? 'Placing order…' : 'Pay with demo payment'}
          </button>
          <Link to="/cart" className="btn btn-block">Back to cart</Link>
        </aside>
      </form>
    </>
  );
}

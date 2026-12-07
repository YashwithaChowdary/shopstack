import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, money, formatDate } from '../api.js';
import { Loading, ErrorBox, Empty, StatusBadge } from '../components.jsx';

// Loads one admin resource and exposes the three states every tab needs.
function useLoad(path) {
  const [state, setState] = useState({ status: 'loading' });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let cancelled = false;
    api(path)
      .then((data) => { if (!cancelled) setState({ status: 'ready', data }); })
      .catch((e) => { if (!cancelled) setState({ status: 'error', message: e.message }); });
    return () => { cancelled = true; };
  }, [path, tick]);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  return [state, reload];
}

// ---------------------------------------------------------------- dashboard
function Dashboard() {
  const [state, reload] = useLoad('/admin/stats');
  if (state.status === 'loading') return <Loading label="Loading dashboard" />;
  if (state.status === 'error') return <ErrorBox message={state.message} onRetry={reload} />;
  const s = state.data;
  const peak = Math.max(1, ...s.revenueByDay.map((d) => d.revenue_cents));

  return (
    <div className="stack">
      <div className="stat-grid">
        <div className="card stat"><span>Revenue</span><strong>{money(s.revenue_cents)}</strong></div>
        <div className="card stat"><span>Orders</span><strong>{s.orders}</strong></div>
        <div className="card stat"><span>Customers</span><strong>{s.customers}</strong></div>
        <div className="card stat"><span>Low stock</span><strong className={s.low_stock_count ? 'warn' : ''}>{s.low_stock_count}</strong></div>
      </div>

      <section className="card">
        <h2>Revenue per day, last 14 days</h2>
        {s.revenueByDay.every((d) => d.revenue_cents === 0)
          ? <Empty title="No sales in the last 14 days" />
          : (
            <div className="bars" role="img" aria-label="Bar chart of revenue per day">
              {s.revenueByDay.map((d) => (
                <div key={d.day} className="bar-col" title={`${d.day}: ${money(d.revenue_cents)}`}>
                  <span className="bar-value">{d.revenue_cents ? money(d.revenue_cents).replace(/\.00$/, '') : ''}</span>
                  <div className="bar" style={{ height: `${Math.max(d.revenue_cents ? 3 : 0, (d.revenue_cents / peak) * 100)}%` }} />
                  <span className="bar-label">{d.day.slice(8)}</span>
                </div>
              ))}
            </div>
          )}
      </section>

      <div className="two-col">
        <section className="card">
          <h2>Low stock</h2>
          {s.lowStock.length === 0 ? <Empty title="Everything is well stocked" /> : (
            <ul className="plain-list">
              {s.lowStock.map((p) => (
                <li key={p.id}><span>{p.name}</span>
                  <span className={p.stock === 0 ? 'stock stock-out' : 'stock stock-low'}>{p.stock === 0 ? 'Out of stock' : `${p.stock} left`}</span></li>
              ))}
            </ul>
          )}
        </section>
        <section className="card">
          <h2>Top products</h2>
          {s.topProducts.length === 0 ? <Empty title="No products sold yet" /> : (
            <ul className="plain-list">
              {s.topProducts.map((p) => (
                <li key={p.product_id}><span>{p.name}</span><span className="muted">{p.units} sold · {money(p.revenue_cents)}</span></li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- products
const BLANK = { name: '', description: '', price: '', stock: '', category_id: '', active: true };

function ProductForm({ product, categories, onDone, onCancel }) {
  const [form, setForm] = useState(product ? {
    name: product.name, description: product.description, price: (product.price_cents / 100).toFixed(2),
    stock: String(product.stock), category_id: String(product.category_id), active: !!product.active,
  } : { ...BLANK, category_id: categories[0] ? String(categories[0].id) : '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  async function submit(e) {
    e.preventDefault();
    const price = Number(form.price);
    const stock = Number(form.stock);
    if (form.price === '' || !Number.isFinite(price) || price < 0) return setError('Enter a price of 0 or more');
    if (form.stock === '' || !Number.isInteger(stock) || stock < 0) return setError('Stock must be a whole number of 0 or more');
    const body = {
      name: form.name, description: form.description, price_cents: Math.round(price * 100),
      stock, category_id: Number(form.category_id),
    };
    if (product) body.active = form.active;
    setBusy(true); setError('');
    try {
      await api(product ? `/admin/products/${product.id}` : '/admin/products', { method: product ? 'PUT' : 'POST', body });
      onDone();
    } catch (err) { setError(err.message); setBusy(false); }
  }

  return (
    <form className="card form" onSubmit={submit}>
      <h2>{product ? `Edit ${product.name}` : 'Add a product'}</h2>
      {error && <ErrorBox message={error} />}
      <div className="field"><label htmlFor="pf-name">Name</label>
        <input id="pf-name" type="text" required maxLength="120" value={form.name} onChange={set('name')} /></div>
      <div className="field"><label htmlFor="pf-description">Description</label>
        <textarea id="pf-description" rows="3" maxLength="2000" value={form.description} onChange={set('description')} /></div>
      <div className="field-trio">
        <div className="field"><label htmlFor="pf-price">Price (USD)</label>
          <input id="pf-price" type="number" min="0" step="0.01" required value={form.price} onChange={set('price')} /></div>
        <div className="field"><label htmlFor="pf-stock">Stock</label>
          <input id="pf-stock" type="number" min="0" step="1" required value={form.stock} onChange={set('stock')} /></div>
        <div className="field"><label htmlFor="pf-category">Category</label>
          <select id="pf-category" required value={form.category_id} onChange={set('category_id')}>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select></div>
      </div>
      {product && (
        <label className="check" htmlFor="pf-active">
          <input id="pf-active" type="checkbox" checked={form.active} onChange={set('active')} />
          Visible in the shop
        </label>
      )}
      <div className="button-row">
        <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : product ? 'Save changes' : 'Add product'}</button>
        <button type="button" className="btn" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

function Products() {
  const [state, reload] = useLoad('/admin/products');
  const [categories, setCategories] = useState([]);
  const [editing, setEditing] = useState(null);   // null, 'new', or a product
  const [error, setError] = useState('');

  useEffect(() => { api('/products/categories').then((d) => setCategories(d.categories)).catch(() => {}); }, []);

  async function deactivate(p) {
    setError('');
    try { await api(`/admin/products/${p.id}`, { method: 'DELETE' }); reload(); }
    catch (e) { setError(e.message); }
  }

  if (state.status === 'loading') return <Loading label="Loading products" />;
  if (state.status === 'error') return <ErrorBox message={state.message} onRetry={reload} />;
  const products = state.data.products;

  return (
    <div className="stack">
      {editing
        ? <ProductForm key={editing === 'new' ? 'new' : editing.id} product={editing === 'new' ? null : editing}
            categories={categories} onCancel={() => setEditing(null)}
            onDone={() => { setEditing(null); reload(); }} />
        : <div><button type="button" className="btn btn-primary" onClick={() => setEditing('new')}>Add a product</button></div>}
      {error && <ErrorBox message={error} />}
      {products.length === 0 ? <Empty title="No products yet" /> : (
        <div className="card table-wrap">
          <table>
            <thead><tr><th>Product</th><th>Category</th><th className="num">Price</th><th className="num">Stock</th><th>Status</th><th><span className="visually-hidden">Actions</span></th></tr></thead>
            <tbody>
              {products.map((p) => (
                <tr key={p.id} className={p.active ? '' : 'row-off'}>
                  <td>{p.name}</td>
                  <td>{p.category}</td>
                  <td className="num">{money(p.price_cents)}</td>
                  <td className="num">{p.stock < 5 ? <span className={p.stock === 0 ? 'stock stock-out' : 'stock stock-low'}>{p.stock}</span> : p.stock}</td>
                  <td>{p.active ? 'Visible' : 'Hidden'}</td>
                  <td className="actions">
                    <button type="button" className="btn btn-small" onClick={() => { setEditing(p); window.scrollTo(0, 0); }}>Edit</button>
                    {p.active ? <button type="button" className="btn btn-small" onClick={() => deactivate(p)}>Deactivate</button> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- orders
const NEXT = { paid: ['shipped', 'Mark shipped'], shipped: ['delivered', 'Mark delivered'] };

function AdminOrders() {
  const [status, setStatus] = useState('');
  const [state, reload] = useLoad(`/admin/orders${status ? `?status=${status}` : ''}`);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState('');

  async function move(order, to) {
    setBusy(order.id); setError('');
    try { await api(`/admin/orders/${order.id}/status`, { method: 'PUT', body: { status: to } }); reload(); }
    catch (e) { setError(e.message); } finally { setBusy(null); }
  }

  return (
    <div className="stack">
      <div className="field field-inline">
        <label htmlFor="orders-status">Show</label>
        <select id="orders-status" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All orders</option>
          <option value="paid">Paid</option>
          <option value="shipped">Shipped</option>
          <option value="delivered">Delivered</option>
          <option value="cancelled">Cancelled</option>
        </select>
      </div>
      {error && <ErrorBox message={error} />}
      {state.status === 'loading' && <Loading label="Loading orders" />}
      {state.status === 'error' && <ErrorBox message={state.message} onRetry={reload} />}
      {state.status === 'ready' && state.data.orders.length === 0 && <Empty title={status ? `No ${status} orders` : 'No orders yet'} />}
      {state.status === 'ready' && state.data.orders.length > 0 && (
        <div className="card table-wrap">
          <table>
            <thead><tr><th>Order</th><th>Customer</th><th>Items</th><th className="num">Total</th><th>Status</th><th><span className="visually-hidden">Actions</span></th></tr></thead>
            <tbody>
              {state.data.orders.map((o) => (
                <tr key={o.id}>
                  <td>#{o.id}<br /><span className="muted small">{formatDate(o.created_at)}</span></td>
                  <td>{o.customer}<br /><span className="muted small">{o.customer_email}</span></td>
                  <td>{o.items.map((i) => <div key={i.id}>{i.quantity} × {i.name}</div>)}</td>
                  <td className="num">{money(o.total_cents)}</td>
                  <td><StatusBadge status={o.status} /></td>
                  <td className="actions">
                    {NEXT[o.status] && (
                      <button type="button" className="btn btn-small btn-primary" disabled={busy === o.id}
                        onClick={() => move(o, NEXT[o.status][0])}>{NEXT[o.status][1]}</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- page
const TABS = [['dashboard', 'Dashboard', Dashboard], ['products', 'Products', Products], ['orders', 'Orders', AdminOrders]];

export default function Admin() {
  const [params, setParams] = useSearchParams();
  const tab = TABS.some(([id]) => id === params.get('tab')) ? params.get('tab') : 'dashboard';
  const Current = TABS.find(([id]) => id === tab)[2];
  return (
    <>
      <h1>Admin</h1>
      <div className="tabs" role="tablist">
        {TABS.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id}
            className={tab === id ? 'tab tab-on' : 'tab'}
            onClick={() => setParams(id === 'dashboard' ? {} : { tab: id })}>{label}</button>
        ))}
      </div>
      <Current />
    </>
  );
}

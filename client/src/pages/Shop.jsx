import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, money } from '../api.js';
import { useCart } from '../context.jsx';
import { Loading, ErrorBox, Empty, Stars } from '../components.jsx';

const SORTS = [
  ['newest', 'Newest'],
  ['price_asc', 'Price: low to high'],
  ['price_desc', 'Price: high to low'],
  ['rating', 'Best rated'],
];

export function StockLabel({ stock }) {
  if (stock === 0) return <span className="stock stock-out">Out of stock</span>;
  if (stock < 5) return <span className="stock stock-low">Only {stock} left</span>;
  return null;
}

export default function Shop() {
  // The filters live in the URL, so a filtered view can be bookmarked,
  // shared, and survives the back button.
  const [params, setParams] = useSearchParams();
  const q = params.get('q') || '';
  const category = params.get('category') || '';
  const sort = params.get('sort') || 'newest';
  const page = Number(params.get('page')) || 1;

  const [search, setSearch] = useState(q);
  const [categories, setCategories] = useState([]);
  const [state, setState] = useState({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const { add } = useCart();
  const [justAdded, setJustAdded] = useState(null);

  useEffect(() => { setSearch(q); }, [q]);

  useEffect(() => {
    api('/products/categories').then((d) => setCategories(d.categories)).catch(() => {});
  }, []);

  useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading' });
    const query = new URLSearchParams({ q, category, sort, page: String(page), limit: '12' });
    api(`/products?${query}`)
      .then((data) => { if (!cancelled) setState({ status: 'ready', data }); })
      .catch((e) => { if (!cancelled) setState({ status: 'error', message: e.message }); });
    return () => { cancelled = true; };
  }, [q, category, sort, page, attempt]);

  function update(changes) {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value); else next.delete(key);
    }
    if (!('page' in changes)) next.delete('page');   // any new filter starts at page 1
    setParams(next);
  }

  function addToCart(product) {
    add(product, 1);
    setJustAdded(product.id);
    setTimeout(() => setJustAdded((id) => (id === product.id ? null : id)), 1500);
  }

  const filtered = q || category;

  return (
    <>
      <div className="page-head">
        <h1>Shop</h1>
        {state.status === 'ready' && (
          <p className="muted">{state.data.total} product{state.data.total === 1 ? '' : 's'}</p>
        )}
      </div>

      <form className="filters card" onSubmit={(e) => { e.preventDefault(); update({ q: search.trim() }); }}>
        <div className="field field-grow">
          <label htmlFor="shop-search">Search</label>
          <div className="search-row">
            <input id="shop-search" type="search" value={search} placeholder="Headphones, mug, backpack"
              onChange={(e) => setSearch(e.target.value)} />
            <button type="submit" className="btn btn-primary">Search</button>
          </div>
        </div>
        <div className="field">
          <label htmlFor="shop-category">Category</label>
          <select id="shop-category" value={category} onChange={(e) => update({ category: e.target.value })}>
            <option value="">All categories</option>
            {categories.map((c) => <option key={c.id} value={c.slug}>{c.name} ({c.product_count})</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="shop-sort">Sort by</label>
          <select id="shop-sort" value={sort} onChange={(e) => update({ sort: e.target.value === 'newest' ? '' : e.target.value })}>
            {SORTS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>
      </form>

      {state.status === 'loading' && <Loading label="Loading products" />}
      {state.status === 'error' && <ErrorBox message={state.message} onRetry={() => setAttempt((n) => n + 1)} />}
      {state.status === 'ready' && state.data.items.length === 0 && (
        <Empty title="No products match">
          {filtered
            ? <button type="button" className="btn" onClick={() => setParams({})}>Clear search and filters</button>
            : 'The shop has no products yet.'}
        </Empty>
      )}

      {state.status === 'ready' && state.data.items.length > 0 && (
        <>
          <div className="grid">
            {state.data.items.map((p) => (
              <article key={p.id} className="card product-card">
                <Link to={`/product/${p.slug}`} className="product-image">
                  <img src={p.image} alt="" loading="lazy" />
                  <StockLabel stock={p.stock} />
                </Link>
                <div className="product-body">
                  <span className="muted small">{p.category}</span>
                  <h2><Link to={`/product/${p.slug}`}>{p.name}</Link></h2>
                  <Stars rating={p.rating} count={p.review_count} />
                  <div className="product-foot">
                    <span className="price">{money(p.price_cents)}</span>
                    <button type="button" className="btn btn-small" disabled={p.stock === 0}
                      onClick={() => addToCart(p)}>
                      {p.stock === 0 ? 'Sold out' : justAdded === p.id ? 'Added' : 'Add to cart'}
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>

          {state.data.pages > 1 && (
            <nav className="pagination" aria-label="Pages">
              <button type="button" className="btn" disabled={page <= 1}
                onClick={() => update({ page: page - 1 > 1 ? String(page - 1) : '' })}>Previous</button>
              <span>Page {state.data.page} of {state.data.pages}</span>
              <button type="button" className="btn" disabled={page >= state.data.pages}
                onClick={() => update({ page: String(page + 1) })}>Next</button>
            </nav>
          )}
        </>
      )}
    </>
  );
}

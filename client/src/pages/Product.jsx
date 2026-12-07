import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, money, formatDate } from '../api.js';
import { useAuth, useCart, MAX_QUANTITY } from '../context.jsx';
import { Loading, ErrorBox, Empty, Stars } from '../components.jsx';
import { StockLabel } from './Shop.jsx';

function ReviewForm({ slug, existing, onSaved }) {
  const [rating, setRating] = useState(existing ? existing.rating : 5);
  const [comment, setComment] = useState(existing ? existing.comment : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      await api(`/products/${slug}/reviews`, { method: 'POST', body: { rating: Number(rating), comment } });
      onSaved();
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  return (
    <form className="card form review-form" onSubmit={submit}>
      <h3>{existing ? 'Update your review' : 'Write a review'}</h3>
      {error && <ErrorBox message={error} />}
      <div className="field">
        <label htmlFor="review-rating">Rating</label>
        <select id="review-rating" value={rating} onChange={(e) => setRating(e.target.value)}>
          {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} star{n === 1 ? '' : 's'}</option>)}
        </select>
      </div>
      <div className="field">
        <label htmlFor="review-comment">Comment (optional)</label>
        <textarea id="review-comment" rows="3" maxLength="1000" value={comment}
          onChange={(e) => setComment(e.target.value)} />
      </div>
      <button type="submit" className="btn btn-primary" disabled={busy}>
        {busy ? 'Saving…' : existing ? 'Update review' : 'Post review'}
      </button>
    </form>
  );
}

export default function Product() {
  const { slug } = useParams();
  const { user } = useAuth();
  const { add } = useCart();
  const [state, setState] = useState({ status: 'loading' });
  const [reload, setReload] = useState(0);
  const [quantity, setQuantity] = useState(1);
  const [added, setAdded] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setState((s) => (s.status === 'ready' ? s : { status: 'loading' }));
    api(`/products/${slug}`)
      .then((data) => { if (!cancelled) setState({ status: 'ready', data }); })
      .catch((e) => { if (!cancelled) setState({ status: 'error', message: e.message, notFound: e.status === 404 }); });
    return () => { cancelled = true; };
  }, [slug, reload, user]);

  useEffect(() => { setQuantity(1); setAdded(0); }, [slug]);

  if (state.status === 'loading') return <Loading label="Loading product" />;
  if (state.status === 'error') {
    return state.notFound
      ? <Empty title="This product is not available"><Link to="/">Back to the shop</Link></Empty>
      : <ErrorBox message={state.message} onRetry={() => setReload((n) => n + 1)} />;
  }

  const { product, reviews, can_review: canReview } = state.data;
  const maxQuantity = Math.min(MAX_QUANTITY, product.stock);
  const mine = user ? reviews.find((r) => r.user_id === user.id) : null;

  return (
    <>
      <p className="crumbs"><Link to="/">Shop</Link> / <Link to={`/?category=${product.category_slug}`}>{product.category}</Link></p>
      <div className="product-detail">
        <div className="card product-detail-image"><img src={product.image} alt={product.name} /></div>
        <div className="product-detail-info">
          <h1>{product.name}</h1>
          <Stars rating={product.rating} count={product.review_count} />
          <p className="price price-large">{money(product.price_cents)}</p>
          <p>{product.description}</p>
          <p className="muted">
            {product.stock === 0 ? <StockLabel stock={0} />
              : product.stock < 5 ? <StockLabel stock={product.stock} />
                : `${product.stock} in stock`}
          </p>

          {product.stock > 0 && (
            <div className="buy-row">
              <div className="field">
                <label htmlFor="product-quantity">Quantity</label>
                <select id="product-quantity" value={quantity} onChange={(e) => setQuantity(Number(e.target.value))}>
                  {Array.from({ length: maxQuantity }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </div>
              <button type="button" className="btn btn-primary btn-large"
                onClick={() => { add(product, quantity); setAdded(quantity); }}>
                Add to cart
              </button>
            </div>
          )}
          {added > 0 && (
            <div className="notice notice-ok" role="status">
              <span>Added {added} to your cart.</span>
              <Link to="/cart" className="btn btn-small">View cart</Link>
            </div>
          )}
        </div>
      </div>

      <section className="reviews">
        <h2>Reviews</h2>
        {reviews.length === 0 && <Empty title="No reviews yet">Be the first to review this product after buying it.</Empty>}
        {reviews.map((r) => (
          <article key={r.id} className="card review">
            <div className="review-head">
              <strong>{r.reviewer}</strong>
              <span className="stars" aria-label={`${r.rating} out of 5`}>
                <span aria-hidden="true">{'★'.repeat(r.rating)}<span className="stars-off">{'★'.repeat(5 - r.rating)}</span></span>
              </span>
              <span className="muted small">{formatDate(r.created_at)}</span>
            </div>
            {r.comment && <p>{r.comment}</p>}
          </article>
        ))}

        {canReview && (
          <ReviewForm key={mine ? mine.id : 'new'} slug={slug} existing={mine}
            onSaved={() => setReload((n) => n + 1)} />
        )}
        {!user && <p className="muted"><Link to="/login" state={{ from: `/product/${slug}` }}>Log in</Link> to review a product you have bought.</p>}
        {user && !canReview && <p className="muted">You can review this product once you have bought it.</p>}
      </section>
    </>
  );
}

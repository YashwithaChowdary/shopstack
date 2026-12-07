// Small pieces shared by several pages.
export function Loading({ label = 'Loading' }) {
  return <div className="state" role="status"><span className="spinner" aria-hidden="true" />{label}…</div>;
}

export function ErrorBox({ message, onRetry }) {
  return (
    <div className="notice notice-error" role="alert">
      <span>{message}</span>
      {onRetry && <button type="button" className="btn btn-small" onClick={onRetry}>Try again</button>}
    </div>
  );
}

export function Empty({ title, children }) {
  return (
    <div className="state state-empty">
      <strong>{title}</strong>
      {children && <div>{children}</div>}
    </div>
  );
}

export function Stars({ rating, count }) {
  if (!count) return <span className="stars stars-none">No reviews yet</span>;
  const full = Math.round(rating);
  return (
    <span className="stars" aria-label={`Rated ${rating} out of 5 from ${count} review${count === 1 ? '' : 's'}`}>
      <span aria-hidden="true">{'★'.repeat(full)}<span className="stars-off">{'★'.repeat(5 - full)}</span></span>
      <span className="stars-text">{Number(rating).toFixed(1)} ({count})</span>
    </span>
  );
}

const STATUS_LABEL = { paid: 'Paid', shipped: 'Shipped', delivered: 'Delivered', cancelled: 'Cancelled' };
export function StatusBadge({ status }) {
  return <span className={`badge badge-${status}`}>{STATUS_LABEL[status] || status}</span>;
}

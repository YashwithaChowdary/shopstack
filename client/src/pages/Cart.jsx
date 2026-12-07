import { Link } from 'react-router-dom';
import { money } from '../api.js';
import { useCart, MAX_QUANTITY } from '../context.jsx';
import { Empty } from '../components.jsx';

export default function Cart() {
  const { items, setQuantity, remove, subtotal, count } = useCart();

  if (items.length === 0) {
    return (
      <>
        <h1>Cart</h1>
        <Empty title="Your cart is empty"><Link to="/" className="btn btn-primary">Browse the shop</Link></Empty>
      </>
    );
  }

  return (
    <>
      <h1>Cart</h1>
      <div className="split">
        <div className="card cart-lines">
          {items.map((item) => (
            <div key={item.productId} className="cart-line">
              <Link to={`/product/${item.slug}`}><img src={item.image} alt="" /></Link>
              <div className="cart-line-info">
                <Link to={`/product/${item.slug}`}><strong>{item.name}</strong></Link>
                <span className="muted">{money(item.price_cents)} each</span>
                <button type="button" className="link-button" onClick={() => remove(item.productId)}>Remove</button>
              </div>
              <div className="field">
                <label htmlFor={`qty-${item.productId}`} className="visually-hidden">Quantity of {item.name}</label>
                <select id={`qty-${item.productId}`} value={item.quantity}
                  onChange={(e) => setQuantity(item.productId, Number(e.target.value))}>
                  {Array.from({ length: MAX_QUANTITY }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </div>
              <strong className="cart-line-total">{money(item.price_cents * item.quantity)}</strong>
            </div>
          ))}
        </div>
        <aside className="card summary">
          <h2>Summary</h2>
          <div className="summary-row"><span>Items</span><span>{count}</span></div>
          <div className="summary-row summary-total"><span>Subtotal</span><span>{money(subtotal)}</span></div>
          <p className="muted small">Stock and prices are confirmed when you place the order.</p>
          <Link to="/checkout" className="btn btn-primary btn-large btn-block">Go to checkout</Link>
          <Link to="/" className="btn btn-block">Keep shopping</Link>
        </aside>
      </div>
    </>
  );
}

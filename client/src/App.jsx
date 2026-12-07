import { Link, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth, useCart } from './context.jsx';
import { Loading, Empty } from './components.jsx';
import Shop from './pages/Shop.jsx';
import Product from './pages/Product.jsx';
import Cart from './pages/Cart.jsx';
import Checkout from './pages/Checkout.jsx';
import { Login, Register } from './pages/Auth.jsx';
import Orders from './pages/Orders.jsx';
import Admin from './pages/Admin.jsx';

// Sends visitors to the login page and remembers where they were going.
function RequireAuth({ children }) {
  const { user, ready } = useAuth();
  const location = useLocation();
  if (!ready) return <Loading />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  return children;
}

// Hiding this page is a convenience. The server refuses every admin request
// from a non-admin regardless of what the browser shows.
function RequireAdmin({ children }) {
  const { user } = useAuth();
  if (user.role !== 'admin') {
    return <Empty title="This page is for shop administrators"><Link to="/">Back to the shop</Link></Empty>;
  }
  return children;
}

function Header() {
  const { user, logout } = useAuth();
  const { count } = useCart();
  return (
    <header className="header">
      <div className="container header-inner">
        <Link to="/" className="brand">Shop<span>Stack</span></Link>
        <nav className="nav" aria-label="Main">
          <NavLink to="/" end>Shop</NavLink>
          {user && <NavLink to="/orders">My orders</NavLink>}
          {user && user.role === 'admin' && <NavLink to="/admin">Admin</NavLink>}
          <NavLink to="/cart" className="nav-cart">
            Cart{count > 0 && <span className="cart-count" aria-label={`${count} items`}>{count}</span>}
          </NavLink>
          {user ? (
            <>
              <span className="nav-user">{user.name}</span>
              <button type="button" className="link-button" onClick={logout}>Log out</button>
            </>
          ) : (
            <NavLink to="/login">Log in</NavLink>
          )}
        </nav>
      </div>
    </header>
  );
}

export default function App() {
  return (
    <>
      <Header />
      <main className="container main">
        <Routes>
          <Route path="/" element={<Shop />} />
          <Route path="/product/:slug" element={<Product />} />
          <Route path="/cart" element={<Cart />} />
          <Route path="/checkout" element={<RequireAuth><Checkout /></RequireAuth>} />
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/orders" element={<RequireAuth><Orders /></RequireAuth>} />
          <Route path="/admin" element={<RequireAuth><RequireAdmin><Admin /></RequireAdmin></RequireAuth>} />
          <Route path="*" element={<Empty title="Page not found"><Link to="/">Back to the shop</Link></Empty>} />
        </Routes>
      </main>
      <footer className="footer">
        <div className="container">ShopStack is a demo store. No real payments are taken and nothing is shipped.</div>
      </footer>
    </>
  );
}

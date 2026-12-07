import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, setToken, setUnauthorizedHandler } from './api.js';

const TOKEN_KEY = 'shopstack_token';
const CART_KEY = 'shopstack_cart';
export const MAX_QUANTITY = 20;

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch { return fallback; }
}
function write(key, value) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch { /* storage blocked: the app still works for this visit */ }
}

// ---------------------------------------------------------------- auth
const AuthContext = createContext(null);
export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);   // false until the saved token is checked

  const logout = useCallback(() => {
    setToken(null);
    write(TOKEN_KEY, null);
    setUser(null);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(logout);
    const saved = read(TOKEN_KEY, null);
    if (!saved) { setReady(true); return; }
    setToken(saved);
    api('/auth/me')
      .then((data) => setUser(data.user))
      .catch(() => logout())
      .finally(() => setReady(true));
  }, [logout]);

  const accept = useCallback((data) => {
    setToken(data.token);
    write(TOKEN_KEY, data.token);
    setUser(data.user);
    return data.user;
  }, []);

  const login = useCallback(async (email, password) =>
    accept(await api('/auth/login', { method: 'POST', body: { email, password } })), [accept]);
  const register = useCallback(async (name, email, password) =>
    accept(await api('/auth/register', { method: 'POST', body: { name, email, password } })), [accept]);

  const value = useMemo(() => ({ user, ready, login, register, logout }),
    [user, ready, login, register, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// ---------------------------------------------------------------- cart
// The cart lives in the browser only. Its prices are for display; the
// server works out the real total again at checkout.
const CartContext = createContext(null);
export const useCart = () => useContext(CartContext);

const clamp = (n) => Math.max(1, Math.min(MAX_QUANTITY, Math.round(n) || 1));

export function CartProvider({ children }) {
  const [items, setItems] = useState(() => read(CART_KEY, []));

  useEffect(() => { write(CART_KEY, items); }, [items]);

  const add = useCallback((product, quantity = 1) => {
    setItems((current) => {
      const found = current.find((i) => i.productId === product.id);
      if (found) {
        return current.map((i) => (i.productId === product.id
          ? { ...i, quantity: clamp(i.quantity + quantity) } : i));
      }
      return [...current, {
        productId: product.id, slug: product.slug, name: product.name,
        price_cents: product.price_cents, image: product.image, quantity: clamp(quantity),
      }];
    });
  }, []);

  const setQuantity = useCallback((productId, quantity) => {
    setItems((current) => current.map((i) => (i.productId === productId
      ? { ...i, quantity: clamp(quantity) } : i)));
  }, []);
  const remove = useCallback((productId) => {
    setItems((current) => current.filter((i) => i.productId !== productId));
  }, []);
  const clear = useCallback(() => setItems([]), []);

  const value = useMemo(() => ({
    items, add, setQuantity, remove, clear,
    count: items.reduce((n, i) => n + i.quantity, 0),
    subtotal: items.reduce((n, i) => n + i.price_cents * i.quantity, 0),
  }), [items, add, setQuantity, remove, clear]);
  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

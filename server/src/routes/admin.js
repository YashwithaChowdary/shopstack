import { Router } from 'express';
import { db, attachItems } from '../db.js';
import { HttpError, str, int, idParam, slugify } from '../http.js';
import { requireAdmin } from '../auth.js';
import { writeProductImage } from '../seed.js';

const router = Router();
// Hiding the admin pages in the browser is cosmetic. This line is the protection.
router.use(requireAdmin);

router.get('/stats', (_req, res) => {
  const totals = db.prepare(
    `SELECT COALESCE(SUM(CASE WHEN status != 'cancelled' THEN total_cents END), 0) AS revenue_cents,
            COUNT(CASE WHEN status != 'cancelled' THEN 1 END) AS orders
       FROM orders`).get();
  const { customers } = db.prepare(`SELECT COUNT(*) AS customers FROM users WHERE role = 'customer'`).get();
  const lowStock = db.prepare(
    `SELECT id, name, slug, stock FROM products WHERE active = 1 AND stock < 5 ORDER BY stock, name`).all();
  const topProducts = db.prepare(
    `SELECT i.product_id, i.name, SUM(i.quantity) AS units, SUM(i.quantity * i.price_cents) AS revenue_cents
       FROM order_items i JOIN orders o ON o.id = i.order_id
      WHERE o.status != 'cancelled'
      GROUP BY i.product_id ORDER BY units DESC, revenue_cents DESC LIMIT 5`).all();

  // Fourteen days ending today, with zero filled in for days without sales.
  const byDay = new Map(db.prepare(
    `SELECT date(created_at) AS day, SUM(total_cents) AS revenue_cents
       FROM orders WHERE status != 'cancelled' AND date(created_at) >= date('now', '-13 days')
      GROUP BY day`).all().map((r) => [r.day, r.revenue_cents]));
  const revenueByDay = [];
  for (let i = 13; i >= 0; i--) {
    const day = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
    revenueByDay.push({ day, revenue_cents: byDay.get(day) || 0 });
  }

  res.json({ ...totals, customers, low_stock_count: lowStock.length, lowStock, topProducts, revenueByDay });
});

// ---- products ----
const PRODUCT_COLUMNS = `p.id, p.name, p.slug, p.description, p.price_cents, p.stock,
  p.category_id, c.name AS category, p.image, p.active, p.created_at`;

router.get('/products', (_req, res) => {
  res.json({
    products: db.prepare(
      `SELECT ${PRODUCT_COLUMNS} FROM products p JOIN categories c ON c.id = p.category_id
        ORDER BY p.active DESC, p.name`).all(),
  });
});

function productInput(body) {
  const input = {
    name: str(body.name, 'Name', { min: 2, max: 120 }),
    description: body.description == null ? '' : str(body.description, 'Description', { min: 0, max: 2000 }),
    price_cents: int(body.price_cents, 'Price', { min: 0, max: 100000000 }),
    stock: int(body.stock, 'Stock', { min: 0, max: 1000000 }),
    category_id: int(body.category_id, 'Category', { min: 1 }),
  };
  if (!db.prepare('SELECT 1 FROM categories WHERE id = ?').get(input.category_id)) {
    throw new HttpError(400, 'Category does not exist');
  }
  return input;
}

function uniqueSlug(name, exceptId = 0) {
  const base = slugify(name);
  const taken = db.prepare('SELECT 1 FROM products WHERE slug = ? AND id != ?');
  let slug = base;
  for (let n = 2; taken.get(slug, exceptId); n++) slug = `${base}-${n}`;
  return slug;
}

const getProduct = (id) => db.prepare(
  `SELECT ${PRODUCT_COLUMNS} FROM products p JOIN categories c ON c.id = p.category_id WHERE p.id = ?`).get(id);

router.post('/products', (req, res) => {
  const input = productInput(req.body);
  const slug = uniqueSlug(input.name);
  const image = writeProductImage(slug, input.name);
  const id = db.prepare(
    `INSERT INTO products (name, slug, description, price_cents, stock, category_id, image)
     VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run(input.name, slug, input.description, input.price_cents, input.stock, input.category_id, image)
    .lastInsertRowid;
  res.status(201).json({ product: getProduct(id) });
});

router.put('/products/:id', (req, res) => {
  const id = idParam(req.params.id);
  const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
  if (!existing) throw new HttpError(404, 'Product not found');
  const input = productInput(req.body);
  let active = existing.active;
  if (req.body.active !== undefined) {
    if (typeof req.body.active !== 'boolean' && req.body.active !== 0 && req.body.active !== 1) {
      throw new HttpError(400, 'Active must be true or false');
    }
    active = req.body.active ? 1 : 0;
  }
  // The slug and image are kept when a product is renamed, so existing
  // links and carts keep working.
  db.prepare(
    `UPDATE products SET name = ?, description = ?, price_cents = ?, stock = ?, category_id = ?, active = ?
      WHERE id = ?`)
    .run(input.name, input.description, input.price_cents, input.stock, input.category_id, active, id);
  res.json({ product: getProduct(id) });
});

// "Delete" only hides the product. Removing the row would break past orders.
router.delete('/products/:id', (req, res) => {
  const id = idParam(req.params.id);
  const result = db.prepare('UPDATE products SET active = 0 WHERE id = ?').run(id);
  if (result.changes === 0) throw new HttpError(404, 'Product not found');
  res.json({ product: getProduct(id) });
});

// ---- orders ----
const STATUSES = ['paid', 'shipped', 'delivered', 'cancelled'];
const NEXT = { paid: 'shipped', shipped: 'delivered' };
const ADMIN_ORDER_COLUMNS = `o.id, o.user_id, u.name AS customer, u.email AS customer_email, o.status,
  o.total_cents, o.shipping_name, o.address, o.city, o.postal_code, o.payment_ref, o.created_at`;

router.get('/orders', (req, res) => {
  const status = req.query.status;
  if (status && !STATUSES.includes(status)) throw new HttpError(400, 'Unknown status');
  const orders = status
    ? db.prepare(`SELECT ${ADMIN_ORDER_COLUMNS} FROM orders o JOIN users u ON u.id = o.user_id
                   WHERE o.status = ? ORDER BY o.created_at DESC, o.id DESC`).all(status)
    : db.prepare(`SELECT ${ADMIN_ORDER_COLUMNS} FROM orders o JOIN users u ON u.id = o.user_id
                   ORDER BY o.created_at DESC, o.id DESC`).all();
  res.json({ orders: attachItems(orders) });
});

router.put('/orders/:id/status', (req, res) => {
  const id = idParam(req.params.id);
  const order = db.prepare('SELECT id, status FROM orders WHERE id = ?').get(id);
  if (!order) throw new HttpError(404, 'Order not found');
  const wanted = req.body.status;
  // Orders only move forward: paid -> shipped -> delivered.
  if (NEXT[order.status] !== wanted) {
    throw new HttpError(409, NEXT[order.status]
      ? `A ${order.status} order can only be moved to ${NEXT[order.status]}`
      : `A ${order.status} order cannot be changed`);
  }
  db.prepare('UPDATE orders SET status = ? WHERE id = ?').run(wanted, id);
  const updated = db.prepare(
    `SELECT ${ADMIN_ORDER_COLUMNS} FROM orders o JOIN users u ON u.id = o.user_id WHERE o.id = ?`).get(id);
  res.json({ order: attachItems([updated])[0] });
});

export default router;

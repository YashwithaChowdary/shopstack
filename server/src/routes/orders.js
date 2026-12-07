import { Router } from 'express';
import crypto from 'node:crypto';
import { db, attachItems } from '../db.js';
import { HttpError, str, int, idParam } from '../http.js';
import { requireAuth } from '../auth.js';

const router = Router();
router.use(requireAuth);

const ORDER_COLUMNS = `id, user_id, status, total_cents, shipping_name, address, city,
  postal_code, payment_ref, created_at`;

// Stand-in for a payment provider. No card details exist anywhere in this
// project; the only input is a flag that makes the payment fail on request.
function demoPayment(totalCents, simulateFailure) {
  if (simulateFailure) return { ok: false };
  return { ok: true, ref: 'DEMO-' + crypto.randomBytes(5).toString('hex').toUpperCase(), totalCents };
}

// Everything from the stock check to the stock update happens in one
// transaction. Any throw inside it rolls the whole checkout back.
const checkout = db.transaction((user, lines, shipping, simulateFailure) => {
  const getProduct = db.prepare('SELECT * FROM products WHERE id = ?');
  let total = 0;
  const priced = [];

  for (const { productId, quantity } of lines) {
    const product = getProduct.get(productId);
    if (!product || !product.active) {
      throw new HttpError(409, product
        ? `${product.name} is no longer available` : 'A product in your cart no longer exists');
    }
    if (product.stock < quantity) {
      throw new HttpError(409, product.stock === 0
        ? `${product.name} is out of stock`
        : `Only ${product.stock} left of ${product.name}`);
    }
    // The price comes from the database row. Nothing the browser sent is used.
    total += product.price_cents * quantity;
    priced.push({ product, quantity });
  }

  const payment = demoPayment(total, simulateFailure);
  if (!payment.ok) throw new HttpError(402, 'Payment was declined (demo). Nothing was charged.');

  const orderId = db.prepare(
    `INSERT INTO orders (user_id, status, total_cents, shipping_name, address, city, postal_code, payment_ref)
     VALUES (?, 'paid', ?, ?, ?, ?, ?, ?)`)
    .run(user.id, total, shipping.name, shipping.address, shipping.city,
      shipping.postalCode, payment.ref).lastInsertRowid;

  const addItem = db.prepare(
    `INSERT INTO order_items (order_id, product_id, name, price_cents, quantity) VALUES (?, ?, ?, ?, ?)`);
  const takeStock = db.prepare('UPDATE products SET stock = stock - ? WHERE id = ?');
  for (const { product, quantity } of priced) {
    addItem.run(orderId, product.id, product.name, product.price_cents, quantity);
    takeStock.run(quantity, product.id);
  }
  return orderId;
});

router.post('/', (req, res) => {
  const { items, shipping, payment } = req.body;
  if (!Array.isArray(items) || items.length === 0) throw new HttpError(400, 'Your cart is empty');
  if (items.length > 50) throw new HttpError(400, 'Too many different products in one order');

  // Merge repeated products first, so the 1-20 limit cannot be dodged by
  // listing the same product twice.
  const merged = new Map();
  for (const item of items) {
    if (!item || typeof item !== 'object') throw new HttpError(400, 'Invalid cart item');
    const productId = int(item.productId, 'Product', { min: 1 });
    const quantity = int(item.quantity, 'Quantity', { min: 1, max: 20 });
    merged.set(productId, (merged.get(productId) || 0) + quantity);
  }
  const lines = [...merged].map(([productId, quantity]) => {
    if (quantity > 20) throw new HttpError(400, 'Quantity must be between 1 and 20');
    return { productId, quantity };
  });

  if (!shipping || typeof shipping !== 'object') throw new HttpError(400, 'Shipping details are required');
  const ship = {
    name: str(shipping.name, 'Full name', { min: 2, max: 100 }),
    address: str(shipping.address, 'Address', { min: 5, max: 200 }),
    city: str(shipping.city, 'City', { min: 2, max: 100 }),
    postalCode: str(shipping.postalCode, 'Postal code', { min: 3, max: 12 }),
  };
  if (!payment || payment.method !== 'demo') throw new HttpError(400, 'Only the demo payment method is available');

  const orderId = checkout(req.user, lines, ship, payment.simulateFailure === true);
  const order = db.prepare(`SELECT ${ORDER_COLUMNS} FROM orders WHERE id = ?`).get(orderId);
  res.status(201).json({ order: attachItems([order])[0] });
});

router.get('/', (req, res) => {
  const orders = db.prepare(
    `SELECT ${ORDER_COLUMNS} FROM orders WHERE user_id = ? ORDER BY created_at DESC, id DESC`)
    .all(req.user.id);
  res.json({ orders: attachItems(orders) });
});

router.get('/:id', (req, res) => {
  const order = db.prepare(`SELECT ${ORDER_COLUMNS} FROM orders WHERE id = ?`).get(idParam(req.params.id));
  // Same 404 for "does not exist" and "not yours", so order numbers cannot be probed.
  if (!order || (order.user_id !== req.user.id && req.user.role !== 'admin')) {
    throw new HttpError(404, 'Order not found');
  }
  res.json({ order: attachItems([order])[0] });
});

const cancel = db.transaction((orderId) => {
  db.prepare(`UPDATE orders SET status = 'cancelled' WHERE id = ?`).run(orderId);
  const giveBack = db.prepare('UPDATE products SET stock = stock + ? WHERE id = ?');
  for (const item of db.prepare('SELECT product_id, quantity FROM order_items WHERE order_id = ?').all(orderId)) {
    giveBack.run(item.quantity, item.product_id);
  }
});

router.post('/:id/cancel', (req, res) => {
  const order = db.prepare(`SELECT ${ORDER_COLUMNS} FROM orders WHERE id = ?`).get(idParam(req.params.id));
  if (!order || order.user_id !== req.user.id) throw new HttpError(404, 'Order not found');
  if (order.status !== 'paid') {
    throw new HttpError(409, `This order is already ${order.status} and can no longer be cancelled`);
  }
  cancel(order.id);
  const updated = db.prepare(`SELECT ${ORDER_COLUMNS} FROM orders WHERE id = ?`).get(order.id);
  res.json({ order: attachItems([updated])[0] });
});

export default router;

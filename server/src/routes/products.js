import { Router } from 'express';
import { db } from '../db.js';
import { HttpError, str, int, queryInt } from '../http.js';
import { requireAuth, userFromRequest } from '../auth.js';

const router = Router();

// The sort value picks one of these fixed strings; user text never reaches the SQL.
const SORTS = {
  newest: 'p.created_at DESC, p.id DESC',
  price_asc: 'p.price_cents ASC, p.id ASC',
  price_desc: 'p.price_cents DESC, p.id ASC',
  rating: 'rating DESC, review_count DESC, p.id ASC',
};

const LIST_COLUMNS = `
  p.id, p.name, p.slug, p.description, p.price_cents, p.stock, p.image,
  c.name AS category, c.slug AS category_slug,
  COALESCE(r.rating, 0) AS rating, COALESCE(r.review_count, 0) AS review_count`;

const RATING_JOIN = `
  JOIN categories c ON c.id = p.category_id
  LEFT JOIN (SELECT product_id, ROUND(AVG(rating), 1) AS rating, COUNT(*) AS review_count
               FROM reviews GROUP BY product_id) r ON r.product_id = p.id`;

router.get('/', (req, res) => {
  const where = ['p.active = 1'];
  const params = [];

  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
  if (q) {
    const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
    where.push(`(p.name LIKE ? ESCAPE '\\' OR p.description LIKE ? ESCAPE '\\')`);
    params.push(like, like);
  }
  if (typeof req.query.category === 'string' && req.query.category) {
    where.push('c.slug = ?');
    params.push(req.query.category);
  }

  const order = SORTS[req.query.sort] || SORTS.newest;
  const limit = queryInt(req.query.limit, 12, { min: 1, max: 48 });
  const page = queryInt(req.query.page, 1, { min: 1, max: 100000 });
  const clause = where.join(' AND ');

  const { total } = db.prepare(
    `SELECT COUNT(*) AS total FROM products p JOIN categories c ON c.id = p.category_id
      WHERE ${clause}`).get(...params);
  const items = db.prepare(
    `SELECT ${LIST_COLUMNS} FROM products p ${RATING_JOIN}
      WHERE ${clause} ORDER BY ${order} LIMIT ? OFFSET ?`)
    .all(...params, limit, (page - 1) * limit);

  res.json({ items, total, page, pages: Math.max(1, Math.ceil(total / limit)) });
});

router.get('/categories', (_req, res) => {
  res.json({
    categories: db.prepare(
      `SELECT c.id, c.name, c.slug,
              (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id AND p.active = 1) AS product_count
         FROM categories c ORDER BY c.name`).all(),
  });
});

function findActive(slug) {
  const product = db.prepare(
    `SELECT ${LIST_COLUMNS} FROM products p ${RATING_JOIN} WHERE p.slug = ? AND p.active = 1`)
    .get(slug);
  if (!product) throw new HttpError(404, 'Product not found');
  return product;
}

router.get('/:slug', (req, res) => {
  const product = findActive(req.params.slug);
  const reviews = db.prepare(
    `SELECT r.id, r.user_id, u.name AS reviewer, r.rating, r.comment, r.created_at
       FROM reviews r JOIN users u ON u.id = r.user_id
      WHERE r.product_id = ? ORDER BY r.created_at DESC, r.id DESC`).all(product.id);
  // Public route, but a logged-in buyer is told they may leave a review.
  const user = userFromRequest(req);
  const canReview = !!user && hasBought(user.id, product.id);
  res.json({ product, reviews, can_review: canReview });
});

function hasBought(userId, productId) {
  return !!db.prepare(
    `SELECT 1 FROM orders o JOIN order_items i ON i.order_id = o.id
      WHERE o.user_id = ? AND i.product_id = ? AND o.status != 'cancelled' LIMIT 1`)
    .get(userId, productId);
}

router.post('/:slug/reviews', requireAuth, (req, res) => {
  const product = findActive(req.params.slug);
  const rating = int(req.body.rating, 'Rating', { min: 1, max: 5 });
  const comment = req.body.comment == null ? ''
    : str(req.body.comment, 'Comment', { min: 0, max: 1000 });

  if (!hasBought(req.user.id, product.id)) throw new HttpError(403, 'Only customers who bought this product can review it');

  // A second review by the same person replaces the first.
  db.prepare(
    `INSERT INTO reviews (product_id, user_id, rating, comment) VALUES (?, ?, ?, ?)
     ON CONFLICT (product_id, user_id)
     DO UPDATE SET rating = excluded.rating, comment = excluded.comment,
                   created_at = datetime('now')`)
    .run(product.id, req.user.id, rating, comment);
  res.status(201).json({ ok: true });
});

export default router;

// API tests. Run with: npm test
// They use a throwaway database file, so the real shop data is never touched.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'shopstack-test-'));
process.env.DB_PATH = path.join(tmp, 'test.db');
process.env.JWT_SECRET = 'test-secret';
process.env.NODE_ENV = 'test';

// Imported after the environment is set, so the app opens the temp database.
const { createApp } = await import('../src/app.js');
const { db } = await import('../src/db.js');

const app = createApp();
const api = () => request(app);
const SHIPPING = { name: 'Test Buyer', address: '1 Test Street', city: 'Testville', postalCode: '12345' };
const PAY = { method: 'demo', simulateFailure: false };

let adminToken;
let demoToken;
let buyerToken;   // a fresh customer with no order history
let otherToken;   // a second customer, used to test privacy

const bearer = (token) => ({ Authorization: `Bearer ${token}` });
const stockOf = (id) => db.prepare('SELECT stock FROM products WHERE id = ?').get(id).stock;
const productBySlug = (slug) => db.prepare('SELECT * FROM products WHERE slug = ?').get(slug);
const orderCount = () => db.prepare('SELECT COUNT(*) AS n FROM orders').get().n;

async function register(name, email) {
  const res = await api().post('/api/auth/register').send({ name, email, password: 'Password123' });
  assert.equal(res.status, 201);
  return res.body.token;
}

function placeOrder(token, items, extra = {}) {
  return api().post('/api/orders').set(bearer(token))
    .send({ items, shipping: SHIPPING, payment: PAY, ...extra });
}

before(async () => {
  const admin = await api().post('/api/auth/login').send({ email: 'admin@shop.test', password: 'Admin123!' });
  assert.equal(admin.status, 200);
  adminToken = admin.body.token;
  const demo = await api().post('/api/auth/login').send({ email: 'demo@shop.test', password: 'Demo123!' });
  demoToken = demo.body.token;
  buyerToken = await register('Fresh Buyer', 'buyer@example.com');
  otherToken = await register('Other Person', 'other@example.com');
});

after(() => {
  db.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

// ---------------------------------------------------------------- auth
test('register returns a token and a user without the password hash', async () => {
  const res = await api().post('/api/auth/register')
    .send({ name: 'New Person', email: 'New@Example.com', password: 'Password123' });
  assert.equal(res.status, 201);
  assert.ok(res.body.token);
  assert.equal(res.body.user.email, 'new@example.com');
  assert.equal(res.body.user.role, 'customer');
  assert.equal(res.body.user.password_hash, undefined);
});

test('register cannot create an admin by sending a role', async () => {
  const res = await api().post('/api/auth/register')
    .send({ name: 'Sneaky', email: 'sneaky@example.com', password: 'Password123', role: 'admin' });
  assert.equal(res.status, 201);
  assert.equal(res.body.user.role, 'customer');
});

test('register rejects a duplicate email with 409', async () => {
  const res = await api().post('/api/auth/register')
    .send({ name: 'Again', email: 'buyer@example.com', password: 'Password123' });
  assert.equal(res.status, 409);
  assert.ok(res.body.error);
});

test('register rejects a short password', async () => {
  const res = await api().post('/api/auth/register')
    .send({ name: 'Shorty', email: 'short@example.com', password: 'abc' });
  assert.equal(res.status, 400);
});

test('login works, and wrong email and wrong password give the same message', async () => {
  const wrongPassword = await api().post('/api/auth/login')
    .send({ email: 'demo@shop.test', password: 'not-the-password' });
  const wrongEmail = await api().post('/api/auth/login')
    .send({ email: 'nobody@shop.test', password: 'Demo123!' });
  assert.equal(wrongPassword.status, 401);
  assert.equal(wrongEmail.status, 401);
  assert.equal(wrongPassword.body.error, wrongEmail.body.error);
});

test('/me needs a token', async () => {
  assert.equal((await api().get('/api/auth/me')).status, 401);
  assert.equal((await api().get('/api/auth/me').set(bearer('garbage'))).status, 401);
  const ok = await api().get('/api/auth/me').set(bearer(demoToken));
  assert.equal(ok.status, 200);
  assert.equal(ok.body.user.email, 'demo@shop.test');
});

test('login is rate limited after 10 attempts', async () => {
  const limited = request(createApp());   // its own limiter, so other tests are unaffected
  for (let i = 0; i < 10; i++) {
    const res = await limited.post('/api/auth/login').send({ email: 'x@y.zz', password: 'wrong' });
    assert.equal(res.status, 401);
  }
  const blocked = await limited.post('/api/auth/login').send({ email: 'x@y.zz', password: 'wrong' });
  assert.equal(blocked.status, 429);
});

// ---------------------------------------------------------------- products
test('product list hides inactive products and reports totals', async () => {
  const res = await api().get('/api/products?limit=48');
  assert.equal(res.status, 200);
  assert.equal(res.body.total, 23);                       // 24 seeded, 1 inactive
  assert.ok(!res.body.items.some((p) => p.slug === 'retro-film-camera-strap'));
  assert.equal((await api().get('/api/products/retro-film-camera-strap')).status, 404);
});

test('search looks in the name and the description', async () => {
  const byName = await api().get('/api/products?q=headphones');
  assert.ok(byName.body.items.some((p) => p.slug === 'aurora-wireless-headphones'));
  const byDescription = await api().get('/api/products?q=induction');
  assert.deepEqual(byDescription.body.items.map((p) => p.slug), ['cast-iron-skillet-26-cm']);
  const nothing = await api().get('/api/products?q=zzzznotathing');
  assert.equal(nothing.body.total, 0);
});

test('a search containing SQL does nothing special', async () => {
  const res = await api().get(`/api/products?q=${encodeURIComponent("' OR 1=1 --")}`);
  assert.equal(res.status, 200);
  assert.equal(res.body.total, 0);
});

test('category filter returns only that category', async () => {
  const res = await api().get('/api/products?category=kitchen&limit=48');
  assert.equal(res.body.total, 5);
  assert.ok(res.body.items.every((p) => p.category_slug === 'kitchen'));
});

test('sorting by price works in both directions', async () => {
  const asc = (await api().get('/api/products?sort=price_asc&limit=48')).body.items.map((p) => p.price_cents);
  const desc = (await api().get('/api/products?sort=price_desc&limit=48')).body.items.map((p) => p.price_cents);
  assert.deepEqual(asc, [...asc].sort((a, b) => a - b));
  assert.deepEqual(desc, [...desc].sort((a, b) => b - a));
});

test('sorting by rating puts the best rated first', async () => {
  const items = (await api().get('/api/products?sort=rating&limit=48')).body.items;
  assert.equal(items[0].rating, 5);
  const ratings = items.map((p) => p.rating);
  assert.deepEqual(ratings, [...ratings].sort((a, b) => b - a));
});

test('pagination splits the list without repeats', async () => {
  const p1 = (await api().get('/api/products?limit=10&page=1&sort=price_asc')).body;
  const p3 = (await api().get('/api/products?limit=10&page=3&sort=price_asc')).body;
  assert.equal(p1.pages, 3);
  assert.equal(p1.items.length, 10);
  assert.equal(p3.items.length, 3);
  const ids = new Set([...p1.items, ...p3.items].map((p) => p.id));
  assert.equal(ids.size, 13);
});

test('product page includes its reviews', async () => {
  const res = await api().get('/api/products/aurora-wireless-headphones');
  assert.equal(res.status, 200);
  assert.equal(res.body.product.review_count, 1);
  assert.equal(res.body.reviews[0].reviewer, 'Demo Customer');
});

// ---------------------------------------------------------------- checkout
test('checkout reduces stock and ignores any price sent by the browser', async () => {
  const mouse = productBySlug('glide-wireless-mouse');
  const before = mouse.stock;
  const res = await placeOrder(buyerToken, [{ productId: mouse.id, quantity: 2, price_cents: 1 }],
    { total_cents: 2 });
  assert.equal(res.status, 201);
  assert.equal(res.body.order.status, 'paid');
  assert.equal(res.body.order.total_cents, mouse.price_cents * 2);
  assert.equal(res.body.order.items[0].price_cents, mouse.price_cents);
  assert.match(res.body.order.payment_ref, /^DEMO-/);
  assert.equal(stockOf(mouse.id), before - 2);
});

test('checkout needs a login', async () => {
  const res = await api().post('/api/orders').send({ items: [{ productId: 1, quantity: 1 }], shipping: SHIPPING, payment: PAY });
  assert.equal(res.status, 401);
});

test('checkout rejects an empty cart and quantities outside 1 to 20', async () => {
  assert.equal((await placeOrder(buyerToken, [])).status, 400);
  assert.equal((await placeOrder(buyerToken, [{ productId: 9, quantity: 0 }])).status, 400);
  assert.equal((await placeOrder(buyerToken, [{ productId: 9, quantity: 21 }])).status, 400);
  assert.equal((await placeOrder(buyerToken, [{ productId: 9, quantity: 1.5 }])).status, 400);
  // the same product listed twice cannot be used to get past the limit
  assert.equal((await placeOrder(buyerToken,
    [{ productId: 23, quantity: 15 }, { productId: 23, quantity: 15 }])).status, 400);
});

test('checkout rejects missing shipping details', async () => {
  const res = await api().post('/api/orders').set(bearer(buyerToken))
    .send({ items: [{ productId: 9, quantity: 1 }], shipping: { name: 'A' }, payment: PAY });
  assert.equal(res.status, 400);
});

test('checkout fails with 409 when stock is too low and saves nothing', async () => {
  const mat = productBySlug('felt-desk-mat');            // seeded with stock 2
  const cable = productBySlug('braided-usb-c-cable-2-m');
  const cableBefore = cable.stock;
  const ordersBefore = orderCount();
  // The in-stock cable comes first, so a partial save would be visible.
  const res = await placeOrder(buyerToken, [
    { productId: cable.id, quantity: 1 }, { productId: mat.id, quantity: 3 }]);
  assert.equal(res.status, 409);
  assert.match(res.body.error, /Only 2 left of Felt Desk Mat/);
  assert.equal(orderCount(), ordersBefore);
  assert.equal(stockOf(cable.id), cableBefore);
  assert.equal(stockOf(mat.id), 2);
});

test('checkout rejects an inactive product', async () => {
  const strap = productBySlug('retro-film-camera-strap');
  const res = await placeOrder(buyerToken, [{ productId: strap.id, quantity: 1 }]);
  assert.equal(res.status, 409);
});

test('a simulated payment failure returns 402 and saves nothing', async () => {
  const lamp = productBySlug('beam-led-desk-lamp');
  const before = lamp.stock;
  const ordersBefore = orderCount();
  const res = await api().post('/api/orders').set(bearer(buyerToken)).send({
    items: [{ productId: lamp.id, quantity: 1 }], shipping: SHIPPING,
    payment: { method: 'demo', simulateFailure: true } });
  assert.equal(res.status, 402);
  assert.equal(orderCount(), ordersBefore);
  assert.equal(stockOf(lamp.id), before);
});

// ---------------------------------------------------------------- orders
test('a user sees their own orders and cannot read someone else\'s', async () => {
  const scale = productBySlug('precision-kitchen-scale');
  const created = await placeOrder(buyerToken, [{ productId: scale.id, quantity: 1 }]);
  const id = created.body.order.id;

  const mine = await api().get('/api/orders').set(bearer(buyerToken));
  assert.ok(mine.body.orders.some((o) => o.id === id));
  assert.ok(mine.body.orders.every((o) => o.items.length > 0));

  assert.equal((await api().get(`/api/orders/${id}`).set(bearer(buyerToken))).status, 200);
  assert.equal((await api().get(`/api/orders/${id}`).set(bearer(otherToken))).status, 404);
  assert.equal((await api().get(`/api/orders/${id}`).set(bearer(adminToken))).status, 200);
  const theirs = await api().get('/api/orders').set(bearer(otherToken));
  assert.ok(!theirs.body.orders.some((o) => o.id === id));
  // and they cannot cancel it either
  assert.equal((await api().post(`/api/orders/${id}/cancel`).set(bearer(otherToken))).status, 404);
});

test('cancelling a paid order restores the stock', async () => {
  const bottle = productBySlug('summit-insulated-bottle');
  const before = bottle.stock;
  const created = await placeOrder(buyerToken, [{ productId: bottle.id, quantity: 3 }]);
  assert.equal(stockOf(bottle.id), before - 3);
  const res = await api().post(`/api/orders/${created.body.order.id}/cancel`).set(bearer(buyerToken));
  assert.equal(res.status, 200);
  assert.equal(res.body.order.status, 'cancelled');
  assert.equal(stockOf(bottle.id), before);
  // cancelling twice must not give the stock back twice
  const again = await api().post(`/api/orders/${created.body.order.id}/cancel`).set(bearer(buyerToken));
  assert.equal(again.status, 409);
  assert.equal(stockOf(bottle.id), before);
});

test('a shipped order cannot be cancelled', async () => {
  const wallet = productBySlug('leather-card-wallet');
  const created = await placeOrder(buyerToken, [{ productId: wallet.id, quantity: 1 }]);
  const id = created.body.order.id;
  const after = stockOf(wallet.id);
  const shipped = await api().put(`/api/admin/orders/${id}/status`).set(bearer(adminToken)).send({ status: 'shipped' });
  assert.equal(shipped.status, 200);
  const res = await api().post(`/api/orders/${id}/cancel`).set(bearer(buyerToken));
  assert.equal(res.status, 409);
  assert.equal(stockOf(wallet.id), after);
});

// ---------------------------------------------------------------- reviews
test('a review is refused before buying and accepted after', async () => {
  const slug = 'packable-rain-jacket';
  const jacket = productBySlug(slug);
  const reviewer = await register('Reviewer', 'reviewer@example.com');

  const early = await api().post(`/api/products/${slug}/reviews`).set(bearer(reviewer)).send({ rating: 5, comment: 'Great' });
  assert.equal(early.status, 403);
  assert.equal((await api().post(`/api/products/${slug}/reviews`).send({ rating: 5 })).status, 401);

  await placeOrder(reviewer, [{ productId: jacket.id, quantity: 1 }]);
  const page = await api().get(`/api/products/${slug}`).set(bearer(reviewer));
  assert.equal(page.body.can_review, true);

  assert.equal((await api().post(`/api/products/${slug}/reviews`).set(bearer(reviewer)).send({ rating: 9 })).status, 400);
  const ok = await api().post(`/api/products/${slug}/reviews`).set(bearer(reviewer)).send({ rating: 4, comment: 'Kept me dry' });
  assert.equal(ok.status, 201);

  // a second review replaces the first
  await api().post(`/api/products/${slug}/reviews`).set(bearer(reviewer)).send({ rating: 2, comment: 'Zip broke' });
  const after = await api().get(`/api/products/${slug}`);
  assert.equal(after.body.reviews.length, 1);
  assert.equal(after.body.reviews[0].rating, 2);
  assert.equal(after.body.product.rating, 2);
});

test('a cancelled order does not allow a review', async () => {
  const slug = 'ergo-mesh-office-chair';
  const chair = productBySlug(slug);
  const user = await register('Canceller', 'canceller@example.com');
  const created = await placeOrder(user, [{ productId: chair.id, quantity: 1 }]);
  await api().post(`/api/orders/${created.body.order.id}/cancel`).set(bearer(user));
  const res = await api().post(`/api/products/${slug}/reviews`).set(bearer(user)).send({ rating: 5 });
  assert.equal(res.status, 403);
});

// ---------------------------------------------------------------- admin
test('a customer gets 403 on every admin route, and a visitor gets 401', async () => {
  const routes = [
    ['get', '/api/admin/stats'],
    ['get', '/api/admin/products'],
    ['post', '/api/admin/products'],
    ['put', '/api/admin/products/1'],
    ['delete', '/api/admin/products/1'],
    ['get', '/api/admin/orders'],
    ['put', '/api/admin/orders/1/status'],
  ];
  for (const [method, url] of routes) {
    const asCustomer = await api()[method](url).set(bearer(demoToken)).send({});
    assert.equal(asCustomer.status, 403, `${method} ${url} as customer`);
    const asVisitor = await api()[method](url).send({});
    assert.equal(asVisitor.status, 401, `${method} ${url} as visitor`);
  }
  // the product the customer tried to delete is still active
  assert.equal(db.prepare('SELECT active FROM products WHERE id = 1').get().active, 1);
});

test('admin stats have the expected shape', async () => {
  const res = await api().get('/api/admin/stats').set(bearer(adminToken));
  assert.equal(res.status, 200);
  assert.ok(res.body.revenue_cents > 0);
  assert.ok(res.body.orders >= 5);
  assert.ok(res.body.customers >= 2);
  assert.equal(res.body.revenueByDay.length, 14);
  assert.ok(res.body.topProducts.length <= 5 && res.body.topProducts.length > 0);
  assert.ok(res.body.lowStock.every((p) => p.stock < 5));
  assert.ok(res.body.lowStock.some((p) => p.stock === 0));
});

test('admin can create, edit and deactivate a product', async () => {
  const category = db.prepare(`SELECT id FROM categories WHERE slug = 'kitchen'`).get().id;
  const body = { name: 'Bamboo Cutting Board', description: 'End-grain board.', price_cents: 2700, stock: 12, category_id: category };

  const created = await api().post('/api/admin/products').set(bearer(adminToken)).send(body);
  assert.equal(created.status, 201);
  assert.equal(created.body.product.slug, 'bamboo-cutting-board');
  const id = created.body.product.id;
  assert.equal((await api().get('/api/products/bamboo-cutting-board')).status, 200);
  assert.equal((await api().get(created.body.product.image)).status, 200);

  // a second product with the same name gets its own slug
  const twin = await api().post('/api/admin/products').set(bearer(adminToken)).send(body);
  assert.equal(twin.body.product.slug, 'bamboo-cutting-board-2');

  const edited = await api().put(`/api/admin/products/${id}`).set(bearer(adminToken)).send({ ...body, price_cents: 3100, stock: 5 });
  assert.equal(edited.status, 200);
  assert.equal(edited.body.product.price_cents, 3100);

  const removed = await api().delete(`/api/admin/products/${id}`).set(bearer(adminToken));
  assert.equal(removed.status, 200);
  assert.equal(removed.body.product.active, 0);
  assert.equal((await api().get('/api/products/bamboo-cutting-board')).status, 404);
  const all = await api().get('/api/admin/products').set(bearer(adminToken));
  assert.ok(all.body.products.some((p) => p.id === id && p.active === 0));   // still listed for admins
});

test('admin product input is validated', async () => {
  const send = (body) => api().post('/api/admin/products').set(bearer(adminToken)).send(body);
  const good = { name: 'Valid Name', price_cents: 100, stock: 1, category_id: 1 };
  assert.equal((await send({ ...good, name: '' })).status, 400);
  assert.equal((await send({ ...good, price_cents: -1 })).status, 400);
  assert.equal((await send({ ...good, price_cents: '100' })).status, 400);
  assert.equal((await send({ ...good, stock: -5 })).status, 400);
  assert.equal((await send({ ...good, category_id: 9999 })).status, 400);
});

test('an old order keeps its price after the product price changes', async () => {
  const mugs = productBySlug('stoneware-mug-set-of-4');
  const created = await placeOrder(buyerToken, [{ productId: mugs.id, quantity: 1 }]);
  await api().put(`/api/admin/products/${mugs.id}`).set(bearer(adminToken)).send({
    name: mugs.name, description: mugs.description, price_cents: 9999, stock: mugs.stock, category_id: mugs.category_id });
  const order = await api().get(`/api/orders/${created.body.order.id}`).set(bearer(buyerToken));
  assert.equal(order.body.order.items[0].price_cents, mugs.price_cents);
  assert.equal(order.body.order.total_cents, mugs.price_cents);
});

test('admin moves an order paid -> shipped -> delivered, and never backwards', async () => {
  const cable = productBySlug('braided-usb-c-cable-2-m');
  const created = await placeOrder(buyerToken, [{ productId: cable.id, quantity: 1 }]);
  const url = `/api/admin/orders/${created.body.order.id}/status`;
  const move = (status) => api().put(url).set(bearer(adminToken)).send({ status });

  assert.equal((await move('delivered')).status, 409);      // cannot skip shipped
  assert.equal((await move('shipped')).status, 200);
  assert.equal((await move('paid')).status, 409);           // not backwards
  assert.equal((await move('delivered')).status, 200);
  assert.equal((await move('shipped')).status, 409);        // finished
  assert.equal((await move('cancelled')).status, 409);

  const filtered = await api().get('/api/admin/orders?status=delivered').set(bearer(adminToken));
  assert.ok(filtered.body.orders.every((o) => o.status === 'delivered'));
  assert.ok(filtered.body.orders.some((o) => o.id === created.body.order.id));
});

// ---------------------------------------------------------------- general
test('errors are JSON with an error message', async () => {
  const missing = await api().get('/api/nothing-here');
  assert.equal(missing.status, 404);
  assert.ok(missing.body.error);
  const badJson = await api().post('/api/auth/login').set('Content-Type', 'application/json').send('{not json');
  assert.equal(badJson.status, 400);
  assert.ok(badJson.body.error);
  const huge = await api().post('/api/auth/register').send({ name: 'x'.repeat(200 * 1024), email: 'a@b.cc', password: 'Password123' });
  assert.equal(huge.status, 413);
});

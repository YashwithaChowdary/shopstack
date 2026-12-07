// Sample data. Runs automatically when the database has no products;
// "npm run seed" wipes everything and reseeds.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { db, IMAGES_DIR } from './db.js';
import { hashPassword } from './auth.js';
import { slugify } from './http.js';

const CATEGORIES = ['Audio', 'Home Office', 'Kitchen', 'Outdoors', 'Accessories'];

// [name, category, price in cents, stock, description, active]
// On purpose: 2 products with stock 0, 3 with stock below 5, 1 inactive.
const PRODUCTS = [
  ['Aurora Wireless Headphones', 'Audio', 12900, 18, 'Over-ear headphones with active noise cancelling, 30 hours of battery life and a fold-flat case.'],
  ['Pebble Bluetooth Speaker', 'Audio', 4900, 32, 'Pocket-sized waterproof speaker with a carabiner loop and 12 hours of playtime.'],
  ['Studio USB Microphone', 'Audio', 8900, 3, 'Cardioid condenser microphone with a mute button, headphone monitoring and a desk stand.'],
  ['Drift True Wireless Earbuds', 'Audio', 6900, 0, 'Lightweight earbuds with a charging case, touch controls and three sizes of ear tips.'],
  ['Vinyl Starter Turntable', 'Audio', 15900, 7, 'Belt-driven turntable with a built-in preamp, so it plugs straight into any speaker.'],
  ['Oak Monitor Stand', 'Home Office', 5900, 14, 'Solid oak riser that lifts a screen 10 cm and leaves room underneath for a keyboard.'],
  ['Ergo Mesh Office Chair', 'Home Office', 24900, 6, 'Adjustable lumbar support, breathable mesh back and armrests that move in three directions.'],
  ['Slate Mechanical Keyboard', 'Home Office', 9900, 21, 'Compact 75% layout with hot-swappable switches and a detachable USB-C cable.'],
  ['Glide Wireless Mouse', 'Home Office', 3900, 40, 'Silent-click mouse with a 70-day battery and a receiver that stores inside the body.'],
  ['Felt Desk Mat', 'Home Office', 2900, 2, 'Wool-blend felt mat, 90 by 40 cm, with a non-slip cork base.'],
  ['Beam LED Desk Lamp', 'Home Office', 4500, 16, 'Dimmable lamp with five colour temperatures and a USB charging port in the base.'],
  ['Pour-Over Coffee Set', 'Kitchen', 4200, 11, 'Glass dripper, carafe and reusable steel filter for two to four cups.'],
  ['Cast Iron Skillet 26 cm', 'Kitchen', 3800, 25, 'Pre-seasoned skillet that works on induction, gas and in the oven.'],
  ['Precision Kitchen Scale', 'Kitchen', 2400, 30, 'Measures to the gram up to 5 kg, with a tare button and a wipe-clean glass top.'],
  ['Ceramic Chef Knife', 'Kitchen', 5400, 0, 'A 20 cm blade that keeps its edge, with a protective sheath for the drawer.'],
  ['Stoneware Mug Set of 4', 'Kitchen', 3200, 19, 'Hand-glazed 350 ml mugs, safe for the dishwasher and the microwave.'],
  ['Trailhead 28L Backpack', 'Outdoors', 8900, 9, 'Day pack with a padded laptop sleeve, a rain cover and a ventilated back panel.'],
  ['Summit Insulated Bottle', 'Outdoors', 2800, 45, 'Steel bottle, 750 ml, that keeps drinks cold for 24 hours or hot for 12.'],
  ['Ember Camping Lantern', 'Outdoors', 3500, 4, 'Rechargeable lantern with three brightness levels that doubles as a power bank.'],
  ['Packable Rain Jacket', 'Outdoors', 7900, 13, 'Waterproof shell that folds into its own pocket and weighs under 300 g.'],
  ['Leather Card Wallet', 'Accessories', 3400, 27, 'Slim full-grain leather wallet that holds six cards and folded notes.'],
  ['Canvas Laptop Sleeve 14"', 'Accessories', 2900, 22, 'Waxed canvas sleeve with a soft lining and a front pocket for a charger.'],
  ['Braided USB-C Cable 2 m', 'Accessories', 1500, 60, 'Nylon-braided cable rated for 100 W charging and fast data transfer.'],
  ['Retro Film Camera Strap', 'Accessories', 2200, 8, 'Woven cotton strap with leather ends. Discontinued, kept for order history.', 0],
];

function hue(text) {
  return crypto.createHash('md5').update(text).digest().readUInt16BE(0) % 360;
}

function wrap(name, width = 16) {
  const lines = [''];
  for (const word of name.split(' ')) {
    const last = lines[lines.length - 1];
    if (last && (last + ' ' + word).length > width) lines.push(word);
    else lines[lines.length - 1] = last ? `${last} ${word}` : word;
  }
  return lines.slice(0, 4);
}

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

// One generated picture per product, so the shop needs no internet images.
export function writeProductImage(slug, name) {
  const h = hue(slug);
  const lines = wrap(name);
  const startY = 210 - (lines.length - 1) * 21;
  const text = lines.map((line, i) =>
    `<text x="200" y="${startY + i * 42}" text-anchor="middle">${esc(line)}</text>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" role="img" aria-label="${esc(name)}">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
<stop offset="0" stop-color="hsl(${h},62%,46%)"/><stop offset="1" stop-color="hsl(${(h + 48) % 360},58%,30%)"/>
</linearGradient></defs>
<rect width="400" height="400" fill="url(#g)"/>
<circle cx="330" cy="70" r="110" fill="#ffffff" fill-opacity="0.10"/>
<circle cx="60" cy="350" r="140" fill="#000000" fill-opacity="0.10"/>
<g font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="32" font-weight="600" fill="#ffffff">${text}</g>
</svg>`;
  fs.mkdirSync(IMAGES_DIR, { recursive: true });
  fs.writeFileSync(path.join(IMAGES_DIR, `${slug}.svg`), svg);
  return `/images/${slug}.svg`;
}

function daysAgo(n, hour = 12) {
  const d = new Date(Date.now() - n * 86400000);
  d.setUTCHours(hour, 15, 0, 0);
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

export function seed({ wipe = false } = {}) {
  const run = db.transaction(() => {
    if (wipe) {
      for (const t of ['order_items', 'orders', 'reviews', 'products', 'categories', 'users']) {
        db.exec(`DELETE FROM ${t}`);
      }
      // Restart ids from 1. The table only exists once an id has been handed out.
      if (db.prepare(`SELECT 1 FROM sqlite_master WHERE name = 'sqlite_sequence'`).get()) {
        db.exec('DELETE FROM sqlite_sequence');
      }
    }

    const addUser = db.prepare(
      'INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)');
    addUser.run('Shop Admin', 'admin@shop.test', hashPassword('Admin123!'), 'admin');
    const demo = addUser.run('Demo Customer', 'demo@shop.test', hashPassword('Demo123!'), 'customer').lastInsertRowid;
    const maya = addUser.run('Maya Lindqvist', 'maya@shop.test', hashPassword('Maya12345!'), 'customer').lastInsertRowid;

    const catId = {};
    const addCat = db.prepare('INSERT INTO categories (name, slug) VALUES (?, ?)');
    for (const name of CATEGORIES) catId[name] = addCat.run(name, slugify(name)).lastInsertRowid;

    const addProduct = db.prepare(
      `INSERT INTO products (name, slug, description, price_cents, stock, category_id, image, active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const product = {};
    PRODUCTS.forEach(([name, cat, price, stock, description, active = 1], i) => {
      const slug = slugify(name);
      const image = writeProductImage(slug, name);
      const id = addProduct.run(name, slug, description, price, stock, catId[cat], image,
        active, daysAgo(40 - i)).lastInsertRowid;
      product[name] = { id, name, price };
    });

    // Six past orders across the last 14 days, so the dashboard has something to show.
    const addOrder = db.prepare(
      `INSERT INTO orders (user_id, status, total_cents, shipping_name, address, city, postal_code, payment_ref, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const addItem = db.prepare(
      `INSERT INTO order_items (order_id, product_id, name, price_cents, quantity) VALUES (?, ?, ?, ?, ?)`);
    const past = [
      [demo, 'delivered', 13, [['Aurora Wireless Headphones', 1], ['Braided USB-C Cable 2 m', 2]]],
      [maya, 'delivered', 11, [['Cast Iron Skillet 26 cm', 1], ['Stoneware Mug Set of 4', 1]]],
      [demo, 'delivered', 8, [['Slate Mechanical Keyboard', 1], ['Felt Desk Mat', 1]]],
      [maya, 'shipped', 5, [['Trailhead 28L Backpack', 1], ['Summit Insulated Bottle', 2]]],
      [demo, 'cancelled', 3, [['Vinyl Starter Turntable', 1]]],
      [demo, 'paid', 1, [['Pour-Over Coffee Set', 1], ['Summit Insulated Bottle', 1]]],
    ];
    for (const [user, status, ago, items] of past) {
      const total = items.reduce((sum, [n, q]) => sum + product[n].price * q, 0);
      const who = user === demo ? ['Demo Customer', '12 Harbour Street', 'Karlskrona', '371 30']
        : ['Maya Lindqvist', '4 Birch Lane', 'Lund', '222 21'];
      const orderId = addOrder.run(user, status, total, ...who,
        'DEMO-' + crypto.randomBytes(5).toString('hex').toUpperCase(), daysAgo(ago)).lastInsertRowid;
      for (const [n, q] of items) addItem.run(orderId, product[n].id, n, product[n].price, q);
    }

    const addReview = db.prepare(
      `INSERT INTO reviews (product_id, user_id, rating, comment, created_at) VALUES (?, ?, ?, ?, ?)`);
    const reviews = [
      ['Aurora Wireless Headphones', demo, 5, 'Blocks out the whole train carriage. Battery easily lasts the week.', 10],
      ['Slate Mechanical Keyboard', demo, 4, 'Great typing feel. A little loud for a shared office.', 6],
      ['Felt Desk Mat', demo, 5, 'Makes the desk look finished and the mouse glides well on it.', 6],
      ['Cast Iron Skillet 26 cm', maya, 5, 'Heats evenly and already non-stick after a few uses.', 9],
      ['Stoneware Mug Set of 4', maya, 4, 'Lovely glaze. Slightly smaller than I expected.', 9],
      ['Trailhead 28L Backpack', maya, 4, 'Comfortable on a full day hike, and the rain cover works.', 2],
      ['Braided USB-C Cable 2 m', demo, 3, 'Does the job. The braid is stiffer than I would like.', 10],
    ];
    for (const [n, user, rating, comment, ago] of reviews) {
      addReview.run(product[n].id, user, rating, comment, daysAgo(ago, 18));
    }
  });
  run();
}

export function seedIfEmpty() {
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM products').get();
  if (n === 0) seed();
}

// "node src/seed.js" (npm run seed): wipe and start again.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  seed({ wipe: true });
  console.log('Database wiped and reseeded: 3 users, 5 categories, 24 products, 6 orders.');
}

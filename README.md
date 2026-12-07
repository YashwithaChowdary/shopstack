# ShopStack

A complete small online store: a React frontend, a Node.js (Express) API and a
SQLite database. Customers browse, search, add to a cart, check out and review
what they bought. Administrators see a sales dashboard, manage products and
move orders from paid to shipped to delivered.

It is a demo. Payment is simulated, no card details are collected anywhere,
and all products, users and orders are sample data.

## Run it

Install [Node.js 22 LTS](https://nodejs.org) first. Then, in the project
folder, run these one at a time:

```
npm run setup
npm start
```

Open <http://localhost:4000>.

`npm run setup` installs both halves and builds the frontend (about a minute).
`npm start` starts one server that serves the website, the API and the product
images. The database and sample data are created on first start.

| Command | What it does |
|---|---|
| `npm run setup` | Install dependencies and build the frontend |
| `npm start` | Start the site on port 4000 |
| `npm test` | Run the 34 API tests against a temporary database |
| `npm run seed` | Wipe the database and load the sample data again |
| `npm run dev:server` | Development: API on port 4000, restarts on change |
| `npm run dev:client` | Development: frontend on port 5173 with hot reload |

For development, run `dev:server` and `dev:client` in two terminals and open
<http://localhost:5173>.

### Demo accounts

| Role | Email | Password |
|---|---|---|
| Customer | `demo@shop.test` | `Demo123!` |
| Admin | `admin@shop.test` | `Admin123!` |

The login page has a button that fills these in.

### Settings

All optional, set as environment variables.

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `4000` | Port the server listens on |
| `DB_PATH` | `server/data/shop.db` | Where the SQLite file lives |
| `JWT_SECRET` | generated on first start, saved in `server/data/jwt-secret.txt` | Signs login tokens |

## Architecture

```mermaid
flowchart TD
    subgraph Browser
        UI["React app (Vite, React Router)<br/>Shop · Product · Cart · Checkout<br/>Login · Register · My orders · Admin"]
        ST["AuthContext: user + token<br/>CartContext: items in localStorage"]
        AP["api.js: one fetch wrapper<br/>adds Authorization: Bearer"]
        UI --> ST --> AP
    end
    subgraph Server["Node.js + Express, port 4000"]
        MW["JSON body (100 kb limit) · request log<br/>login rate limit · requireAuth · requireAdmin · errors"]
        RT["/api/auth · /api/products<br/>/api/orders · /api/admin"]
        FS["Static files: built React app, /images"]
        MW --> RT
    end
    DB[("SQLite, one file<br/>users · categories · products<br/>reviews · orders · order_items")]
    AP -- "HTTPS, JSON" --> MW
    Browser -- "page, scripts, images" --> FS
    RT -- "SQL with parameters, transactions" --> DB
```

Three decisions shape the rest:

- **The browser is never trusted with money.** Checkout sends product ids and
  quantities only. The server reads the prices from its own database, inside
  one transaction that also checks stock, takes the demo payment, writes the
  order and reduces stock. If any step fails, nothing is saved.
- **Orders keep their own copy of name and price.** `order_items` stores both
  at purchase time, so an old order is still correct after a product is
  renamed, repriced or hidden.
- **Admin protection is on the server.** The admin pages are hidden from
  customers in the frontend, but every `/api/admin` route checks the role
  itself, reading it from the database rather than from the token.

## Folder structure

```
shopstack/
├── package.json            root scripts: setup, start, seed, test, dev
├── README.md
├── server/
│   ├── package.json
│   ├── src/
│   │   ├── index.js        starts the server
│   │   ├── app.js          builds the Express app (used by the tests too)
│   │   ├── db.js           opens SQLite, creates tables
│   │   ├── auth.js         password hashing, tokens, requireAuth, requireAdmin
│   │   ├── http.js         HttpError and input validators
│   │   ├── seed.js         sample users, categories, products, images, orders
│   │   └── routes/
│   │       ├── auth.js
│   │       ├── products.js
│   │       ├── orders.js
│   │       └── admin.js
│   ├── tests/api.test.js   34 tests
│   └── data/               created on first start: shop.db, images/, jwt-secret.txt
└── client/
    ├── package.json
    ├── vite.config.js      dev proxy to the backend
    ├── index.html
    └── src/
        ├── main.jsx
        ├── App.jsx         header, routes, login and admin guards
        ├── api.js          fetch wrapper, money and date formatting
        ├── context.jsx     AuthContext + CartContext
        ├── components.jsx  Loading, ErrorBox, Empty, Stars, StatusBadge
        ├── styles.css
        └── pages/          Shop, Product, Cart, Checkout, Auth, Orders, Admin
```

## Database

| Table | Columns |
|---|---|
| `users` | id, name, email (unique), password_hash, role (`customer` or `admin`), created_at |
| `categories` | id, name, slug (unique) |
| `products` | id, name, slug (unique), description, price_cents, stock, category_id, image, active, created_at |
| `reviews` | id, product_id, user_id, rating (1 to 5), comment, created_at; one per user per product |
| `orders` | id, user_id, status (`paid`, `shipped`, `delivered`, `cancelled`), total_cents, shipping_name, address, city, postal_code, payment_ref, created_at |
| `order_items` | id, order_id, product_id, name, price_cents, quantity |

All money is stored as whole cents and turned into text only in the frontend.

## API

Every reply is JSON. Errors are `{ "error": "message" }` with a matching
status code.

| Method and path | Who | What it does |
|---|---|---|
| `POST /api/auth/register` | anyone | Create an account, return `{token, user}`. 409 if the email is taken |
| `POST /api/auth/login` | anyone | Check the password, return `{token, user}`. 10 attempts per 15 minutes per IP, then 429 |
| `GET /api/auth/me` | logged in | The current user |
| `GET /api/products` | anyone | List with `q`, `category`, `sort`, `page`, `limit`. Returns `{items, total, page, pages}` |
| `GET /api/products/categories` | anyone | Categories with product counts |
| `GET /api/products/:slug` | anyone | One product with its reviews |
| `POST /api/products/:slug/reviews` | logged in, has bought it | Add or replace a review. 403 otherwise |
| `POST /api/orders` | logged in | Checkout. 409 if stock is too low, 402 if the demo payment fails |
| `GET /api/orders` | logged in | My orders, newest first, with items |
| `GET /api/orders/:id` | owner or admin | One order. 404 for anyone else |
| `POST /api/orders/:id/cancel` | owner | Cancel while status is `paid`; stock goes back |
| `GET /api/admin/stats` | admin | Revenue, orders, customers, low stock, top products, revenue per day |
| `GET /api/admin/products` | admin | All products, including hidden ones |
| `POST /api/admin/products` | admin | Create a product |
| `PUT /api/admin/products/:id` | admin | Edit a product |
| `DELETE /api/admin/products/:id` | admin | Hide a product (sets `active = 0`) |
| `GET /api/admin/orders` | admin | All orders, optional `?status=` |
| `PUT /api/admin/orders/:id/status` | admin | Move `paid` to `shipped` to `delivered` only |

`sort` is one of `newest`, `price_asc`, `price_desc`, `rating`.

Checkout request body:

```json
{
  "items": [{ "productId": 9, "quantity": 2 }],
  "shipping": { "name": "…", "address": "…", "city": "…", "postalCode": "…" },
  "payment": { "method": "demo", "simulateFailure": false }
}
```

## Security

- Passwords are stored only as bcrypt hashes and `password_hash` is never returned.
- Every SQL statement uses parameters. The sort order is picked from a fixed list.
- The server validates the type, length and range of every input and limits request bodies to 100 kb.
- Prices, totals, user ids and roles sent by the browser are ignored.
- A user can read and cancel only their own orders; other ids answer 404.
- Login is rate limited, and gives the same message for a wrong email and a wrong password.
- There is no card form. Payment is a labelled demo with a "simulate a failed payment" checkbox.

## Sample data

Loaded automatically when the database has no products: 3 users, 5 categories,
24 products, 7 reviews and 6 past orders spread over the last 14 days. On
purpose it includes 2 products with no stock, 3 with fewer than 5 left and
1 hidden product, so the stock labels, the low-stock list and the "hidden
product" behaviour all have something to show. Product pictures are SVG files
generated from the product name, so no internet images are needed.

## Tests

`npm test` runs 34 tests with Node's built-in test runner and supertest. They
cover registration and login, the product list (search, filter, sort, pages),
checkout (database prices, low stock, payment failure), order privacy,
cancelling, reviews, and every admin route for both a customer and an admin.

## Known limitations

- Payment is simulated. No real payment provider is connected.
- The login rate limit is kept in memory, so it resets on restart and would
  not be shared between several server processes. Behind a reverse proxy,
  Express would also need `trust proxy` set to see the real client address.
- The login token is kept in the browser's localStorage. That is simple, but
  a script injected into the page could read it; an httpOnly cookie is safer.
- There is no HTTPS, password reset, email confirmation or email on order
  status change. Run it behind a proxy that provides HTTPS if it is exposed.
- The cart is per browser. It does not follow a user to another device.
- Admins cannot add categories or upload product pictures from the interface.
- Search is a simple `LIKE` match, which is fine for hundreds of products but
  not for many thousands.
- SQLite allows one writer at a time. That is enough for a small shop.
- `npm audit` reports a moderate advisory against React Router 6, which this
  project was asked to use. Moving to React Router 7 clears it.
- Prices are shown in US dollars only, and the interface is English only.

## Switching to PostgreSQL

The SQL is plain and lives in a few files, so the change is mechanical:

1. In `server`, replace `better-sqlite3` with `pg` (`npm uninstall better-sqlite3`, `npm install pg`).
2. In `db.js`, create a `pg.Pool` from a `DATABASE_URL` variable. In the table
   definitions, change `INTEGER PRIMARY KEY AUTOINCREMENT` to
   `INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY` and `datetime('now')` to `now()`
   with `TIMESTAMPTZ` columns.
3. Change placeholders from `?` to `$1, $2, …` and make the route handlers
   `async`, awaiting `pool.query(...)`. `.get()` becomes `rows[0]`, `.all()`
   becomes `rows`, and `.run().lastInsertRowid` becomes `INSERT … RETURNING id`.
4. Replace the two `db.transaction(...)` blocks (checkout and cancel) with a
   client from the pool and `BEGIN` / `COMMIT` / `ROLLBACK`. In checkout, read
   each product with `SELECT … FOR UPDATE` so two buyers cannot take the last
   item at the same moment. SQLite did not need this because it runs one
   write transaction at a time.
5. In `products.js`, `LIKE` becomes `ILIKE` for case-insensitive search. In
   `admin.js`, `date(created_at)` becomes `created_at::date` and
   `date('now', '-13 days')` becomes `current_date - 13`.
6. Express 4 does not catch errors thrown in `async` handlers, so wrap each
   handler in a small function that passes rejections to `next`.

The tests then need a test database instead of a temporary file.

## Ideas to extend it

Wishlist, discount codes, email on order status change, product image upload,
real payments through Stripe's test mode, PostgreSQL, and deployment with a
GitHub Actions pipeline.

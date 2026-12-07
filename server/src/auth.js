// Password hashing, login tokens, and the two guards used by the routes.
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { db, DATA_DIR } from './db.js';
import { HttpError } from './http.js';

// If no secret is configured, make one on first start and keep it next to the
// database, so tokens survive a restart without anyone having to set anything.
function loadSecret() {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  const file = path.join(DATA_DIR, 'jwt-secret.txt');
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8').trim();
  const secret = crypto.randomBytes(48).toString('hex');
  fs.writeFileSync(file, secret, { mode: 0o600 });
  return secret;
}
const SECRET = loadSecret();

export const hashPassword = (plain) => bcrypt.hashSync(plain, 10);
export const checkPassword = (plain, hash) => bcrypt.compareSync(plain, hash);

export function signToken(user) {
  return jwt.sign({ sub: user.id }, SECRET, { expiresIn: '7d' });
}

// Never send password_hash to the browser.
export function publicUser(u) {
  return { id: u.id, name: u.name, email: u.email, role: u.role };
}

// Also used on public routes that show a little extra to a logged-in user.
export function userFromRequest(req) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return null;
  try {
    const payload = jwt.verify(header.slice(7), SECRET);
    // The role is read from the database on every request, not from the
    // token, so a role change takes effect immediately.
    return db.prepare('SELECT * FROM users WHERE id = ?').get(payload.sub) || null;
  } catch {
    return null;
  }
}

export function requireAuth(req, _res, next) {
  const user = userFromRequest(req);
  if (!user) return next(new HttpError(401, 'Please log in'));
  req.user = user;
  next();
}

export function requireAdmin(req, _res, next) {
  const user = userFromRequest(req);
  if (!user) return next(new HttpError(401, 'Please log in'));
  if (user.role !== 'admin') return next(new HttpError(403, 'Admin access only'));
  req.user = user;
  next();
}

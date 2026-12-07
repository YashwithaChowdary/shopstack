import { Router } from 'express';
import { db } from '../db.js';
import { HttpError, str } from '../http.js';
import { hashPassword, checkPassword, signToken, publicUser, requireAuth } from '../auth.js';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function authRoutes(loginLimiter) {
  const router = Router();

  router.post('/register', (req, res) => {
    const name = str(req.body.name, 'Name', { min: 2, max: 80 });
    const email = str(req.body.email, 'Email', { max: 160 }).toLowerCase();
    if (!EMAIL.test(email)) throw new HttpError(400, 'Enter a valid email address');
    if (typeof req.body.password !== 'string' || req.body.password.length < 8) {
      throw new HttpError(400, 'Password must be at least 8 characters');
    }
    if (req.body.password.length > 200) throw new HttpError(400, 'Password is too long');

    if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) {
      throw new HttpError(409, 'An account with this email already exists');
    }
    // The role is never taken from the request: every new account is a customer.
    const id = db.prepare(
      `INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, 'customer')`)
      .run(name, email, hashPassword(req.body.password)).lastInsertRowid;
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    res.status(201).json({ token: signToken(user), user: publicUser(user) });
  });

  router.post('/login', loginLimiter, (req, res) => {
    const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body.password === 'string' ? req.body.password : '';
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    // One message for both cases, so the reply does not reveal which emails exist.
    if (!user || !checkPassword(password, user.password_hash)) {
      throw new HttpError(401, 'Wrong email or password');
    }
    res.json({ token: signToken(user), user: publicUser(user) });
  });

  router.get('/me', requireAuth, (req, res) => {
    res.json({ user: publicUser(req.user) });
  });

  return router;
}

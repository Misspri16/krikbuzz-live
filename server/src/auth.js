import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { q } from './db.js';

const secret = () => process.env.JWT_SECRET || 'dev-secret';
const publicUser = (u) => ({ id: u.id, email: u.email, name: u.name, role: u.role });
const sign = (u) => jwt.sign({ id: u.id, role: u.role }, secret(), { expiresIn: '7d' });

export const authRouter = Router();

authRouter.post('/signup', async (req, res) => {
  const { email, password, name } = req.body || {};
  if (!email || !password || !name) return res.status(400).json({ error: 'email, password, name required' });
  if (String(password).length < 8) return res.status(400).json({ error: 'password must be at least 8 characters' });
  const hash = await bcrypt.hash(password, 10);
  try {
    const { rows } = await q(
      "INSERT INTO users(email,name,password_hash,role) VALUES($1,$2,$3,'fan') RETURNING *",
      [String(email).toLowerCase().trim(), name, hash]
    );
    res.status(201).json({ token: sign(rows[0]), user: publicUser(rows[0]) });
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ error: 'email already registered' });
    throw e;
  }
});

authRouter.post('/login', async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: 'email and password required' });
  const { rows } = await q('SELECT * FROM users WHERE email=$1', [String(email).toLowerCase().trim()]);
  const u = rows[0];
  if (!u || !(await bcrypt.compare(password, u.password_hash))) return res.status(401).json({ error: 'invalid credentials' });
  res.json({ token: sign(u), user: publicUser(u) });
});

export function requireAuth(req, res, next) {
  const h = req.headers.authorization || '';
  if (!h.startsWith('Bearer ')) return res.status(401).json({ error: 'missing token' });
  try {
    req.user = jwt.verify(h.slice(7), secret());
    next();
  } catch {
    res.status(401).json({ error: 'invalid token' });
  }
}

export function requireAdmin(req, res, next) {
  if (req.user?.role !== 'admin') return res.status(403).json({ error: 'admin only' });
  next();
}

export async function seedUsers() {
  const users = [
    [process.env.ADMIN_EMAIL || 'admin@krikbuzz.test', 'Admin', process.env.ADMIN_PASSWORD || 'admin12345', 'admin'],
    ['fan@krikbuzz.test', 'Test Fan', 'fan12345', 'fan'],
  ];
  for (const [email, name, pw, role] of users) {
    await q(
      'INSERT INTO users(email,name,password_hash,role) VALUES($1,$2,$3,$4) ON CONFLICT (email) DO NOTHING',
      [email, name, await bcrypt.hash(pw, 10), role]
    );
  }
}

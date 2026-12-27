import { Router } from 'express';
import { q } from './db.js';
import { requireAuth } from './auth.js';
import { hub } from './hub.js';
import { complete } from './llm.js';
import { limiter } from './ratelimit.js';

const allow = limiter(5, 10000); // 5 messages per 10 seconds per user
const BAD = /\b(idiot|stupid|moron|bastard|bitch|fuck\w*|shit|asshole|dumb)\b/i;
const wrap = (fn) => (req, res, next) => fn(req, res, next).catch(next);

async function isAbusive(text) {
  if (BAD.test(text)) return true; // cheap check first
  try {
    const out = await complete(
      'You moderate a cricket fan chat. Reply with exactly ABUSIVE if the message has harassment, hate, threats or slurs. Otherwise reply with exactly OK.',
      text, { timeoutMs: 5000 });
    return out.toUpperCase().includes('ABUSIVE');
  } catch {
    return false; // LLM down: the keyword check above is the fallback
  }
}

export const chatRouter = Router({ mergeParams: true });

chatRouter.post('/chat', requireAuth, wrap(async (req, res) => {
  if (!allow(req.user.id)) return res.status(429).json({ error: 'slow down: max 5 messages per 10 seconds' });
  const text = String(req.body?.text ?? '').trim();
  if (!text || text.length > 300) return res.status(400).json({ error: 'text required, max 300 characters' });
  const id = req.params.id;
  const { rows: m } = await q('SELECT 1 FROM matches WHERE id=$1', [id]);
  if (!m[0]) return res.status(404).json({ error: 'match not found' });
  if (await isAbusive(text)) return res.status(422).json({ error: 'message blocked by moderation' });
  const { rows: [u] } = await q('SELECT name FROM users WHERE id=$1', [req.user.id]);
  const { rows: [msg] } = await q(
    'INSERT INTO chat_messages(match_id,user_id,name,text) VALUES($1,$2,$3,$4) RETURNING id,match_id,user_id,name,text,created_at',
    [id, req.user.id, u.name, text]);
  hub.broadcast(id, { type: 'chat', ...msg });
  res.status(201).json({ message: msg });
}));

chatRouter.get('/chat', wrap(async (req, res) => {
  const { rows } = await q(
    `SELECT * FROM (SELECT id,match_id,user_id,name,text,created_at FROM chat_messages
      WHERE match_id=$1 ORDER BY id DESC LIMIT 50) t ORDER BY id`, [req.params.id]);
  res.json({ messages: rows });
}));

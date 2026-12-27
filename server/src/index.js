import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer } from 'ws';
import { q, initDb } from './db.js';
import { authRouter, requireAuth, requireAdmin, seedUsers } from './auth.js';
import { scoreboard } from './scoring.js';
import { hub } from './hub.js';
import { startSimulator } from './simulator.js';
import { predictionsRouter } from './predictions.js';
import { chatRouter } from './chat.js';
import { askRouter } from './ask.js';

const app = express();
app.use(cors());
app.use(express.json());

const wrap = (fn) => (req, res, next) => fn(req, res, next).catch(next);

app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
app.use('/api/auth', authRouter);

async function currentScore(matchId) {
  const { rows } = await q(
    `SELECT * FROM balls WHERE match_id=$1
      AND innings=(SELECT COALESCE(MAX(innings),1) FROM balls WHERE match_id=$1)`,
    [matchId]
  );
  const innings = rows[0]?.innings ?? 1;
  const lastSeq = rows.reduce((m, r) => Math.max(m, r.seq), 0);
  return { innings, lastSeq, ...scoreboard(rows) };
}

app.get('/api/matches', wrap(async (_req, res) => {
  const { rows } = await q('SELECT id, name FROM matches ORDER BY created_at');
  const matches = await Promise.all(rows.map(async (m) => ({ ...m, score: await currentScore(m.id) })));
  res.json({ matches });
}));

app.get('/api/matches/:id/balls', wrap(async (req, res) => {
  const last = Math.min(Number(req.query.last) || 0, 200); // optional: only the newest N balls
  if (last > 0) {
    const { rows } = await q(
      'SELECT * FROM (SELECT * FROM balls WHERE match_id=$1 ORDER BY seq DESC LIMIT $2) t ORDER BY seq',
      [req.params.id, last]);
    return res.json({ balls: rows });
  }
  const since = Number(req.query.since) || 0;
  const { rows } = await q('SELECT * FROM balls WHERE match_id=$1 AND seq>$2 ORDER BY seq', [req.params.id, since]);
  res.json({ balls: rows });
}));

app.post('/api/matches/:id/simulate', requireAuth, requireAdmin, wrap(async (req, res) => {
  const { rows } = await q('SELECT id FROM matches WHERE id=$1', [req.params.id]);
  if (!rows[0]) return res.status(404).json({ error: 'match not found' });
  res.json({ started: startSimulator(req.params.id) });
}));

app.use('/api/matches/:id', predictionsRouter);
app.use('/api/matches/:id', chatRouter);
app.use('/api/matches/:id', askRouter);

// Serve the built React app from the same service (added when client exists).
const here = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(here, '../../client/dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api|\/ws).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: 'internal error' });
});

const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true });

server.on('upgrade', (req, socket, head) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname !== '/ws') return socket.destroy();
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, u));
});

wss.on('connection', async (ws, u) => {
  const matchId = u.searchParams.get('matchId');
  let last = Number(u.searchParams.get('since')) || 0;
  const client = { ws, ready: false, buf: [] };
  hub.join(matchId, client);
  ws.on('close', () => hub.leave(matchId, client));
  ws.on('error', () => hub.leave(matchId, client));
  try {
    // 1) replay everything the client missed, in order
    const { rows } = await q('SELECT * FROM balls WHERE match_id=$1 AND seq>$2 ORDER BY seq', [matchId, last]);
    for (const b of rows) { ws.send(JSON.stringify({ type: 'ball', ...b })); last = b.seq; }
    // 2) then flush balls that arrived during the replay, skipping duplicates
    for (const m of client.buf) {
      if (m.type === 'ball') { if (m.seq > last) { ws.send(JSON.stringify(m)); last = m.seq; } }
      else ws.send(JSON.stringify(m));
    }
    client.buf = [];
    client.ready = true; // 3) from now on, live balls go straight out
  } catch (e) {
    console.error('ws replay error', e.message);
    ws.close();
  }
});

process.on('unhandledRejection', (e) => console.error('unhandled', e));

const port = process.env.PORT || 3000;
(async () => {
  await initDb();
  await q("INSERT INTO matches(id,name) VALUES('demo','Demo Match: India vs Australia') ON CONFLICT DO NOTHING");
  await seedUsers();
  startSimulator('demo');
  server.listen(port, () => console.log(`server on :${port}`));
})();

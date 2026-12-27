// Contract tests: they call a RUNNING server (local or deployed).  BASE_URL=https://your-app.onrender.com npm run test:contract
import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';

const BASE = process.env.BASE_URL || 'http://localhost:3000';
const WS = BASE.replace(/^http/, 'ws');

async function call(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}
const newUser = async () => {
  const email = `t${Date.now()}${Math.floor(Math.random() * 1e4)}@test.dev`;
  const { data } = await call('/api/auth/signup', { method: 'POST', body: { email, password: 'password123', name: 'Tester' } });
  return { email, token: data.token };
};
const latestBall = async () => (await call('/api/matches/demo/balls?last=1')).data.balls[0];

test('GET /api/health', async () => {
  const r = await call('/api/health');
  assert.equal(r.status, 200);
  assert.deepEqual(r.data, { status: 'ok' });
});

test('signup then login return token and user; fans never get admin', async () => {
  const email = `a${Date.now()}@test.dev`;
  const s = await call('/api/auth/signup', { method: 'POST', body: { email, password: 'password123', name: 'A' } });
  assert.equal(s.status, 201);
  assert.ok(s.data.token);
  assert.equal(s.data.user.role, 'fan');
  const l = await call('/api/auth/login', { method: 'POST', body: { email, password: 'password123' } });
  assert.equal(l.status, 200);
  assert.ok(l.data.token && l.data.user.email === email);
});

test('auth rejects bad input and bad credentials', async () => {
  assert.equal((await call('/api/auth/signup', { method: 'POST', body: { email: 'x@y.z', password: 'short', name: 'x' } })).status, 400);
  assert.equal((await call('/api/auth/login', { method: 'POST', body: { email: 'nobody@test.dev', password: 'whatever123' } })).status, 401);
});

test('GET /api/matches lists the demo match with a score', async () => {
  const { status, data } = await call('/api/matches');
  assert.equal(status, 200);
  const demo = data.matches.find((m) => m.id === 'demo');
  assert.ok(demo);
  assert.equal(typeof demo.score.runs, 'number');
});

test('balls come back in increasing seq and since= filters', async () => {
  const { data } = await call('/api/matches/demo/balls?last=5');
  const seqs = data.balls.map((b) => b.seq);
  assert.equal(seqs.length, 5);
  assert.deepEqual(seqs, [...seqs].sort((a, b) => a - b));
  const after = await call(`/api/matches/demo/balls?since=${seqs[2]}`);
  assert.ok(after.data.balls.every((b) => b.seq > seqs[2]));
});

test('simulate is admin only', async () => {
  assert.equal((await call('/api/matches/demo/simulate', { method: 'POST' })).status, 401);
  const { token } = await newUser();
  assert.equal((await call('/api/matches/demo/simulate', { method: 'POST', token })).status, 403);
});

test('predictions: auth, validation and lock', async () => {
  assert.equal((await call('/api/matches/demo/predictions', { method: 'POST', body: {} })).status, 401);
  const { token } = await newUser();
  const b = await latestBall();
  const bad = await call('/api/matches/demo/predictions', { method: 'POST', token, body: { innings: b.innings, over: b.over + 1, bucket: '99' } });
  assert.equal(bad.status, 400);
  const locked = await call('/api/matches/demo/predictions', { method: 'POST', token, body: { innings: b.innings, over: b.over, bucket: '0-5' } });
  assert.equal(locked.status, 409); // the over in progress has started, so it is locked
});

test('predictions: one per fan per over', async () => {
  const { token } = await newUser();
  const b = await latestBall();
  const body = { innings: b.innings, over: b.over + 1, bucket: '6-10' };
  const first = await call('/api/matches/demo/predictions', { method: 'POST', token, body });
  const second = await call('/api/matches/demo/predictions', { method: 'POST', token, body: { ...body, bucket: '0-5' } });
  if (first.status === 201) assert.equal(second.status, 409); // else the over started between the two calls
  else assert.equal(first.status, 409);
});

test('GET leaderboard returns a list', async () => {
  const r = await call('/api/matches/demo/leaderboard');
  assert.equal(r.status, 200);
  assert.ok(Array.isArray(r.data.leaderboard));
});

test('chat: needs auth and is rate limited to 5 per 10 seconds', async () => {
  assert.equal((await call('/api/matches/demo/chat', { method: 'POST', body: { text: 'hi' } })).status, 401);
  const { token } = await newUser();
  const codes = [];
  for (let i = 0; i < 6; i++) codes.push((await call('/api/matches/demo/chat', { method: 'POST', token, body: { text: `great match ${i}` } })).status);
  assert.equal(codes[5], 429);
  assert.ok(codes.slice(0, 5).every((c) => c === 201));
});

test('chat: abusive messages are blocked with 422', async () => {
  const { token } = await newUser();
  const r = await call('/api/matches/demo/chat', { method: 'POST', token, body: { text: 'you stupid idiot' } });
  assert.equal(r.status, 422);
});

test('ask: validates input and answers or reports AI unavailable', async () => {
  assert.equal((await call('/api/matches/demo/ask', { method: 'POST', body: {} })).status, 400);
  const r = await call('/api/matches/demo/ask', { method: 'POST', body: { question: 'Who is the top scorer?' } });
  assert.ok([200, 503].includes(r.status));
  if (r.status === 200) assert.equal(typeof r.data.answer, 'string');
});

test('websocket replays missed balls in order, with no gaps, before live ones', async () => {
  const { data } = await call('/api/matches/demo/balls?last=6');
  const since = data.balls[0].seq;
  const got = await new Promise((resolve, reject) => {
    const ws = new WebSocket(`${WS}/ws?matchId=demo&since=${since}`);
    const msgs = [];
    const timer = setTimeout(() => { ws.close(); reject(new Error('timeout waiting for replay')); }, 8000);
    ws.on('message', (raw) => {
      const m = JSON.parse(raw);
      if (m.type !== 'ball') return;
      msgs.push(m);
      if (msgs.length === 5) { clearTimeout(timer); ws.close(); resolve(msgs); }
    });
    ws.on('error', reject);
  });
  assert.equal(got[0].seq, since + 1);
  got.forEach((m, i) => { if (i) assert.equal(m.seq, got[i - 1].seq + 1); });
});

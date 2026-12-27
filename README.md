# Krikbuzz Live

A mobile-first live cricket match centre: ball-by-ball scoreboard, realtime fan-out over WebSockets, over predictions with a leaderboard, fan chat with AI moderation, and an AI "Ask the match" grounded in stored data.

**Live link:** `<PASTE RENDER URL HERE>`  (the always-live demo match has id `demo`)

## Test logins

| Role | Email | Password |
|---|---|---|
| Fan | `fan@krikbuzz.test` | `fan12345` |
| Admin | `admin@krikbuzz.test` | `admin12345` |

Anyone can also sign up on the site; new accounts are always `fan`. The admin and test fan are created at server start (`seedUsers` in `server/src/auth.js`); the admin email and password come from `ADMIN_EMAIL` and `ADMIN_PASSWORD`.

## Feature status

| Item | Status |
|---|---|
| M1 Auth and roles (JWT, bcrypt, fan/admin enforced on the server) | Done |
| M2 Live feed (sequenced balls, scoreboard from stored balls: runs, wickets, legal-ball overs, run rate) | Done |
| M3 Realtime (native WebSocket fan-out, replay of missed balls by `since=<seq>`, in order, before live ones) | Done |
| M4 Predictions (one per fan per over, locked when the over starts, 10 / 3 points, leaderboard) | Done |
| M5 Fan chat (realtime, 5 messages per 10 s limit returning 429, AI moderation returning 422) | Done |
| M6 AI (per-ball commentary from ball data only; "Ask the match" grounded in DB facts, refuses otherwise) | Done, see limits below |
| M7 Product quality (responsive UI, loading / empty / error states, keyboard and screen-reader basics) | Done |
| G1 Redis pub/sub across 2 instances | Not done |
| G2 AI innings summary | Not done |
| Bonus (push, PWA, voice) | Not done |

**AI limits:** the free API tiers allow very few requests, so AI commentary is rationed (about 3 lines a minute and 150 a day, favouring wickets and boundaries, only while a fan is connected). Every other ball gets a template line built from the same ball data, so the feed always has text. "Ask the match" and chat moderation use a fallback chain of models; if every model is limited, Ask answers common questions (top scorer, wickets, score) directly from the same stored facts with no AI, otherwise says the AI is unavailable, and moderation falls back to a keyword check.

## Stack

React + Vite (client) · Node + Express + `ws` (server) · PostgreSQL on Neon · Groq and Gemini LLM APIs behind one function (`server/src/llm.js`) · hosted as one Render service that serves the API, the WebSocket and the built client.

## Run locally

Requires Node 20+ and a Postgres database (a free Neon project works).

```bash
cd server
npm install
cp .env.example .env     # fill in DATABASE_URL, JWT_SECRET and at least one LLM key
npm start                # http://localhost:3000, creates tables, seeds users, starts the demo match

cd ../client
npm install
npm run dev              # http://localhost:5173 (proxies /api and /ws to :3000)
```

For one-service production mode: `cd client && npm run build`, then start the server; it serves `client/dist`.

## Environment variables (`server/.env.example`)

`DATABASE_URL`, `JWT_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `PORT`, `BALL_INTERVAL_MS`, `GROQ_API_KEY`, `GEMINI_API_KEY`, optional `GROQ_MODELS`, `GEMINI_MODELS`, `COMMENTARY_PER_MIN`. No secrets are committed; `.env` is git-ignored.

## Tests

```bash
cd server
npm test                  # unit tests: scoring, rate limiter, prediction points
npm run test:contract     # contract tests against a RUNNING server (BASE_URL=... to target the live link)
```

## API contract

`GET /api/health` · `POST /api/auth/signup` · `POST /api/auth/login` · `GET /api/matches` · `GET /api/matches/:id/balls?since=<seq>` (also `?last=N` for the newest N) · WebSocket `/ws?matchId=<id>&since=<seq>` (messages: `ball`, `commentary`, `chat`) · `POST /api/matches/:id/predictions` · `GET /api/matches/:id/leaderboard` · `GET|POST /api/matches/:id/chat` · `POST /api/matches/:id/ask` · `POST /api/matches/:id/simulate` (admin only).

## AI usage log

| What | Tool | How I used it |
|---|---|---|
| Planning the stack and build order from the problem statement | Claude (Anthropic) | Discussed options, chose Node, Express, `ws`, Postgres, React |
| Backend scaffold: schema, auth, scoring, simulator, WebSocket hub | Claude | Generated in pieces; I ran each piece, checked it against the database and committed it |
| Predictions, chat, Ask, commentary modules | Claude | Same loop: generate, run, test with PowerShell requests, fix |
| React client (auth, live screen, predict, chat, ask) | Claude | Generated, then tested in the browser |
| Debugging: a stray character in `schema.sql`; LLM 404 and 429 errors | Claude | Pasted the server errors; fixed the model list and added fallback and rationing |
| Gemini provider, contract tests, README, ARCHITECTURE | Claude | Generated; reviewed before committing |
| Runtime AI | Groq and Gemini APIs | Commentary, Ask, moderation (see ARCHITECTURE.md) |

## Known limitations

Single server instance (no Redis fan-out yet); chat and prediction state live in Postgres, rate limits in process memory; the demo simulator loops forever and innings numbers keep increasing; no password reset or change-password screen.

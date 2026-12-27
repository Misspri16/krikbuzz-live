# Architecture

```mermaid
flowchart LR
  C[React client] -- REST --> A[Express API]
  C <-- WebSocket /ws --> H[Hub: rooms per match]
  A --> DB[(Postgres)]
  S[Ball simulator] --> DB
  S --> H
  S -. background .-> M[Commentary]
  M --> L[llm.js: Groq and Gemini model chain]
  A --> L
  M --> DB
```

One Node process runs the REST API, the WebSocket server, the simulator and (in production) serves the built client.

## Data model

| Table | Key columns |
|---|---|
| `users` | id, email (unique), name, password_hash (bcrypt), role (`fan` or `admin`) |
| `matches` | id (text, e.g. `demo`), name |
| `balls` | PK (match_id, seq); innings, over, runs, extra_type, extra_runs, is_wicket, legal, batter, bowler, commentary |
| `predictions` | user_id, match_id, innings, over, bucket (`0-5`, `6-10`, `11+`), points, scored; UNIQUE (user_id, match_id, innings, over) |
| `chat_messages` | match_id, user_id, name, text |

The scoreboard is never stored; it is computed from balls (`scoring.js`): runs include extras, overs count only legal balls (wides and no-balls excluded), run rate = runs × 6 ÷ legal balls.

## Ball lifecycle

1. Simulator reads the match state from the DB (so a restart resumes), builds a ball, inserts it with `seq = max(seq) + 1` (primary key makes duplicates impossible).
2. It broadcasts `{type:"ball", seq, ...}` to everyone connected to that match. Fans get the ball first.
3. Commentary runs in the background (never awaited). It saves a line, then broadcasts `{type:"commentary", seq, commentary}`.
4. Finished overs are scored: each unscored prediction whose over is complete gets 10 / 3 / 0 points.

## Reconnect (how a returning fan gets missed balls)

The client remembers the highest `seq` it has. On reconnect it opens `/ws?matchId=demo&since=<seq>`. The server joins the client to the room in a "not ready" state (live balls are buffered), queries all balls with `seq > since` in order, sends them, flushes buffered balls whose `seq` is newer than the last one sent (dropping duplicates), and only then marks the client ready. The client also ignores any `seq` it already has and reconnects with exponential backoff (1 s up to 10 s).

## Predictions and the lock

`INSERT ... WHERE NOT EXISTS (a ball already exists for that over)` is a single statement, so the check and the save are atomic: nobody can predict after the over starts. The UNIQUE constraint enforces one prediction per fan per over, so double clicks and two tabs cannot create duplicates.

## AI: stopping invented stats

- **Ask the match** queries the database first (innings totals, batters, bowlers for the current innings) and sends only that JSON to the model. The prompt forbids anything not in the facts and gives a fixed refusal: "I do not have that data." Questions about other topics get that refusal.
- **Commentary** is generated from a single ball's fields only, with a template fallback.
- **Moderation** checks a keyword list first, then asks the model; if the model is unavailable the keyword result stands.
- **No-AI fallback** (`fallback.js`): if every model is unavailable, common questions are answered by plain code from the same facts, so Ask never invents anything and keeps working.
- **Provider layer** (`llm.js`): one function, a list of models across Groq and Gemini. A model that is rate limited or missing is skipped for a while, so a quota problem never blocks the live feed.

## What breaks first at 100,000 fans

1. **One process.** Each socket costs memory and a file descriptor; a single Node instance tops out far below 100k. Fix: several instances behind a load balancer, with Redis pub/sub so a ball produced on one instance reaches sockets on the others (not built; good-to-have G1).
2. **Fan-out cost.** Serialising the ball once and sending the same string is already done; at scale, shard rooms per match and batch writes.
3. **Reconnect storms.** A network blip makes everyone ask for missed balls at once. Today replay is unbounded; fix: cap replay size, add client-side random delay, serve recent balls from memory or cache.
4. **Database.** One write per ball is fine; the leaderboard and score queries would need caching.
5. **LLM quota.** Already the tightest limit; hence rationing and the fallback chain.

## Trade-offs

- Postgres over MongoDB: relational constraints (one prediction per over) and simple SQL scoring.
- Native WebSocket (`ws`) over Socket.IO: the contract needs plain JSON messages at `/ws`.
- Rate limits are in memory: simple and correct for one instance, would move to Redis when scaling out.
- AI commentary is rationed because free tiers are tiny; the template fallback keeps every ball populated.

<div align="center">

# TaskFlow

**The project board that remembers everything.**

Real-time Kanban for small teams, with time travel through your board's history, flow analytics,<br/>
GitHub pull-request automation and public roadmaps your users can vote on.

[![CI](https://github.com/Atharvaj146/TaskFlow/actions/workflows/ci.yml/badge.svg)](https://github.com/Atharvaj146/TaskFlow/actions/workflows/ci.yml)

**[Live app and demo](https://task-flow-blue-iota-97.vercel.app)** (one click, no sign-up) · [Architecture](#architecture) · [Run locally](#run-locally)

</div>

![Board](docs/screenshots/board.png)

## Why it exists

Most to-do boards only know *now*. TaskFlow records every change as an event, inside the same
database transaction as the change itself. That one decision powers four things:

| | |
|---|---|
| **Time travel** | Drag a slider (or press play) and watch the board rebuild itself at any past moment. |
| **Flow insights** | Cycle time, lead time, throughput, a cumulative flow diagram and the bottleneck column — computed in SQL from the event log. |
| **Audit trail** | Every task has a full history that survives deletion. |
| **Trustworthy automation** | GitHub webhooks move tasks and are recorded like any other change. |

## Features

- **Real-time board** — drag-and-drop with persisted ordering, list view, filters, labels, due dates, priorities. Every change syncs instantly to everyone in the workspace.
- **Safe concurrent editing** — every task has a version; a stale edit gets `409 Conflict` plus the latest copy instead of silently overwriting a teammate.
- **Task IDs** — `APP-42` style keys per project; shareable deep links (`?task=`).
- **Comments with @mentions** and an inbox of notifications (mention, assignment, comment, new feedback).
- **Time travel** — scrub or play back a project's history; see who did what, when.
- **Insights** — median and 85th-percentile cycle / lead time, weekly throughput, cumulative flow, average time in each column, open work per person.
- **GitHub integration** — mention `APP-42` in a PR title, body or branch: opening it moves the task to *In review*, merging it moves it to *Done*. HMAC-verified, idempotent webhooks with a delivery log.
- **Public roadmap** — publish a read-only, server-rendered roadmap; visitors upvote items and send suggestions, which the team triages into tasks with one click.
- **Teams** — workspaces, roles (admin / member / viewer), shareable invite links with expiry and usage limits, ownership transfer, leave / remove member.
- **Accounts** — email + password or **Continue with GitHub**; sign out everywhere; account deletion that anonymises instead of breaking history.
- **One-click demo** — a private, pre-filled sandbox with 30 days of realistic history, deleted automatically after 24 hours.
- **⌘K command palette**, keyboard shortcuts (`C` new task), light and dark themes, responsive layout.

<table>
<tr>
<td><img src="docs/screenshots/timeline.png" alt="Time travel"/></td>
<td><img src="docs/screenshots/insights.png" alt="Insights"/></td>
</tr>
<tr>
<td><img src="docs/screenshots/task.png" alt="Task panel"/></td>
<td><img src="docs/screenshots/roadmap.png" alt="Public roadmap"/></td>
</tr>
</table>

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI[Next.js app<br/>React Query cache]
  end
  subgraph Vercel
    NX[Next.js 14<br/>App Router + edge middleware]
  end
  subgraph Render
    API[Express 5 API<br/>REST + Socket.IO]
    KV[(Redis<br/>rate limits · socket fan-out · job lock)]
  end
  DB[(PostgreSQL · Neon<br/>tasks + append-only event log)]
  GH[GitHub]

  UI -- "REST via /api/* rewrite<br/>(httpOnly refresh cookie stays first-party)" --> NX --> API
  UI <-- "WebSocket (JWT in handshake)" --> API
  API <--> DB
  API <--> KV
  GH -- "signed webhooks" --> API
```

**Request path.** The browser only ever talks to the web origin for REST: Next.js rewrites `/api/*` to the API, so the
refresh-token cookie is first-party, `httpOnly`, `SameSite=Lax`. The short-lived access token lives in memory only.
Socket.IO connects straight to the API with the access token, and is disconnected when that token expires.

**Writes.** Every mutation runs in one transaction: change the row, append an `activity_logs` event, then broadcast
to the workspace room after commit. Redis lets several API instances share rooms.

### Engineering notes

| Problem | Approach |
|---|---|
| Rebuild the board at any instant | Fold `task.created / status_changed / updated / deleted` events in order. The same replay runs on the server (`/insights/snapshot`) and in the browser, so scrubbing is instant after one fetch. |
| Cumulative flow diagram | One linear sweep over events and days — `O(events + days)`, not a replay per day. |
| Cycle time / time in column | SQL: `percentile_cont … FILTER`, and `LEAD()` window functions over each task's transitions. |
| Drag-and-drop ordering | Sparse float positions (gap 1024), midpoint inserts, automatic rebalance when gaps get too small. Pure reorders are not logged; column changes are. |
| Lost updates | Optimistic concurrency: `UPDATE … WHERE id = ? AND version = ?`; zero rows updated → `409` with the current task. |
| Stolen refresh tokens | Opaque tokens stored as SHA-256 hashes, rotated on every use. Reusing an old token revokes the whole session family (with a 15 s grace window for multi-tab races). |
| Webhook safety | HMAC-SHA256 over the raw body (constant-time compare), unique delivery IDs for exactly-once processing, per-repo secrets encrypted with AES-256-GCM. |
| Abuse | Redis-backed rate limits on sign-in (per IP + email), refresh, demo creation, votes and feedback; honeypot field on public forms; anonymous votes stored as an HMAC of a random cookie. |
| Search | `pg_trgm` GIN indexes so `ILIKE '%term%'` doesn't scan the table. |
| Board size | Board endpoint returns all open tasks plus the latest *n* done tasks, with exact per-column counts from one `GROUP BY`. |

### Tech stack

**Web:** Next.js 14 (App Router), TypeScript, Tailwind CSS, TanStack Query, dnd-kit, Radix UI, cmdk, Recharts, Socket.IO client.
**API:** Node.js, Express 5, TypeScript, Prisma, PostgreSQL, Redis (ioredis), Socket.IO + Redis adapter, Zod, pino.
**Quality:** Jest + Supertest (81 integration and unit tests against a real Postgres), GitHub Actions CI, ESLint.
**Hosting:** Vercel (web), Render (API + Redis), Neon (Postgres).

## Project structure

```
api/
  prisma/            schema, migrations, local seed
  src/
    config/          validated environment
    routes/          auth, workspaces, projects, tasks, insights, github, webhooks, public
    services/        task commands, timeline replay, analytics SQL, GitHub, demo, tokens
    socket/          Socket.IO server, rooms, typed events
    middleware/      auth, RBAC, rate limits, validation, errors
    jobs/            hourly cleanup (expired tokens, demo sandboxes)
    __tests__/       integration + unit tests
web/
  app/               routes: landing, auth, invite, public roadmap, workspace app
  components/        board, task panel, charts, settings, providers, UI primitives
  lib/               API client, React Query hooks, client-side replay
```

## Run locally

Requirements: Node 20+, pnpm (`corepack enable`), Docker.

```bash
pnpm install
docker compose up -d                 # Postgres 16 + Redis 7

cp api/.env.example api/.env         # then fill JWT_ACCESS_SECRET and ENCRYPTION_KEY (32+ chars each)
cp web/.env.example web/.env.local

pnpm db:deploy                       # apply migrations
pnpm db:seed                         # demo@taskflow.dev / taskflow123

pnpm dev:api                         # http://localhost:4000
pnpm dev:web                         # http://localhost:3000
```

Generate secrets with `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`.

### Tests

```bash
docker compose exec postgres createdb -U postgres ptm_test
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/ptm_test pnpm --filter api db:deploy
pnpm test
```

Tests run against a separate `ptm_test` database (override with `TEST_DATABASE_URL`). They cover auth and token
rotation/reuse, RBAC, invites, ordering and rebalancing, version conflicts, comments and mentions, labels, replay and
analytics, webhook signatures and idempotency, the public roadmap, and the demo sandbox lifecycle.

## Deployment

The live setup is **Vercel** (web) + **Render** (API and Redis) + **Neon** (Postgres), all on free tiers.

1. **Neon** — create a project and copy the *direct* connection string (connection pooling **off**, `…?sslmode=require`).
   Prisma's migrations need a direct connection; one small API instance stays far below Neon's connection limit.
2. **Render** — *New → Blueprint*, pick this repo. `render.yaml` creates the API service and a Redis instance and
   generates `JWT_ACCESS_SECRET` / `ENCRYPTION_KEY`. Fill in:
   - `DATABASE_URL` — the Neon string
   - `WEB_URL` and `ALLOWED_ORIGINS` — your Vercel URL
   - `PUBLIC_API_URL` — the Render service URL

   Migrations run automatically on start.
3. **Vercel** — import the repo with **Root Directory `web`**. Set `NEXT_PUBLIC_API_URL` to the Render URL,
   `NEXT_PUBLIC_APP_URL` to the Vercel URL and `ENABLE_EXPERIMENTAL_COREPACK=1` (uses the pnpm version pinned in
   `package.json`). Then put the Vercel URL into `WEB_URL` / `ALLOWED_ORIGINS` on Render.
4. **GitHub sign-in (optional)** — create a GitHub OAuth App with callback
   `https://<your-vercel-app>/api/auth/github/callback`, then set `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` on Render.

> The free Render instance sleeps after 15 minutes idle; the first request afterwards takes up to a minute. The UI
> says so instead of looking broken.

A production `api/Dockerfile` is included for other container hosts.

### Environment variables

| API (`api/.env`) | |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string |
| `REDIS_URL` | Optional locally; enables shared rate limits, socket fan-out and the job lock |
| `JWT_ACCESS_SECRET`, `ENCRYPTION_KEY` | Required, 32+ characters each; the API refuses to start otherwise |
| `WEB_URL`, `ALLOWED_ORIGINS` | Web app origin (cookies, CORS, invite and OAuth links) |
| `PUBLIC_API_URL` | Public API URL shown in webhook setup |
| `TRUST_PROXY` | Proxy hops in front of the API (2 on Vercel → Render) |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | Optional, enables GitHub sign-in |
| `ENABLE_DEMO` | `true` to allow one-click demo sandboxes |

| Web (`web/.env.local`) | |
|---|---|
| `NEXT_PUBLIC_API_URL` | API URL (REST rewrite target and Socket.IO endpoint) |
| `NEXT_PUBLIC_APP_URL` | Public URL of the web app |

## What changed in v2

v1 was a working prototype; v2 fixes its problems and adds the features above.

<details>
<summary>Flaws fixed</summary>

- Hardcoded fallback JWT secrets → environment validated at boot; the API exits on weak or missing secrets.
- Stateless, non-revocable refresh tokens → hashed, rotating tokens with reuse detection; logout and *sign out everywhere* revoke server-side.
- No rate limiting, 6-character passwords, 10 MB JSON bodies → Redis rate limits, password policy, 100 KB bodies.
- Sockets authenticated only at connect → disconnected on token expiry, on logout and when removed from a workspace.
- Any member could delete any project or task → owner/creator-or-admin rules.
- No task ordering; board paginated at 50 so columns and counts broke → persisted ordering, full board with exact counts.
- Last write wins → optimistic concurrency with conflict handling in the UI.
- Empty `task.updated` log entries and unlogged project/member events → only real changes are logged, with field-level diffs; workspace feed.
- `ILIKE` full scans → trigram indexes.
- Invites only for existing users; no member/role/leave/delete/profile endpoints → invite links and full team management.
- Tests ran against the development database → isolated test database, 81 tests, CI.
- Client-only auth gating, unused NextAuth variables, Next.js 14.2.5 with known advisories → edge middleware, cleaned config, Next.js 14.2.35.
</details>

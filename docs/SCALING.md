# ScholarBot — scaling & deployment guide

ScholarBot is a stateless Next.js 14 app: JWT sessions (NextAuth), no
in-process user state, all durable state in the database. That means the
app tier scales horizontally — add instances (or serverless concurrency)
and put a load balancer / CDN in front. The things that actually break
first are, in order: **database connections, AI cost, and abuse**. This
guide covers each.

The static live demo in this `docs/` folder is separate: it runs entirely
in the browser (localStorage + local tutor) and can optionally point at a
deployed backend's public catalog API. It needs no scaling at all —
GitHub Pages serves it.

## Deploy options

| | Vercel (`vercel.json`) | Render (`render.yaml`) |
|---|---|---|
| Model | Serverless functions + CDN | Long-lived Node container(s) |
| Cold starts | Yes, mitigated by CDN cache on catalog | No |
| DB pooling | **Required** (pooler URL) | Recommended; small explicit pool OK |
| AI route duration | `maxDuration: 60` set for `/api/ai/*` | No platform cap |
| Health check | — | `/api/health` |

Required environment: `DATABASE_URL`, `NEXTAUTH_SECRET`, `NEXTAUTH_URL`.
Optional: `OPENAI_API_KEY` (without it the built-in local tutor answers
from lesson content — useful for demos and cost-free tiers),
`OPENAI_MODEL`, and the `RATE_LIMIT_*` knobs below.

## Database: pooling is the whole game

Prisma opens a connection pool **per process**. Serverless can spin up
hundreds of processes; PostgreSQL defaults to ~100 connections. Without
pooling, the database refuses connections long before the app is busy.

- **Serverless (Vercel):** use a transaction pooler — Neon, Supabase
  pooler, PgBouncer, or Prisma Accelerate — and a URL like
  `postgresql://…/scholarbot?pgbouncer=true&connection_limit=1`.
  Keep a second, direct (non-pooled) URL for migrations
  (`prisma migrate deploy` cannot run through a transaction pooler).
- **Containers (Render/Fly/Docker):** size pools explicitly so
  `instances × connection_limit < max_connections`, e.g.
  `?connection_limit=5&pool_timeout=10` with 4 instances against a
  100-connection database leaves headroom for admin/migrations.
- **Read scaling:** the course catalog (`GET /api/courses`) is the hot
  read and is CDN-cached (`s-maxage=60, stale-while-revalidate=300`),
  so catalog traffic mostly never reaches the database. Add a read
  replica only when authenticated reads (dashboard, progress) dominate;
  Prisma read-replica extensions can route those queries.
- **Indexes:** the schema's unique constraints already cover the hot
  lookups (user by email, enrollment/progress by user+course/lesson).
  Add indexes when a query shows up in `pg_stat_statements`, not before.

## Caching

- `GET /api/courses` — public, `s-maxage=60, stale-while-revalidate=300`.
  Catalog edits appear within a minute; stale reads are fine.
- `/_next/static/*` — fingerprinted, `immutable` for a year
  (`next.config.js`).
- `/api/health`, authenticated and AI routes — `no-store` / uncached.
  Never cache per-user responses at a shared cache.
- Next step if needed: Redis cache for course/lesson bodies with
  tag-based invalidation on publish; the CDN layer usually makes this
  unnecessary until the catalog is large or personalised.

## Rate limiting & abuse

Implemented in `lib/rate-limit.ts`, enforced per route group:

| Group | Routes | Default | Key |
|---|---|---|---|
| `ai` | `/api/ai/chat`, `/api/ai/chat-general` | 20/min (`RATE_LIMIT_AI_PER_MINUTE`) | user |
| `auth` | `/api/auth/signup`, credentials callback | 10/10 min (`RATE_LIMIT_AUTH_PER_10_MINUTES`) | IP |
| `write` | enroll, progress | 60/min (`RATE_LIMIT_WRITE_PER_MINUTE`) | user |
| `public` | `GET /api/courses` | 120/min (`RATE_LIMIT_PUBLIC_PER_MINUTE`) | IP |

Responses are `429` with `Retry-After` and `X-RateLimit-*` headers.

The default store is in-memory sliding window — correct for one instance.
**With multiple instances, swap in a shared store** (Upstash Redis,
Redis, Vercel KV) behind the `RateLimitStore` interface; route code does
not change. Until then the effective limit is `limit × instances`, which
is a safety net, not a billing control.

## OpenAI cost controls

The tutor is the only metered dependency. Controls, cheapest first:

1. **Rate limit** per user (above) — caps worst-case tokens/user/minute.
2. **Model choice:** `OPENAI_MODEL=gpt-4o-mini` (or similar small model)
   is plenty for lesson Q&A; the default in code is `gpt-3.5-turbo`.
3. **Bounded context:** history is sanitized/capped (`sanitizeHistory`,
   last 10 messages) and lesson content is truncated in the prompt;
   `max_tokens` is capped per response.
4. **Local fallback:** with no `OPENAI_API_KEY`, the extractive local
   tutor answers from lesson content at zero marginal cost — a real
   option for free tiers, demos, and outage degradation.
5. **Provider-side caps:** set a hard monthly budget + alerts in the
   OpenAI dashboard; treat the API key as a billing credential.
6. **Caching (future):** identical lesson questions repeat a lot; a
   Redis cache keyed by `(lessonId, normalized question)` can cut
   spend sharply once traffic justifies it.

## Horizontal scaling checklist

1. Stateless app tier — done (JWT sessions, no sticky state).
2. Pooled `DATABASE_URL` (+ direct URL for migrations).
3. Redis-backed `RateLimitStore` when instances > 1.
4. CDN in front; catalog + static assets cached as above.
5. Health checks on `/api/health` (DB reachability + tutor mode).
6. Logs/metrics: platform logs first; add structured request logging
   and error tracking (e.g. Sentry) before real traffic, and watch
   p95 latency on `/api/ai/*` separately — it is provider-bound.
7. Backups: managed Postgres point-in-time recovery; test a restore.

## Local / demo mode

No external services: SQLite (`prisma/schema.sqlite.prisma`,
`npm run db:local:setup`) + local tutor. This is for development and
demos, not production concurrency — SQLite serializes writers.

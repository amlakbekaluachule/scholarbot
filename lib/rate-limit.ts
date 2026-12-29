import { NextResponse } from 'next/server'

/**
 * Rate limiting for the API routes that cost money or invite abuse
 * (AI chat, signup, credentials sign-in, enrollment/progress writes).
 *
 * Default store: in-memory sliding window. That is correct for a single
 * instance and for local development, and it keeps the app dependency-free.
 *
 * Scaling out: the limiter talks to a tiny `RateLimitStore` interface, so
 * production can swap in a shared store (Upstash Redis / Redis via
 * `INCR` + `PEXPIRE`, or Vercel KV) without touching route code:
 *
 *   class RedisStore implements RateLimitStore {
 *     async hit(key, windowMs, now) {
 *       const count = await redis.incr(key)
 *       if (count === 1) await redis.pexpire(key, windowMs)
 *       const ttl = await redis.pttl(key)
 *       return { count, resetAt: now + Math.max(ttl, 0) }
 *     }
 *   }
 *
 * With multiple app instances and the in-memory store each instance
 * enforces its own budget, so the effective limit is
 * `limit x instances` — fine as a safety net, not as a billing control.
 * See docs/SCALING.md.
 *
 * Limits are tunable per route group via env, e.g.
 * RATE_LIMIT_AI_PER_MINUTE=20, RATE_LIMIT_AUTH_PER_10_MINUTES=10.
 * Set a limit to 0 to disable that group (not recommended in production).
 */

export interface RateLimitHit {
  /** Requests seen in the current window, including this one. */
  count: number
  /** Epoch ms when the current window resets. */
  resetAt: number
}

export interface RateLimitStore {
  hit(key: string, windowMs: number, now: number): Promise<RateLimitHit>
}

interface Bucket {
  /** Window of the rule that owns this bucket (keys are rule-prefixed). */
  windowMs: number
  stamps: number[]
}

/** Sliding-window in-memory store with opportunistic cleanup. */
export class MemoryRateLimitStore implements RateLimitStore {
  private buckets = new Map<string, Bucket>()
  private lastSweep = 0

  async hit(key: string, windowMs: number, now: number): Promise<RateLimitHit> {
    const cutoff = now - windowMs
    const bucket = this.buckets.get(key) ?? { windowMs, stamps: [] }
    bucket.windowMs = windowMs
    bucket.stamps = bucket.stamps.filter((t) => t > cutoff)
    bucket.stamps.push(now)
    this.buckets.set(key, bucket)

    // Sweep at most once a minute so a flood of distinct keys (e.g. many
    // IPs) cannot grow the map without bound. Each bucket is pruned
    // against *its own* window: rules sharing this store have very
    // different windows (learning 60s, auth 10 minutes), and pruning a
    // long-window bucket with a short-window hit's cutoff would
    // silently reset its count — one learning-endpoint request a
    // minute apart would keep wiping the credential-stuffing budget.
    if (now - this.lastSweep > 60_000) {
      this.lastSweep = now
      for (const [k, v] of this.buckets) {
        const fresh = v.stamps.filter((t) => t > now - v.windowMs)
        if (fresh.length === 0) this.buckets.delete(k)
        else v.stamps = fresh
      }
    }

    return { count: bucket.stamps.length, resetAt: bucket.stamps[0] + windowMs }
  }
}

const globalForRateLimit = globalThis as unknown as {
  rateLimitStore: RateLimitStore | undefined
}

export const rateLimitStore: RateLimitStore =
  globalForRateLimit.rateLimitStore ?? new MemoryRateLimitStore()

if (process.env.NODE_ENV !== 'production') {
  globalForRateLimit.rateLimitStore = rateLimitStore
}

export interface RateLimitRule {
  /** Route-group name, used in the bucket key. */
  name: string
  /** Max requests per window. 0 disables the rule. */
  limit: number
  windowMs: number
}

function envLimit(name: string, fallback: number): number {
  const raw = process.env[name]
  if (raw === undefined) return fallback
  const parsed = Number.parseInt(raw, 10)
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback
}

/** AI chat: the expensive route (OpenAI tokens). Per user when known. */
export const aiRateLimit: RateLimitRule = {
  name: 'ai',
  limit: envLimit('RATE_LIMIT_AI_PER_MINUTE', 20),
  windowMs: 60_000,
}

/** Signup + credentials sign-in: credential-stuffing / spam defence. */
export const authRateLimit: RateLimitRule = {
  name: 'auth',
  limit: envLimit('RATE_LIMIT_AUTH_PER_10_MINUTES', 10),
  windowMs: 10 * 60_000,
}

/**
 * Learning-engine endpoint: pure local compute (no paid API calls), so
 * it gets its own bucket instead of sharing the AI rule above — a
 * client syncing decks or generating study plans at volume would
 * otherwise eat the OpenAI chat budget, and a chatty AI client would
 * starve the learning endpoint. Still bounded: the endpoint runs
 * non-trivial CPU per request (BM25 indexing, plan generation).
 */
export const learningRateLimit: RateLimitRule = {
  name: 'learning',
  limit: envLimit('RATE_LIMIT_LEARNING_PER_MINUTE', 60),
  windowMs: 60_000,
}

/** Authenticated writes (enroll, progress): generous, just anti-loop. */
export const writeRateLimit: RateLimitRule = {
  name: 'write',
  limit: envLimit('RATE_LIMIT_WRITE_PER_MINUTE', 60),
  windowMs: 60_000,
}

/** Public read API (course catalog): CDN-cacheable, still bounded. */
export const publicRateLimit: RateLimitRule = {
  name: 'public',
  limit: envLimit('RATE_LIMIT_PUBLIC_PER_MINUTE', 120),
  windowMs: 60_000,
}

/**
 * Best-effort client identity. Behind a trusted proxy/CDN the first
 * x-forwarded-for entry is the client; direct deployments fall back to
 * a shared bucket rather than trusting spoofable headers blindly in
 * code paths that also key on the authenticated user id.
 */
export function clientKey(request: Request, userId?: string | null): string {
  if (userId) return `user:${userId}`
  const forwarded = request.headers.get('x-forwarded-for')
  if (forwarded) return `ip:${forwarded.split(',')[0].trim()}`
  return `ip:${request.headers.get('x-real-ip') ?? 'unknown'}`
}

export interface RateLimitResult {
  allowed: boolean
  limit: number
  remaining: number
  resetAt: number
  retryAfterSeconds: number
}

export async function checkRateLimit(
  rule: RateLimitRule,
  key: string,
  store: RateLimitStore = rateLimitStore
): Promise<RateLimitResult> {
  const now = Date.now()
  if (rule.limit === 0) {
    return {
      allowed: true,
      limit: 0,
      remaining: Number.POSITIVE_INFINITY,
      resetAt: now + rule.windowMs,
      retryAfterSeconds: 0,
    }
  }
  const { count, resetAt } = await store.hit(
    `${rule.name}:${key}`,
    rule.windowMs,
    now
  )
  return {
    allowed: count <= rule.limit,
    limit: rule.limit,
    remaining: Math.max(0, rule.limit - count),
    resetAt,
    retryAfterSeconds: Math.max(1, Math.ceil((resetAt - now) / 1000)),
  }
}

export function rateLimitHeaders(result: RateLimitResult): HeadersInit {
  if (result.limit === 0) return {}
  return {
    'X-RateLimit-Limit': String(result.limit),
    'X-RateLimit-Remaining': String(result.remaining),
    'X-RateLimit-Reset': String(Math.ceil(result.resetAt / 1000)),
  }
}

/** Standard 429 response with Retry-After, shared by every route. */
export function rateLimitedResponse(result: RateLimitResult): NextResponse {
  return NextResponse.json(
    {
      error: 'Too many requests. Please slow down and try again shortly.',
      retryAfterSeconds: result.retryAfterSeconds,
    },
    {
      status: 429,
      headers: {
        ...rateLimitHeaders(result),
        'Retry-After': String(result.retryAfterSeconds),
      },
    }
  )
}

/**
 * Convenience guard for route handlers:
 *
 *   const limited = await enforceRateLimit(aiRateLimit, request, session.user.id)
 *   if (limited) return limited
 */
export async function enforceRateLimit(
  rule: RateLimitRule,
  request: Request,
  userId?: string | null
): Promise<NextResponse | null> {
  const result = await checkRateLimit(rule, clientKey(request, userId))
  return result.allowed ? null : rateLimitedResponse(result)
}

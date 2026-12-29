/**
 * Tests for the shared rate-limit store (lib/rate-limit).
 *
 * The store is shared by every rule — AI chat (60s), learning (60s),
 * auth (10 minutes) — so the regression that matters most is cross-rule
 * interference: the opportunistic sweep used to prune every bucket
 * with the *triggering* hit's cutoff, so any short-window hit more
 * than a minute after the last sweep silently reset long-window
 * buckets. These tests pin each bucket to its own window.
 */

import { suite, test, equal, ok } from './harness'
import {
  MemoryRateLimitStore,
  checkRateLimit,
  type RateLimitRule,
} from '../lib/rate-limit'

const T0 = Date.UTC(2027, 0, 1)
const AUTH_WINDOW = 10 * 60_000
const SHORT_WINDOW = 60_000

suite('rate-limit store: per-bucket windows', () => {
  test('a short-window sweep does not reset a long-window bucket', async () => {
    const store = new MemoryRateLimitStore()
    // Nine auth attempts inside the 10-minute window.
    for (let i = 0; i < 9; i++) {
      await store.hit('auth:ip:1', AUTH_WINDOW, T0 + i)
    }
    // A learning hit 61s later triggers the once-a-minute sweep.
    await store.hit('learning:ip:2', SHORT_WINDOW, T0 + 61_000)
    // The tenth auth attempt must still see the previous nine.
    const tenth = await store.hit('auth:ip:1', AUTH_WINDOW, T0 + 62_000)
    equal(tenth.count, 10)
    equal(tenth.resetAt, T0 + AUTH_WINDOW)
  })

  test('stamps still expire on their own window', async () => {
    const store = new MemoryRateLimitStore()
    await store.hit('learning:ip:1', SHORT_WINDOW, T0)
    const after = await store.hit('learning:ip:1', SHORT_WINDOW, T0 + 61_000)
    equal(after.count, 1)
    // And the long window keeps stamps a short window would have dropped.
    await store.hit('auth:ip:1', AUTH_WINDOW, T0)
    const authLater = await store.hit('auth:ip:1', AUTH_WINDOW, T0 + 61_000)
    equal(authLater.count, 2)
  })

  test('repeated sweeps keep live buckets and drop dead ones', async () => {
    const store = new MemoryRateLimitStore()
    await store.hit('auth:ip:9', AUTH_WINDOW, T0)
    // Sweeps at +61s and +122s (each short-window hit is >60s after the
    // previous sweep) must not disturb the auth bucket inside its window.
    await store.hit('learning:ip:9', SHORT_WINDOW, T0 + 61_000)
    await store.hit('learning:ip:9', SHORT_WINDOW, T0 + 122_000)
    const auth = await store.hit('auth:ip:9', AUTH_WINDOW, T0 + 123_000)
    equal(auth.count, 2)
    // Once the auth window itself has passed for every stamp, they expire.
    const expired = await store.hit(
      'auth:ip:9',
      AUTH_WINDOW,
      T0 + 123_000 + AUTH_WINDOW + 1
    )
    equal(expired.count, 1)
  })

  test('checkRateLimit enforces the limit against a fresh store', async () => {
    const store = new MemoryRateLimitStore()
    const rule: RateLimitRule = { name: 'test', limit: 2, windowMs: SHORT_WINDOW }
    ok((await checkRateLimit(rule, 'ip:1', store)).allowed)
    ok((await checkRateLimit(rule, 'ip:1', store)).allowed)
    const third = await checkRateLimit(rule, 'ip:1', store)
    equal(third.allowed, false)
    equal(third.remaining, 0)
    ok(third.retryAfterSeconds >= 1)
    // A different key has its own budget.
    ok((await checkRateLimit(rule, 'ip:2', store)).allowed)
  })
})

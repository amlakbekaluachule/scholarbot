/**
 * Minimal zero-dependency test harness for the learning-engine unit tests.
 *
 * The project has no test runner in its dependency tree (no jest/vitest),
 * and the learning engine in `lib/learning/` is deliberately framework-free
 * TypeScript, so tests are plain modules that register cases with `test()`
 * and are executed by `tests/run.ts` through ts-node:
 *
 *     npm test
 *
 * Assertions throw on failure; the runner reports every failure and exits
 * non-zero if any case failed, so this is safe to wire into CI.
 */

export interface TestCase {
  suite: string
  name: string
  fn: () => void | Promise<void>
}

const registry: TestCase[] = []
let currentSuite = '(root)'

export function suite(name: string, body: () => void): void {
  const previous = currentSuite
  currentSuite = name
  body()
  currentSuite = previous
}

export function test(name: string, fn: () => void | Promise<void>): void {
  registry.push({ suite: currentSuite, name, fn })
}

export function getRegisteredTests(): TestCase[] {
  return registry.slice()
}

function fmt(value: unknown): string {
  if (typeof value === 'string') return JSON.stringify(value)
  try {
    const out = JSON.stringify(value)
    return out === undefined ? String(value) : out
  } catch {
    return String(value)
  }
}

export function ok(condition: unknown, message?: string): asserts condition {
  if (!condition) {
    throw new Error(message || `expected truthy value, got ${fmt(condition)}`)
  }
}

export function equal<T>(actual: T, expected: T, message?: string): void {
  if (!Object.is(actual, expected)) {
    throw new Error(
      message || `expected ${fmt(expected)}, got ${fmt(actual)}`
    )
  }
}

export function notEqual<T>(actual: T, expected: T, message?: string): void {
  if (Object.is(actual, expected)) {
    throw new Error(message || `expected value different from ${fmt(expected)}`)
  }
}

export function deepEqual(actual: unknown, expected: unknown, message?: string): void {
  const a = JSON.stringify(actual)
  const e = JSON.stringify(expected)
  if (a !== e) {
    throw new Error(message || `deep equality failed:\n  expected: ${e}\n  actual:   ${a}`)
  }
}

/** Floating-point comparison with absolute tolerance. */
export function approx(actual: number, expected: number, tolerance = 1e-9, message?: string): void {
  if (!(Math.abs(actual - expected) <= tolerance)) {
    throw new Error(
      message || `expected ${actual} to be within ${tolerance} of ${expected}`
    )
  }
}

/** Floating-point comparison with relative tolerance (falls back to absolute near zero). */
export function approxRel(actual: number, expected: number, relTol = 1e-6, message?: string): void {
  const scale = Math.max(1, Math.abs(expected))
  if (!(Math.abs(actual - expected) <= relTol * scale)) {
    throw new Error(
      message || `expected ${actual} to be within ${relTol} (relative) of ${expected}`
    )
  }
}

export function throws(fn: () => void, message?: string): void {
  let threw = false
  try {
    fn()
  } catch {
    threw = true
  }
  if (!threw) throw new Error(message || 'expected function to throw')
}

export function includes(haystack: string, needle: string, message?: string): void {
  if (!haystack.includes(needle)) {
    throw new Error(message || `expected ${fmt(haystack)} to include ${fmt(needle)}`)
  }
}

export function isInRange(value: number, lo: number, hi: number, message?: string): void {
  if (!(value >= lo && value <= hi)) {
    throw new Error(message || `expected ${value} to be in [${lo}, ${hi}]`)
  }
}

/** Deterministic pseudo-random generator (mulberry32) for simulation tests. */
export function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Run every registered test; returns the number of failures. */
export async function runAll(): Promise<number> {
  const cases = getRegisteredTests()
  let passed = 0
  const failures: { testCase: TestCase; error: unknown }[] = []
  let lastSuite = ''
  for (const testCase of cases) {
    if (testCase.suite !== lastSuite) {
      lastSuite = testCase.suite
      console.log(`\n${testCase.suite}`)
    }
    try {
      await testCase.fn()
      passed += 1
      console.log(`  ok    ${testCase.name}`)
    } catch (error) {
      failures.push({ testCase, error })
      console.log(`  FAIL  ${testCase.name}`)
    }
  }
  console.log(`\n${passed} passed, ${failures.length} failed, ${cases.length} total`)
  for (const { testCase, error } of failures) {
    console.error(`\n--- FAIL: ${testCase.suite} > ${testCase.name}`)
    console.error(error instanceof Error ? error.stack || error.message : error)
  }
  return failures.length
}

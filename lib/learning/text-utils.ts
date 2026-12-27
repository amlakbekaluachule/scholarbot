/**
 * Shared text primitives for the learning engine: a deterministic RNG,
 * tokenisation, and the stopword list. Kept dependency-free and identical
 * in behaviour across the SRS, retrieval, and analytics modules so that a
 * term means the same thing everywhere in the engine.
 */

/** Deterministic pseudo-random generator (mulberry32). Same seed, same stream. */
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

export const STOPWORDS = new Set(
  (
    'a an the and or but if then else of at by for with about into through ' +
    'after over between out against during without before under around among ' +
    'i you he she it we they me him her us them my your his its our their ' +
    'what why how when where which who whom whose is are was were be been ' +
    'being do does did done have has had having can could should would may ' +
    'might must shall will just this that these those there here as to ' +
    'from in on not no yes so than too very it is are was were be been'
  ).split(' ')
)

/**
 * Lower-case word tokens: letters/digits with internal apostrophes kept
 * ("don't" stays one token). Length-1 tokens are dropped unless numeric.
 */
export function tokenize(text: string): string[] {
  const raw = text.toLowerCase().match(/[a-z0-9]+(?:'[a-z]+)?/g) || []
  return raw.filter((t) => t.length > 1 || /[0-9]/.test(t))
}

/** Content tokens: tokenize() minus stopwords. Used for indexing/scoring. */
export function contentTokens(text: string): string[] {
  return tokenize(text).filter((t) => !STOPWORDS.has(t))
}

/** Term-frequency map over content tokens. */
export function termFrequencies(text: string): Map<string, number> {
  const tf = new Map<string, number>()
  for (const token of contentTokens(text)) {
    tf.set(token, (tf.get(token) || 0) + 1)
  }
  return tf
}

/** Jaccard similarity of two token sets; 0 when both are empty. */
export function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 0
  let intersection = 0
  for (const token of a) if (b.has(token)) intersection += 1
  return intersection / (a.size + b.size - intersection)
}

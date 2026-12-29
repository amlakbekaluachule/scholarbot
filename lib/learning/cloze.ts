/**
 * Cloze (fill-in-the-blank) question generation from study documents.
 *
 * `quiz.ts` already blanks the defined term out of its own definition
 * sentence. This module is the more demanding generator a learner
 * pointing it at their *own notes* needs:
 *
 *  - Key terms are discovered three ways, in decreasing confidence:
 *    terms the document explicitly defines (`extractTerms`), terms the
 *    author emphasised with markdown bold, and capitalised phrases the
 *    document repeats (the terms a note-taker keeps coming back to are
 *    the terms worth testing).
 *  - Any sentence containing a key term can host a question — not just
 *    definition sentences — so questions probe whether the learner can
 *    use the term in context, not only recite its definition.
 *  - Every question carries multiple-choice distractors drawn from the
 *    *same document's* other key terms, ranked by similarity to the
 *    answer (same shape, shared vocabulary), so the wrong options are
 *    plausible rather than filler from another subject.
 *  - Quality filters run before anything is emitted, and every rejection
 *    is counted in the result stats: sentences that are too short to
 *    carry context or too long to read as a question, sentences where
 *    the term appears twice (masking one occurrence leaks the other),
 *    duplicate prompts, terms with too few plausible distractors, and
 *    per-term caps so one repeated term cannot flood the set.
 *  - Grounding is structural: an item's `source` is the verbatim source
 *    sentence, and the answer is the exact phrase masked out of it, so
 *    an answer can always be checked against the document.
 *
 * Deterministic for a given seed, like the rest of the engine.
 */

import { extractTerms, splitSentences } from './quiz'
import { contentTokens, rng } from './text-utils'

export interface ClozeDocument {
  id: string
  title: string
  text: string
}

export type KeyTermSource = 'definition' | 'emphasis' | 'repeated-phrase'

export interface KeyTerm {
  term: string
  source: KeyTermSource
  /** Whole-phrase occurrences in the document (case-insensitive). */
  occurrences: number
}

export interface ClozeQuestion {
  id: string
  documentId: string
  documentTitle: string
  /** Sentence with the key term replaced by `_____`. */
  prompt: string
  /** The masked key term, exactly as written in the source. */
  answer: string
  /** Answer plus distractors, deterministically shuffled. */
  choices: string[]
  answerIndex: number
  /** Verbatim source sentence the question was built from. */
  source: string
  termSource: KeyTermSource
}

export interface ClozeFilterStats {
  /** Sentences considered as hosts for a key term. */
  candidates: number
  /** Host sentence shorter than the minimum or longer than the maximum. */
  badSentenceLength: number
  /** Key term occurred more than once in the host sentence. */
  termRepeatedInSentence: number
  /** Prompt already emitted (same sentence reached via another term). */
  duplicatePrompt: number
  /** Fewer than the minimum number of usable distractors in the document. */
  insufficientDistractors: number
  /** Term already produced its per-term quota of questions. */
  perTermCap: number
}

export interface ClozeResult {
  questions: ClozeQuestion[]
  keyTerms: KeyTerm[]
  stats: ClozeFilterStats
}

export interface ClozeOptions {
  /** Deterministic seed for choice shuffling. Default 1. */
  seed?: number
  /** Total choices per question (answer + distractors). Default 4. */
  choicesPerItem?: number
  /** Minimum distractors for a question to be worth emitting. Default 2. */
  minDistractors?: number
  /** Max questions per key term. Default 2. */
  maxPerTerm?: number
  /** Max questions across all documents. Default 24. */
  maxItems?: number
  /** Host sentence word-count window. Defaults 6..40. */
  minSentenceWords?: number
  maxSentenceWords?: number
}

const BLANK = '_____'
const CONNECTORS = new Set(['of', 'the', 'and', 'for', 'in', 'on'])

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Case-insensitive whole-phrase occurrence count. */
function countOccurrences(text: string, phrase: string): number {
  const matches = text.match(new RegExp(`\\b${escapeRegExp(phrase)}\\b`, 'gi'))
  return matches ? matches.length : 0
}

/** All case-insensitive whole-phrase match offsets in a sentence. */
function occurrencesIn(sentence: string, phrase: string): number[] {
  const offsets: number[] = []
  const regex = new RegExp(`\\b${escapeRegExp(phrase)}\\b`, 'gi')
  let match: RegExpExecArray | null
  while ((match = regex.exec(sentence)) !== null) offsets.push(match.index)
  return offsets
}

interface PhraseCandidate {
  phrase: string
  count: number
  marked: number
}

/**
 * Phrase shape: capitalised words (or acronyms), optionally joined by a
 * connector ("Bank of America"), optionally ending in ONE lowercase head
 * noun ("Krebs cycle"). Anything else — "Calvin cycle fixes", where a
 * verb trails the noun — is a sentence fragment, not a term.
 */
function hasPhraseShape(slice: string[]): boolean {
  const isMarkedWord = (w: string) => /^[A-Z]/.test(w) || (/^[A-Z0-9]{2,}$/.test(w) && w.length <= 6)
  if (!isMarkedWord(slice[0])) return false
  for (let i = 1; i < slice.length; i++) {
    const w = slice[i]
    if (isMarkedWord(w)) continue
    if (CONNECTORS.has(w.toLowerCase()) && i < slice.length - 1 && isMarkedWord(slice[i + 1])) {
      continue
    }
    // A single trailing lowercase word (the head noun) is the only
    // lowercase ending allowed.
    if (i === slice.length - 1) continue
    return false
  }
  return true
}

/**
 * Repeated capitalised phrases: word n-grams (1–3 words) that occur at
 * least twice and at least once "marked" — capitalised mid-sentence, or
 * an all-caps acronym — so ordinary sentence-initial capitalisation does
 * not manufacture key terms out of common words.
 */
function repeatedPhrases(text: string): PhraseCandidate[] {
  const counts = new Map<string, PhraseCandidate & { display: string }>()
  for (const sentence of splitSentences(text)) {
    const words = sentence.split(/\s+/).filter(Boolean)
    const clean = words.map((w) => w.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9'-]+$/g, ''))
    for (let n = 1; n <= 3; n++) {
      for (let i = 0; i + n <= clean.length; i++) {
        const slice = clean.slice(i, i + n)
        if (slice.some((w) => w.length === 0)) continue
        if (CONNECTORS.has(slice[0].toLowerCase()) || CONNECTORS.has(slice[n - 1].toLowerCase())) {
          continue
        }
        if (n > 1 && !hasPhraseShape(slice)) continue
        const key = slice.join(' ').toLowerCase()
        // Marked = the phrase *starts* with a capitalised word (or an
        // all-caps acronym) away from the sentence start, where
        // capitalisation is a choice rather than a sentence rule. Later
        // words may be lowercase ("Krebs cycle").
        const markedHere =
          i > 0 && (/^[A-Z]/.test(slice[0]) || (/^[A-Z0-9]{2,}$/.test(slice[0]) && slice[0].length <= 6))
        const entry = counts.get(key) ?? { phrase: key, count: 0, marked: 0, display: slice.join(' ') }
        entry.count += 1
        if (markedHere) entry.marked += 1
        counts.set(key, entry)
      }
    }
  }
  const candidates = [...counts.values()].filter((c) => c.count >= 2 && c.marked >= 1)
  // Prefer longer phrases, then more frequent ones; drop a shorter phrase
  // that only ever appears inside an accepted longer one. Comparisons run
  // on the lowercase key on both sides — the map key is lowercase while
  // `display` preserves the written capitalisation, and comparing across
  // the two silently never matches.
  candidates.sort(
    (x, y) =>
      y.phrase.split(' ').length - x.phrase.split(' ').length ||
      y.count - x.count ||
      (x.phrase < y.phrase ? -1 : 1)
  )
  const accepted: PhraseCandidate[] = []
  const acceptedKeys: string[] = []
  for (const candidate of candidates) {
    const subsumed = acceptedKeys.some(
      (key, i) => key.includes(candidate.phrase) && accepted[i].count >= candidate.count
    )
    if (!subsumed) {
      accepted.push({ phrase: candidate.display, count: candidate.count, marked: candidate.marked })
      acceptedKeys.push(candidate.phrase)
    }
  }
  return accepted
}

/**
 * Discover a document's key terms. Definition terms come first (document
 * order), then emphasised terms, then repeated phrases (most frequent
 * first). A term discovered two ways keeps the higher-confidence source.
 */
export function discoverKeyTerms(text: string): KeyTerm[] {
  const byKey = new Map<string, KeyTerm>()
  const add = (rawTerm: string, source: KeyTermSource) => {
    // Definition mining sometimes captures a leading article into the
    // term ("The cell membrane", "A chromosome"); the article is sentence
    // grammar, not part of the term, and masking it would blank the
    // wrong span.
    const term =
      rawTerm.split(' ').length > 1 ? rawTerm.replace(/^(a|an|the)\s+/i, '') : rawTerm
    const key = term.toLowerCase()
    if (key.length < 3) return
    const existing = byKey.get(key)
    if (existing) {
      if (existing.source === 'repeated-phrase' && source !== 'repeated-phrase') {
        existing.source = source
      }
      return
    }
    byKey.set(key, { term, source, occurrences: countOccurrences(text, term) })
  }
  for (const { term } of extractTerms(text)) add(term, 'definition')
  for (const match of text.matchAll(/\*\*([^*]{2,60})\*\*/g)) {
    add(match[1].replace(/\s+/g, ' ').trim(), 'emphasis')
  }
  const phrases = repeatedPhrases(text)
  phrases.sort((a, b) => b.count - a.count || (a.phrase < b.phrase ? -1 : 1))
  for (const { phrase } of phrases) add(phrase, 'repeated-phrase')
  return [...byKey.values()]
}

/**
 * Similarity between the answer term and a distractor candidate: same
 * word count and shared vocabulary make a distractor plausible; wildly
 * different lengths make it a giveaway. Higher is more plausible.
 */
function distractorScore(answer: KeyTerm, candidate: KeyTerm): number {
  let score = 0
  if (answer.term.split(' ').length === candidate.term.split(' ').length) score += 2
  if (answer.source === candidate.source) score += 1
  const answerTokens = new Set(contentTokens(answer.term))
  for (const token of contentTokens(candidate.term)) {
    if (answerTokens.has(token)) score += 1
  }
  const maxLen = Math.max(answer.term.length, candidate.term.length)
  score -= Math.abs(answer.term.length - candidate.term.length) / maxLen
  return score
}

/**
 * Generate cloze questions from documents. Questions are emitted in
 * document order, key-term confidence order within a document. See the
 * module header for the filter list; `stats` reports every rejection so
 * a small yield is explainable rather than mysterious.
 */
export function generateClozeQuestions(
  documents: ClozeDocument[],
  options: ClozeOptions = {}
): ClozeResult {
  const rand = rng(options.seed ?? 1)
  const choicesPerItem = options.choicesPerItem ?? 4
  const minDistractors = options.minDistractors ?? 2
  const maxPerTerm = options.maxPerTerm ?? 2
  const maxItems = options.maxItems ?? 24
  const minWords = options.minSentenceWords ?? 6
  const maxWords = options.maxSentenceWords ?? 40
  if (choicesPerItem < 2) throw new Error('generateClozeQuestions: choicesPerItem must be >= 2')
  if (minDistractors < 1 || minDistractors > choicesPerItem - 1) {
    throw new Error('generateClozeQuestions: minDistractors must be in [1, choicesPerItem - 1]')
  }

  const stats: ClozeFilterStats = {
    candidates: 0,
    badSentenceLength: 0,
    termRepeatedInSentence: 0,
    duplicatePrompt: 0,
    insufficientDistractors: 0,
    perTermCap: 0,
  }
  const questions: ClozeQuestion[] = []
  const allKeyTerms: KeyTerm[] = []
  const seenPrompts = new Set<string>()

  for (const doc of documents) {
    if (questions.length >= maxItems) break
    const keyTerms = discoverKeyTerms(doc.text)
    allKeyTerms.push(...keyTerms)
    const sentences = splitSentences(doc.text)
    const perTermCount = new Map<string, number>()
    let docIndex = 0

    for (const keyTerm of keyTerms) {
      if (questions.length >= maxItems) break
      // Distractor pool for this answer: the document's other key terms,
      // excluding anything that overlaps the answer as a substring (a
      // "cell" / "cell membrane" pair makes the question ambiguous).
      const pool = keyTerms.filter((candidate) => {
        if (candidate.term.toLowerCase() === keyTerm.term.toLowerCase()) return false
        const a = keyTerm.term.toLowerCase()
        const c = candidate.term.toLowerCase()
        return !a.includes(c) && !c.includes(a)
      })

      for (const sentence of sentences) {
        if (questions.length >= maxItems) break
        const offsets = occurrencesIn(sentence, keyTerm.term)
        if (offsets.length === 0) continue
        stats.candidates += 1
        if ((perTermCount.get(keyTerm.term.toLowerCase()) ?? 0) >= maxPerTerm) {
          stats.perTermCap += 1
          continue
        }
        const wordCount = sentence.split(/\s+/).filter(Boolean).length
        if (wordCount < minWords || wordCount > maxWords) {
          stats.badSentenceLength += 1
          continue
        }
        if (offsets.length > 1) {
          stats.termRepeatedInSentence += 1
          continue
        }
        const start = offsets[0]
        const written = sentence.slice(start, start + keyTerm.term.length)
        const prompt = sentence.slice(0, start) + BLANK + sentence.slice(start + keyTerm.term.length)
        const promptKey = prompt.toLowerCase()
        if (seenPrompts.has(promptKey)) {
          stats.duplicatePrompt += 1
          continue
        }
        // Distractors must not appear in the host sentence (they would be
        // visible in the prompt, giving themselves away or creating a
        // second defensible answer).
        const usable = pool.filter(
          (candidate) => occurrencesIn(sentence, candidate.term).length === 0
        )
        if (usable.length < minDistractors) {
          stats.insufficientDistractors += 1
          continue
        }
        const distractors = usable
          .slice()
          .sort(
            (x, y) =>
              distractorScore(keyTerm, y) - distractorScore(keyTerm, x) ||
              (x.term < y.term ? -1 : 1)
          )
          .slice(0, choicesPerItem - 1)
          .map((d) => d.term)
        const choices = [written, ...distractors]
        // Deterministic Fisher-Yates shuffle with the seeded stream.
        for (let i = choices.length - 1; i > 0; i--) {
          const j = Math.floor(rand() * (i + 1))
          ;[choices[i], choices[j]] = [choices[j], choices[i]]
        }
        seenPrompts.add(promptKey)
        perTermCount.set(keyTerm.term.toLowerCase(), (perTermCount.get(keyTerm.term.toLowerCase()) ?? 0) + 1)
        docIndex += 1
        questions.push({
          id: `cloze-${doc.id}-${docIndex}`,
          documentId: doc.id,
          documentTitle: doc.title,
          prompt,
          answer: written,
          choices,
          answerIndex: choices.indexOf(written),
          source: sentence,
          termSource: keyTerm.source,
        })
      }
    }
  }

  return { questions, keyTerms: allKeyTerms, stats }
}

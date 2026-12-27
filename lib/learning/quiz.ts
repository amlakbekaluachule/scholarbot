/**
 * Quiz and flashcard generation from study material.
 *
 * The tutor works from uploaded/assigned study text (see `retrieval.ts`
 * for how that text is indexed). This module mines the text for the
 * structures study material actually contains — term definitions and
 * factual sentences — and turns them into three item types:
 *
 *  - `flashcard`: front = term, back = definition;
 *  - `cloze`: a sentence with its key term blanked out;
 *  - `mcq`: "which term matches this definition?" with distractors drawn
 *    from the other terms mined from the same document.
 *
 * Generation is extractive, never generative: every answer is a verbatim
 * term or sentence from the source, so an item can always be traced back
 * to the passage it came from. Given the same seed, output is identical —
 * tests (and students regenerating a deck) rely on that determinism.
 */

import { rng } from './text-utils'

export interface StudyTerm {
  term: string
  definition: string
  /** The full source sentence the pair was mined from. */
  sourceSentence: string
}

export type QuizItemType = 'flashcard' | 'cloze' | 'mcq'

export interface QuizItem {
  id: string
  type: QuizItemType
  /** Question side of the item. Cloze prompts contain a `_____` blank. */
  prompt: string
  /** The correct answer (a term for mcq/flashcard, the blanked term for cloze). */
  answer: string
  /** Answer options for mcq items; undefined for flashcard/cloze. */
  choices?: string[]
  /** Verbatim source sentence the item was generated from. */
  source: string
  /** Concept tag when the source material names one; see `tagOf`. */
  concept?: string
}

const BLANK = '_____'

/** Split running text into sentences (shared shape with the tutor). */
export function splitSentences(text: string): string[] {
  return text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"(*])/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
}

const DEFINITION_PATTERNS: { regex: RegExp; termGroup: number; defGroup: number }[] = [
  // "**Photosynthesis** is the process by which ..." (markdown bold term)
  { regex: /^\*\*([^*]{2,60})\*\*\s*(?:is|are|refers to)\s+(.+)$/i, termGroup: 1, defGroup: 2 },
  // "Photosynthesis: the process by which ..."
  { regex: /^([A-Z][A-Za-z0-9 ,&'()-]{1,60}?):\s+(.{10,})$/, termGroup: 1, defGroup: 2 },
  // "Photosynthesis is the process by which ..."
  { regex: /^([A-Z][A-Za-z0-9 ,&'()-]{1,60}?)\s+(?:is|are)\s+(?:a|an|the)\s+(.{8,})$/, termGroup: 1, defGroup: 2 },
  // "The mitochondria is known as the powerhouse ..." -> term after article
  { regex: /^The\s+([A-Za-z][A-Za-z0-9 ,&'()-]{1,50}?)\s+is\s+(.{10,})$/, termGroup: 1, defGroup: 2 },
]

function cleanTerm(raw: string): string {
  return raw.replace(/\s+/g, ' ').replace(/[.:;,\s]+$/, '').trim()
}

function cleanDefinition(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim()
}

/**
 * Mine term/definition pairs from study text. A term is only accepted when
 * its definition is substantive (>= 3 words) and the term itself is short
 * (<= 5 words) — long "terms" are almost always mis-parsed sentences.
 * Duplicate terms keep their first (usually most canonical) definition.
 */
export function extractTerms(text: string): StudyTerm[] {
  const terms: StudyTerm[] = []
  const seen = new Set<string>()
  for (const sentence of splitSentences(text)) {
    for (const { regex, termGroup, defGroup } of DEFINITION_PATTERNS) {
      const match = sentence.match(regex)
      if (!match) continue
      const term = cleanTerm(match[termGroup])
      const definition = cleanDefinition(match[defGroup])
      const key = term.toLowerCase()
      if (
        term.length >= 2 &&
        term.split(' ').length <= 5 &&
        definition.split(' ').length >= 3 &&
        !seen.has(key)
      ) {
        seen.add(key)
        terms.push({ term, definition, sourceSentence: sentence })
      }
      break
    }
  }
  return terms
}

function shuffle<T>(items: T[], rand: () => number): T[] {
  const out = items.slice()
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

/** Concept tag: the capitalised head noun of a term, lower-cased. */
export function tagOf(term: string): string {
  return term.toLowerCase()
}

export interface GenerateOptions {
  /** Deterministic seed for distractor selection/shuffling. Default 1. */
  seed?: number
  /** Distractors per MCQ item (total choices = this + 1). Default 3. */
  distractors?: number
  /** Item types to emit. Default: all three. */
  types?: QuizItemType[]
}

/**
 * Generate a full item set from study text: one flashcard per term, one
 * cloze per definition sentence, and one MCQ per term (when at least two
 * terms exist to draw distractors from). Item ids are stable for a given
 * document: `term-<slug>`, `cloze-<n>`, `mcq-<slug>`.
 */
export function generateQuiz(text: string, options: GenerateOptions = {}): QuizItem[] {
  const rand = rng(options.seed ?? 1)
  const distractorCount = options.distractors ?? 3
  const types = new Set(options.types ?? ['flashcard', 'cloze', 'mcq'])
  const terms = extractTerms(text)
  const items: QuizItem[] = []

  const slug = (term: string) =>
    term.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')

  if (types.has('flashcard')) {
    for (const { term, definition, sourceSentence } of terms) {
      items.push({
        id: `term-${slug(term)}`,
        type: 'flashcard',
        prompt: term,
        answer: definition,
        source: sourceSentence,
        concept: tagOf(term),
      })
    }
  }

  if (types.has('cloze')) {
    let n = 0
    for (const { term, sourceSentence } of terms) {
      const idx = sourceSentence.toLowerCase().indexOf(term.toLowerCase())
      if (idx < 0) continue
      n += 1
      const prompt =
        sourceSentence.slice(0, idx) + BLANK + sourceSentence.slice(idx + term.length)
      items.push({
        id: `cloze-${n}`,
        type: 'cloze',
        prompt,
        answer: term,
        source: sourceSentence,
        concept: tagOf(term),
      })
    }
  }

  if (types.has('mcq') && terms.length >= 2) {
    for (const target of terms) {
      const pool = terms.filter((t) => t.term !== target.term).map((t) => t.term)
      const distractors = shuffle(pool, rand).slice(0, Math.min(distractorCount, pool.length))
      const choices = shuffle([target.term, ...distractors], rand)
      items.push({
        id: `mcq-${slug(target.term)}`,
        type: 'mcq',
        prompt: `Which term is defined as: ${target.definition}`,
        answer: target.term,
        choices,
        source: target.sourceSentence,
        concept: tagOf(target.term),
      })
    }
  }

  return items
}

/**
 * Grade a free-text response against an item's answer. Normalises case,
 * punctuation and surrounding whitespace; for cloze/flashcard items an
 * answer is also accepted when it contains the expected term as a whole
 * phrase (students often answer in a sentence). MCQ answers must match
 * the chosen option exactly after normalisation.
 */
export function gradeResponse(item: QuizItem, response: string): boolean {
  const norm = (s: string) =>
    s.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim()
  const expected = norm(item.answer)
  const given = norm(response)
  if (given === expected) return true
  if (item.type === 'mcq') return false
  if (!expected) return false
  return new RegExp(`(^|\\s)${expected.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\s|$)`).test(given)
}

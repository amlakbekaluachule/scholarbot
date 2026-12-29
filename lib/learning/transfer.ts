/**
 * Cross-deck transfer report.
 *
 * Learners rarely meet a concept in exactly one place: the Krebs cycle
 * shows up in the Biology 101 deck, the honours course, and the exam
 * review set, and each deck keeps its own practice history. Per-deck
 * views hide the two things a learner most needs to know:
 *
 *  1. What is my *overall* mastery of this concept, pooling all the
 *     evidence everywhere I have practised it?
 *  2. Where is that evidence going stale — a deck I have not touched in
 *     weeks, whose cards are quietly being forgotten even while another
 *     deck keeps the concept warm?
 *
 * This module aggregates `DeckConceptEvidence` records (one per concept
 * per deck) into one view per concept. Concepts are matched across
 * decks by a normalised key (case, punctuation and spacing ignored), so
 * "Krebs Cycle", "krebs-cycle" and "Krebs  cycle" are the same concept.
 *
 * Aggregation choices, stated plainly:
 *  - Accuracy is pooled (sum of correct over sum of attempts) and
 *    reported with its Wilson lower bound, so a 2/2 in a small deck does
 *    not outrank a 38/40 in a big one.
 *  - The mastery estimate is the attempts-weighted mean of per-deck BKT
 *    estimates when any deck provides one (`masteryBasis:
 *    'bkt-weighted'`); decks without an estimate are excluded from that
 *    mean rather than silently treated as zero. When no deck provides
 *    one, the estimate falls back to the Wilson lower bound of pooled
 *    accuracy (`masteryBasis: 'accuracy-floor'`) — a conservative floor,
 *    labelled as such.
 *  - A deck slice is *stale* when its last practice is at least
 *    `staleAfterDays` old. A concept's status is 'stale-risk' whenever
 *    any of its decks is stale: that is precisely the transfer gap this
 *    report exists to surface, and it outranks the strength labels.
 */

import { wilsonInterval } from './analytics'
import { DAY_MS } from './srs'

export interface DeckConceptEvidence {
  deckId: string
  deckTitle: string
  /** Concept name as written in that deck; matching is normalised. */
  concept: string
  attempts: number
  correct: number
  /** Most recent practice of this concept in this deck, ms epoch. */
  lastSeenAt: number
  /** Per-deck BKT mastery estimate, when the deck tracks one. */
  pLearned?: number
}

export interface DeckConceptSlice {
  deckId: string
  deckTitle: string
  attempts: number
  correct: number
  accuracy: number
  lastSeenAt: number
  daysSinceSeen: number
  stale: boolean
}

export type TransferStatus = 'strong' | 'developing' | 'weak' | 'stale-risk'

export interface ConceptTransferView {
  /** Normalised matching key. */
  key: string
  /** Display name: the most frequently written form of the concept. */
  concept: string
  decks: DeckConceptSlice[]
  deckCount: number
  totalAttempts: number
  totalCorrect: number
  pooledAccuracy: number
  /** Wilson lower bound of the pooled accuracy. */
  wilsonLower: number
  masteryEstimate: number
  masteryBasis: 'bkt-weighted' | 'accuracy-floor'
  /** Freshest lastSeenAt across decks. */
  lastSeenAt: number
  staleDeckIds: string[]
  status: TransferStatus
  /** One-line learner-facing summary. */
  summary: string
}

export interface TransferOptions {
  /** Current time, ms epoch (injected for determinism/testability). */
  now: number
  /** A deck slice at least this many days old counts as stale. Default 14. */
  staleAfterDays?: number
  /** Only report concepts appearing in at least two decks. Default false. */
  sharedOnly?: boolean
}

/** Normalise a concept name for cross-deck matching. */
export function normalizeConceptKey(concept: string): string {
  return concept
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function checkEvidence(ev: DeckConceptEvidence): void {
  if (!(ev.attempts >= 0) || !Number.isFinite(ev.attempts)) {
    throw new Error(`transfer: attempts must be a finite number >= 0, got ${ev.attempts}`)
  }
  if (!(ev.correct >= 0 && ev.correct <= ev.attempts)) {
    throw new Error(
      `transfer: correct must be in [0, attempts], got ${ev.correct} of ${ev.attempts}`
    )
  }
  if (!Number.isFinite(ev.lastSeenAt)) {
    throw new Error(`transfer: lastSeenAt must be finite, got ${ev.lastSeenAt}`)
  }
  if (ev.pLearned !== undefined && !(ev.pLearned >= 0 && ev.pLearned <= 1)) {
    throw new Error(`transfer: pLearned must be in [0, 1], got ${ev.pLearned}`)
  }
  if (normalizeConceptKey(ev.concept) === '') {
    throw new Error(`transfer: concept name is empty after normalisation: ${JSON.stringify(ev.concept)}`)
  }
}

/**
 * Aggregate per-deck evidence into one transfer view per concept,
 * shared concepts first (most decks, then most attempts), so the
 * concepts with transfer risk surface at the top.
 */
export function buildTransferReport(
  evidence: DeckConceptEvidence[],
  options: TransferOptions
): ConceptTransferView[] {
  const staleAfterDays = options.staleAfterDays ?? 14
  if (!(staleAfterDays > 0)) {
    throw new Error(`transfer: staleAfterDays must be > 0, got ${staleAfterDays}`)
  }
  const staleMs = staleAfterDays * DAY_MS

  const groups = new Map<string, DeckConceptEvidence[]>()
  for (const ev of evidence) {
    checkEvidence(ev)
    const key = normalizeConceptKey(ev.concept)
    const list = groups.get(key) ?? []
    list.push(ev)
    groups.set(key, list)
  }

  const views: ConceptTransferView[] = []
  for (const [key, list] of groups) {
    // Merge duplicate (concept, deck) records defensively: sum the
    // counts, keep the freshest sighting and the latest BKT estimate.
    const byDeck = new Map<string, DeckConceptEvidence>()
    for (const ev of list) {
      const existing = byDeck.get(ev.deckId)
      if (!existing) {
        byDeck.set(ev.deckId, { ...ev })
      } else {
        existing.attempts += ev.attempts
        existing.correct += ev.correct
        existing.lastSeenAt = Math.max(existing.lastSeenAt, ev.lastSeenAt)
        if (ev.pLearned !== undefined) existing.pLearned = ev.pLearned
      }
    }
    const merged = [...byDeck.values()]
    if (options.sharedOnly && merged.length < 2) continue

    const displayCounts = new Map<string, number>()
    for (const ev of list) {
      displayCounts.set(ev.concept, (displayCounts.get(ev.concept) ?? 0) + ev.attempts)
    }
    const concept = [...displayCounts.entries()].sort(
      (a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)
    )[0][0]

    const decks: DeckConceptSlice[] = merged
      .map((ev) => {
        const ageMs = Math.max(0, options.now - ev.lastSeenAt)
        return {
          deckId: ev.deckId,
          deckTitle: ev.deckTitle,
          attempts: ev.attempts,
          correct: ev.correct,
          accuracy: ev.attempts > 0 ? ev.correct / ev.attempts : 0,
          lastSeenAt: ev.lastSeenAt,
          daysSinceSeen: Math.floor(ageMs / DAY_MS),
          stale: ageMs >= staleMs,
        }
      })
      .sort((a, b) => b.lastSeenAt - a.lastSeenAt)

    const totalAttempts = merged.reduce((s, ev) => s + ev.attempts, 0)
    const totalCorrect = merged.reduce((s, ev) => s + ev.correct, 0)
    const pooledAccuracy = totalAttempts > 0 ? totalCorrect / totalAttempts : 0
    const { lower } = wilsonInterval(totalCorrect, totalAttempts)

    const withEstimate = merged.filter((ev) => ev.pLearned !== undefined)
    let masteryEstimate: number
    let masteryBasis: ConceptTransferView['masteryBasis']
    if (withEstimate.length > 0) {
      const weightSum = withEstimate.reduce((s, ev) => s + ev.attempts, 0)
      masteryEstimate =
        weightSum > 0
          ? withEstimate.reduce((s, ev) => s + (ev.pLearned as number) * ev.attempts, 0) / weightSum
          : withEstimate.reduce((s, ev) => s + (ev.pLearned as number), 0) / withEstimate.length
      masteryBasis = 'bkt-weighted'
    } else {
      masteryEstimate = lower
      masteryBasis = 'accuracy-floor'
    }

    const staleDeckIds = decks.filter((d) => d.stale).map((d) => d.deckId)
    const status: TransferStatus =
      staleDeckIds.length > 0
        ? 'stale-risk'
        : lower >= 0.7
          ? 'strong'
          : lower >= 0.4
            ? 'developing'
            : 'weak'

    const staleTitles = decks.filter((d) => d.stale).map((d) => d.deckTitle)
    const summary =
      status === 'stale-risk'
        ? `Practised in ${merged.length} decks, but going stale in ${staleTitles.join(', ')} — ` +
          `refresh it there before the transfer fades.`
        : status === 'strong'
          ? `Consistently strong across ${merged.length} deck(s): ${totalCorrect}/${totalAttempts} correct pooled.`
          : status === 'developing'
            ? `Developing across ${merged.length} deck(s): ${totalCorrect}/${totalAttempts} correct pooled, still consolidating.`
            : `Weak across ${merged.length} deck(s): ${totalCorrect}/${totalAttempts} correct pooled — needs focused work.`

    views.push({
      key,
      concept,
      decks,
      deckCount: merged.length,
      totalAttempts,
      totalCorrect,
      pooledAccuracy,
      wilsonLower: lower,
      masteryEstimate,
      masteryBasis,
      lastSeenAt: Math.max(...merged.map((ev) => ev.lastSeenAt)),
      staleDeckIds,
      status,
      summary,
    })
  }

  views.sort(
    (a, b) =>
      b.deckCount - a.deckCount ||
      b.totalAttempts - a.totalAttempts ||
      (a.concept < b.concept ? -1 : 1)
  )
  return views
}

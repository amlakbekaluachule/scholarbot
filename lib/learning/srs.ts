/**
 * Spaced-repetition engine (SM-2 variant).
 *
 * ScholarBot's tutor sessions generate flashcards and quiz items (see
 * `quiz.ts`); this module decides *when* each card comes back. It is a
 * faithful implementation of the SM-2 algorithm (Wozniak, 1990) with the
 * adjustments most production systems layer on top of it:
 *
 *  - an ease-factor floor of 1.3 and a cap of 2.8, so a card can neither
 *    collapse into "ease hell" nor run away to absurd intervals;
 *  - an explicit lapse path: a failed review (grade < 3) sends the card
 *    back to a 1-day relearning interval and counts a lapse, instead of
 *    SM-2's original behaviour of merely restarting the repetition count;
 *  - a maximum interval of 365 days, so "learned forever" cards still
 *    resurface once a year;
 *  - deterministic scheduling — no random fuzz — so schedules are exactly
 *    reproducible in tests and audits.
 *
 * Everything here is pure and framework-free: functions take timestamps
 * (milliseconds since epoch) instead of reading the clock, which keeps the
 * scheduling math testable on simulated review histories.
 */

export const DAY_MS = 24 * 60 * 60 * 1000

/** SM-2 quality grade, 0 (total blackout) .. 5 (perfect recall). */
export type Grade = 0 | 1 | 2 | 3 | 4 | 5

export type CardStatus = 'new' | 'learning' | 'review' | 'relearning'

export interface CardState {
  /** SM-2 easiness factor; starts at 2.5, bounded to [1.3, 2.8]. */
  easeFactor: number
  /** Days until the next review, as scheduled by the most recent review. */
  intervalDays: number
  /** Consecutive successful (grade >= 3) reviews since the last lapse. */
  repetitions: number
  /** Times a review-state card was failed (grade < 3). */
  lapses: number
  totalReviews: number
  correctReviews: number
  createdAt: number
  lastReviewedAt: number | null
  /** Epoch ms at which the card becomes due. */
  dueAt: number
  status: CardStatus
}

export interface ReviewLogEntry {
  cardId: string
  grade: Grade
  reviewedAt: number
  /** Interval the card had *before* this review (0 for a new card). */
  intervalBeforeDays: number
  /** Status the card had before this review. */
  statusBefore: CardStatus
}

export const MIN_EASE = 1.3
export const MAX_EASE = 2.8
export const INITIAL_EASE = 2.5
export const MAX_INTERVAL_DAYS = 365
export const FIRST_INTERVAL_DAYS = 1
export const SECOND_INTERVAL_DAYS = 6
export const LAPSE_INTERVAL_DAYS = 1
/** Grade at or above which a review counts as remembered. */
export const PASS_GRADE = 3

export function createCard(now: number): CardState {
  return {
    easeFactor: INITIAL_EASE,
    intervalDays: 0,
    repetitions: 0,
    lapses: 0,
    totalReviews: 0,
    correctReviews: 0,
    createdAt: now,
    lastReviewedAt: null,
    dueAt: now,
    status: 'new',
  }
}

/**
 * SM-2 ease update: EF' = EF + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)).
 * A grade of 4 leaves the ease unchanged, 5 raises it by 0.1, and each
 * grade below 4 costs progressively more (grade 0 costs 0.8).
 */
export function updatedEase(easeFactor: number, grade: Grade): number {
  const delta = 0.1 - (5 - grade) * (0.08 + (5 - grade) * 0.02)
  return Math.min(MAX_EASE, Math.max(MIN_EASE, easeFactor + delta))
}

/**
 * Apply one review and return the next state. Does not mutate the input.
 *
 * Interval progression for passing grades mirrors classic SM-2:
 *   repetitions 1 -> 1 day, 2 -> 6 days, n >= 3 -> round(prev * ease).
 * A failing grade resets repetitions, schedules a 1-day relearn, and (only
 * for cards that had graduated to `review`) increments the lapse counter —
 * failing a brand-new card is not a lapse, it is just first exposure.
 */
export function reviewCard(state: CardState, grade: Grade, now: number): CardState {
  if (!Number.isInteger(grade) || grade < 0 || grade > 5) {
    throw new Error(`grade must be an integer in [0, 5], got ${grade}`)
  }
  const easeFactor = updatedEase(state.easeFactor, grade)
  const passed = grade >= PASS_GRADE
  let repetitions: number
  let intervalDays: number
  let lapses = state.lapses
  let status: CardStatus

  if (!passed) {
    repetitions = 0
    intervalDays = LAPSE_INTERVAL_DAYS
    if (state.status === 'review') lapses += 1
    status = state.status === 'new' ? 'learning' : 'relearning'
  } else {
    repetitions = state.repetitions + 1
    if (repetitions === 1) intervalDays = FIRST_INTERVAL_DAYS
    else if (repetitions === 2) intervalDays = SECOND_INTERVAL_DAYS
    // Floored at the second interval: a card on its third-plus pass has
    // by construction already waited SECOND_INTERVAL_DAYS once, so a
    // smaller product can only come from an inconsistent incoming
    // state (e.g. repetitions >= 2 with intervalDays = 0, which states
    // deserialised from storage or API payloads can carry). Without
    // the floor such a card collapsed to a 1-day interval despite its
    // passing streak. The floor never binds on states produced by
    // reviewCard itself (round(6 * 1.3) = 8 is the smallest in-flow
    // product), and the cap below still bounds long streaks.
    else intervalDays = Math.max(SECOND_INTERVAL_DAYS, Math.round(state.intervalDays * easeFactor))
    intervalDays = Math.min(MAX_INTERVAL_DAYS, Math.max(1, intervalDays))
    status = repetitions >= 2 ? 'review' : 'learning'
  }

  return {
    easeFactor,
    intervalDays,
    repetitions,
    lapses,
    totalReviews: state.totalReviews + 1,
    correctReviews: state.correctReviews + (passed ? 1 : 0),
    createdAt: state.createdAt,
    lastReviewedAt: now,
    dueAt: now + intervalDays * DAY_MS,
    status,
  }
}

/**
 * Map a quiz outcome onto an SM-2 grade. A correct answer with no hints and
 * a fast response is a 5; correct-but-slow or hint-assisted answers degrade
 * to 4/3; a wrong answer is a 2, or a 1 when the learner also needed a hint
 * (they recognised nothing). Response-time thresholds are relative to the
 * item's expected time so fast/slow means something per question type.
 */
export function gradeFromOutcome(outcome: {
  correct: boolean
  hintsUsed: number
  responseTimeMs: number
  expectedTimeMs: number
}): Grade {
  const { correct, hintsUsed, responseTimeMs, expectedTimeMs } = outcome
  if (!correct) return (hintsUsed > 0 ? 1 : 2) as Grade
  if (hintsUsed >= 2) return 3
  if (hintsUsed === 1) return 4
  const ratio = expectedTimeMs > 0 ? responseTimeMs / expectedTimeMs : 1
  if (ratio <= 0.6) return 5
  if (ratio <= 1.5) return 4
  return 3
}

/**
 * Heuristic recall probability for a card, used by the study-plan
 * generator to rank what is most at risk of being forgotten. Model: the
 * probability of recall halves every `intervalDays` since the last review
 * (a card reviewed exactly at its scheduled interval is a coin flip, which
 * matches the ~50-70% retention SM-2 targets at the due date once ease
 * drift is accounted for). New cards have no estimate and return 1.
 */
export function predictedRecall(state: CardState, now: number): number {
  if (state.lastReviewedAt === null || state.intervalDays <= 0) return 1
  const elapsedDays = Math.max(0, (now - state.lastReviewedAt) / DAY_MS)
  return Math.pow(0.5, elapsedDays / state.intervalDays)
}

/**
 * Forgetting-curve-aware scheduling (extension of the SM-2 core above).
 *
 * SM-2's intervals are population averages: two learners with the same
 * card history get the same next interval, even if one forgets twice
 * as fast as the other. This section adds a per-learner forgetting
 * model on top, without changing SM-2's state machine:
 *
 *   Retrievability after `t` days for a memory of stability S under
 *   decay d:   R(t) = (1 + t / (9 * S)) ^ (-d)
 *
 * The power-law form (the family FSRS uses) has a convenient anchor:
 * at d = 1 and t = S, R = 0.9 — a card reviewed exactly at its SM-2
 * interval is predicted at 90% recall, which is what SM-2's spacing
 * implicitly targets. A card's stability is taken as its current
 * SM-2 interval (the spacing the algorithm already believes in), and
 * the single free parameter d — how fast *this learner* falls off the
 * curve — is fitted from their review history by maximum likelihood
 * (`fitForgettingDecay`). d > 1 forgets faster than the population
 * anchor; d < 1 holds on longer.
 *
 * `forgettingAwareDue` then asks: at what elapsed time does predicted
 * retrievability cross the review threshold (default 0.9)? If that
 * moment is earlier than the SM-2 due date, the review is pulled
 * earlier; it is never pushed later — SM-2 remains the outer bound,
 * so a stable learner's schedule is exactly the plain SM-2 schedule.
 */
export interface ForgettingSample {
  /** Days between the review that set the interval and the next review. */
  elapsedDays: number
  /** The interval (stability proxy) in force over that gap. */
  stabilityDays: number
  /** Whether the card was remembered at the next review. */
  remembered: boolean
}

export function powerLawRetrievability(
  elapsedDays: number,
  stabilityDays: number,
  decay = 1
): number {
  if (!Number.isFinite(elapsedDays) || elapsedDays < 0) {
    throw new Error(`elapsedDays must be a finite number >= 0, got ${elapsedDays}`)
  }
  if (!Number.isFinite(stabilityDays) || stabilityDays <= 0) {
    throw new Error(`stabilityDays must be a finite number > 0, got ${stabilityDays}`)
  }
  if (!Number.isFinite(decay) || decay <= 0) {
    throw new Error(`decay must be a finite number > 0, got ${decay}`)
  }
  if (elapsedDays === 0) return 1
  return Math.pow(1 + elapsedDays / (9 * stabilityDays), -decay)
}

/** Retrievability of a card right now, under a fitted decay. */
export function retrievabilityAt(state: CardState, now: number, decay = 1): number {
  if (state.lastReviewedAt === null || state.intervalDays <= 0) return 1
  const elapsedDays = Math.max(0, (now - state.lastReviewedAt) / DAY_MS)
  return powerLawRetrievability(elapsedDays, state.intervalDays, decay)
}

function forgettingLogLikelihood(samples: ForgettingSample[], decay: number): number {
  let ll = 0
  for (const sample of samples) {
    const r = powerLawRetrievability(sample.elapsedDays, sample.stabilityDays, decay)
    const p = Math.min(1 - 1e-12, Math.max(1e-12, r))
    ll += sample.remembered ? Math.log(p) : Math.log(1 - p)
  }
  return ll
}

export interface ForgettingFit {
  decay: number
  logLikelihood: number
  samplesUsed: number
}

export const DECAY_MIN = 0.05
export const DECAY_MAX = 5

/**
 * Fit the per-learner decay exponent by maximising the Bernoulli
 * log-likelihood of the observed remembered/forgotten outcomes
 * (golden-section search — the likelihood is unimodal in d for this
 * family, and the search is deterministic). Samples with no elapsed
 * time carry no information about decay (R(0) = 1 for every d) and are
 * excluded; at least one informative sample is required. Degenerate
 * histories land on the bounds: all-remembered fits at DECAY_MIN
 * (slowest forgetting), all-forgotten at DECAY_MAX.
 */
export function fitForgettingDecay(samples: ForgettingSample[]): ForgettingFit {
  const usable = samples.filter((s) => {
    if (
      !Number.isFinite(s.elapsedDays) ||
      !Number.isFinite(s.stabilityDays) ||
      typeof s.remembered !== 'boolean'
    ) {
      throw new Error(`invalid forgetting sample: ${JSON.stringify(s)}`)
    }
    return s.elapsedDays > 0 && s.stabilityDays > 0
  })
  if (usable.length === 0) {
    throw new Error('fitForgettingDecay needs at least one sample with elapsedDays > 0')
  }
  let lo = DECAY_MIN
  let hi = DECAY_MAX
  const invPhi = (Math.sqrt(5) - 1) / 2
  let c = hi - invPhi * (hi - lo)
  let d = lo + invPhi * (hi - lo)
  let fc = forgettingLogLikelihood(usable, c)
  let fd = forgettingLogLikelihood(usable, d)
  for (let i = 0; i < 200; i++) {
    if (fc < fd) {
      lo = c
      c = d
      fc = fd
      d = lo + invPhi * (hi - lo)
      fd = forgettingLogLikelihood(usable, d)
    } else {
      hi = d
      d = c
      fd = fc
      c = hi - invPhi * (hi - lo)
      fc = forgettingLogLikelihood(usable, c)
    }
  }
  const decay = (lo + hi) / 2
  return { decay, logLikelihood: forgettingLogLikelihood(usable, decay), samplesUsed: usable.length }
}

/**
 * Build forgetting samples from a review log: for consecutive reviews
 * of the same card, the gap is the elapsed time, the interval that was
 * in force is the later entry's `intervalBeforeDays` (the interval the
 * earlier review scheduled), and the later entry's grade says whether
 * the card survived the gap.
 */
export function forgettingSamplesFromLog(log: ReviewLogEntry[]): ForgettingSample[] {
  const byCard = new Map<string, ReviewLogEntry[]>()
  for (const entry of log) {
    const list = byCard.get(entry.cardId) || []
    list.push(entry)
    byCard.set(entry.cardId, list)
  }
  const samples: ForgettingSample[] = []
  for (const entries of byCard.values()) {
    const ordered = entries.slice().sort((a, b) => a.reviewedAt - b.reviewedAt)
    for (let i = 1; i < ordered.length; i++) {
      const elapsedDays = (ordered[i].reviewedAt - ordered[i - 1].reviewedAt) / DAY_MS
      const stabilityDays = ordered[i].intervalBeforeDays
      if (elapsedDays > 0 && stabilityDays > 0) {
        samples.push({
          elapsedDays,
          stabilityDays,
          remembered: ordered[i].grade >= PASS_GRADE,
        })
      }
    }
  }
  return samples
}

export interface AdjustedDue {
  /** The due time to use: SM-2's, or earlier when forgetting demands it. */
  dueAt: number
  /** The unadjusted SM-2 due time, for comparison/auditing. */
  sm2DueAt: number
  /** True when the forgetting model pulled the review earlier. */
  pulledEarlier: boolean
  /** Predicted retrievability if the card waited until the SM-2 due date. */
  predictedRecallAtSm2Due: number
}

/**
 * Adjust a card's SM-2 due date by the forgetting model: solve for the
 * elapsed time at which predicted retrievability crosses `threshold`
 * and schedule there if it precedes the SM-2 date. Never schedules
 * later than SM-2, and never before the last review. New or
 * never-reviewed cards keep their SM-2 date untouched.
 */
export function forgettingAwareDue(
  state: CardState,
  options: { decay?: number; threshold?: number } = {}
): AdjustedDue {
  const decay = options.decay ?? 1
  const threshold = options.threshold ?? 0.9
  if (!Number.isFinite(decay) || decay <= 0) {
    throw new Error(`decay must be a finite number > 0, got ${decay}`)
  }
  if (!Number.isFinite(threshold) || threshold <= 0 || threshold >= 1) {
    throw new Error(`threshold must be a finite number in (0, 1), got ${threshold}`)
  }
  const sm2DueAt = state.dueAt
  if (state.lastReviewedAt === null || state.intervalDays <= 0) {
    return { dueAt: sm2DueAt, sm2DueAt, pulledEarlier: false, predictedRecallAtSm2Due: 1 }
  }
  const predictedRecallAtSm2Due = powerLawRetrievability(
    state.intervalDays,
    state.intervalDays,
    decay
  )
  // Solve (1 + t / (9S))^(-d) = threshold for t.
  const daysUntilThreshold = 9 * state.intervalDays * (Math.pow(threshold, -1 / decay) - 1)
  const forgettingDueAt = state.lastReviewedAt + daysUntilThreshold * DAY_MS
  const dueAt = Math.min(sm2DueAt, forgettingDueAt)
  return { dueAt, sm2DueAt, pulledEarlier: dueAt < sm2DueAt, predictedRecallAtSm2Due }
}

export interface DeckStats {
  totalCards: number
  byStatus: Record<CardStatus, number>
  dueNow: number
  /** Cards becoming due on each of the next `forecastDays` days (index 0 = today). */
  forecast: number[]
  /** Fraction of review-state reviews remembered (grade >= PASS_GRADE). */
  retentionRate: number | null
  /** Retention restricted to the most recent `windowMs` of the log. */
  recentRetentionRate: number | null
  averageEase: number | null
  totalReviews: number
  totalLapses: number
  /** Mean predicted recall across cards that have been reviewed at least once. */
  meanPredictedRecall: number | null
  /** Longest run of consecutive UTC days with at least one review. */
  longestDailyStreak: number
}

function retentionOf(entries: ReviewLogEntry[]): number | null {
  const mature = entries.filter((e) => e.statusBefore === 'review')
  if (mature.length === 0) return null
  const remembered = mature.filter((e) => e.grade >= PASS_GRADE).length
  return remembered / mature.length
}

function longestDailyStreak(entries: ReviewLogEntry[]): number {
  if (entries.length === 0) return 0
  const days = new Set(entries.map((e) => Math.floor(e.reviewedAt / DAY_MS)))
  let longest = 0
  for (const day of days) {
    if (!days.has(day - 1)) {
      let run = 1
      while (days.has(day + run)) run += 1
      longest = Math.max(longest, run)
    }
  }
  return longest
}

/** Aggregate statistics for a deck of cards plus its review history. */
export function summarizeDeck(
  cards: CardState[],
  log: ReviewLogEntry[],
  now: number,
  forecastDays = 7,
  recentWindowMs = 30 * DAY_MS
): DeckStats {
  const byStatus: Record<CardStatus, number> = {
    new: 0,
    learning: 0,
    review: 0,
    relearning: 0,
  }
  const forecast = new Array<number>(forecastDays).fill(0)
  let dueNow = 0
  let easeSum = 0
  let recallSum = 0
  let recallCount = 0

  for (const card of cards) {
    byStatus[card.status] += 1
    easeSum += card.easeFactor
    if (card.dueAt <= now) dueNow += 1
    else {
      const dayIndex = Math.floor((card.dueAt - now) / DAY_MS)
      if (dayIndex < forecastDays) forecast[dayIndex] += 1
    }
    if (card.totalReviews > 0) {
      recallSum += predictedRecall(card, now)
      recallCount += 1
    }
  }

  const recent = log.filter((e) => e.reviewedAt >= now - recentWindowMs)

  return {
    totalCards: cards.length,
    byStatus,
    dueNow,
    forecast,
    retentionRate: retentionOf(log),
    recentRetentionRate: retentionOf(recent),
    averageEase: cards.length ? easeSum / cards.length : null,
    totalReviews: log.length,
    totalLapses: cards.reduce((sum, c) => sum + c.lapses, 0),
    meanPredictedRecall: recallCount ? recallSum / recallCount : null,
    longestDailyStreak: longestDailyStreak(log),
  }
}

/**
 * Pick the cards a study session should work on: everything overdue first
 * (most overdue first — those are closest to forgotten), then cards due
 * within the session horizon, then brand-new cards up to the new-card cap.
 */
export function buildReviewQueue(
  cards: { id: string; state: CardState }[],
  now: number,
  options: { maxNewCards?: number; horizonDays?: number } = {}
): string[] {
  const maxNew = options.maxNewCards ?? 20
  const horizonMs = (options.horizonDays ?? 0) * DAY_MS
  const overdue: { id: string; dueAt: number }[] = []
  const upcoming: { id: string; dueAt: number }[] = []
  const fresh: string[] = []

  for (const { id, state } of cards) {
    if (state.status === 'new') fresh.push(id)
    else if (state.dueAt <= now) overdue.push({ id, dueAt: state.dueAt })
    else if (state.dueAt <= now + horizonMs) upcoming.push({ id, dueAt: state.dueAt })
  }
  overdue.sort((a, b) => a.dueAt - b.dueAt)
  upcoming.sort((a, b) => a.dueAt - b.dueAt)
  return [
    ...overdue.map((c) => c.id),
    ...upcoming.map((c) => c.id),
    ...fresh.slice(0, maxNew),
  ]
}

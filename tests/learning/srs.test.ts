import {
  suite,
  test,
  ok,
  equal,
  approx,
  isInRange,
  throws,
  rng,
} from '../harness'
import {
  DAY_MS,
  CardState,
  ReviewLogEntry,
  createCard,
  reviewCard,
  updatedEase,
  gradeFromOutcome,
  predictedRecall,
  summarizeDeck,
  buildReviewQueue,
  powerLawRetrievability,
  retrievabilityAt,
  fitForgettingDecay,
  forgettingSamplesFromLog,
  forgettingAwareDue,
  DECAY_MIN,
  DECAY_MAX,
  MIN_EASE,
  MAX_EASE,
} from '../../lib/learning/srs'

const T0 = Date.UTC(2027, 0, 1) // fixed epoch for deterministic schedules

suite('srs: ease factor (SM-2)', () => {
  test('grade 4 leaves ease unchanged, grade 5 adds 0.1, grade 0 costs 0.8', () => {
    approx(updatedEase(2.5, 4), 2.5)
    approx(updatedEase(2.5, 5), 2.6)
    approx(updatedEase(2.5, 0), 1.7)
    approx(updatedEase(2.5, 3), 2.36)
    approx(updatedEase(2.5, 2), 2.18)
  })

  test('ease is clamped to [1.3, 2.8]', () => {
    equal(updatedEase(1.35, 0), MIN_EASE)
    equal(updatedEase(2.79, 5), MAX_EASE)
    let ease = 2.5
    for (let i = 0; i < 50; i++) ease = updatedEase(ease, 0)
    equal(ease, MIN_EASE)
  })
})

suite('srs: interval progression', () => {
  test('new card: pass -> 1 day, pass -> 6 days, then prev * ease', () => {
    let card = createCard(T0)
    equal(card.status, 'new')
    card = reviewCard(card, 4, T0)
    equal(card.intervalDays, 1)
    equal(card.repetitions, 1)
    equal(card.status, 'learning')
    equal(card.dueAt, T0 + DAY_MS)

    card = reviewCard(card, 4, card.dueAt)
    equal(card.intervalDays, 6)
    equal(card.repetitions, 2)
    equal(card.status, 'review')

    card = reviewCard(card, 4, card.dueAt)
    equal(card.intervalDays, 15) // round(6 * 2.5); grade 4 keeps ease at 2.5
    card = reviewCard(card, 4, card.dueAt)
    equal(card.intervalDays, 38) // round(15 * 2.5) = round(37.5)
  })

  test('easy grades stretch intervals faster than hard grades', () => {
    const run = (grade: 3 | 5) => {
      let card = createCard(T0)
      for (let i = 0; i < 6; i++) card = reviewCard(card, grade, card.dueAt)
      return card
    }
    const easy = run(5)
    const hard = run(3)
    ok(easy.intervalDays > hard.intervalDays)
    ok(easy.easeFactor > hard.easeFactor)
  })

  test('interval never exceeds the 365-day cap', () => {
    let card = createCard(T0)
    for (let i = 0; i < 30; i++) card = reviewCard(card, 5, card.dueAt)
    equal(card.intervalDays, 365)
  })

  test('a 500-review perfect streak stays bounded: interval, ease and dueAt never blow up', () => {
    // Scrutiny regression for interval overflow on long streaks: the
    // geometric growth round(prev * ease) must be tamed by the cap on
    // every single step, not just eventually.
    let card = createCard(T0)
    let previousDue = card.dueAt
    for (let i = 0; i < 500; i++) {
      card = reviewCard(card, 5, card.dueAt)
      isInRange(card.intervalDays, 1, 365)
      isInRange(card.easeFactor, MIN_EASE, MAX_EASE)
      ok(Number.isFinite(card.dueAt) && card.dueAt > previousDue, 'dueAt must advance finitely')
      previousDue = card.dueAt
    }
    equal(card.intervalDays, 365)
    equal(card.repetitions, 500)
  })

  test('an inconsistent state (repetitions >= 2, interval 0) cannot collapse the interval', () => {
    // Regression: round(0 * ease) floored at 1 day, so a mature card
    // with a corrupt interval restarted from scratch despite passing.
    // The rep>=3 product is now floored at the second interval.
    const corrupt: CardState = {
      ...createCard(T0),
      status: 'review',
      repetitions: 5,
      intervalDays: 0,
      totalReviews: 9,
      lastReviewedAt: T0,
    }
    const next = reviewCard(corrupt, 4, T0 + DAY_MS)
    equal(next.repetitions, 6)
    ok(next.intervalDays >= 6, `interval collapsed to ${next.intervalDays}`)
  })

  test('failing a review card is a lapse: reps reset, 1-day relearn', () => {
    let card = createCard(T0)
    card = reviewCard(card, 4, T0)
    card = reviewCard(card, 4, card.dueAt)
    equal(card.status, 'review')
    const failedAt = card.dueAt
    card = reviewCard(card, 1, failedAt)
    equal(card.lapses, 1)
    equal(card.repetitions, 0)
    equal(card.intervalDays, 1)
    equal(card.status, 'relearning')
    equal(card.dueAt, failedAt + DAY_MS)
    // Relearning then passing twice graduates the card again.
    card = reviewCard(card, 4, card.dueAt)
    card = reviewCard(card, 4, card.dueAt)
    equal(card.status, 'review')
    equal(card.intervalDays, 6)
  })

  test('failing a brand-new card is not counted as a lapse', () => {
    let card = createCard(T0)
    card = reviewCard(card, 0, T0)
    equal(card.lapses, 0)
    equal(card.status, 'learning')
    equal(card.totalReviews, 1)
    equal(card.correctReviews, 0)
  })

  test('reviewCard does not mutate its input and rejects bad grades', () => {
    const card = createCard(T0)
    const next = reviewCard(card, 5, T0)
    equal(card.totalReviews, 0)
    equal(next.totalReviews, 1)
    throws(() => reviewCard(card, 6 as never, T0))
    throws(() => reviewCard(card, -1 as never, T0))
    throws(() => reviewCard(card, 2.5 as never, T0))
  })
})

suite('srs: outcome grading and recall model', () => {
  test('gradeFromOutcome maps correctness, hints and speed to SM-2 grades', () => {
    const base = { hintsUsed: 0, responseTimeMs: 1000, expectedTimeMs: 2000 }
    equal(gradeFromOutcome({ ...base, correct: true }), 5) // fast, clean
    equal(gradeFromOutcome({ ...base, correct: true, responseTimeMs: 2000 }), 4)
    equal(gradeFromOutcome({ ...base, correct: true, responseTimeMs: 9000 }), 3)
    equal(gradeFromOutcome({ ...base, correct: true, hintsUsed: 1 }), 4)
    equal(gradeFromOutcome({ ...base, correct: true, hintsUsed: 2 }), 3)
    equal(gradeFromOutcome({ ...base, correct: false }), 2)
    equal(gradeFromOutcome({ ...base, correct: false, hintsUsed: 1 }), 1)
  })

  test('predictedRecall halves every interval since the last review', () => {
    let card = createCard(T0)
    equal(predictedRecall(card, T0), 1) // never reviewed: no estimate
    card = reviewCard(card, 4, T0)
    card = reviewCard(card, 4, card.dueAt) // interval now 6 days
    const last = card.lastReviewedAt as number
    approx(predictedRecall(card, last), 1)
    approx(predictedRecall(card, last + 6 * DAY_MS), 0.5)
    approx(predictedRecall(card, last + 12 * DAY_MS), 0.25)
  })
})

suite('srs: deck statistics on simulated histories', () => {
  test('retention counts only mature (review-state) reviews', () => {
    const cards = [createCard(T0), createCard(T0)]
    const log: ReviewLogEntry[] = [
      { cardId: 'a', grade: 4, reviewedAt: T0, intervalBeforeDays: 0, statusBefore: 'new' },
      { cardId: 'a', grade: 4, reviewedAt: T0 + DAY_MS, intervalBeforeDays: 1, statusBefore: 'learning' },
      { cardId: 'a', grade: 5, reviewedAt: T0 + 7 * DAY_MS, intervalBeforeDays: 6, statusBefore: 'review' },
      { cardId: 'b', grade: 2, reviewedAt: T0 + 7 * DAY_MS, intervalBeforeDays: 6, statusBefore: 'review' },
      { cardId: 'b', grade: 4, reviewedAt: T0 + 8 * DAY_MS, intervalBeforeDays: 1, statusBefore: 'relearning' },
    ]
    const stats = summarizeDeck(cards, log, T0 + 9 * DAY_MS)
    approx(stats.retentionRate as number, 0.5) // 1 of 2 mature reviews remembered
    equal(stats.totalReviews, 5)
  })

  test('forecast buckets cards by the day they come due', () => {
    const mk = (dueInDays: number): CardState => ({
      ...createCard(T0),
      status: 'review',
      totalReviews: 3,
      lastReviewedAt: T0,
      dueAt: T0 + dueInDays * DAY_MS,
    })
    const cards = [mk(-2), mk(0.5), mk(1.5), mk(3.2), mk(30)]
    const stats = summarizeDeck(cards, [], T0, 7)
    equal(stats.dueNow, 1)
    equal(stats.forecast[0], 1) // due in 12h
    equal(stats.forecast[1], 1) // due in 1.5 days
    equal(stats.forecast[3], 1)
    equal(stats.forecast.reduce((a, b) => a + b, 0), 3) // day-30 card outside window
  })

  test('longest daily streak counts consecutive review days', () => {
    const entry = (day: number): ReviewLogEntry => ({
      cardId: 'a',
      grade: 4,
      reviewedAt: T0 + day * DAY_MS,
      intervalBeforeDays: 1,
      statusBefore: 'review',
    })
    const log = [entry(0), entry(1), entry(2), entry(4), entry(5), entry(9)]
    equal(summarizeDeck([], log, T0 + 10 * DAY_MS).longestDailyStreak, 3)
    equal(summarizeDeck([], [], T0).longestDailyStreak, 0)
  })

  test('90-day simulation: a diligent learner graduates and keeps every card', () => {
    const rand = rng(42)
    const cards = new Map<string, CardState>()
    const log: ReviewLogEntry[] = []
    for (let i = 0; i < 20; i++) cards.set(`card-${i}`, createCard(T0))
    // Review whatever is due each day; the simulated learner recalls with
    // probability equal to predictedRecall (min 0.35 so lapses do happen).
    for (let day = 0; day < 90; day++) {
      const now = T0 + day * DAY_MS
      for (const [id, card] of cards) {
        if (card.dueAt > now) continue
        const recallP = Math.max(0.35, predictedRecall(card, now))
        const grade = (rand() < recallP ? 4 : 1) as 4 | 1
        log.push({
          cardId: id,
          grade,
          reviewedAt: now,
          intervalBeforeDays: card.intervalDays,
          statusBefore: card.status,
        })
        cards.set(id, reviewCard(card, grade, now))
      }
    }
    const all = [...cards.values()]
    const stats = summarizeDeck(all, log, T0 + 90 * DAY_MS)
    equal(stats.totalCards, 20)
    ok(all.every((c) => c.totalReviews >= 4), 'every card reviewed repeatedly')
    // No card is still 'new'; a card that lapsed late in the window may
    // legitimately be mid-relearning ('learning'/'relearning').
    ok(all.every((c) => c.status !== 'new'))
    ok(stats.retentionRate !== null && stats.retentionRate > 0.4)
    ok(stats.retentionRate <= 1)
    // Ease stays bounded no matter the history.
    for (const c of all) isInRange(c.easeFactor, MIN_EASE, MAX_EASE)
  })
})

suite('srs: forgetting-curve-aware scheduling', () => {
  const matureCard = (intervalDays: number): CardState => ({
    ...createCard(T0),
    status: 'review',
    repetitions: 4,
    intervalDays,
    totalReviews: 5,
    correctReviews: 4,
    lastReviewedAt: T0,
    dueAt: T0 + intervalDays * DAY_MS,
  })

  test('the power-law curve is anchored at 0.9 when elapsed equals stability (decay 1)', () => {
    approx(powerLawRetrievability(0, 10), 1)
    approx(powerLawRetrievability(30, 30, 1), 0.9, 1e-9)
    approx(powerLawRetrievability(9 * 30 * (1 / 0.5 - 1), 30, 1), 0.5, 1e-9)
    // Higher decay forgets faster at every positive elapsed time.
    ok(powerLawRetrievability(20, 30, 3) < powerLawRetrievability(20, 30, 1))
    ok(powerLawRetrievability(20, 30, 1) < powerLawRetrievability(20, 30, 0.3))
    throws(() => powerLawRetrievability(1, 0))
    throws(() => powerLawRetrievability(-1, 10))
    throws(() => powerLawRetrievability(1, 10, 0))
  })

  test('decay fitting recovers the generating exponent for fast and slow forgetters', () => {
    const simulate = (trueDecay: number, seed: number) => {
      const rand = rng(seed)
      const samples = []
      for (let i = 0; i < 400; i++) {
        const stability = 1 + rand() * 59
        const elapsed = stability * (0.3 + rand() * 1.7)
        samples.push({
          elapsedDays: elapsed,
          stabilityDays: stability,
          remembered: rand() < powerLawRetrievability(elapsed, stability, trueDecay),
        })
      }
      return fitForgettingDecay(samples)
    }
    const fast = simulate(2.2, 777)
    ok(Math.abs(fast.decay - 2.2) < 0.35, `fast forgetter fitted at ${fast.decay}`)
    const slow = simulate(0.4, 778)
    ok(Math.abs(slow.decay - 0.4) < 0.35, `slow forgetter fitted at ${slow.decay}`)
    equal(fast.samplesUsed, 400)
  })

  test('degenerate histories fit at the decay bounds; empty input is rejected', () => {
    const allRemembered = Array.from({ length: 20 }, (_, i) => ({
      elapsedDays: 5 + i,
      stabilityDays: 10,
      remembered: true,
    }))
    approx(fitForgettingDecay(allRemembered).decay, DECAY_MIN, 1e-6)
    const allForgotten = allRemembered.map((s) => ({ ...s, remembered: false }))
    approx(fitForgettingDecay(allForgotten).decay, DECAY_MAX, 1e-6)
    throws(() => fitForgettingDecay([]))
    throws(() => fitForgettingDecay([{ elapsedDays: 0, stabilityDays: 10, remembered: true }]))
  })

  test('samples are built from consecutive same-card log entries', () => {
    const log: ReviewLogEntry[] = [
      { cardId: 'a', grade: 4, reviewedAt: T0, intervalBeforeDays: 0, statusBefore: 'new' },
      { cardId: 'b', grade: 4, reviewedAt: T0 + DAY_MS, intervalBeforeDays: 0, statusBefore: 'new' },
      { cardId: 'a', grade: 5, reviewedAt: T0 + 2 * DAY_MS, intervalBeforeDays: 1, statusBefore: 'learning' },
      { cardId: 'a', grade: 2, reviewedAt: T0 + 9 * DAY_MS, intervalBeforeDays: 6, statusBefore: 'review' },
      { cardId: 'b', grade: 4, reviewedAt: T0 + 3 * DAY_MS, intervalBeforeDays: 1, statusBefore: 'learning' },
    ]
    const samples = forgettingSamplesFromLog(log)
    equal(samples.length, 3)
    const aSamples = samples.filter((s) => s.stabilityDays === 6)
    equal(aSamples.length, 1)
    equal(aSamples[0].elapsedDays, 7)
    equal(aSamples[0].remembered, false) // grade 2 after a 7-day gap on a 6-day interval
    ok(samples.every((s) => s.elapsedDays > 0 && s.stabilityDays > 0))
  })

  test('a fast-forgetting learner gets reviews pulled earlier than SM-2', () => {
    const card = matureCard(30)
    const adjusted = forgettingAwareDue(card, { decay: 3 })
    equal(adjusted.pulledEarlier, true)
    ok(adjusted.dueAt < adjusted.sm2DueAt)
    // Solve check: R crosses 0.9 at 9 * 30 * (0.9^(-1/3) - 1) ~ 9.65 days.
    approx((adjusted.dueAt - T0) / DAY_MS, 9.65, 0.1)
    ok(adjusted.predictedRecallAtSm2Due < 0.9)
    approx(retrievabilityAt(card, adjusted.dueAt, 3), 0.9, 1e-6)
  })

  test('a stable learner keeps exactly the plain SM-2 schedule', () => {
    const card = matureCard(30)
    for (const decay of [1, 0.5, 0.3]) {
      const adjusted = forgettingAwareDue(card, { decay })
      equal(adjusted.pulledEarlier, false)
      equal(adjusted.dueAt, card.dueAt)
    }
    // At the population anchor (decay 1) predicted recall at the SM-2
    // due date is exactly the 0.9 the spacing targets.
    approx(forgettingAwareDue(card, { decay: 1 }).predictedRecallAtSm2Due, 0.9, 1e-9)
    ok(forgettingAwareDue(card, { decay: 0.3 }).predictedRecallAtSm2Due > 0.9)
  })

  test('the adjustment never pushes later than SM-2 and never before the last review', () => {
    const rand = rng(99)
    for (let i = 0; i < 200; i++) {
      const interval = 1 + rand() * 120
      const card = matureCard(interval)
      const decay = 0.1 + rand() * 4
      const adjusted = forgettingAwareDue(card, { decay })
      ok(adjusted.dueAt <= card.dueAt)
      ok(adjusted.dueAt >= T0)
      isInRange(adjusted.predictedRecallAtSm2Due, 0, 1)
    }
  })

  test('new cards are untouched, and invalid options are rejected', () => {
    const fresh = createCard(T0)
    const adjusted = forgettingAwareDue(fresh, { decay: 3 })
    equal(adjusted.dueAt, fresh.dueAt)
    equal(adjusted.pulledEarlier, false)
    throws(() => forgettingAwareDue(matureCard(10), { decay: 0 }))
    throws(() => forgettingAwareDue(matureCard(10), { threshold: 1 }))
    throws(() => forgettingAwareDue(matureCard(10), { threshold: NaN }))
  })
})

suite('srs: review queue', () => {
  test('overdue first (most overdue first), then upcoming, then capped new cards', () => {
    const base = createCard(T0)
    const cards = [
      { id: 'new-1', state: { ...base, status: 'new' as const } },
      { id: 'new-2', state: { ...base, status: 'new' as const } },
      { id: 'new-3', state: { ...base, status: 'new' as const } },
      { id: 'late-5d', state: { ...base, status: 'review' as const, dueAt: T0 - 5 * DAY_MS } },
      { id: 'late-1d', state: { ...base, status: 'review' as const, dueAt: T0 - DAY_MS } },
      { id: 'soon', state: { ...base, status: 'review' as const, dueAt: T0 + 0.5 * DAY_MS } },
      { id: 'far', state: { ...base, status: 'review' as const, dueAt: T0 + 9 * DAY_MS } },
    ]
    const queue = buildReviewQueue(cards, T0, { maxNewCards: 2, horizonDays: 1 })
    equal(queue[0], 'late-5d')
    equal(queue[1], 'late-1d')
    equal(queue[2], 'soon')
    equal(queue.length, 5) // 'far' excluded by horizon, one new card cut by cap
    ok(queue.includes('new-1') && queue.includes('new-2') && !queue.includes('new-3'))
  })
})

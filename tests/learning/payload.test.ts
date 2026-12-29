/**
 * Tests for the shared payload guards (lib/learning/payload).
 *
 * These guards are the boundary the learning API and the Study Lab
 * storage loader share. The cases that matter are the ones the old
 * route-local checks let through: any string as a card status
 * (including `__proto__`), ease factors and intervals outside the
 * ranges the engine can produce, fractional or inverted counters,
 * and review-log entries with out-of-range grades that retention
 * statistics then counted as remembered.
 */

import { suite, test, ok, equal } from '../harness'
import { createCard, reviewCard } from '../../lib/learning/srs'
import { createBktState, updateBkt } from '../../lib/learning/bkt'
import {
  isCardState,
  isBktState,
  isMasteryMap,
  isCardList,
  isReviewLogEntry,
  isReviewLogList,
  isResponseRecordList,
} from '../../lib/learning/payload'

const T0 = Date.UTC(2027, 0, 1)

function validCard() {
  return JSON.parse(JSON.stringify(reviewCard(createCard(T0), 4, T0)))
}

suite('payload: card states', () => {
  test('engine-produced states pass, including a fresh card', () => {
    ok(isCardState(createCard(T0)))
    ok(isCardState(validCard()))
    ok(isCardState(reviewCard(createCard(T0), 0, T0)))
  })

  test('unknown and prototype-polluting statuses are rejected', () => {
    for (const status of ['bogus', '__proto__', 'constructor', 'Review', '']) {
      const card = { ...validCard(), status }
      equal(isCardState(card), false, `status ${JSON.stringify(status)}`)
    }
  })

  test('ease and interval outside engine ranges are rejected', () => {
    equal(isCardState({ ...validCard(), easeFactor: 100 }), false)
    equal(isCardState({ ...validCard(), easeFactor: 0.5 }), false)
    equal(isCardState({ ...validCard(), intervalDays: -1 }), false)
    equal(isCardState({ ...validCard(), intervalDays: 366 }), false)
    equal(isCardState({ ...validCard(), easeFactor: NaN }), false)
  })

  test('fractional, negative or inverted counters are rejected', () => {
    equal(isCardState({ ...validCard(), repetitions: 1.5 }), false)
    equal(isCardState({ ...validCard(), lapses: -1 }), false)
    equal(
      isCardState({ ...validCard(), totalReviews: 2, correctReviews: 3 }),
      false
    )
  })

  test('non-objects and missing fields are rejected', () => {
    equal(isCardState(null), false)
    equal(isCardState([]), false)
    equal(isCardState('card'), false)
    const { dueAt, ...missing } = validCard()
    equal(isCardState(missing), false)
  })
})

suite('payload: BKT states and mastery maps', () => {
  test('engine-produced states pass', () => {
    ok(isBktState(createBktState()))
    ok(isBktState(updateBkt(createBktState(), true)))
    ok(isMasteryMap({ cells: createBktState(), other: null }))
  })

  test('out-of-range or inverted BKT states are rejected', () => {
    equal(isBktState({ pLearned: 1.5, opportunities: 1, correctCount: 1 }), false)
    equal(isBktState({ pLearned: 0.5, opportunities: 1.5, correctCount: 1 }), false)
    equal(isBktState({ pLearned: 0.5, opportunities: 1, correctCount: 2 }), false)
    equal(isMasteryMap({ cells: { pLearned: -0.1, opportunities: 0, correctCount: 0 } }), false)
    equal(isMasteryMap([]), false)
  })
})

suite('payload: card lists and review logs', () => {
  test('a valid deck payload passes', () => {
    ok(isCardList([{ id: 'c1', state: validCard() }]))
    ok(
      isReviewLogList([
        {
          cardId: 'c1',
          grade: 4,
          reviewedAt: T0,
          intervalBeforeDays: 1,
          statusBefore: 'review',
        },
      ])
    )
  })

  test('empty ids and bad log fields are rejected', () => {
    equal(isCardList([{ id: '', state: validCard() }]), false)
    equal(isCardList([{ id: 'c1', state: { ...validCard(), status: 'bogus' } }]), false)
    const entry = {
      cardId: 'c1',
      grade: 4,
      reviewedAt: T0,
      intervalBeforeDays: 1,
      statusBefore: 'review' as const,
    }
    ok(isReviewLogEntry(entry))
    equal(isReviewLogEntry({ ...entry, grade: 99 }), false)
    equal(isReviewLogEntry({ ...entry, grade: 2.5 }), false)
    equal(isReviewLogEntry({ ...entry, statusBefore: 'bogus' }), false)
    equal(isReviewLogEntry({ ...entry, reviewedAt: -5 }), false)
    equal(isReviewLogList([entry, { ...entry, grade: 6 }]), false)
  })
})

suite('payload: response records', () => {
  test('valid records pass; malformed ones are rejected', () => {
    ok(
      isResponseRecordList([
        { itemId: 'q1', concept: 'cells', correct: true, timestamp: T0 },
      ])
    )
    equal(
      isResponseRecordList([{ concept: 'cells', correct: 'yes', timestamp: T0 }]),
      false
    )
    equal(
      isResponseRecordList([{ concept: 'cells', correct: true, timestamp: NaN }]),
      false
    )
    equal(isResponseRecordList('records'), false)
  })
})

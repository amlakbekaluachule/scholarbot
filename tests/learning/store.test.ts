/**
 * Tests for Study Lab persistence sanitisation (lib/learning/store).
 *
 * The loader used to trust any JSON that parsed: a non-object `cards`
 * value, a card with a bogus status, or a mastery state with
 * pLearned = 1.5 flowed straight into the engine. These tests pin the
 * sanitised loader: unparseable input yields the empty state, valid
 * states round-trip untouched, and corrupt entries are dropped
 * individually without discarding the valid remainder.
 */

import { suite, test, ok, equal, deepEqual } from '../harness'
import { createCard, reviewCard } from '../../lib/learning/srs'
import { createBktState, updateBkt } from '../../lib/learning/bkt'
import {
  emptyStudyLabState,
  parseStudyLabState,
  type StudyLabState,
} from '../../lib/learning/store'

const T0 = Date.UTC(2027, 0, 1)

function validState(): StudyLabState {
  const card = reviewCard(createCard(T0), 4, T0)
  return {
    cards: { 'card-1': card },
    log: [
      {
        cardId: 'card-1',
        grade: 4,
        reviewedAt: T0,
        intervalBeforeDays: 0,
        statusBefore: 'new',
      },
    ],
    mastery: { cells: updateBkt(createBktState(), true) },
    records: [
      { itemId: 'q1', concept: 'cells', correct: true, timestamp: T0 },
    ],
  }
}

suite('store: parseStudyLabState', () => {
  test('missing, unparseable and non-object input yields the empty state', () => {
    deepEqual(parseStudyLabState(null), emptyStudyLabState())
    deepEqual(parseStudyLabState(''), emptyStudyLabState())
    deepEqual(parseStudyLabState('{not json'), emptyStudyLabState())
    deepEqual(parseStudyLabState('42'), emptyStudyLabState())
    deepEqual(parseStudyLabState('[]'), emptyStudyLabState())
    deepEqual(parseStudyLabState('"cards"'), emptyStudyLabState())
  })

  test('a valid persisted state round-trips untouched', () => {
    const state = validState()
    deepEqual(parseStudyLabState(JSON.stringify(state)), state)
  })

  test('non-object collections are replaced, not trusted', () => {
    const parsed = parseStudyLabState(
      JSON.stringify({ cards: 42, log: 'oops', mastery: [], records: null })
    )
    deepEqual(parsed, emptyStudyLabState())
  })

  test('corrupt entries are dropped; valid neighbours survive', () => {
    const state = validState()
    const poisoned = {
      cards: {
        'card-1': state.cards['card-1'],
        'card-2': { ...state.cards['card-1'], status: 'bogus' },
        'card-3': { ...state.cards['card-1'], easeFactor: 100 },
      },
      log: [
        ...state.log,
        { cardId: 'card-1', grade: 99, reviewedAt: T0, intervalBeforeDays: 0, statusBefore: 'review' },
      ],
      mastery: {
        cells: state.mastery.cells,
        bogus: { pLearned: 1.5, opportunities: 1, correctCount: 1 },
      },
      records: [
        ...state.records,
        { itemId: 'q2', concept: 'cells', correct: 'yes', timestamp: T0 },
      ],
    }
    const parsed = parseStudyLabState(JSON.stringify(poisoned))
    deepEqual(Object.keys(parsed.cards), ['card-1'])
    equal(parsed.log.length, 1)
    deepEqual(Object.keys(parsed.mastery), ['cells'])
    equal(parsed.records.length, 1)
    ok(parsed.cards['card-1'].status === 'learning')
  })
})

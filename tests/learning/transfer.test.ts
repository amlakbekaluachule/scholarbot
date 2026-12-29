import { suite, test, ok, equal, approx, throws, deepEqual } from '../harness'
import {
  buildTransferReport,
  normalizeConceptKey,
  type DeckConceptEvidence,
} from '../../lib/learning/transfer'

const DAY = 24 * 3600 * 1000
const NOW = 1_800_000_000_000

const ev = (
  partial: Partial<DeckConceptEvidence> & Pick<DeckConceptEvidence, 'deckId' | 'concept'>
): DeckConceptEvidence => ({
  deckTitle: partial.deckId,
  attempts: 0,
  correct: 0,
  lastSeenAt: NOW,
  ...partial,
})

const FIXTURE: DeckConceptEvidence[] = [
  ev({ deckId: 'bio101', deckTitle: 'Biology 101', concept: 'Krebs Cycle', attempts: 10, correct: 8, lastSeenAt: NOW - 2 * DAY, pLearned: 0.82 }),
  ev({ deckId: 'honors', deckTitle: 'Honors Biology', concept: 'krebs cycle', attempts: 6, correct: 5, lastSeenAt: NOW - 30 * DAY, pLearned: 0.77 }),
  ev({ deckId: 'bio101', deckTitle: 'Biology 101', concept: 'Photosynthesis', attempts: 4, correct: 4, lastSeenAt: NOW - 1 * DAY }),
  ev({ deckId: 'honors', deckTitle: 'Honors Biology', concept: 'Photosynthesis', attempts: 4, correct: 2, lastSeenAt: NOW - 3 * DAY }),
  ev({ deckId: 'bio101', deckTitle: 'Biology 101', concept: 'Cell Membrane', attempts: 5, correct: 1, lastSeenAt: NOW - 2 * DAY }),
]

suite('transfer: concept matching', () => {
  test('normalisation ignores case, punctuation and spacing', () => {
    equal(normalizeConceptKey('Krebs Cycle'), 'krebs cycle')
    equal(normalizeConceptKey('krebs-cycle'), 'krebs cycle')
    equal(normalizeConceptKey('  Krebs   Cycle '), 'krebs cycle')
    equal(normalizeConceptKey("Bayes' theorem"), 'bayes theorem')
  })
})

suite('transfer: aggregation', () => {
  test('the same concept in two decks becomes one pooled view', () => {
    const report = buildTransferReport(FIXTURE, { now: NOW })
    const krebs = report.find((v) => v.key === 'krebs cycle')
    ok(krebs)
    equal(krebs!.deckCount, 2)
    equal(krebs!.totalAttempts, 16)
    equal(krebs!.totalCorrect, 13)
    approx(krebs!.pooledAccuracy, 13 / 16, 1e-12)
    equal(krebs!.concept, 'Krebs Cycle') // most-attempted written form wins
  })

  test('mastery pools per-deck BKT estimates weighted by attempts', () => {
    const report = buildTransferReport(FIXTURE, { now: NOW })
    const krebs = report.find((v) => v.key === 'krebs cycle')!
    equal(krebs.masteryBasis, 'bkt-weighted')
    approx(krebs.masteryEstimate, (10 * 0.82 + 6 * 0.77) / 16, 1e-12)
  })

  test('without BKT estimates the mastery floor is the Wilson lower bound', () => {
    const report = buildTransferReport(FIXTURE, { now: NOW })
    const photo = report.find((v) => v.key === 'photosynthesis')!
    equal(photo.masteryBasis, 'accuracy-floor')
    approx(photo.masteryEstimate, photo.wilsonLower, 1e-12)
    approx(photo.pooledAccuracy, 0.75, 1e-12)
    equal(photo.status, 'developing')
  })

  test('duplicate records for one deck merge instead of double-counting decks', () => {
    const report = buildTransferReport(
      [
        ev({ deckId: 'd1', concept: 'Entropy', attempts: 3, correct: 2, lastSeenAt: NOW - 5 * DAY }),
        ev({ deckId: 'd1', concept: 'Entropy', attempts: 2, correct: 1, lastSeenAt: NOW - 1 * DAY }),
      ],
      { now: NOW }
    )
    equal(report.length, 1)
    equal(report[0].deckCount, 1)
    equal(report[0].totalAttempts, 5)
    equal(report[0].lastSeenAt, NOW - 1 * DAY)
  })

  test('shared concepts sort first, then by attempts', () => {
    const report = buildTransferReport(FIXTURE, { now: NOW })
    deepEqual(
      report.map((v) => v.key),
      ['krebs cycle', 'photosynthesis', 'cell membrane']
    )
  })

  test('sharedOnly drops single-deck concepts', () => {
    const report = buildTransferReport(FIXTURE, { now: NOW, sharedOnly: true })
    deepEqual(
      report.map((v) => v.key),
      ['krebs cycle', 'photosynthesis']
    )
  })

  test('empty evidence gives an empty report', () => {
    deepEqual(buildTransferReport([], { now: NOW }), [])
  })
})

suite('transfer: staleness', () => {
  test('the stale deck is flagged; the fresh deck of the same concept is not', () => {
    const report = buildTransferReport(FIXTURE, { now: NOW })
    const krebs = report.find((v) => v.key === 'krebs cycle')!
    deepEqual(krebs.staleDeckIds, ['honors'])
    const honors = krebs.decks.find((d) => d.deckId === 'honors')!
    const bio = krebs.decks.find((d) => d.deckId === 'bio101')!
    equal(honors.stale, true)
    equal(honors.daysSinceSeen, 30)
    equal(bio.stale, false)
    equal(krebs.status, 'stale-risk')
    ok(krebs.summary.includes('Honors Biology'))
  })

  test('staleness boundary: exactly staleAfterDays old counts as stale', () => {
    const report = buildTransferReport(
      [
        ev({ deckId: 'd1', concept: 'Entropy', attempts: 2, correct: 2, lastSeenAt: NOW - 14 * DAY }),
        ev({ deckId: 'd1', concept: 'Gravity', attempts: 2, correct: 2, lastSeenAt: NOW - 13 * DAY }),
      ],
      { now: NOW, staleAfterDays: 14 }
    )
    equal(report.find((v) => v.key === 'entropy')!.decks[0].stale, true)
    equal(report.find((v) => v.key === 'gravity')!.decks[0].stale, false)
  })

  test('a fresh strong concept is labelled strong, a fresh weak one weak', () => {
    const report = buildTransferReport(
      [
        ev({ deckId: 'd1', concept: 'Strong Topic', attempts: 40, correct: 38, lastSeenAt: NOW - DAY }),
        ev({ deckId: 'd1', concept: 'Weak Topic', attempts: 10, correct: 2, lastSeenAt: NOW - DAY }),
      ],
      { now: NOW }
    )
    equal(report.find((v) => v.key === 'strong topic')!.status, 'strong')
    equal(report.find((v) => v.key === 'weak topic')!.status, 'weak')
  })
})

suite('transfer: validation', () => {
  test('impossible evidence is rejected', () => {
    throws(() =>
      buildTransferReport([ev({ deckId: 'd1', concept: 'X', attempts: 2, correct: 3 })], { now: NOW })
    )
    throws(() =>
      buildTransferReport([ev({ deckId: 'd1', concept: 'X', attempts: -1 })], { now: NOW })
    )
    throws(() =>
      buildTransferReport([ev({ deckId: 'd1', concept: '!!!', attempts: 1, correct: 1 })], { now: NOW })
    )
    throws(() =>
      buildTransferReport([ev({ deckId: 'd1', concept: 'X', attempts: 1, correct: 1, pLearned: 1.4 })], {
        now: NOW,
      })
    )
  })
})

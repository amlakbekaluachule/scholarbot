import { suite, test, ok, equal, approx, throws, deepEqual, isInRange } from '../harness'
import {
  expectedMasteryGain,
  optimizeStudyPlan,
  topicsFromMastery,
  type OptimizerTopic,
} from '../../lib/learning/optimizer'

const topic = (concept: string, examWeight: number, mastery: number): OptimizerTopic => ({
  concept,
  examWeight,
  mastery,
})

suite('optimizer: gain model', () => {
  test('gain is zero at zero minutes and approaches the gap as time grows', () => {
    const t = topic('a', 1, 0.25)
    equal(expectedMasteryGain(t, 0), 0)
    approx(expectedMasteryGain(t, 100000), 0.75, 1e-6)
    approx(expectedMasteryGain(t, 45), 0.75 * (1 - Math.exp(-1)), 1e-12)
  })

  test('gain has diminishing returns', () => {
    const t = topic('a', 1, 0.1)
    const first = expectedMasteryGain(t, 20)
    const doubled = expectedMasteryGain(t, 40)
    ok(doubled > first)
    ok(doubled < 2 * first, `expected concavity, gain(40)=${doubled} vs 2*gain(20)=${2 * first}`)
  })

  test('a mastered topic can gain nothing', () => {
    equal(expectedMasteryGain(topic('a', 5, 1), 120), 0)
  })
})

suite('optimizer: allocation', () => {
  test('respects the budget exactly and accounts for every minute', () => {
    const plan = optimizeStudyPlan([topic('a', 2, 0.2), topic('b', 1, 0.5)], 60)
    ok(plan.totalMinutes <= plan.budgetMinutes)
    equal(plan.totalMinutes + plan.unusedMinutes, 60)
    equal(
      plan.allocations.reduce((s, a) => s + a.minutes, 0),
      plan.totalMinutes
    )
  })

  test('prioritises the high-weight weak topic over a low-weight weak topic', () => {
    const plan = optimizeStudyPlan([topic('heavy', 3, 0.1), topic('light', 1, 0.1)], 60)
    const minutes = new Map(plan.allocations.map((a) => [a.concept, a.minutes]))
    ok(
      (minutes.get('heavy') ?? 0) > (minutes.get('light') ?? 0),
      `heavy=${minutes.get('heavy')} light=${minutes.get('light')}`
    )
  })

  test('prioritises the weak topic over the strong one at equal weight', () => {
    const plan = optimizeStudyPlan([topic('weak', 1, 0.1), topic('strong', 1, 0.8)], 60)
    const minutes = new Map(plan.allocations.map((a) => [a.concept, a.minutes]))
    ok((minutes.get('weak') ?? 0) > (minutes.get('strong') ?? 0))
  })

  test('mastered and zero-weight topics receive nothing', () => {
    const plan = optimizeStudyPlan(
      [topic('done', 3, 1), topic('off-exam', 0, 0.1), topic('live', 1, 0.3)],
      60
    )
    const concepts = plan.allocations.map((a) => a.concept)
    deepEqual(concepts, ['live'])
  })

  test('zero budget allocates nothing', () => {
    const plan = optimizeStudyPlan([topic('a', 1, 0.1)], 0)
    equal(plan.totalMinutes, 0)
    equal(plan.allocations.length, 0)
    equal(plan.unusedMinutes, 0)
  })

  test('when everything is mastered the budget is honestly left unused', () => {
    const plan = optimizeStudyPlan([topic('a', 2, 1), topic('b', 1, 1)], 90)
    equal(plan.totalMinutes, 0)
    equal(plan.unusedMinutes, 90)
    ok(plan.rationale.some((r) => r.includes('mastered')))
  })

  test('sessions never exceed the cap and sum to the allocation', () => {
    const plan = optimizeStudyPlan([topic('a', 1, 0)], 120, { sessionCapMinutes: 25 })
    const only = plan.allocations[0]
    ok(only.minutes >= 100)
    for (const s of only.sessions) isInRange(s, 1, 25)
    equal(
      only.sessions.reduce((x, y) => x + y, 0),
      only.minutes
    )
  })

  test('expected weighted gain never exceeds the available headroom', () => {
    const plan = optimizeStudyPlan([topic('a', 2, 0.2), topic('b', 3, 0.6)], 45)
    approx(plan.maxPossibleWeightedGain, 2 * 0.8 + 3 * 0.4, 1e-12)
    ok(plan.expectedWeightedGain <= plan.maxPossibleWeightedGain)
    ok(plan.expectedWeightedGain > 0)
  })

  test('allocation is deterministic', () => {
    const topics = [topic('a', 2, 0.2), topic('b', 1, 0.5), topic('c', 3, 0.7)]
    deepEqual(optimizeStudyPlan(topics, 75), optimizeStudyPlan(topics, 75))
  })

  test('every allocation carries a rationale naming weight and mastery', () => {
    const plan = optimizeStudyPlan([{ concept: 'krebs', title: 'Krebs Cycle', examWeight: 2, mastery: 0.3 }], 30)
    const only = plan.allocations[0]
    ok(only.rationale.includes('Krebs Cycle'))
    ok(only.rationale.includes('exam weight 2'))
    ok(only.rationale.includes('30%'))
    ok(plan.rationale.length >= 2)
  })

  test('invalid inputs are rejected', () => {
    throws(() => optimizeStudyPlan([topic('a', -1, 0.5)], 30))
    throws(() => optimizeStudyPlan([topic('a', 1, 1.5)], 30))
    throws(() => optimizeStudyPlan([topic('a', 1, 0.5)], -10))
    throws(() => optimizeStudyPlan([{ concept: 'a', examWeight: 1, mastery: 0.5, tauMinutes: 0 }], 30))
  })
})

suite('optimizer: topicsFromMastery', () => {
  test('merges mastery and weights, defaulting both ways', () => {
    const topics = topicsFromMastery(
      { krebs: { pLearned: 0.4 }, dna: { pLearned: 0.9 } },
      { krebs: 2, examOnly: 1 },
      { krebs: 'Krebs Cycle' }
    )
    const byConcept = new Map(topics.map((t) => [t.concept, t]))
    equal(byConcept.get('krebs')?.mastery, 0.4)
    equal(byConcept.get('krebs')?.examWeight, 2)
    equal(byConcept.get('krebs')?.title, 'Krebs Cycle')
    equal(byConcept.get('dna')?.examWeight, 0) // in mastery but not weighted
    equal(byConcept.get('examOnly')?.mastery, 0) // weighted but never practised
  })
})

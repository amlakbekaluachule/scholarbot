import { suite, test, ok, equal, approx, deepEqual, isInRange } from '../harness'
import {
  ResponseRecord,
  wilsonInterval,
  topicAccuracy,
  classifyNumericError,
  misconceptionClusters,
  generateStudyPlan,
} from '../../lib/learning/analytics'
import { KnowledgeGraph } from '../../lib/learning/graph'
import { createCard, reviewCard, DAY_MS } from '../../lib/learning/srs'

const T0 = Date.UTC(2027, 0, 1)

function records(
  concept: string,
  attempts: number,
  correct: number,
  extra: Partial<ResponseRecord> = {}
): ResponseRecord[] {
  return Array.from({ length: attempts }, (_, i) => ({
    itemId: `${concept}-item-${i}`,
    concept,
    correct: i < correct,
    timestamp: T0 + i * 1000,
    ...extra,
  }))
}

suite('analytics: Wilson intervals and topic accuracy', () => {
  test('wilsonInterval brackets the observed proportion and shrinks with n', () => {
    const small = wilsonInterval(3, 3)
    const large = wilsonInterval(90, 100)
    ok(small.lower < 1 && small.upper === 1)
    ok(large.lower > small.lower, 'more data at a similar rate should raise the floor')
    const empty = wilsonInterval(0, 0)
    equal(empty.lower, 0)
    equal(empty.upper, 1)
    const zero = wilsonInterval(0, 10)
    equal(zero.lower, 0)
    ok(zero.upper > 0 && zero.upper < 0.35)
  })

  test('topics rank by Wilson lower bound, not raw accuracy', () => {
    const stats = topicAccuracy([
      ...records('algebra', 20, 18),
      ...records('geometry', 20, 5),
      ...records('fractions', 4, 0),
      ...records('trigonometry', 3, 3), // perfect but tiny sample
    ])
    deepEqual(
      stats.map((s) => s.concept),
      ['fractions', 'geometry', 'trigonometry', 'algebra']
    )
    const trig = stats.find((s) => s.concept === 'trigonometry')!
    equal(trig.accuracy, 1)
    const algebra = stats.find((s) => s.concept === 'algebra')!
    ok(trig.wilsonLower < algebra.wilsonLower, 'small perfect sample must not outrank a large strong one')
    approx(algebra.accuracy, 0.9)
    equal(algebra.attempts, 20)
  })
})

suite('analytics: numeric error classification', () => {
  test('recognises sign, factor-of-ten and off-by-one slips', () => {
    equal(classifyNumericError('-12', '12'), 'sign-error')
    equal(classifyNumericError('250', '25'), 'factor-of-ten')
    equal(classifyNumericError('2.5', '25'), 'factor-of-ten')
    equal(classifyNumericError('8', '7'), 'off-by-one')
    equal(classifyNumericError('7', '7'), null)
    equal(classifyNumericError('abc', '5'), null)
    equal(classifyNumericError('13', '12'), 'off-by-one')
    equal(classifyNumericError('50', '12'), null)
  })
})

suite('analytics: misconception clustering', () => {
  function syntheticErrors(): ResponseRecord[] {
    const out: ResponseRecord[] = []
    // Six learners' worth of the same wrong distractor on fractions items.
    for (let i = 0; i < 6; i++) {
      out.push({
        itemId: `frac-mcq-${i}`,
        concept: 'fractions',
        correct: false,
        chosenAnswer: '1/4',
        correctAnswer: '1/2',
        timestamp: T0 + i,
      })
    }
    // Three sign errors in algebra.
    for (let i = 0; i < 3; i++) {
      out.push({
        itemId: `alg-num-${i}`,
        concept: 'algebra',
        correct: false,
        chosenAnswer: '-12',
        correctAnswer: '12',
        timestamp: T0 + i,
      })
    }
    // Two factor-of-ten errors in decimals.
    for (let i = 0; i < 2; i++) {
      out.push({
        itemId: `dec-num-${i}`,
        concept: 'decimals',
        correct: false,
        chosenAnswer: '250',
        correctAnswer: '25',
        timestamp: T0 + i,
      })
    }
    // One isolated error: below the reporting threshold.
    out.push({
      itemId: 'geo-1',
      concept: 'geometry',
      correct: false,
      chosenAnswer: 'triangle',
      correctAnswer: 'square',
      timestamp: T0,
    })
    // Correct answers never cluster.
    out.push(...records('fractions', 5, 5))
    return out
  }

  test('groups wrong answers by pattern, largest first, with shares', () => {
    const clusters = misconceptionClusters(syntheticErrors())
    equal(clusters.length, 3)
    equal(clusters[0].pattern, 'repeated-distractor')
    equal(clusters[0].concept, 'fractions')
    equal(clusters[0].count, 6)
    approx(clusters[0].shareOfErrors, 6 / 12)
    equal(clusters[1].pattern, 'sign-error')
    equal(clusters[1].count, 3)
    equal(clusters[2].pattern, 'factor-of-ten')
    for (const cluster of clusters) {
      ok(cluster.interpretation.length > 10)
      ok(cluster.remediation.length > 10)
      equal(cluster.itemIds.length, cluster.count)
      isInRange(cluster.shareOfErrors, 0, 1)
    }
  })

  test('explicit error tags form their own clusters', () => {
    const tagged: ResponseRecord[] = [0, 1, 2].map((i) => ({
      itemId: `t-${i}`,
      concept: 'grammar',
      correct: false,
      errorTag: 'subject-verb-agreement',
      timestamp: T0 + i,
    }))
    const clusters = misconceptionClusters(tagged)
    equal(clusters.length, 1)
    equal(clusters[0].pattern, 'tagged')
    equal(clusters[0].detail, 'subject-verb-agreement')
  })

  test('no wrong answers means no clusters', () => {
    deepEqual(misconceptionClusters(records('algebra', 5, 5)), [])
  })
})

suite('analytics: study plan generation', () => {
  test('plan merges SRS risk, misconceptions, weak topics and next concepts within budget', () => {
    // One card deep in forgetting territory.
    let card = createCard(T0)
    card = reviewCard(card, 4, T0)
    card = reviewCard(card, 4, T0 + DAY_MS)
    const now = T0 + 40 * DAY_MS

    const graph = new KnowledgeGraph()
    graph.addConcept({ id: 'numbers', title: 'Whole Numbers' })
    graph.addConcept({ id: 'fractions', title: 'Fractions' })
    graph.addPrerequisite('fractions', 'numbers')

    const plan = generateStudyPlan({
      records: [
        ...records('fractions', 10, 2),
        // Large, strong sample: Wilson lower bound above 0.8 even after
        // the three sign errors below are added.
        ...records('algebra', 100, 95),
        ...Array.from({ length: 3 }, (_, i) => ({
          itemId: `sign-${i}`,
          concept: 'algebra',
          correct: false,
          chosenAnswer: '-12',
          correctAnswer: '12',
          timestamp: T0 + i,
        })),
      ],
      graph,
      mastery: { numbers: { pLearned: 0.99, opportunities: 9, correctCount: 9 } },
      cards: [{ id: 'card-1', state: card }],
      now,
      days: 3,
      minutesPerDay: 45,
    })

    equal(plan.length, 3)
    for (const day of plan) ok(day.totalMinutes <= 45, `day ${day.dayIndex} over budget`)
    const allTasks = plan.flatMap((d) => d.tasks)
    const review = allTasks.find((t) => t.kind === 'review-cards')
    ok(review, 'expected an SRS review task')
    deepEqual(review!.cardIds, ['card-1'])
    equal(plan[0].tasks[0].kind, 'review-cards') // most urgent first
    ok(allTasks.some((t) => t.kind === 'weak-topic' && t.concept === 'fractions'))
    ok(allTasks.some((t) => t.kind === 'misconception'))
    ok(allTasks.some((t) => t.kind === 'next-concept' && t.concept === 'fractions'))
    // Strong topics are not assigned practice.
    ok(!allTasks.some((t) => t.kind === 'weak-topic' && t.concept === 'algebra'))
  })

  test('plan generation is deterministic', () => {
    const input = {
      records: [...records('fractions', 10, 2), ...records('geometry', 8, 3)],
      now: T0,
      days: 4,
      minutesPerDay: 30,
    }
    deepEqual(generateStudyPlan(input), generateStudyPlan(input))
  })

  test('empty inputs produce an empty (but well-formed) plan', () => {
    const plan = generateStudyPlan({ records: [], now: T0, days: 2 })
    equal(plan.length, 2)
    ok(plan.every((d) => d.tasks.length === 0 && d.totalMinutes === 0))
  })
})

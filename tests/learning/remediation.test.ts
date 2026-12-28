import { suite, test, ok, equal, deepEqual } from '../harness'
import { KnowledgeGraph } from '../../lib/learning/graph'
import { BktState } from '../../lib/learning/bkt'
import { MisconceptionCluster, ResponseRecord } from '../../lib/learning/analytics'
import {
  buildRemediationPath,
  buildRemediationPlan,
  remediationForRecords,
  recheckItemCount,
} from '../../lib/learning/remediation'

/**
 * Fixture curriculum:
 *   arithmetic -> fractions -> decimals -> percentages
 *                    \-------> ratios
 */
function fixtureGraph(): KnowledgeGraph {
  const graph = new KnowledgeGraph()
  graph.addConcept({ id: 'arithmetic', title: 'Arithmetic', estimatedMinutes: 15 })
  graph.addConcept({ id: 'fractions', title: 'Fractions', estimatedMinutes: 25 })
  graph.addConcept({ id: 'decimals', title: 'Decimals', estimatedMinutes: 20 })
  graph.addConcept({ id: 'percentages', title: 'Percentages', estimatedMinutes: 30 })
  graph.addConcept({ id: 'ratios', title: 'Ratios', estimatedMinutes: 20 })
  graph.addPrerequisite('fractions', 'arithmetic')
  graph.addPrerequisite('decimals', 'fractions')
  graph.addPrerequisite('percentages', 'decimals')
  graph.addPrerequisite('percentages', 'fractions')
  graph.addPrerequisite('ratios', 'fractions')
  return graph
}

function cluster(partial: Partial<MisconceptionCluster>): MisconceptionCluster {
  return {
    id: 'percentages:factor-of-ten:',
    concept: 'percentages',
    pattern: 'factor-of-ten',
    detail: '',
    count: 4,
    shareOfErrors: 0.5,
    itemIds: ['q1', 'q2', 'q3', 'q4'],
    interpretation: 'Answers are off by exactly a factor of ten.',
    remediation: 'Practise decimal place value.',
    ...partial,
  }
}

const state = (pLearned: number): BktState => ({
  pLearned,
  opportunities: 10,
  correctCount: Math.round(pLearned * 10),
})

suite('remediation: path construction', () => {
  test('unmastered prerequisites come first in study order, then target, then recheck', () => {
    const graph = fixtureGraph()
    const mastery = {
      arithmetic: state(0.99), // mastered -> excluded
      fractions: state(0.4), // unmastered prerequisite
      // decimals absent from the map -> unmastered prerequisite
      percentages: state(0.5),
    }
    const path = buildRemediationPath(graph, cluster({}), mastery)
    deepEqual(
      path.steps.map((s) => `${s.kind}:${s.conceptId}`),
      [
        'prerequisite:fractions',
        'prerequisite:decimals',
        'target:percentages',
        'recheck:percentages',
      ]
    )
    equal(path.totalMinutes, 25 + 20 + 30 + path.steps[3].minutes)
    equal(path.errorCount, 4)
    equal(path.clusterId, 'percentages:factor-of-ten:')
  })

  test('ordering invariants hold on a diamond graph: no concept precedes its own prerequisites', () => {
    const graph = fixtureGraph()
    const path = buildRemediationPath(graph, cluster({}), {}) // nothing mastered
    const indexOf = new Map(path.steps.map((s, i) => [s.conceptId + ':' + s.kind, i]))
    const stepIndex = (kind: string, id: string) => indexOf.get(`${id}:${kind}`)!
    // Every prerequisite step appears before the target step, and any
    // prerequisite that is itself in the path precedes its dependents.
    const targetAt = stepIndex('target', 'percentages')
    for (const step of path.steps) {
      if (step.kind !== 'prerequisite') continue
      ok(stepIndex('prerequisite', step.conceptId) < targetAt)
      for (const prereq of graph.prerequisitesOf(step.conceptId)) {
        const prereqStep = path.steps.findIndex(
          (s) => s.kind === 'prerequisite' && s.conceptId === prereq
        )
        if (prereqStep >= 0) {
          ok(prereqStep < stepIndex('prerequisite', step.conceptId),
            `${prereq} must precede ${step.conceptId}`)
        }
      }
    }
    equal(path.steps[path.steps.length - 1].kind, 'recheck')
    deepEqual(
      path.steps.map((s) => s.conceptId),
      ['arithmetic', 'fractions', 'decimals', 'percentages', 'percentages']
    )
  })

  test('mastered prerequisites are skipped; the target is kept even when BKT calls it mastered', () => {
    const graph = fixtureGraph()
    const mastery = {
      arithmetic: state(0.99),
      fractions: state(0.98),
      decimals: state(0.97),
      percentages: state(0.99), // BKT says mastered; the error cluster disagrees
    }
    const path = buildRemediationPath(graph, cluster({}), mastery)
    deepEqual(
      path.steps.map((s) => s.kind),
      ['target', 'recheck']
    )
  })

  test('a concept outside the graph still gets a target + recheck path', () => {
    const graph = fixtureGraph()
    const path = buildRemediationPath(
      graph,
      cluster({ id: 'essay-structure:unclassified:', concept: 'essay-structure', pattern: 'unclassified' }),
      {}
    )
    equal(path.steps.length, 2)
    equal(path.steps[0].kind, 'target')
    equal(path.steps[0].title, 'essay-structure') // falls back to the raw tag
    equal(path.steps[1].kind, 'recheck')
  })

  test('recheck size scales with the cluster and is capped', () => {
    equal(recheckItemCount(1), 3)
    equal(recheckItemCount(3), 3)
    equal(recheckItemCount(7), 7)
    equal(recheckItemCount(50), 10)
    const graph = fixtureGraph()
    const big = buildRemediationPath(graph, cluster({ count: 50 }), {})
    const recheck = big.steps[big.steps.length - 1]
    equal(recheck.itemCount, 10)
    equal(recheck.minutes, 20) // 10 items * 2 minutes
  })
})

suite('remediation: from response records', () => {
  const wrongPercentages = (n: number): ResponseRecord[] =>
    Array.from({ length: n }, (_, i) => ({
      itemId: `pct-${i}`,
      concept: 'percentages',
      correct: false,
      chosenAnswer: '450',
      correctAnswer: '45',
      timestamp: 1000 + i,
    }))

  test('records -> clusters -> paths, end to end', () => {
    const graph = fixtureGraph()
    const paths = remediationForRecords(graph, wrongPercentages(3), {
      arithmetic: state(0.99),
    })
    equal(paths.length, 1)
    equal(paths[0].concept, 'percentages')
    equal(paths[0].pattern, 'factor-of-ten')
    equal(paths[0].steps[0].conceptId, 'fractions')
    equal(paths[0].steps[paths[0].steps.length - 1].kind, 'recheck')
  })

  test('no misconception clusters means an empty plan', () => {
    const graph = fixtureGraph()
    equal(remediationForRecords(graph, [], {}).length, 0)
    const correct = wrongPercentages(3).map((r) => ({ ...r, correct: true }))
    equal(remediationForRecords(graph, correct, {}).length, 0)
    equal(buildRemediationPlan(graph, [], {}).length, 0)
  })

  test('multiple clusters produce multiple paths, largest first', () => {
    const graph = fixtureGraph()
    const records = [
      ...wrongPercentages(4),
      ...Array.from({ length: 2 }, (_, i) => ({
        itemId: `dec-${i}`,
        concept: 'decimals',
        correct: false,
        chosenAnswer: '-3',
        correctAnswer: '3',
        timestamp: 2000 + i,
      })),
    ]
    const paths = remediationForRecords(graph, records, {})
    equal(paths.length, 2)
    equal(paths[0].concept, 'percentages')
    equal(paths[0].errorCount, 4)
    equal(paths[1].concept, 'decimals')
    equal(paths[1].pattern, 'sign-error')
  })
})

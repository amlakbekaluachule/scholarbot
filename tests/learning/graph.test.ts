import { suite, test, ok, equal, deepEqual, throws, rng } from '../harness'
import { KnowledgeGraph } from '../../lib/learning/graph'
import { BktState } from '../../lib/learning/bkt'
import {
  availableConcepts,
  blockedConcepts,
  recommendNext,
  buildLearningPath,
  masteryReport,
} from '../../lib/learning/recommender'

function algebraGraph(): KnowledgeGraph {
  const g = new KnowledgeGraph()
  g.addConcept({ id: 'numbers', title: 'Whole Numbers', difficulty: 1 })
  g.addConcept({ id: 'fractions', title: 'Fractions', difficulty: 2 })
  g.addConcept({ id: 'decimals', title: 'Decimals', difficulty: 2 })
  g.addConcept({ id: 'ratios', title: 'Ratios', difficulty: 3 })
  g.addConcept({ id: 'proportions', title: 'Proportions', difficulty: 3 })
  g.addConcept({ id: 'percentages', title: 'Percentages', difficulty: 3 })
  g.addConcept({ id: 'linear-equations', title: 'Linear Equations', difficulty: 4 })
  g.addPrerequisite('fractions', 'numbers')
  g.addPrerequisite('decimals', 'fractions')
  g.addPrerequisite('ratios', 'fractions')
  g.addPrerequisite('proportions', 'ratios')
  g.addPrerequisite('percentages', 'decimals')
  g.addPrerequisite('percentages', 'ratios')
  g.addPrerequisite('linear-equations', 'decimals')
  return g
}

const mastered = (p = 0.99): BktState => ({ pLearned: p, opportunities: 10, correctCount: 9 })

suite('graph: structure and invariants', () => {
  test('prerequisites, dependents and transitive closure', () => {
    const g = algebraGraph()
    deepEqual(g.prerequisitesOf('percentages').sort(), ['decimals', 'ratios'])
    deepEqual(g.dependentsOf('fractions').sort(), ['decimals', 'ratios'])
    const trans = g.transitivePrerequisites('percentages')
    deepEqual([...trans].sort(), ['decimals', 'fractions', 'numbers', 'ratios'])
    deepEqual([...g.transitiveDependents('numbers')].sort(), [
      'decimals',
      'fractions',
      'linear-equations',
      'percentages',
      'proportions',
      'ratios',
    ])
    deepEqual(g.roots(), ['numbers'])
  })

  test('topological order places every concept after its prerequisites', () => {
    const g = algebraGraph()
    const order = g.topologicalOrder()
    equal(order.length, g.size)
    const position = new Map(order.map((id, i) => [id, i]))
    for (const id of g.conceptIds()) {
      for (const prereq of g.prerequisitesOf(id)) {
        ok(position.get(prereq)! < position.get(id)!, `${prereq} must precede ${id}`)
      }
    }
  })

  test('cycles, duplicates and unknown endpoints are rejected', () => {
    const g = algebraGraph()
    throws(() => g.addPrerequisite('numbers', 'proportions')) // would close a cycle
    throws(() => g.addPrerequisite('fractions', 'fractions'))
    throws(() => g.addPrerequisite('fractions', 'numbers')) // duplicate edge
    throws(() => g.addPrerequisite('fractions', 'nope'))
    throws(() => g.addConcept({ id: 'fractions', title: 'Again' }))
    throws(() => g.getConcept('nope'))
  })

  test('depthOf measures the longest prerequisite chain', () => {
    const g = algebraGraph()
    equal(g.depthOf('numbers'), 0)
    equal(g.depthOf('fractions'), 1)
    equal(g.depthOf('proportions'), 3) // numbers -> fractions -> ratios -> proportions
    equal(g.depthOf('percentages'), 3)
  })

  test('toData/fromData round-trips the graph', () => {
    const g = algebraGraph()
    const copy = KnowledgeGraph.fromData(g.toData())
    deepEqual(copy.topologicalOrder(), g.topologicalOrder())
    deepEqual(copy.toData(), g.toData())
  })
})

suite('recommender: prerequisite gating', () => {
  test('with no mastery, only root concepts are available', () => {
    const g = algebraGraph()
    deepEqual(availableConcepts(g, {}), ['numbers'])
    const recs = recommendNext(g, {})
    equal(recs.length, 1)
    equal(recs[0].conceptId, 'numbers')
  })

  test('mastering numbers unlocks fractions but nothing downstream', () => {
    const g = algebraGraph()
    const mastery = { numbers: mastered() }
    deepEqual(availableConcepts(g, mastery), ['fractions'])
    const blocked = blockedConcepts(g, mastery)
    const percentages = blocked.find((b) => b.conceptId === 'percentages')
    deepEqual(percentages?.missingPrerequisites.sort(), ['decimals', 'ratios'])
  })

  test('a concept just below the mastery threshold still counts as unmastered', () => {
    const g = algebraGraph()
    const mastery = { numbers: mastered(0.94) }
    deepEqual(availableConcepts(g, mastery), ['numbers'])
  })

  test('property: recommendations never violate prerequisites on random DAGs', () => {
    const rand = rng(555)
    for (let trial = 0; trial < 60; trial++) {
      const n = 4 + Math.floor(rand() * 9)
      const g = new KnowledgeGraph()
      for (let i = 0; i < n; i++) g.addConcept({ id: `c${i}`, title: `Concept ${i}` })
      for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
          if (rand() < 0.3) g.addPrerequisite(`c${j}`, `c${i}`)
        }
      }
      const mastery: Record<string, BktState> = {}
      for (let i = 0; i < n; i++) {
        if (rand() < 0.7) {
          mastery[`c${i}`] = { pLearned: rand(), opportunities: 3, correctCount: 2 }
        }
      }
      for (const rec of recommendNext(g, mastery)) {
        ok(rec.pLearned < 0.95, 'recommended an already-mastered concept')
        for (const prereq of g.prerequisitesOf(rec.conceptId)) {
          ok(
            (mastery[prereq]?.pLearned ?? 0) >= 0.95,
            `trial ${trial}: recommended ${rec.conceptId} before prerequisite ${prereq}`
          )
        }
      }
      // The learning path must be a valid completion order.
      const path = buildLearningPath(g, mastery)
      const seen = new Set<string>()
      const done = (id: string) => (mastery[id]?.pLearned ?? 0) >= 0.95 || seen.has(id)
      for (const id of path) {
        for (const prereq of g.prerequisitesOf(id)) ok(done(prereq), `path order violated at ${id}`)
        seen.add(id)
      }
      // Every concept is either already mastered or appears in the path.
      for (const id of g.conceptIds()) {
        ok((mastery[id]?.pLearned ?? 0) >= 0.95 || seen.has(id), `concept ${id} missing from path`)
      }
    }
  })

  test('learning path covers the whole curriculum in prerequisite order', () => {
    const g = algebraGraph()
    const path = buildLearningPath(g, {})
    equal(path.length, g.size)
    equal(path[0], 'numbers')
    const position = new Map(path.map((id, i) => [id, i]))
    for (const id of g.conceptIds()) {
      for (const prereq of g.prerequisitesOf(id)) {
        ok(position.get(prereq)! < position.get(id)!)
      }
    }
  })

  test('hub concepts outrank leaves at equal mastery (unlock leverage)', () => {
    const g = new KnowledgeGraph()
    g.addConcept({ id: 'hub', title: 'Hub', difficulty: 3 })
    g.addConcept({ id: 'leaf', title: 'Leaf', difficulty: 3 })
    g.addConcept({ id: 'down-1', title: 'Downstream 1' })
    g.addConcept({ id: 'down-2', title: 'Downstream 2' })
    g.addPrerequisite('down-1', 'hub')
    g.addPrerequisite('down-2', 'hub')
    const recs = recommendNext(g, {})
    equal(recs[0].conceptId, 'hub')
    deepEqual(recs[0].unlocks.sort(), ['down-1', 'down-2'])
  })

  test('mastery report summarises progress and remaining effort', () => {
    const g = algebraGraph()
    const report = masteryReport(g, {
      numbers: mastered(),
      fractions: { pLearned: 0.5, opportunities: 4, correctCount: 2 },
    })
    equal(report.totalConcepts, 7)
    deepEqual(report.mastered, ['numbers'])
    equal(report.inProgress.length, 1)
    equal(report.inProgress[0].conceptId, 'fractions')
    equal(report.notStarted.length, 5)
    deepEqual(report.availableNow, ['fractions'])
    approxEq(report.fractionMastered, 1 / 7)
    equal(report.estimatedMinutesRemaining, 6 * 20)
  })
})

function approxEq(actual: number, expected: number): void {
  if (Math.abs(actual - expected) > 1e-9) {
    throw new Error(`expected ${expected}, got ${actual}`)
  }
}

import { suite, test, ok, equal, approx, isInRange, throws, rng } from '../harness'
import {
  ESTIMATE_BOUND,
  raschProbability,
  itemInformation,
  testInformation,
  estimateAbility,
  fitRasch,
} from '../../lib/learning/irt'

suite('irt: Rasch response function', () => {
  test('probability is 0.5 when ability equals difficulty, and follows the logistic curve', () => {
    approx(raschProbability(0, 0), 0.5)
    approx(raschProbability(1.3, 1.3), 0.5)
    approx(raschProbability(1, 0), 0.7310585786300049, 1e-12)
    approx(raschProbability(0, 1), 1 - 0.7310585786300049, 1e-12)
    // Symmetry: P(theta, b) = 1 - P(b, theta).
    approx(raschProbability(0.7, -0.4), 1 - raschProbability(-0.4, 0.7), 1e-12)
  })

  test('probability is strictly increasing in ability and decreasing in difficulty', () => {
    let previous = -1
    for (let theta = -4; theta <= 4; theta += 0.5) {
      const p = raschProbability(theta, 0.3)
      ok(p > previous && p > 0 && p < 1)
      previous = p
    }
    ok(raschProbability(0, -2) > raschProbability(0, 0))
    ok(raschProbability(0, 0) > raschProbability(0, 2))
  })

  test('item information peaks at theta = difficulty with value 0.25', () => {
    approx(itemInformation(0.8, 0.8), 0.25)
    ok(itemInformation(0.8, 0.8) > itemInformation(2.8, 0.8))
    approx(
      testInformation(0.5, [0, 0.5, 1]),
      itemInformation(0.5, 0) + itemInformation(0.5, 0.5) + itemInformation(0.5, 1)
    )
  })

  test('non-finite parameters are rejected', () => {
    throws(() => raschProbability(NaN, 0))
    throws(() => raschProbability(0, Infinity))
  })
})

suite('irt: ability estimation with known difficulties', () => {
  test('matches the closed-form logit for equal difficulties', () => {
    // With all b = 0 the MLE solves sigmoid(theta) = correct/total.
    approx(estimateAbility([true, true, true, false], [0, 0, 0, 0]).ability, Math.log(3), 1e-4)
    approx(estimateAbility([true, false], [0, 0]).ability, 0, 1e-4)
    approx(estimateAbility([true, false, false], [0, 0, 0]).ability, Math.log(0.5), 1e-4)
  })

  test('harder items earn more ability for the same number correct', () => {
    const easy = estimateAbility([true, true, false], [-2, -2, -2])
    const hard = estimateAbility([true, true, false], [1.5, 1.5, 1.5])
    ok(hard.ability > easy.ability)
  })

  test('monotonicity: flipping an answer to correct never lowers the estimate', () => {
    // Property test over random non-extreme patterns: the Rasch
    // log-likelihood is strictly concave, so one more correct answer
    // must move the MLE up (or leave it pinned at the bound).
    const rand = rng(4242)
    const difficulties = [-1.8, -1.2, -0.6, 0, 0.6, 1.2, 1.8]
    for (let trial = 0; trial < 200; trial++) {
      const pattern = difficulties.map(() => rand() < 0.5)
      if (pattern.every((v) => v) || pattern.every((v) => !v)) continue
      const before = estimateAbility(pattern, difficulties).ability
      const wrongIndexes = pattern.map((v, i) => (v ? -1 : i)).filter((i) => i >= 0)
      const flip = wrongIndexes[Math.floor(rand() * wrongIndexes.length)]
      const flipped = pattern.slice()
      flipped[flip] = true
      const after = estimateAbility(flipped, difficulties).ability
      ok(after >= before - 1e-9, `flip lowered ability: ${before} -> ${after}`)
      if (before > -ESTIMATE_BOUND && before < ESTIMATE_BOUND) {
        ok(after > before, `interior flip should strictly raise ability: ${before} -> ${after}`)
      }
    }
  })

  test('extreme patterns are clamped to the bound and flagged, with finite output', () => {
    const allRight = estimateAbility([true, true, true, true], [0, 0, 0, 0])
    equal(allRight.extreme, true)
    equal(allRight.ability, ESTIMATE_BOUND)
    ok(Number.isFinite(allRight.standardError) && allRight.standardError > 0)
    const allWrong = estimateAbility([false, false, false], [0, 0, 0])
    equal(allWrong.extreme, true)
    equal(allWrong.ability, -ESTIMATE_BOUND)
    equal(estimateAbility([true, false], [0, 0]).extreme, false)
  })

  test('standard error shrinks as informative items are added', () => {
    const few = estimateAbility([true, false], [0, 0])
    const many = estimateAbility(
      [true, false, true, true, false, true, false, true],
      [0, 0, 0, 0, 0, 0, 0, 0]
    )
    ok(many.standardError < few.standardError)
  })

  test('invalid inputs are rejected', () => {
    throws(() => estimateAbility([], []))
    throws(() => estimateAbility([true], [0, 0]))
    throws(() => estimateAbility([true], [NaN]))
  })
})

suite('irt: joint estimation (JMLE)', () => {
  test('orders learners and items correctly on a hand-checkable matrix', () => {
    const fit = fitRasch([
      [true, true],
      [true, false],
      [false, false],
    ])
    ok(fit.abilities[0] > fit.abilities[1] && fit.abilities[1] > fit.abilities[2])
    ok(fit.difficulties[0] < fit.difficulties[1]) // item 1 answered correctly more often
    approx(
      fit.difficulties.reduce((a, b) => a + b, 0) / fit.difficulties.length,
      0,
      1e-9,
      'difficulties are centred to mean 0'
    )
    equal(fit.extremePersons[0], true) // first learner answered everything correctly
    equal(fit.extremePersons[1], false)
  })

  test('recovers generating abilities and difficulties from simulated learners', () => {
    const rand = rng(2028)
    const PERSONS = 100
    const ITEMS = 25
    const trueTheta: number[] = []
    const trueB: number[] = []
    for (let j = 0; j < PERSONS; j++) trueTheta.push(-2 + 4 * rand())
    for (let i = 0; i < ITEMS; i++) trueB.push(-1.8 + 3.6 * (i / (ITEMS - 1)))
    const meanB = trueB.reduce((a, b) => a + b, 0) / ITEMS
    for (let i = 0; i < ITEMS; i++) trueB[i] -= meanB
    const matrix = trueTheta.map((theta) =>
      trueB.map((b) => rand() < raschProbability(theta, b))
    )
    const fit = fitRasch(matrix)
    equal(fit.converged, true)
    equal(fit.abilities.length, PERSONS)
    equal(fit.difficulties.length, ITEMS)
    const mae = (a: number[], b: number[]) =>
      a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0) / a.length
    const corr = (a: number[], b: number[]) => {
      const ma = a.reduce((x, y) => x + y, 0) / a.length
      const mb = b.reduce((x, y) => x + y, 0) / b.length
      let num = 0
      let da = 0
      let db = 0
      for (let i = 0; i < a.length; i++) {
        num += (a[i] - ma) * (b[i] - mb)
        da += (a[i] - ma) ** 2
        db += (b[i] - mb) ** 2
      }
      return num / Math.sqrt(da * db)
    }
    // Tolerances sit well outside the seeded run's measured error
    // (theta MAE 0.43, difficulty MAE 0.18) and inside what the test
    // information supports (mean ability SE ~0.52 at 25 items).
    ok(mae(fit.abilities, trueTheta) < 0.55, `ability MAE ${mae(fit.abilities, trueTheta)}`)
    ok(corr(fit.abilities, trueTheta) > 0.88, `ability corr ${corr(fit.abilities, trueTheta)}`)
    ok(mae(fit.difficulties, trueB) < 0.3, `difficulty MAE ${mae(fit.difficulties, trueB)}`)
    ok(corr(fit.difficulties, trueB) > 0.95, `difficulty corr ${corr(fit.difficulties, trueB)}`)
    for (const se of [...fit.abilityStandardErrors, ...fit.difficultyStandardErrors]) {
      ok(Number.isFinite(se) && se > 0)
    }
    ok(Number.isFinite(fit.logLikelihood) && fit.logLikelihood < 0)
  })

  test('an all-correct learner is flagged extreme and does not break convergence', () => {
    const matrix = [
      [true, true, true, true],
      [true, true, false, false],
      [false, true, false, true],
      [false, false, false, true],
    ]
    const fit = fitRasch(matrix)
    equal(fit.extremePersons[0], true)
    equal(fit.abilities[0], ESTIMATE_BOUND)
    equal(fit.converged, true)
    ok(fit.abilities[0] > fit.abilities[3])
  })

  test('invalid matrices are rejected', () => {
    throws(() => fitRasch([]))
    throws(() => fitRasch([[]]))
    throws(() => fitRasch([[true], [true, false]]))
    throws(() => fitRasch([[true, 'yes' as unknown as boolean]]))
  })
})

import { suite, test, ok, equal, approx, isInRange, throws, rng } from '../harness'
import {
  BktParams,
  DEFAULT_BKT_PARAMS,
  createBktState,
  updateBkt,
  predictCorrect,
  traceSequence,
  learningCurve,
  isMastered,
  opportunitiesToMastery,
  logLikelihood,
  fitBktParams,
} from '../../lib/learning/bkt'

suite('bkt: update rule', () => {
  test('one correct answer from the prior matches the hand-computed posterior', () => {
    // P(L|+) = .1*.9 / (.1*.9 + .9*.2) = 1/3; then + (2/3)*.15 -> 0.43333
    const state = updateBkt(createBktState(), true)
    approx(state.pLearned, 0.4333333, 1e-6)
    equal(state.opportunities, 1)
    equal(state.correctCount, 1)
  })

  test('one incorrect answer from the prior: evidence drops, learning step partly offsets', () => {
    // P(L|-) = .1*.1 / (.1*.1 + .9*.8) = 0.013699; + (1-0.013699)*.15 -> 0.161644
    const state = updateBkt(createBktState(), false)
    approx(state.pLearned, 0.161644, 1e-5)
    equal(state.correctCount, 0)
  })

  test('an incorrect answer from high mastery lowers pLearned substantially', () => {
    const high = { pLearned: 0.9, opportunities: 20, correctCount: 18 }
    const after = updateBkt(high, false)
    ok(after.pLearned < 0.65, `expected drop from 0.9, got ${after.pLearned}`)
  })

  test('a correct answer always raises pLearned (property over random states)', () => {
    const rand = rng(1234)
    for (let i = 0; i < 500; i++) {
      const p = rand()
      const state = { pLearned: p, opportunities: 0, correctCount: 0 }
      const after = updateBkt(state, true)
      ok(after.pLearned > p, `correct answer lowered pLearned at p=${p}`)
      isInRange(after.pLearned, 0, 1)
    }
  })

  test('pLearned stays in [0,1] over long random response sequences', () => {
    const rand = rng(77)
    let state = createBktState()
    for (let i = 0; i < 2000; i++) {
      state = updateBkt(state, rand() < 0.6)
      isInRange(state.pLearned, 0, 1)
    }
    equal(state.opportunities, 2000)
  })

  test('repeated correct answers reach mastery; incorrect answers delay it', () => {
    const needed = opportunitiesToMastery()
    ok(Number.isFinite(needed) && needed > 0)
    const mastered = traceSequence(new Array(needed).fill(true))
    ok(isMastered(mastered))
    const almost = traceSequence(new Array(needed - 1).fill(true))
    ok(!isMastered(almost))

    const mixed = traceSequence([true, true, false, true, true, false, true, true])
    const clean = traceSequence([true, true, true, true, true, true, true, true])
    ok(mixed.pLearned < clean.pLearned)
  })

  test('learningCurve is the running pLearned trace', () => {
    const curve = learningCurve([true, false, true])
    equal(curve.length, 3)
    approx(curve[0], updateBkt(createBktState(), true).pLearned)
    ok(curve[2] > curve[1]) // correct after incorrect recovers ground
  })

  test('predictCorrect interpolates between guess and 1 - slip', () => {
    approx(predictCorrect({ pLearned: 0, opportunities: 0, correctCount: 0 }), 0.2)
    approx(predictCorrect({ pLearned: 1, opportunities: 0, correctCount: 0 }), 0.9)
    approx(predictCorrect({ pLearned: 0.5, opportunities: 0, correctCount: 0 }), 0.55)
  })

  test('invalid parameters are rejected', () => {
    throws(() => createBktState({ ...DEFAULT_BKT_PARAMS, pGuess: 1.5 }))
    throws(() => createBktState({ ...DEFAULT_BKT_PARAMS, pSlip: 0 }))
    throws(() =>
      updateBkt(createBktState(), true, { ...DEFAULT_BKT_PARAMS, pGuess: 0.8, pSlip: 0.4 })
    )
  })
})

suite('bkt: parameter fitting', () => {
  test('grid search recovers generating parameters from simulated learners', () => {
    const truth: BktParams = { pInit: 0.2, pTransit: 0.2, pGuess: 0.15, pSlip: 0.1 }
    const rand = rng(2027)
    const sequences: boolean[][] = []
    for (let student = 0; student < 80; student++) {
      let learned = rand() < truth.pInit
      const sequence: boolean[] = []
      for (let step = 0; step < 14; step++) {
        const correct = learned ? rand() >= truth.pSlip : rand() < truth.pGuess
        sequence.push(correct)
        if (!learned && rand() < truth.pTransit) learned = true
      }
      sequences.push(sequence)
    }
    const fit = fitBktParams(sequences)
    equal(fit.sequencesUsed, 80)
    equal(fit.responsesUsed, 80 * 14)
    // The true parameters are on the search grid, so the MLE fit must do
    // at least as well as the truth on the observed data.
    ok(fit.logLikelihood >= logLikelihood(sequences, truth) - 1e-9)
    // And the recovered parameters should be in the truth's neighbourhood.
    ok(Math.abs(fit.params.pTransit - truth.pTransit) <= 0.15, JSON.stringify(fit.params))
    ok(Math.abs(fit.params.pGuess - truth.pGuess) <= 0.15, JSON.stringify(fit.params))
    ok(Math.abs(fit.params.pSlip - truth.pSlip) <= 0.15, JSON.stringify(fit.params))
  })

  test('fitting rejects empty input', () => {
    throws(() => fitBktParams([]))
    throws(() => fitBktParams([[], []]))
  })
})

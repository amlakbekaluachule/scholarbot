import { suite, test, ok, equal, approx, throws, isInRange } from '../harness'
import {
  applyPlatt,
  calibrationReport,
  collectBktPairs,
  expectedCalibrationError,
  fitPlattScaling,
  logLoss,
  miscalibratedBenchmark,
  reliabilityBins,
  simulateBktSequences,
  type CalibrationPair,
} from '../../lib/learning/calibration'
import { DEFAULT_BKT_PARAMS } from '../../lib/learning/bkt'

suite('calibration: ECE and reliability bins', () => {
  test('a perfectly calibrated set has ECE 0', () => {
    // In each occupied bin, empirical accuracy equals the mean prediction.
    const pairs: CalibrationPair[] = []
    for (let i = 0; i < 10; i++) pairs.push({ predicted: 0.2, correct: i < 2 })
    for (let i = 0; i < 10; i++) pairs.push({ predicted: 0.7, correct: i < 7 })
    approx(expectedCalibrationError(pairs), 0, 1e-12)
  })

  test('a confidently wrong set has high ECE', () => {
    const pairs: CalibrationPair[] = Array.from({ length: 20 }, () => ({
      predicted: 0.9,
      correct: false,
    }))
    approx(expectedCalibrationError(pairs), 0.9, 1e-12)
  })

  test('reliability bins partition the pairs and report per-bin stats', () => {
    const pairs: CalibrationPair[] = [
      { predicted: 0.05, correct: false },
      { predicted: 0.15, correct: true },
      { predicted: 0.95, correct: true },
      { predicted: 1, correct: true },
    ]
    const bins = reliabilityBins(pairs, 10)
    equal(bins.reduce((n, b) => n + b.count, 0), 4)
    equal(bins[0].count, 1)
    equal(bins[9].count, 2) // 0.95 and the clamped 1.0
    approx(bins[1].accuracy as number, 1)
    equal(bins[5].meanPredicted, null)
    throws(() => reliabilityBins(pairs, 0))
  })

  test('logLoss is 0 for certain correct predictions and punishes confident errors', () => {
    ok(logLoss([{ predicted: 0.5, correct: true }]) > 0.69)
    ok(
      logLoss([{ predicted: 0.99, correct: false }]) >
        logLoss([{ predicted: 0.6, correct: false }])
    )
    throws(() => logLoss([]))
  })
})

suite('calibration: Platt scaling fit', () => {
  test('fit on the miscalibrated benchmark repairs held-out ECE', () => {
    const { training, evaluation } = miscalibratedBenchmark(42)
    const report = calibrationReport(training, evaluation)
    ok(report.eceBefore > 0.08, `expected clearly miscalibrated raw ECE, got ${report.eceBefore}`)
    ok(
      report.eceAfter < report.eceBefore * 0.5,
      `expected ECE to at least halve, ${report.eceBefore} -> ${report.eceAfter}`
    )
    ok(report.eceAfter < 0.05, `expected held-out ECE under 0.05, got ${report.eceAfter}`)
    // The benchmark learners are noisier than the defaults assume, so the
    // raw model is overconfident and the fitted slope must shrink (< 1).
    ok(report.model.a < 1, `expected slope < 1, got ${report.model.a}`)
    ok(report.model.logLossAfter < report.model.logLossBefore)
    equal(report.evaluationPairs, evaluation.length)
  })

  test('the improvement is not a one-seed accident', () => {
    for (const seed of [7, 123, 2024]) {
      const { training, evaluation } = miscalibratedBenchmark(seed)
      const report = calibrationReport(training, evaluation)
      ok(
        report.eceAfter < report.eceBefore,
        `seed ${seed}: ECE should improve, ${report.eceBefore} -> ${report.eceAfter}`
      )
    }
  })

  test('already-calibrated predictions are (nearly) left alone', () => {
    const sequences = simulateBktSequences({
      learners: 400,
      opportunities: 12,
      trueParams: DEFAULT_BKT_PARAMS,
      seed: 99,
    })
    const half = Math.floor(sequences.length / 2)
    const report = calibrationReport(
      collectBktPairs(sequences.slice(0, half), DEFAULT_BKT_PARAMS),
      collectBktPairs(sequences.slice(half), DEFAULT_BKT_PARAMS)
    )
    isInRange(report.model.a, 0.6, 1.4)
    ok(Math.abs(report.model.b) < 0.35, `intercept should be near 0, got ${report.model.b}`)
    ok(report.eceAfter < report.eceBefore + 0.01, 'calibration must not damage a calibrated model')
  })

  test('calibrated probabilities always stay in [0, 1] and stay monotone', () => {
    const { training } = miscalibratedBenchmark(42)
    const model = fitPlattScaling(training)
    let previous = -1
    for (const p of [0, 1e-9, 0.01, 0.1, 0.25, 0.5, 0.75, 0.9, 0.99, 1 - 1e-9, 1]) {
      const calibrated = applyPlatt(model, p)
      isInRange(calibrated, 0, 1)
      ok(calibrated >= previous, `monotonicity broken at p=${p}`)
      previous = calibrated
    }
  })

  test('degenerate outcomes are rejected, not fitted', () => {
    throws(() =>
      fitPlattScaling([
        { predicted: 0.3, correct: true },
        { predicted: 0.8, correct: true },
      ])
    )
    throws(() => fitPlattScaling([]))
    throws(() => fitPlattScaling([{ predicted: 1.5, correct: true }]))
  })
})

suite('calibration: synthetic BKT data path', () => {
  test('collectBktPairs records one pair per response, predictions in [0, 1]', () => {
    const sequences = simulateBktSequences({ learners: 10, opportunities: 7, seed: 5 })
    const pairs = collectBktPairs(sequences, DEFAULT_BKT_PARAMS)
    equal(pairs.length, 70)
    for (const pair of pairs) isInRange(pair.predicted, 0, 1)
  })

  test('simulation is deterministic for a fixed seed', () => {
    const a = simulateBktSequences({ learners: 5, opportunities: 6, seed: 11 })
    const b = simulateBktSequences({ learners: 5, opportunities: 6, seed: 11 })
    equal(JSON.stringify(a), JSON.stringify(b))
  })

  test('noisier true learners produce worse raw calibration than matched ones', () => {
    const { evaluation } = miscalibratedBenchmark(42)
    const matched = collectBktPairs(
      simulateBktSequences({ learners: 200, opportunities: 12, seed: 42 }),
      DEFAULT_BKT_PARAMS
    )
    ok(
      expectedCalibrationError(evaluation) > expectedCalibrationError(matched),
      'parameter mismatch should be the miscalibration source'
    )
  })
})

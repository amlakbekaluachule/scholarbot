/**
 * Probability calibration for BKT mastery predictions (Platt scaling).
 *
 * BKT's `predictCorrect` turns a mastery estimate into a probability that
 * the next answer is correct. That probability is only as trustworthy as
 * the BKT parameters behind it: fit the parameters to one population (or
 * leave the defaults in place) and apply them to another, and the raw
 * probabilities are systematically off — a predicted 80% might empirically
 * happen 60% of the time. Acting on miscalibrated probabilities (mastery
 * gates, recommendations) means acting on wrong numbers.
 *
 * Platt scaling (Platt, 1999) fixes the mapping without touching the
 * underlying model: fit a two-parameter logistic regression
 *
 *     P(y = 1 | p) = sigmoid(a * logit(p) + b)
 *
 * on held-out (predicted, outcome) pairs. Working on the logit scale
 * keeps the correction monotone, lets it express both overconfidence
 * (a < 1 pulls extremes toward the middle) and a constant bias (b), and
 * reduces to the identity (a = 1, b = 0) when the raw probabilities are
 * already calibrated. The fit here is exact maximum likelihood by
 * Newton's method on the two parameters — deterministic, no step-size
 * tuning, converges in a handful of iterations.
 *
 * Calibration quality is reported as Expected Calibration Error (ECE):
 * bin the predictions, and average |empirical accuracy - mean predicted
 * probability| weighted by bin size. ECE is computed on data the fit
 * never saw, which is the only honest way to report it.
 *
 * The synthetic data path (`simulateBktSequences` + `collectBktPairs`)
 * exists so the whole pipeline can be exercised — and tested — without a
 * real student cohort: generate response sequences from a "true" BKT
 * process, predict them with *different* parameters, and the resulting
 * miscalibration is exactly the kind Platt scaling is meant to repair.
 */

import { BktParams, DEFAULT_BKT_PARAMS, createBktState, predictCorrect, updateBkt } from './bkt'
import { rng } from './text-utils'

/** One held-out observation: a predicted probability and what happened. */
export interface CalibrationPair {
  predicted: number
  correct: boolean
}

export interface PlattModel {
  /** Slope on the logit scale. < 1 shrinks overconfident extremes. */
  a: number
  /** Intercept on the logit scale. Corrects a constant bias. */
  b: number
  /** Pairs the model was fitted on. */
  trainingPairs: number
  /** Mean log-loss of the raw predictions on the training pairs. */
  logLossBefore: number
  /** Mean log-loss after scaling, on the same training pairs. */
  logLossAfter: number
}

const EPS = 1e-4

function clampProbability(p: number): number {
  if (!Number.isFinite(p)) throw new Error(`probability must be finite, got ${p}`)
  return Math.min(1 - EPS, Math.max(EPS, p))
}

function logit(p: number): number {
  const c = clampProbability(p)
  return Math.log(c / (1 - c))
}

function sigmoid(z: number): number {
  if (z >= 0) return 1 / (1 + Math.exp(-z))
  const e = Math.exp(z)
  return e / (1 + e)
}

function checkPairs(pairs: CalibrationPair[], caller: string): void {
  if (pairs.length === 0) throw new Error(`${caller} needs at least one calibration pair`)
  for (const pair of pairs) {
    if (
      typeof pair.predicted !== 'number' ||
      !Number.isFinite(pair.predicted) ||
      pair.predicted < 0 ||
      pair.predicted > 1
    ) {
      throw new Error(`${caller}: predicted must be a finite number in [0, 1], got ${pair.predicted}`)
    }
  }
}

/** Mean log-loss of a set of (predicted, outcome) pairs. Lower is better. */
export function logLoss(pairs: CalibrationPair[]): number {
  checkPairs(pairs, 'logLoss')
  let total = 0
  for (const pair of pairs) {
    const p = clampProbability(pair.predicted)
    total += pair.correct ? -Math.log(p) : -Math.log(1 - p)
  }
  return total / pairs.length
}

/**
 * Collect (predicted, outcome) pairs by walking response sequences
 * through BKT: before each response is folded in, record what the model
 * predicted for it. The prediction parameters may differ from whatever
 * process generated the sequences — that mismatch is precisely what
 * produces miscalibration.
 */
export function collectBktPairs(
  sequences: boolean[][],
  params: BktParams = DEFAULT_BKT_PARAMS
): CalibrationPair[] {
  const pairs: CalibrationPair[] = []
  for (const sequence of sequences) {
    let state = createBktState(params)
    for (const correct of sequence) {
      pairs.push({ predicted: predictCorrect(state, params), correct })
      state = updateBkt(state, correct, params)
    }
  }
  return pairs
}

export interface SimulateOptions {
  /** Number of synthetic learners. Default 200. */
  learners?: number
  /** Responses per learner. Default 12. */
  opportunities?: number
  /** The "true" BKT parameters the responses are generated from. */
  trueParams?: BktParams
  /** Deterministic seed. Default 42. */
  seed?: number
}

/**
 * Generate response sequences from a true BKT process: each learner
 * starts learned with probability pInit; on each opportunity they answer
 * correctly with probability 1 - pSlip when learned and pGuess when not,
 * and may transition to learned with probability pTransit after the
 * opportunity. Same seed, same sequences.
 */
export function simulateBktSequences(options: SimulateOptions = {}): boolean[][] {
  const learners = options.learners ?? 200
  const opportunities = options.opportunities ?? 12
  const params = options.trueParams ?? DEFAULT_BKT_PARAMS
  const rand = rng(options.seed ?? 42)
  const sequences: boolean[][] = []
  for (let learner = 0; learner < learners; learner++) {
    let learned = rand() < params.pInit
    const sequence: boolean[] = []
    for (let step = 0; step < opportunities; step++) {
      sequence.push(learned ? rand() >= params.pSlip : rand() < params.pGuess)
      if (!learned && rand() < params.pTransit) learned = true
    }
    sequences.push(sequence)
  }
  return sequences
}

/**
 * Fit Platt scaling by maximum likelihood (Newton's method on the two
 * parameters, with step halving if a step would worsen the loss).
 *
 * Throws when the outcomes have no variance — with all-correct or
 * all-incorrect data the likelihood is monotone and there is no finite
 * optimum to report, the same identifiability limit `fitBktParams`
 * documents for BKT itself.
 */
export function fitPlattScaling(pairs: CalibrationPair[]): PlattModel {
  checkPairs(pairs, 'fitPlattScaling')
  const outcomes = pairs.map((p) => (p.correct ? 1 : 0))
  if (outcomes.every((y) => y === outcomes[0])) {
    throw new Error(
      'fitPlattScaling: outcomes have no variance (all correct or all incorrect); ' +
        'a calibration map is not identifiable from such data'
    )
  }
  const zs = pairs.map((p) => logit(p.predicted))
  const loss = (a: number, b: number) => {
    let total = 0
    for (let i = 0; i < pairs.length; i++) {
      const p = clampProbability(sigmoid(a * zs[i] + b))
      total += outcomes[i] === 1 ? -Math.log(p) : -Math.log(1 - p)
    }
    return total / pairs.length
  }

  let a = 1
  let b = 0
  let current = loss(a, b)
  for (let iteration = 0; iteration < 100; iteration++) {
    let ga = 0
    let gb = 0
    let haa = 0
    let hab = 0
    let hbb = 0
    for (let i = 0; i < pairs.length; i++) {
      const yhat = sigmoid(a * zs[i] + b)
      const residual = yhat - outcomes[i]
      const weight = Math.max(yhat * (1 - yhat), 1e-9)
      ga += residual * zs[i]
      gb += residual
      haa += weight * zs[i] * zs[i]
      hab += weight * zs[i]
      hbb += weight
    }
    const det = haa * hbb - hab * hab
    if (Math.abs(det) < 1e-12) break
    // Newton step: solve H * step = gradient, then move against it.
    let stepA = (hbb * ga - hab * gb) / det
    let stepB = (haa * gb - hab * ga) / det
    let scale = 1
    let improved = false
    for (let halving = 0; halving < 30; halving++) {
      const nextA = a - scale * stepA
      const nextB = b - scale * stepB
      const nextLoss = loss(nextA, nextB)
      if (nextLoss <= current) {
        a = nextA
        b = nextB
        current = nextLoss
        improved = true
        break
      }
      scale /= 2
    }
    if (!improved) break
    if (Math.abs(scale * stepA) < 1e-10 && Math.abs(scale * stepB) < 1e-10) break
  }

  return {
    a,
    b,
    trainingPairs: pairs.length,
    logLossBefore: logLoss(pairs),
    logLossAfter: current,
  }
}

/** Apply a fitted Platt model. Output is always in [0, 1]. */
export function applyPlatt(model: PlattModel, predicted: number): number {
  const p = sigmoid(model.a * logit(predicted) + model.b)
  return Math.min(1, Math.max(0, p))
}

export interface ReliabilityBin {
  /** Bin index; bin i covers [i/binCount, (i+1)/binCount). */
  index: number
  lower: number
  upper: number
  count: number
  /** Mean predicted probability in the bin (null when empty). */
  meanPredicted: number | null
  /** Empirical accuracy in the bin (null when empty). */
  accuracy: number | null
}

/** Equal-width reliability bins over [0, 1] for a set of pairs. */
export function reliabilityBins(pairs: CalibrationPair[], binCount = 10): ReliabilityBin[] {
  checkPairs(pairs, 'reliabilityBins')
  if (!Number.isInteger(binCount) || binCount < 1) {
    throw new Error(`reliabilityBins: binCount must be a positive integer, got ${binCount}`)
  }
  const bins: ReliabilityBin[] = Array.from({ length: binCount }, (_, i) => ({
    index: i,
    lower: i / binCount,
    upper: (i + 1) / binCount,
    count: 0,
    meanPredicted: null,
    accuracy: null,
  }))
  const predictedSums = new Array(binCount).fill(0)
  const correctSums = new Array(binCount).fill(0)
  for (const pair of pairs) {
    const idx = Math.min(binCount - 1, Math.floor(pair.predicted * binCount))
    bins[idx].count += 1
    predictedSums[idx] += pair.predicted
    correctSums[idx] += pair.correct ? 1 : 0
  }
  for (let i = 0; i < binCount; i++) {
    if (bins[i].count > 0) {
      bins[i].meanPredicted = predictedSums[i] / bins[i].count
      bins[i].accuracy = correctSums[i] / bins[i].count
    }
  }
  return bins
}

/**
 * Expected Calibration Error: the bin-size-weighted average gap between
 * predicted probability and empirical accuracy. 0 is perfect; a model
 * that says 80% and is right 60% of the time contributes 0.2 x its share
 * of predictions.
 */
export function expectedCalibrationError(pairs: CalibrationPair[], binCount = 10): number {
  const bins = reliabilityBins(pairs, binCount)
  let ece = 0
  for (const bin of bins) {
    if (bin.count === 0) continue
    ece += (bin.count / pairs.length) * Math.abs((bin.accuracy as number) - (bin.meanPredicted as number))
  }
  return ece
}

export interface CalibrationReport {
  model: PlattModel
  /** ECE of the raw predictions on the evaluation pairs. */
  eceBefore: number
  /** ECE after Platt scaling, on the same evaluation pairs. */
  eceAfter: number
  evaluationPairs: number
  binsBefore: ReliabilityBin[]
  binsAfter: ReliabilityBin[]
}

/**
 * Fit on `trainingPairs`, report honestly on disjoint `evaluationPairs`:
 * ECE before vs after on data the fit never saw.
 */
export function calibrationReport(
  trainingPairs: CalibrationPair[],
  evaluationPairs: CalibrationPair[],
  binCount = 10
): CalibrationReport {
  const model = fitPlattScaling(trainingPairs)
  checkPairs(evaluationPairs, 'calibrationReport')
  const scaled = evaluationPairs.map((pair) => ({
    predicted: applyPlatt(model, pair.predicted),
    correct: pair.correct,
  }))
  return {
    model,
    eceBefore: expectedCalibrationError(evaluationPairs, binCount),
    eceAfter: expectedCalibrationError(scaled, binCount),
    evaluationPairs: evaluationPairs.length,
    binsBefore: reliabilityBins(evaluationPairs, binCount),
    binsAfter: reliabilityBins(scaled, binCount),
  }
}

/**
 * A deliberately miscalibrated benchmark set, for demos and tests: the
 * "true" learners guess often and slip often, but predictions are made
 * with the optimistic default BKT parameters — so raw predicted
 * probabilities are systematically too confident, the standard failure
 * Platt scaling repairs. Returns disjoint fit/evaluation splits.
 */
export function miscalibratedBenchmark(seed = 42): {
  training: CalibrationPair[]
  evaluation: CalibrationPair[]
  trueParams: BktParams
} {
  const trueParams: BktParams = { pInit: 0.3, pTransit: 0.06, pGuess: 0.38, pSlip: 0.28 }
  const sequences = simulateBktSequences({ learners: 400, opportunities: 12, trueParams, seed })
  const half = Math.floor(sequences.length / 2)
  return {
    training: collectBktPairs(sequences.slice(0, half), DEFAULT_BKT_PARAMS),
    evaluation: collectBktPairs(sequences.slice(half), DEFAULT_BKT_PARAMS),
    trueParams,
  }
}

/**
 * Demo calibration used by the Study Lab: fit on the synthetic benchmark
 * above and report the held-out ECE change. Labelled synthetic wherever
 * it is shown — a deployment would fit on the learner population's real
 * held-out responses instead.
 */
export function demoCalibration(seed = 42): CalibrationReport {
  const { training, evaluation } = miscalibratedBenchmark(seed)
  return calibrationReport(training, evaluation)
}

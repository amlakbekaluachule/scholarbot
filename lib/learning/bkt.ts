/**
 * Bayesian Knowledge Tracing (BKT).
 *
 * BKT (Corbett & Anderson, 1994) models each concept as a hidden binary
 * state — the learner either knows it or does not — and maintains a
 * probability `pLearned` that is updated after every observed answer:
 *
 *   evidence step (Bayes' rule, given the observation):
 *     correct:   P(L | +) = P(L)(1 - S) / [P(L)(1 - S) + (1 - P(L)) G]
 *     incorrect: P(L | -) = P(L) S       / [P(L) S       + (1 - P(L))(1 - G)]
 *   learning step (the learner may acquire the skill on this opportunity):
 *     P(L') = P(L | obs) + (1 - P(L | obs)) * T
 *
 * where S is the slip probability (knows it, answers wrong), G the guess
 * probability (does not know it, answers right), and T the per-opportunity
 * transition probability of learning the concept.
 *
 * Two honest properties of the model worth knowing:
 *  - A correct answer always raises pLearned (whenever 1 - S > G).
 *  - An incorrect answer from a *low* pLearned can still raise it slightly,
 *    because the learning step T applies on every opportunity. That is the
 *    model working as designed, not a bug.
 *
 * The module also fits parameters to observed response sequences by grid
 * search over log-likelihood (`fitBktParams`), which is how a deployment
 * would calibrate the defaults per concept from real student data.
 */

export interface BktParams {
  /** Prior probability the concept is already learned. */
  pInit: number
  /** Probability of transitioning to learned on each opportunity. */
  pTransit: number
  /** Probability of a correct answer despite not knowing the concept. */
  pGuess: number
  /** Probability of a wrong answer despite knowing the concept. */
  pSlip: number
}

export interface BktState {
  pLearned: number
  opportunities: number
  correctCount: number
}

export const DEFAULT_BKT_PARAMS: BktParams = {
  pInit: 0.1,
  pTransit: 0.15,
  pGuess: 0.2,
  pSlip: 0.1,
}

/** Conventional BKT mastery threshold. */
export const MASTERY_THRESHOLD = 0.95

function checkParams(params: BktParams): void {
  for (const [name, value] of Object.entries(params)) {
    if (!(value > 0 && value < 1)) {
      throw new Error(`BKT parameter ${name} must be in (0, 1), got ${value}`)
    }
  }
  if (params.pGuess + params.pSlip >= 1) {
    throw new Error('BKT requires pGuess + pSlip < 1 (observations must be informative)')
  }
}

/**
 * States enter this module from outside (persisted JSON, API payloads),
 * so they are validated at the boundary: a corrupt `pLearned` (NaN, or
 * outside [0, 1]) would otherwise flow through Bayes' rule and come out
 * as a plausible-looking number — `predictCorrect` on pLearned = 1.5
 * happily returned 1.25, a probability greater than one. Failing loudly
 * here keeps bad state from silently poisoning mastery estimates.
 */
function checkState(state: BktState): void {
  if (
    typeof state.pLearned !== 'number' ||
    !Number.isFinite(state.pLearned) ||
    state.pLearned < 0 ||
    state.pLearned > 1
  ) {
    throw new Error(`BKT state pLearned must be a finite number in [0, 1], got ${state.pLearned}`)
  }
  for (const name of ['opportunities', 'correctCount'] as const) {
    const value = state[name]
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
      throw new Error(`BKT state ${name} must be a finite number >= 0, got ${value}`)
    }
  }
}

export function createBktState(params: BktParams = DEFAULT_BKT_PARAMS): BktState {
  checkParams(params)
  return { pLearned: params.pInit, opportunities: 0, correctCount: 0 }
}

/** Probability the next answer is correct, given the current state. */
export function predictCorrect(state: BktState, params: BktParams = DEFAULT_BKT_PARAMS): number {
  checkParams(params)
  checkState(state)
  return state.pLearned * (1 - params.pSlip) + (1 - state.pLearned) * params.pGuess
}

/** One BKT update. Pure: returns a new state. */
export function updateBkt(
  state: BktState,
  correct: boolean,
  params: BktParams = DEFAULT_BKT_PARAMS
): BktState {
  checkParams(params)
  checkState(state)
  const p = state.pLearned
  let posterior: number
  if (correct) {
    const numerator = p * (1 - params.pSlip)
    posterior = numerator / (numerator + (1 - p) * params.pGuess)
  } else {
    const numerator = p * params.pSlip
    posterior = numerator / (numerator + (1 - p) * (1 - params.pGuess))
  }
  const pLearned = posterior + (1 - posterior) * params.pTransit
  return {
    pLearned: Math.min(1, Math.max(0, pLearned)),
    opportunities: state.opportunities + 1,
    correctCount: state.correctCount + (correct ? 1 : 0),
  }
}

/** Fold a whole response sequence through BKT, returning the final state. */
export function traceSequence(
  responses: boolean[],
  params: BktParams = DEFAULT_BKT_PARAMS
): BktState {
  let state = createBktState(params)
  for (const correct of responses) state = updateBkt(state, correct, params)
  return state
}

/** pLearned after each response (the learning curve of a sequence). */
export function learningCurve(
  responses: boolean[],
  params: BktParams = DEFAULT_BKT_PARAMS
): number[] {
  const curve: number[] = []
  let state = createBktState(params)
  for (const correct of responses) {
    state = updateBkt(state, correct, params)
    curve.push(state.pLearned)
  }
  return curve
}

export function isMastered(state: BktState, threshold = MASTERY_THRESHOLD): boolean {
  return state.pLearned >= threshold
}

/**
 * Number of consecutive correct answers, starting from the prior, needed
 * to reach mastery — a useful difficulty gauge for a concept. Returns
 * Infinity if the parameters make mastery unreachable by correct answers
 * alone (possible when pGuess is high relative to the threshold).
 */
export function opportunitiesToMastery(
  params: BktParams = DEFAULT_BKT_PARAMS,
  threshold = MASTERY_THRESHOLD,
  cap = 10000
): number {
  let state = createBktState(params)
  for (let n = 1; n <= cap; n++) {
    state = updateBkt(state, true, params)
    if (state.pLearned >= threshold) return n
  }
  return Infinity
}

/** Log-likelihood of a set of response sequences under given parameters. */
export function logLikelihood(sequences: boolean[][], params: BktParams): number {
  checkParams(params)
  let ll = 0
  for (const sequence of sequences) {
    let state = createBktState(params)
    for (const correct of sequence) {
      const pCorrect = predictCorrect(state, params)
      ll += Math.log(correct ? pCorrect : 1 - pCorrect)
      state = updateBkt(state, correct, params)
    }
  }
  return ll
}

export interface BktFitResult {
  params: BktParams
  logLikelihood: number
  sequencesUsed: number
  responsesUsed: number
  /**
   * Set when the data cannot identify the parameters — currently when
   * every pooled response is identical (all correct or all wrong). In
   * that regime the likelihood is monotone in the parameters, so the
   * grid optimum is an artifact of the grid boundary, not evidence
   * about learners. Callers should keep default parameters instead.
   */
  warning?: string
}

const FIT_GRIDS: Record<keyof BktParams, number[]> = {
  pInit: [0.05, 0.1, 0.2, 0.3, 0.4, 0.5],
  pTransit: [0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.4],
  pGuess: [0.05, 0.1, 0.15, 0.2, 0.25, 0.3],
  pSlip: [0.02, 0.05, 0.1, 0.15, 0.2, 0.25],
}

/**
 * Calibrate BKT parameters from observed data by exhaustive grid search
 * (6 x 7 x 6 x 6 = 1512 parameter combinations). Grid search is the
 * standard baseline for BKT fitting — the likelihood surface is not
 * convex, and a grid makes the search transparent and reproducible.
 * Combinations violating pGuess + pSlip < 1 are skipped.
 */
export function fitBktParams(sequences: boolean[][]): BktFitResult {
  const usable = sequences.filter((s) => s.length > 0)
  if (usable.length === 0) throw new Error('fitBktParams needs at least one non-empty sequence')
  // Degenerate data: with zero response variance the four parameters
  // are not identifiable — every learner looks identical, and the MLE
  // runs to a corner of the grid (max prior/transit/guess, min slip for
  // all-correct data). Still return the fit (its log-likelihood is a
  // valid bound), but say so instead of presenting corner values as
  // calibrated parameters.
  const pooled = usable.flat()
  const allIdentical = pooled.every((r) => r === pooled[0])
  const warning = allIdentical
    ? `All ${pooled.length} responses are ${pooled[0] ? 'correct' : 'incorrect'}; ` +
      'BKT parameters are not identifiable from data with no response variance, ' +
      'and the fitted values sit on the search-grid boundary. Keep default parameters.'
    : undefined
  let best: BktFitResult | null = null
  for (const pInit of FIT_GRIDS.pInit) {
    for (const pTransit of FIT_GRIDS.pTransit) {
      for (const pGuess of FIT_GRIDS.pGuess) {
        for (const pSlip of FIT_GRIDS.pSlip) {
          if (pGuess + pSlip >= 1) continue
          const params = { pInit, pTransit, pGuess, pSlip }
          const ll = logLikelihood(usable, params)
          if (!best || ll > best.logLikelihood) {
            best = {
              params,
              logLikelihood: ll,
              sequencesUsed: usable.length,
              responsesUsed: usable.reduce((n, s) => n + s.length, 0),
            }
          }
        }
      }
    }
  }
  const result = best as BktFitResult
  if (warning) result.warning = warning
  return result
}

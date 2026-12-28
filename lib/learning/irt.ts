/**
 * Item Response Theory: the 1PL (Rasch) model.
 *
 * BKT (`bkt.ts`) tracks mastery of a concept over time; IRT answers a
 * different question — *how able is this learner, and how hard is this
 * item, on one shared scale?* In the Rasch model the probability of a
 * correct answer depends only on the difference between learner
 * ability θ and item difficulty b:
 *
 *     P(correct | θ, b) = 1 / (1 + exp(-(θ - b)))
 *
 * An item is a coin flip when θ = b, near-guaranteed when θ >> b, and
 * near-hopeless when θ << b. Because ability and difficulty share a
 * scale, a learner's θ estimated from easy items is directly
 * comparable to one estimated from hard items — the property that makes
 * adaptive testing (pick items near the learner's θ, where each answer
 * is maximally informative) possible.
 *
 * Estimation here is joint maximum likelihood (JMLE): alternate
 * Newton–Raphson sweeps over abilities and difficulties, recentring
 * difficulties to mean 0 after every sweep (the likelihood identifies
 * θ - b only, so the location of the scale must be fixed by
 * convention). Two honest caveats, both surfaced in the results rather
 * than hidden:
 *
 *  - JMLE is biased for short tests (the incidental-parameters
 *    problem); treat estimates from a handful of items as indicative,
 *    not exact. Standard errors are returned so callers can see the
 *    uncertainty instead of a bare point estimate.
 *  - A learner who answers everything correctly (or nothing) has no
 *    finite MLE — the likelihood keeps improving as θ → ±∞. Such
 *    estimates are clamped to ±ESTIMATE_BOUND and flagged `extreme`:
 *    they mean "beyond the measured range", not a measured value.
 */

export interface AbilityEstimate {
  ability: number
  /** Standard error from the test information at the estimate. */
  standardError: number
  /** True when the response pattern is all-correct or all-wrong. */
  extreme: boolean
  iterations: number
}

export interface RaschFitResult {
  /** One ability per row of the response matrix. */
  abilities: number[]
  /** One difficulty per column, centred to mean 0. */
  difficulties: number[]
  abilityStandardErrors: number[]
  difficultyStandardErrors: number[]
  logLikelihood: number
  iterations: number
  converged: boolean
  /** Per-person: response pattern was all-correct or all-wrong. */
  extremePersons: boolean[]
  /** Per-item: every learner answered the same way. */
  extremeItems: boolean[]
}

/** Estimates are clamped to this bound; see the module header. */
export const ESTIMATE_BOUND = 6

const DEFAULT_TOLERANCE = 1e-4
const DEFAULT_MAX_ITERATIONS = 200

function sigmoid(x: number): number {
  // Branching form avoids overflow for large |x|.
  if (x >= 0) return 1 / (1 + Math.exp(-x))
  const e = Math.exp(x)
  return e / (1 + e)
}

function checkFinite(value: number, name: string): void {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`${name} must be a finite number, got ${value}`)
  }
}

/** P(correct) for a learner of ability `theta` facing an item of difficulty `difficulty`. */
export function raschProbability(theta: number, difficulty: number): number {
  checkFinite(theta, 'theta')
  checkFinite(difficulty, 'difficulty')
  return sigmoid(theta - difficulty)
}

/** Fisher information of one item at an ability level: P(1 - P), max 0.25 at θ = b. */
export function itemInformation(theta: number, difficulty: number): number {
  const p = raschProbability(theta, difficulty)
  return p * (1 - p)
}

/** Total information of a set of items at an ability level. */
export function testInformation(theta: number, difficulties: number[]): number {
  return difficulties.reduce((sum, b) => sum + itemInformation(theta, b), 0)
}

function clampEstimate(value: number): number {
  return Math.min(ESTIMATE_BOUND, Math.max(-ESTIMATE_BOUND, value))
}

/**
 * One damped Newton–Raphson step for a single Rasch parameter.
 * `score` is Σ(x - P) for an ability, or Σ(P - x) for a difficulty —
 * the caller folds the sign in; the step is the same.
 */
function newtonStep(current: number, score: number, information: number): number {
  if (information <= 1e-12) return current
  const step = Math.max(-1.5, Math.min(1.5, score / information))
  return clampEstimate(current + step)
}

/**
 * Estimate one learner's ability from their responses to items with
 * known difficulties (the adaptive-testing direction: calibrate items
 * once, then score learners cheaply). Newton–Raphson on the
 * log-likelihood, which is strictly concave in θ, so the iteration
 * converges to the unique maximum whenever one exists finitely.
 */
export function estimateAbility(
  responses: boolean[],
  difficulties: number[],
  options: { tolerance?: number; maxIterations?: number } = {}
): AbilityEstimate {
  if (responses.length === 0) throw new Error('estimateAbility needs at least one response')
  if (responses.length !== difficulties.length) {
    throw new Error(
      `responses (${responses.length}) and difficulties (${difficulties.length}) must have the same length`
    )
  }
  difficulties.forEach((b, i) => checkFinite(b, `difficulties[${i}]`))
  const tolerance = options.tolerance ?? 1e-6
  const maxIterations = options.maxIterations ?? 100
  const correct = responses.reduce((n, r) => n + (r ? 1 : 0), 0)
  const extreme = correct === 0 || correct === responses.length

  let theta = 0
  let iterations = 0
  while (iterations < maxIterations) {
    iterations += 1
    let score = 0
    let information = 0
    for (let i = 0; i < responses.length; i++) {
      const p = sigmoid(theta - difficulties[i])
      score += (responses[i] ? 1 : 0) - p
      information += p * (1 - p)
    }
    const next = newtonStep(theta, score, information)
    const change = Math.abs(next - theta)
    theta = next
    if (change < tolerance) break
  }
  const information = testInformation(theta, difficulties)
  return {
    ability: theta,
    standardError: information > 0 ? 1 / Math.sqrt(information) : Infinity,
    extreme,
    iterations,
  }
}

/**
 * Jointly estimate abilities and difficulties from a persons × items
 * response matrix (true = correct). See the module header for the
 * estimator and its caveats.
 */
export function fitRasch(
  responses: boolean[][],
  options: { tolerance?: number; maxIterations?: number } = {}
): RaschFitResult {
  if (responses.length === 0) throw new Error('fitRasch needs at least one learner')
  const items = responses[0].length
  if (items === 0) throw new Error('fitRasch needs at least one item')
  for (const row of responses) {
    if (row.length !== items) throw new Error('fitRasch response matrix must be rectangular')
    for (const cell of row) {
      if (typeof cell !== 'boolean') throw new Error('fitRasch responses must be booleans')
    }
  }
  const persons = responses.length
  const tolerance = options.tolerance ?? DEFAULT_TOLERANCE
  const maxIterations = options.maxIterations ?? DEFAULT_MAX_ITERATIONS

  const rowCorrect = responses.map((row) => row.reduce((n, r) => n + (r ? 1 : 0), 0))
  const colCorrect = Array.from({ length: items }, (_, i) =>
    responses.reduce((n, row) => n + (row[i] ? 1 : 0), 0)
  )
  const extremePersons = rowCorrect.map((c) => c === 0 || c === items)
  const extremeItems = colCorrect.map((c) => c === 0 || c === persons)

  // Smoothed log-odds starting points (the +0.5 keeps perfect and
  // zero scores finite), difficulties centred from the start.
  let abilities = rowCorrect.map((c) => clampEstimate(Math.log((c + 0.5) / (items - c + 0.5))))
  let difficulties = colCorrect.map((c) =>
    clampEstimate(Math.log((persons - c + 0.5) / (c + 0.5)))
  )
  const centre = () => {
    const mean = difficulties.reduce((a, b) => a + b, 0) / items
    // Re-clamp after shifting: centring moves every estimate by the
    // same amount, which would otherwise push a clamped extreme
    // estimate off the bound it is documented to sit on.
    difficulties = difficulties.map((b) => clampEstimate(b - mean))
    abilities = abilities.map((t) => clampEstimate(t - mean))
  }
  centre()

  // Convergence is judged two ways, whichever fires first: the largest
  // change among *identified* parameters, or a log-likelihood plateau.
  // The maxChange restriction matters because an extreme person (all
  // answers alike) has no finite MLE: their estimate rides to the
  // clamp and keeps pulling on the item sweep, leaving maxChange in a
  // ~1e-4 limit cycle. The plateau matters because a parameter can be
  // identified only through a clamped one (an item solved solely by
  // an all-correct learner) and then crawls for hundreds of sweeps
  // while moving the likelihood by nothing measurable.
  let iterations = 0
  let converged = false
  let logLikelihood = Number.NaN
  let previousLogLikelihood: number | null = null
  const currentLogLikelihood = (): number => {
    let ll = 0
    for (let j = 0; j < persons; j++) {
      for (let i = 0; i < items; i++) {
        const p = sigmoid(abilities[j] - difficulties[i])
        ll += responses[j][i] ? Math.log(p) : Math.log(1 - p)
      }
    }
    return ll
  }
  while (iterations < maxIterations) {
    iterations += 1
    let maxChange = 0
    // Ability sweep.
    for (let j = 0; j < persons; j++) {
      let score = 0
      let information = 0
      for (let i = 0; i < items; i++) {
        const p = sigmoid(abilities[j] - difficulties[i])
        score += (responses[j][i] ? 1 : 0) - p
        information += p * (1 - p)
      }
      const next = newtonStep(abilities[j], score, information)
      if (!extremePersons[j]) {
        maxChange = Math.max(maxChange, Math.abs(next - abilities[j]))
      }
      abilities[j] = next
    }
    // Difficulty sweep (score sign flips: dLL/db = Σ(P - x)).
    for (let i = 0; i < items; i++) {
      let score = 0
      let information = 0
      for (let j = 0; j < persons; j++) {
        const p = sigmoid(abilities[j] - difficulties[i])
        score += p - (responses[j][i] ? 1 : 0)
        information += p * (1 - p)
      }
      const next = newtonStep(difficulties[i], score, information)
      if (!extremeItems[i]) {
        maxChange = Math.max(maxChange, Math.abs(next - difficulties[i]))
      }
      difficulties[i] = next
    }
    centre()
    logLikelihood = currentLogLikelihood()
    const plateaued =
      previousLogLikelihood !== null &&
      Math.abs(logLikelihood - previousLogLikelihood) <
        1e-7 * Math.max(1, Math.abs(logLikelihood))
    previousLogLikelihood = logLikelihood
    if (maxChange < tolerance || plateaued) {
      converged = true
      break
    }
  }
  if (Number.isNaN(logLikelihood)) logLikelihood = currentLogLikelihood()

  const abilitySE: number[] = []
  const difficultySE: number[] = []
  for (let j = 0; j < persons; j++) {
    let information = 0
    for (let i = 0; i < items; i++) {
      const p = sigmoid(abilities[j] - difficulties[i])
      information += p * (1 - p)
    }
    abilitySE.push(information > 0 ? 1 / Math.sqrt(information) : Infinity)
  }
  for (let i = 0; i < items; i++) {
    let information = 0
    for (let j = 0; j < persons; j++) {
      const p = sigmoid(abilities[j] - difficulties[i])
      information += p * (1 - p)
    }
    difficultySE.push(information > 0 ? 1 / Math.sqrt(information) : Infinity)
  }

  return {
    abilities,
    difficulties,
    abilityStandardErrors: abilitySE,
    difficultyStandardErrors: difficultySE,
    logLikelihood,
    iterations,
    converged,
    extremePersons,
    extremeItems,
  }
}

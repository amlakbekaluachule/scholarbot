/**
 * Exam-weighted study-plan optimizer.
 *
 * `analytics.generateStudyPlan` builds a day-by-day plan from everything
 * the learner has done. This module answers the narrower question a
 * learner asks before an exam: *given a fixed time budget, how should
 * the minutes be divided across topics to maximise expected exam
 * outcome?*
 *
 * Model. Each topic has an exam weight `w` (how much of the exam it
 * carries) and a current mastery `m` in [0, 1] (from BKT or IRT — the
 * optimizer is agnostic about where the number came from). Studying a
 * topic for `t` minutes is modelled with diminishing returns:
 *
 *     gain(t) = (1 - m) * (1 - exp(-t / tau))
 *
 * so the first minutes on a weak topic are worth the most, gains taper
 * as mastery approaches the ceiling, and a mastered topic (m = 1) can
 * gain nothing. `tau` is the minutes needed to close ~63% of the
 * remaining gap. Expected weighted gain is `w * gain(t)`.
 *
 * Algorithm. This is a separable concave knapsack: maximise
 * sum_i w_i * gain_i(t_i) subject to sum_i t_i <= budget. For concave
 * gains the greedy rule — repeatedly give the next chunk of minutes to
 * the topic with the highest marginal weighted gain — is optimal in the
 * continuous limit and within one chunk of optimal discretised; it also
 * produces a plan a learner can audit, because every allocation carries
 * the marginal-gain reasoning that produced it. Allocation stops when
 * the budget is spent or the best remaining marginal gain falls below
 * `minMarginalGain` (studying further would be theatre, and the plan
 * says so via `unusedMinutes` rather than padding itself).
 *
 * Allocations are split into sessions of at most `sessionCapMinutes` —
 * a 70-minute block is a wish, three ~25-minute sessions are a plan.
 */

export interface OptimizerTopic {
  concept: string
  title?: string
  /** Relative exam importance; 0 means the topic is not on the exam. */
  examWeight: number
  /** Current mastery in [0, 1] (BKT pLearned, IRT-derived, ...). */
  mastery: number
  /** Minutes to close ~63% of the remaining mastery gap. Default 45. */
  tauMinutes?: number
}

export interface PlanAllocation {
  concept: string
  title?: string
  minutes: number
  /** The allocation split into sessions of at most the session cap. */
  sessions: number[]
  /** Expected mastery gain on this topic, in [0, 1]. */
  expectedMasteryGain: number
  /** examWeight * expectedMasteryGain. */
  expectedWeightedGain: number
  /** Why these minutes went here, in learner-facing language. */
  rationale: string
}

export interface OptimizedStudyPlan {
  /** Allocations with minutes > 0, in allocation-priority order. */
  allocations: PlanAllocation[]
  totalMinutes: number
  budgetMinutes: number
  /** Budget deliberately left over (everything mastered, or marginal gain too small to matter). */
  unusedMinutes: number
  /** Sum of expected weighted gains across allocations. */
  expectedWeightedGain: number
  /** Weighted gain if every topic reached mastery: sum of w * (1 - m). */
  maxPossibleWeightedGain: number
  /** Plan-level explanation lines. */
  rationale: string[]
}

export interface OptimizerOptions {
  /** Allocation granularity in minutes. Default 5. */
  chunkMinutes?: number
  /** Max minutes per study session. Default 25. */
  sessionCapMinutes?: number
  /** Stop allocating when the best marginal weighted gain per chunk drops below this. Default 1e-4. */
  minMarginalGain?: number
}

const DEFAULT_TAU = 45

function checkTopic(topic: OptimizerTopic): void {
  if (!(topic.examWeight >= 0) || !Number.isFinite(topic.examWeight)) {
    throw new Error(`optimizer: examWeight must be a finite number >= 0, got ${topic.examWeight}`)
  }
  if (!(topic.mastery >= 0 && topic.mastery <= 1)) {
    throw new Error(`optimizer: mastery must be in [0, 1], got ${topic.mastery}`)
  }
  const tau = topic.tauMinutes ?? DEFAULT_TAU
  if (!(tau > 0) || !Number.isFinite(tau)) {
    throw new Error(`optimizer: tauMinutes must be a finite number > 0, got ${topic.tauMinutes}`)
  }
}

/** Expected mastery gain from studying a topic for `minutes` minutes. */
export function expectedMasteryGain(topic: OptimizerTopic, minutes: number): number {
  checkTopic(topic)
  if (minutes <= 0) return 0
  const tau = topic.tauMinutes ?? DEFAULT_TAU
  return (1 - topic.mastery) * (1 - Math.exp(-minutes / tau))
}

/** Build optimizer topics from a BKT mastery map plus per-concept exam weights. */
export function topicsFromMastery(
  mastery: Record<string, { pLearned: number }>,
  weights: Record<string, number>,
  titles: Record<string, string> = {}
): OptimizerTopic[] {
  const concepts = new Set([...Object.keys(mastery), ...Object.keys(weights)])
  return [...concepts].map((concept) => ({
    concept,
    title: titles[concept],
    examWeight: weights[concept] ?? 0,
    mastery: mastery[concept]?.pLearned ?? 0,
  }))
}

function splitSessions(minutes: number, cap: number): number[] {
  const sessions: number[] = []
  let remaining = minutes
  while (remaining > 0) {
    const session = Math.min(cap, remaining)
    sessions.push(session)
    remaining -= session
  }
  return sessions
}

/**
 * Allocate `budgetMinutes` across topics by greedy marginal weighted
 * gain. See the module header for the model and why greedy is the right
 * algorithm for it. Deterministic: ties break toward higher exam weight,
 * then concept name.
 */
export function optimizeStudyPlan(
  topics: OptimizerTopic[],
  budgetMinutes: number,
  options: OptimizerOptions = {}
): OptimizedStudyPlan {
  if (!(budgetMinutes >= 0) || !Number.isFinite(budgetMinutes)) {
    throw new Error(`optimizer: budgetMinutes must be a finite number >= 0, got ${budgetMinutes}`)
  }
  const chunk = options.chunkMinutes ?? 5
  const sessionCap = options.sessionCapMinutes ?? 25
  const minMarginal = options.minMarginalGain ?? 1e-4
  if (!(chunk > 0)) throw new Error(`optimizer: chunkMinutes must be > 0, got ${chunk}`)
  if (!(sessionCap > 0)) throw new Error(`optimizer: sessionCapMinutes must be > 0, got ${sessionCap}`)
  for (const topic of topics) checkTopic(topic)

  const maxPossibleWeightedGain = topics.reduce(
    (sum, t) => sum + t.examWeight * (1 - t.mastery),
    0
  )
  const allocated = new Map<string, number>()
  let spent = 0

  const marginalGain = (topic: OptimizerTopic, extra: number) => {
    const current = allocated.get(topic.concept) ?? 0
    return (
      topic.examWeight *
      (expectedMasteryGain(topic, current + extra) - expectedMasteryGain(topic, current))
    )
  }

  while (spent < budgetMinutes) {
    const step = Math.min(chunk, budgetMinutes - spent)
    let best: OptimizerTopic | null = null
    let bestGain = 0
    for (const topic of topics) {
      if (topic.examWeight === 0 || topic.mastery >= 1) continue
      const gain = marginalGain(topic, step)
      if (
        gain > bestGain ||
        (best !== null &&
          gain === bestGain &&
          (topic.examWeight > best.examWeight ||
            (topic.examWeight === best.examWeight && topic.concept < best.concept)))
      ) {
        best = topic
        bestGain = gain
      }
    }
    if (!best || bestGain < minMarginal) break
    allocated.set(best.concept, (allocated.get(best.concept) ?? 0) + step)
    spent += step
  }

  const allocations: PlanAllocation[] = topics
    .filter((t) => (allocated.get(t.concept) ?? 0) > 0)
    .map((topic) => {
      const minutes = allocated.get(topic.concept) as number
      const gain = expectedMasteryGain(topic, minutes)
      const weighted = topic.examWeight * gain
      return {
        concept: topic.concept,
        title: topic.title,
        minutes,
        sessions: splitSessions(minutes, sessionCap),
        expectedMasteryGain: gain,
        expectedWeightedGain: weighted,
        rationale:
          `${topic.title ?? topic.concept}: exam weight ${topic.examWeight}, mastery ` +
          `${Math.round(topic.mastery * 100)}% -> about ${Math.round((topic.mastery + gain) * 100)}% ` +
          `after ${minutes} min in ${splitSessions(minutes, sessionCap).length} session(s). ` +
          `Its marginal weighted gain per ${chunk} min stayed among the highest available, ` +
          `so the greedy allocation kept funding it.`,
      }
    })
    .sort(
      (a, b) =>
        b.expectedWeightedGain - a.expectedWeightedGain ||
        (a.concept < b.concept ? -1 : 1)
    )

  const expectedWeightedGain = allocations.reduce((s, a) => s + a.expectedWeightedGain, 0)
  const rationale: string[] = []
  if (allocations.length === 0) {
    rationale.push(
      budgetMinutes === 0
        ? 'No time budget given, so no allocation was made.'
        : 'Nothing to allocate: every weighted topic is already mastered (or carries no exam weight).'
    )
  } else {
    rationale.push(
      `Greedy marginal-gain allocation: each ${chunk}-minute chunk went to the topic with the ` +
        `highest exam-weight x expected mastery gain, which favours high-weight weak topics and ` +
        `stops funding a topic as its returns diminish.`
    )
    if (spent < budgetMinutes) {
      rationale.push(
        `${budgetMinutes - spent} of ${budgetMinutes} minutes were deliberately left unallocated: ` +
          `the best remaining marginal gain fell below the usefulness threshold.`
      )
    }
    rationale.push(
      `Expected outcome: weighted mastery gain ${expectedWeightedGain.toFixed(2)} of a possible ` +
        `${maxPossibleWeightedGain.toFixed(2)} (${maxPossibleWeightedGain > 0 ? Math.round((expectedWeightedGain / maxPossibleWeightedGain) * 100) : 0}% of the available headroom).`
    )
  }

  return {
    allocations,
    totalMinutes: spent,
    budgetMinutes,
    unusedMinutes: budgetMinutes - spent,
    expectedWeightedGain,
    maxPossibleWeightedGain,
    rationale,
  }
}

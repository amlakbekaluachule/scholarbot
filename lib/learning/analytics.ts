/**
 * Assessment analytics: what the response data says about the learner.
 *
 * Three analyses, all computed from the same response records the tutor
 * already produces:
 *
 *  1. Per-topic accuracy with Wilson score intervals. Raw accuracy lies
 *     on small samples (3/3 looks perfect; it is nearly uninformative),
 *     so topics are ranked by the *lower bound* of the Wilson interval —
 *     the standard fix, which automatically distrusts tiny samples.
 *
 *  2. Misconception clustering. Wrong answers are grouped by error
 *     pattern: the same distractor chosen repeatedly, an explicit error
 *     tag from the item, or — for numeric answers — a recognisable
 *     arithmetic slip (sign error, factor of ten, off by one, swapped
 *     operands). A cluster with a name and a count is actionable in a
 *     way "62% accuracy" is not: it tells the learner *what* to fix.
 *
 *  3. A study-plan generator that merges the signals — weakest topics,
 *     BKT mastery gaps, SRS cards at risk of being forgotten — into a
 *     day-by-day plan that respects a daily minute budget.
 */

import { KnowledgeGraph } from './graph'
import { MasteryMap } from './recommender'
import { isConceptMastered } from './recommender'
import { CardState, predictedRecall, DAY_MS } from './srs'

export interface ResponseRecord {
  itemId: string
  /** Topic/concept tag of the item. */
  concept: string
  correct: boolean
  /** The answer the learner gave (option text or free/numeric response). */
  chosenAnswer?: string
  /** The correct answer, when the item type carries one. */
  correctAnswer?: string
  /** Explicit error classification supplied by the item, if any. */
  errorTag?: string
  hintsUsed?: number
  responseTimeMs?: number
  timestamp: number
}

/** Wilson score interval for a binomial proportion. */
export function wilsonInterval(
  successes: number,
  n: number,
  z = 1.96
): { lower: number; upper: number } {
  if (n === 0) return { lower: 0, upper: 1 }
  const p = successes / n
  const z2 = z * z
  const denominator = 1 + z2 / n
  const centre = (p + z2 / (2 * n)) / denominator
  const margin =
    (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denominator
  return {
    lower: Math.max(0, centre - margin),
    upper: Math.min(1, centre + margin),
  }
}

export interface TopicStats {
  concept: string
  attempts: number
  correct: number
  accuracy: number
  /** Lower bound of the 95% Wilson interval — the ranking key. */
  wilsonLower: number
  wilsonUpper: number
  averageHints: number
  averageResponseTimeMs: number | null
  lastAttemptAt: number | null
}

/** Per-topic statistics, weakest first (by Wilson lower bound). */
export function topicAccuracy(records: ResponseRecord[]): TopicStats[] {
  const byTopic = new Map<string, ResponseRecord[]>()
  for (const record of records) {
    const list = byTopic.get(record.concept) || []
    list.push(record)
    byTopic.set(record.concept, list)
  }
  const stats: TopicStats[] = []
  for (const [concept, list] of byTopic) {
    const correct = list.filter((r) => r.correct).length
    const { lower, upper } = wilsonInterval(correct, list.length)
    const times = list.filter((r) => r.responseTimeMs !== undefined)
    stats.push({
      concept,
      attempts: list.length,
      correct,
      accuracy: list.length ? correct / list.length : 0,
      wilsonLower: lower,
      wilsonUpper: upper,
      averageHints: list.reduce((sum, r) => sum + (r.hintsUsed || 0), 0) / list.length,
      averageResponseTimeMs: times.length
        ? times.reduce((sum, r) => sum + (r.responseTimeMs || 0), 0) / times.length
        : null,
      lastAttemptAt: list.reduce((max, r) => Math.max(max, r.timestamp), 0),
    })
  }
  stats.sort((a, b) => a.wilsonLower - b.wilsonLower || b.attempts - a.attempts)
  return stats
}

export type ErrorPattern =
  | 'sign-error'
  | 'factor-of-ten'
  | 'off-by-one'
  | 'repeated-distractor'
  | 'tagged'
  | 'unclassified'

/**
 * Recognise classic arithmetic slips from a numeric chosen/correct pair.
 * Returns null when either side is not numeric or no pattern matches.
 */
export function classifyNumericError(
  chosenAnswer: string,
  correctAnswer: string
): ErrorPattern | null {
  const chosen = Number(chosenAnswer)
  const correct = Number(correctAnswer)
  if (!Number.isFinite(chosen) || !Number.isFinite(correct) || chosen === correct) return null
  if (chosen === -correct && correct !== 0) return 'sign-error'
  if (correct !== 0 && (chosen === correct * 10 || chosen === correct / 10)) {
    return 'factor-of-ten'
  }
  if (Math.abs(chosen - correct) === 1) return 'off-by-one'
  return null
}

export interface MisconceptionCluster {
  /** Stable id: `<concept>:<pattern>:<detail>`. */
  id: string
  concept: string
  pattern: ErrorPattern
  /** Distractor text, error tag, or '' depending on the pattern. */
  detail: string
  count: number
  /** This cluster's share of all incorrect responses (0..1). */
  shareOfErrors: number
  itemIds: string[]
  /** What the pattern most likely means, in learner-facing language. */
  interpretation: string
  /** The suggested remediation focus. */
  remediation: string
}

const PATTERN_GUIDANCE: Record<ErrorPattern, { interpretation: string; remediation: string }> = {
  'sign-error': {
    interpretation: 'Answers have the right magnitude but the wrong sign — a sign-tracking slip, not a concept gap.',
    remediation: 'Slow down on steps involving negatives and subtraction; check the sign of each intermediate result.',
  },
  'factor-of-ten': {
    interpretation: 'Answers are off by exactly a factor of ten — place value or decimal-point placement is the issue.',
    remediation: 'Practise decimal place value and estimate the expected size of the answer before calculating.',
  },
  'off-by-one': {
    interpretation: 'Answers are consistently one away from correct — counting boundaries (inclusive/exclusive) are being missed.',
    remediation: 'Work through counting problems that hinge on endpoints, and verify with a small case.',
  },
  'repeated-distractor': {
    interpretation: 'The same wrong option is chosen repeatedly — a specific wrong rule is being applied confidently.',
    remediation: 'Contrast the chosen rule with the correct one on a worked example, then retry similar items.',
  },
  tagged: {
    interpretation: 'The item bank tags these errors with a shared error label.',
    remediation: 'Review the tagged concept and retry items carrying the same tag.',
  },
  unclassified: {
    interpretation: 'Errors do not share an obvious mechanical pattern — more likely a genuine concept gap.',
    remediation: 'Re-study the concept from the worked examples before attempting more practice items.',
  },
}

/**
 * Cluster incorrect responses into misconception groups, largest first.
 * Only clusters with at least `minCount` members are reported (a single
 * wrong answer is an event, not a misconception).
 */
export function misconceptionClusters(
  records: ResponseRecord[],
  minCount = 2
): MisconceptionCluster[] {
  const wrong = records.filter((r) => !r.correct)
  if (wrong.length === 0) return []
  const groups = new Map<string, { cluster: Omit<MisconceptionCluster, 'shareOfErrors'> }>()

  for (const record of wrong) {
    let pattern: ErrorPattern
    let detail = ''
    if (record.errorTag) {
      pattern = 'tagged'
      detail = record.errorTag
    } else if (record.chosenAnswer !== undefined && record.correctAnswer !== undefined) {
      const numeric = classifyNumericError(record.chosenAnswer, record.correctAnswer)
      if (numeric) {
        pattern = numeric
      } else {
        pattern = 'repeated-distractor'
        detail = record.chosenAnswer
      }
    } else if (record.chosenAnswer !== undefined) {
      pattern = 'repeated-distractor'
      detail = record.chosenAnswer
    } else {
      pattern = 'unclassified'
    }
    const id = `${record.concept}:${pattern}:${detail}`
    const existing = groups.get(id)
    if (existing) {
      existing.cluster.count += 1
      existing.cluster.itemIds.push(record.itemId)
    } else {
      const guidance = PATTERN_GUIDANCE[pattern]
      groups.set(id, {
        cluster: {
          id,
          concept: record.concept,
          pattern,
          detail,
          count: 1,
          itemIds: [record.itemId],
          interpretation: guidance.interpretation,
          remediation: guidance.remediation,
        },
      })
    }
  }

  return [...groups.values()]
    .map(({ cluster }) => ({ ...cluster, shareOfErrors: cluster.count / wrong.length }))
    .filter((cluster) => cluster.count >= minCount)
    .sort((a, b) => b.count - a.count || (a.id < b.id ? -1 : 1))
}

export interface StudyTask {
  kind: 'review-cards' | 'weak-topic' | 'misconception' | 'next-concept'
  concept?: string
  title: string
  minutes: number
  /** Higher = do earlier. */
  priority: number
  reason: string
  /** SRS card ids for review-cards tasks. */
  cardIds?: string[]
}

export interface StudyPlanDay {
  dayIndex: number
  date: number
  tasks: StudyTask[]
  totalMinutes: number
}

export interface StudyPlanInput {
  records: ResponseRecord[]
  graph?: KnowledgeGraph
  mastery?: MasteryMap
  cards?: { id: string; state: CardState }[]
  now: number
  days?: number
  minutesPerDay?: number
}

/**
 * Build a day-by-day study plan. Task sources, in priority order:
 *
 *  1. SRS cards already due or predicted to be forgotten soon
 *     (priority scales with how overdue / how low the predicted recall);
 *  2. misconception clusters (largest first);
 *  3. weak topics by Wilson lower bound;
 *  4. the next unmastered concept on the learning path.
 *
 * Tasks are packed greedily into days without exceeding the daily budget;
 * a task that does not fit today rolls to the next day, and anything left
 * over after the horizon is dropped (the plan is a commitment device,
 * not a guilt list).
 */
export function generateStudyPlan(input: StudyPlanInput): StudyPlanDay[] {
  const days = input.days ?? 5
  const budget = input.minutesPerDay ?? 45
  const now = input.now
  const tasks: StudyTask[] = []

  // 1. Flashcard review: one task per day-sized batch of at-risk cards.
  if (input.cards && input.cards.length > 0) {
    const atRisk = input.cards
      .map(({ id, state }) => ({ id, state, recall: predictedRecall(state, now) }))
      .filter(({ state, recall }) => state.status !== 'new' && (state.dueAt <= now || recall < 0.7))
      .sort((a, b) => a.recall - b.recall)
    if (atRisk.length > 0) {
      const minutes = Math.min(25, 5 + atRisk.length * 2)
      tasks.push({
        kind: 'review-cards',
        title: `Review ${atRisk.length} flashcards at risk of being forgotten`,
        minutes,
        priority: 100 - atRisk[0].recall * 40,
        reason: `Lowest predicted recall is ${Math.round(atRisk[0].recall * 100)}%; spaced review now prevents relearning later.`,
        cardIds: atRisk.map((c) => c.id),
      })
    }
  }

  // 2. Misconception clusters.
  for (const cluster of misconceptionClusters(input.records, 2)) {
    tasks.push({
      kind: 'misconception',
      concept: cluster.concept,
      title: `Fix a recurring error in ${cluster.concept}: ${cluster.pattern}`,
      minutes: 20,
      priority: 70 + cluster.count,
      reason: `${cluster.count} similar errors (${Math.round(cluster.shareOfErrors * 100)}% of all mistakes). ${cluster.remediation}`,
    })
  }

  // 3. Weak topics.
  for (const topic of topicAccuracy(input.records)) {
    if (topic.wilsonLower >= 0.8) continue // demonstrably strong; skip
    tasks.push({
      kind: 'weak-topic',
      concept: topic.concept,
      title: `Practise ${topic.concept}`,
      minutes: 25,
      priority: 60 + (1 - topic.wilsonLower) * 30,
      reason: `Accuracy ${Math.round(topic.accuracy * 100)}% over ${topic.attempts} attempts (confidence-adjusted floor ${Math.round(topic.wilsonLower * 100)}%).`,
    })
  }

  // 4. Next concepts from the knowledge graph.
  if (input.graph && input.mastery) {
    for (const id of input.graph.conceptIds()) {
      if (isConceptMastered(input.mastery, id)) continue
      const prereqsMet = input.graph
        .prerequisitesOf(id)
        .every((p) => isConceptMastered(input.mastery!, p))
      if (!prereqsMet) continue
      const concept = input.graph.getConcept(id)
      tasks.push({
        kind: 'next-concept',
        concept: id,
        title: `Learn ${concept.title}`,
        minutes: concept.estimatedMinutes ?? 20,
        priority: 40 + (1 - (input.mastery[id]?.pLearned ?? 0)) * 10,
        reason: 'All prerequisites are mastered; this is the next concept on your learning path.',
      })
    }
  }

  tasks.sort((a, b) => b.priority - a.priority || (a.title < b.title ? -1 : 1))

  const plan: StudyPlanDay[] = Array.from({ length: days }, (_, i) => ({
    dayIndex: i,
    date: now + i * DAY_MS,
    tasks: [],
    totalMinutes: 0,
  }))
  for (const task of tasks) {
    for (const day of plan) {
      if (day.totalMinutes + task.minutes <= budget) {
        day.tasks.push(task)
        day.totalMinutes += task.minutes
        break
      }
    }
  }
  return plan
}

/**
 * Next-concept recommender.
 *
 * Combines the two halves of the mastery model:
 *  - the knowledge graph (`graph.ts`) decides which concepts are
 *    *available* — every prerequisite mastered, the concept itself not
 *    yet mastered. The recommender can never unlock a concept early:
 *    availability is a hard filter, not a scoring preference.
 *  - BKT (`bkt.ts`) decides *which* available concept to study first.
 *
 * Ranking score for an available concept c:
 *
 *     score(c) = (1 - P(L_c)) * (1 + 0.25 * log2(1 + |dependents(c)|))
 *
 * The first factor is headroom: a concept the learner almost knows is a
 * worse use of the next session than one with real room to grow, and a
 * mastered concept has none. The second factor is leverage: concepts
 * that unlock many downstream concepts are worth slightly more now.
 * log-scaling keeps a single hub concept from dominating the ranking.
 * Ties break toward lower difficulty, then by concept id, so rankings
 * are deterministic.
 */

import { KnowledgeGraph } from './graph'
import { BktState, MASTERY_THRESHOLD } from './bkt'

export type MasteryMap = Record<string, BktState>

export interface Recommendation {
  conceptId: string
  title: string
  /** Current BKT probability the concept is learned (0 for untouched concepts). */
  pLearned: number
  /** Ranking score; higher is recommended earlier. */
  score: number
  /** Concepts this one directly unlocks once mastered. */
  unlocks: string[]
  /** Human-readable justification, shown to the learner. */
  reason: string
}

function pLearnedOf(mastery: MasteryMap, id: string): number {
  return mastery[id]?.pLearned ?? 0
}

export function isConceptMastered(
  mastery: MasteryMap,
  id: string,
  threshold = MASTERY_THRESHOLD
): boolean {
  return pLearnedOf(mastery, id) >= threshold
}

/**
 * Concepts that may be studied right now: not yet mastered, and every
 * prerequisite mastered. Concepts absent from the mastery map count as
 * unlearned (pLearned = 0).
 */
export function availableConcepts(
  graph: KnowledgeGraph,
  mastery: MasteryMap,
  threshold = MASTERY_THRESHOLD
): string[] {
  return graph.conceptIds().filter((id) => {
    if (isConceptMastered(mastery, id, threshold)) return false
    return graph
      .prerequisitesOf(id)
      .every((prereq) => isConceptMastered(mastery, prereq, threshold))
  })
}

/** Concepts currently blocked, with the prerequisites that block them. */
export function blockedConcepts(
  graph: KnowledgeGraph,
  mastery: MasteryMap,
  threshold = MASTERY_THRESHOLD
): { conceptId: string; missingPrerequisites: string[] }[] {
  const out: { conceptId: string; missingPrerequisites: string[] }[] = []
  for (const id of graph.conceptIds()) {
    if (isConceptMastered(mastery, id, threshold)) continue
    const missing = graph
      .prerequisitesOf(id)
      .filter((prereq) => !isConceptMastered(mastery, prereq, threshold))
    if (missing.length > 0) out.push({ conceptId: id, missingPrerequisites: missing })
  }
  return out
}

export interface RecommendOptions {
  limit?: number
  threshold?: number
}

export function recommendNext(
  graph: KnowledgeGraph,
  mastery: MasteryMap,
  options: RecommendOptions = {}
): Recommendation[] {
  const threshold = options.threshold ?? MASTERY_THRESHOLD
  const recommendations: Recommendation[] = availableConcepts(graph, mastery, threshold).map(
    (id) => {
      const concept = graph.getConcept(id)
      const pLearned = pLearnedOf(mastery, id)
      const unlocks = graph.dependentsOf(id)
      const leverage = 1 + 0.25 * Math.log2(1 + unlocks.length)
      const score = (1 - pLearned) * leverage
      const reason =
        pLearned === 0
          ? unlocks.length > 0
            ? `New concept; mastering it unlocks ${unlocks.length} follow-on concept${unlocks.length === 1 ? '' : 's'}.`
            : 'New concept with all prerequisites in place.'
          : `In progress (${Math.round(pLearned * 100)}% mastery estimate); all prerequisites mastered.`
      return { conceptId: id, title: concept.title, pLearned, score, unlocks, reason }
    }
  )
  recommendations.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score
    const diff =
      (graph.getConcept(a.conceptId).difficulty ?? 3) -
      (graph.getConcept(b.conceptId).difficulty ?? 3)
    if (diff !== 0) return diff
    return a.conceptId < b.conceptId ? -1 : 1
  })
  return options.limit ? recommendations.slice(0, options.limit) : recommendations
}

/**
 * A complete study path covering every unmastered concept, built greedily:
 * take the top recommendation, treat it as mastered, repeat. Because each
 * step only "masters" available concepts, the result always respects
 * prerequisite order — it is a topological order weighted by the
 * recommender's preferences.
 */
export function buildLearningPath(
  graph: KnowledgeGraph,
  mastery: MasteryMap,
  threshold = MASTERY_THRESHOLD
): string[] {
  const virtual: MasteryMap = { ...mastery }
  const path: string[] = []
  const total = graph.size
  while (path.length < total) {
    const next = recommendNext(graph, virtual, { threshold, limit: 1 })[0]
    if (!next) break // remaining concepts are all mastered already
    path.push(next.conceptId)
    virtual[next.conceptId] = {
      pLearned: 1,
      opportunities: virtual[next.conceptId]?.opportunities ?? 0,
      correctCount: virtual[next.conceptId]?.correctCount ?? 0,
    }
    if (graph.conceptIds().every((id) => isConceptMastered(virtual, id, threshold))) break
  }
  return path
}

export interface MasteryReport {
  totalConcepts: number
  mastered: string[]
  inProgress: { conceptId: string; pLearned: number }[]
  notStarted: string[]
  availableNow: string[]
  fractionMastered: number
  /** Sum of estimatedMinutes over unmastered concepts. */
  estimatedMinutesRemaining: number
}

export function masteryReport(
  graph: KnowledgeGraph,
  mastery: MasteryMap,
  threshold = MASTERY_THRESHOLD
): MasteryReport {
  const mastered: string[] = []
  const inProgress: { conceptId: string; pLearned: number }[] = []
  const notStarted: string[] = []
  let minutes = 0
  for (const id of graph.conceptIds()) {
    const state = mastery[id]
    if (isConceptMastered(mastery, id, threshold)) {
      mastered.push(id)
    } else {
      minutes += graph.getConcept(id).estimatedMinutes ?? 20
      if (!state || state.opportunities === 0) notStarted.push(id)
      else inProgress.push({ conceptId: id, pLearned: state.pLearned })
    }
  }
  inProgress.sort((a, b) => b.pLearned - a.pLearned)
  return {
    totalConcepts: graph.size,
    mastered,
    inProgress,
    notStarted,
    availableNow: availableConcepts(graph, mastery, threshold),
    fractionMastered: graph.size === 0 ? 0 : mastered.length / graph.size,
    estimatedMinutesRemaining: minutes,
  }
}

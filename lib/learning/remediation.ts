/**
 * Misconception-driven remediation paths.
 *
 * Analytics (`analytics.ts`) can already say *what* is wrong — a
 * cluster of similar errors on a concept ("seven factor-of-ten slips
 * in percentages"). This module turns that diagnosis into a *route*:
 * a concrete, ordered study sequence built from the prerequisite
 * graph.
 *
 * The reasoning is that a misconception surfacing in a concept often
 * lives one level down: the learner is not really failing
 * percentages, they are failing the fractions underneath them. So a
 * remediation path is always:
 *
 *   1. every *unmastered* prerequisite of the target concept,
 *      direct and indirect, in topological (study) order;
 *   2. the target concept itself, revisited with the cluster's
 *      remediation guidance;
 *   3. a short re-check quiz on the target concept, sized to the
 *      cluster, to confirm the error pattern is actually gone.
 *
 * Mastered prerequisites are skipped — remediation time is scarce and
 * re-teaching what BKT says is known wastes it. The target step is
 * included even when BKT calls the concept mastered: the cluster is
 * direct behavioural evidence, and it outranks the estimate.
 *
 * Concepts are analytics tags as much as graph ids, so a cluster
 * whose concept is not in the graph still gets a path (target +
 * re-check, no prerequisites) rather than an exception.
 */

import { KnowledgeGraph } from './graph'
import { MasteryMap, isConceptMastered } from './recommender'
import { MASTERY_THRESHOLD } from './bkt'
import { ErrorPattern, MisconceptionCluster, ResponseRecord, misconceptionClusters } from './analytics'

export type RemediationStepKind = 'prerequisite' | 'target' | 'recheck'

export interface RemediationStep {
  kind: RemediationStepKind
  conceptId: string
  title: string
  minutes: number
  reason: string
  /** Set on the recheck step: how many fresh items to attempt. */
  itemCount?: number
}

export interface RemediationPath {
  /** The misconception cluster this path remediates. */
  clusterId: string
  concept: string
  pattern: ErrorPattern
  /** Cluster size that motivated the path. */
  errorCount: number
  steps: RemediationStep[]
  totalMinutes: number
  summary: string
}

export interface RemediationOptions {
  /** Mastery threshold for "prerequisite already known". */
  threshold?: number
  /** Minutes budgeted per re-check item. Default 2. */
  minutesPerRecheckItem?: number
}

const DEFAULT_MINUTES_PER_ITEM = 2
const MIN_RECHECK_ITEMS = 3
const MAX_RECHECK_ITEMS = 10

/** Re-check size: at least a few items, scaled to the cluster, capped. */
export function recheckItemCount(errorCount: number): number {
  return Math.min(MAX_RECHECK_ITEMS, Math.max(MIN_RECHECK_ITEMS, errorCount))
}

export function buildRemediationPath(
  graph: KnowledgeGraph,
  cluster: MisconceptionCluster,
  mastery: MasteryMap,
  options: RemediationOptions = {}
): RemediationPath {
  const threshold = options.threshold ?? MASTERY_THRESHOLD
  const minutesPerItem = options.minutesPerRecheckItem ?? DEFAULT_MINUTES_PER_ITEM
  const target = cluster.concept
  const inGraph = graph.hasConcept(target)
  const targetTitle = inGraph ? graph.getConcept(target).title : target
  const steps: RemediationStep[] = []

  if (inGraph) {
    const unmastered = graph.transitivePrerequisites(target)
    // Topological order of the whole graph, filtered to the unmastered
    // prerequisite set — this is what guarantees every prerequisite
    // step precedes anything that depends on it.
    for (const id of graph.topologicalOrder()) {
      if (!unmastered.has(id)) continue
      if (isConceptMastered(mastery, id, threshold)) continue
      const concept = graph.getConcept(id)
      const p = mastery[id]?.pLearned ?? 0
      steps.push({
        kind: 'prerequisite',
        conceptId: id,
        title: concept.title,
        minutes: concept.estimatedMinutes ?? 20,
        reason:
          `Prerequisite of ${targetTitle} that is not yet mastered ` +
          `(mastery estimate ${Math.round(p * 100)}%). The ${cluster.pattern} errors in ` +
          `${targetTitle} may trace back to this gap, so it comes first.`,
      })
    }
  }

  steps.push({
    kind: 'target',
    conceptId: target,
    title: targetTitle,
    minutes: inGraph ? (graph.getConcept(target).estimatedMinutes ?? 20) : 20,
    reason:
      `${cluster.count} similar errors (${cluster.pattern}) point at a specific wrong rule, ` +
      `not general weakness. ${cluster.remediation}`,
  })

  const itemCount = recheckItemCount(cluster.count)
  steps.push({
    kind: 'recheck',
    conceptId: target,
    title: `Re-check: ${targetTitle}`,
    minutes: itemCount * minutesPerItem,
    reason:
      `Attempt ${itemCount} fresh items on ${targetTitle}. The misconception counts as fixed ` +
      'only when the same error pattern stops appearing.',
    itemCount,
  })

  const totalMinutes = steps.reduce((sum, s) => sum + s.minutes, 0)
  const prereqCount = steps.filter((s) => s.kind === 'prerequisite').length
  return {
    clusterId: cluster.id,
    concept: target,
    pattern: cluster.pattern,
    errorCount: cluster.count,
    steps,
    totalMinutes,
    summary:
      `Remediation for ${cluster.pattern} in ${targetTitle}: ` +
      `${prereqCount} prerequisite${prereqCount === 1 ? '' : 's'} to rebuild, ` +
      `then the concept itself, then a ${itemCount}-item re-check (~${totalMinutes} minutes).`,
  }
}

/** One remediation path per cluster, in the clusters' own (largest-first) order. */
export function buildRemediationPlan(
  graph: KnowledgeGraph,
  clusters: MisconceptionCluster[],
  mastery: MasteryMap,
  options: RemediationOptions = {}
): RemediationPath[] {
  return clusters.map((cluster) => buildRemediationPath(graph, cluster, mastery, options))
}

/**
 * Convenience composition: cluster the learner's response records and
 * build a remediation path for every cluster found. This is the call
 * a tutor UI wants after an assessment.
 */
export function remediationForRecords(
  graph: KnowledgeGraph,
  records: ResponseRecord[],
  mastery: MasteryMap,
  options: RemediationOptions & { minCount?: number } = {}
): RemediationPath[] {
  const clusters = misconceptionClusters(records, options.minCount ?? 2)
  return buildRemediationPlan(graph, clusters, mastery, options)
}

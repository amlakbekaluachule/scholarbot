/**
 * Concept knowledge graph.
 *
 * Concepts are nodes; a directed edge `prereq -> concept` means "concept
 * should not be studied until prereq is mastered". The graph is the
 * structural half of the mastery model: BKT (`bkt.ts`) estimates *how
 * well* each concept is known, this module decides *what may come next*.
 *
 * Invariants enforced by the class:
 *  - concept ids are unique;
 *  - every edge endpoint exists;
 *  - the graph stays acyclic — `addPrerequisite` rejects an edge that
 *    would close a cycle (a cyclic curriculum can never be completed in
 *    prerequisite order, so it is a data error, not a state to support).
 *
 * All queries are derived from the edge set on demand; there is no cached
 * ordering to invalidate when the graph is edited.
 */

export interface ConceptNode {
  id: string
  title: string
  description?: string
  /** Rough difficulty, 1 (foundational) .. 5 (advanced). Default 3. */
  difficulty?: number
  /** Typical focused-study time for one pass over the concept. */
  estimatedMinutes?: number
}

export interface ConceptGraphData {
  concepts: ConceptNode[]
  /** [prerequisiteId, conceptId] pairs. */
  prerequisites: [string, string][]
}

export class KnowledgeGraph {
  private concepts = new Map<string, ConceptNode>()
  /** conceptId -> set of direct prerequisite ids. */
  private prereqs = new Map<string, Set<string>>()
  /** conceptId -> set of ids that directly depend on it. */
  private dependents = new Map<string, Set<string>>()

  addConcept(node: ConceptNode): this {
    if (!node.id || typeof node.id !== 'string') throw new Error('concept id is required')
    if (this.concepts.has(node.id)) throw new Error(`duplicate concept id: ${node.id}`)
    if (
      node.difficulty !== undefined &&
      (!Number.isInteger(node.difficulty) || node.difficulty < 1 || node.difficulty > 5)
    ) {
      throw new Error(`difficulty for ${node.id} must be an integer in [1, 5]`)
    }
    this.concepts.set(node.id, { difficulty: 3, estimatedMinutes: 20, ...node })
    this.prereqs.set(node.id, new Set())
    this.dependents.set(node.id, new Set())
    return this
  }

  hasConcept(id: string): boolean {
    return this.concepts.has(id)
  }

  getConcept(id: string): ConceptNode {
    const node = this.concepts.get(id)
    if (!node) throw new Error(`unknown concept: ${id}`)
    return node
  }

  conceptIds(): string[] {
    return [...this.concepts.keys()]
  }

  get size(): number {
    return this.concepts.size
  }

  /**
   * Record that `conceptId` requires `prerequisiteId`. Throws when either
   * endpoint is unknown, when the edge already exists, or when the edge
   * would create a cycle.
   */
  addPrerequisite(conceptId: string, prerequisiteId: string): this {
    this.getConcept(conceptId)
    this.getConcept(prerequisiteId)
    if (conceptId === prerequisiteId) {
      throw new Error(`concept ${conceptId} cannot be its own prerequisite`)
    }
    if (this.prereqs.get(conceptId)!.has(prerequisiteId)) {
      throw new Error(`duplicate prerequisite edge: ${prerequisiteId} -> ${conceptId}`)
    }
    // Adding prereq -> concept closes a cycle iff concept is already an
    // ancestor of prereq (i.e. prereq transitively depends on concept).
    if (this.transitivePrerequisites(prerequisiteId).has(conceptId)) {
      throw new Error(
        `prerequisite ${prerequisiteId} -> ${conceptId} would create a cycle`
      )
    }
    this.prereqs.get(conceptId)!.add(prerequisiteId)
    this.dependents.get(prerequisiteId)!.add(conceptId)
    return this
  }

  /** Direct prerequisites of a concept. */
  prerequisitesOf(id: string): string[] {
    this.getConcept(id)
    return [...this.prereqs.get(id)!]
  }

  /** Direct dependents (concepts unlocked by mastering this one). */
  dependentsOf(id: string): string[] {
    this.getConcept(id)
    return [...this.dependents.get(id)!]
  }

  /** All prerequisites, direct and indirect. */
  transitivePrerequisites(id: string): Set<string> {
    this.getConcept(id)
    const out = new Set<string>()
    const stack = [...this.prereqs.get(id)!]
    while (stack.length) {
      const current = stack.pop()!
      if (out.has(current)) continue
      out.add(current)
      for (const p of this.prereqs.get(current)!) stack.push(p)
    }
    return out
  }

  /** All concepts that transitively depend on this one. */
  transitiveDependents(id: string): Set<string> {
    this.getConcept(id)
    const out = new Set<string>()
    const stack = [...this.dependents.get(id)!]
    while (stack.length) {
      const current = stack.pop()!
      if (out.has(current)) continue
      out.add(current)
      for (const d of this.dependents.get(current)!) stack.push(d)
    }
    return out
  }

  /** Concepts with no prerequisites — the entry points of the curriculum. */
  roots(): string[] {
    return this.conceptIds().filter((id) => this.prereqs.get(id)!.size === 0)
  }

  /**
   * A valid study order: every concept appears after all of its
   * prerequisites. Kahn's algorithm, with ties broken by insertion order
   * so the result is deterministic for a given construction sequence.
   */
  topologicalOrder(): string[] {
    const indegree = new Map<string, number>()
    for (const id of this.conceptIds()) indegree.set(id, this.prereqs.get(id)!.size)
    const queue = this.conceptIds().filter((id) => indegree.get(id) === 0)
    const order: string[] = []
    while (queue.length) {
      const id = queue.shift()!
      order.push(id)
      for (const dependent of this.dependents.get(id)!) {
        const next = indegree.get(dependent)! - 1
        indegree.set(dependent, next)
        if (next === 0) queue.push(dependent)
      }
    }
    if (order.length !== this.concepts.size) {
      // Unreachable while addPrerequisite guards cycles; kept as a safety net.
      throw new Error('knowledge graph contains a cycle')
    }
    return order
  }

  /**
   * Longest prerequisite chain ending at `id` (in edges). A concept with
   * no prerequisites has depth 0. Depth is a good proxy for how "deep" in
   * the curriculum a concept sits.
   */
  depthOf(id: string): number {
    this.getConcept(id)
    const memo = new Map<string, number>()
    const walk = (current: string): number => {
      if (memo.has(current)) return memo.get(current)!
      const prereqs = this.prereqs.get(current)!
      const depth = prereqs.size === 0 ? 0 : 1 + Math.max(...[...prereqs].map(walk))
      memo.set(current, depth)
      return depth
    }
    return walk(id)
  }

  toData(): ConceptGraphData {
    const prerequisites: [string, string][] = []
    for (const [conceptId, prereqs] of this.prereqs) {
      for (const prereq of prereqs) prerequisites.push([prereq, conceptId])
    }
    return { concepts: this.conceptIds().map((id) => ({ ...this.getConcept(id) })), prerequisites }
  }

  static fromData(data: ConceptGraphData): KnowledgeGraph {
    const graph = new KnowledgeGraph()
    for (const concept of data.concepts) graph.addConcept(concept)
    for (const [prereq, concept] of data.prerequisites) graph.addPrerequisite(concept, prereq)
    return graph
  }
}

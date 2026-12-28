/**
 * Retrieval over ingested study material: BM25 and TF-IDF ranking.
 *
 * The offline tutor has no embedding model and no network access, so
 * retrieval is lexical. That is a deliberate, defensible choice for study
 * material: students ask about the terms their notes actually use, and
 * lexical rankers are exact, inspectable, and deterministic — every score
 * can be explained term by term (`explain`), which matters when an
 * answer cites its sources.
 *
 * Two rankers are implemented over the same inverted index:
 *
 *  - BM25 (Robertson & Walker), the standard probabilistic ranker, with
 *    k1 = 1.5, b = 0.75 and the "+1 inside the log" idf variant that
 *    keeps idf non-negative for terms appearing in over half the corpus:
 *        idf(t) = ln(1 + (N - df + 0.5) / (df + 0.5))
 *        score  = sum_t idf(t) * tf (k1 + 1) / (tf + k1 (1 - b + b * dl/avgdl))
 *
 *  - TF-IDF cosine similarity, included because it behaves differently
 *    on very short chunks (lesson snippets) where BM25's length
 *    normalisation can over-penalise.
 *
 * Scores from different rankers are not comparable; results always carry
 * the ranker name so callers do not mix them.
 */

import { Chunk, chunkDocument, ChunkOptions } from './ingest'
import { contentTokens } from './text-utils'

export type RankerName = 'bm25' | 'tfidf'

export interface SearchResult {
  chunk: Chunk
  score: number
  ranker: RankerName
  /** Query terms that actually matched this chunk. */
  matchedTerms: string[]
}

interface IndexedChunk {
  chunk: Chunk
  tf: Map<string, number>
  length: number
}

const BM25_K1 = 1.5
const BM25_B = 0.75

export class SearchIndex {
  private chunks: IndexedChunk[] = []
  private byId = new Map<string, IndexedChunk>()
  private docFrequency = new Map<string, number>()
  private totalLength = 0

  constructor(documents: { docId: string; text: string }[] = [], chunkOptions?: ChunkOptions) {
    for (const doc of documents) this.addDocument(doc.docId, doc.text, chunkOptions)
  }

  addDocument(docId: string, text: string, chunkOptions?: ChunkOptions): Chunk[] {
    const chunks = chunkDocument(docId, text, chunkOptions)
    for (const chunk of chunks) this.indexChunk(chunk)
    return chunks
  }

  private indexChunk(chunk: Chunk): void {
    // Chunk ids come from chunkDocument as `<docId>#<index>`, which is
    // unique only within one addDocument call. Two collisions used to
    // corrupt the index silently:
    //  - adding the same document twice produced two chunks with one
    //    id, so a grounded answer cited the same chunk as both [1]
    //    and [2], and df/avgdl double-counted it;
    //  - reusing a docId for different text made chunkById return the
    //    *second* document's chunk under the first one's id, breaking
    //    citation lookup.
    // Exact duplicates (same id, text and section) are now skipped;
    // same id with different content is disambiguated with a `~n`
    // suffix, keeping the first occurrence's id stable for citations
    // already in the wild.
    let candidate = chunk
    let suffix = 2
    while (this.byId.has(candidate.id)) {
      const prior = this.byId.get(candidate.id)!
      if (
        prior.chunk.text === chunk.text &&
        prior.chunk.section === chunk.section &&
        prior.chunk.docId === chunk.docId
      ) {
        return // exact duplicate — already indexed
      }
      candidate = { ...chunk, id: `${chunk.id}~${suffix}` }
      suffix += 1
    }
    const tokens = contentTokens(candidate.text)
    const tf = new Map<string, number>()
    for (const token of tokens) tf.set(token, (tf.get(token) || 0) + 1)
    const indexed: IndexedChunk = { chunk: candidate, tf, length: tokens.length }
    this.chunks.push(indexed)
    this.byId.set(candidate.id, indexed)
    this.totalLength += tokens.length
    for (const term of tf.keys()) {
      this.docFrequency.set(term, (this.docFrequency.get(term) || 0) + 1)
    }
  }

  get size(): number {
    return this.chunks.length
  }

  get averageChunkLength(): number {
    return this.chunks.length === 0 ? 0 : this.totalLength / this.chunks.length
  }

  chunkById(id: string): Chunk | undefined {
    return this.byId.get(id)?.chunk
  }

  allChunks(): Chunk[] {
    return this.chunks.map((c) => c.chunk)
  }

  /** BM25 idf with the non-negative "+1" correction. */
  idf(term: string): number {
    const n = this.chunks.length
    const df = this.docFrequency.get(term) || 0
    if (n === 0) return 0
    return Math.log(1 + (n - df + 0.5) / (df + 0.5))
  }

  private bm25Score(queryTerms: string[], indexed: IndexedChunk): number {
    const avgdl = this.averageChunkLength || 1
    let score = 0
    for (const term of queryTerms) {
      const tf = indexed.tf.get(term)
      if (!tf) continue
      const denominator = tf + BM25_K1 * (1 - BM25_B + BM25_B * (indexed.length / avgdl))
      score += this.idf(term) * ((tf * (BM25_K1 + 1)) / denominator)
    }
    return score
  }

  private tfidfVector(tf: Map<string, number>): Map<string, number> {
    const vector = new Map<string, number>()
    for (const [term, count] of tf) {
      vector.set(term, (1 + Math.log(count)) * this.idf(term))
    }
    return vector
  }

  private tfidfScore(queryTerms: string[], indexed: IndexedChunk): number {
    const queryTf = new Map<string, number>()
    for (const term of queryTerms) queryTf.set(term, (queryTf.get(term) || 0) + 1)
    const queryVector = this.tfidfVector(queryTf)
    const docVector = this.tfidfVector(indexed.tf)
    let dot = 0
    let queryNorm = 0
    let docNorm = 0
    for (const [term, weight] of queryVector) {
      queryNorm += weight * weight
      const docWeight = docVector.get(term)
      if (docWeight) dot += weight * docWeight
    }
    for (const weight of docVector.values()) docNorm += weight * weight
    if (queryNorm === 0 || docNorm === 0) return 0
    return dot / (Math.sqrt(queryNorm) * Math.sqrt(docNorm))
  }

  /**
   * Rank chunks for a query. Only chunks with a positive score (at least
   * one matched query term) are returned, best first, capped at `topK`.
   */
  search(query: string, options: { topK?: number; ranker?: RankerName } = {}): SearchResult[] {
    // Clamp topK: a negative value used to reach slice() untouched,
    // where slice(0, -1) means "all but the last result" — the opposite
    // of what a caller passing topK <= 0 can have meant.
    const rawTopK = options.topK ?? 5
    const topK = Number.isFinite(rawTopK) ? Math.max(0, Math.floor(rawTopK)) : 5
    const ranker = options.ranker ?? 'bm25'
    const queryTerms = [...new Set(contentTokens(query))]
    if (queryTerms.length === 0 || this.chunks.length === 0) return []

    const results: SearchResult[] = []
    for (const indexed of this.chunks) {
      const score =
        ranker === 'bm25' ? this.bm25Score(queryTerms, indexed) : this.tfidfScore(queryTerms, indexed)
      if (score <= 0) continue
      results.push({
        chunk: indexed.chunk,
        score,
        ranker,
        matchedTerms: queryTerms.filter((t) => indexed.tf.has(t)),
      })
    }
    results.sort((a, b) => b.score - a.score || (a.chunk.id < b.chunk.id ? -1 : 1))
    return results.slice(0, topK)
  }

  /**
   * Per-term score breakdown for one chunk — the "why was this passage
   * retrieved?" view used by the grounded-answer citations and by tests.
   */
  explain(
    query: string,
    chunkId: string,
    ranker: RankerName = 'bm25'
  ): { term: string; tf: number; idf: number; contribution: number }[] {
    const indexed = this.byId.get(chunkId)
    if (!indexed) throw new Error(`unknown chunk: ${chunkId}`)
    const queryTerms = [...new Set(contentTokens(query))]
    const avgdl = this.averageChunkLength || 1
    const rows: { term: string; tf: number; idf: number; contribution: number }[] = []
    for (const term of queryTerms) {
      const tf = indexed.tf.get(term) || 0
      const idf = this.idf(term)
      let contribution = 0
      if (tf > 0) {
        if (ranker === 'bm25') {
          const denominator = tf + BM25_K1 * (1 - BM25_B + BM25_B * (indexed.length / avgdl))
          contribution = idf * ((tf * (BM25_K1 + 1)) / denominator)
        } else {
          contribution = (1 + Math.log(tf)) * idf
        }
      }
      rows.push({ term, tf, idf, contribution })
    }
    return rows.sort((a, b) => b.contribution - a.contribution)
  }
}

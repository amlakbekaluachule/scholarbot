import { suite, test, ok, equal, approx, isInRange } from '../harness'
import { chunkDocument, normaliseDocument } from '../../lib/learning/ingest'
import { SearchIndex } from '../../lib/learning/retrieval'

import { BIOLOGY, HISTORY } from './fixtures'

function buildIndex(): SearchIndex {
  return new SearchIndex([
    { docId: 'biology-notes', text: BIOLOGY },
    { docId: 'history-notes', text: HISTORY },
  ])
}

suite('ingest: chunking', () => {
  test('short document becomes a single chunk with its section recorded', () => {
    const chunks = chunkDocument('doc', '# Title Section\nA short body sentence lives here.')
    equal(chunks.length, 1)
    equal(chunks[0].section, 'Title Section')
    equal(chunks[0].docId, 'doc')
    ok(chunks[0].text.includes('short body sentence'))
  })

  test('long documents split at sentence boundaries with overlap', () => {
    const sentence = (i: number) =>
      `Fact number ${i} states that the mitochondria is the powerhouse of the cell.`
    const text = Array.from({ length: 30 }, (_, i) => sentence(i)).join(' ')
    const chunks = chunkDocument('long', text, { maxChars: 220, overlapChars: 90, minChars: 0 })
    ok(chunks.length >= 4, `expected several chunks, got ${chunks.length}`)
    for (const chunk of chunks) {
      // No chunk is cut mid-sentence: every chunk ends with a full stop.
      ok(chunk.text.endsWith('.'), `chunk cut mid-sentence: ${chunk.text.slice(-30)}`)
    }
    // Overlap: consecutive chunks share at least one sentence.
    const pieces = (text: string) => text.split('. ').map((s) => s.replace(/\.$/, ''))
    for (let i = 1; i < chunks.length; i++) {
      const prev = new Set(pieces(chunks[i - 1].text))
      ok(
        pieces(chunks[i].text).some((s) => prev.has(s)),
        'consecutive chunks should overlap'
      )
    }
    // Coverage: every fact appears in at least one chunk.
    for (let i = 0; i < 30; i++) {
      ok(chunks.some((c) => c.text.includes(`Fact number ${i} `)), `fact ${i} lost`)
    }
  })

  test('chunk offsets point into the normalised document text', () => {
    const chunks = chunkDocument('biology-notes', BIOLOGY)
    const normalised = normaliseDocument(BIOLOGY)
    for (const chunk of chunks) {
      const slice = normalised.slice(chunk.startOffset, chunk.endOffset)
      ok(slice.length > 0)
      ok(chunk.text.startsWith(slice.slice(0, 20)), 'chunk text should start at startOffset')
    }
    equal(chunks[0].section, 'Photosynthesis')
    equal(chunks[chunks.length - 1].section, 'Cellular Respiration')
  })
})

suite('retrieval: BM25 and TF-IDF ranking', () => {
  test('the pigment question retrieves the chlorophyll passage first', () => {
    const index = buildIndex()
    const results = index.search('which pigment absorbs light in chloroplasts', { topK: 3 })
    ok(results.length > 0)
    equal(results[0].chunk.docId, 'biology-notes')
    ok(results[0].chunk.text.includes('Chlorophyll'))
    ok(results[0].matchedTerms.includes('pigment'))
    ok(results[0].matchedTerms.includes('chlorophyll') === false) // query says chloroplasts
  })

  test('the glycolysis question retrieves the cytoplasm passage', () => {
    const index = buildIndex()
    const results = index.search('where does glycolysis occur in the cell cytoplasm', { topK: 2 })
    ok(results[0].chunk.text.includes('Glycolysis occurs in the cytoplasm'))
  })

  test('a history question retrieves the history document, not biology', () => {
    const index = buildIndex()
    const results = index.search('assassination of Archduke Ferdinand Sarajevo 1914', { topK: 2 })
    equal(results[0].chunk.docId, 'history-notes')
  })

  test('TF-IDF mode agrees on the top passage for the pigment question', () => {
    const index = buildIndex()
    const results = index.search('which pigment absorbs light in chloroplasts', {
      topK: 1,
      ranker: 'tfidf',
    })
    equal(results[0].ranker, 'tfidf')
    ok(results[0].chunk.text.includes('Chlorophyll'))
    isInRange(results[0].score, 0, 1) // cosine similarity
  })

  test('rare terms have higher idf than common terms', () => {
    const index = buildIndex()
    ok(index.idf('sarajevo') > index.idf('glucose'))
    ok(index.idf('glucose') > 0)
  })

  test('explain() decomposes the BM25 score term by term', () => {
    const index = buildIndex()
    const query = 'which pigment absorbs light in chloroplasts'
    const top = index.search(query, { topK: 1 })[0]
    const rows = index.explain(query, top.chunk.id)
    const total = rows.reduce((sum, r) => sum + r.contribution, 0)
    approx(total, top.score, 1e-9)
    const pigment = rows.find((r) => r.term === 'pigment')
    ok(pigment && pigment.tf >= 1 && pigment.contribution > 0)
    const absent = rows.find((r) => r.term === 'which')
    equal(absent, undefined) // stopwords never reach the index
  })

  test('empty index and stopword-only queries return no results', () => {
    equal(new SearchIndex().search('anything at all').length, 0)
    equal(buildIndex().search('what is the').length, 0)
    equal(buildIndex().search('quantum entanglement lecture').length, 0)
  })

  test('scores are positive and strictly ordered best-first', () => {
    const index = buildIndex()
    const results = index.search('glucose energy cell', { topK: 5 })
    ok(results.length >= 2)
    for (let i = 1; i < results.length; i++) {
      ok(results[i - 1].score >= results[i].score)
    }
    ok(results.every((r) => r.score > 0))
  })

  test('adding the same document twice does not duplicate chunks or ids', () => {
    // Regression: chunk ids are only unique per addDocument call, so a
    // duplicated document produced two chunks sharing one id — search
    // returned both, and grounded answers cited the same chunk twice.
    const text = 'Mitochondria produce ATP through oxidative phosphorylation in the cell.'
    const index = new SearchIndex()
    index.addDocument('notes', text)
    const sizeAfterFirst = index.size
    index.addDocument('notes', text)
    equal(index.size, sizeAfterFirst)
    const results = index.search('mitochondria ATP', { topK: 5 })
    equal(results.length, 1)
    equal(results[0].chunk.id, 'notes#0')
  })

  test('reusing a docId for different text keeps both documents addressable', () => {
    // Regression: the second document's chunk overwrote the first in
    // the id map, so chunkById returned the wrong document's text.
    const index = new SearchIndex()
    index.addDocument('notes', 'Alpha beta gamma delta epsilon zeta eta theta iota kappa.')
    index.addDocument('notes', 'Photosynthesis converts sunlight into glucose in chloroplasts.')
    equal(index.size, 2)
    const ids = index.allChunks().map((c) => c.id)
    ok(ids[0] !== ids[1], `chunk ids must be unique, got ${ids}`)
    equal(index.chunkById('notes#0')!.text.includes('Alpha'), true)
    const found = index.search('photosynthesis glucose', { topK: 1 })
    equal(found.length, 1)
    ok(index.chunkById(found[0].chunk.id)!.text.includes('Photosynthesis'))
  })

  test('non-positive topK returns no results instead of dropping from the end', () => {
    // Regression: slice(0, -1) means "all but last", so topK: -1 used
    // to return results. topK is clamped to a non-negative integer.
    const index = buildIndex()
    equal(index.search('glucose energy cell', { topK: -1 }).length, 0)
    equal(index.search('glucose energy cell', { topK: 0 }).length, 0)
    equal(index.search('glucose energy cell', { topK: 2.9 }).length, 2)
  })
})

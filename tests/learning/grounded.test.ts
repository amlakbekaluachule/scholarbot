import { suite, test, ok, equal, includes, throws } from '../harness'
import { SearchIndex } from '../../lib/learning/retrieval'
import { answerWithCitations, bestSentence } from '../../lib/learning/grounded'
import { BIOLOGY, HISTORY } from './fixtures'

function buildIndex(): SearchIndex {
  return new SearchIndex([
    { docId: 'biology-notes', text: BIOLOGY },
    { docId: 'history-notes', text: HISTORY },
  ])
}

suite('grounded: citation-grounded answers', () => {
  test('answers the pigment question with the chlorophyll sentence and a verbatim citation', () => {
    const answer = answerWithCitations(buildIndex(), 'which pigment absorbs light in chloroplasts')
    equal(answer.abstained, false)
    includes(answer.answerText, 'Chlorophyll, the green pigment in chloroplasts, absorbs light')
    includes(answer.answerText, '[1]')
    equal(answer.citations.length >= 1, true)
    // The quote must be an exact substring of the cited chunk.
    const chunk = buildIndex().chunkById(answer.citations[0].chunkId)
    ok(chunk)
    ok(chunk!.text.includes(answer.citations[0].quote), 'citation quote is not verbatim')
    equal(answer.citations[0].docId, 'biology-notes')
    equal(answer.citations[0].section, 'Photosynthesis')
  })

  test('every citation in a multi-citation answer is verbatim and numbered in order', () => {
    const index = buildIndex()
    const answer = answerWithCitations(index, 'how is glucose used to release energy ATP', {
      topK: 3,
    })
    equal(answer.abstained, false)
    answer.citations.forEach((citation, i) => {
      equal(citation.marker, i + 1)
      const chunk = index.chunkById(citation.chunkId)
      ok(chunk && chunk.text.includes(citation.quote))
      includes(answer.answerText, `[${citation.marker}]`)
    })
    // The answer must disclose that it is extractive/offline.
    includes(answer.answerText, 'Offline extractive answer')
  })

  test('abstains on a topic the material does not cover', () => {
    const answer = answerWithCitations(buildIndex(), 'how do I change a bicycle tyre inner tube')
    equal(answer.abstained, true)
    equal(answer.citations.length, 0)
    includes(answer.answerText, 'could not find anything about that')
  })

  test('abstains when only a stray term matches (low coverage)', () => {
    // 'glucose' matches, but quantum/bicycle/tyre do not: coverage 1/4 < 0.34.
    const answer = answerWithCitations(buildIndex(), 'glucose quantum bicycle tyre')
    equal(answer.abstained, true)
    equal(answer.citations.length, 0)
  })

  test('coverage is judged on the best-covering chunk, not only the top-ranked one', () => {
    // Regression: BM25 rewards term frequency, so a short repetitive
    // chunk matching one rare term outranked the chunk matching 3 of 4
    // question terms — and the engine abstained because it only looked
    // at rank 1's coverage (1/4 < 0.34) despite the material covering
    // the question at rank 2 (3/4).
    const filler = (i: number) =>
      `Lesson ${i} review. Photosynthesis and sunlight and glucose appear in every summary of the unit material for revision purposes today.`
    const index = new SearchIndex([
      { docId: 'spam', text: 'Zebra zebra zebra zebra zebra zebra zebra zebra zebra zebra zebra zebra.' },
      {
        docId: 'real',
        text: 'Photosynthesis uses sunlight and chlorophyll to build glucose from carbon dioxide and water in leaves.',
      },
      { docId: 'f1', text: filler(1) },
      { docId: 'f2', text: filler(2) },
      { docId: 'f3', text: filler(3) },
      { docId: 'f4', text: filler(4) },
    ])
    const results = index.search('zebra photosynthesis sunlight glucose', { topK: 3 })
    equal(results[0].matchedTerms.length, 1) // the trap: rank 1 covers least
    const answer = answerWithCitations(index, 'zebra photosynthesis sunlight glucose')
    equal(answer.abstained, false)
    ok(answer.results.some((r) => r.matchedTerms.length >= 3))
  })

  test('an out-of-range minTermCoverage is rejected instead of silently misbehaving', () => {
    // Regression: NaN disabled the abstention check entirely (every
    // comparison with NaN is false), > 1 abstained on everything, and
    // < 0 answered on a single stray term.
    const index = buildIndex()
    throws(() => answerWithCitations(index, 'glucose', { minTermCoverage: NaN }))
    throws(() => answerWithCitations(index, 'glucose', { minTermCoverage: 2 }))
    throws(() => answerWithCitations(index, 'glucose', { minTermCoverage: -0.1 }))
    throws(() => answerWithCitations(index, 'glucose', { minTermCoverage: Infinity }))
  })

  test('bestSentence picks the sentence sharing the most query terms', () => {
    const chunkText =
      'Photosynthesis converts sunlight into glucose. Chlorophyll absorbs light in the chloroplast. The plant also needs water.'
    const best = bestSentence(chunkText, new Set(['chlorophyll', 'absorbs', 'light']))
    equal(best, 'Chlorophyll absorbs light in the chloroplast.')
  })
})

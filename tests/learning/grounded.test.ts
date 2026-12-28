import { suite, test, ok, equal, includes } from '../harness'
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

  test('bestSentence picks the sentence sharing the most query terms', () => {
    const chunkText =
      'Photosynthesis converts sunlight into glucose. Chlorophyll absorbs light in the chloroplast. The plant also needs water.'
    const best = bestSentence(chunkText, new Set(['chlorophyll', 'absorbs', 'light']))
    equal(best, 'Chlorophyll absorbs light in the chloroplast.')
  })
})

import { suite, test, ok, equal, deepEqual } from '../harness'
import {
  extractTerms,
  generateQuiz,
  gradeResponse,
  splitSentences,
} from '../../lib/learning/quiz'

const FIXTURE = [
  'Photosynthesis is the process by which plants convert sunlight, water, and carbon dioxide into oxygen and glucose.',
  'Chlorophyll: a green pigment found in chloroplasts that absorbs light energy for photosynthesis.',
  'Mitochondria is the organelle responsible for producing most of the chemical energy in the cell.',
  '**Enzyme** is a protein that speeds up chemical reactions without being consumed.',
  'The cell membrane controls what enters and leaves the cell.',
].join(' ')

suite('quiz: term extraction', () => {
  test('mines all four definition shapes from the fixture', () => {
    const terms = extractTerms(FIXTURE)
    deepEqual(
      terms.map((t) => t.term),
      ['Photosynthesis', 'Chlorophyll', 'Mitochondria', 'Enzyme']
    )
    const photo = terms[0]
    ok(photo.definition.includes('convert sunlight'))
    equal(photo.sourceSentence.startsWith('Photosynthesis is the process'), true)
  })

  test('plain factual sentences without definitions yield no terms', () => {
    deepEqual(extractTerms('The sky is blue. Water is wet. It rained on Tuesday.'), [])
    deepEqual(extractTerms(''), [])
  })

  test('duplicate terms keep the first definition', () => {
    const text =
      'Osmosis is the movement of water across a membrane. Osmosis is the diffusion of water molecules through a selectively permeable membrane.'
    const terms = extractTerms(text)
    equal(terms.length, 1)
    ok(terms[0].definition.includes('movement of water'))
  })

  test('splitSentences keeps abbreviations-free text intact', () => {
    const parts = splitSentences('One sentence here. Another one follows! Is this third? Yes.')
    equal(parts.length, 4)
  })
})

suite('quiz: item generation', () => {
  test('generates flashcards, cloze and MCQ items for every term', () => {
    const items = generateQuiz(FIXTURE, { seed: 7 })
    const byType = (type: string) => items.filter((i) => i.type === type)
    equal(byType('flashcard').length, 4)
    equal(byType('cloze').length, 4)
    equal(byType('mcq').length, 4)

    const card = byType('flashcard').find((i) => i.prompt === 'Photosynthesis')
    ok(card)
    equal(card.answer.includes('convert sunlight'), true)

    const cloze = byType('cloze').find((i) => i.answer === 'Chlorophyll')
    ok(cloze)
    ok(cloze.prompt.includes('_____'))
    ok(!cloze.prompt.includes('Chlorophyll'))
    equal(cloze.source.includes('Chlorophyll'), true)
  })

  test('MCQ items contain the answer plus seeded distractors from the same doc', () => {
    const items = generateQuiz(FIXTURE, { seed: 3 }).filter((i) => i.type === 'mcq')
    for (const item of items) {
      equal(item.choices?.length, 4)
      ok(item.choices?.includes(item.answer))
      equal(new Set(item.choices).size, 4)
    }
  })

  test('generation is deterministic for a fixed seed', () => {
    const a = generateQuiz(FIXTURE, { seed: 99 })
    const b = generateQuiz(FIXTURE, { seed: 99 })
    deepEqual(a, b)
  })

  test('a single term produces flashcards and cloze but no MCQ', () => {
    const items = generateQuiz('Osmosis is the movement of water across a membrane.', {})
    ok(items.some((i) => i.type === 'flashcard'))
    ok(items.some((i) => i.type === 'cloze'))
    ok(!items.some((i) => i.type === 'mcq'))
  })

  test('types option restricts the item mix', () => {
    const items = generateQuiz(FIXTURE, { types: ['mcq'] })
    ok(items.length > 0 && items.every((i) => i.type === 'mcq'))
  })
})

suite('quiz: response grading', () => {
  const items = generateQuiz(FIXTURE, { seed: 5 })
  const cloze = items.find((i) => i.type === 'cloze' && i.answer === 'Photosynthesis')!
  const mcq = items.find((i) => i.type === 'mcq')!

  test('accepts exact, cased and in-sentence answers for cloze items', () => {
    ok(gradeResponse(cloze, 'Photosynthesis'))
    ok(gradeResponse(cloze, 'photosynthesis'))
    ok(gradeResponse(cloze, 'The answer is photosynthesis.'))
    ok(!gradeResponse(cloze, 'respiration'))
    ok(!gradeResponse(cloze, 'photo')) // partial word does not count
  })

  test('MCQ answers must match the chosen option', () => {
    ok(gradeResponse(mcq, mcq.answer))
    const wrong = mcq.choices!.find((c) => c !== mcq.answer)!
    ok(!gradeResponse(mcq, wrong))
    ok(!gradeResponse(mcq, `I think it is ${mcq.answer}`))
  })
})

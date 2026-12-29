import { suite, test, ok, equal, deepEqual, isInRange } from '../harness'
import {
  discoverKeyTerms,
  generateClozeQuestions,
  type ClozeDocument,
} from '../../lib/learning/cloze'

const BIO: ClozeDocument = {
  id: 'bio',
  title: 'Biology notes',
  text: [
    'Photosynthesis is the process by which plants convert sunlight and carbon dioxide into glucose and oxygen.',
    'Chlorophyll: a green pigment in chloroplasts that absorbs light energy for photosynthesis.',
    'The Krebs cycle takes place inside the mitochondria during cellular respiration.',
    'The Krebs cycle produces carbon dioxide and energy carriers for the cell.',
    'ATP is the molecule that carries chemical energy within cells.',
    'Cells spend ATP whenever they build proteins or move materials across their membranes.',
  ].join(' '),
}

const HISTORY: ClozeDocument = {
  id: 'hist',
  title: 'History notes',
  text: [
    'Militarism is the belief that a country should maintain a strong military capability.',
    'The Triple Entente linked France, Russia, and Britain before the war.',
    'The Triple Entente faced the Triple Alliance across a divided Europe.',
    'Nationalism: intense loyalty to one nation above all others.',
  ].join(' '),
}

suite('cloze: key-term discovery', () => {
  test('finds defined terms and repeated capitalised phrases', () => {
    const terms = discoverKeyTerms(BIO.text)
    const byTerm = new Map(terms.map((t) => [t.term, t]))
    equal(byTerm.get('Photosynthesis')?.source, 'definition')
    equal(byTerm.get('Chlorophyll')?.source, 'definition')
    equal(byTerm.get('Krebs cycle')?.source, 'repeated-phrase')
    equal(byTerm.get('Krebs cycle')?.occurrences, 2)
  })

  test('a phrase fragment is not a key term, and a subsumed short form is dropped', () => {
    const terms = discoverKeyTerms(BIO.text).map((t) => t.term)
    ok(!terms.includes('Krebs'), '"Krebs" alone is subsumed by "Krebs cycle"')
    ok(!terms.includes('Krebs cycle takes'), 'sentence fragments are not terms')
    ok(!terms.includes('carbon dioxide'), 'unmarked lowercase phrases are not terms')
  })

  test('leading articles are stripped from mined terms', () => {
    const doc = [
      'The cell membrane is the structure that controls what enters and leaves the cell.',
      'The cell membrane protects the cell from its surroundings at all times.',
    ].join(' ')
    const terms = discoverKeyTerms(doc).map((t) => t.term)
    ok(terms.includes('cell membrane') || terms.includes('Cell membrane'))
    ok(!terms.some((t) => t.toLowerCase().startsWith('the ')))
  })
})

suite('cloze: generation and grounding', () => {
  test('generates questions for the known key terms of a fixture document', () => {
    const { questions } = generateClozeQuestions([BIO], { seed: 3 })
    const answers = new Set(questions.map((q) => q.answer.toLowerCase()))
    ok(answers.has('chlorophyll'))
    ok(answers.has('krebs cycle'))
    ok(answers.has('atp'))
    ok(answers.has('photosynthesis'))
    ok(questions.length >= 5, `expected a useful set, got ${questions.length}`)
  })

  test('every question is grounded: the prompt is the source sentence with the answer masked', () => {
    const { questions } = generateClozeQuestions([BIO], { seed: 3 })
    for (const q of questions) {
      ok(q.source.includes(q.answer), `source must contain the answer verbatim: ${q.id}`)
      equal(q.prompt.replace('_____', q.answer), q.source)
      ok(q.prompt.includes('_____'))
      equal(q.choices[q.answerIndex], q.answer)
      equal(q.documentId, 'bio')
    }
  })

  test('distractors come from the same document, never another one', () => {
    const { questions } = generateClozeQuestions([BIO, HISTORY], { seed: 5 })
    const bioTerms = new Set(discoverKeyTerms(BIO.text).map((t) => t.term.toLowerCase()))
    const histTerms = new Set(discoverKeyTerms(HISTORY.text).map((t) => t.term.toLowerCase()))
    for (const q of questions) {
      const ownTerms = q.documentId === 'bio' ? bioTerms : histTerms
      const otherTerms = q.documentId === 'bio' ? histTerms : bioTerms
      for (const choice of q.choices) {
        ok(ownTerms.has(choice.toLowerCase()), `${choice} should be a ${q.documentId} term`)
        ok(!otherTerms.has(choice.toLowerCase()), `${choice} leaked across documents`)
      }
      isInRange(q.choices.length, 3, 4)
    }
  })

  test('generation is deterministic for a fixed seed', () => {
    const a = generateClozeQuestions([BIO], { seed: 9 })
    const b = generateClozeQuestions([BIO], { seed: 9 })
    deepEqual(a.questions, b.questions)
  })

  test('maxItems caps the set', () => {
    const { questions } = generateClozeQuestions([BIO], { seed: 3, maxItems: 3 })
    equal(questions.length, 3)
  })
})

suite('cloze: quality filters', () => {
  test('a term appearing twice in its only sentence leaks, so no question is built from it', () => {
    const doc: ClozeDocument = {
      id: 'leak',
      title: 'Leak',
      text: [
        '**Mitosis** is the process of cell division, and mitosis produces two identical daughter cells.',
        'Cytokinesis: the division of the cytoplasm that follows nuclear division in a cell.',
        'A chromosome is a long DNA molecule that carries genetic information for the cell.',
      ].join(' '),
    }
    const { questions, stats } = generateClozeQuestions([doc], { seed: 3 })
    ok(!questions.some((q) => q.answer.toLowerCase() === 'mitosis'))
    ok(stats.termRepeatedInSentence >= 1, `expected the leak to be counted, got ${JSON.stringify(stats)}`)
    ok(questions.some((q) => q.answer === 'Cytokinesis'), 'other terms still generate')
  })

  test('a duplicated sentence produces one question, not two', () => {
    const sentence = 'The Calvin cycle fixes carbon in the stroma of the chloroplast during photosynthesis.'
    const doc: ClozeDocument = {
      id: 'dup',
      title: 'Dup',
      text: [
        sentence,
        sentence,
        'Chlorophyll: a green pigment in chloroplasts that absorbs light energy for photosynthesis.',
        'ATP is the molecule that carries chemical energy within cells.',
      ].join(' '),
    }
    const { questions, stats } = generateClozeQuestions([doc], { seed: 3 })
    const calvin = questions.filter((q) => q.answer === 'Calvin cycle')
    equal(calvin.length, 1)
    ok(stats.duplicatePrompt >= 1)
    const prompts = questions.map((q) => q.prompt)
    equal(new Set(prompts).size, prompts.length)
  })

  test('substring-related terms are never offered as distractors for each other', () => {
    const doc: ClozeDocument = {
      id: 'sub',
      title: 'Sub',
      text: [
        'Cell: the basic structural unit of all known living organisms.',
        'The cell membrane is the structure that controls what enters and leaves the cell.',
        'Nucleus: the organelle that stores DNA and coordinates the activities of the cell.',
        'Ribosome: the structure where proteins are assembled from amino acids in the cytoplasm.',
      ].join(' '),
    }
    const { questions } = generateClozeQuestions([doc], { seed: 3 })
    const cell = questions.find((q) => q.answer === 'Cell')
    ok(cell, 'expected a question for "Cell"')
    ok(
      !cell!.choices.some((c) => c.toLowerCase().includes('membrane')),
      `"Cell membrane" must not distract for "Cell": ${JSON.stringify(cell!.choices)}`
    )
  })

  test('very short sentences are filtered and counted', () => {
    const doc: ClozeDocument = {
      id: 'short',
      title: 'Short',
      text: [
        'ATP is energy.', // hosts ATP but is far too short to carry context
        'ATP is the molecule that carries chemical energy within cells.',
        'Cells spend ATP whenever they build proteins or move materials across their membranes.',
        'Chlorophyll: a green pigment in chloroplasts that absorbs light energy for photosynthesis.',
        'The Krebs cycle takes place inside the mitochondria during cellular respiration.',
        'The Krebs cycle produces carbon dioxide and energy carriers for the cell.',
      ].join(' '),
    }
    const { questions, stats } = generateClozeQuestions([doc], { seed: 3 })
    ok(stats.badSentenceLength >= 1)
    ok(!questions.some((q) => q.source === 'ATP is energy.'))
  })

  test('a document with too few key terms yields no questions, with the reason counted', () => {
    const doc: ClozeDocument = {
      id: 'thin',
      title: 'Thin',
      text: 'Entropy is the measure of disorder in a thermodynamic system over time.',
    }
    const { questions, stats } = generateClozeQuestions([doc], { seed: 3 })
    equal(questions.length, 0)
    ok(stats.insufficientDistractors >= 1)
  })
})

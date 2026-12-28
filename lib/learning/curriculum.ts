/**
 * Sample curriculum used by the Study Lab.
 *
 * This is *sample content* — a small, self-contained biology curriculum
 * that lets every learning-engine feature (SRS deck generation, grounded
 * Q&A, BKT mastery, recommendations, study plans) be exercised end to end
 * without a database or an external service. It is labelled as sample
 * content in the UI; production deployments would load the learner's
 * real course graph and material instead.
 *
 * Each concept carries a small hand-written check-question bank. The
 * distractors are deliberate: each wrong option encodes a known
 * misconception and carries the `errorTag` the analytics module clusters
 * on.
 */

import { KnowledgeGraph } from './graph'

export interface CheckQuestion {
  question: string
  choices: string[]
  answerIndex: number
  /** Misconception tag per choice index (null for the correct choice). */
  errorTags: (string | null)[]
}

export const SAMPLE_MATERIAL = [
  '# Cell Basics',
  'The cell membrane is the structure that controls what enters and leaves the cell. The nucleus is the organelle that stores the cell\'s DNA and coordinates its activities. The cytoplasm is the gel-like fluid inside the cell where most chemical reactions happen.',
  '',
  '# Photosynthesis',
  'Photosynthesis is the process by which plants convert sunlight, water, and carbon dioxide into oxygen and glucose. Chlorophyll: a green pigment found in chloroplasts that absorbs light energy for photosynthesis. The light-dependent reactions take place in the thylakoid membranes of chloroplasts.',
  '',
  '# Cellular Respiration',
  'Cellular respiration is the process that breaks down glucose to release energy in the form of ATP. Glycolysis is the first stage of respiration, splitting glucose into pyruvate in the cytoplasm. Mitochondria is the organelle where the Krebs cycle and most ATP production take place.',
  '',
  '# DNA and Genetics',
  'DNA is the molecule that carries genetic instructions for the development and functioning of an organism. A gene is a segment of DNA that codes for a specific protein. DNA replication is the process by which a cell makes an identical copy of its DNA before dividing.',
  '',
  '# Protein Synthesis',
  'Transcription is the process of copying a gene\'s DNA sequence into messenger RNA. Translation is the process by which ribosomes build a protein from the messenger RNA template. A codon is a sequence of three nucleotides that specifies one amino acid.',
].join('\n')

export const SAMPLE_CONCEPTS: {
  id: string
  title: string
  difficulty: number
  estimatedMinutes: number
  prerequisites: string[]
  questions: CheckQuestion[]
}[] = [
  {
    id: 'cell-basics',
    title: 'Cell Basics',
    difficulty: 1,
    estimatedMinutes: 15,
    prerequisites: [],
    questions: [
      {
        question: 'Which structure controls what enters and leaves the cell?',
        choices: ['The nucleus', 'The cell membrane', 'The cytoplasm', 'The ribosome'],
        answerIndex: 1,
        errorTags: ['confuses-nucleus-with-membrane', null, 'confuses-cytoplasm-with-membrane', 'confuses-ribosome-with-membrane'],
      },
      {
        question: 'Where is the cell\'s DNA stored?',
        choices: ['In the cytoplasm', 'In the mitochondria', 'In the nucleus', 'In the cell membrane'],
        answerIndex: 2,
        errorTags: ['dna-location', 'dna-location', null, 'dna-location'],
      },
    ],
  },
  {
    id: 'photosynthesis',
    title: 'Photosynthesis',
    difficulty: 2,
    estimatedMinutes: 20,
    prerequisites: ['cell-basics'],
    questions: [
      {
        question: 'Which pigment absorbs light energy for photosynthesis?',
        choices: ['Haemoglobin', 'Chlorophyll', 'Melanin', 'Carotene'],
        answerIndex: 1,
        errorTags: ['pigment-confusion', null, 'pigment-confusion', 'pigment-confusion'],
      },
      {
        question: 'What are the products of photosynthesis?',
        choices: ['Carbon dioxide and water', 'Oxygen and glucose', 'ATP and carbon dioxide', 'Glucose and carbon dioxide'],
        answerIndex: 1,
        errorTags: ['swaps-reactants-products', null, 'swaps-reactants-products', 'swaps-reactants-products'],
      },
    ],
  },
  {
    id: 'cellular-respiration',
    title: 'Cellular Respiration',
    difficulty: 2,
    estimatedMinutes: 20,
    prerequisites: ['cell-basics'],
    questions: [
      {
        question: 'Where does glycolysis take place?',
        choices: ['In the mitochondria', 'In the nucleus', 'In the cytoplasm', 'In the chloroplast'],
        answerIndex: 2,
        errorTags: ['glycolysis-location', 'glycolysis-location', null, 'glycolysis-location'],
      },
      {
        question: 'What is the main energy-carrying product of cellular respiration?',
        choices: ['Glucose', 'ATP', 'Oxygen', 'Pyruvate'],
        answerIndex: 1,
        errorTags: ['atp-role', null, 'atp-role', 'atp-role'],
      },
    ],
  },
  {
    id: 'dna-genetics',
    title: 'DNA and Genetics',
    difficulty: 3,
    estimatedMinutes: 25,
    prerequisites: ['cell-basics'],
    questions: [
      {
        question: 'What is a gene?',
        choices: [
          'A whole chromosome',
          'A segment of DNA that codes for a protein',
          'A type of cell',
          'A sequence of three nucleotides',
        ],
        answerIndex: 1,
        errorTags: ['gene-definition', null, 'gene-definition', 'confuses-gene-with-codon'],
      },
      {
        question: 'When does DNA replication happen?',
        choices: ['During protein synthesis', 'After the cell divides', 'Before the cell divides', 'Only in muscle cells'],
        answerIndex: 2,
        errorTags: ['replication-timing', 'replication-timing', null, 'replication-timing'],
      },
    ],
  },
  {
    id: 'protein-synthesis',
    title: 'Protein Synthesis',
    difficulty: 3,
    estimatedMinutes: 25,
    prerequisites: ['dna-genetics'],
    questions: [
      {
        question: 'What happens during transcription?',
        choices: [
          'A protein is built from mRNA',
          'DNA is copied into messenger RNA',
          'DNA is copied into DNA',
          'mRNA is broken down',
        ],
        answerIndex: 1,
        errorTags: ['confuses-transcription-translation', null, 'confuses-transcription-replication', 'transcription-purpose'],
      },
      {
        question: 'What is a codon?',
        choices: [
          'A segment of DNA coding for a protein',
          'An organelle that builds proteins',
          'A sequence of three nucleotides specifying one amino acid',
          'The enzyme that copies DNA',
        ],
        answerIndex: 2,
        errorTags: ['confuses-gene-with-codon', 'codon-definition', null, 'codon-definition'],
      },
    ],
  },
]

/** Build the sample knowledge graph (concepts + prerequisite edges). */
export function sampleGraph(): KnowledgeGraph {
  const graph = new KnowledgeGraph()
  for (const concept of SAMPLE_CONCEPTS) {
    graph.addConcept({
      id: concept.id,
      title: concept.title,
      difficulty: concept.difficulty,
      estimatedMinutes: concept.estimatedMinutes,
    })
  }
  for (const concept of SAMPLE_CONCEPTS) {
    for (const prereq of concept.prerequisites) graph.addPrerequisite(concept.id, prereq)
  }
  return graph
}

export function questionsFor(conceptId: string): CheckQuestion[] {
  return SAMPLE_CONCEPTS.find((c) => c.id === conceptId)?.questions ?? []
}

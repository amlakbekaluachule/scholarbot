/**
 * ScholarBot learning engine — public surface.
 *
 * A framework-free adaptive-learning core:
 *   srs          SM-2 spaced repetition (scheduling, retention, queues)
 *                + fitted power-law forgetting model that can pull
 *                reviews earlier for fast-forgetting learners
 *   quiz         extractive flashcard/cloze/MCQ generation from study text
 *   cloze        cloze generation from arbitrary notes: key-term
 *                discovery, same-document distractors, quality filters
 *   bkt          Bayesian Knowledge Tracing (+ parameter fitting)
 *   calibration  Platt scaling of BKT probabilities (ECE before/after)
 *   irt          Item Response Theory (1PL/Rasch): ability + difficulty
 *                on one scale, joint estimation, standard errors
 *   graph        concept knowledge graph (prerequisite structure)
 *   recommender  next-concept recommendations gated on prerequisites
 *   ingest       section-aware document chunking with citation offsets
 *   retrieval    BM25 / TF-IDF passage retrieval with score explanations
 *   grounded     citation-grounded offline answers (with abstention)
 *   analytics    topic accuracy, misconception clusters, study plans
 *   optimizer    exam-weighted time allocation (greedy marginal gain
 *                over a diminishing-returns mastery model)
 *   remediation  misconception-driven remediation paths over the
 *                prerequisite graph (prerequisites, target, re-check)
 *   transfer     cross-deck transfer report: pooled mastery per concept
 *                across decks/courses, with per-deck staleness flags
 *   curriculum   labelled sample content the Study Lab runs on
 *   store        versioned browser persistence for Study Lab state
 *   payload      boundary validation for engine payloads entering from
 *                the API or from persisted storage
 */

export * from './srs'
export * from './quiz'
export * from './cloze'
export * from './bkt'
export * from './calibration'
export * from './irt'
export * from './graph'
export * from './recommender'
export * from './ingest'
export * from './retrieval'
export * from './grounded'
export * from './analytics'
export * from './optimizer'
export * from './remediation'
export * from './transfer'
export * from './curriculum'
export * from './store'
export * from './payload'
export * from './text-utils'

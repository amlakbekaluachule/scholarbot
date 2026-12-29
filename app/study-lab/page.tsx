'use client'

import { useEffect, useMemo, useState } from 'react'
import { Header } from '@/components/header'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Progress } from '@/components/ui/progress'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  SAMPLE_MATERIAL,
  sampleGraph,
  questionsFor,
  generateQuiz,
  generateClozeQuestions,
  type ClozeResult,
  createCard,
  reviewCard,
  summarizeDeck,
  buildReviewQueue,
  gradeFromOutcome,
  createBktState,
  updateBkt,
  predictCorrect,
  demoCalibration,
  applyPlatt,
  recommendNext,
  blockedConcepts,
  isConceptMastered,
  SearchIndex,
  answerWithCitations,
  topicAccuracy,
  misconceptionClusters,
  generateStudyPlan,
  optimizeStudyPlan,
  topicsFromMastery,
  buildTransferReport,
  DAY_MS,
  type DeckConceptEvidence,
  loadStudyLabState,
  saveStudyLabState,
  emptyStudyLabState,
  type Grade,
  type GroundedAnswer,
  type QuizItem,
  type StudyLabState,
} from '@/lib/learning'

/**
 * Study Lab — the learning engine, end to end.
 *
 * Four working tools over one shared learner state:
 *   Review   — SM-2 spaced repetition over flashcards/cloze/MCQ items
 *              generated from the study material;
 *   Ask      — citation-grounded answers retrieved from the material
 *              (offline/extractive, labelled as such);
 *   Mastery  — BKT-tracked concept checks on a prerequisite graph; the
 *              next concept is recommended, never unlocked early;
 *   Plan     — topic accuracy, misconception clusters and a generated
 *              study plan from everything above.
 *
 * State persists in this browser's localStorage only (see
 * lib/learning/store.ts) and the content is the labelled sample
 * curriculum in lib/learning/curriculum.ts.
 */

const graph = sampleGraph()

/**
 * Platt-scaling calibration fitted once on a synthetic held-out response
 * set (see lib/learning/calibration.ts). The Mastery tab shows both the
 * raw BKT probability and its calibrated counterpart; the fit is labelled
 * synthetic in the UI — a deployment would fit on real held-out responses.
 */
const calibration = demoCalibration(42)

export default function StudyLabPage() {
  const [lab, setLab] = useState<StudyLabState>(emptyStudyLabState)
  const [hydrated, setHydrated] = useState(false)

  useEffect(() => {
    setLab(loadStudyLabState())
    setHydrated(true)
  }, [])

  useEffect(() => {
    if (hydrated) saveStudyLabState(lab)
  }, [lab, hydrated])

  const items = useMemo(() => generateQuiz(SAMPLE_MATERIAL, { seed: 7 }), [])
  const now = Date.now()

  const cardEntries = useMemo(
    () =>
      items.map((item) => ({
        id: item.id,
        state: lab.cards[item.id] ?? createCard(now),
      })),
    [items, lab.cards] // eslint-disable-line react-hooks/exhaustive-deps
  )
  const deckStats = useMemo(
    () => summarizeDeck(cardEntries.map((c) => c.state), lab.log, now),
    [cardEntries, lab.log] // eslint-disable-line react-hooks/exhaustive-deps
  )

  return (
    <div className="min-h-screen bg-background">
      <Header />
      <main className="container mx-auto px-4 py-8 max-w-5xl">
        <h1 className="text-3xl font-bold tracking-tight">Study Lab</h1>
        <p className="mt-2 text-muted-foreground max-w-2xl">
          Spaced repetition, grounded answers, and mastery tracking over a sample
          biology curriculum. Progress is saved in this browser only — it is not
          synced to an account.
        </p>

        <Tabs defaultValue="review" className="mt-8">
          <TabsList>
            <TabsTrigger value="review">Review</TabsTrigger>
            <TabsTrigger value="cloze">Cloze</TabsTrigger>
            <TabsTrigger value="ask">Ask</TabsTrigger>
            <TabsTrigger value="mastery">Mastery</TabsTrigger>
            <TabsTrigger value="plan">Plan</TabsTrigger>
          </TabsList>

          <TabsContent value="review">
            <ReviewTab
              items={items}
              lab={lab}
              setLab={setLab}
              dueCount={deckStats.dueNow}
              retention={deckStats.retentionRate}
            />
          </TabsContent>
          <TabsContent value="cloze">
            <ClozeTab />
          </TabsContent>
          <TabsContent value="ask">
            <AskTab />
          </TabsContent>
          <TabsContent value="mastery">
            <div className="space-y-6">
              <MasteryTab lab={lab} setLab={setLab} />
              <TransferCard lab={lab} />
            </div>
          </TabsContent>
          <TabsContent value="plan">
            <PlanTab lab={lab} cardEntries={cardEntries} />
          </TabsContent>
        </Tabs>
      </main>
    </div>
  )
}

/* ------------------------------- Review ------------------------------- */

function ReviewTab({
  items,
  lab,
  setLab,
  dueCount,
  retention,
}: {
  items: QuizItem[]
  lab: StudyLabState
  setLab: React.Dispatch<React.SetStateAction<StudyLabState>>
  dueCount: number
  retention: number | null
}) {
  const [flipped, setFlipped] = useState(false)
  const [feedback, setFeedback] = useState<string | null>(null)
  const [startedAt, setStartedAt] = useState(Date.now())
  const now = Date.now()

  const entries = items.map((item) => ({
    id: item.id,
    state: lab.cards[item.id] ?? createCard(now),
  }))
  const queue = buildReviewQueue(entries, now, { maxNewCards: 10, horizonDays: 1 })
  const currentId = queue[0]
  const current = items.find((i) => i.id === currentId)

  const applyGrade = (grade: Grade) => {
    if (!current) return
    const before = lab.cards[current.id] ?? createCard(now)
    const after = reviewCard(before, grade, Date.now())
    setLab((prev) => ({
      ...prev,
      cards: { ...prev.cards, [current.id]: after },
      log: [
        ...prev.log,
        {
          cardId: current.id,
          grade,
          reviewedAt: Date.now(),
          intervalBeforeDays: before.intervalDays,
          statusBefore: before.status,
        },
      ],
    }))
    setFlipped(false)
    setFeedback(null)
    setStartedAt(Date.now())
  }

  const answerMcq = (choice: string) => {
    if (!current) return
    const correct = choice === current.answer
    setFeedback(correct ? 'Correct.' : `Not quite — the answer is ${current.answer}.`)
    const grade = gradeFromOutcome({
      correct,
      hintsUsed: 0,
      responseTimeMs: Date.now() - startedAt,
      expectedTimeMs: 15000,
    })
    window.setTimeout(() => applyGrade(grade), 900)
  }

  return (
    <div className="grid gap-6 md:grid-cols-3 mt-4">
      <Card className="md:col-span-2">
        <CardHeader>
          <CardTitle className="text-lg">Flashcard review</CardTitle>
        </CardHeader>
        <CardContent>
          {!current && (
            <p className="text-muted-foreground">
              Nothing due right now. New cards and scheduled reviews will appear here.
            </p>
          )}
          {current && !flipped && current.type !== 'mcq' && (
            <div>
              <p className="text-sm text-muted-foreground mb-2">
                {current.type === 'cloze' ? 'Fill in the blank' : 'Term'}
              </p>
              <p className="text-xl font-medium">{current.prompt}</p>
              <Button className="mt-6" onClick={() => setFlipped(true)}>
                Show answer
              </Button>
            </div>
          )}
          {current && flipped && current.type !== 'mcq' && (
            <div>
              <p className="text-xl font-medium">{current.answer}</p>
              <p className="text-sm text-muted-foreground mt-2">{current.source}</p>
              <div className="flex gap-2 mt-6">
                <Button variant="destructive" onClick={() => applyGrade(1)}>Again</Button>
                <Button variant="outline" onClick={() => applyGrade(3)}>Hard</Button>
                <Button variant="outline" onClick={() => applyGrade(4)}>Good</Button>
                <Button onClick={() => applyGrade(5)}>Easy</Button>
              </div>
            </div>
          )}
          {current && current.type === 'mcq' && (
            <div>
              <p className="text-xl font-medium">{current.prompt}</p>
              <div className="grid gap-2 mt-6">
                {current.choices?.map((choice) => (
                  <Button key={choice} variant="outline" onClick={() => answerMcq(choice)}>
                    {choice}
                  </Button>
                ))}
              </div>
              {feedback && <p className="mt-4 text-sm">{feedback}</p>}
            </div>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Deck</CardTitle>
        </CardHeader>
        <CardContent className="text-sm space-y-2">
          <p>Cards: {items.length}</p>
          <p>Due now: {dueCount}</p>
          <p>
            Retention (mature cards):{' '}
            {retention === null ? 'not enough reviews yet' : `${Math.round(retention * 100)}%`}
          </p>
          <p className="text-muted-foreground">
            Scheduling uses SM-2: intervals grow with successful recalls and reset
            after a lapse.
          </p>
        </CardContent>
      </Card>
    </div>
  )
}

/* ------------------------------- Cloze -------------------------------- */

function ClozeTab() {
  const [material, setMaterial] = useState(SAMPLE_MATERIAL)
  const [result, setResult] = useState<ClozeResult | null>(null)
  const [chosen, setChosen] = useState<Record<string, number>>({})

  const generate = () => {
    setResult(
      generateClozeQuestions([{ id: 'my-notes', title: 'My notes', text: material }], {
        seed: 7,
      })
    )
    setChosen({})
  }

  const filtered = result
    ? result.stats.badSentenceLength +
      result.stats.termRepeatedInSentence +
      result.stats.duplicatePrompt +
      result.stats.insufficientDistractors +
      result.stats.perTermCap
    : 0

  return (
    <div className="grid gap-6 mt-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Cloze questions from your notes</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground mb-3">
            Paste study notes below. The generator discovers the key terms
            (defined, emphasised, or repeated phrases), blanks them out of
            their own sentences, and builds distractors from the same
            document&apos;s other key terms. Sentences that would leak the
            answer, repeat a question, or lack plausible distractors are
            filtered out — the counts below say how many and why.
          </p>
          <textarea
            className="w-full min-h-40 rounded-md border bg-background p-3 text-sm"
            value={material}
            onChange={(e) => setMaterial(e.target.value)}
            aria-label="Notes for cloze generation"
          />
          <div className="flex gap-2 mt-4 items-center">
            <Button onClick={generate}>Generate questions</Button>
            {result && (
              <p className="text-sm text-muted-foreground">
                {result.questions.length} questions from {result.keyTerms.length} key
                terms · {filtered} candidates filtered by the quality rules
              </p>
            )}
          </div>
        </CardContent>
      </Card>

      {result && result.questions.length === 0 && (
        <Card>
          <CardContent className="pt-6 text-sm text-muted-foreground">
            No questions survived the quality filters for this text. Notes
            generate more questions when they define terms explicitly
            (&quot;X is the process that…&quot;), emphasise them with **bold**,
            or repeat key phrases across several sentences.
          </CardContent>
        </Card>
      )}

      {result?.questions.map((q) => {
        const picked = chosen[q.id]
        return (
          <Card key={q.id}>
            <CardHeader>
              <CardTitle className="text-base font-medium">{q.prompt}</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid gap-2 sm:grid-cols-2">
                {q.choices.map((choice, i) => (
                  <Button
                    key={choice}
                    variant={picked === i ? (i === q.answerIndex ? 'default' : 'destructive') : 'outline'}
                    onClick={() => setChosen((prev) => ({ ...prev, [q.id]: i }))}
                  >
                    {choice}
                  </Button>
                ))}
              </div>
              {picked !== undefined && (
                <p className="mt-4 text-sm">
                  {picked === q.answerIndex
                    ? 'Correct.'
                    : `Not quite — the answer is ${q.answer}.`}{' '}
                  <span className="text-muted-foreground">Source: “{q.source}”</span>
                </p>
              )}
            </CardContent>
          </Card>
        )
      })}
    </div>
  )
}

/* -------------------------------- Ask --------------------------------- */

function AskTab() {
  const [material, setMaterial] = useState(SAMPLE_MATERIAL)
  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState<GroundedAnswer | null>(null)

  const ask = () => {
    if (!question.trim()) return
    const index = new SearchIndex([{ docId: 'my-material', text: material }])
    setAnswer(answerWithCitations(index, question))
  }

  return (
    <div className="grid gap-6 mt-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Ask your study material</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground mb-3">
            Answers are composed offline by retrieving and quoting passages from the
            material below — every claim carries a citation, and if the material
            does not cover the question, the tutor says so instead of guessing.
          </p>
          <textarea
            className="w-full min-h-40 rounded-md border bg-background p-3 text-sm"
            value={material}
            onChange={(e) => setMaterial(e.target.value)}
            aria-label="Study material"
          />
          <div className="flex gap-2 mt-4">
            <Input
              placeholder="e.g. Which pigment absorbs light in chloroplasts?"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && ask()}
            />
            <Button onClick={ask}>Ask</Button>
          </div>
          {answer && (
            <div className="mt-6 rounded-md border p-4">
              <pre className="whitespace-pre-wrap text-sm font-sans">{answer.answerText}</pre>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

/* ------------------------------ Mastery ------------------------------- */

function MasteryTab({
  lab,
  setLab,
}: {
  lab: StudyLabState
  setLab: React.Dispatch<React.SetStateAction<StudyLabState>>
}) {
  const [activeConcept, setActiveConcept] = useState<string | null>(null)
  const [questionIndex, setQuestionIndex] = useState(0)
  const [feedback, setFeedback] = useState<string | null>(null)

  const recommendations = recommendNext(graph, lab.mastery, { limit: 3 })
  const blocked = blockedConcepts(graph, lab.mastery)
  const conceptId = activeConcept ?? recommendations[0]?.conceptId ?? null
  const questions = conceptId ? questionsFor(conceptId) : []
  const question = questions[questionIndex % Math.max(1, questions.length)]

  const answer = (choiceIndex: number) => {
    if (!conceptId || !question) return
    const correct = choiceIndex === question.answerIndex
    const errorTag = question.errorTags[choiceIndex]
    setLab((prev) => ({
      ...prev,
      mastery: {
        ...prev.mastery,
        [conceptId]: updateBkt(prev.mastery[conceptId] ?? createBktState(), correct),
      },
      records: [
        ...prev.records,
        {
          itemId: `${conceptId}-check-${questionIndex}`,
          concept: conceptId,
          correct,
          chosenAnswer: question.choices[choiceIndex],
          correctAnswer: question.choices[question.answerIndex],
          errorTag: errorTag ?? undefined,
          timestamp: Date.now(),
        },
      ],
    }))
    setFeedback(
      correct
        ? 'Correct — mastery estimate updated.'
        : `The correct answer is "${question.choices[question.answerIndex]}".`
    )
    window.setTimeout(() => {
      setFeedback(null)
      setQuestionIndex((i) => i + 1)
    }, 1200)
  }

  return (
    <div className="grid gap-6 md:grid-cols-3 mt-4">
      <Card className="md:col-span-2">
        <CardHeader>
          <CardTitle className="text-lg">Concept check</CardTitle>
        </CardHeader>
        <CardContent>
          {conceptId && question ? (
            <div>
              <p className="text-sm text-muted-foreground">
                {graph.getConcept(conceptId).title} · mastery estimate{' '}
                {Math.round((lab.mastery[conceptId]?.pLearned ?? 0) * 100)}% · chance
                your next answer is correct:{' '}
                {Math.round(
                  predictCorrect(lab.mastery[conceptId] ?? createBktState()) * 100
                )}
                % raw,{' '}
                {Math.round(
                  applyPlatt(
                    calibration.model,
                    predictCorrect(lab.mastery[conceptId] ?? createBktState())
                  ) * 100
                )}
                % calibrated
              </p>
              <p className="text-xl font-medium mt-2">{question.question}</p>
              <div className="grid gap-2 mt-6">
                {question.choices.map((choice, i) => (
                  <Button key={choice} variant="outline" onClick={() => answer(i)}>
                    {choice}
                  </Button>
                ))}
              </div>
              {feedback && <p className="mt-4 text-sm">{feedback}</p>}
            </div>
          ) : (
            <p className="text-muted-foreground">
              Every concept in the sample curriculum is mastered. Reset progress from
              the Plan tab to run it again.
            </p>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Curriculum</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {graph.conceptIds().map((id) => {
            const p = lab.mastery[id]?.pLearned ?? 0
            const locked = blocked.some((b) => b.conceptId === id)
            return (
              <div key={id}>
                <div className="flex justify-between text-sm">
                  <button
                    className="font-medium hover:underline disabled:no-underline"
                    disabled={locked || isConceptMastered(lab.mastery, id)}
                    onClick={() => {
                      setActiveConcept(id)
                      setQuestionIndex(0)
                    }}
                  >
                    {graph.getConcept(id).title}
                  </button>
                  <span className="text-muted-foreground">
                    {isConceptMastered(lab.mastery, id)
                      ? 'mastered'
                      : locked
                        ? 'locked'
                        : `${Math.round(p * 100)}%`}
                  </span>
                </div>
                <Progress value={p * 100} className="h-2 mt-1" />
              </div>
            )
          })}
          <p className="text-xs text-muted-foreground">
            Locked concepts unlock when their prerequisites reach 95% estimated
            mastery (Bayesian Knowledge Tracing).
          </p>
          <p className="text-xs text-muted-foreground">
            Probabilities are Platt-calibrated: on a held-out synthetic response
            set, expected calibration error drops from{' '}
            {Math.round(calibration.eceBefore * 1000) / 10}% to{' '}
            {Math.round(calibration.eceAfter * 1000) / 10}% after scaling. The
            concept check shows raw and calibrated next-answer probabilities side
            by side.
          </p>
        </CardContent>
      </Card>
    </div>
  )
}

/* ------------------------------ Transfer ------------------------------ */

function TransferCard({ lab }: { lab: StudyLabState }) {
  const now = Date.now()
  const evidence: DeckConceptEvidence[] = []

  // Deck 1 is real: this lab's own concept-check history, per concept.
  for (const id of graph.conceptIds()) {
    const records = lab.records.filter((r) => r.concept === id)
    if (records.length === 0) continue
    evidence.push({
      deckId: 'study-lab',
      deckTitle: 'Study Lab checks',
      concept: graph.getConcept(id).title,
      attempts: records.length,
      correct: records.filter((r) => r.correct).length,
      lastSeenAt: Math.max(...records.map((r) => r.timestamp)),
      pLearned: lab.mastery[id]?.pLearned,
    })
  }
  // Deck 2 is labelled sample data: a second course whose decks share two
  // concepts with this curriculum, so the aggregation has something to
  // aggregate even before the learner has answered a single check.
  evidence.push(
    {
      deckId: 'honors-bio',
      deckTitle: 'Honors Biology (sample)',
      concept: 'Photosynthesis',
      attempts: 6,
      correct: 5,
      lastSeenAt: now - 30 * DAY_MS,
      pLearned: 0.77,
    },
    {
      deckId: 'honors-bio',
      deckTitle: 'Honors Biology (sample)',
      concept: 'Cellular Respiration',
      attempts: 8,
      correct: 6,
      lastSeenAt: now - 26 * DAY_MS,
    },
    {
      deckId: 'honors-bio',
      deckTitle: 'Honors Biology (sample)',
      concept: 'Enzyme Kinetics',
      attempts: 5,
      correct: 3,
      lastSeenAt: now - 2 * DAY_MS,
    }
  )

  const report = buildTransferReport(evidence, { now })

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">Cross-deck transfer report</CardTitle>
      </CardHeader>
      <CardContent className="text-sm space-y-4">
        <p className="text-muted-foreground">
          Concepts that appear in more than one deck or course get one pooled
          mastery view here, and any deck whose practice has gone stale (14+
          days) is flagged — that is where transfer quietly fades. Your Study
          Lab checks above feed the first deck live; the second deck is
          labelled sample data from another course.
        </p>
        {report.map((view) => (
          <div key={view.key} className="border rounded-md p-3 space-y-2">
            <div className="flex justify-between">
              <p className="font-medium">{view.concept}</p>
              <span className="text-muted-foreground">
                pooled mastery {Math.round(view.masteryEstimate * 100)}% ·{' '}
                {view.status === 'stale-risk' ? 'stale risk' : view.status}
              </span>
            </div>
            <div className="space-y-1">
              {view.decks.map((deck) => (
                <div key={deck.deckId} className="flex justify-between text-muted-foreground">
                  <span>{deck.deckTitle}</span>
                  <span>
                    {deck.correct}/{deck.attempts} correct · last practised{' '}
                    {deck.daysSinceSeen === 0 ? 'today' : `${deck.daysSinceSeen}d ago`}
                    {deck.stale ? ' · stale' : ''}
                  </span>
                </div>
              ))}
            </div>
            <p className="text-muted-foreground">{view.summary}</p>
          </div>
        ))}
      </CardContent>
    </Card>
  )
}

/* ----------------------------- Optimizer ------------------------------ */

function OptimizerCard({ lab }: { lab: StudyLabState }) {
  const [budget, setBudget] = useState(120)
  const [weights, setWeights] = useState<Record<string, number>>({})

  const conceptIds = graph.conceptIds()
  const effectiveWeights: Record<string, number> = {}
  const titles: Record<string, string> = {}
  for (const id of conceptIds) {
    effectiveWeights[id] = weights[id] ?? 1
    titles[id] = graph.getConcept(id).title
  }
  const topics = topicsFromMastery(lab.mastery, effectiveWeights, titles)
  const plan = optimizeStudyPlan(topics, Number.isFinite(budget) ? Math.max(0, budget) : 0)

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">Exam-weighted plan optimizer</CardTitle>
      </CardHeader>
      <CardContent className="text-sm space-y-4">
        <p className="text-muted-foreground">
          Given a time budget, minutes are allocated greedily to whichever
          topic currently offers the highest exam-weight × expected mastery
          gain (mastery gains diminish as a topic approaches 100%, so weak
          heavy topics are funded first and funding tapers as they improve).
          Set each topic&apos;s exam weight and the total budget:
        </p>
        <div className="flex flex-wrap gap-4 items-end">
          <label className="space-y-1">
            <span className="block text-xs text-muted-foreground">Total budget (minutes)</span>
            <Input
              type="number"
              min={0}
              className="w-32"
              value={budget}
              onChange={(e) => setBudget(Number(e.target.value))}
            />
          </label>
          {conceptIds.map((id) => (
            <label key={id} className="space-y-1">
              <span className="block text-xs text-muted-foreground">
                {titles[id]} weight
              </span>
              <Input
                type="number"
                min={0}
                className="w-20"
                value={effectiveWeights[id]}
                onChange={(e) =>
                  setWeights((prev) => ({ ...prev, [id]: Math.max(0, Number(e.target.value) || 0) }))
                }
              />
            </label>
          ))}
        </div>
        {plan.allocations.length === 0 ? (
          <p className="text-muted-foreground">{plan.rationale[0]}</p>
        ) : (
          <div className="space-y-3">
            {plan.allocations.map((a) => (
              <div key={a.concept} className="border rounded-md p-3">
                <p className="font-medium">
                  {a.title ?? a.concept} · {a.minutes} min · sessions of{' '}
                  {a.sessions.join(' + ')} min · expected mastery gain +
                  {Math.round(a.expectedMasteryGain * 100)}%
                </p>
                <p className="text-muted-foreground mt-1">{a.rationale}</p>
              </div>
            ))}
            <ul className="list-disc ml-5 text-muted-foreground space-y-1">
              {plan.rationale.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

/* -------------------------------- Plan -------------------------------- */

function PlanTab({
  lab,
  cardEntries,
}: {
  lab: StudyLabState
  cardEntries: { id: string; state: ReturnType<typeof createCard> }[]
}) {
  const topics = topicAccuracy(lab.records)
  const clusters = misconceptionClusters(lab.records)
  const plan = generateStudyPlan({
    records: lab.records,
    graph,
    mastery: lab.mastery,
    cards: cardEntries,
    now: Date.now(),
    days: 5,
    minutesPerDay: 45,
  })

  return (
    <div className="grid gap-6 mt-4">
      <OptimizerCard lab={lab} />
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Your study plan</CardTitle>
        </CardHeader>
        <CardContent>
          {plan.every((d) => d.tasks.length === 0) ? (
            <p className="text-muted-foreground">
              Answer some concept checks and review some flashcards first — the plan
              is generated from your actual responses.
            </p>
          ) : (
            <div className="space-y-4">
              {plan
                .filter((d) => d.tasks.length > 0)
                .map((day) => (
                  <div key={day.dayIndex}>
                    <p className="font-medium text-sm">
                      Day {day.dayIndex + 1} · {day.totalMinutes} min
                    </p>
                    <ul className="list-disc ml-5 text-sm space-y-1 mt-1">
                      {day.tasks.map((task) => (
                        <li key={`${task.kind}-${task.title}`}>
                          <span className="font-medium">{task.title}</span> ({task.minutes}{' '}
                          min)
                          <span className="block text-muted-foreground">{task.reason}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Topic accuracy</CardTitle>
          </CardHeader>
          <CardContent className="text-sm">
            {topics.length === 0 && (
              <p className="text-muted-foreground">No responses recorded yet.</p>
            )}
            {topics.map((topic) => (
              <div key={topic.concept} className="flex justify-between py-1">
                <span>{topic.concept}</span>
                <span className="text-muted-foreground">
                  {topic.correct}/{topic.attempts} · {Math.round(topic.accuracy * 100)}%
                </span>
              </div>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Recurring errors</CardTitle>
          </CardHeader>
          <CardContent className="text-sm space-y-3">
            {clusters.length === 0 && (
              <p className="text-muted-foreground">
                No repeated error pattern yet — clusters appear once the same kind of
                mistake shows up twice.
              </p>
            )}
            {clusters.map((cluster) => (
              <div key={cluster.id}>
                <p className="font-medium">
                  {cluster.concept}: {cluster.pattern}
                  {cluster.detail ? ` (${cluster.detail})` : ''} · {cluster.count} times
                </p>
                <p className="text-muted-foreground">{cluster.remediation}</p>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}

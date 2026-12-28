import { NextResponse } from 'next/server'
import { enforceRateLimit, aiRateLimit } from '@/lib/rate-limit'
import {
  SearchIndex,
  answerWithCitations,
  generateQuiz,
  createCard,
  reviewCard,
  summarizeDeck,
  buildReviewQueue,
  createBktState,
  updateBkt,
  predictCorrect,
  sampleGraph,
  recommendNext,
  buildLearningPath,
  masteryReport,
  topicAccuracy,
  misconceptionClusters,
  generateStudyPlan,
  SAMPLE_MATERIAL,
  type CardState,
  type Grade,
  type BktState,
  type ResponseRecord,
} from '@/lib/learning'

/**
 * Learning-engine API.
 *
 * A stateless compute endpoint over `lib/learning`: the caller owns the
 * learner state (cards, mastery, records) and posts it with each call;
 * the server owns the algorithms. That split keeps this route free of
 * per-user database state while making every engine feature available to
 * clients that cannot run the TypeScript library directly (including the
 * static demo).
 *
 * Actions (POST JSON `{ action, ... }`):
 *   answer     { question, documents?: [{docId, text}], topK? }
 *              -> citation-grounded answer over the posted documents
 *                 (falls back to the labelled sample material)
 *   quiz       { text?, seed? } -> generated flashcards/cloze/MCQ items
 *   review     { card?: CardState|null, grade } -> next card state
 *   deck       { cards: [{id, state}], log } -> deck statistics + queue
 *   bkt        { state?: BktState|null, correct } -> updated BKT state
 *   recommend  { mastery } -> recommendations + path + mastery report
 *                 over the sample curriculum graph
 *   plan       { records, cards?, mastery?, days?, minutesPerDay? }
 *              -> topic stats, misconception clusters, study plan
 *
 * Errors are 400 with `{ error }` — never a stack trace.
 */

export const dynamic = 'force-dynamic'

interface LearningRequest {
  action?: string
  [key: string]: unknown
}

function badRequest(message: string) {
  return NextResponse.json({ error: message }, { status: 400 })
}

export async function POST(request: Request) {
  const limited = await enforceRateLimit(aiRateLimit, request)
  if (limited) return limited

  let body: LearningRequest
  try {
    body = (await request.json()) as LearningRequest
  } catch {
    return badRequest('Request body must be JSON.')
  }

  try {
    switch (body.action) {
      case 'answer': {
        const question = String(body.question || '').trim()
        if (!question) return badRequest('`question` is required.')
        const documents =
          (body.documents as { docId: string; text: string }[] | undefined) ??
          [{ docId: 'sample-biology-notes', text: SAMPLE_MATERIAL }]
        const index = new SearchIndex(documents)
        const answer = answerWithCitations(index, question, {
          topK: typeof body.topK === 'number' ? body.topK : 3,
        })
        return NextResponse.json({ answer })
      }

      case 'quiz': {
        const text = typeof body.text === 'string' && body.text.trim() ? body.text : SAMPLE_MATERIAL
        const items = generateQuiz(text, {
          seed: typeof body.seed === 'number' ? body.seed : 1,
        })
        return NextResponse.json({ items })
      }

      case 'review': {
        const grade = body.grade as Grade
        if (!Number.isInteger(grade) || grade < 0 || grade > 5) {
          return badRequest('`grade` must be an integer in [0, 5].')
        }
        const now = Date.now()
        const card = (body.card as CardState | null) ?? createCard(now)
        return NextResponse.json({ card: reviewCard(card, grade, now) })
      }

      case 'deck': {
        const cards = (body.cards as { id: string; state: CardState }[]) ?? []
        const log = (body.log as Parameters<typeof summarizeDeck>[1]) ?? []
        const now = Date.now()
        return NextResponse.json({
          stats: summarizeDeck(
            cards.map((c) => c.state),
            log,
            now
          ),
          queue: buildReviewQueue(cards, now, { maxNewCards: 20, horizonDays: 1 }),
        })
      }

      case 'bkt': {
        if (typeof body.correct !== 'boolean') return badRequest('`correct` must be a boolean.')
        const state = (body.state as BktState | null) ?? createBktState()
        const next = updateBkt(state, body.correct)
        return NextResponse.json({ state: next, predictedCorrect: predictCorrect(next) })
      }

      case 'recommend': {
        const mastery = (body.mastery as Record<string, BktState>) ?? {}
        const graph = sampleGraph()
        return NextResponse.json({
          recommendations: recommendNext(graph, mastery, { limit: 3 }),
          path: buildLearningPath(graph, mastery),
          report: masteryReport(graph, mastery),
        })
      }

      case 'plan': {
        const records = (body.records as ResponseRecord[]) ?? []
        const graph = sampleGraph()
        const mastery = (body.mastery as Record<string, BktState>) ?? {}
        const cards = (body.cards as { id: string; state: CardState }[]) ?? []
        return NextResponse.json({
          topics: topicAccuracy(records),
          misconceptions: misconceptionClusters(records),
          plan: generateStudyPlan({
            records,
            graph,
            mastery,
            cards,
            now: Date.now(),
            days: typeof body.days === 'number' ? body.days : 5,
            minutesPerDay: typeof body.minutesPerDay === 'number' ? body.minutesPerDay : 45,
          }),
        })
      }

      default:
        return badRequest(`Unknown action: ${String(body.action)}`)
    }
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Learning engine error.' },
      { status: 400 }
    )
  }
}

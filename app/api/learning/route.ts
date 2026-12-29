import { NextResponse } from 'next/server'
import { enforceRateLimit, learningRateLimit } from '@/lib/rate-limit'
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
  isCardState,
  isBktState,
  isMasteryMap,
  isCardList,
  isReviewLogList,
  isResponseRecordList,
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
 *
 * Validation: the engine functions trust their inputs (they are a
 * library), so this boundary checks the shapes it casts with the
 * shared guards in `lib/learning/payload` — card and BKT states must
 * satisfy the engine's own invariants (status a real CardStatus, ease
 * and interval inside the ranges reviewCard can produce, counters
 * non-negative integers that do not invert), the deck's review log is
 * validated entry by entry, `documents` must be an array of
 * {docId, text} within size bounds, and the plan horizon is clamped
 * (an unbounded `days` used to size an array allocation directly from
 * the request body). Malformed payloads get a 400 with a specific
 * message rather than a NaN-filled 200. Rate limiting uses the
 * dedicated learning bucket, not the paid-AI bucket.
 */

export const dynamic = 'force-dynamic'

interface LearningRequest {
  action?: string
  [key: string]: unknown
}

function badRequest(message: string) {
  return NextResponse.json({ error: message }, { status: 400 })
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

/** Clamp a numeric option into [min, max]; non-numbers get the fallback. */
function clampedOption(value: unknown, fallback: number, min: number, max: number): number {
  if (!isFiniteNumber(value)) return fallback
  return Math.min(max, Math.max(min, Math.floor(value)))
}

const MAX_DOCUMENTS = 50
const MAX_DOCUMENT_CHARS = 200_000
const MAX_QUESTION_CHARS = 2_000

export async function POST(request: Request) {
  const limited = await enforceRateLimit(learningRateLimit, request)
  if (limited) return limited

  let body: LearningRequest
  try {
    body = (await request.json()) as LearningRequest
  } catch {
    return badRequest('Request body must be JSON.')
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return badRequest('Request body must be a JSON object.')
  }

  try {
    switch (body.action) {
      case 'answer': {
        const question = String(body.question || '').trim()
        if (!question) return badRequest('`question` is required.')
        if (question.length > MAX_QUESTION_CHARS) {
          return badRequest(`\`question\` must be at most ${MAX_QUESTION_CHARS} characters.`)
        }
        let documents: { docId: string; text: string }[]
        if (body.documents === undefined) {
          documents = [{ docId: 'sample-biology-notes', text: SAMPLE_MATERIAL }]
        } else {
          if (
            !Array.isArray(body.documents) ||
            body.documents.length > MAX_DOCUMENTS ||
            !body.documents.every(
              (d) =>
                typeof d === 'object' &&
                d !== null &&
                typeof (d as { docId?: unknown }).docId === 'string' &&
                typeof (d as { text?: unknown }).text === 'string' &&
                ((d as { text: string }).text.length ?? 0) <= MAX_DOCUMENT_CHARS
            )
          ) {
            return badRequest(
              `\`documents\` must be an array of at most ${MAX_DOCUMENTS} {docId, text} items, each text at most ${MAX_DOCUMENT_CHARS} characters.`
            )
          }
          documents = body.documents as { docId: string; text: string }[]
        }
        const index = new SearchIndex(documents)
        const answer = answerWithCitations(index, question, {
          topK: clampedOption(body.topK, 3, 1, 10),
        })
        return NextResponse.json({ answer })
      }

      case 'quiz': {
        if (body.text !== undefined && typeof body.text !== 'string') {
          return badRequest('`text` must be a string.')
        }
        if (
          typeof body.text === 'string' &&
          body.text.length > MAX_DOCUMENT_CHARS
        ) {
          return badRequest(`\`text\` must be at most ${MAX_DOCUMENT_CHARS} characters.`)
        }
        if (body.seed !== undefined && !isFiniteNumber(body.seed)) {
          return badRequest('`seed` must be a finite number.')
        }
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
        if (body.card !== undefined && body.card !== null && !isCardState(body.card)) {
          return badRequest('`card` must be a valid card state (finite numeric fields).')
        }
        const card = (body.card as CardState | null) ?? createCard(now)
        return NextResponse.json({ card: reviewCard(card, grade, now) })
      }

      case 'deck': {
        if (body.cards !== undefined && !isCardList(body.cards)) {
          return badRequest('`cards` must be an array of {id, state} with valid card states.')
        }
        if (body.log !== undefined && !isReviewLogList(body.log)) {
          return badRequest(
            '`log` must be an array of review log entries (cardId, integer grade in [0, 5], reviewedAt, intervalBeforeDays, valid statusBefore).'
          )
        }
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
        if (body.state !== undefined && body.state !== null && !isBktState(body.state)) {
          return badRequest('`state` must be a valid BKT state (pLearned in [0, 1]).')
        }
        const state = (body.state as BktState | null) ?? createBktState()
        const next = updateBkt(state, body.correct)
        return NextResponse.json({ state: next, predictedCorrect: predictCorrect(next) })
      }

      case 'recommend': {
        if (body.mastery !== undefined && !isMasteryMap(body.mastery)) {
          return badRequest('`mastery` must map concept ids to valid BKT states.')
        }
        const mastery = (body.mastery as Record<string, BktState>) ?? {}
        const graph = sampleGraph()
        return NextResponse.json({
          recommendations: recommendNext(graph, mastery, { limit: 3 }),
          path: buildLearningPath(graph, mastery),
          report: masteryReport(graph, mastery),
        })
      }

      case 'plan': {
        if (body.records !== undefined && !isResponseRecordList(body.records)) {
          return badRequest('`records` must be an array of {concept, correct, timestamp} items.')
        }
        if (body.mastery !== undefined && !isMasteryMap(body.mastery)) {
          return badRequest('`mastery` must map concept ids to valid BKT states.')
        }
        if (body.cards !== undefined && !isCardList(body.cards)) {
          return badRequest('`cards` must be an array of {id, state} with valid card states.')
        }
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
            // Clamped: `days` sizes the plan array, so it must never be
            // taken raw from the request body.
            days: clampedOption(body.days, 5, 1, 14),
            minutesPerDay: clampedOption(body.minutesPerDay, 45, 5, 480),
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

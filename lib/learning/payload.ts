/**
 * Boundary validation for learning-engine payloads.
 *
 * Learner state enters the engine from outside — the learning API's
 * request bodies and the Study Lab's persisted localStorage JSON —
 * and the engine functions trust their inputs (they are a library).
 * These guards are the shared boundary check both entry points use,
 * so a state that one accepts is a state the other accepts.
 *
 * The checks enforce the engine's own invariants, not just finiteness:
 *
 *  - a card's `status` must be one of the four CardStatus values. An
 *    arbitrary string used to flow into `summarizeDeck`, where
 *    `byStatus[status] += 1` on an unknown key produced NaN (which
 *    JSON then serialised as `null`), and the key `__proto__` was
 *    silently swallowed by the prototype chain;
 *  - ease factor and interval must sit inside the ranges `reviewCard`
 *    itself can produce ([MIN_EASE, MAX_EASE], [0, MAX_INTERVAL_DAYS])
 *    — an ease of 100 or a negative interval is not a state the engine
 *    could ever have written;
 *  - review counters must be non-negative integers with
 *    correctReviews <= totalReviews, and BKT counters likewise with
 *    correctCount <= opportunities — fractional or inverted counters
 *    are corruption, not data;
 *  - review-log entries are validated field by field (grade an
 *    integer in [0, 5], statusBefore a real status): the deck action
 *    used to cast the posted log unchecked, so a grade of 99 counted
 *    as "remembered" in retention statistics.
 */

import {
  CardState,
  CardStatus,
  ReviewLogEntry,
  MIN_EASE,
  MAX_EASE,
  MAX_INTERVAL_DAYS,
} from './srs'
import { BktState } from './bkt'
import { ResponseRecord } from './analytics'

export const CARD_STATUSES: readonly CardStatus[] = [
  'new',
  'learning',
  'review',
  'relearning',
]

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isNonNegativeInteger(value: unknown): value is number {
  return isFiniteNumber(value) && Number.isInteger(value) && value >= 0
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function isCardStatus(value: unknown): value is CardStatus {
  return (
    typeof value === 'string' &&
    (CARD_STATUSES as readonly string[]).includes(value)
  )
}

export function isCardState(value: unknown): value is CardState {
  if (!isPlainObject(value)) return false
  return (
    isFiniteNumber(value.easeFactor) &&
    value.easeFactor >= MIN_EASE &&
    value.easeFactor <= MAX_EASE &&
    isFiniteNumber(value.intervalDays) &&
    value.intervalDays >= 0 &&
    value.intervalDays <= MAX_INTERVAL_DAYS &&
    isNonNegativeInteger(value.repetitions) &&
    isNonNegativeInteger(value.lapses) &&
    isNonNegativeInteger(value.totalReviews) &&
    isNonNegativeInteger(value.correctReviews) &&
    value.correctReviews <= value.totalReviews &&
    isFiniteNumber(value.createdAt) &&
    value.createdAt >= 0 &&
    isFiniteNumber(value.dueAt) &&
    value.dueAt >= 0 &&
    (value.lastReviewedAt === null ||
      (isFiniteNumber(value.lastReviewedAt) && value.lastReviewedAt >= 0)) &&
    isCardStatus(value.status)
  )
}

export function isBktState(value: unknown): value is BktState {
  if (!isPlainObject(value)) return false
  return (
    isFiniteNumber(value.pLearned) &&
    value.pLearned >= 0 &&
    value.pLearned <= 1 &&
    isNonNegativeInteger(value.opportunities) &&
    isNonNegativeInteger(value.correctCount) &&
    value.correctCount <= value.opportunities
  )
}

export function isMasteryMap(
  value: unknown
): value is Record<string, BktState> {
  if (!isPlainObject(value)) return false
  return Object.values(value).every(
    (v) => v === null || v === undefined || isBktState(v)
  )
}

export function isCardList(
  value: unknown
): value is { id: string; state: CardState }[] {
  return (
    Array.isArray(value) &&
    value.every(
      (entry) =>
        isPlainObject(entry) &&
        typeof entry.id === 'string' &&
        entry.id.length > 0 &&
        isCardState(entry.state)
    )
  )
}

export function isReviewLogEntry(value: unknown): value is ReviewLogEntry {
  if (!isPlainObject(value)) return false
  return (
    typeof value.cardId === 'string' &&
    value.cardId.length > 0 &&
    isFiniteNumber(value.grade) &&
    Number.isInteger(value.grade) &&
    value.grade >= 0 &&
    value.grade <= 5 &&
    isFiniteNumber(value.reviewedAt) &&
    value.reviewedAt >= 0 &&
    isFiniteNumber(value.intervalBeforeDays) &&
    value.intervalBeforeDays >= 0 &&
    isCardStatus(value.statusBefore)
  )
}

export function isReviewLogList(value: unknown): value is ReviewLogEntry[] {
  return Array.isArray(value) && value.every(isReviewLogEntry)
}

export function isResponseRecord(value: unknown): value is ResponseRecord {
  if (!isPlainObject(value)) return false
  return (
    typeof value.concept === 'string' &&
    typeof value.correct === 'boolean' &&
    isFiniteNumber(value.timestamp) &&
    value.timestamp >= 0
  )
}

export function isResponseRecordList(
  value: unknown
): value is ResponseRecord[] {
  return Array.isArray(value) && value.every(isResponseRecord)
}

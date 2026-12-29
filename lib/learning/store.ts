/**
 * Browser persistence for Study Lab state.
 *
 * The Study Lab keeps its learning state (SRS cards, review log, BKT
 * mastery, response records) in `localStorage` on the learner's device.
 * That is a deliberate scope decision, and the UI labels it as such:
 * state is per-browser and is not synced to an account. The storage
 * format is versioned (`scholarbot.studyLab.v1`) so a future server-side
 * store can migrate it rather than collide with it.
 *
 * All functions are safe to call during server rendering: reads return
 * the empty state and writes are no-ops when `window` is unavailable.
 *
 * Loading sanitises: persisted JSON is outside the app's control (an
 * older app version, a hand-edited or corrupted storage entry, another
 * tool writing the same origin's storage), so every card, mastery
 * state, log entry and record is checked with the same payload guards
 * the API boundary uses (`payload.ts`) and invalid entries are dropped
 * individually. The previous loader only checked that the top level
 * parsed — a `cards` value of `42`, or one card with a bogus status,
 * flowed straight into the engine and surfaced as NaN statistics or a
 * thrown BKT error on the Study Lab page.
 */

import { CardState, ReviewLogEntry } from './srs'
import { BktState } from './bkt'
import { ResponseRecord } from './analytics'
import {
  isCardState,
  isBktState,
  isReviewLogEntry,
  isResponseRecord,
} from './payload'

export interface StudyLabState {
  cards: Record<string, CardState>
  log: ReviewLogEntry[]
  mastery: Record<string, BktState>
  records: ResponseRecord[]
}

export const STORAGE_KEY = 'scholarbot.studyLab.v1'

export function emptyStudyLabState(): StudyLabState {
  return { cards: {}, log: [], mastery: {}, records: [] }
}

function isBrowser(): boolean {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined'
}

function sanitizedRecord<T>(
  value: unknown,
  isValid: (entry: unknown) => entry is T
): Record<string, T> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return {}
  }
  const out: Record<string, T> = {}
  for (const [key, entry] of Object.entries(value)) {
    if (isValid(entry)) out[key] = entry
  }
  return out
}

function sanitizedList<T>(
  value: unknown,
  isValid: (entry: unknown) => entry is T
): T[] {
  if (!Array.isArray(value)) return []
  return value.filter(isValid)
}

/**
 * Parse and sanitise a persisted Study Lab state. Pure (no `window`),
 * so it is directly testable; anything unparseable yields the empty
 * state, and invalid entries inside an otherwise valid state are
 * dropped one by one rather than discarding the learner's whole
 * history over a single corrupt card.
 */
export function parseStudyLabState(raw: string | null): StudyLabState {
  if (!raw) return emptyStudyLabState()
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return emptyStudyLabState()
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return emptyStudyLabState()
  }
  const state = parsed as Partial<StudyLabState>
  return {
    cards: sanitizedRecord(state.cards, isCardState),
    log: sanitizedList(state.log, isReviewLogEntry),
    mastery: sanitizedRecord(state.mastery, isBktState),
    records: sanitizedList(state.records, isResponseRecord),
  }
}

export function loadStudyLabState(): StudyLabState {
  if (!isBrowser()) return emptyStudyLabState()
  try {
    return parseStudyLabState(window.localStorage.getItem(STORAGE_KEY))
  } catch {
    return emptyStudyLabState()
  }
}

export function saveStudyLabState(state: StudyLabState): void {
  if (!isBrowser()) return
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch {
    // Storage full or blocked: the lab keeps working in-memory for the
    // session; failing silently here would be worse than losing history,
    // so callers surface persistence state via `storageAvailable()`.
  }
}

export function clearStudyLabState(): void {
  if (!isBrowser()) return
  window.localStorage.removeItem(STORAGE_KEY)
}

export function storageAvailable(): boolean {
  if (!isBrowser()) return false
  try {
    const probe = '__scholarbot_probe__'
    window.localStorage.setItem(probe, '1')
    window.localStorage.removeItem(probe)
    return true
  } catch {
    return false
  }
}

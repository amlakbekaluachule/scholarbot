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
 */

import { CardState, ReviewLogEntry } from './srs'
import { BktState } from './bkt'
import { ResponseRecord } from './analytics'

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

export function loadStudyLabState(): StudyLabState {
  if (!isBrowser()) return emptyStudyLabState()
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return emptyStudyLabState()
    const parsed = JSON.parse(raw) as Partial<StudyLabState>
    return {
      cards: parsed.cards ?? {},
      log: Array.isArray(parsed.log) ? parsed.log : [],
      mastery: parsed.mastery ?? {},
      records: Array.isArray(parsed.records) ? parsed.records : [],
    }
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

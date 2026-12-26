import OpenAI from 'openai'

let client: OpenAI | null = null

/**
 * Lazily create the OpenAI client.
 *
 * Constructing `new OpenAI()` at module load throws when OPENAI_API_KEY is
 * unset, which breaks `next build` page-data collection and crashes the
 * route even for requests that would fail auth first. Returning `null`
 * lets callers respond with a clean 503 instead.
 */
export function getOpenAI(): OpenAI | null {
  if (!process.env.OPENAI_API_KEY) {
    return null
  }
  if (!client) {
    client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY })
  }
  return client
}

export const OPENAI_MODEL = process.env.OPENAI_MODEL || 'gpt-3.5-turbo'

export interface ChatHistoryMessage {
  role: 'user' | 'assistant'
  content: string
}

/** Coerce untrusted request history into safe chat messages. */
export function sanitizeHistory(history: unknown): ChatHistoryMessage[] {
  if (!Array.isArray(history)) {
    return []
  }
  return history
    .filter(
      (msg): msg is { role: unknown; content: unknown } =>
        typeof msg === 'object' && msg !== null
    )
    .filter((msg) => typeof msg.content === 'string' && msg.content.length > 0)
    .slice(-10)
    .map((msg) => ({
      role: msg.role === 'user' ? ('user' as const) : ('assistant' as const),
      content: msg.content as string,
    }))
}

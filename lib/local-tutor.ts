import type { ChatHistoryMessage } from './openai'

/**
 * Offline tutor fallback.
 *
 * When OPENAI_API_KEY is unset the AI tutor used to return 503, which made
 * the whole chat flow untestable without a paid external service. This
 * tutor answers from the actual course/lesson content instead: it strips
 * the lesson HTML, ranks its sentences against the student's question, and
 * builds a structured explanation (key points, worked reading of the most
 * relevant passages, and a self-check question). It is deliberately honest
 * about being a local, extractive tutor — it never pretends to be OpenAI —
 * and the real OpenAI path is used automatically when a key is configured.
 */

export interface TutorContext {
  courseTitle?: string
  courseDescription?: string
  lessonTitle?: string
  lessonDescription?: string
  lessonContent?: string
}

const STOPWORDS = new Set(
  (
    'a an the and or but if then else of at by for with about into through ' +
    'after over between out against during without before under around among ' +
    'i you he she it we they me him her us them my your his its our their ' +
    'what why how when where which who whom whose is are was were be been ' +
    'being do does did done have has had having can could should would may ' +
    'might must shall will just please explain tell give show help understand ' +
    'this that these those there here as to from in on not no yes so than too very'
  ).split(' ')
)

export function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+(?=[A-Z0-9])/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 25)
}

function keywords(text: string): string[] {
  return Array.from(
    new Set(
      text
        .toLowerCase()
        .replace(/[^a-z0-9\s-]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length > 2 && !STOPWORDS.has(w))
    )
  )
}

/** Rank lesson sentences by keyword overlap with the question. */
export function relevantPassages(
  question: string,
  content: string,
  limit = 3
): string[] {
  const terms = keywords(question)
  const pool = sentences(stripHtml(content))
  if (pool.length === 0) return []
  if (terms.length === 0) return pool.slice(0, limit)

  const scored = pool.map((sentence, index) => {
    const lower = sentence.toLowerCase()
    let score = 0
    for (const term of terms) {
      if (lower.includes(term)) score += 2
      // light stemming: match singular/plural and -ing/-ed variants
      const stem = term.replace(/(ing|ed|es|s)$/, '')
      if (stem.length > 3 && stem !== term && lower.includes(stem)) score += 1
    }
    return { sentence, score, index }
  })

  const hits = scored
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, limit)
    .sort((a, b) => a.index - b.index)
    .map((s) => s.sentence)

  return hits.length > 0 ? hits : pool.slice(0, limit)
}

/** Safely evaluate a simple arithmetic question, e.g. "what is 12 * (3 + 4)?" */
export function tryArithmetic(message: string): number | null {
  const match = message.match(
    /-?\d+(?:\.\d+)?(?:\s*[-+*/^%]\s*\(?\s*-?\d+(?:\.\d+)?\s*\)?)+/
  )
  if (!match) return null
  const expr = match[0].replace(/\^/g, '**')
  if (!/^[\d\s.+\-*/%()]+$/.test(expr)) return null
  try {
    const value = Function(`"use strict"; return (${expr})`)() as unknown
    return typeof value === 'number' && Number.isFinite(value) ? value : null
  } catch {
    return null
  }
}

function selfCheck(context: TutorContext, passages: string[]): string {
  const topic = context.lessonTitle || context.courseTitle || 'this topic'
  if (passages.length > 0) {
    return `Self-check: in your own words, how would you explain the main idea of "${topic}" to a classmate? If you can do that without looking, you've got it.`
  }
  return `Self-check: what is the one idea from "${topic}" you could teach someone else right now?`
}

export function generateLocalTutorResponse(
  message: string,
  history: ChatHistoryMessage[] = [],
  context: TutorContext = {}
): string {
  const question = message.trim()
  const lower = question.toLowerCase()
  const header =
    '_(Local tutor — offline mode, answering from your course material. ' +
    'Set OPENAI_API_KEY for the full AI tutor.)_\n\n'

  const arithmetic = tryArithmetic(question)
  if (arithmetic !== null && /\d/.test(question)) {
    return (
      header +
      `That works out to **${arithmetic}**.\n\n` +
      'Want me to walk through the steps, or shall we get back to the lesson?'
    )
  }

  if (/^(hi|hello|hey|yo)\b/.test(lower)) {
    const where = context.lessonTitle
      ? ` You're on **${context.lessonTitle}**${context.courseTitle ? ` in ${context.courseTitle}` : ''}.`
      : ''
    return (
      header +
      `Hey!${where} Ask me to explain a concept from the lesson, summarize it, ` +
      'give an example, or quiz you — I answer from the lesson content itself.'
    )
  }

  const content = context.lessonContent || ''
  const wantsSummary = /\b(summar|overview|recap|tl;?dr|key points|main idea)\b/.test(lower)
  const wantsQuiz = /\b(quiz|test me|question me|practice)\b/.test(lower)
  const wantsExample = /\b(example|instance|real[- ]world)\b/.test(lower)

  if (content) {
    const passages = relevantPassages(
      wantsSummary ? `${context.lessonTitle || ''} ${context.lessonDescription || ''}` : question,
      content,
      wantsSummary ? 4 : 3
    )

    if (wantsQuiz && passages.length > 0) {
      const passage = passages[0]
      const terms = keywords(passage).filter((w) => w.length > 4)
      const blanked =
        terms.length > 0
          ? passage.replace(new RegExp(`\\b${terms[0]}\\b`, 'i'), '______')
          : passage
      return (
        header +
        `Quiz time, from **${context.lessonTitle || 'the lesson'}**:\n\n` +
        `> ${blanked}\n\n` +
        'What word fills the blank? Reply with your answer and I\'ll check it against the lesson.'
      )
    }

    // Answering a quiz reply: check it against the lesson text.
    const lastAssistant = [...history].reverse().find((m) => m.role === 'assistant')
    if (lastAssistant?.content.includes('What word fills the blank?')) {
      const answer = keywords(question)[0]
      const correct =
        answer && stripHtml(content).toLowerCase().includes(answer)
      return (
        header +
        (correct
          ? `✅ Correct — "${answer}" is right there in the lesson. Nicely done.`
          : `Not quite — "${question}" doesn't appear in this lesson. Re-read the passage above and try again, or ask me to explain it.`) +
        `\n\n${selfCheck(context, passages)}`
      )
    }

    if (passages.length > 0) {
      const intro = wantsSummary
        ? `Here's the core of **${context.lessonTitle || 'this lesson'}**:`
        : wantsExample
          ? `From **${context.lessonTitle || 'the lesson'}**, the most relevant part is:`
          : `Good question. Here's what **${context.lessonTitle || 'the lesson'}** says about that:`
      const body = passages.map((p) => `> ${p}`).join('\n\n')
      const closing = wantsExample
        ? '\n\nTry applying that to a tiny example of your own — if you write one out, I can check it against the lesson.'
        : `\n\n${selfCheck(context, passages)}`
      return `${header}${intro}\n\n${body}${closing}`
    }
  }

  // General tutor (no lesson context): be useful and honest about limits.
  const terms = keywords(question)
  const topic = terms.slice(0, 3).join(' ') || 'that'
  return (
    header +
    `I can help you work through **${topic}**, but in offline mode I answer ` +
    'from course material rather than general knowledge, and I don\'t have a ' +
    'lesson open here to quote from.\n\n' +
    'Two ways forward:\n' +
    '1. Open a lesson and ask me there — I\'ll explain, summarize, give ' +
    'examples, and quiz you from its exact content.\n' +
    `2. Tell me what you already know about ${topic} and where it stops ` +
    'making sense, and we\'ll build the explanation step by step.\n\n' +
    selfCheck(context, [])
  )
}

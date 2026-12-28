/**
 * Document ingestion: turning uploaded study text into retrievable chunks.
 *
 * Retrieval quality lives and dies by chunking. The strategy here is the
 * standard one for study material:
 *
 *  1. Split the document into paragraphs (blank-line separated). Headings
 *     (short lines, or Markdown `#` lines) start a new section and are
 *     recorded on every chunk they govern, so a retrieved chunk can be
 *     cited as "Section: Cell Structure".
 *  2. Pack whole sentences into chunks up to `maxChars`. A paragraph
 *     longer than the limit is split at sentence boundaries, never
 *     mid-sentence — a chunk that cuts a definition in half retrieves
 *     badly and quotes worse.
 *  3. Consecutive chunks overlap by roughly `overlapChars` (whole
 *     sentences only), so a fact sitting on a boundary appears intact in
 *     at least one chunk.
 *
 * Chunks carry character offsets into the normalised document text, which
 * is what makes verbatim citation possible in `grounded.ts`.
 */

export interface Chunk {
  id: string
  docId: string
  /** 0-based position of the chunk within its document. */
  index: number
  /** Heading of the section the chunk belongs to, when the document has one. */
  section: string | null
  text: string
  /** Offsets into the document's normalised text (see `normaliseDocument`). */
  startOffset: number
  endOffset: number
}

export interface ChunkOptions {
  maxChars?: number
  overlapChars?: number
  /** Chunks shorter than this are merged into the previous chunk. */
  minChars?: number
}

const DEFAULTS: Required<ChunkOptions> = {
  maxChars: 700,
  overlapChars: 140,
  minChars: 60,
}

/** Collapse whitespace runs and unify line endings; offsets refer to this form. */
export function normaliseDocument(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function isHeading(line: string): boolean {
  const trimmed = line.trim()
  if (!trimmed) return false
  if (/^#{1,6}\s+\S/.test(trimmed)) return true
  // A short line with no sentence punctuation, followed by body text, is
  // treated as a heading ("Cell Structure", "The Water Cycle").
  return trimmed.length <= 60 && !/[.!?;:,]$/.test(trimmed) && !/\s{2,}/.test(trimmed)
}

function headingText(line: string): string {
  return line.trim().replace(/^#{1,6}\s+/, '')
}

function splitSentencesWithOffsets(
  text: string,
  baseOffset: number
): { sentence: string; start: number; end: number }[] {
  const out: { sentence: string; start: number; end: number }[] = []
  const regex = /[^.!?]+[.!?]+["')\]]*\s*|[^.!?]+$/g
  let match: RegExpExecArray | null
  while ((match = regex.exec(text)) !== null) {
    const raw = match[0]
    const sentence = raw.trim()
    if (!sentence) continue
    const start = baseOffset + match.index + (raw.length - raw.trimStart().length)
    out.push({ sentence, start, end: start + sentence.length })
  }
  return out
}

interface SectionBlock {
  section: string | null
  text: string
  startOffset: number
}

function splitIntoSections(normalised: string): SectionBlock[] {
  const blocks: SectionBlock[] = []
  const lines = normalised.split('\n')
  let currentSection: string | null = null
  let buffer: string[] = []
  let bufferStart = 0
  let offset = 0
  let atParagraphStart = true

  const flush = () => {
    const text = buffer.join('\n').trim()
    if (text) blocks.push({ section: currentSection, text, startOffset: bufferStart })
    buffer = []
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const lineStart = offset
    offset += line.length + 1 // +1 for the '\n'
    if (line.trim() === '') {
      flush()
      atParagraphStart = true
      continue
    }
    // A heading is a heading-shaped line at the start of a paragraph that
    // either uses Markdown '#' or stands alone as its own paragraph.
    const nextLine = lines[i + 1]
    const standsAlone = nextLine === undefined || nextLine.trim() === ''
    if (atParagraphStart && isHeading(line) && (line.trim().startsWith('#') || standsAlone)) {
      flush()
      currentSection = headingText(line)
      atParagraphStart = true
      continue
    }
    if (buffer.length === 0) bufferStart = lineStart
    buffer.push(line)
    atParagraphStart = false
  }
  flush()
  return blocks
}

/**
 * Chunk one document. Returns chunks in reading order with stable ids
 * (`<docId>#<index>`).
 */
export function chunkDocument(docId: string, rawText: string, options: ChunkOptions = {}): Chunk[] {
  const { maxChars, overlapChars, minChars } = { ...DEFAULTS, ...options }
  const normalised = normaliseDocument(rawText)
  const chunks: Chunk[] = []

  const pushChunk = (section: string | null, parts: { sentence: string; start: number; end: number }[]) => {
    if (parts.length === 0) return
    const text = parts.map((p) => p.sentence).join(' ')
    chunks.push({
      id: `${docId}#${chunks.length}`,
      docId,
      index: chunks.length,
      section,
      text,
      startOffset: parts[0].start,
      endOffset: parts[parts.length - 1].end,
    })
  }

  for (const block of splitIntoSections(normalised)) {
    const sentences = splitSentencesWithOffsets(block.text, block.startOffset)
    if (sentences.length === 0) continue

    let current: typeof sentences = []
    let currentLength = 0
    const flushCurrent = () => {
      if (current.length === 0) return
      pushChunk(block.section, current)
      // Seed the next chunk with trailing sentences up to the overlap
      // budget, so boundary facts survive intact in one of the chunks.
      const overlap: typeof sentences = []
      let overlapLength = 0
      for (let i = current.length - 1; i >= 0; i--) {
        const len = current[i].sentence.length
        if (overlap.length > 0 && overlapLength + len > overlapChars) break
        overlap.unshift(current[i])
        overlapLength += len
      }
      current = overlap
      currentLength = overlapLength
    }

    for (const sentence of sentences) {
      const len = sentence.sentence.length
      if (currentLength > 0 && currentLength + len > maxChars) flushCurrent()
      current.push(sentence)
      currentLength += len
    }
    // A tiny trailing chunk is appended to the previous chunk of the same
    // section instead of standing alone (it would retrieve as noise).
    if (current.length > 0) {
      const tailText = current.map((s) => s.sentence).join(' ')
      const previous = chunks[chunks.length - 1]
      const novelTail = current.filter((s) => !previous?.text.includes(s.sentence))
      if (
        tailText.length < minChars &&
        previous &&
        previous.section === block.section &&
        novelTail.length > 0
      ) {
        previous.text = `${previous.text} ${novelTail.map((s) => s.sentence).join(' ')}`
        previous.endOffset = novelTail[novelTail.length - 1].end
      } else if (novelTail.length > 0) {
        pushChunk(block.section, current)
      }
    }
  }

  return chunks
}

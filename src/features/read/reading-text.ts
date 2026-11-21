import type { AiReadingResponse } from '@wortschatz/shared'

/** One whitespace-separated token with its offset in the passage. */
export interface ReadingToken {
  text: string
  start: number
}

/** Split on whitespace while keeping the original offsets for sentence lookup. */
export function tokenizeReading(text: string): ReadingToken[] {
  const tokens: ReadingToken[] = []
  let cursor = 0
  for (const part of text.split(/(\s+)/)) {
    if (part && !/^\s+$/.test(part)) tokens.push({ text: part, start: cursor })
    cursor += part.length
  }
  return tokens
}

/** The sentence that contains the character at `position`. */
export function sentenceAround(text: string, position: number): string {
  const starts = [0]
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '.' || text[i] === '!' || text[i] === '?') {
      if (i + 1 < text.length && text[i + 1] !== ' ' && text[i + 1] !== '\n') continue
      starts.push(i + 1)
    }
  }
  let start = 0
  let end = text.length
  for (let i = 0; i < starts.length; i += 1) {
    const value = starts[i]!
    if (value <= position) start = value
    else {
      end = value
      break
    }
  }
  return text.slice(start, end).trim()
}

/** Strip punctuation around a tapped token so it matches a dictionary head. */
export function normalizeReadingWord(value: string): string {
  return value.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '')
}

/**
 * Stable cache bucket for one generated passage. Title, level and the opening
 * words are enough to separate two texts without hashing the whole passage.
 */
export function readingCacheKey(reading: AiReadingResponse): string {
  return `reading:${reading.level}:${reading.title}:${reading.text.slice(0, 60)}`
}

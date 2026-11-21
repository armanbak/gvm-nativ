import { detectSeparableVerb, type CefrLevel } from '@wortschatz/shared'
import { cefrAtLeast, readPersianLevel } from '@/lib/persian-levels'
import { persianCacheKey } from './persian-cache'
import { normalizeReadingWord, sentenceAround, tokenizeReading } from './reading-text'

/** One reading word the planner wants warmed, tied to the tap it will answer. */
export interface ReadingCandidate {
  /** Recombined form used for the lookup and the cache key. */
  selection: string
  /** Word as it appears in the passage, kept for diagnostics. */
  surface: string
  /** Full sentence the word came from, exactly what a tap sends. */
  sentence: string
  /** Sentence anchor, kept for the shared batch pairing helper. */
  cue: string
  /** Sentence-keyed Persian cache key; also dedupes the plan. */
  key: string
  /** Token index in the passage, used to advance the reading frontier. */
  index: number
}

export interface ReadingPlanInput {
  text: string
  /** First token that has not been read yet. */
  from: number
  /** How many tokens ahead of `from` to cover. */
  aheadWords: number
  /** Only selections at or above this CEFR level are planned. */
  minLevel: CefrLevel
  /** Extra filter for words already cached or in flight. */
  include?: (candidate: ReadingCandidate) => boolean
}

const DEFAULT_MAX_WORDS = 24

/**
 * Pure lookahead planner for a reading passage. Walks the next `aheadWords`
 * tokens and returns unique sentence-specific selections that are not known
 * to be below the reader's level.
 */
export function planReadingWords(input: ReadingPlanInput): ReadingCandidate[] {
  const { text, from, aheadWords, minLevel, include } = input
  if (!text || aheadWords <= 0) return []
  const tokens = tokenizeReading(text)
  if (tokens.length === 0) return []

  const start = Math.max(0, Math.min(from, tokens.length - 1))
  const end = Math.min(tokens.length, start + aheadWords)
  const seen = new Set<string>()
  const planned: ReadingCandidate[] = []

  for (let index = start; index < end; index += 1) {
    const token = tokens[index]
    if (!token) continue
    const word = normalizeReadingWord(token.text)
    if (word.length < 2 || word.length > 120 || !/\p{L}/u.test(word)) continue
    const sentence = sentenceAround(text, token.start)
    const detected = detectSeparableVerb(word, sentence)
    const selection = detected?.infinitive ?? word
    if (selection.length > 120) continue
    const key = persianCacheKey(selection, sentence)
    if (seen.has(key)) continue
    seen.add(key)

    const level = readPersianLevel(selection)
    // undefined means we have no estimate yet: ask once and cache it.
    // null means the model could not judge; never keep retrying it.
    if (level === null) continue
    if (level !== undefined && !cefrAtLeast(level, minLevel)) continue

    const candidate: ReadingCandidate = {
      selection,
      surface: word,
      sentence,
      cue: sentence,
      key,
      index,
    }
    if (include && !include(candidate)) continue
    planned.push(candidate)
    if (planned.length >= DEFAULT_MAX_WORDS) return planned
  }
  return planned
}

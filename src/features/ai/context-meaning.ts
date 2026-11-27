import type { AiWord } from '@wortschatz/shared'

function normalizeSpaces(value: string): string {
  return value.replace(/\s+/g, ' ').trim()
}

/** Persian comparisons ignore spacing, ZWNJ, diacritics and trailing punctuation. */
function normalizePersian(value: string): string {
  return normalizeSpaces(
    value
      .replace(/[\u064B-\u065F\u0670]/g, '')
      .replace(/\u200c/g, ' '),
  )
    .replace(/[.،,؛;!?؟]+$/u, '')
    .toLocaleLowerCase('fa')
}

/** The sentence-specific meaning, unless it repeats one of the general ones. */
export function contextMeaningFor(word: AiWord): string | null {
  const context = normalizeSpaces(word.contextMeaning ?? '')
  if (!context) return null
  const key = normalizePersian(context)
  const general = word.meanings.some((meaning) => normalizePersian(meaning.persian) === key)
  return general ? null : context
}

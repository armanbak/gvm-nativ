import { kvDelete, kvGet, kvSet } from '@/lib/db'

/**
 * Pure helpers for the Word Lab: direction detection, lemma cleaning and the
 * affix split that powers the morph animation. No React here so the logic is
 * unit testable.
 */

export type LabDirection = 'verb-to-noun' | 'noun-to-verb'
export type LabMode = LabDirection | 'auto'
export type LabTask = 'derive_noun_from_verb' | 'derive_verb_from_noun'

export type AdjDirection = 'to-adjective' | 'from-adjective'
export type AdjMode = AdjDirection | 'auto'
export type AdjTask = 'derive_adjective' | 'derive_from_adjective'

const LEADING_ARTICLE = /^(der|die|das)\s+/i

/** Drops a hurried leading article ("der Tisch" -> "Tisch"). */
export function cleanLemma(value: string): string {
  return value.trim().replace(LEADING_ARTICLE, '').trim().slice(0, 120)
}

/**
 * Heuristic for auto-detect: German infinitives end in -en/-ern/-eln (with an
 * optional "sich " prefix). Nouns are capitalised and adjectives usually are
 * not verbs, so everything else defaults to noun/adjective → verb.
 */
export function looksLikeVerb(lemma: string): boolean {
  const lower = lemma.replace(/^sich\s+/i, '').trim().toLowerCase()
  return /(en|ern|eln)$/.test(lower) && lower.length >= 3
}

export function detectDirection(lemma: string, mode: LabMode): LabDirection {
  if (mode !== 'auto') return mode
  return looksLikeVerb(lemma) ? 'verb-to-noun' : 'noun-to-verb'
}

export function taskForDirection(direction: LabDirection): LabTask {
  return direction === 'verb-to-noun' ? 'derive_noun_from_verb' : 'derive_verb_from_noun'
}

export const DIRECTION_LABEL: Record<LabDirection, string> = {
  'verb-to-noun': 'Verb → Noun',
  'noun-to-verb': 'Noun → Verb',
}

/** Capitalised words are nouns (or nominalised adjectives). */
export function looksLikeNoun(lemma: string): boolean {
  const word = lemma.replace(/^sich\s+/i, '').trim()
  const first = word.charAt(0)
  return first !== first.toLocaleLowerCase('de') && first !== ''
}

/**
 * Auto-detect for the adjective tab: verbs and nouns feed the adjective
 * derivation, anything else (typically a lowercase adjective) is the source
 * for the verb/noun derivation.
 */
export function detectAdjDirection(lemma: string, mode: AdjMode): AdjDirection {
  if (mode !== 'auto') return mode
  const cleaned = lemma.replace(/^sich\s+/i, '').trim()
  return looksLikeNoun(cleaned) || looksLikeVerb(cleaned) ? 'to-adjective' : 'from-adjective'
}

export function taskForAdjDirection(direction: AdjDirection): AdjTask {
  return direction === 'to-adjective' ? 'derive_adjective' : 'derive_from_adjective'
}

export const ADJ_DIRECTION_LABEL: Record<AdjDirection, string> = {
  'to-adjective': '→ Adjective',
  'from-adjective': 'Adjective →',
}

/** Nominal suffixes highlighted when a noun "is born" from a verb. */
const NOUN_SUFFIXES = [
  'isierung',
  'schaft',
  'heit',
  'keit',
  'ung',
  'ion',
  'tum',
  'nis',
  'ling',
  'ei',
  'er',
  'e',
]

/**
 * Splits a lemma into stem + highlighted affix for the morph animation:
 * verb → noun keeps the infinitive tail ("lauf|en"), noun → verb peels a
 * nominal suffix ("Besprech|ung"). Falls back to the whole word as stem.
 */
export function splitAffix(
  lemma: string,
  direction: LabDirection,
): { stem: string; affix: string } {
  const word = lemma.trim()
  if (word.length < 3) return { stem: word, affix: '' }
  if (direction === 'verb-to-noun') {
    const lower = word.toLowerCase()
    for (const tail of ['ieren', 'ern', 'eln', 'en']) {
      if (lower.endsWith(tail) && word.length - tail.length >= 2) {
        return {
          stem: word.slice(0, word.length - tail.length),
          affix: word.slice(word.length - tail.length),
        }
      }
    }
    return { stem: word, affix: '' }
  }
  const lower = word.toLowerCase()
  for (const suffix of NOUN_SUFFIXES) {
    if (lower.endsWith(suffix) && word.length - suffix.length >= 2) {
      return {
        stem: word.slice(0, word.length - suffix.length),
        affix: word.slice(word.length - suffix.length),
      }
    }
  }
  return { stem: word, affix: '' }
}

/* ---------------- session history (local SQLite kv, best effort) ---------------- */

export interface LabHistoryEntry {
  id: string
  /** Which tab produced this entry; missing on older entries means 'morph'. */
  kind: 'morph' | 'fade' | 'adjective'
  source: string
  direction: LabDirection | AdjDirection
  resultLemma: string
  resultType: string
  at: string
}

/** History row chip: fade has its own label, the rest read off a label map. */
export function directionLabelFor(entry: Pick<LabHistoryEntry, 'kind' | 'direction'>): string {
  if (entry.kind === 'fade') return 'Fa → De'
  if (entry.kind === 'adjective') {
    return ADJ_DIRECTION_LABEL[entry.direction as AdjDirection] ?? String(entry.direction)
  }
  return DIRECTION_LABEL[entry.direction as LabDirection] ?? String(entry.direction)
}

const HISTORY_LIMIT = 12

function historyKey(profileId: string): string {
  return `labHistory:${profileId}`
}

export async function loadLabHistory(profileId: string): Promise<LabHistoryEntry[]> {
  try {
    const raw = await kvGet(historyKey(profileId))
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    type RawHistoryEntry = Omit<LabHistoryEntry, 'kind'> & { kind?: LabHistoryEntry['kind'] }
    return parsed
      .filter(
        (entry): entry is RawHistoryEntry =>
          typeof entry === 'object' &&
          entry !== null &&
          typeof (entry as RawHistoryEntry).source === 'string' &&
          typeof (entry as RawHistoryEntry).resultLemma === 'string',
      )
      .map((entry): LabHistoryEntry => ({ ...entry, kind: entry.kind ?? 'morph' }))
      .slice(0, HISTORY_LIMIT)
  } catch {
    return []
  }
}

export async function recordLabHistory(
  profileId: string,
  entry: LabHistoryEntry,
): Promise<LabHistoryEntry[]> {
  const next = [entry, ...(await loadLabHistory(profileId))].slice(0, HISTORY_LIMIT)
  try {
    await kvSet(historyKey(profileId), JSON.stringify(next))
  } catch {
    /* history simply does not survive */
  }
  return next
}

export async function clearLabHistory(profileId: string): Promise<void> {
  await kvDelete(historyKey(profileId))
}

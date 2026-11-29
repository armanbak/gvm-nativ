import { kvGet, kvSet } from '@/lib/db'

/**
 * Per-passage Persian answers, keyed by the exact word and sentence so a
 * different sense still asks the model. Stored on the device like the web's
 * localStorage cache, one bucket per reading text.
 */

const PREFIX = 'persianCache:'
const MAX_ENTRIES = 400

export interface CachedPersian {
  persian: string
  persianNote: string | null
  /** Recognised full form (separable infinitive, fixed preposition, phrase). */
  lemma?: string | null
  /** Short Persian note about a split verb or fixed preposition. */
  formNote?: string | null
  source: 'library' | 'ai'
}

interface Entry {
  key: string
  persian: string
  persianNote: string | null
  lemma?: string | null
  formNote?: string | null
  source: 'library' | 'ai'
  model: string
  updatedAt: number
}

interface Bucket {
  entries: Entry[]
  updatedAt: number
}

function bucketKey(readingKey: string): string {
  return `${PREFIX}${readingKey}`
}

export function persianCacheKey(selection: string, sentence: string): string {
  return `${selection.trim().toLocaleLowerCase('de')}|||${sentence.trim()}`
}

async function loadBucket(readingKey: string): Promise<Entry[]> {
  const raw = await kvGet(bucketKey(readingKey))
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.filter((row): row is Entry => {
      if (!row || typeof row !== 'object') return false
      const entry = row as Partial<Entry>
      return (
        typeof entry.key === 'string' &&
        typeof entry.persian === 'string' &&
        typeof entry.model === 'string' &&
        entry.model.length > 0
      )
    })
  } catch {
    return []
  }
}

/** A hit only counts when the same bubble model produced it. */
export async function readPersianCache(
  readingKey: string | null,
  selection: string,
  sentence: string,
  model: string,
): Promise<CachedPersian | null> {
  if (!readingKey || !model) return null
  const entries = await loadBucket(readingKey)
  const hit = entries.find(
    (entry) => entry.key === persianCacheKey(selection, sentence),
  )
  if (!hit || hit.model !== model) return null
  return {
    persian: hit.persian,
    persianNote: hit.persianNote,
    lemma: hit.lemma ?? null,
    formNote: hit.formNote ?? null,
    source: hit.source,
  }
}

export async function readPersianCacheKeys(
  readingKey: string | null,
): Promise<Set<string>> {
  if (!readingKey) return new Set()
  return new Set((await loadBucket(readingKey)).map((entry) => entry.key))
}

export async function writePersianCache(
  readingKey: string | null,
  selection: string,
  sentence: string,
  result: CachedPersian,
  model: string,
): Promise<void> {
  if (!readingKey || !result.persian || !model) return
  await writePersianCacheMany(readingKey, [{ selection, sentence, result, model }])
}

export interface PersianCacheWrite {
  selection: string
  sentence: string
  result: CachedPersian
  model: string
}

/** One storage write for a whole prefetch batch. */
export interface PersianCacheEntry {
  selection: string
  sentence: string
  result: CachedPersian
  model: string
  updatedAt: number
}

function splitKey(key: string): { selection: string; sentence: string } {
  const at = key.indexOf('|||')
  if (at < 0) return { selection: key, sentence: '' }
  return { selection: key.slice(0, at), sentence: key.slice(at + 3) }
}

/** Newest first, used by the player's cache manager. */
export async function listPersianCache(
  readingKey: string | null,
): Promise<PersianCacheEntry[]> {
  if (!readingKey) return []
  return (await loadBucket(readingKey))
    .map((entry) => {
      const { selection, sentence } = splitKey(entry.key)
      return {
        selection,
        sentence,
        model: entry.model,
        updatedAt: entry.updatedAt,
        result: {
          persian: entry.persian,
          persianNote: entry.persianNote,
          lemma: entry.lemma ?? null,
          formNote: entry.formNote ?? null,
          source: entry.source,
        },
      }
    })
    .sort((a, b) => b.updatedAt - a.updatedAt)
}

export async function removePersianCache(
  readingKey: string | null,
  selection: string,
  sentence: string,
): Promise<boolean> {
  if (!readingKey) return false
  const entries = await loadBucket(readingKey)
  const key = persianCacheKey(selection, sentence)
  const next = entries.filter((entry) => entry.key !== key)
  if (next.length === entries.length) return false
  await kvSet(bucketKey(readingKey), JSON.stringify(next))
  return true
}

export async function clearPersianCache(readingKey: string | null): Promise<void> {
  if (!readingKey) return
  await kvSet(bucketKey(readingKey), JSON.stringify([]))
}

export async function writePersianCacheMany(
  readingKey: string | null,
  writes: PersianCacheWrite[],
): Promise<void> {
  if (!readingKey || writes.length === 0) return
  const now = Date.now()
  const entries = await loadBucket(readingKey)
  const byKey = new Map(entries.map((entry) => [entry.key, entry]))
  for (const write of writes) {
    if (!write.result.persian || !write.model) continue
    const key = persianCacheKey(write.selection, write.sentence)
    byKey.delete(key)
    byKey.set(key, {
      key,
      persian: write.result.persian,
      persianNote: write.result.persianNote,
      lemma: write.result.lemma ?? null,
      formNote: write.result.formNote ?? null,
      source: write.result.source,
      model: write.model,
      updatedAt: now,
    })
  }
  const sorted = [...byKey.values()]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, MAX_ENTRIES)
  const bucket: Bucket = { entries: sorted, updatedAt: now }
  await kvSet(bucketKey(readingKey), JSON.stringify(bucket.entries))
}

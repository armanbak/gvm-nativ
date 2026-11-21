import { kvDelete, kvGet, kvSet } from '@/lib/db'

/**
 * A small reading queue kept on this device. The learner collects words or
 * phrases while reading, then sends the whole batch to the AI dialog once.
 */

const STORAGE_KEY = 'readerQueue'
const MAX_QUEUE = 60

export async function loadReaderQueue(): Promise<string[]> {
  const raw = await kvGet(STORAGE_KEY)
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (entry): entry is string => typeof entry === 'string' && entry.trim().length > 0,
    )
  } catch {
    return []
  }
}

async function persist(queue: string[]): Promise<string[]> {
  const trimmed = queue.slice(0, MAX_QUEUE)
  await kvSet(STORAGE_KEY, JSON.stringify(trimmed))
  return trimmed
}

export async function addReaderQueue(text: string): Promise<string[]> {
  const clean = text.trim()
  const current = await loadReaderQueue()
  if (!clean) return current
  const exists = current.some(
    (entry) => entry.toLocaleLowerCase('de') === clean.toLocaleLowerCase('de'),
  )
  return persist(exists ? current : [clean, ...current])
}

export async function removeReaderQueue(text: string): Promise<string[]> {
  const wanted = text.trim().toLocaleLowerCase('de')
  return persist(
    (await loadReaderQueue()).filter(
      (entry) => entry.toLocaleLowerCase('de') !== wanted,
    ),
  )
}

/**
 * One tap adds a word or phrase, the next tap on the same text removes it.
 * Case-insensitive so "Bahnhof" and "bahnhof" stay one entry.
 */
export async function toggleReaderQueue(
  text: string,
): Promise<{ queue: string[]; added: boolean }> {
  const clean = text.trim()
  if (!clean) return { queue: await loadReaderQueue(), added: false }
  const wanted = clean.toLocaleLowerCase('de')
  const current = await loadReaderQueue()
  const existing = current.findIndex(
    (entry) => entry.toLocaleLowerCase('de') === wanted,
  )
  if (existing >= 0) {
    return {
      queue: await persist(current.filter((_, index) => index !== existing)),
      added: false,
    }
  }
  return { queue: await persist([clean, ...current]), added: true }
}

export async function clearReaderQueue(): Promise<void> {
  await kvDelete(STORAGE_KEY)
}

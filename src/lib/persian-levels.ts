import { CEFR_LEVELS, type CefrLevel } from '@wortschatz/shared'
import { kvGet, kvSet } from '@/lib/db'

/**
 * AI CEFR estimates for selections, used only to decide whether background
 * prefetch should warm a word. Stored on the device in `kv`; the in-memory
 * map keeps the planner synchronous after the first load.
 */

const STORAGE_KEY = 'persianLevels'
const MAX_ENTRIES = 2000

interface Entry {
  /** null means the model could not judge the selection; never retry it. */
  level: CefrLevel | null
  updatedAt: number
}

const memory = new Map<string, Entry>()
let loaded = false
let loadPromise: Promise<void> | null = null

function keyFor(selection: string): string {
  return selection.trim().toLocaleLowerCase('de')
}

function isCefrLevel(value: unknown): value is CefrLevel {
  return typeof value === 'string' && (CEFR_LEVELS as readonly string[]).includes(value)
}

export function primePersianLevels(): Promise<void> {
  if (loaded) return Promise.resolve()
  if (loadPromise) return loadPromise
  loadPromise = (async () => {
    try {
      const raw = await kvGet(STORAGE_KEY)
      if (raw) {
        const parsed = JSON.parse(raw) as unknown
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          for (const [key, value] of Object.entries(parsed)) {
            if (!value || typeof value !== 'object') continue
            const { level, updatedAt } = value as Partial<Entry>
            if (level !== null && !isCefrLevel(level)) continue
            memory.set(key, {
              level: level ?? null,
              updatedAt: typeof updatedAt === 'number' ? updatedAt : 0,
            })
          }
        }
      }
    } catch {
      /* a corrupt cache self-heals with the next batch */
    } finally {
      loaded = true
      loadPromise = null
    }
  })()
  return loadPromise
}

/** A cached estimate: a level, null (unknown), or undefined (never seen). */
export function readPersianLevel(selection: string): CefrLevel | null | undefined {
  return memory.get(keyFor(selection))?.level
}

export function cefrAtLeast(level: CefrLevel, minLevel: CefrLevel): boolean {
  return CEFR_LEVELS.indexOf(level) >= CEFR_LEVELS.indexOf(minLevel)
}

export interface PersianLevelWrite {
  selection: string
  level: CefrLevel | null
}

/** Remembers AI estimates, trimming the least recently updated entries. */
export async function writePersianLevels(writes: PersianLevelWrite[]): Promise<void> {
  if (writes.length === 0) return
  const updatedAt = Date.now()
  for (const { selection, level } of writes) {
    memory.set(keyFor(selection), { level, updatedAt })
  }
  if (memory.size > MAX_ENTRIES) {
    const oldest = [...memory.entries()].sort((a, b) => a[1].updatedAt - b[1].updatedAt)
    for (const [key] of oldest.slice(0, memory.size - MAX_ENTRIES)) memory.delete(key)
  }
  try {
    const sorted = [...memory.entries()]
      .sort((a, b) => b[1].updatedAt - a[1].updatedAt)
      .slice(0, MAX_ENTRIES)
    await kvSet(STORAGE_KEY, JSON.stringify(Object.fromEntries(sorted)))
  } catch {
    /* the session cache still works if storage is full */
  }
}

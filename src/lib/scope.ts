import { kvGet, kvSet } from './db'

/** The folder the reader last browsed. Learn practises exactly this scope. */
export type BrowsedScope =
  | { scope: 'all' }
  | { scope: 'category'; id: string }
  | { scope: 'section'; id: string }

const cache = new Map<string, BrowsedScope>()

function key(profileId: string): string {
  return `browsedScope:${profileId}`
}

export function cachedScope(profileId: string): BrowsedScope {
  return cache.get(profileId) ?? { scope: 'all' }
}

export async function loadScope(profileId: string): Promise<BrowsedScope> {
  const raw = await kvGet(key(profileId))
  if (!raw) return cachedScope(profileId)
  try {
    const parsed = JSON.parse(raw) as BrowsedScope
    if (parsed.scope === 'all') return parsed
    if ((parsed.scope === 'category' || parsed.scope === 'section') && parsed.id) {
      cache.set(profileId, parsed)
      return parsed
    }
  } catch {
    /* fall through */
  }
  return { scope: 'all' }
}

export async function saveScope(profileId: string, scope: BrowsedScope): Promise<void> {
  cache.set(profileId, scope)
  await kvSet(key(profileId), JSON.stringify(scope))
}

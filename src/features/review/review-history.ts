import type { AiReviewInvalid, AiReviewResponse } from '@wortschatz/shared'
import { kvDelete, kvGet, kvSet } from '@/lib/db'

/** One checked text, kept on this device so the learner can revisit it. */
export interface ReviewHistoryEntry {
  id: string
  createdAt: string
  level: string
  topic: string | null
  text: string | null
  score: number
  examGrade: number
  review: AiReviewResponse
  invalid: AiReviewInvalid[]
}

const MAX_ENTRIES = 20

function key(profileId: string): string {
  return `reviewHistory:${profileId}`
}

export async function loadReviewHistory(profileId: string): Promise<ReviewHistoryEntry[]> {
  try {
    const raw = await kvGet(key(profileId))
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((entry): entry is ReviewHistoryEntry => {
      if (typeof entry !== 'object' || entry === null) return false
      const value = entry as Partial<ReviewHistoryEntry>
      return (
        typeof value.id === 'string' &&
        typeof value.createdAt === 'string' &&
        typeof value.level === 'string' &&
        typeof value.score === 'number' &&
        typeof value.examGrade === 'number' &&
        typeof value.review === 'object' &&
        value.review !== null
      )
    })
  } catch {
    return []
  }
}

async function save(profileId: string, entries: ReviewHistoryEntry[]): Promise<void> {
  try {
    await kvSet(key(profileId), JSON.stringify(entries.slice(0, MAX_ENTRIES)))
  } catch {
    /* A full store must never break the review itself. */
  }
}

export async function addReviewHistory(
  profileId: string,
  entry: Omit<ReviewHistoryEntry, 'id' | 'createdAt'>,
): Promise<ReviewHistoryEntry[]> {
  const next: ReviewHistoryEntry[] = [
    {
      ...entry,
      id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      createdAt: new Date().toISOString(),
    },
    ...(await loadReviewHistory(profileId)),
  ].slice(0, MAX_ENTRIES)
  await save(profileId, next)
  return next
}

export async function removeReviewHistory(
  profileId: string,
  id: string,
): Promise<ReviewHistoryEntry[]> {
  const next = (await loadReviewHistory(profileId)).filter((entry) => entry.id !== id)
  await save(profileId, next)
  return next
}

export async function clearReviewHistory(profileId: string): Promise<void> {
  await kvDelete(key(profileId))
}

export function scoreLabel(score: number): string {
  if (score >= 85) return 'Sehr gut'
  if (score >= 70) return 'Gut'
  if (score >= 55) return 'Befriedigend'
  if (score >= 40) return 'Ausreichend'
  return 'Nicht bestanden'
}

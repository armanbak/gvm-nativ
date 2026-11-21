import { useEffect, useRef, useState } from 'react'
import type { PersianBatchItem } from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { aiRequest } from '@/lib/api'
import { prefetchMayRun } from '@/lib/ai-activity'
import { primePersianLevels, writePersianLevels } from '@/lib/persian-levels'
import { nextPrefetchSlot } from '@/lib/prefetch-slot'
import { readPersianBatch } from './persian-batch'
import { readPersianCacheKeys, writePersianCacheMany } from './persian-cache'
import { planReadingWords, type ReadingCandidate } from './reading-prefetch'

/** Keep each Gemini answer small enough to stay fast and easy to validate. */
const BATCH_SIZE = 8
/** Parallel prefetch batches. More would fan out across keys without helping. */
const MAX_IN_FLIGHT_BATCHES = 2
/** Back off after a failed batch. */
const ERROR_COOLDOWN_MS = 20_000
const OFFLINE_COOLDOWN_MS = 60_000

interface ReadingPrefetchOptions {
  /** Passage text, or null while no text is open. */
  text: string | null
  /** Stable cache bucket for this passage. */
  readingKey: string | null
  /** Token index the reader has reached; words before it are not warmed. */
  frontier: number
}

/**
 * Warms the words just ahead of the reading position through the same
 * sentence-keyed Persian cache a tap uses. Runs only when the setting is on,
 * backs off while an interactive lookup is waiting, and continues with the
 * next chunk after each batch settles.
 */
export function useReadingPrefetch({
  text,
  readingKey,
  frontier,
}: ReadingPrefetchOptions): void {
  const { profile, settings } = useApp()
  const enabled = settings.readingPrefetch
  const minLevel = settings.readingPrefetchMinLevel
  const aheadWords = settings.readingPrefetchAheadWords
  const model = settings.bubbleModel
  const [tick, setTick] = useState(0)
  const inFlightRef = useRef(new Set<string>())
  const batchesInFlightRef = useRef(0)
  const cooldownUntilRef = useRef(0)

  useEffect(() => {
    void primePersianLevels().then(() => setTick((value) => value + 1))
  }, [])

  // A new passage starts with a fresh window and no lingering cooldown.
  useEffect(() => {
    cooldownUntilRef.current = 0
  }, [readingKey])

  useEffect(() => {
    if (!enabled || !text || !readingKey || !profile) return
    const now = Date.now()
    if (now < cooldownUntilRef.current) {
      const timer = setTimeout(
        () => setTick((value) => value + 1),
        cooldownUntilRef.current - now,
      )
      return () => clearTimeout(timer)
    }
    // An interactive tap gets the next second to itself; then prefetch resumes
    // instead of staying paused until the next tap.
    if (!prefetchMayRun(now)) {
      const timer = setTimeout(() => setTick((value) => value + 1), 1_000)
      return () => clearTimeout(timer)
    }
    if (batchesInFlightRef.current >= MAX_IN_FLIGHT_BATCHES) return

    let cancelled = false
    const profileId = profile.id

    async function run(): Promise<void> {
      const cached = await readPersianCacheKeys(readingKey)
      if (cancelled) return
      const candidates = planReadingWords({
        text: text!,
        from: frontier,
        aheadWords,
        minLevel,
        include: (candidate) =>
          !inFlightRef.current.has(candidate.key) && !cached.has(candidate.key),
      })
      if (candidates.length === 0) return

      const batches: ReadingCandidate[][] = []
      for (let index = 0; index < candidates.length; index += BATCH_SIZE) {
        batches.push(candidates.slice(index, index + BATCH_SIZE))
      }

      async function runBatch(batch: ReadingCandidate[]): Promise<void> {
        batchesInFlightRef.current += 1
        for (const candidate of batch) inFlightRef.current.add(candidate.key)
        try {
          const response = await aiRequest<{ items?: PersianBatchItem[] }>(profileId, {
            task: 'persian_batch',
            words: batch.map((candidate) => candidate.selection),
            contexts: batch.map((candidate) => candidate.sentence),
            cues: batch.map((candidate) => candidate.cue),
            model,
            batchIndex: nextPrefetchSlot(),
          })

          const items = response.items ?? []
          if (items.length === 0) {
            cooldownUntilRef.current = Date.now() + ERROR_COOLDOWN_MS
            return
          }
          const { levels, accepted } = readPersianBatch(batch, items, minLevel)
          if (levels.length > 0) void writePersianLevels(levels)
          if (accepted.length > 0) {
            await writePersianCacheMany(
              readingKey,
              accepted.map(({ candidate, persian, persianNote }) => ({
                selection: candidate.selection,
                sentence: candidate.sentence,
                result: { persian, persianNote, source: 'ai' as const },
                model,
              })),
            )
          }
        } catch (error) {
          if (error instanceof TypeError) {
            cooldownUntilRef.current = Date.now() + OFFLINE_COOLDOWN_MS
          } else {
            cooldownUntilRef.current = Date.now() + ERROR_COOLDOWN_MS
          }
        } finally {
          for (const candidate of batch) inFlightRef.current.delete(candidate.key)
          batchesInFlightRef.current = Math.max(0, batchesInFlightRef.current - 1)
          setTick((value) => value + 1)
        }
      }

      const room = Math.max(0, MAX_IN_FLIGHT_BATCHES - batchesInFlightRef.current)
      if (room === 0) return
      void Promise.all(batches.slice(0, room).map(runBatch))
    }

    void run()
    return () => {
      cancelled = true
    }
  }, [aheadWords, enabled, frontier, minLevel, model, profile, readingKey, text, tick])
}

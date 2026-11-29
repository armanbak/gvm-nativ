import { useEffect, useRef } from 'react'
import type {
  AiWord,
  CaptionCue,
  CefrLevel,
  PersianBatchItem,
  SubtitleTap,
} from '@wortschatz/shared'
import { detectSeparableVerb } from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { aiRequest, ApiError, describeApiError } from '@/lib/api'
import { readJson, writeJson } from '@/lib/videos'
import { cefrAtLeast, readPersianLevel, writePersianLevels } from '@/lib/persian-levels'
import {
  persianCacheKey,
  readPersianCache,
  writePersianCacheMany,
  type CachedPersian,
} from '@/features/read/persian-cache'
import { cueContext, tokenize } from './helpers'

/** Background Persian fetch state for one queued word. */
export type PersianStatus = 'idle' | 'loading' | 'ready' | 'failed'

export interface QueueItem {
  id: string
  surface: string
  sentence: string
  cue?: string | null
  videoId: string | null
  videoTitle: string | null
  time: number | null
  groupId: string | null
  categoryId: string | null
  videoKey: string
  infinitive?: string | null
  particle?: string | null
  persian?: string | null
  persianNote?: string | null
  persianStatus?: PersianStatus
  persianSentence?: string | null
  persianModel?: string | null
}

export interface CachedLookup {
  item: QueueItem
  word: AiWord
}

const QUEUES_KEY = 'watchQueues'
const RESULTS_KEY = 'watchResults'
const DISMISSED_KEY = 'watchDismissed'
const MAX_QUEUE_ITEMS = 200

type Queues = Record<string, QueueItem[]>
type Results = Record<string, CachedLookup[]>
type Dismissed = Record<string, string[]>

function normalizeItem(item: QueueItem): QueueItem {
  return {
    ...item,
    videoId: item.videoId ?? null,
    videoTitle: item.videoTitle ?? null,
    time: item.time ?? null,
    groupId: item.groupId ?? null,
    categoryId: item.categoryId ?? null,
    cue: typeof item.cue === 'string' ? item.cue : null,
    infinitive: typeof item.infinitive === 'string' ? item.infinitive : null,
    particle: typeof item.particle === 'string' ? item.particle : null,
    persian: typeof item.persian === 'string' ? item.persian : null,
    persianNote: typeof item.persianNote === 'string' ? item.persianNote : null,
    persianSentence: typeof item.persianSentence === 'string' ? item.persianSentence : null,
    persianModel: typeof item.persianModel === 'string' ? item.persianModel : null,
    persianStatus: item.persianStatus ?? 'idle',
  }
}

function parseQueue(raw: QueueItem[] | undefined): QueueItem[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter(
      (item): item is QueueItem =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof item.surface === 'string' &&
        typeof item.sentence === 'string',
    )
    .map(normalizeItem)
    .slice(0, MAX_QUEUE_ITEMS)
}

export async function loadVideoQueue(videoKey: string | null): Promise<QueueItem[]> {
  if (!videoKey) return []
  const queues = (await readJson<Queues>(QUEUES_KEY)) ?? {}
  return parseQueue(queues[videoKey])
}

export async function saveVideoQueue(videoKey: string | null, items: QueueItem[]): Promise<void> {
  if (!videoKey) return
  const queues = (await readJson<Queues>(QUEUES_KEY)) ?? {}
  queues[videoKey] = items.slice(0, MAX_QUEUE_ITEMS)
  await writeJson(QUEUES_KEY, queues)
}

export async function clearVideoQueue(videoKey: string | null): Promise<void> {
  if (!videoKey) return
  const queues = (await readJson<Queues>(QUEUES_KEY)) ?? {}
  delete queues[videoKey]
  await writeJson(QUEUES_KEY, queues)
}

export async function clearAllVideoQueues(): Promise<void> {
  await writeJson(QUEUES_KEY, {})
}

export async function loadCachedResults(videoKey: string | null): Promise<CachedLookup[]> {
  if (!videoKey) return []
  const results = (await readJson<Results>(RESULTS_KEY)) ?? {}
  return Array.isArray(results[videoKey]) ? results[videoKey]!.slice(0, MAX_QUEUE_ITEMS) : []
}

export async function persistCachedResults(
  videoKey: string | null,
  entries: CachedLookup[],
): Promise<void> {
  if (!videoKey) return
  const results = (await readJson<Results>(RESULTS_KEY)) ?? {}
  results[videoKey] = entries.slice(0, MAX_QUEUE_ITEMS)
  await writeJson(RESULTS_KEY, results)
}

export async function removeCachedResults(
  videoKey: string | null,
  ids: Set<string> | string[],
): Promise<void> {
  const gone = Array.isArray(ids) ? new Set(ids) : ids
  if (!videoKey || gone.size === 0) return
  const current = await loadCachedResults(videoKey)
  await persistCachedResults(
    videoKey,
    current.filter((entry) => !gone.has(entry.item.id)),
  )
}

export async function loadDismissedIds(videoKey: string | null): Promise<Set<string>> {
  if (!videoKey) return new Set()
  const dismissed = (await readJson<Dismissed>(DISMISSED_KEY)) ?? {}
  return new Set(Array.isArray(dismissed[videoKey]) ? dismissed[videoKey]! : [])
}

export async function persistDismissedIds(
  videoKey: string | null,
  ids: Set<string> | string[],
): Promise<void> {
  if (!videoKey) return
  const dismissed = (await readJson<Dismissed>(DISMISSED_KEY)) ?? {}
  dismissed[videoKey] = (Array.isArray(ids) ? ids : [...ids]).slice(0, MAX_QUEUE_ITEMS)
  await writeJson(DISMISSED_KEY, dismissed)
}

export function selectionFor(item: QueueItem): string {
  if (item.infinitive) return item.infinitive
  return item.surface
}

export function infinitiveFor(item: QueueItem): string | null {
  if (item.infinitive) return item.infinitive
  const detected = detectSeparableVerb(item.surface, item.sentence)
  if (!detected) return null
  return detected.infinitive.toLowerCase() === item.surface.toLowerCase()
    ? null
    : detected.infinitive
}

export function splitLabelForQueue(item: QueueItem): string | null {
  if (item.infinitive && item.particle) return `${item.surface} … ${item.particle} → ${item.infinitive}`
  const detected = detectSeparableVerb(item.surface, item.sentence)
  if (!detected || detected.infinitive.toLowerCase() === item.surface.toLowerCase()) return null
  return `${detected.surface} … ${detected.particle} → ${detected.infinitive}`
}

/* ------------------------------- requests -------------------------------- */

export interface PersianResult {
  persian: string | null
  persianNote: string | null
  /** Recognised full form (separable infinitive, fixed preposition, phrase). */
  lemma?: string | null
  /** Short Persian note about a split verb or fixed preposition. */
  formNote?: string | null
  error: string | null
  source?: 'library' | 'ai'
}

export function persianErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 'rate_limited') return 'Too many lookups — wait a moment and retry.'
    if (error.status === 0) return 'Could not reach the server. Check your connection.'
    return error.message || 'That did not work. Check your connection and retry.'
  }
  if (error instanceof TypeError) return 'Could not reach the server. Check your connection.'
  return error instanceof Error && error.message
    ? error.message
    : 'That did not work. Check your connection and retry.'
}

export function emptyPersianResult(): PersianResult {
  return { persian: null, persianNote: null, error: 'Nothing came back for this word.' }
}

export async function requestPersianOnly(
  profileId: string,
  input: { selection: string; context?: string; cue?: string; model: string },
): Promise<PersianResult> {
  const answer = await aiRequest<{
    persian: string
    persianNote?: string | null
    lemma?: string | null
    formNote?: string | null
  }>(profileId, {
    task: 'persian_only',
    selection: input.selection,
    context: input.context,
    cue: input.cue,
    model: input.model,
  })
  if (!answer.persian) return emptyPersianResult()
  return {
    persian: answer.persian,
    persianNote: typeof answer.persianNote === 'string' ? answer.persianNote : null,
    lemma: typeof answer.lemma === 'string' ? answer.lemma : null,
    formNote: typeof answer.formNote === 'string' ? answer.formNote : null,
    error: null,
    source: 'ai',
  }
}

export async function requestPersianBatch(
  profileId: string,
  input: {
    words: string[]
    contexts: string[]
    cues: string[]
    model: string
    batchIndex?: number
    keyOffset?: number
  },
): Promise<{ items: PersianBatchItem[] }> {
  return aiRequest<{ items: PersianBatchItem[] }>(profileId, {
    task: 'persian_batch',
    words: input.words,
    contexts: input.contexts,
    cues: input.cues,
    model: input.model,
    batchIndex: input.batchIndex,
    keyOffset: input.keyOffset,
  })
}

export async function requestMeaningForSelection(
  profileId: string,
  input: { selection: string; context: string; cue?: string; model: string },
): Promise<AiWord[]> {
  const answer = await aiRequest<{ words: AiWord[] }>(profileId, {
    task: 'meaning_for_selection',
    selection: input.selection,
    context: input.context,
    cue: input.cue,
    model: input.model,
  })
  return answer.words ?? []
}

/* ------------------------------ prefetch --------------------------------- */

export interface PrefetchCandidate {
  selection: string
  surface: string
  sentence: string
  cue: string
  key: string
}

const DEFAULT_MAX_WORDS = 24

export function planPrefetchWords(input: {
  cues: CaptionCue[]
  time: number
  lookaheadMinutes: number
  minLevel: CefrLevel
  maxWords?: number
  levelOf?: (selection: string) => CefrLevel | null | undefined
  include?: (candidate: PrefetchCandidate) => boolean
}): PrefetchCandidate[] {
  const { cues, time, lookaheadMinutes } = input
  return planWindow(input, cues, firstCueIndex(cues, time), time + lookaheadMinutes * 60, time)
}

function planWindow(
  input: Omit<Parameters<typeof planPrefetchWords>[0], 'time' | 'lookaheadMinutes'>,
  cues: CaptionCue[],
  firstIndex: number,
  windowEnd: number,
  skipBefore: number,
): PrefetchCandidate[] {
  const { minLevel, maxWords = DEFAULT_MAX_WORDS, levelOf = readPersianLevel, include } = input
  if (cues.length === 0 || maxWords <= 0) return []
  const seen = new Set<string>()
  const planned: PrefetchCandidate[] = []
  let index = firstIndex

  for (; index < cues.length; index += 1) {
    const cue = cues[index]
    if (!cue) continue
    if (cue.start > windowEnd) break
    if (cue.end <= skipBefore) continue

    const sentence = cueContext(cues, index)
    const nextCue = cues[index + 1]?.text
    for (const token of tokenize(cue.text)) {
      if (token.word.length < 2 || token.word.length > 120 || !/\p{L}/u.test(token.word)) continue
      const detected = detectSeparableVerb(token.word, sentence, cue.text, nextCue)
      const selection = detected?.infinitive ?? token.word
      if (selection.length > 120) continue
      const key = persianCacheKey(selection, sentence)
      if (seen.has(key)) continue
      seen.add(key)

      const level = levelOf(selection)
      if (level === null) continue
      if (level !== undefined && !cefrAtLeast(level, minLevel)) continue

      const candidate: PrefetchCandidate = {
        selection,
        surface: token.word,
        sentence,
        cue: cue.text,
        key,
      }
      if (include && !include(candidate)) continue
      planned.push(candidate)
      if (planned.length >= maxWords) return planned
    }
  }
  return planned
}

function firstCueIndex(cues: CaptionCue[], time: number): number {
  let low = 0
  let high = cues.length
  while (low < high) {
    const mid = Math.floor((low + high) / 2)
    if ((cues[mid]?.start ?? 0) <= time) low = mid + 1
    else high = mid
  }
  return Math.max(0, low - 3)
}

function normalize(value: string): string {
  return value.trim().toLocaleLowerCase('de')
}

export interface AcceptedPersian {
  candidate: PrefetchCandidate
  persian: string
  persianNote: string | null
  lemma: string | null
  formNote: string | null
}

export function readPersianBatch(
  batch: PrefetchCandidate[],
  items: PersianBatchItem[],
  minLevel: CefrLevel,
): { levels: { selection: string; level: CefrLevel | null }[]; accepted: AcceptedPersian[] } {
  const levels: { selection: string; level: CefrLevel | null }[] = []
  const accepted: AcceptedPersian[] = []
  const used = new Set<number>()

  for (let index = 0; index < batch.length; index += 1) {
    const candidate = batch[index]!
    const wanted = normalize(candidate.selection)
    let itemIndex = index
    if (!items[index] || normalize(items[index]!.selection) !== wanted || used.has(index)) {
      itemIndex = items.findIndex(
        (entry, entryIndex) => !used.has(entryIndex) && normalize(entry.selection) === wanted,
      )
    }
    if (itemIndex < 0) continue
    used.add(itemIndex)
    const item = items[itemIndex]!
    levels.push({ selection: candidate.selection, level: item.level })
    if (item.level && cefrAtLeast(item.level, minLevel) && item.persian) {
      accepted.push({
        candidate,
        persian: item.persian,
        persianNote: item.persianNote,
        lemma: item.lemma ?? null,
        formNote: item.formNote ?? null,
      })
    }
  }
  return { levels, accepted }
}

let interactiveDepth = 0
let interactiveUntil = 0

export function beginInteractiveAi(): void {
  interactiveDepth += 1
}

export function endInteractiveAi(): void {
  interactiveDepth = Math.max(0, interactiveDepth - 1)
  interactiveUntil = Date.now() + 2_000
}

export function prefetchMayRun(now: number): boolean {
  return interactiveDepth === 0 && now >= interactiveUntil
}

let prefetchSlot = 0

export function nextPrefetchSlot(): number {
  prefetchSlot = (prefetchSlot + 1) % 4096
  return prefetchSlot
}

const BATCH_SIZE = 8
const MAX_WORDS_PER_RUN = 24
const RUN_INTERVAL_MS = 3_000
const MAX_IN_FLIGHT_BATCHES = 2
const ERROR_COOLDOWN_MS = 20_000
const OFFLINE_COOLDOWN_MS = 60_000

/**
 * Warms upcoming subtitle words through the sentence-keyed Persian cache.
 * Mirrors the web hook: only instant tap modes, only while playing, two
 * parallel batches, interactive lookups pause it, failures back off.
 */
export function useWatchPrefetch(input: {
  cues: CaptionCue[] | null
  time: number
  tap: SubtitleTap
  videoKey: string | null
  playing: boolean
  queue: QueueItem[]
}): void {
  const { profile, settings } = useApp()
  const inFlightRef = useRef(new Set<string>())
  const batchesInFlightRef = useRef(0)
  const lastRunRef = useRef(0)
  const cooldownUntilRef = useRef(0)

  useEffect(() => {
    lastRunRef.current = 0
    cooldownUntilRef.current = 0
  }, [input.videoKey])

  useEffect(() => {
    const { cues, time, tap, videoKey, playing, queue } = input
    if (!profile || !settings.prefetchPersian || tap === 'queue' || !cues || !videoKey || !playing)
      return
    const now = Date.now()
    if (now < cooldownUntilRef.current) return
    if (now - lastRunRef.current < RUN_INTERVAL_MS) return
    if (!prefetchMayRun(now)) return
    if (batchesInFlightRef.current >= MAX_IN_FLIGHT_BATCHES) return
    lastRunRef.current = now

    const model = settings.bubbleModel
    const minLevel = settings.prefetchMinLevel
    const lookaheadMinutes = settings.prefetchLookaheadMinutes
    const queued = new Set<string>()
    for (const item of queue) {
      if (item.persianModel !== model) continue
      const reusable =
        item.persianStatus === 'ready' ||
        item.persianStatus === 'loading' ||
        (typeof item.persian === 'string' && item.persianSentence === item.sentence)
      if (!reusable) continue
      queued.add(persianCacheKey(item.infinitive ?? item.surface, item.sentence))
    }

    let cancelled = false
    const candidates = planPrefetchWords({
      cues,
      time,
      lookaheadMinutes,
      minLevel,
      maxWords: MAX_WORDS_PER_RUN,
      levelOf: readPersianLevel,
      include: (candidate) => {
        if (inFlightRef.current.has(candidate.key)) return false
        return !queued.has(candidate.key)
      },
    })
    if (candidates.length === 0) return

    const batches: PrefetchCandidate[][] = []
    for (let index = 0; index < candidates.length; index += BATCH_SIZE) {
      batches.push(candidates.slice(index, index + BATCH_SIZE))
    }

    async function runBatch(batch: PrefetchCandidate[]): Promise<void> {
      batchesInFlightRef.current += 1
      for (const candidate of batch) inFlightRef.current.add(candidate.key)
      try {
        const response = await requestPersianBatch(profile!.id, {
          words: batch.map((candidate) => candidate.selection),
          contexts: batch.map((candidate) => candidate.sentence),
          cues: batch.map((candidate) => candidate.cue),
          model,
          batchIndex: nextPrefetchSlot(),
        })
        if (cancelled) return
        const items = response.items ?? []
        if (items.length === 0) {
          cooldownUntilRef.current = Date.now() + ERROR_COOLDOWN_MS
          return
        }
        const { levels, accepted } = readPersianBatch(batch, items, minLevel)
        if (levels.length > 0) void writePersianLevels(levels)
        if (accepted.length > 0) {
          await writePersianCacheMany(
            videoKey,
            accepted.map(({ candidate, persian, persianNote, lemma, formNote }) => ({
              selection: candidate.selection,
              sentence: candidate.sentence,
              result: {
                persian,
                persianNote,
                lemma,
                formNote,
                source: 'ai' as const,
              } satisfies CachedPersian,
              model,
            })),
          )
        }
      } catch (error) {
        if (error instanceof ApiError && error.code === 'rate_limited') {
          cooldownUntilRef.current = Date.now() + 30_000
        } else if (error instanceof TypeError) {
          cooldownUntilRef.current = Date.now() + OFFLINE_COOLDOWN_MS
        } else {
          cooldownUntilRef.current = Date.now() + ERROR_COOLDOWN_MS
        }
      } finally {
        for (const candidate of batch) inFlightRef.current.delete(candidate.key)
        batchesInFlightRef.current = Math.max(0, batchesInFlightRef.current - 1)
      }
    }

    const room = Math.max(0, MAX_IN_FLIGHT_BATCHES - batchesInFlightRef.current)
    if (room === 0) return
    void Promise.all(batches.slice(0, room).map(runBatch))
    return () => {
      cancelled = true
    }
  }, [
    input,
    input.cues,
    input.playing,
    input.queue,
    input.tap,
    input.time,
    input.videoKey,
    profile,
    settings.bubbleModel,
    settings.prefetchLookaheadMinutes,
    settings.prefetchMinLevel,
    settings.prefetchPersian,
  ])
}

export { describeApiError, readPersianCache }

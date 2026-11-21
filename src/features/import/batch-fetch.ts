import {
  findMissingWords,
  type AiInvalidWord,
  type AiSlot,
  type AiWord,
} from '@wortschatz/shared'
import { ApiError } from '@/lib/api'

/** One batch that came back with nothing usable, kept with its reason. */
export interface BatchFailure {
  batchIndex: number
  words: string[]
  error: unknown
  slot?: AiSlot
}

/** One model entry the worker rejected while its siblings passed. */
export interface InvalidReport {
  batchIndex: number
  index: number
  lemma: string | null
  message: string
}

export interface BatchOutcome {
  found: AiWord[]
  missed: string[]
  failures: BatchFailure[]
  invalid: InvalidReport[]
  notices: string[]
}

export interface BatchRunnerOptions {
  queue: string[]
  batchSize?: number
  model?: string
  keyOffset?: number
  send: (request: Record<string, unknown>) => Promise<{
    words: AiWord[]
    invalid?: AiInvalidWord[]
    slot?: AiSlot
  }>
  makeRequest?: (
    batch: string[],
    index: number,
    batchCount: number,
    keyOffset: number,
    model: string | undefined,
  ) => Record<string, unknown>
  onProgress?: (done: number, total: number, waitSeconds: number | null) => void
  isAborted?: () => boolean
}

const BATCH_SIZE = 5
const MAX_BACKOFF_WAITS = 3
const FALLBACK_WAIT_SECONDS = 20

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function waitSecondsFor(error: unknown): number | null {
  if (error instanceof ApiError && error.code === 'rate_limited') {
    return FALLBACK_WAIT_SECONDS
  }
  return null
}

/**
 * Sends one word list in small batches, one at a time. Every failed batch is
 * recorded with its reason; rate-limited batches wait visibly up to three
 * times. Nothing is retried silently.
 */
export async function runBatches(options: BatchRunnerOptions): Promise<BatchOutcome> {
  const { queue, batchSize = BATCH_SIZE, model, send, makeRequest, onProgress, isAborted } = options
  const keyOffset = options.keyOffset ?? Math.floor(Math.random() * 4096)
  const batches: string[][] = []
  for (let i = 0; i < queue.length; i += batchSize) batches.push(queue.slice(i, i + batchSize))

  const found: AiWord[] = []
  const missed: string[] = []
  const failures: BatchFailure[] = []
  const invalid: InvalidReport[] = []
  const notices: string[] = []
  let waitsUsed = 0

  onProgress?.(0, batches.length, null)
  for (const [index, batch] of batches.entries()) {
    if (isAborted?.()) break
    onProgress?.(index, batches.length, null)
    let answered = false
    while (!answered) {
      if (isAborted?.()) break
      try {
        const answer = await send(
          makeRequest
            ? makeRequest(batch, index, batches.length, keyOffset, model)
            : {
                task: 'generate',
                model,
                words: batch,
                batchIndex: index,
                batchCount: batches.length,
                keyOffset,
              },
        )
        if (isAborted?.()) break
        answered = true
        found.push(...answer.words)
        for (const entry of answer.invalid ?? []) {
          invalid.push({
            batchIndex: index,
            index: entry.index,
            lemma: entry.lemma,
            message: entry.message,
          })
        }
        if (answer.slot && answer.slot.tried.length > 1) {
          notices.push(
            `Batch ${index + 1} was answered by key ${answer.slot.index + 1} of ${answer.slot.count} after trying ${answer.slot.tried.length} keys.`,
          )
        }
        if (answer.words.length === 0) {
          failures.push({ batchIndex: index, words: batch, error: null, slot: answer.slot })
          missed.push(...batch)
        } else {
          missed.push(...findMissingWords(batch, answer.words.map((word) => word.lemma)))
        }
      } catch (error) {
        const wait = waitsUsed < MAX_BACKOFF_WAITS ? waitSecondsFor(error) : null
        if (wait !== null) {
          waitsUsed += 1
          for (let left = wait; left > 0; left -= 1) {
            if (isAborted?.()) break
            onProgress?.(index, batches.length, left)
            await sleep(1000)
          }
          continue
        }
        answered = true
        failures.push({ batchIndex: index, words: batch, error })
        missed.push(...batch)
      }
    }
    onProgress?.(index + 1, batches.length, null)
  }
  return { found, missed, failures, invalid, notices }
}

/** Lemmas behind validation-rejected entries, de-duplicated in first-seen order. */
export function invalidRetryWords(invalid: InvalidReport[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const entry of invalid) {
    const lemma = entry.lemma?.trim()
    if (!lemma || seen.has(lemma)) continue
    seen.add(lemma)
    out.push(lemma)
  }
  return out
}

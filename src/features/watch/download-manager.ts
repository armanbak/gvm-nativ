import { useEffect, useState, useSyncExternalStore } from 'react'
import { Platform } from 'react-native'
import type { CaptionCue, YoutubeVideoSummary } from '@wortschatz/shared'
import { Directory, File, Paths, type DownloadPauseState } from 'expo-file-system'
import { describeApiError } from '@/lib/api'
import {
  deleteQueuedDownload,
  listQueuedDownloads,
  upsertQueuedDownload,
  type QueuedDownloadOptionItags,
  type QueuedDownloadPart,
  type QueuedLocalSource,
} from '@/lib/download-queue'
import { fetchCaptions } from '@/lib/videos'
import {
  copyIntoDownloads,
  deleteVideoDownload,
  downloadDestination,
  downloadRemoteCover,
  downloadsDirectory,
  fileSizeOf,
  generateDownloadCover,
  getVideoDownload,
  removeVideoDownloadIfFile,
  saveVideoDownload,
  updateVideoDownloadMeta,
  type VideoDownload,
} from '@/lib/downloads'
import { muxVideoAudio } from '../../../modules/video-muxer/src/VideoMuxerModule'
import { downloadWithResume } from './download-transfer'
import {
  pickAudioOption,
  pickDownloadOption,
  pickSingleFileOption,
  resolveVideoStreams,
  streamFromResolution,
  summaryFromStream,
  type DownloadStreamOption,
  type InnertubeClientName,
  type ResolvedVideoStream,
  type StreamResolution,
} from './download-api'

/**
 * Device download queue for the Watch player. One job per video, processed
 * one at a time (queued → preparing → captions → downloading → merging →
 * saving). The store is module-level so a transfer keeps running when the
 * user leaves the player, and every job is persisted (with its partial
 * files' resume states) so an interrupted download can be resumed later —
 * after a failure, a pause, or an app restart — instead of starting over.
 */

export type DownloadPhase =
  | 'queued'
  | 'preparing'
  | 'captions'
  | 'downloading'
  | 'merging'
  | 'saving'
  | 'paused'
  | 'done'
  | 'error'

/** One transfer track of a job (a whole file, or one side of an adaptive pair). */
export type DownloadJobPart = QueuedDownloadPart

export interface DownloadJob {
  key: string
  userId: string
  kind: 'youtube' | 'local' | 'audio'
  video: YoutubeVideoSummary
  /** An attached (or already fetched) track to save with the video. */
  cues: CaptionCue[] | null
  /** Remembered so Retry keeps the quality the reader picked. */
  qualityLabel: string | null
  preferredQuality: string | null
  phase: DownloadPhase
  bytesWritten: number
  totalBytes: number
  error: string | null
  /** Partial-file tracks; kept across pauses/failures for resuming. */
  parts: DownloadJobPart[]
  /** Final file this job is downloading/merging into, once chosen. */
  destinationUri: string | null
  /** Stream identity picked at enqueue time, to re-pick it on resume. */
  optionItags: QueuedDownloadOptionItags | null
  /** Source details for local-file copies (so a paused copy can resume). */
  localSource: QueuedLocalSource | null
  /** Enqueue time (ms), for queue order. */
  queuedAt: number
}

/** Phases where the runner is actively working on the job. */
const RUNNING_PHASES: DownloadPhase[] = [
  'preparing',
  'captions',
  'downloading',
  'merging',
  'saving',
]

const ACTIVE_PHASES: DownloadPhase[] = ['queued', ...RUNNING_PHASES]

const jobs = new Map<string, DownloadJob>()
const controllers = new Map<string, AbortController>()
/** Guards the async "is it already saved?" check against a double tap. */
const starting = new Set<string>()
/** Jobs the user paused (or the runner stopped) mid-transfer: keep partials. */
const pauseRequested = new Set<string>()
/** Jobs cancelled while running: hidden at once, cleaned up when the run unwinds. */
const cancelledKeys = new Set<string>()
const listeners = new Set<() => void>()
let revision = 0
let snapshot: DownloadJob[] = []
let runningKey: string | null = null
let queueLoadPromise: Promise<void> | null = null
const lastPersistAt = new Map<string, number>()

function publish(): void {
  snapshot = [...jobs.values()].filter((job) => !cancelledKeys.has(job.key))
  for (const listener of listeners) listener()
}

function bump(): void {
  revision += 1
  publish()
}

function updateJob(key: string, patch: Partial<DownloadJob>): void {
  const current = jobs.get(key)
  if (!current) return
  jobs.set(key, { ...current, ...patch })
  publish()
  // Phase changes are never throttled away: they decide what survives a restart.
  persistJob(key, patch.phase !== undefined)
}

/** Writes the job's queue row (throttled unless forced). Fire-and-forget. */
function persistJob(key: string, force = false): void {
  const job = jobs.get(key)
  if (!job) return
  const now = Date.now()
  if (!force && now - (lastPersistAt.get(key) ?? 0) < 2_000) return
  lastPersistAt.set(key, now)
  void upsertQueuedDownload({
    userId: job.userId,
    videoId: job.video.videoId,
    kind: job.kind,
    video: job.video,
    cues: job.cues,
    qualityLabel: job.qualityLabel,
    preferredQuality: job.preferredQuality,
    phase: job.phase === 'done' ? 'paused' : job.phase,
    bytesWritten: job.bytesWritten,
    totalBytes: job.totalBytes,
    error: job.error,
    parts: job.parts,
    destinationUri: job.destinationUri,
    optionItags: job.optionItags,
    localSource: job.localSource,
    createdAt: new Date(job.queuedAt).toISOString(),
    updatedAt: new Date().toISOString(),
  }).catch(() => undefined)
}

function persistJobNow(key: string): void {
  persistJob(key, true)
}

function removePersistedJob(job: DownloadJob): void {
  void deleteQueuedDownload(job.userId, job.video.videoId).catch(() => undefined)
}

function deleteFileQuietly(uri: string | null | undefined): void {
  if (!uri) return
  try {
    const file = new File(uri)
    if (file.exists) file.delete()
  } catch {
    /* best-effort cleanup */
  }
}

/** Deletes a job's partial/destination files (never a saved download row's). */
function discardJobFiles(job: DownloadJob): void {
  for (const part of job.parts) deleteFileQuietly(part.fileUri)
  deleteFileQuietly(job.destinationUri)
}

/** Clears a job's partials so its next run downloads from zero. */
function discardParts(key: string): void {
  const job = jobs.get(key)
  if (!job || job.parts.length === 0) {
    if (job) updateJob(key, { destinationUri: null })
    return
  }
  discardJobFiles(job)
  updateJob(key, { parts: [], destinationUri: null, bytesWritten: 0, totalBytes: 0 })
  persistJobNow(key)
}

/**
 * Loads persisted queue rows into the store once. Jobs that were mid-transfer
 * when the app died become paused (resumable); queued jobs stay queued and
 * the runner picks them up.
 */
export function loadDownloadQueue(): Promise<void> {
  if (queueLoadPromise) return queueLoadPromise
  queueLoadPromise = (async () => {
    try {
      const rows = await listQueuedDownloads()
      for (const row of rows) {
        const key = jobKey(row.userId, row.videoId)
        if (jobs.has(key)) continue
        const interrupted = RUNNING_PHASES.includes(row.phase)
        jobs.set(key, {
          key,
          userId: row.userId,
          kind: row.kind,
          video: row.video,
          cues: row.cues,
          qualityLabel: row.qualityLabel,
          preferredQuality: row.preferredQuality,
          phase: interrupted ? 'paused' : row.phase,
          bytesWritten: row.bytesWritten,
          totalBytes: row.totalBytes,
          error:
            row.error ??
            (interrupted ? 'Download interrupted. Resume it when you are ready.' : null),
          parts: row.parts,
          destinationUri: row.destinationUri,
          optionItags: row.optionItags,
          localSource: row.localSource,
          queuedAt: Date.parse(row.createdAt) || Date.now(),
        })
      }
      if (rows.length > 0) publish()
      pumpQueue()
    } catch {
      queueLoadPromise = null
    }
  })()
  return queueLoadPromise
}

function jobKey(userId: string, videoId: string): string {
  return `${userId}:${videoId}`
}

function isActive(job: DownloadJob | undefined): boolean {
  return job !== undefined && ACTIVE_PHASES.includes(job.phase)
}

/** A cancelled transfer must never mutate the job that replaced it. */
function ownsJob(key: string, controller: AbortController): boolean {
  return controllers.get(key) === controller
}

/**
 * Deletes a row only while it still points at this transfer's file. A retry
 * may already have saved its own row, and that row must survive.
 */
async function discardOwnedRow(
  profileId: string,
  videoId: string,
  fileUri: string,
): Promise<void> {
  const removed = await removeVideoDownloadIfFile(
    profileId,
    videoId,
    fileUri,
  ).catch(() => false)
  if (removed) bump()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function getRevision(): number {
  return revision
}

function getJobs(): DownloadJob[] {
  return snapshot
}

export function useDownloadRevision(): number {
  return useSyncExternalStore(subscribe, getRevision, getRevision)
}

export function useDownloadJobs(): DownloadJob[] {
  useEffect(() => {
    void loadDownloadQueue()
  }, [])
  return useSyncExternalStore(subscribe, getJobs, getJobs)
}

/**
 * Starts the oldest queued job when the runner is idle. Jobs run one at a
 * time, in enqueue order; a paused/failed job never blocks the ones behind it.
 */
function pumpQueue(): void {
  if (runningKey) return
  const next = [...jobs.values()]
    .filter((job) => job.phase === 'queued')
    .sort((a, b) => a.queuedAt - b.queuedAt)[0]
  if (!next) return
  runningKey = next.key
  void runQueuedJob(next.key).finally(() => {
    if (runningKey === next.key) runningKey = null
    pumpQueue()
  })
}

async function runQueuedJob(key: string): Promise<void> {
  const job = jobs.get(key)
  if (!job || job.phase !== 'queued') {
    if (runningKey === key) runningKey = null
    return
  }
  const controller = new AbortController()
  controllers.set(key, controller)
  try {
    if (job.kind === 'local') await runLocalJob(key, controller)
    else await runStreamJob(key, controller, job.kind === 'audio')
  } catch {
    // run*Job handle their own failures (paused with partials kept); this is
    // only a safety net so the runner never wedges on an unexpected throw.
    if (ownsJob(key, controller)) {
      controllers.delete(key)
      pauseRequested.delete(key)
      updateJob(key, { phase: 'paused', error: 'This download could not be finished.' })
      persistJobNow(key)
    }
  } finally {
    if (controllers.get(key) === controller) controllers.delete(key)
  }
}

/** Streams a job's identity for re-picking the same option on resume. */
function optionItagsOf(option: DownloadStreamOption): QueuedDownloadOptionItags {
  return {
    kind: option.kind,
    itag: option.itag,
    videoItag: option.videoItag,
    audioItag: option.audioItag,
  }
}

function throwIfPauseRequested(key: string): void {
  if (pauseRequested.has(key)) throw new Error('Download cancelled.')
}

/**
 * Builds the resume state for one part from the bytes already on disk.
 * Android resume data is just an offset, so a fresh URL (re-resolved on
 * resume, since signed URLs expire) can be combined with the local offset.
 * Elsewhere the captured native pause state is used as-is.
 */
function buildResumeState(
  part: DownloadJobPart,
  url: string,
  userAgent: string,
): DownloadPauseState | null {
  let size = 0
  try {
    const file = new File(part.fileUri)
    size = file.exists ? (file.info().size ?? 0) : 0
  } catch {
    size = 0
  }
  if (size <= 0) return null
  part.bytesWritten = size
  if (part.totalBytes > 0 && size >= part.totalBytes) {
    part.done = true
    return null
  }
  if (Platform.OS === 'android') {
    return {
      url,
      fileUri: part.fileUri,
      isDirectory: false,
      headers: { 'user-agent': userAgent },
      resumeData: String(size),
    }
  }
  return part.pauseState
}

function partDoneOnDisk(part: DownloadJobPart): boolean {
  if (!part.done) return false
  try {
    const file = new File(part.fileUri)
    return file.exists && (file.info().size ?? 0) > 0
  } catch {
    return false
  }
}

export function jobPercent(job: DownloadJob | null): number {
  if (!job || job.totalBytes <= 0) return 0
  return Math.min(1, Math.max(0, job.bytesWritten / job.totalBytes))
}

function localVideoSummary(name: string, videoId: string, durationSeconds: number | null): YoutubeVideoSummary {
  return {
    videoId,
    title: name,
    channelId: null,
    channelTitle: 'Your file',
    channelAvatarUrl: null,
    thumbnailUrl: '',
    durationText: null,
    durationSeconds,
    viewCountText: null,
    publishedText: null,
    publishedAt: null,
  }
}

export interface PreparedYouTubeDownload {
  resolution: StreamResolution
  option: DownloadStreamOption
}

/**
 * Enqueues a YouTube video (plus its German captions) in the download queue.
 * Passing `cues` saves a track the reader already attached instead of
 * fetching one. `prepared` is a quality the picker already resolved; its
 * stream identity is remembered so a resumed run re-picks the same quality.
 * Without it the best available quality (or `preferredQuality`) is used.
 * Re-starting a paused/failed download resumes it from its partial files.
 */
export async function startYouTubeDownload(
  profileId: string,
  video: YoutubeVideoSummary,
  cues?: CaptionCue[],
  prepared?: PreparedYouTubeDownload | null,
  preferredQuality?: string | null,
): Promise<void> {
  const key = jobKey(profileId, video.videoId)
  await loadDownloadQueue()
  const queued = jobs.get(key)
  if (queued) {
    if (isActive(queued)) return
    if (cues && !queued.cues) updateJob(key, { cues })
    resumeDownload(profileId, video.videoId)
    return
  }
  if (starting.has(key)) return
  starting.add(key)
  try {
    const existing = await getVideoDownload(profileId, video.videoId).catch(() => null)
    if (existing) {
      // A row whose file was cleared by the OS is not a saved video.
      try {
        if (new File(existing.fileUri).exists) {
          bump()
          return
        }
      } catch {
        /* fall through and replace the broken row */
      }
      await deleteVideoDownload(profileId, video.videoId).catch(() => null)
    }
  } finally {
    starting.delete(key)
  }
  if (jobs.has(key)) return

  const qualityLabel = prepared?.option.qualityLabel ?? preferredQuality ?? null
  jobs.set(key, {
    key,
    userId: profileId,
    kind: 'youtube',
    video,
    cues: cues ?? null,
    qualityLabel,
    preferredQuality: preferredQuality ?? qualityLabel,
    phase: 'queued',
    bytesWritten: 0,
    totalBytes: 0,
    error: null,
    parts: [],
    destinationUri: null,
    optionItags: prepared ? optionItagsOf(prepared.option) : null,
    localSource: null,
    queuedAt: Date.now(),
  })
  publish()
  persistJobNow(key)
  pumpQueue()
}

/**
 * Enqueues an audio-only download of a YouTube video (sound track + German
 * captions, no picture). Stored under an `audio:`-prefixed videoId so it
 * sits alongside — never instead of — a video download of the same clip.
 */
export async function startAudioDownload(
  profileId: string,
  video: YoutubeVideoSummary,
  cues?: CaptionCue[],
  prepared?: PreparedYouTubeDownload | null,
): Promise<void> {
  const audioVideoId = `audio:${video.videoId}`
  const key = jobKey(profileId, audioVideoId)
  await loadDownloadQueue()
  const queued = jobs.get(key)
  if (queued) {
    if (isActive(queued)) return
    if (cues && !queued.cues) updateJob(key, { cues })
    resumeDownload(profileId, audioVideoId)
    return
  }
  if (starting.has(key)) return
  starting.add(key)
  try {
    const existing = await getVideoDownload(profileId, audioVideoId).catch(() => null)
    if (existing) {
      try {
        if (new File(existing.fileUri).exists) {
          bump()
          return
        }
      } catch {
        /* fall through and replace the broken row */
      }
      await deleteVideoDownload(profileId, audioVideoId).catch(() => null)
    }
  } finally {
    starting.delete(key)
  }
  if (jobs.has(key)) return

  jobs.set(key, {
    key,
    userId: profileId,
    kind: 'audio',
    video: { ...video, videoId: audioVideoId },
    cues: cues ?? null,
    qualityLabel: 'Audio',
    preferredQuality: 'Audio',
    phase: 'queued',
    bytesWritten: 0,
    totalBytes: 0,
    error: null,
    parts: [],
    destinationUri: null,
    optionItags: prepared ? optionItagsOf(prepared.option) : null,
    localSource: null,
    queuedAt: Date.now(),
  })
  publish()
  persistJobNow(key)
  pumpQueue()
}

/**
 * Runs one queued stream job: resolve → captions → transfer → save.
 * Audio-only jobs download just the sound track of the same video; their
 * row lives under an `audio:`-prefixed videoId so a video download of the
 * same clip keeps its own row.
 */
async function runStreamJob(
  key: string,
  controller: AbortController,
  audioOnly = false,
): Promise<void> {
  const job0 = jobs.get(key)
  if (!job0) return
  const profileId = job0.userId
  const video = job0.video
  const videoId = video.videoId.startsWith('audio:')
    ? video.videoId.slice('audio:'.length)
    : video.videoId
  const downloadVideoId = audioOnly ? `audio:${videoId}` : videoId
  const summaryFor = (stream: ResolvedVideoStream) =>
    audioOnly
      ? { ...summaryFromStream(videoId, stream), videoId: downloadVideoId }
      : summaryFromStream(videoId, stream)

  try {
    updateJob(key, { phase: 'preparing', error: null })
    // Resolve the stream on this phone: the returned URL is bound to the
    // phone's IP, so expo-file-system can fetch it directly. Always resolve
    // fresh on (re)run — signed URLs expire, and a resume needs a live one.
    let resolution = await resolveVideoStreams(videoId)
    throwIfPauseRequested(key)
    // The original resolution keeps its progressive stream even after a retry
    // swaps in another client's adaptive-only response.
    const initialResolution = resolution
    // Prefer the exact stream picked at enqueue time (same quality on
    // resume); partial files only stay usable when the streams match.
    let picked: ResolvedVideoStream | null = null
    const wanted = jobs.get(key)?.optionItags ?? null
    if (wanted) {
      const matched = resolution.options.find(
        (candidate) =>
          candidate.kind === wanted.kind &&
          candidate.itag === wanted.itag &&
          candidate.videoItag === wanted.videoItag &&
          candidate.audioItag === wanted.audioItag,
      )
      if (matched) picked = streamFromResolution(resolution, matched)
    }
    if (!picked) {
      const current = jobs.get(key)
      if (current && current.parts.length > 0) discardParts(key)
      const preferred = jobs.get(key)?.preferredQuality ?? jobs.get(key)?.qualityLabel
      const option = audioOnly
        ? pickAudioOption(resolution.options)
        : pickDownloadOption(resolution.options, preferred)
      if (!option) {
        throw new Error(
          audioOnly
            ? 'YouTube did not offer a downloadable audio stream for this item.'
            : 'YouTube did not offer a downloadable video for this item.',
        )
      }
      picked = streamFromResolution(resolution, option)
    }
    let stream: ResolvedVideoStream = picked
    if (!ownsJob(key, controller)) {
      cleanupCancelledJob(key)
      return
    }
    throwIfPauseRequested(key)
    updateJob(key, {
      phase: 'captions',
      video: summaryFor(stream),
      qualityLabel: audioOnly ? 'Audio' : stream.qualityLabel,
      optionItags: optionItagsOf(stream.option),
      totalBytes: audioOnly
        ? (stream.option.audioContentLength ?? 0)
        : (stream.contentLength ?? 0),
    })

    // Captions fetched on an earlier run are persisted on the job, so a
    // resume never refetches (or replaces an attached track).
    let savedCues = jobs.get(key)?.cues ?? null
    if (!savedCues) {
      try {
        const captions = await fetchCaptions(profileId, videoId)
        savedCues = captions.track.cues
      } catch {
        // A video without German captions is still worth keeping for listening;
        // the player explains that no subtitle cues were saved.
        savedCues = []
      }
      if (!ownsJob(key, controller)) {
        cleanupCancelledJob(key)
        return
      }
      throwIfPauseRequested(key)
      updateJob(key, { cues: savedCues })
      persistJobNow(key)
    }
    // The user may have paused/cancelled while the captions were loading.
    if (!ownsJob(key, controller)) {
      cleanupCancelledJob(key)
      return
    }
    throwIfPauseRequested(key)

    updateJob(key, {
      phase: 'downloading',
      totalBytes: audioOnly
        ? (stream.option.audioContentLength ?? 0)
        : (stream.contentLength ?? 0),
    })

    let file: File | null = null
    let lastError: unknown = null
    for (let attempt = 0; attempt < 3 && !file; attempt += 1) {
      try {
        file = await transferStream(key, controller, stream, audioOnly)
      } catch (error) {
        if (controller.signal.aborted) throw error
        if (!isForbidden(error)) throw error
        lastError = error
        // Partials stay on disk: only a stream *change* below discards them,
        // because bytes from one stream cannot continue another.

        // A refusal is tied to the identity that issued the URL, so ask the
        // other client for a fresh URL of the same quality before giving up.
        if (attempt === 0) {
          const retried = await retryOnOtherClient(videoId, stream)
          if (retried) {
            resolution = retried.resolution
            stream = retried.stream
            if (!partsMatchStream(jobs.get(key)?.parts ?? [], stream, audioOnly)) discardParts(key)
            updateJob(key, {
              phase: 'downloading',
              video: summaryFor(stream),
              qualityLabel: audioOnly ? 'Audio' : stream.qualityLabel,
              optionItags: optionItagsOf(stream.option),
              totalBytes:
                (audioOnly ? stream.option.audioContentLength : stream.contentLength) ??
                jobs.get(key)?.totalBytes ??
                0,
            })
            continue
          }
        }

        // Audio-only jobs have no progressive fallback (that would download
        // the picture too) — pause instead and let a later resume retry.
        if (audioOnly) throw error

        // YouTube refuses adaptive URLs from clients that cannot present a PO
        // token; the progressive 360p file is exempt. Falling back keeps the
        // download useful instead of failing the whole job.
        const fallback =
          progressiveFallback(initialResolution, stream) ??
          progressiveFallback(resolution, stream)
        if (!fallback) throw error
        stream = fallback
        discardParts(key)
        updateJob(key, {
          phase: 'downloading',
          video: summaryFor(stream),
          qualityLabel: stream.qualityLabel,
          optionItags: optionItagsOf(stream.option),
          bytesWritten: 0,
          totalBytes: stream.contentLength ?? 0,
        })
      }
    }
    if (!file) {
      throw lastError ?? new Error('This video could not be downloaded.')
    }

    // A cancelled transfer can still finish between the abort and the native
    // callback. Its file is stale either way.
    if (!ownsJob(key, controller)) {
      deleteFileQuietly(file.uri)
      cleanupCancelledJob(key)
      return
    }

    const size = fileSizeOf(file) ?? 0
    updateJob(key, { phase: 'saving', bytesWritten: size, totalBytes: size })
    await saveVideoDownload({
      userId: profileId,
      kind: audioOnly ? 'audio' : 'youtube',
      videoId: downloadVideoId,
      title: stream.title || video.title,
      channelId: stream.channelId ?? video.channelId,
      channelTitle: stream.channelTitle || video.channelTitle,
      thumbnailUrl: stream.thumbnailUrl || video.thumbnailUrl,
      durationSeconds: stream.durationSeconds ?? video.durationSeconds,
      fileUri: file.uri,
      fileSize: fileSizeOf(file),
      qualityLabel: audioOnly ? 'Audio' : stream.qualityLabel,
      cues: savedCues,
    })
    if (!ownsJob(key, controller)) {
      // Cancel arrived during the database write. The file and the row belong
      // to this transfer, but a retry's row must not be touched.
      deleteFileQuietly(file.uri)
      await discardOwnedRow(profileId, downloadVideoId, file.uri)
      cleanupCancelledJob(key)
      return
    }
    finishJob(key, stream.option.kind === 'adaptive' && !audioOnly)
    // Keep the cover on the phone too, so the card shows it offline. The
    // download lists backfill anything this misses (deduped by videoId).
    void downloadRemoteCover(
      profileId,
      downloadVideoId,
      stream.thumbnailUrl || video.thumbnailUrl || '',
    )
  } catch (error) {
    // A cancel owns the key now; the old failure must not delete its job or row.
    if (cancelledKeys.has(key) || !ownsJob(key, controller)) {
      cleanupCancelledJob(key)
      return
    }
    controllers.delete(key)
    const pausedByUser = pauseRequested.has(key) || controller.signal.aborted
    pauseRequested.delete(key)
    // Partials stay on disk with their resume states: the job becomes paused
    // (resumable from the queue) instead of failed-and-deleted.
    updateJob(key, {
      phase: 'paused',
      error: pausedByUser
        ? null
        : isForbidden(error)
          ? 'YouTube refused this download (HTTP 403). Resume it later, or start over in another quality.'
          : describeApiError(error, 'This video could not be downloaded.'),
    })
    persistJobNow(key)
  }
}

/** Finishes a job: drops the queue row + merge temps, removes the job. */
function finishJob(key: string, removePartFiles: boolean): void {
  const job = jobs.get(key)
  if (job) {
    if (removePartFiles) {
      for (const part of job.parts) deleteFileQuietly(part.fileUri)
    }
    removePersistedJob(job)
  }
  jobs.delete(key)
  controllers.delete(key)
  lastPersistAt.delete(key)
  bump()
}

/** Cleans up after a user-cancelled run (files, queue row, job entry). */
function cleanupCancelledJob(key: string): void {
  const job = jobs.get(key)
  if (job) {
    discardJobFiles(job)
    removePersistedJob(job)
  }
  jobs.delete(key)
  controllers.delete(key)
  cancelledKeys.delete(key)
  pauseRequested.delete(key)
  lastPersistAt.delete(key)
  bump()
}

function partsMatchStream(
  parts: DownloadJobPart[],
  stream: ResolvedVideoStream,
  audioOnly = false,
): boolean {
  if (audioOnly) {
    const single = parts.find((part) => part.role === 'single')
    return !!single && single.itag === (stream.option.audioItag ?? stream.option.itag)
  }
  if (stream.option.kind === 'adaptive') {
    const videoPart = parts.find((part) => part.role === 'video')
    const audioPart = parts.find((part) => part.role === 'audio')
    return (
      !!videoPart &&
      !!audioPart &&
      videoPart.itag === (stream.option.videoItag ?? stream.option.itag) &&
      audioPart.itag === (stream.option.audioItag ?? stream.option.itag)
    )
  }
  const single = parts.find((part) => part.role === 'single')
  return !!single && single.itag === stream.option.itag
}

function mergesDirectory(): Directory {
  const directory = new Directory(Paths.cache, 'watch-merges')
  if (!directory.exists) directory.create({ intermediates: true, idempotent: true })
  return directory
}

/**
 * Ensures the job's parts match the stream about to transfer, creating (and
 * persisting) them on first use. Existing partials are reused so a resumed
 * run continues each track from the bytes already on disk.
 */
function ensureParts(
  key: string,
  stream: ResolvedVideoStream,
  audioOnly = false,
): DownloadJobPart[] {
  let job = jobs.get(key)
  if (!job) return []
  if (job.parts.length > 0 && partsMatchStream(job.parts, stream, audioOnly)) return job.parts
  if (job.parts.length > 0) discardParts(key)
  job = jobs.get(key)
  if (!job) return []
  const destinationUri =
    job.destinationUri ??
    downloadDestination(job.video.videoId, containerExtension(stream, audioOnly)).uri
  let parts: DownloadJobPart[]
  if (audioOnly) {
    parts = [
      {
        role: 'single',
        fileUri: destinationUri,
        totalBytes: stream.option.audioContentLength ?? 0,
        bytesWritten: 0,
        done: false,
        itag: stream.option.audioItag ?? stream.option.itag,
        pauseState: null,
      },
    ]
  } else if (stream.option.kind === 'adaptive') {
    const directory = mergesDirectory()
    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    parts = [
      {
        role: 'video',
        fileUri: new File(
          directory,
          `${stream.option.videoItag ?? stream.option.itag}-${stamp}-video.${stream.option.container}`,
        ).uri,
        totalBytes: stream.option.videoContentLength ?? 0,
        bytesWritten: 0,
        done: false,
        itag: stream.option.videoItag ?? stream.option.itag,
        pauseState: null,
      },
      {
        role: 'audio',
        fileUri: new File(
          directory,
          `${stream.option.audioItag ?? stream.option.itag}-${stamp}-audio.${stream.option.container === 'webm' ? 'webm' : 'm4a'}`,
        ).uri,
        totalBytes: stream.option.audioContentLength ?? 0,
        bytesWritten: 0,
        done: false,
        itag: stream.option.audioItag ?? stream.option.itag,
        pauseState: null,
      },
    ]
  } else {
    parts = [
      {
        role: 'single',
        fileUri: destinationUri,
        totalBytes: stream.contentLength ?? 0,
        bytesWritten: 0,
        done: false,
        itag: stream.option.itag,
        pauseState: null,
      },
    ]
  }
  updateJob(key, { parts, destinationUri })
  persistJobNow(key)
  return jobs.get(key)?.parts ?? parts
}

/** A 403 from Googlevideo means this quality is refused, not that the network
 * is down, so it gets its own message and the single-file fallback. */
function isForbidden(error: unknown): boolean {
  return (
    error instanceof Error &&
    (/\bHTTP 403\b/i.test(error.message) || /forbidden/i.test(error.message))
  )
}

function containerExtension(
  stream: ResolvedVideoStream,
  audioOnly = false,
): 'mp4' | 'webm' | 'm4a' {
  if (stream.option.container === 'webm') return 'webm'
  return audioOnly ? 'm4a' : 'mp4'
}

/** Best single-file stream to use when a merged quality is refused. */
function progressiveFallback(
  resolution: StreamResolution,
  current: ResolvedVideoStream,
): ResolvedVideoStream | null {
  if (current.option.kind === 'progressive') return null
  const option = pickSingleFileOption(resolution.options)
  return option ? streamFromResolution(resolution, option) : null
}

/**
 * Re-resolves a refused quality on the other Innertube identity. YouTube ties
 * a URL to the client that asked for it, so one identity can be allowed where
 * the other is refused. Returns null when the other client offers nothing.
 */
async function retryOnOtherClient(
  videoId: string,
  current: ResolvedVideoStream,
): Promise<{ resolution: StreamResolution; stream: ResolvedVideoStream } | null> {
  const other: InnertubeClientName =
    current.option.client === 'ANDROID' ? 'VISIONOS' : 'ANDROID'
  let next: StreamResolution
  try {
    next = await resolveVideoStreams(videoId, { client: other })
  } catch {
    return null
  }
  const height = current.option.height ?? 0
  // Same height first, then the closest lower quality; never silently pick a
  // higher one the reader did not ask for.
  const option =
    next.options.find(
      (candidate) =>
        candidate.height === current.option.height &&
        candidate.kind === current.option.kind,
    ) ??
    next.options.find((candidate) => candidate.height === current.option.height) ??
    next.options.find((candidate) => (candidate.height ?? 0) <= height) ??
    next.options[0]
  if (!option) return null
  return { resolution: next, stream: streamFromResolution(next, option) }
}

function currentPart(key: string, role: DownloadJobPart['role']): DownloadJobPart | null {
  return jobs.get(key)?.parts.find((part) => part.role === role) ?? null
}

/** Persists a part's newest pause state (called on stall-pauses and failures). */
function rememberPauseState(key: string, role: DownloadJobPart['role'], state: DownloadPauseState | null): void {
  const part = currentPart(key, role)
  if (!part || cancelledKeys.has(key)) return
  part.pauseState = state
  persistJobNow(key)
}

/** Downloads the current stream, reusing any completed/partial parts. */
async function transferStream(
  key: string,
  controller: AbortController,
  stream: ResolvedVideoStream,
  audioOnly = false,
): Promise<File> {
  const parts = ensureParts(key, stream, audioOnly)
  if (!audioOnly && stream.option.kind === 'adaptive') {
    return downloadAndMerge(key, controller, stream)
  }
  const part = parts.find((entry) => entry.role === 'single') ?? parts[0]
  if (!part) throw new Error('This download has no transfer track.')
  if (partDoneOnDisk(part)) return new File(part.fileUri)
  if (audioOnly) {
    const audioUrl = stream.option.audioUrl
    if (!audioUrl) throw new Error('This quality has no audio track to download.')
    return downloadProgressive(key, controller, stream, part, audioUrl)
  }
  return downloadProgressive(key, controller, stream, part)
}

/** Single-file transfer with throttled progress reports and resume support. */
async function downloadProgressive(
  key: string,
  controller: AbortController,
  stream: ResolvedVideoStream,
  part: DownloadJobPart,
  url: string = stream.url,
): Promise<File> {
  const destination = new File(part.fileUri)
  let lastPublish = 0
  let seenTotal = part.totalBytes
  const file = await downloadWithResume({
    url,
    destination,
    // Googlevideo accepts the stream with the same client identity that
    // resolved it; a bare request can occasionally be refused.
    headers: { 'user-agent': stream.userAgent },
    signal: controller.signal,
    initialPauseState: buildResumeState(part, url, stream.userAgent),
    onPauseState: (state) => rememberPauseState(key, 'single', state),
    onProgress: ({ bytesWritten, totalBytes }) => {
      if (totalBytes > 0) seenTotal = totalBytes
      const current = currentPart(key, 'single')
      if (current) {
        current.bytesWritten = bytesWritten
        if (totalBytes > 0) current.totalBytes = totalBytes
      }
      if (!ownsJob(key, controller)) return
      const now = Date.now()
      // Progress is shown in two places; four updates a second is plenty and
      // keeps the player tree from re-rendering on every native byte report.
      if (now - lastPublish < 400 && bytesWritten !== totalBytes) return
      lastPublish = now
      // Native progress can report an unknown total; do not erase the
      // content length resolved from the stream header in that case.
      updateJob(
        key,
        totalBytes > 0 ? { bytesWritten, totalBytes } : { bytesWritten },
      )
    },
  })
  const done = currentPart(key, 'single')
  if (done) {
    done.done = true
    if (seenTotal > 0) done.totalBytes = seenTotal
    done.bytesWritten = seenTotal || done.bytesWritten
  }
  persistJobNow(key)
  return file
}

/**
 * Downloads the separate picture and sound tracks, then lets the native muxer
 * combine them into the final file. Both transfers share one abort signal so
 * cancelling (or one failing track) stops the other. Completed tracks are
 * skipped on resume; partial tracks continue from the bytes on disk, and the
 * track files are only deleted once the merged file is saved (or the job is
 * discarded).
 */
async function downloadAndMerge(
  key: string,
  controller: AbortController,
  stream: ResolvedVideoStream,
): Promise<File> {
  const option = stream.option
  if (!option.videoUrl || !option.audioUrl) {
    throw new Error('This quality is missing its video or audio stream.')
  }
  const job = jobs.get(key)
  if (!job?.destinationUri) throw new Error('This download has no destination yet.')
  const destination = new File(job.destinationUri)
  const parts = ensureParts(key, stream)
  const videoPart = parts.find((part) => part.role === 'video')
  const audioPart = parts.find((part) => part.role === 'audio')
  if (!videoPart || !audioPart) throw new Error('This download is missing a track.')
  const videoFile = new File(videoPart.fileUri)
  const audioFile = new File(audioPart.fileUri)
  const safeId = job.video.videoId.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 32) || 'video'
  const mergedFile = new File(
    mergesDirectory(),
    `${option.itag}-${safeId}-merged.${option.container}`,
  )

  const linked = new AbortController()
  const abort = () => linked.abort()
  controller.signal.addEventListener('abort', abort)

  const videoProgress = { written: videoPart.bytesWritten, total: videoPart.totalBytes }
  const audioProgress = { written: audioPart.bytesWritten, total: audioPart.totalBytes }
  let lastPublish = 0
  function publishProgress(): void {
    if (!ownsJob(key, controller)) return
    const now = Date.now()
    const written = videoProgress.written + audioProgress.written
    const reportedTotal = videoProgress.total + audioProgress.total
    const total = stream.contentLength ?? reportedTotal
    if (now - lastPublish < 400 && written !== total) return
    lastPublish = now
    updateJob(key, total > 0 ? { bytesWritten: written, totalBytes: total } : { bytesWritten: written })
  }

  function runPart(
    part: DownloadJobPart,
    url: string,
    file: File,
    progress: { written: number; total: number },
  ): Promise<File> {
    if (partDoneOnDisk(part)) return Promise.resolve(file)
    return downloadWithResume({
      url,
      destination: file,
      headers: { 'user-agent': stream.userAgent },
      signal: linked.signal,
      initialPauseState: buildResumeState(part, url, stream.userAgent),
      onPauseState: (state) => rememberPauseState(key, part.role, state),
      onProgress: ({ bytesWritten, totalBytes }) => {
        progress.written = bytesWritten
        if (totalBytes > 0) progress.total = totalBytes
        const current = currentPart(key, part.role)
        if (current) {
          current.bytesWritten = bytesWritten
          if (totalBytes > 0) current.totalBytes = totalBytes
        }
        publishProgress()
      },
    }).then((result) => {
      const current = currentPart(key, part.role)
      if (current) {
        current.done = true
        if (progress.total > 0) current.totalBytes = progress.total
        current.bytesWritten = progress.total || current.bytesWritten
      }
      persistJobNow(key)
      return result
    })
  }

  try {
    await Promise.all([
      runPart(videoPart, option.videoUrl, videoFile, videoProgress),
      runPart(audioPart, option.audioUrl, audioFile, audioProgress),
    ]).catch((error: unknown) => {
      // A failing track must stop its sibling. The parent job is not aborted,
      // so the UI still shows the real failure instead of a silent cancel.
      linked.abort()
      throw error
    })

    if (!ownsJob(key, controller)) throw new Error('Download cancelled.')
    throwIfPauseRequested(key)
    const downloadedSize = (fileSizeOf(videoFile) ?? 0) + (fileSizeOf(audioFile) ?? 0)
    updateJob(key, {
      phase: 'merging',
      bytesWritten: downloadedSize,
      totalBytes: Math.max(downloadedSize, stream.contentLength ?? 0),
    })

    // A previous attempt may have left a partial merged file behind.
    deleteFileQuietly(mergedFile.uri)
    try {
      await muxVideoAudio({
        videoUri: videoFile.uri,
        audioUri: audioFile.uri,
        outputUri: mergedFile.uri,
        container: option.container,
      })
    } catch (error) {
      deleteFileQuietly(mergedFile.uri)
      throw error
    }
    if (!ownsJob(key, controller)) throw new Error('Download cancelled.')
    throwIfPauseRequested(key)

    deleteFileQuietly(destination.uri)
    await mergedFile.move(destination)
    if (!ownsJob(key, controller)) throw new Error('Download cancelled.')
    return destination
  } finally {
    controller.signal.removeEventListener('abort', abort)
  }
}

export interface LocalDownloadInput {
  name: string
  /** Custom display name; defaults to the file name. */
  title?: string
  /** Watch group / word category the file is filed under, when assigned. */
  groupId?: string | null
  categoryId?: string | null
  uri: string
  cues: CaptionCue[]
  durationSeconds?: number | null
  sourceKey: string
}

/** Keeps a picked video file in documents so its cache URI cannot vanish. */
export async function startLocalDownload(
  profileId: string,
  input: LocalDownloadInput,
): Promise<void> {
  // video_downloads uses the same local key the player already stores queue
  // entries and subtitle layouts under, so an offline copy picks them up.
  const videoId = input.sourceKey.startsWith('local:')
    ? input.sourceKey
    : `local:${input.sourceKey}`
  const key = jobKey(profileId, videoId)
  const title = input.title?.trim() || input.name
  await loadDownloadQueue()
  const queued = jobs.get(key)
  if (queued) {
    if (isActive(queued)) return
    // A paused/failed copy resumes with the freshest details.
    updateJob(key, {
      cues: input.cues,
      localSource: {
        uri: input.uri,
        name: input.name,
        title,
        groupId: input.groupId ?? null,
        categoryId: input.categoryId ?? null,
        durationSeconds: input.durationSeconds ?? null,
        sourceKey: input.sourceKey,
      },
      video: localVideoSummary(title, videoId, input.durationSeconds ?? null),
    })
    resumeDownload(profileId, videoId)
    return
  }
  if (starting.has(key)) return
  starting.add(key)
  try {
    const existing = await getVideoDownload(profileId, videoId).catch(() => null)
    if (existing) {
      try {
        if (new File(existing.fileUri).exists) {
          // Already kept on the phone: a fresh name/category still applies,
          // without copying the file again. Only fields the caller actually
          // supplied are written, so keeping a file from the player never
          // resets a custom name back to the file name.
          const patch: Parameters<typeof updateVideoDownloadMeta>[2] = {}
          if (input.title?.trim()) patch.title = title
          if (input.groupId !== undefined) patch.groupId = input.groupId
          if (input.categoryId !== undefined) patch.categoryId = input.categoryId
          if (Object.keys(patch).length > 0) {
            await updateVideoDownloadMeta(profileId, videoId, patch).catch(() => undefined)
            bump()
          }
          return
        }
      } catch {
        /* fall through and replace the broken row */
      }
      await deleteVideoDownload(profileId, videoId).catch(() => null)
    }
  } finally {
    starting.delete(key)
  }
  if (jobs.has(key)) return

  jobs.set(key, {
    key,
    userId: profileId,
    kind: 'local',
    video: localVideoSummary(title, videoId, input.durationSeconds ?? null),
    cues: input.cues,
    qualityLabel: null,
    preferredQuality: null,
    phase: 'queued',
    bytesWritten: 0,
    totalBytes: 0,
    error: null,
    parts: [],
    destinationUri: null,
    optionItags: null,
    localSource: {
      uri: input.uri,
      name: input.name,
      title,
      groupId: input.groupId ?? null,
      categoryId: input.categoryId ?? null,
      durationSeconds: input.durationSeconds ?? null,
      sourceKey: input.sourceKey,
    },
    queuedAt: Date.now(),
  })
  publish()
  persistJobNow(key)
  pumpQueue()
}

/** Copies one queued local file into documents and saves its row. */
async function runLocalJob(key: string, controller: AbortController): Promise<void> {
  const job0 = jobs.get(key)
  if (!job0?.localSource) return
  const profileId = job0.userId
  const videoId = job0.video.videoId
  const source = job0.localSource
  try {
    updateJob(key, { phase: 'saving', error: null })
    // A copy finished by an earlier run is reused, not copied again. So is a
    // source already staged in the downloads folder at pick time (its cache
    // URI would not have survived a kill, the documents copy does).
    let copied: File | null = job0.destinationUri ? new File(job0.destinationUri) : null
    if (!copied || !copied.exists || (fileSizeOf(copied) ?? 0) === 0) {
      const sourceFile = new File(source.uri)
      const alreadyStaged =
        sourceFile.exists &&
        (fileSizeOf(sourceFile) ?? 0) > 0 &&
        sourceFile.uri.startsWith(downloadsDirectory().uri)
      copied = alreadyStaged ? sourceFile : await copyIntoDownloads(source.uri, source.name)
      updateJob(key, { destinationUri: copied.uri })
      persistJobNow(key)
    }
    if (cancelledKeys.has(key) || !ownsJob(key, controller)) {
      cleanupCancelledJob(key)
      return
    }
    if (pauseRequested.has(key)) throw new Error('Download cancelled.')
    const size = fileSizeOf(copied)
    if (size) updateJob(key, { bytesWritten: size, totalBytes: size })
    await saveVideoDownload({
      userId: profileId,
      kind: 'local',
      videoId,
      title: source.title,
      groupId: source.groupId,
      categoryId: source.categoryId,
      channelTitle: 'Your file',
      durationSeconds: source.durationSeconds,
      fileUri: copied.uri,
      fileSize: size,
      cues: jobs.get(key)?.cues ?? [],
    })
    if (!ownsJob(key, controller)) {
      deleteFileQuietly(copied.uri)
      await discardOwnedRow(profileId, videoId, copied.uri)
      cleanupCancelledJob(key)
      return
    }
    finishJob(key, false)
    // Best-effort cover frame for the list; never fails the import. The
    // list's backfill awaits this same extraction (deduped by videoId).
    void generateDownloadCover(profileId, videoId, copied.uri)
  } catch (error) {
    if (cancelledKeys.has(key) || !ownsJob(key, controller)) {
      cleanupCancelledJob(key)
      return
    }
    controllers.delete(key)
    const pausedByUser = pauseRequested.has(key) || controller.signal.aborted
    pauseRequested.delete(key)
    // The copied file (if any) stays put, so resuming only has to finish
    // whatever step failed — usually just saving the row.
    updateJob(key, {
      phase: 'paused',
      error: pausedByUser
        ? null
        : describeApiError(error, 'That video file could not be kept offline.'),
    })
    persistJobNow(key)
  }
}

/**
 * Cancels a download and discards it (partial files and queue row included).
 * A running job disappears from the queue immediately; its files are deleted
 * once the aborted run unwinds.
 */
export function cancelDownload(userId: string, videoId: string): void {
  // Wait for persisted jobs to load first, so a cancel issued before the
  // load lands cannot be undone by the load resurrecting the job.
  void loadDownloadQueue().then(() => cancelDownloadNow(userId, videoId))
}

function cancelDownloadNow(userId: string, videoId: string): void {
  const key = jobKey(userId, videoId)
  const job = jobs.get(key)
  if (!job) return
  if (controllers.has(key)) {
    cancelledKeys.add(key)
    pauseRequested.delete(key)
    controllers.get(key)?.abort()
    controllers.delete(key)
    publish()
    return
  }
  jobs.delete(key)
  cancelledKeys.delete(key)
  pauseRequested.delete(key)
  lastPersistAt.delete(key)
  discardJobFiles(job)
  removePersistedJob(job)
  bump()
}

/** Pauses a download, keeping its partial files so it can resume later. */
export function pauseDownload(userId: string, videoId: string): void {
  const key = jobKey(userId, videoId)
  const job = jobs.get(key)
  if (!job) return
  if (controllers.has(key)) {
    pauseRequested.add(key)
    controllers.get(key)?.abort()
    return
  }
  if (job.phase === 'queued') {
    updateJob(key, { phase: 'paused' })
    persistJobNow(key)
  }
}

/** Resumes a paused/failed download from its partial files, in queue order. */
export function resumeDownload(userId: string, videoId: string): void {
  void loadDownloadQueue().then(() => resumeDownloadNow(userId, videoId))
}

function resumeDownloadNow(userId: string, videoId: string): void {
  const key = jobKey(userId, videoId)
  const job = jobs.get(key)
  if (!job || isActive(job)) return
  pauseRequested.delete(key)
  cancelledKeys.delete(key)
  if (!controllers.has(key)) {
    // Keep the original enqueue position when resuming by hand.
    updateJob(key, { phase: 'queued', error: null })
    persistJobNow(key)
    pumpQueue()
  }
}

/**
 * Restarts a download from zero (partials discarded). The attached track and
 * picked quality are kept, so a restart never silently changes either.
 */
export function retryDownload(userId: string, videoId: string): void {
  void loadDownloadQueue().then(() => retryDownloadNow(userId, videoId))
}

function retryDownloadNow(userId: string, videoId: string): void {
  const key = jobKey(userId, videoId)
  const job = jobs.get(key)
  if (!job || controllers.has(key)) return
  discardParts(key)
  pauseRequested.delete(key)
  updateJob(key, { phase: 'queued', error: null })
  persistJobNow(key)
  pumpQueue()
}

export async function removeDownload(
  userId: string,
  videoId: string,
): Promise<VideoDownload | null> {
  const removed = await deleteVideoDownload(userId, videoId)
  if (removed) bump()
  return removed
}

/** Subscribes a component to one video's offline row and active job. */
export function useVideoDownload(
  profileId: string | null,
  videoId: string | null,
): { record: VideoDownload | null; job: DownloadJob | null; loading: boolean } {
  const revision = useDownloadRevision()
  const currentJobs = useDownloadJobs()
  const [record, setRecord] = useState<VideoDownload | null>(null)
  const [loadedFor, setLoadedFor] = useState<string | null>(null)
  const key = profileId && videoId ? `${profileId}:${videoId}` : null
  const job = videoId
    ? currentJobs.find((row) => row.userId === profileId && row.video.videoId === videoId) ?? null
    : null
  /** Progress publishes often; SQLite only needs a read when the job ends. */
  const activeJob = job !== null && ACTIVE_PHASES.includes(job.phase)

  useEffect(() => {
    if (!profileId || !videoId || activeJob) return
    let cancelled = false
    const requestedFor = `${profileId}:${videoId}`
    void getVideoDownload(profileId, videoId)
      .then((row) => {
        if (cancelled) return
        setRecord(row)
        setLoadedFor(requestedFor)
      })
      .catch(() => {
        if (cancelled) return
        setRecord(null)
        setLoadedFor(requestedFor)
      })
    return () => {
      cancelled = true
    }
  }, [profileId, videoId, revision, activeJob])

  // Never expose another video's row while the new lookup is in flight.
  const current = key !== null && loadedFor === key ? record : null
  return { record: current, job, loading: key !== null && loadedFor !== key }
}

import { useEffect, useState, useSyncExternalStore } from 'react'
import type { CaptionCue, YoutubeVideoSummary } from '@wortschatz/shared'
import { Directory, File, Paths } from 'expo-file-system'
import { describeApiError } from '@/lib/api'
import { fetchCaptions } from '@/lib/videos'
import {
  copyIntoDownloads,
  deleteVideoDownload,
  downloadDestination,
  fileSizeOf,
  getVideoDownload,
  removeVideoDownloadIfFile,
  saveVideoDownload,
  type VideoDownload,
} from '@/lib/downloads'
import { muxVideoAudio } from '../../../modules/video-muxer/src/VideoMuxerModule'
import { downloadWithResume } from './download-transfer'
import {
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
 * Device download queue for the Watch player. One job per video, with byte
 * progress from expo-file-system. The store is module-level so a transfer keeps
 * running when the user leaves the player and opens Downloads.
 */

export type DownloadPhase =
  | 'preparing'
  | 'captions'
  | 'downloading'
  | 'merging'
  | 'saving'
  | 'done'
  | 'error'

export interface DownloadJob {
  key: string
  userId: string
  kind: 'youtube' | 'local'
  video: YoutubeVideoSummary
  /** An attached track to save instead of re-fetching the server's captions. */
  cues?: CaptionCue[]
  /** Remembered so Retry keeps the quality the reader picked. */
  qualityLabel: string | null
  phase: DownloadPhase
  bytesWritten: number
  totalBytes: number
  error: string | null
}

const ACTIVE_PHASES: DownloadPhase[] = [
  'preparing',
  'captions',
  'downloading',
  'merging',
  'saving',
]

const jobs = new Map<string, DownloadJob>()
const controllers = new Map<string, AbortController>()
/** Guards the async "is it already saved?" check against a double tap. */
const starting = new Set<string>()
const listeners = new Set<() => void>()
let revision = 0
let snapshot: DownloadJob[] = []

function publish(): void {
  snapshot = [...jobs.values()]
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
  return useSyncExternalStore(subscribe, getJobs, getJobs)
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
 * Downloads a YouTube video plus its German captions. Passing `cues` saves a
 * track the reader already attached instead of fetching one. `prepared` is a
 * quality the picker already resolved, so choosing a quality does not resolve
 * the video twice; without it the best available quality (or the remembered
 * `preferredQuality`) is resolved here.
 */
export async function startYouTubeDownload(
  profileId: string,
  video: YoutubeVideoSummary,
  cues?: CaptionCue[],
  prepared?: PreparedYouTubeDownload | null,
  preferredQuality?: string | null,
): Promise<void> {
  const key = jobKey(profileId, video.videoId)
  if (isActive(jobs.get(key)) || starting.has(key)) return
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
  if (jobs.has(key)) jobs.delete(key)

  const controller = new AbortController()
  controllers.set(key, controller)
  jobs.set(key, {
    key,
    userId: profileId,
    kind: 'youtube',
    video,
    cues,
    qualityLabel: prepared?.option.qualityLabel ?? preferredQuality ?? null,
    phase: 'preparing',
    bytesWritten: 0,
    totalBytes: 0,
    error: null,
  })
  publish()

  let destination: ReturnType<typeof downloadDestination> | null = null
  try {
    // Resolve the stream on this phone: the returned URL is bound to the
    // phone's IP, so expo-file-system can fetch it directly.
    let resolution = prepared?.resolution ?? (await resolveVideoStreams(video.videoId))
    // The original resolution keeps its progressive stream even after a retry
    // swaps in another client's adaptive-only response.
    const initialResolution = resolution
    const option =
      prepared?.option ?? pickDownloadOption(resolution.options, preferredQuality)
    if (!option) {
      throw new Error('YouTube did not offer a downloadable video for this item.')
    }
    let stream = streamFromResolution(resolution, option)
    if (!ownsJob(key, controller)) return
    updateJob(key, {
      phase: 'captions',
      video: summaryFromStream(video.videoId, stream),
      qualityLabel: stream.qualityLabel,
      totalBytes: stream.contentLength ?? 0,
    })

    let savedCues: CaptionCue[] = cues ?? []
    if (!cues) {
      try {
        const captions = await fetchCaptions(profileId, video.videoId)
        savedCues = captions.track.cues
      } catch {
        // A video without German captions is still worth keeping for listening;
        // the player explains that no subtitle cues were saved.
        savedCues = []
      }
    }
    // The user may have cancelled while the captions were loading.
    if (!ownsJob(key, controller)) return

    updateJob(key, {
      phase: 'downloading',
      totalBytes: stream.contentLength ?? 0,
    })

    /** Downloads the current stream into the given destination file. */
    const transfer = (target: File): Promise<File> =>
      stream.option.kind === 'adaptive'
        ? downloadAndMerge(key, controller, stream, target)
        : downloadProgressive(key, controller, stream, target)

    let file: File | null = null
    let lastError: unknown = null
    for (let attempt = 0; attempt < 3 && !file; attempt += 1) {
      destination = downloadDestination(video.videoId, containerExtension(stream))
      try {
        file = await transfer(destination)
      } catch (error) {
        if (controller.signal.aborted) throw error
        if (!isForbidden(error)) throw error
        lastError = error
        try {
          if (destination.exists) destination.delete()
        } catch {
          /* the failed partial file is best-effort cleanup */
        }

        // A refusal is tied to the identity that issued the URL, so ask the
        // other client for a fresh URL of the same quality before giving up.
        if (attempt === 0) {
          const retried = await retryOnOtherClient(video.videoId, stream)
          if (retried) {
            resolution = retried.resolution
            stream = retried.stream
            updateJob(key, {
              phase: 'downloading',
              video: summaryFromStream(video.videoId, stream),
              qualityLabel: stream.qualityLabel,
              bytesWritten: 0,
              totalBytes: stream.contentLength ?? 0,
            })
            continue
          }
        }

        // YouTube refuses adaptive URLs from clients that cannot present a PO
        // token; the progressive 360p file is exempt. Falling back keeps the
        // download useful instead of failing the whole job.
        const fallback =
          progressiveFallback(initialResolution, stream) ??
          progressiveFallback(resolution, stream)
        if (!fallback) throw error
        stream = fallback
        updateJob(key, {
          phase: 'downloading',
          video: summaryFromStream(video.videoId, stream),
          qualityLabel: stream.qualityLabel,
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
      try {
        if (file.exists) file.delete()
      } catch {
        /* cancelled files are best-effort cleanup */
      }
      return
    }

    const size = fileSizeOf(file) ?? 0
    updateJob(key, { phase: 'saving', bytesWritten: size, totalBytes: size })
    await saveVideoDownload({
      userId: profileId,
      kind: 'youtube',
      videoId: video.videoId,
      title: stream.title || video.title,
      channelId: stream.channelId ?? video.channelId,
      channelTitle: stream.channelTitle || video.channelTitle,
      thumbnailUrl: stream.thumbnailUrl || video.thumbnailUrl,
      durationSeconds: stream.durationSeconds ?? video.durationSeconds,
      fileUri: file.uri,
      fileSize: fileSizeOf(file),
      qualityLabel: stream.qualityLabel,
      cues: savedCues,
    })
    if (!ownsJob(key, controller)) {
      // Cancel arrived during the database write. The file and the row belong
      // to this transfer, but a retry's row must not be touched.
      try {
        if (file.exists) file.delete()
      } catch {
        /* cancelled files are best-effort cleanup */
      }
      await discardOwnedRow(profileId, video.videoId, file.uri)
      return
    }
    jobs.delete(key)
    controllers.delete(key)
    bump()
  } catch (error) {
    try {
      if (destination?.exists) destination.delete()
    } catch {
      /* partial file cleanup is best effort */
    }
    // A retry owns the key now; the old failure must not delete its job or row.
    if (!ownsJob(key, controller)) return
    controllers.delete(key)
    if (controller.signal.aborted) {
      jobs.delete(key)
      bump()
      return
    }
    if (destination) await discardOwnedRow(profileId, video.videoId, destination.uri)
    updateJob(key, {
      phase: 'error',
      error: isForbidden(error)
        ? 'YouTube refused this download (HTTP 403). Try another quality, or download it again in a moment.'
        : describeApiError(error, 'This video could not be downloaded.'),
    })
  }
}

/** A 403 from Googlevideo means this quality is refused, not that the network
 * is down, so it gets its own message and the single-file fallback. */
function isForbidden(error: unknown): boolean {
  return (
    error instanceof Error &&
    (/\bHTTP 403\b/i.test(error.message) || /forbidden/i.test(error.message))
  )
}

function containerExtension(stream: ResolvedVideoStream): 'mp4' | 'webm' {
  return stream.option.container === 'webm' ? 'webm' : 'mp4'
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

/** Single-file transfer with throttled progress reports. */
async function downloadProgressive(
  key: string,
  controller: AbortController,
  stream: ResolvedVideoStream,
  destination: File,
): Promise<File> {
  let lastPublish = 0
  return downloadWithResume({
    url: stream.url,
    destination,
    // Googlevideo accepts the stream with the same client identity that
    // resolved it; a bare request can occasionally be refused.
    headers: { 'user-agent': stream.userAgent },
    signal: controller.signal,
    onProgress: ({ bytesWritten, totalBytes }) => {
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
}

/**
 * Downloads the separate picture and sound tracks, then lets the native muxer
 * combine them into the final file. Both transfers share one abort signal so
 * cancelling (or one failing track) stops the other.
 */
async function downloadAndMerge(
  key: string,
  controller: AbortController,
  stream: ResolvedVideoStream,
  destination: File,
): Promise<File> {
  const option = stream.option
  if (!option.videoUrl || !option.audioUrl) {
    throw new Error('This quality is missing its video or audio stream.')
  }

  const directory = new Directory(Paths.cache, 'watch-merges')
  if (!directory.exists) directory.create({ intermediates: true, idempotent: true })
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  const videoFile = new File(directory, `${option.itag}-${stamp}-video.${option.container}`)
  const audioFile = new File(
    directory,
    `${option.itag}-${stamp}-audio.${option.container === 'webm' ? 'webm' : 'm4a'}`,
  )
  const mergedFile = new File(directory, `${option.itag}-${stamp}-merged.${option.container}`)

  const linked = new AbortController()
  const abort = () => linked.abort()
  controller.signal.addEventListener('abort', abort)

  const videoProgress = { written: 0, total: option.videoContentLength ?? 0 }
  const audioProgress = { written: 0, total: option.audioContentLength ?? 0 }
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

  let kept = false
  try {
    await Promise.all([
      downloadWithResume({
        url: option.videoUrl,
        destination: videoFile,
        headers: { 'user-agent': stream.userAgent },
        signal: linked.signal,
        onProgress: ({ bytesWritten, totalBytes }) => {
          videoProgress.written = bytesWritten
          if (totalBytes > 0) videoProgress.total = totalBytes
          publishProgress()
        },
      }),
      downloadWithResume({
        url: option.audioUrl,
        destination: audioFile,
        headers: { 'user-agent': stream.userAgent },
        signal: linked.signal,
        onProgress: ({ bytesWritten, totalBytes }) => {
          audioProgress.written = bytesWritten
          if (totalBytes > 0) audioProgress.total = totalBytes
          publishProgress()
        },
      }),
    ]).catch((error: unknown) => {
      // A failing track must stop its sibling. The parent job is not aborted,
      // so the UI still shows the real failure instead of a silent cancel.
      linked.abort()
      throw error
    })

    if (!ownsJob(key, controller)) throw new Error('Download cancelled.')
    const downloadedSize = (fileSizeOf(videoFile) ?? 0) + (fileSizeOf(audioFile) ?? 0)
    updateJob(key, {
      phase: 'merging',
      bytesWritten: downloadedSize,
      totalBytes: Math.max(downloadedSize, stream.contentLength ?? 0),
    })

    await muxVideoAudio({
      videoUri: videoFile.uri,
      audioUri: audioFile.uri,
      outputUri: mergedFile.uri,
      container: option.container,
    })
    if (!ownsJob(key, controller)) throw new Error('Download cancelled.')

    await mergedFile.move(destination)
    if (!ownsJob(key, controller)) throw new Error('Download cancelled.')
    kept = true
    return mergedFile
  } finally {
    controller.signal.removeEventListener('abort', abort)
    for (const file of [videoFile, audioFile, ...(kept ? [] : [mergedFile])]) {
      try {
        if (file.exists) file.delete()
      } catch {
        /* temporary merge files are best-effort cleanup */
      }
    }
  }
}

export interface LocalDownloadInput {
  name: string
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
  if (isActive(jobs.get(key)) || starting.has(key)) return
  starting.add(key)
  try {
    const existing = await getVideoDownload(profileId, videoId).catch(() => null)
    if (existing) {
      try {
        if (new File(existing.fileUri).exists) {
          bump()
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
  if (jobs.has(key)) jobs.delete(key)
  const controller = new AbortController()
  controllers.set(key, controller)
  jobs.set(key, {
    key,
    userId: profileId,
    kind: 'local',
    video: localVideoSummary(input.name, videoId, input.durationSeconds ?? null),
    qualityLabel: null,
    phase: 'saving',
    bytesWritten: 0,
    totalBytes: 0,
    error: null,
  })
  publish()
  let copied: File | null = null
  try {
    copied = await copyIntoDownloads(input.uri, input.name)
    if (!ownsJob(key, controller)) {
      try {
        if (copied.exists) copied.delete()
      } catch {
        /* cancelled copies are best-effort cleanup */
      }
      return
    }
    const size = fileSizeOf(copied)
    await saveVideoDownload({
      userId: profileId,
      kind: 'local',
      videoId,
      title: input.name,
      channelTitle: 'Your file',
      durationSeconds: input.durationSeconds ?? null,
      fileUri: copied.uri,
      fileSize: size,
      cues: input.cues,
    })
    if (!ownsJob(key, controller)) {
      try {
        if (copied.exists) copied.delete()
      } catch {
        /* cancelled copies are best-effort cleanup */
      }
      await discardOwnedRow(profileId, videoId, copied.uri)
      return
    }
    jobs.delete(key)
    controllers.delete(key)
    bump()
  } catch (error) {
    try {
      if (copied?.exists) copied.delete()
    } catch {
      /* partial copies are best-effort cleanup */
    }
    if (!ownsJob(key, controller)) return
    controllers.delete(key)
    if (controller.signal.aborted) {
      jobs.delete(key)
      bump()
      return
    }
    if (copied) await discardOwnedRow(profileId, videoId, copied.uri)
    updateJob(key, {
      phase: 'error',
      error: describeApiError(error, 'That video file could not be kept offline.'),
    })
  }
}

export function cancelDownload(userId: string, videoId: string): void {
  const key = jobKey(userId, videoId)
  controllers.get(key)?.abort()
  controllers.delete(key)
  if (jobs.delete(key)) bump()
}

export function retryDownload(userId: string, videoId: string): void {
  const job = jobs.get(jobKey(userId, videoId))
  if (!job) return
  if (job.kind === 'youtube') {
    jobs.delete(job.key)
    // Retrying must not silently replace an attached track with the server's,
    // nor fall back to a different quality than the reader picked.
    void startYouTubeDownload(userId, job.video, job.cues, null, job.qualityLabel)
  }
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

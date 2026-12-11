import { Platform } from 'react-native'
import type { YoutubeVideoSummary } from '@wortschatz/shared'
import { videoMuxerAvailable } from '../../../modules/video-muxer/src/VideoMuxerModule'

/**
 * On-device YouTube stream resolution. The player request runs on the phone,
 * so the IP-bound Googlevideo URL it returns is valid for the phone itself and
 * the MP4/WebM can be saved directly — no server proxy involved.
 *
 * YouTube publishes progressive (video+audio in one file) streams only up to
 * 360p for most videos. Higher resolutions arrive as separate video and audio
 * tracks; this module pairs them and the native muxer merges them after both
 * downloads finish.
 */

const INNERTUBE_KEY = 'AIzaSyAO_FJ2SlqU8Q4STEHLGCilw_Y9_11qcW8'
const TIMEOUT_MS = 15_000
const VISITOR_TTL_MS = 60 * 60 * 1000

/** MediaMuxer gained MP4 B-frame support in Android 7.1 (API 25). */
const ANDROID_SDK =
  Platform.OS === 'android' ? Number.parseInt(String(Platform.Version), 10) : 0
/**
 * Merging also needs the custom native module. Expo Go and a development build
 * made before the module existed report it as unavailable, so adaptive rows
 * must stay hidden instead of failing after both tracks have downloaded.
 */
const CAN_MERGE_MP4 =
  Platform.OS === 'android' && ANDROID_SDK >= 25 && videoMuxerAvailable
/** Opus-in-WebM muxing needs Android 10 (API 29). */
const CAN_MERGE_WEBM =
  Platform.OS === 'android' && ANDROID_SDK >= 29 && videoMuxerAvailable

/** True when this build can save a merged quality instead of a single file. */
export const canMergeStreams = CAN_MERGE_MP4 || CAN_MERGE_WEBM

interface InnertubeClient {
  name: 'ANDROID' | 'VISIONOS'
  version: string
  userAgent: string
  clientNameHeader: string
  /**
   * Extra client fields the player endpoint expects for this identity.
   * Missing ones make YouTube return a thinner or refused response.
   */
  context?: Record<string, string | number>
  /**
   * Player params. Without this the current Android client answers with
   * SABR-only adaptive formats that carry no direct URL, so the picker would
   * only offer the progressive 360p file. With it the adaptive URLs are
   * present and download normally.
   */
  params?: string
}

/**
 * The Android client first because it also exposes the progressive 360p file
 * as a last-resort fallback; visionOS is the fallback identity because it can
 * still issue adaptive URLs without a PO token. The old ANDROID_VR fallback is
 * gone: YouTube now refuses its adaptive streams with HTTP 403 for everything
 * except the progressive 360p file.
 */
const CLIENTS: InnertubeClient[] = [
  {
    name: 'ANDROID',
    version: '21.26.364',
    userAgent: 'com.google.android.youtube/21.26.364 (Linux; U; Android 11) gzip',
    clientNameHeader: '3',
    context: { androidSdkVersion: 30, osName: 'Android', osVersion: '11' },
    params: '2AMB',
  },
  {
    name: 'VISIONOS',
    version: '1.02',
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15',
    clientNameHeader: '101',
    context: {
      deviceMake: 'Apple',
      deviceModel: 'RealityDevice17,1',
      osName: 'visionOS',
      osVersion: '26.5.23O471',
    },
  },
]

interface Format {
  itag?: number
  url?: string
  mimeType?: string
  qualityLabel?: string
  contentLength?: string
  bitrate?: number
  width?: number
  height?: number
  fps?: number
  audioQuality?: string
}

interface PlayerResponse {
  playabilityStatus?: { status?: string; reason?: string }
  responseContext?: { visitorData?: string }
  videoDetails?: {
    title?: string
    author?: string
    channelId?: string
    lengthSeconds?: string
    viewCount?: string
  }
  streamingData?: {
    formats?: Format[]
    adaptiveFormats?: Format[]
  }
}

export type DownloadContainer = 'mp4' | 'webm'

/** Player identity that produced a stream URL. */
export type InnertubeClientName = 'ANDROID' | 'VISIONOS'

/** One quality the picker can offer, either a single file or a merge pair. */
export interface DownloadStreamOption {
  itag: number
  /** Progressive URL, or the video URL for adaptive pairs. */
  url: string
  mimeType: string
  qualityLabel: string
  height: number | null
  contentLength: number | null
  userAgent: string
  kind: 'progressive' | 'adaptive'
  container: DownloadContainer
  /** Which identity issued the URL; a refused quality is retried on the other. */
  client: InnertubeClientName
  videoUrl?: string
  audioUrl?: string
  videoContentLength?: number | null
  audioContentLength?: number | null
  videoItag?: number
  audioItag?: number
}

/** Kept as an alias so older imports keep their meaning while the type grows. */
export type ProgressiveStreamOption = DownloadStreamOption

/** Everything the picker needs, resolved in one player request per video. */
export interface StreamResolution {
  options: DownloadStreamOption[]
  title: string
  channelId: string | null
  channelTitle: string
  durationSeconds: number | null
  thumbnailUrl: string
}

export interface ResolvedVideoStream {
  /** Full option, so the download manager can decide how to fetch it. */
  option: DownloadStreamOption
  itag: number
  url: string
  mimeType: string
  qualityLabel: string
  contentLength: number | null
  title: string
  channelId: string | null
  channelTitle: string
  durationSeconds: number | null
  thumbnailUrl: string
  /** The client identity that resolved the URL; Googlevideo checks it. */
  userAgent: string
}

/** Last seen visitor token, reused like the web worker does. */
let cachedVisitorData: { token: string; fetchedAt: number } | null = null

function freshVisitorData(): string | null {
  if (!cachedVisitorData) return null
  if (Date.now() - cachedVisitorData.fetchedAt > VISITOR_TTL_MS) {
    cachedVisitorData = null
    return null
  }
  return cachedVisitorData.token
}

function rememberVisitorData(payload: PlayerResponse): void {
  const token = payload.responseContext?.visitorData
  if (typeof token === 'string' && token.length > 0) {
    cachedVisitorData = { token, fetchedAt: Date.now() }
  }
}

function thumbnailFor(videoId: string): string {
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`
}

function positiveInt(raw: string | undefined): number | null {
  const value = Number(raw)
  return Number.isFinite(value) && value > 0 ? Math.round(value) : null
}

function heightOf(format: Format): number | null {
  if (typeof format.height === 'number' && format.height > 0) {
    return Math.round(format.height)
  }
  const match = /(\d{3,4})\s*p/i.exec(format.qualityLabel ?? '')
  const value = match?.[1] ? Number(match[1]) : NaN
  return Number.isFinite(value) && value > 0 ? value : null
}

function bitrateOf(format: Format): number {
  return typeof format.bitrate === 'number' && format.bitrate > 0 ? format.bitrate : 0
}

function lengthOf(format: Format): number | null {
  const value = Number(format.contentLength)
  return Number.isFinite(value) && value > 0 ? Math.round(value) : null
}

function codecOf(mimeType: string): string {
  return /codecs="([^"]+)"/i.exec(mimeType)?.[1]?.toLowerCase() ?? ''
}

function isAvc(format: Format): boolean {
  const mime = format.mimeType ?? ''
  return /video\/mp4/i.test(mime) && /avc1/i.test(codecOf(mime) || mime)
}

function isVp9(format: Format): boolean {
  const mime = format.mimeType ?? ''
  // vp9.2 is HDR and MediaMuxer's WebM output cannot carry its colour info.
  return /video\/webm/i.test(mime) && /vp0?9/i.test(mime) && !/vp9\.2|vp09\.02/i.test(mime)
}

function isAac(format: Format): boolean {
  const mime = format.mimeType ?? ''
  return /audio\/mp4/i.test(mime) && /mp4a/i.test(codecOf(mime) || mime)
}

function isOpus(format: Format): boolean {
  const mime = format.mimeType ?? ''
  return /audio\/webm/i.test(mime) && /opus/i.test(codecOf(mime) || mime)
}

function isHdr(format: Format): boolean {
  return /hdr/i.test(format.qualityLabel ?? '') || /vp9\.2|vp09\.02/i.test(format.mimeType ?? '')
}

async function postPlayer(
  videoId: string,
  client: InnertubeClient,
  visitorData?: string,
): Promise<PlayerResponse> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const response = await fetch(
      `https://www.youtube.com/youtubei/v1/player?key=${INNERTUBE_KEY}`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'user-agent': client.userAgent,
          origin: 'https://www.youtube.com',
          referer: 'https://www.youtube.com/',
          'x-youtube-client-name': client.clientNameHeader,
          'x-youtube-client-version': client.version,
        },
        body: JSON.stringify({
          context: {
            client: {
              clientName: client.name,
              clientVersion: client.version,
              hl: 'de',
              gl: 'DE',
              ...client.context,
              ...(visitorData ? { visitorData } : {}),
            },
          },
          videoId,
          ...(client.params ? { params: client.params } : {}),
          contentCheckOk: true,
          racyCheckOk: true,
        }),
        signal: controller.signal,
      },
    )
    if (!response.ok) throw new Error(`YouTube answered ${response.status}.`)
    return (await response.json()) as PlayerResponse
  } finally {
    clearTimeout(timer)
  }
}

/**
 * A refusal sometimes carries a fresh visitor token. When it does not, the
 * embed page exposes one; retrying with it is what makes the Android client
 * work for most videos.
 */
async function fetchEmbedVisitorData(videoId: string): Promise<string | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 10_000)
  try {
    const response = await fetch(`https://www.youtube.com/embed/${videoId}`, {
      headers: {
        'user-agent':
          'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36',
      },
      signal: controller.signal,
    })
    if (!response.ok) return null
    const body = await response.text()
    return /"visitorData":"([^"]+)"/.exec(body)?.[1] ?? null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

/** Reads the total length without downloading the file. */
async function probeContentLength(
  url: string,
  userAgent: string,
): Promise<number | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 8_000)
  try {
    const response = await fetch(url, {
      headers: { range: 'bytes=0-0', 'user-agent': userAgent },
      signal: controller.signal,
    })
    if (!response.ok) return null
    const total = Number(response.headers.get('content-range')?.split('/')[1])
    if (Number.isFinite(total) && total > 0) return total
    const length = Number(response.headers.get('content-length'))
    return Number.isFinite(length) && length > 0 ? length : null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Keeps every progressive MP4 YouTube offers, then adds merged adaptive
 * qualities. The merge is only offered when this device can actually perform
 * it, so the picker never promises an undownloadable row.
 */
function buildDownloadOptions(
  formats: Format[],
  adaptiveFormats: Format[],
  userAgent: string,
  client: InnertubeClientName,
): DownloadStreamOption[] {
  const options: DownloadStreamOption[] = []

  // Single-file MP4s work everywhere and need no merge.
  for (const format of formats) {
    const url = typeof format.url === 'string' ? format.url : ''
    const mimeType = format.mimeType ?? ''
    if (!url || !/video\/mp4/i.test(mimeType) || !/mp4a/i.test(mimeType)) continue
    const height = heightOf(format)
    if (height === null) continue
    options.push({
      itag: typeof format.itag === 'number' ? format.itag : 0,
      url,
      mimeType: 'video/mp4',
      qualityLabel: format.qualityLabel ?? `${height}p`,
      height,
      contentLength: lengthOf(format),
      userAgent,
      kind: 'progressive',
      container: 'mp4',
      client,
      videoContentLength: lengthOf(format),
      videoItag: typeof format.itag === 'number' ? format.itag : undefined,
    })
  }

  if (!CAN_MERGE_MP4 && !CAN_MERGE_WEBM) {
    return dedupeByHeight(options).sort(byQuality)
  }

  // Separate picture and sound tracks, grouped by the height YouTube declared.
  const videosByHeight = new Map<number, { mp4?: Format; webm?: Format }>()
  for (const format of adaptiveFormats) {
    if (typeof format.url !== 'string' || !format.url) continue
    if (!/video\//i.test(format.mimeType ?? '')) continue
    if (isHdr(format)) continue
    const height = heightOf(format)
    if (height === null) continue
    const bucket = videosByHeight.get(height) ?? {}
    if (isAvc(format) && CAN_MERGE_MP4) {
      if (!bucket.mp4 || bitrateOf(format) > bitrateOf(bucket.mp4)) bucket.mp4 = format
    } else if (isVp9(format) && CAN_MERGE_WEBM) {
      if (!bucket.webm || bitrateOf(format) > bitrateOf(bucket.webm)) bucket.webm = format
    }
    if (bucket.mp4 || bucket.webm) videosByHeight.set(height, bucket)
  }

  const audioMp4 = bestAudio(adaptiveFormats, isAac)
  const audioWebm = bestAudio(adaptiveFormats, isOpus)

  for (const [height, bucket] of videosByHeight) {
    // Prefer the universally playable MP4 pair. A missing audio track at this
    // height must not hide an otherwise complete WebM pair.
    const pair =
      bucket.mp4 && audioMp4
        ? { video: bucket.mp4, audio: audioMp4, box: 'mp4' as const }
        : bucket.webm && audioWebm
          ? { video: bucket.webm, audio: audioWebm, box: 'webm' as const }
          : null
    if (!pair) continue
    const { video, audio, box } = pair
    const videoLength = lengthOf(video)
    const audioLength = lengthOf(audio)
    options.push({
      itag: typeof video.itag === 'number' ? video.itag : 0,
      url: video.url ?? '',
      mimeType: box === 'mp4' ? 'video/mp4' : 'video/webm',
      qualityLabel: video.qualityLabel ?? `${height}p`,
      height,
      contentLength:
        videoLength !== null && audioLength !== null
          ? videoLength + audioLength
          : null,
      userAgent,
      kind: 'adaptive',
      container: box,
      client,
      videoUrl: video.url,
      audioUrl: audio.url,
      videoContentLength: videoLength,
      audioContentLength: audioLength,
      videoItag: typeof video.itag === 'number' ? video.itag : undefined,
      audioItag: typeof audio.itag === 'number' ? audio.itag : undefined,
    })
  }

  // One row per height. Adaptive qualities are preferred; a progressive file
  // is the fallback where no matching merge pair exists.
  const byHeight = new Map<number, DownloadStreamOption>()
  for (const option of options) {
    const height = option.height ?? 0
    const current = byHeight.get(height)
    if (!current || rank(option) > rank(current)) byHeight.set(height, option)
  }
  return [...byHeight.values()].sort(byQuality)
}

function bestAudio(formats: Format[], matches: (format: Format) => boolean): Format | null {
  let best: Format | null = null
  for (const format of formats) {
    if (typeof format.url !== 'string' || !format.url) continue
    if (!matches(format)) continue
    if (!best || bitrateOf(format) > bitrateOf(best)) best = format
  }
  return best
}

/** Adaptive beats progressive, except low resolutions where a single file is
 * simpler; MP4 beats WebM at the same height. */
function rank(option: DownloadStreamOption): number {
  const progressiveBonus =
    option.kind === 'progressive' && (option.height ?? 0) <= 360 ? 4 : 0
  return (
    (option.kind === 'adaptive' ? 2 : 0) +
    (option.container === 'mp4' ? 1 : 0) +
    progressiveBonus
  )
}

function byQuality(a: DownloadStreamOption, b: DownloadStreamOption): number {
  return (
    (b.height ?? 0) - (a.height ?? 0) ||
    (b.contentLength ?? 0) - (a.contentLength ?? 0) ||
    a.qualityLabel.localeCompare(b.qualityLabel)
  )
}

function dedupeByHeight(options: DownloadStreamOption[]): DownloadStreamOption[] {
  const byHeight = new Map<number, DownloadStreamOption>()
  for (const option of options) {
    const height = option.height ?? 0
    const current = byHeight.get(height)
    if (!current || (option.contentLength ?? 0) > (current.contentLength ?? 0)) {
      byHeight.set(height, option)
    }
  }
  return [...byHeight.values()]
}

function playabilityMessage(status: string, reason: string): string {
  if (/private/i.test(status) || /private/i.test(reason)) {
    return 'That video is private or deleted.'
  }
  if (/age|racy/i.test(status) || /age/i.test(reason)) {
    return 'That video is age-restricted, so it cannot be downloaded.'
  }
  if (status === 'LOGIN_REQUIRED') {
    return 'YouTube asked for a sign-in check. Try downloading again in a moment.'
  }
  if (status === 'UNPLAYABLE' && /embed|other websites/i.test(reason)) {
    return 'The owner does not allow this video to be played outside YouTube.'
  }
  return reason
    ? `YouTube would not release this video (${reason.slice(0, 120)}).`
    : 'YouTube would not release this video.'
}

async function resolveWithClient(
  videoId: string,
  client: InnertubeClient,
): Promise<PlayerResponse> {
  let player = await postPlayer(videoId, client, freshVisitorData() ?? undefined)
  rememberVisitorData(player)
  if (player.playabilityStatus?.status !== 'LOGIN_REQUIRED') return player
  // The refusal usually carries a token; otherwise the embed page does.
  const token =
    player.responseContext?.visitorData ?? (await fetchEmbedVisitorData(videoId))
  if (!token) return player
  cachedVisitorData = { token, fetchedAt: Date.now() }
  player = await postPlayer(videoId, client, token)
  rememberVisitorData(player)
  return player
}

/**
 * Resolves every quality the phone is allowed to download, plus the metadata
 * needed by the player and the download row.
 */
export interface ResolveStreamsOptions {
  /** Try only this identity; used to retry a quality YouTube refused. */
  client?: InnertubeClientName
}

export async function resolveVideoStreams(
  videoId: string,
  resolveOptions?: ResolveStreamsOptions,
): Promise<StreamResolution> {
  let lastError: Error | null = null
  const clients = resolveOptions?.client
    ? CLIENTS.filter((client) => client.name === resolveOptions.client)
    : CLIENTS
  for (const client of clients) {
    try {
      const player = await resolveWithClient(videoId, client)
      const status = player.playabilityStatus?.status ?? 'UNKNOWN'
      if (status !== 'OK') {
        lastError = new Error(
          playabilityMessage(status, player.playabilityStatus?.reason ?? ''),
        )
        continue
      }
      const options = buildDownloadOptions(
        player.streamingData?.formats ?? [],
        player.streamingData?.adaptiveFormats ?? [],
        client.userAgent,
        client.name,
      )
      if (options.length === 0) {
        lastError = new Error(
          CAN_MERGE_MP4 || CAN_MERGE_WEBM
            ? 'YouTube did not offer a downloadable stream for this video.'
            : 'YouTube only offered separate video and audio streams, which this device cannot merge.',
        )
        continue
      }
      await fillSizes(options, client.userAgent)
      const details = player.videoDetails ?? {}
      return {
        options,
        title: details.title ?? videoId,
        channelId: details.channelId ?? null,
        channelTitle: details.author ?? '',
        durationSeconds: positiveInt(details.lengthSeconds),
        thumbnailUrl: thumbnailFor(videoId),
      }
    } catch (error) {
      lastError =
        error instanceof Error ? error : new Error('The stream could not be resolved.')
    }
  }
  if (lastError instanceof TypeError) {
    throw new Error('YouTube could not be reached. Check your connection and try again.')
  }
  throw lastError ?? new Error('This video could not be downloaded.')
}

/** Sizes are optional: probe what the player response left out. */
async function fillSizes(
  options: DownloadStreamOption[],
  userAgent: string,
): Promise<void> {
  const cache = new Map<string, Promise<number | null>>()
  const probe = (url: string | undefined): Promise<number | null> => {
    if (!url) return Promise.resolve(null)
    const existing = cache.get(url)
    if (existing) return existing
    const promise = probeContentLength(url, userAgent)
    cache.set(url, promise)
    return promise
  }

  await Promise.all(
    options.map(async (option) => {
      if (option.kind === 'progressive') {
        if (option.contentLength === null) {
          option.contentLength = await probe(option.url)
          option.videoContentLength = option.contentLength
        }
        return
      }
      const [videoLength, audioLength] = await Promise.all([
        option.videoContentLength ?? probe(option.videoUrl),
        option.audioContentLength ?? probe(option.audioUrl),
      ])
      option.videoContentLength = videoLength
      option.audioContentLength = audioLength
      option.contentLength =
        videoLength !== null && audioLength !== null ? videoLength + audioLength : null
    }),
  )
}

/** Matches the remembered quality, otherwise takes the best available. */
export function pickDownloadOption(
  options: DownloadStreamOption[],
  preferredQuality?: string | null,
): DownloadStreamOption | null {
  if (options.length === 0) return null
  if (preferredQuality) {
    const exact = options.find((option) => option.qualityLabel === preferredQuality)
    if (exact) return exact
    const preferredHeight = /(\d{3,4})/.exec(preferredQuality)?.[1]
    if (preferredHeight) {
      const sameHeight = options.find(
        (option) => option.height === Number(preferredHeight),
      )
      if (sameHeight) return sameHeight
    }
  }
  return options[0] ?? null
}

/** Older imports used this name. */
export const pickProgressiveOption = pickDownloadOption

/**
 * Best audio-only source: the adaptive option carrying the largest audio
 * track. Its picture track is ignored — only the sound is downloaded.
 */
export function pickAudioOption(
  options: DownloadStreamOption[],
): DownloadStreamOption | null {
  let best: DownloadStreamOption | null = null
  for (const option of options) {
    if (option.kind !== 'adaptive' || !option.audioUrl) continue
    if (!best || (option.audioContentLength ?? 0) > (best.audioContentLength ?? 0)) {
      best = option
    }
  }
  return best
}

/**
 * Best single-file quality, used when YouTube refuses a merged quality.
 * Progressive files still download on clients that now 403 every adaptive
 * URL without a PO token.
 */
export function pickSingleFileOption(
  options: DownloadStreamOption[],
): DownloadStreamOption | null {
  return options.find((option) => option.kind === 'progressive') ?? null
}

/** Turns a resolved option into the flat shape the download queue uses. */
export function streamFromResolution(
  resolution: StreamResolution,
  option: DownloadStreamOption,
): ResolvedVideoStream {
  return {
    option,
    itag: option.itag,
    url: option.url,
    mimeType: option.mimeType,
    qualityLabel: option.qualityLabel,
    contentLength: option.contentLength,
    title: resolution.title,
    channelId: resolution.channelId,
    channelTitle: resolution.channelTitle,
    durationSeconds: resolution.durationSeconds,
    thumbnailUrl: resolution.thumbnailUrl,
    userAgent: option.userAgent,
  }
}

/**
 * Resolves one quality and its metadata. Throws a readable error when YouTube
 * refuses the video or no downloadable stream exists.
 */
export async function resolveVideoStream(
  videoId: string,
  preferredQuality?: string | null,
): Promise<ResolvedVideoStream> {
  const resolution = await resolveVideoStreams(videoId)
  const chosen = pickDownloadOption(resolution.options, preferredQuality)
  if (!chosen) {
    throw new Error('YouTube did not offer a downloadable video for this item.')
  }
  if (chosen.contentLength === null) {
    if (chosen.kind === 'progressive') {
      chosen.contentLength = await probeContentLength(chosen.url, chosen.userAgent)
    } else if (chosen.videoUrl && chosen.audioUrl) {
      const [video, audio] = await Promise.all([
        probeContentLength(chosen.videoUrl, chosen.userAgent),
        probeContentLength(chosen.audioUrl, chosen.userAgent),
      ])
      chosen.videoContentLength = video
      chosen.audioContentLength = audio
      chosen.contentLength = video !== null && audio !== null ? video + audio : null
    }
  }
  return streamFromResolution(resolution, chosen)
}

/** Convenience summary for the download row and the player. */
export function summaryFromStream(
  videoId: string,
  stream: ResolvedVideoStream,
): YoutubeVideoSummary {
  return {
    videoId,
    title: stream.title,
    channelId: stream.channelId,
    channelTitle: stream.channelTitle,
    channelAvatarUrl: null,
    thumbnailUrl: stream.thumbnailUrl,
    durationText: null,
    durationSeconds: stream.durationSeconds,
    viewCountText: null,
    publishedText: null,
    publishedAt: null,
  }
}

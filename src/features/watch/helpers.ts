import type {
  CaptionCue,
  WatchHistoryItem,
  YoutubeHome,
  YoutubeVideoSummary,
} from '@wortschatz/shared'
import { readJson, writeJson } from '@/lib/videos'

/** Watch helpers ported from the web app's caption/token/date utilities. */

export type VideoLink =
  | { kind: 'video'; videoId: string }
  | { kind: 'playlist'; playlistId: string }
  | { kind: 'none' }

const VIDEO_ID_PATTERNS = [
  /(?:youtube\.com\/watch\?(?:.*[?&])?v=|youtu\.be\/|youtube\.com\/shorts\/|youtube\.com\/embed\/)([A-Za-z0-9_-]{11})/,
]
const PLAYLIST_PATTERN = /[?&]list=([A-Za-z0-9_-]{10,64})/
const BARE_PLAYLIST_PATTERN = /^(?:PL|UU|OL|RD|FL|LL)[A-Za-z0-9_-]{10,60}$/

export function parsePlaylistLink(input: string): string | null {
  const text = input.trim()
  if (!text) return null
  const list = PLAYLIST_PATTERN.exec(text)
  if (list?.[1]) return list[1]
  if (BARE_PLAYLIST_PATTERN.test(text)) return text
  return null
}

export function parseVideoLink(input: string): VideoLink {
  const text = input.trim()
  if (!text) return { kind: 'none' }
  for (const pattern of VIDEO_ID_PATTERNS) {
    const match = pattern.exec(text)
    if (match?.[1]) return { kind: 'video', videoId: match[1] }
  }
  if (/^[A-Za-z0-9_-]{11}$/.test(text)) return { kind: 'video', videoId: text }
  const list = PLAYLIST_PATTERN.exec(text)
  if (list?.[1]) return { kind: 'playlist', playlistId: list[1] }
  return { kind: 'none' }
}

function parseTimestamp(stamp: string): number | null {
  const parts = stamp.replace(',', '.').trim().split(':').map(Number)
  if (parts.some((part) => !Number.isFinite(part))) return null
  let seconds = 0
  for (const part of parts) seconds = seconds * 60 + (part ?? 0)
  return Math.round(seconds * 100) / 100
}

function cleanText(raw: string): string {
  return raw
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
}

/** Parses WebVTT or SubRip text into cues, or throws a readable message. */
export function parseSubtitleFile(text: string): CaptionCue[] {
  const normalized = text.replace(/\r/g, '').trim()
  if (!normalized) throw new Error('That subtitle file is empty.')
  const blocks = normalized.split(/\n\n+/)
  const cues: CaptionCue[] = []
  for (const block of blocks) {
    const lines = block.split('\n').filter((line) => line.trim().length > 0)
    const timingIndex = lines.findIndex((line) => line.includes('-->'))
    if (timingIndex === -1) continue
    const timing = (lines[timingIndex] ?? '').split('-->').map((s) => s.trim())
    const from = timing[0]
    const to = timing[1]?.split(/\s+/)[0]
    const start = from ? parseTimestamp(from) : null
    const end = to ? parseTimestamp(to) : null
    const content = cleanText(lines.slice(timingIndex + 1).join(' '))
    if (start === null || end === null || end <= start || !content) continue
    cues.push({ start, end, text: content })
  }
  if (cues.length === 0) throw new Error('No subtitles found — is that a .vtt or .srt file?')
  return cues.sort((a, b) => a.start - b.start)
}

export function cueAtTime(cues: CaptionCue[], time: number): number {
  let found = -1
  for (let i = 0; i < cues.length; i += 1) {
    const cue = cues[i]!
    if (time >= cue.start && time < cue.end) found = i
  }
  return found
}

export function cueWindow(cues: CaptionCue[], time: number, count: number): number[] {
  const active = cueAtTime(cues, time)
  const end = active === -1 ? cues.findIndex((cue) => cue.start > time) : active + 1
  const last = (end === -1 ? cues.length : end) - 1
  if (last < 0) return cues.slice(0, Math.max(0, count)).map((_, i) => i)
  const first = Math.max(0, last - count + 1)
  return Array.from({ length: last - first + 1 }, (_, i) => first + i)
}

export function cueContext(cues: CaptionCue[], index: number): string {
  const parts: string[] = []
  for (const i of [index - 2, index - 1, index, index + 1, index + 2]) {
    const cue = cues[i]
    if (cue) parts.push(cue.text)
  }
  return parts.join(' ').slice(0, 600)
}

export interface WordToken {
  key: string
  leading: string
  word: string
  trailing: string
}

export function tokenize(text: string): WordToken[] {
  const tokens: WordToken[] = []
  let index = 0
  for (const chunk of text.split(/(\s+)/)) {
    if (!chunk) continue
    if (/^\s+$/.test(chunk)) {
      tokens.push({ key: `s${index}`, leading: '', word: '', trailing: chunk })
      index += 1
      continue
    }
    const match = /^([^\p{L}\p{N}]*)([\p{L}\p{N}][\p{L}\p{N}'’-]*)([^\p{L}\p{N}]*)$/u.exec(chunk)
    if (match) {
      tokens.push({
        key: `w${index}`,
        leading: match[1] ?? '',
        word: match[2] ?? '',
        trailing: match[3] ?? '',
      })
    } else {
      tokens.push({ key: `p${index}`, leading: '', word: '', trailing: chunk })
    }
    index += 1
  }
  return tokens
}

export function relativeDate(iso: string | null, fallback: string | null = null): string {
  if (!iso) return fallback ?? ''
  const timestamp = Date.parse(iso)
  if (!Number.isFinite(timestamp)) return fallback ?? ''
  const diff = Date.now() - timestamp
  if (diff < 60_000) return 'just now'
  const minutes = Math.floor(diff / 60_000)
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.floor(hours / 24)
  if (days < 7) return `${days} ${days === 1 ? 'day' : 'days'} ago`
  return new Date(timestamp).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: new Date(timestamp).getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
  })
}

export function formatSeconds(seconds: number): string {
  const total = Math.max(0, Math.round(seconds))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const rest = total % 60
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`
    : `${minutes}:${String(rest).padStart(2, '0')}`
}

export function durationLabel(video: YoutubeVideoSummary): string | null {
  return video.durationText ?? (video.durationSeconds ? formatSeconds(video.durationSeconds) : null)
}

export function watchProgress(item: WatchHistoryItem): number | null {
  if (!item.durationSeconds || item.durationSeconds <= 0) return null
  return Math.min(1, Math.max(0, item.positionSeconds / item.durationSeconds))
}

export function historyToVideo(item: WatchHistoryItem): YoutubeVideoSummary {
  return {
    videoId: item.videoId,
    title: item.title,
    channelId: item.channelId,
    channelTitle: item.channelTitle,
    channelAvatarUrl: null,
    thumbnailUrl: item.thumbnailUrl,
    durationText: item.durationText,
    durationSeconds: item.durationSeconds,
    viewCountText: null,
    publishedText: null,
    publishedAt: null,
  }
}

export function thumbnailFor(videoId: string): string {
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`
}

export function viewCountText(count: number | null): string {
  if (!count || count <= 0) return ''
  return `${new Intl.NumberFormat('de-DE').format(count)} Aufrufe`
}

export function videoKeyFor(videoId: string | null | undefined): string | null {
  return videoId ? `yt:${videoId}` : null
}

export function uploadKeyFor(name: string, size: number | null | undefined, _uri: string): string {
  // The picker copies files to a cache path with a random suffix per pick, so
  // the URI cannot identify a file across sessions (it orphaned the layout,
  // queue, sync offset and Persian cache on every re-pick). Name + size is
  // stable; two genuinely different files sharing both simply share settings.
  void _uri
  return `local:${name}:${size ?? 0}`
}

export function pastedKeyFor(cues: CaptionCue[]): string {
  const first = cues[0]
  const last = cues[cues.length - 1]
  return `local:pasted:${cues.length}:${first?.start ?? 0}:${last?.end ?? 0}`
}

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = []
  for (let index = 0; index < items.length; index += size) out.push(items.slice(index, index + size))
  return out
}

/* ------------------------------ home cache ------------------------------- */

const HOME_CACHE_KEY = 'watchHomeCache'
const HOME_MAX_AGE_MS = 24 * 60 * 60 * 1000

interface HomeSnapshot {
  home: YoutubeHome
  channels: string[]
  savedAt: number
}

function selectionKey(ids: string[]): string {
  return [...ids].sort().join(',')
}

export async function readWatchHomeCache(channelIds: string[]): Promise<YoutubeHome | null> {
  const snapshot = await readJson<HomeSnapshot>(HOME_CACHE_KEY)
  if (!snapshot?.home || !Array.isArray(snapshot.channels)) return null
  if (Date.now() - (snapshot.savedAt ?? 0) > HOME_MAX_AGE_MS) return null
  if (selectionKey(snapshot.channels) !== selectionKey(channelIds)) return null
  return snapshot.home
}

export async function writeWatchHomeCache(home: YoutubeHome, channelIds: string[]): Promise<void> {
  await writeJson(HOME_CACHE_KEY, { home, channels: [...channelIds], savedAt: Date.now() })
}

/* ---------------------------- search recents ----------------------------- */

const RECENT_SEARCHES_KEY = 'watchRecentSearches'

export async function readRecentSearches(): Promise<string[]> {
  const rows = await readJson<unknown>(RECENT_SEARCHES_KEY)
  return Array.isArray(rows)
    ? rows.filter((row): row is string => typeof row === 'string').slice(0, 6)
    : []
}

export async function writeRecentSearches(terms: string[]): Promise<void> {
  await writeJson(RECENT_SEARCHES_KEY, terms.slice(0, 6))
}

/** Adds one term, keeping the newest six, and returns the new list. */
export async function recordRecentSearch(term: string): Promise<string[]> {
  const clean = term.trim()
  if (!clean) return readRecentSearches()
  const previous = await readRecentSearches()
  const next = [
    clean,
    ...previous.filter((item) => item.toLowerCase() !== clean.toLowerCase()),
  ].slice(0, 6)
  await writeRecentSearches(next)
  return next
}

export async function clearRecentSearches(): Promise<void> {
  await writeJson(RECENT_SEARCHES_KEY, [])
}

/* ----------------------------- player session ---------------------------- */

export interface PlayerSession {
  playbackRate?: number
  quality?: string
}

const PLAYER_SESSION_KEY = 'watchPlayerSession'

export async function readPlayerSession(): Promise<PlayerSession> {
  const parsed = await readJson<PlayerSession>(PLAYER_SESSION_KEY)
  if (!parsed) return {}
  return {
    playbackRate:
      typeof parsed.playbackRate === 'number' && Number.isFinite(parsed.playbackRate)
        ? parsed.playbackRate
        : undefined,
    quality: typeof parsed.quality === 'string' ? parsed.quality : undefined,
  }
}

export async function writePlayerSession(patch: PlayerSession): Promise<void> {
  const current = await readPlayerSession()
  await writeJson(PLAYER_SESSION_KEY, { ...current, ...patch })
}

/* ---------------------------- download quality --------------------------- */

const DOWNLOAD_QUALITY_KEY = 'watchDownloadQuality'

/**
 * The quality label the reader picked last ("360p", "720p", …). It is only a
 * preference: a video that does not publish it falls back to the best
 * single-file MP4 it does offer.
 */
export async function readDownloadQuality(): Promise<string | null> {
  const raw = await readJson<unknown>(DOWNLOAD_QUALITY_KEY)
  return typeof raw === 'string' && raw.trim() ? raw.trim().slice(0, 24) : null
}

export async function writeDownloadQuality(qualityLabel: string): Promise<void> {
  await writeJson(DOWNLOAD_QUALITY_KEY, qualityLabel.trim().slice(0, 24))
}

/* --------------------------- subtitle layout ----------------------------- */

export interface SubtitleLayout {
  x: number
  y: number
  fontSize: number
  width?: number
}

export const SUBTITLE_FONT_SIZE_MIN = 14
export const SUBTITLE_FONT_SIZE_MAX = 32
export const SUBTITLE_WIDTH_MIN = 20
export const SUBTITLE_WIDTH_MAX = 100
export const DEFAULT_SUBTITLE_WIDTH = 80
export const DEFAULT_SUBTITLE_LAYOUT: SubtitleLayout = {
  x: 50,
  y: 84,
  fontSize: 18,
  width: DEFAULT_SUBTITLE_WIDTH,
}

const LAYOUT_PREFIX = 'watchSubtitleLayout:'

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function normalizeLayout(raw: unknown): SubtitleLayout | null {
  if (typeof raw !== 'object' || raw === null) return null
  const { x, y, fontSize, width } = raw as Partial<SubtitleLayout>
  if (![x, y, fontSize].every((value) => typeof value === 'number' && Number.isFinite(value))) {
    return null
  }
  return {
    x: clamp(x!, 0, 100),
    y: clamp(y!, 0, 100),
    fontSize: clamp(Math.round(fontSize!), SUBTITLE_FONT_SIZE_MIN, SUBTITLE_FONT_SIZE_MAX),
    width:
      typeof width === 'number' && Number.isFinite(width)
        ? clamp(Math.round(width), SUBTITLE_WIDTH_MIN, SUBTITLE_WIDTH_MAX)
        : DEFAULT_SUBTITLE_WIDTH,
  }
}

export async function readSubtitleLayout(
  videoKey: string | null | undefined,
  fallback: SubtitleLayout = DEFAULT_SUBTITLE_LAYOUT,
): Promise<SubtitleLayout> {
  if (!videoKey) return { ...fallback }
  const parsed = normalizeLayout(await readJson(`${LAYOUT_PREFIX}${videoKey}`))
  return parsed ?? { ...fallback }
}

export async function writeSubtitleLayout(
  videoKey: string | null | undefined,
  layout: SubtitleLayout,
): Promise<void> {
  if (!videoKey) return
  await writeJson(`${LAYOUT_PREFIX}${videoKey}`, layout)
}

export async function clearSubtitleLayouts(): Promise<void> {
  const { getDb } = await import('@/lib/db')
  const db = await getDb()
  await db.runAsync('DELETE FROM kv WHERE key LIKE ?', `${LAYOUT_PREFIX}%`)
}

/** Forgets one video's saved subtitle position (used when its file is deleted). */
export async function clearSubtitleLayout(videoKey: string | null | undefined): Promise<void> {
  if (!videoKey) return
  const { kvDelete } = await import('@/lib/db')
  await kvDelete(`${LAYOUT_PREFIX}${videoKey}`)
}

/* --------------------------- subtitle sync offset -------------------------- */

/**
 * Per-video subtitle shift in seconds: positive delays the captions (they are
 * shown later), negative brings them earlier. Cue lookups use
 * `playbackTime - offset`, so a positive value makes each line appear late.
 */
export const SUBTITLE_SYNC_MIN = -10
export const SUBTITLE_SYNC_MAX = 10

const SYNC_PREFIX = 'watchSubtitleSync:'

export function clampSubtitleSyncOffset(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.min(SUBTITLE_SYNC_MAX, Math.max(SUBTITLE_SYNC_MIN, Math.round(value * 10) / 10))
}

export async function readSubtitleSync(videoKey: string | null | undefined): Promise<number> {
  if (!videoKey) return 0
  const parsed = await readJson<number>(`${SYNC_PREFIX}${videoKey}`)
  return typeof parsed === 'number' ? clampSubtitleSyncOffset(parsed) : 0
}

export async function writeSubtitleSync(
  videoKey: string | null | undefined,
  offset: number,
): Promise<void> {
  if (!videoKey) return
  await writeJson(`${SYNC_PREFIX}${videoKey}`, clampSubtitleSyncOffset(offset))
}

/** Forgets one video's saved sync offset (used when its file is deleted). */
export async function clearSubtitleSync(videoKey: string | null | undefined): Promise<void> {
  if (!videoKey) return
  const { kvDelete } = await import('@/lib/db')
  await kvDelete(`${SYNC_PREFIX}${videoKey}`)
}

export async function clearSubtitleSyncs(): Promise<void> {
  const { getDb } = await import('@/lib/db')
  const db = await getDb()
  await db.runAsync('DELETE FROM kv WHERE key LIKE ?', `${SYNC_PREFIX}%`)
}

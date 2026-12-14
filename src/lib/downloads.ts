import { Directory, File, Paths } from 'expo-file-system'
import { createVideoPlayer } from 'expo-video'
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator'
import type { CaptionCue } from '@wortschatz/shared'
import { getDb, newId, nowIso } from './db'

/**
 * Offline video storage. Files live in the documents directory (safe from the
 * cache sweeper) and a small SQLite row keeps the captions, metadata and the
 * playback position together. Downloads are deliberately device-local: the
 * synced library table is untouched, so a big MP4 is never announced to sync.
 */

export type DownloadKind = 'youtube' | 'local' | 'audio'

export interface VideoDownload {
  id: string
  userId: string
  kind: DownloadKind
  videoId: string
  title: string
  channelId: string | null
  channelTitle: string
  thumbnailUrl: string
  durationSeconds: number | null
  fileUri: string
  fileSize: number | null
  qualityLabel: string | null
  /** Watch-library group this file belongs to, when one was assigned. */
  groupId: string | null
  /** Word-library category words learned from this file file into. */
  categoryId: string | null
  cues: CaptionCue[]
  positionSeconds: number
  createdAt: string
  updatedAt: string
}

interface DownloadRow {
  id: string
  user_id: string
  kind: string
  video_id: string
  title: string
  channel_id: string | null
  channel_title: string
  thumbnail_url: string
  duration_seconds: number | null
  file_uri: string
  file_size: number | null
  quality_label: string | null
  group_id: string | null
  category_id: string | null
  captions_json: string
  position_seconds: number
  created_at: string
  updated_at: string
}

const DOWNLOAD_DIRECTORY = 'watch-downloads'

/** The app's documents folder for offline media, created on first use. */
export function downloadsDirectory(): Directory {
  const directory = new Directory(Paths.document, DOWNLOAD_DIRECTORY)
  if (!directory.exists) directory.create({ intermediates: true, idempotent: true })
  return directory
}

export function downloadDestination(
  videoId: string,
  extension: 'mp4' | 'webm' | 'm4a' = 'mp4',
): File {
  const safe = videoId.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64) || 'video'
  return new File(downloadsDirectory(), `${safe}-${Date.now()}.${extension}`)
}

/** Copies a picked file out of the transient cache and into documents. */
export async function copyIntoDownloads(sourceUri: string, name: string): Promise<File> {
  const extension = /\.[A-Za-z0-9]{2,5}$/.exec(name)?.[0]?.toLowerCase() ?? '.mp4'
  const destination = new File(downloadsDirectory(), `${newId()}${extension}`)
  try {
    await new File(sourceUri).copy(destination)
  } catch (error) {
    // A failed native copy can leave a partial file behind; never strand it.
    deleteDownloadedFile(destination.uri)
    throw error
  }
  return destination
}

export function deleteDownloadedFile(uri: string): void {
  try {
    const file = new File(uri)
    if (file.exists) file.delete()
  } catch {
    /* a missing file must not strand the row */
  }
}

export function fileSizeOf(file: File): number | null {
  try {
    return file.exists ? file.info().size ?? null : null
  } catch {
    return null
  }
}

/** Cover extractions already running, so import-time and list-time work share one pass. */
const coverInFlight = new Map<string, Promise<string | null>>()

/** Where a download's local cover lives: beside the media in documents. */
function coverDestination(videoId: string): File {
  const safe = videoId.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64) || 'video'
  return new File(downloadsDirectory(), `${safe}-cover.jpg`)
}

/**
 * Cover times for an imported video: a random point in the middle band
 * (40–60% of the runtime), then the exact middle, then the 1s/first-frame
 * fallbacks. Unknown duration (player never became ready) keeps 1s/0s.
 */
function middleCoverTimes(duration: number): number[] {
  if (!Number.isFinite(duration) || duration <= 0) return [1, 0]
  const times = [duration * (0.4 + Math.random() * 0.2), duration / 2, 1, 0]
  return times.filter(
    (time, index) => times.findIndex((other) => Math.abs(other - time) < 0.25) === index,
  )
}

/**
 * Reads the player's duration once it is ready to play, bounded so an
 * unsupported file falls through to the time-based fallbacks instead of
 * hanging the cover pass.
 */
function waitForDuration(player: ReturnType<typeof createVideoPlayer>): Promise<number> {
  if (player.duration > 0) return Promise.resolve(player.duration)
  return new Promise((resolve) => {
    const subscription = player.addListener('statusChange', (event) => {
      if (event.status === 'readyToPlay') {
        clearTimeout(timer)
        subscription.remove()
        resolve(player.duration)
      }
    })
    const timer = setTimeout(() => {
      subscription.remove()
      resolve(player.duration)
    }, 8000)
  })
}

/**
 * Extracts a cover frame from a random point in the middle of a saved video
 * file (falling back to 1s in, then the first frame), stores it as a JPEG
 * beside the media in documents, and records it as the row's thumbnail.
 * Best-effort: unsupported files simply keep the placeholder cover.
 * Concurrent calls for the same video share one extraction.
 */
export function generateDownloadCover(
  userId: string,
  videoId: string,
  fileUri: string,
): Promise<string | null> {
  const existing = coverInFlight.get(videoId)
  if (existing) return existing
  const pending = (async (): Promise<string | null> => {
    const player = createVideoPlayer(fileUri)
    try {
      const duration = await waitForDuration(player)
      let savedUri: string | null = null
      for (const time of middleCoverTimes(duration)) {
        try {
          const [thumbnail] = await player.generateThumbnailsAsync([time], {
            maxWidth: 640,
          })
          if (!thumbnail) continue
          // The thumbnail is a native bitmap ref; render + save it through
          // the manipulator to turn it into a real JPEG file we can keep.
          const rendered = await ImageManipulator.manipulate(thumbnail).renderAsync()
          const saved = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: 0.75 })
          savedUri = saved.uri
          break
        } catch {
          /* no frame at this timestamp (very short clip?) — try the next one */
        }
      }
      if (!savedUri) return null
      const destination = coverDestination(videoId)
      deleteDownloadedFile(destination.uri)
      await new File(savedUri).copy(destination)
      deleteDownloadedFile(savedUri)
      await updateVideoDownloadMeta(userId, videoId, { thumbnailUrl: destination.uri })
      return destination.uri
    } catch {
      return null
    } finally {
      try {
        player.release()
      } catch {
        /* already released */
      }
    }
  })()
  coverInFlight.set(videoId, pending)
  void pending.finally(() => coverInFlight.delete(videoId))
  return pending
}

/**
 * Downloads a remote (YouTube) cover onto the phone so downloaded videos and
 * audio keep their picture without a connection, then points the row at the
 * local file. Best-effort: any failure keeps the remote URL and the partial
 * file is cleared on the next attempt. Concurrent calls share one transfer.
 */
export function downloadRemoteCover(
  userId: string,
  videoId: string,
  remoteUrl: string,
): Promise<string | null> {
  if (!/^https?:\/\//i.test(remoteUrl)) return Promise.resolve(null)
  const existing = coverInFlight.get(videoId)
  if (existing) return existing
  const pending = (async (): Promise<string | null> => {
    try {
      const destination = coverDestination(videoId)
      deleteDownloadedFile(destination.uri)
      const saved = await File.downloadFileAsync(remoteUrl, destination)
      if (!saved.exists || (fileSizeOf(saved) ?? 0) === 0) return null
      await updateVideoDownloadMeta(userId, videoId, { thumbnailUrl: saved.uri })
      return saved.uri
    } catch {
      return null
    }
  })()
  coverInFlight.set(videoId, pending)
  void pending.finally(() => coverInFlight.delete(videoId))
  return pending
}

/**
 * Makes sure a download row's cover is a local file: remote YouTube covers
 * are downloaded, local imports without one get a generated middle frame,
 * and rows that already have a local cover are left untouched.
 */
export function ensureLocalCover(row: VideoDownload): Promise<string | null> {
  if (row.thumbnailUrl.startsWith('file://')) return Promise.resolve(row.thumbnailUrl)
  if (/^https?:\/\//i.test(row.thumbnailUrl)) {
    return downloadRemoteCover(row.userId, row.videoId, row.thumbnailUrl)
  }
  if (row.kind === 'local') {
    return generateDownloadCover(row.userId, row.videoId, row.fileUri)
  }
  return Promise.resolve(null)
}

function fromRow(row: DownloadRow): VideoDownload {
  let cues: CaptionCue[] = []
  try {
    const parsed = JSON.parse(row.captions_json) as unknown
    if (Array.isArray(parsed)) {
      cues = parsed.filter(
        (cue): cue is CaptionCue =>
          typeof cue === 'object' &&
          cue !== null &&
          typeof (cue as CaptionCue).start === 'number' &&
          typeof (cue as CaptionCue).end === 'number' &&
          typeof (cue as CaptionCue).text === 'string',
      )
    }
  } catch {
    cues = []
  }
  return {
    id: row.id,
    userId: row.user_id,
    kind: row.kind === 'local' ? 'local' : row.kind === 'audio' ? 'audio' : 'youtube',
    videoId: row.video_id,
    title: row.title,
    channelId: row.channel_id,
    channelTitle: row.channel_title,
    thumbnailUrl: row.thumbnail_url ? resolveFileUri(row.thumbnail_url) : row.thumbnail_url,
    durationSeconds: row.duration_seconds,
    fileUri: resolveFileUri(row.file_uri),
    fileSize: row.file_size,
    qualityLabel: row.quality_label,
    groupId: row.group_id ?? null,
    categoryId: row.category_id ?? null,
    cues,
    positionSeconds: row.position_seconds,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

/**
 * iOS can move the app's documents container between launches. If the stored
 * absolute path is stale, the same file name inside today's downloads folder
 * is the real media file.
 */
function resolveFileUri(stored: string): string {
  try {
    if (new File(stored).exists) return stored
    const name = stored.split('/').pop()
    if (!name) return stored
    const candidate = new File(downloadsDirectory(), name)
    return candidate.exists ? candidate.uri : stored
  } catch {
    return stored
  }
}

export async function listVideoDownloads(userId: string): Promise<VideoDownload[]> {
  const db = await getDb()
  const rows = await db.getAllAsync<DownloadRow>(
    'SELECT * FROM video_downloads WHERE user_id = ? ORDER BY created_at DESC',
    userId,
  )
  return rows.map(fromRow)
}

export async function getVideoDownload(
  userId: string,
  videoId: string,
): Promise<VideoDownload | null> {
  const db = await getDb()
  const row = await db.getFirstAsync<DownloadRow>(
    'SELECT * FROM video_downloads WHERE user_id = ? AND video_id = ?',
    userId,
    videoId,
  )
  return row ? fromRow(row) : null
}

export interface SaveVideoDownloadInput {
  userId: string
  kind: DownloadKind
  videoId: string
  title: string
  channelId?: string | null
  channelTitle?: string
  thumbnailUrl?: string
  durationSeconds?: number | null
  fileUri: string
  fileSize?: number | null
  qualityLabel?: string | null
  groupId?: string | null
  categoryId?: string | null
  cues?: CaptionCue[]
}

export async function saveVideoDownload(
  input: SaveVideoDownloadInput,
): Promise<VideoDownload> {
  const db = await getDb()
  const existing = await db.getFirstAsync<{ id: string; created_at: string }>(
    'SELECT id, created_at FROM video_downloads WHERE user_id = ? AND video_id = ?',
    input.userId,
    input.videoId,
  )
  const now = nowIso()
  const id = existing?.id ?? newId()
  const createdAt = existing?.created_at ?? now
  await db.runAsync(
    `INSERT INTO video_downloads (
       id, user_id, kind, video_id, title, channel_id, channel_title, thumbnail_url,
       duration_seconds, file_uri, file_size, quality_label, group_id, category_id, captions_json,
       position_seconds, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
     ON CONFLICT(user_id, video_id) DO UPDATE SET
       kind = excluded.kind,
       title = excluded.title,
       channel_id = excluded.channel_id,
       channel_title = excluded.channel_title,
       thumbnail_url = COALESCE(excluded.thumbnail_url, video_downloads.thumbnail_url),
       duration_seconds = excluded.duration_seconds,
       file_uri = excluded.file_uri,
       file_size = excluded.file_size,
       quality_label = excluded.quality_label,
       group_id = COALESCE(excluded.group_id, video_downloads.group_id),
       category_id = COALESCE(excluded.category_id, video_downloads.category_id),
       captions_json = excluded.captions_json,
       updated_at = excluded.updated_at`,
    id,
    input.userId,
    input.kind,
    input.videoId,
    input.title,
    input.channelId ?? null,
    input.channelTitle ?? '',
    input.thumbnailUrl ?? '',
    input.durationSeconds ?? null,
    input.fileUri,
    input.fileSize ?? null,
    input.qualityLabel ?? null,
    input.groupId ?? null,
    input.categoryId ?? null,
    JSON.stringify(input.cues ?? []),
    createdAt,
    now,
  )
  const saved = await getVideoDownload(input.userId, input.videoId)
  if (!saved) throw new Error('The offline copy could not be saved.')
  return saved
}

export interface VideoDownloadMetaPatch {
  /** Custom display name; `undefined` keeps the current title. */
  title?: string
  /** Assigned Watch group; `null` clears the assignment. */
  groupId?: string | null
  /** Assigned word category; `null` clears the assignment. */
  categoryId?: string | null
  /** Cover image URI (local files); `undefined` keeps the current cover. */
  thumbnailUrl?: string | null
}

/**
 * Renames a saved file and/or reassigns its category without touching the
 * media file, captions or resume position. Fields left `undefined` keep
 * their stored value; `null` clears an assignment.
 */
export async function updateVideoDownloadMeta(
  userId: string,
  videoId: string,
  patch: VideoDownloadMetaPatch,
): Promise<void> {
  const sets: string[] = []
  const values: (string | null)[] = []
  if (patch.title !== undefined) {
    const title = patch.title.trim().slice(0, 300)
    if (!title) throw new Error('Give the video a name first.')
    sets.push('title = ?')
    values.push(title)
  }
  if (patch.groupId !== undefined) {
    sets.push('group_id = ?')
    values.push(patch.groupId)
  }
  if (patch.categoryId !== undefined) {
    sets.push('category_id = ?')
    values.push(patch.categoryId)
  }
  if (patch.thumbnailUrl !== undefined) {
    sets.push('thumbnail_url = ?')
    values.push(patch.thumbnailUrl ? patch.thumbnailUrl.slice(0, 2000) : null)
  }
  if (sets.length === 0) return
  const db = await getDb()
  await db.runAsync(
    `UPDATE video_downloads SET ${sets.join(', ')}, updated_at = ? WHERE user_id = ? AND video_id = ?`,
    ...values,
    nowIso(),
    userId,
    videoId,
  )
}

/** Replaces the saved captions, e.g. when a subtitle file is attached later. */
export async function updateVideoDownloadCues(
  userId: string,
  videoId: string,
  cues: CaptionCue[],
): Promise<void> {
  const db = await getDb()
  await db.runAsync(
    `UPDATE video_downloads
       SET captions_json = ?, updated_at = ?
     WHERE user_id = ? AND video_id = ?`,
    JSON.stringify(cues),
    nowIso(),
    userId,
    videoId,
  )
}

export async function updateVideoDownloadPosition(
  userId: string,
  videoId: string,
  positionSeconds: number,
  durationSeconds?: number | null,
): Promise<void> {
  const db = await getDb()
  await db.runAsync(
    `UPDATE video_downloads
       SET position_seconds = ?, duration_seconds = COALESCE(?, duration_seconds), updated_at = ?
     WHERE user_id = ? AND video_id = ?`,
    Math.max(0, Math.round(positionSeconds)),
    durationSeconds && durationSeconds > 0 ? Math.round(durationSeconds) : null,
    nowIso(),
    userId,
    videoId,
  )
}

/** Removes the row and its media file. Returns the row for callers that care. */
export async function deleteVideoDownload(
  userId: string,
  videoId: string,
): Promise<VideoDownload | null> {
  const record = await getVideoDownload(userId, videoId)
  if (!record) return null
  deleteDownloadedFile(record.fileUri)
  // Local covers are files in the downloads folder; remote thumbnails are not.
  if (record.thumbnailUrl.startsWith('file://')) {
    deleteDownloadedFile(record.thumbnailUrl)
  }
  const db = await getDb()
  await db.runAsync(
    'DELETE FROM video_downloads WHERE user_id = ? AND video_id = ?',
    userId,
    videoId,
  )
  return record
}

/**
 * Removes a row only while it still points at the transfer's own file, so a
 * newer download saved in the meantime is never deleted by an older cleanup.
 * The caller owns the file cleanup.
 */
export async function removeVideoDownloadIfFile(
  userId: string,
  videoId: string,
  fileUri: string,
): Promise<boolean> {
  const db = await getDb()
  const result = await db.runAsync(
    'DELETE FROM video_downloads WHERE user_id = ? AND video_id = ? AND file_uri = ?',
    userId,
    videoId,
    fileUri,
  )
  return result.changes > 0
}

export async function totalDownloadBytes(userId: string): Promise<number> {
  const db = await getDb()
  const row = await db.getFirstAsync<{ total: number | null }>(
    'SELECT SUM(file_size) AS total FROM video_downloads WHERE user_id = ?',
    userId,
  )
  return row?.total ?? 0
}

/** Human-readable size for the downloads list. */
export function formatBytes(bytes: number | null): string {
  if (!bytes || bytes <= 0) return '—'
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

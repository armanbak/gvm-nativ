import type { DownloadPauseState } from 'expo-file-system'
import type { CaptionCue, YoutubeVideoSummary } from '@wortschatz/shared'
import { getDb, nowIso } from './db'

/**
 * Persistent download queue storage. Every in-flight or paused offline
 * download has one row here (device-local, like `video_downloads`), carrying
 * the parts' partial files and native resume states so a transfer interrupted
 * by a failure, a pause, or an app restart can continue from the bytes
 * already on disk instead of starting over.
 */

export type QueuedDownloadPhase =
  | 'queued'
  | 'preparing'
  | 'captions'
  | 'downloading'
  | 'merging'
  | 'saving'
  | 'paused'
  | 'error'

export interface QueuedDownloadPart {
  role: 'single' | 'video' | 'audio'
  fileUri: string
  totalBytes: number
  bytesWritten: number
  done: boolean
  /** Stream identity (itag) used to re-pick the same stream on resume. */
  itag: number | null
  /** Last native pause state (`DownloadTask.savable()`), when captured. */
  pauseState: DownloadPauseState | null
}

export interface QueuedDownloadOptionItags {
  kind: 'progressive' | 'adaptive'
  itag: number
  videoItag?: number
  audioItag?: number
}

export interface QueuedLocalSource {
  uri: string
  name: string
  title: string
  groupId: string | null
  categoryId: string | null
  durationSeconds: number | null
  sourceKey: string
}

export interface QueuedDownloadRecord {
  userId: string
  videoId: string
  kind: 'youtube' | 'local' | 'audio'
  video: YoutubeVideoSummary
  cues: CaptionCue[] | null
  qualityLabel: string | null
  preferredQuality: string | null
  phase: QueuedDownloadPhase
  bytesWritten: number
  totalBytes: number
  error: string | null
  parts: QueuedDownloadPart[]
  destinationUri: string | null
  optionItags: QueuedDownloadOptionItags | null
  localSource: QueuedLocalSource | null
  createdAt: string
  updatedAt: string
}

interface QueueRow {
  user_id: string
  video_id: string
  kind: string
  video_json: string
  cues_json: string | null
  quality_label: string | null
  preferred_quality: string | null
  phase: string
  bytes_written: number
  total_bytes: number
  error: string | null
  parts_json: string
  destination_uri: string | null
  option_itags_json: string | null
  local_source_json: string | null
  created_at: string
  updated_at: string
}

const PHASES: QueuedDownloadPhase[] = [
  'queued',
  'preparing',
  'captions',
  'downloading',
  'merging',
  'saving',
  'paused',
  'error',
]

function parseJson<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

function recordFromRow(row: QueueRow): QueuedDownloadRecord | null {
  const video = parseJson<YoutubeVideoSummary | null>(row.video_json, null)
  if (!video || typeof video.videoId !== 'string') return null
  const parts = parseJson<QueuedDownloadPart[]>(row.parts_json, [])
  return {
    userId: row.user_id,
    videoId: row.video_id,
    kind: row.kind === 'local' ? 'local' : row.kind === 'audio' ? 'audio' : 'youtube',
    video,
    cues: parseJson<CaptionCue[] | null>(row.cues_json, null),
    qualityLabel: row.quality_label,
    preferredQuality: row.preferred_quality,
    phase: PHASES.includes(row.phase as QueuedDownloadPhase)
      ? (row.phase as QueuedDownloadPhase)
      : 'paused',
    bytesWritten: row.bytes_written,
    totalBytes: row.total_bytes,
    error: row.error,
    parts: Array.isArray(parts) ? parts : [],
    destinationUri: row.destination_uri,
    optionItags: parseJson<QueuedDownloadOptionItags | null>(row.option_itags_json, null),
    localSource: parseJson<QueuedLocalSource | null>(row.local_source_json, null),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

/** Inserts or replaces the queue row for one video. */
export async function upsertQueuedDownload(record: QueuedDownloadRecord): Promise<void> {
  const db = await getDb()
  const now = nowIso()
  await db.runAsync(
    `INSERT INTO download_queue (
       id, user_id, video_id, kind, video_json, cues_json, quality_label, preferred_quality,
       phase, bytes_written, total_bytes, error, parts_json, destination_uri,
       option_itags_json, local_source_json, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, video_id) DO UPDATE SET
       kind = excluded.kind,
       video_json = excluded.video_json,
       cues_json = excluded.cues_json,
       quality_label = excluded.quality_label,
       preferred_quality = excluded.preferred_quality,
       phase = excluded.phase,
       bytes_written = excluded.bytes_written,
       total_bytes = excluded.total_bytes,
       error = excluded.error,
       parts_json = excluded.parts_json,
       destination_uri = excluded.destination_uri,
       option_itags_json = excluded.option_itags_json,
       local_source_json = excluded.local_source_json,
       updated_at = excluded.updated_at`,
    `${record.userId}:${record.videoId}`,
    record.userId,
    record.videoId,
    record.kind,
    JSON.stringify(record.video),
    record.cues ? JSON.stringify(record.cues) : null,
    record.qualityLabel,
    record.preferredQuality,
    record.phase,
    Math.round(record.bytesWritten),
    Math.round(record.totalBytes),
    record.error,
    JSON.stringify(record.parts),
    record.destinationUri,
    record.optionItags ? JSON.stringify(record.optionItags) : null,
    record.localSource ? JSON.stringify(record.localSource) : null,
    record.createdAt,
    now,
  )
}

/** All queued downloads (oldest first), optionally for one profile. */
export async function listQueuedDownloads(
  userId?: string,
): Promise<QueuedDownloadRecord[]> {
  const db = await getDb()
  const rows = userId
    ? await db.getAllAsync<QueueRow>(
        'SELECT * FROM download_queue WHERE user_id = ? ORDER BY created_at ASC',
        userId,
      )
    : await db.getAllAsync<QueueRow>(
        'SELECT * FROM download_queue ORDER BY created_at ASC',
      )
  return rows
    .map(recordFromRow)
    .filter((record): record is QueuedDownloadRecord => record !== null)
}

export async function deleteQueuedDownload(
  userId: string,
  videoId: string,
): Promise<void> {
  const db = await getDb()
  await db.runAsync(
    'DELETE FROM download_queue WHERE user_id = ? AND video_id = ?',
    userId,
    videoId,
  )
}

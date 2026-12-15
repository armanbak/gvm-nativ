import type {
  Category,
  FollowedChannel,
  FollowChannelRequest,
  LibraryVideo,
  SavedPlaylist,
  VideoGroup,
  WatchHistoryItem,
  WatchHistoryRequest,
  YoutubeCategoryId,
  YoutubeChannelSummary,
} from '@wortschatz/shared'
import { Directory, File, Paths } from 'expo-file-system'
import { createCategory, deleteCategory, getCategory, updateCategory } from './words'
import { getDb, kvGet, kvSet, newId, nowIso } from './db'

/**
 * Local-first Watch storage. Groups are backed by real word-library categories
 * exactly like the web app, so words learned from a video file into the same
 * folder the video lives in. Rows are tombstoned rather than dropped so the
 * upcoming sync can carry deletions.
 */

const GROUP_COLORS = ['indigo', 'teal', 'plum', 'sage', 'sand', 'clay', 'rose', 'slate'] as const

type GroupRow = {
  id: string
  name: string
  category_id: string
  created_at: string
  updated_at: string
}

type VideoRow = {
  id: string
  group_id: string
  kind: string
  video_id: string
  title: string
  thumbnail_url: string | null
  channel_id: string | null
  channel_title: string | null
  duration_text: string | null
  created_at: string
  updated_at: string
}

type PlaylistRow = {
  id: string
  playlist_id: string
  title: string
  custom_title: string | null
  local_cover_uri: string | null
  group_id: string | null
  thumbnail_url: string | null
  channel_id: string | null
  channel_title: string | null
  video_count_text: string | null
  created_at: string
  updated_at: string
}

/**
 * A saved playlist plus its device-local dressing: the user's own name
 * (`customTitle`, hiding YouTube's) and the cover file pulled onto this
 * phone (`localCoverUri`). Neither syncs — the server row keeps YouTube's
 * title and remote thumbnail so other clients still render sensibly.
 */
export interface SavedPlaylistLocal extends SavedPlaylist {
  customTitle: string | null
  localCoverUri: string | null
}

/** The name to show: the user's own when set, else YouTube's. */
export function playlistDisplayTitle(
  playlist: Pick<SavedPlaylistLocal, 'title' | 'customTitle'>,
): string {
  return playlist.customTitle?.trim() || playlist.title
}

/** The cover to show: the on-device file when present, else the remote URL. */
export function playlistCoverUri(
  playlist: Pick<SavedPlaylistLocal, 'thumbnailUrl' | 'localCoverUri'>,
): string | null {
  return playlist.localCoverUri ?? playlist.thumbnailUrl ?? null
}

/** Where downloaded/picked playlist covers live: documents, safe from cache sweeps. */
export function playlistCoversDirectory(): Directory {
  const directory = new Directory(Paths.document, 'playlist-covers')
  if (!directory.exists) directory.create({ intermediates: true, idempotent: true })
  return directory
}

function playlistCoverFile(playlistId: string, suffix = '', extension = 'jpg'): File {
  const safe = playlistId.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64) || 'playlist'
  return new File(playlistCoversDirectory(), `${safe}${suffix}.${extension}`)
}

function deletePlaylistCoverFile(uri: string | null | undefined): void {
  if (!uri) return
  try {
    const file = new File(uri)
    if (file.exists) file.delete()
  } catch {
    /* a missing cover must not strand the playlist row */
  }
}

/** iOS can move the documents container; fall back to the same file name today. */
function resolveLocalCoverUri(stored: string | null): string | null {
  if (!stored) return null
  try {
    if (new File(stored).exists) return stored
    const name = stored.split('/').pop()
    if (name) {
      const candidate = new File(playlistCoversDirectory(), name)
      if (candidate.exists) return candidate.uri
    }
  } catch {
    /* fall through to the remote cover */
  }
  return null
}

type ChannelRow = {
  id: string
  channel_id: string
  title: string
  handle: string
  avatar_url: string
  banner_url: string
  description: string
  subscriber_text: string
  category: string
  created_at: string
}

type HistoryRow = {
  id: string
  video_id: string
  title: string
  channel_id: string | null
  channel_title: string
  thumbnail_url: string
  duration_text: string | null
  position_seconds: number
  duration_seconds: number | null
  watched_at: string
}

export interface VideoGroupWithVideos extends VideoGroup {
  videos: LibraryVideo[]
}

async function markDirty(entity: string, entityId: string, userId: string): Promise<void> {
  const db = await getDb()
  await db.runAsync(
    'INSERT OR IGNORE INTO sync_dirty (entity, entity_id, user_id) VALUES (?, ?, ?)',
    entity,
    entityId,
    userId,
  )
}

function thumbnailFor(videoId: string): string {
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`
}

function videoFromRow(row: VideoRow): LibraryVideo {
  return {
    id: row.id,
    groupId: row.group_id,
    kind: 'youtube',
    videoId: row.video_id,
    title: row.title,
    thumbnailUrl: row.thumbnail_url,
    channelId: row.channel_id,
    channelTitle: row.channel_title,
    durationText: row.duration_text,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function groupFromRow(row: GroupRow): VideoGroup {
  return {
    id: row.id,
    name: row.name,
    categoryId: row.category_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function playlistFromRow(row: PlaylistRow): SavedPlaylistLocal {
  return {
    id: row.id,
    playlistId: row.playlist_id,
    title: row.title,
    customTitle: row.custom_title ?? null,
    localCoverUri: resolveLocalCoverUri(row.local_cover_uri ?? null),
    groupId: row.group_id,
    thumbnailUrl: row.thumbnail_url,
    channelId: row.channel_id,
    channelTitle: row.channel_title,
    videoCountText: row.video_count_text,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function channelFromRow(row: ChannelRow): FollowedChannel {
  return {
    id: row.id,
    channelId: row.channel_id,
    title: row.title,
    handle: row.handle,
    avatarUrl: row.avatar_url,
    bannerUrl: row.banner_url,
    description: row.description,
    subscriberText: row.subscriber_text,
    category: row.category as YoutubeCategoryId | 'other',
    createdAt: row.created_at,
  }
}

function historyFromRow(row: HistoryRow): WatchHistoryItem {
  return {
    id: row.id,
    videoId: row.video_id,
    title: row.title,
    channelId: row.channel_id,
    channelTitle: row.channel_title,
    thumbnailUrl: row.thumbnail_url,
    durationText: row.duration_text,
    positionSeconds: row.position_seconds,
    durationSeconds: row.duration_seconds,
    watchedAt: row.watched_at,
  }
}

/* ------------------------------ library ---------------------------------- */

export async function listLibrary(userId: string): Promise<VideoGroupWithVideos[]> {
  const db = await getDb()
  const groups = await db.getAllAsync<GroupRow>(
    'SELECT * FROM video_groups WHERE user_id = ? AND deleted_at IS NULL ORDER BY created_at ASC',
    userId,
  )
  const out: VideoGroupWithVideos[] = []
  for (const row of groups) {
    const videos = await db.getAllAsync<VideoRow>(
      'SELECT * FROM library_videos WHERE user_id = ? AND group_id = ? AND deleted_at IS NULL ORDER BY created_at ASC',
      userId,
      row.id,
    )
    out.push({ ...groupFromRow(row), videos: videos.map(videoFromRow) })
  }
  return out
}

export async function getVideoGroup(
  userId: string,
  id: string,
): Promise<VideoGroup | null> {
  const db = await getDb()
  const row = await db.getFirstAsync<GroupRow>(
    'SELECT * FROM video_groups WHERE user_id = ? AND id = ? AND deleted_at IS NULL',
    userId,
    id,
  )
  return row ? groupFromRow(row) : null
}

export async function createVideoGroup(userId: string, name: string): Promise<VideoGroup> {
  const db = await getDb()
  const existing = await listLibrary(userId)
  const color = GROUP_COLORS[existing.length % GROUP_COLORS.length]!
  const category = await createCategory(userId, name.trim(), color)
  const id = newId()
  const now = nowIso()
  await db.runAsync(
    'INSERT INTO video_groups (id, user_id, name, category_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
    id,
    userId,
    name.trim(),
    category.id,
    now,
    now,
  )
  await markDirty('video_groups', id, userId)
  return (await getVideoGroup(userId, id))!
}

export async function renameVideoGroup(
  userId: string,
  id: string,
  name: string,
): Promise<VideoGroup | null> {
  const db = await getDb()
  const current = await getVideoGroup(userId, id)
  if (!current) return null
  const now = nowIso()
  await db.runAsync(
    'UPDATE video_groups SET name = ?, updated_at = ? WHERE id = ? AND user_id = ?',
    name.trim(),
    now,
    id,
    userId,
  )
  await updateCategory(userId, current.categoryId, { name: name.trim() })
  await markDirty('video_groups', id, userId)
  return getVideoGroup(userId, id)
}

export async function deleteVideoGroup(userId: string, id: string): Promise<boolean> {
  const db = await getDb()
  const current = await getVideoGroup(userId, id)
  if (!current) return false
  const now = nowIso()
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      'UPDATE library_videos SET deleted_at = ?, updated_at = ? WHERE user_id = ? AND group_id = ? AND deleted_at IS NULL',
      now,
      now,
      userId,
      id,
    )
    await db.runAsync(
      'UPDATE saved_playlists SET group_id = NULL, updated_at = ? WHERE user_id = ? AND group_id = ? AND deleted_at IS NULL',
      now,
      userId,
      id,
    )
    await db.runAsync(
      'UPDATE video_groups SET deleted_at = ?, updated_at = ? WHERE id = ? AND user_id = ?',
      now,
      now,
      id,
      userId,
    )
  })
  await markDirty('video_groups', id, userId)
  // The category mirrors the group; deleting it keeps the word library tidy.
  await deleteCategory(userId, current.categoryId)
  return true
}

/**
 * Finds the video group backed by a word category, creating the group row
 * (without a second category) when the category has none yet. This is how a
 * plain word category becomes a Watch/Locals category: one category, one group.
 */
const groupForCategoryInFlight = new Map<string, Promise<VideoGroup | null>>()

export async function ensureVideoGroupForCategory(
  userId: string,
  categoryId: string,
): Promise<VideoGroup | null> {
  // List-then-insert races under concurrent callers (import + first word
  // save): share one flight per category so only one group row is created.
  const flightKey = `${userId}:${categoryId}`
  const existing = groupForCategoryInFlight.get(flightKey)
  if (existing) return existing
  const flight = ensureVideoGroupForCategoryInner(userId, categoryId).finally(() => {
    groupForCategoryInFlight.delete(flightKey)
  })
  groupForCategoryInFlight.set(flightKey, flight)
  return flight
}

async function ensureVideoGroupForCategoryInner(
  userId: string,
  categoryId: string,
): Promise<VideoGroup | null> {
  const category = await getCategory(userId, categoryId)
  if (!category) return null
  const library = await listLibrary(userId)
  const existing = library.find((group) => group.categoryId === categoryId)
  if (existing) return existing
  const db = await getDb()
  const id = newId()
  const now = nowIso()
  await db.runAsync(
    'INSERT INTO video_groups (id, user_id, name, category_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
    id,
    userId,
    category.name.trim().slice(0, 60),
    categoryId,
    now,
    now,
  )
  await markDirty('video_groups', id, userId)
  return getVideoGroup(userId, id)
}

export async function createLibraryVideo(
  userId: string,
  input: {
    groupId: string
    videoId: string
    title: string
    thumbnailUrl?: string
    channelId?: string | null
    channelTitle?: string
    durationText?: string | null
  },
): Promise<LibraryVideo | null> {
  const db = await getDb()
  const group = await getVideoGroup(userId, input.groupId)
  if (!group) return null
  const duplicate = await db.getFirstAsync<{ id: string }>(
    'SELECT id FROM library_videos WHERE user_id = ? AND group_id = ? AND video_id = ? AND deleted_at IS NULL',
    userId,
    input.groupId,
    input.videoId,
  )
  if (duplicate) return null
  const id = newId()
  const now = nowIso()
  await db.runAsync(
    `INSERT INTO library_videos
       (id, user_id, group_id, kind, video_id, title, thumbnail_url, channel_id, channel_title, duration_text, created_at, updated_at)
     VALUES (?, ?, ?, 'youtube', ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    userId,
    input.groupId,
    input.videoId,
    input.title.trim().slice(0, 120),
    input.thumbnailUrl ?? thumbnailFor(input.videoId),
    input.channelId ?? null,
    input.channelTitle ?? null,
    input.durationText ?? null,
    now,
    now,
  )
  await markDirty('library_videos', id, userId)
  return videoFromRow(
    (await db.getFirstAsync<VideoRow>('SELECT * FROM library_videos WHERE id = ?', id))!,
  )
}

export async function updateLibraryVideo(
  userId: string,
  id: string,
  patch: { title?: string; groupId?: string },
): Promise<LibraryVideo | null> {
  const db = await getDb()
  const row = await db.getFirstAsync<VideoRow>(
    'SELECT * FROM library_videos WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
    id,
    userId,
  )
  if (!row) return null
  if (patch.groupId) {
    const group = await getVideoGroup(userId, patch.groupId)
    if (!group) return null
  }
  await db.runAsync(
    'UPDATE library_videos SET title = ?, group_id = ?, updated_at = ? WHERE id = ? AND user_id = ?',
    patch.title?.trim().slice(0, 120) ?? row.title,
    patch.groupId ?? row.group_id,
    nowIso(),
    id,
    userId,
  )
  await markDirty('library_videos', id, userId)
  const updated = await db.getFirstAsync<VideoRow>('SELECT * FROM library_videos WHERE id = ?', id)
  return updated ? videoFromRow(updated) : null
}

export async function deleteLibraryVideo(userId: string, id: string): Promise<boolean> {
  const db = await getDb()
  const row = await db.getFirstAsync<{ id: string }>(
    'SELECT id FROM library_videos WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
    id,
    userId,
  )
  if (!row) return false
  const now = nowIso()
  await db.runAsync(
    'UPDATE library_videos SET deleted_at = ?, updated_at = ? WHERE id = ? AND user_id = ?',
    now,
    now,
    id,
    userId,
  )
  await markDirty('library_videos', id, userId)
  return true
}

/* ------------------------------ playlists -------------------------------- */

export async function listSavedPlaylists(userId: string): Promise<SavedPlaylistLocal[]> {
  const db = await getDb()
  const rows = await db.getAllAsync<PlaylistRow>(
    'SELECT * FROM saved_playlists WHERE user_id = ? AND deleted_at IS NULL ORDER BY created_at ASC',
    userId,
  )
  return rows.map(playlistFromRow)
}

export async function getSavedPlaylist(
  userId: string,
  id: string,
): Promise<SavedPlaylistLocal | null> {
  const db = await getDb()
  const row = await db.getFirstAsync<PlaylistRow>(
    'SELECT * FROM saved_playlists WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
    id,
    userId,
  )
  return row ? playlistFromRow(row) : null
}

export interface SavePlaylistInput {
  playlistId: string
  title?: string
  /** The user's own name; `undefined` keeps any existing one, empty clears it. */
  customTitle?: string | null
  groupId?: string
  groupName?: string
  thumbnailUrl?: string | null
  channelId?: string | null
  channelTitle?: string | null
  videoCountText?: string | null
}

/**
 * Saves or updates one playlist; creates its group when none is chosen.
 * The cover is downloaded onto this phone as part of the save (best-effort:
 * a failed transfer simply leaves the remote URL in place).
 */
export async function savePlaylist(
  userId: string,
  input: SavePlaylistInput,
): Promise<SavedPlaylistLocal> {
  const db = await getDb()
  const now = nowIso()
  let title = input.title?.trim()
  let thumbnailUrl = input.thumbnailUrl ?? null
  let channelId = input.channelId ?? null
  let channelTitle = input.channelTitle ?? null
  let videoCountText = input.videoCountText ?? null

  if (!title) {
    try {
      const page = await fetchPlaylistPage(userId, input.playlistId, null, 1)
      title = page.title ?? input.playlistId
      thumbnailUrl ??= page.thumbnailUrl ?? null
      channelId ??= page.channelId ?? null
      channelTitle ??= page.channelTitle ?? null
      videoCountText ??= page.videoCountText ?? null
    } catch {
      title = input.playlistId
    }
  }

  let groupId = input.groupId ?? null
  if (groupId) {
    const group = await getVideoGroup(userId, groupId)
    if (!group) throw new Error('That video group no longer exists.')
  } else {
    const groupName =
      input.groupName?.trim() ||
      input.customTitle?.trim().slice(0, 60) ||
      title.slice(0, 60) ||
      'Playlist'
    const group = await createVideoGroup(userId, groupName)
    groupId = group.id
  }

  const existing = await db.getFirstAsync<PlaylistRow>(
    'SELECT * FROM saved_playlists WHERE user_id = ? AND playlist_id = ? AND deleted_at IS NULL',
    userId,
    input.playlistId,
  )
  // `undefined` preserves the name the user already chose; a value replaces it.
  const customTitle =
    input.customTitle !== undefined
      ? input.customTitle?.trim().slice(0, 300) || null
      : (existing?.custom_title ?? null)
  let savedId: string
  if (existing) {
    await db.runAsync(
      `UPDATE saved_playlists SET title = ?, custom_title = ?, group_id = ?, thumbnail_url = COALESCE(?, thumbnail_url),
         channel_id = COALESCE(?, channel_id), channel_title = COALESCE(?, channel_title),
         video_count_text = COALESCE(?, video_count_text), updated_at = ?
       WHERE id = ? AND user_id = ?`,
      title.slice(0, 300),
      customTitle,
      groupId,
      thumbnailUrl,
      channelId,
      channelTitle,
      videoCountText,
      now,
      existing.id,
      userId,
    )
    await markDirty('saved_playlists', existing.id, userId)
    savedId = existing.id
  } else {
    savedId = newId()
    await db.runAsync(
      `INSERT INTO saved_playlists
         (id, user_id, playlist_id, title, custom_title, group_id, thumbnail_url, channel_id, channel_title, video_count_text, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      savedId,
      userId,
      input.playlistId,
      title.slice(0, 300),
      customTitle,
      groupId,
      thumbnailUrl,
      channelId,
      channelTitle,
      videoCountText,
      now,
      now,
    )
    await markDirty('saved_playlists', savedId, userId)
  }

  // Pull the cover onto the phone whenever it is missing or the remote
  // picture changed; an existing (possibly user-picked) local cover for the
  // same remote picture is kept as-is.
  const saved = await getSavedPlaylist(userId, savedId)
  const remoteUrl = thumbnailUrl ?? existing?.thumbnail_url ?? null
  if (
    saved &&
    remoteUrl &&
    /^https?:\/\//i.test(remoteUrl) &&
    (!saved.localCoverUri || existing?.thumbnail_url !== remoteUrl)
  ) {
    await downloadPlaylistCover(userId, input.playlistId, remoteUrl)
  }
  return (await getSavedPlaylist(userId, savedId))!
}

/**
 * Sets (or clears, with an empty name) the user's own name for a saved
 * playlist. YouTube's title is untouched, so re-saving never clobbers it.
 */
export async function setPlaylistCustomTitle(
  userId: string,
  id: string,
  customTitle: string | null,
): Promise<SavedPlaylistLocal | null> {
  const db = await getDb()
  const row = await db.getFirstAsync<PlaylistRow>(
    'SELECT * FROM saved_playlists WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
    id,
    userId,
  )
  if (!row) return null
  const clean = customTitle?.trim().slice(0, 300) || null
  await db.runAsync(
    'UPDATE saved_playlists SET custom_title = ?, updated_at = ? WHERE id = ? AND user_id = ?',
    clean,
    nowIso(),
    id,
    userId,
  )
  await markDirty('saved_playlists', id, userId)
  return getSavedPlaylist(userId, id)
}

/** Cover downloads already running, so save-time and list-time work share one pass. */
const playlistCoverInFlight = new Map<string, Promise<string | null>>()

/**
 * Downloads a playlist's remote cover into documents and points the row at
 * the local file. `updated_at` is deliberately left alone: the column is
 * device-local and excluded from sync, so the push payload is unchanged.
 * Best-effort — any failure keeps the remote URL. Concurrent calls share
 * one transfer.
 */
export function downloadPlaylistCover(
  userId: string,
  playlistId: string,
  remoteUrl: string,
): Promise<string | null> {
  if (!/^https?:\/\//i.test(remoteUrl)) return Promise.resolve(null)
  const key = `${userId}:${playlistId}`
  const existing = playlistCoverInFlight.get(key)
  if (existing) return existing
  const pending = (async (): Promise<string | null> => {
    try {
      const db = await getDb()
      const row = await db.getFirstAsync<PlaylistRow>(
        'SELECT * FROM saved_playlists WHERE user_id = ? AND playlist_id = ? AND deleted_at IS NULL',
        userId,
        playlistId,
      )
      if (!row) return null
      const destination = playlistCoverFile(playlistId)
      deletePlaylistCoverFile(destination.uri)
      const saved = await File.downloadFileAsync(remoteUrl, destination)
      if (!saved.exists || saved.size === 0) return null
      await db.runAsync(
        'UPDATE saved_playlists SET local_cover_uri = ? WHERE user_id = ? AND playlist_id = ?',
        saved.uri,
        userId,
        playlistId,
      )
      // A replaced user-picked cover leaves its timestamped file behind.
      if (row.local_cover_uri && resolveLocalCoverUri(row.local_cover_uri) !== saved.uri) {
        deletePlaylistCoverFile(row.local_cover_uri)
      }
      return saved.uri
    } catch {
      return null
    }
  })()
  playlistCoverInFlight.set(key, pending)
  void pending.finally(() => playlistCoverInFlight.delete(key))
  return pending
}

/** Makes sure a saved playlist has its cover on this phone (list-time backfill). */
export function ensurePlaylistCoverLocal(
  userId: string,
  playlist: SavedPlaylistLocal,
): Promise<string | null> {
  if (playlist.localCoverUri) return Promise.resolve(playlist.localCoverUri)
  if (playlist.thumbnailUrl && /^https?:\/\//i.test(playlist.thumbnailUrl)) {
    return downloadPlaylistCover(userId, playlist.playlistId, playlist.thumbnailUrl)
  }
  return Promise.resolve(null)
}

/**
 * Copies a user-picked photo into documents as the playlist's cover.
 * The timestamped file name keeps image caches from showing the old cover.
 */
export async function setPlaylistCoverFromFile(
  userId: string,
  id: string,
  sourceUri: string,
): Promise<SavedPlaylistLocal | null> {
  const row = await getSavedPlaylist(userId, id)
  if (!row) return null
  const extension =
    /\.(png|webp|heic)$/i.exec(sourceUri)?.[1]?.toLowerCase() ?? 'jpg'
  const destination = playlistCoverFile(row.playlistId, `-${Date.now()}`, extension)
  await new File(sourceUri).copy(destination)
  const db = await getDb()
  await db.runAsync(
    'UPDATE saved_playlists SET local_cover_uri = ?, updated_at = ? WHERE id = ? AND user_id = ?',
    destination.uri,
    nowIso(),
    id,
    userId,
  )
  await markDirty('saved_playlists', id, userId)
  if (row.localCoverUri && row.localCoverUri !== destination.uri) {
    deletePlaylistCoverFile(row.localCoverUri)
  }
  return getSavedPlaylist(userId, id)
}

/** Drops any picked cover and downloads YouTube's cover again instead. */
export async function resetPlaylistCoverToYouTube(
  userId: string,
  id: string,
): Promise<SavedPlaylistLocal | null> {
  const row = await getSavedPlaylist(userId, id)
  if (!row) return null
  deletePlaylistCoverFile(row.localCoverUri)
  const db = await getDb()
  await db.runAsync(
    'UPDATE saved_playlists SET local_cover_uri = NULL WHERE id = ? AND user_id = ?',
    id,
    userId,
  )
  if (row.thumbnailUrl) {
    await downloadPlaylistCover(userId, row.playlistId, row.thumbnailUrl)
  }
  return getSavedPlaylist(userId, id)
}

export async function deleteSavedPlaylist(userId: string, id: string): Promise<boolean> {
  const db = await getDb()
  const row = await db.getFirstAsync<PlaylistRow>(
    'SELECT * FROM saved_playlists WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
    id,
    userId,
  )
  if (!row) return false
  const now = nowIso()
  await db.runAsync(
    'UPDATE saved_playlists SET deleted_at = ?, updated_at = ? WHERE id = ? AND user_id = ?',
    now,
    now,
    id,
    userId,
  )
  await markDirty('saved_playlists', id, userId)
  deletePlaylistCoverFile(row.local_cover_uri)
  return true
}

/* ------------------------------- channels -------------------------------- */

export async function listFollowedChannels(userId: string): Promise<FollowedChannel[]> {
  const db = await getDb()
  const rows = await db.getAllAsync<ChannelRow>(
    'SELECT * FROM followed_channels WHERE user_id = ? AND deleted_at IS NULL ORDER BY created_at DESC',
    userId,
  )
  return rows.map(channelFromRow)
}

export async function followChannel(
  userId: string,
  input: FollowChannelRequest,
): Promise<FollowedChannel> {
  const db = await getDb()
  const now = nowIso()
  const existing = await db.getFirstAsync<ChannelRow>(
    'SELECT * FROM followed_channels WHERE user_id = ? AND channel_id = ? AND deleted_at IS NULL',
    userId,
    input.channelId,
  )
  const values = {
    title: (input.title ?? existing?.title ?? input.channelId).slice(0, 300),
    handle: (input.handle ?? existing?.handle ?? '').slice(0, 300),
    avatarUrl: (input.avatarUrl ?? existing?.avatar_url ?? '').slice(0, 2000),
    bannerUrl: (input.bannerUrl ?? existing?.banner_url ?? '').slice(0, 2000),
    description: (input.description ?? existing?.description ?? '').slice(0, 2000),
    subscriberText: (input.subscriberText ?? existing?.subscriber_text ?? '').slice(0, 80),
    category: (input.category ?? existing?.category ?? 'other') as string,
  }
  if (existing) {
    await db.runAsync(
      `UPDATE followed_channels SET title = ?, handle = ?, avatar_url = ?, banner_url = ?,
         description = ?, subscriber_text = ?, category = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`,
      values.title,
      values.handle,
      values.avatarUrl,
      values.bannerUrl,
      values.description,
      values.subscriberText,
      values.category,
      now,
      existing.id,
      userId,
    )
    await markDirty('followed_channels', existing.id, userId)
    const row = await db.getFirstAsync<ChannelRow>('SELECT * FROM followed_channels WHERE id = ?', existing.id)
    return channelFromRow(row!)
  }
  const id = newId()
  await db.runAsync(
    `INSERT INTO followed_channels
       (id, user_id, channel_id, title, handle, avatar_url, banner_url, description, subscriber_text, category, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    userId,
    input.channelId,
    values.title,
    values.handle,
    values.avatarUrl,
    values.bannerUrl,
    values.description,
    values.subscriberText,
    values.category,
    now,
    now,
  )
  await markDirty('followed_channels', id, userId)
  const row = await db.getFirstAsync<ChannelRow>('SELECT * FROM followed_channels WHERE id = ?', id)
  return channelFromRow(row!)
}

export async function unfollowChannel(userId: string, channelId: string): Promise<boolean> {
  const db = await getDb()
  const row = await db.getFirstAsync<{ id: string }>(
    'SELECT id FROM followed_channels WHERE user_id = ? AND channel_id = ? AND deleted_at IS NULL',
    userId,
    channelId,
  )
  if (!row) return false
  const now = nowIso()
  await db.runAsync(
    'UPDATE followed_channels SET deleted_at = ?, updated_at = ? WHERE id = ? AND user_id = ?',
    now,
    now,
    row.id,
    userId,
  )
  await markDirty('followed_channels', row.id, userId)
  return true
}

/* ------------------------------- history --------------------------------- */

export async function listWatchHistory(
  userId: string,
  limit = 40,
): Promise<WatchHistoryItem[]> {
  const db = await getDb()
  const rows = await db.getAllAsync<HistoryRow>(
    'SELECT * FROM watch_history WHERE user_id = ? AND deleted_at IS NULL ORDER BY watched_at DESC LIMIT ?',
    userId,
    Math.min(100, Math.max(1, limit)),
  )
  return rows.map(historyFromRow)
}

export async function upsertWatchHistory(
  userId: string,
  input: WatchHistoryRequest,
): Promise<WatchHistoryItem> {
  const db = await getDb()
  const now = nowIso()
  const existing = await db.getFirstAsync<HistoryRow>(
    'SELECT * FROM watch_history WHERE user_id = ? AND video_id = ? AND deleted_at IS NULL',
    userId,
    input.videoId,
  )
  if (existing) {
    await db.runAsync(
      `UPDATE watch_history SET title = ?, channel_id = ?, channel_title = ?, thumbnail_url = ?,
         duration_text = ?, position_seconds = ?, duration_seconds = ?, watched_at = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`,
      (input.title ?? existing.title).slice(0, 300),
      input.channelId !== undefined ? input.channelId : existing.channel_id,
      (input.channelTitle ?? existing.channel_title).slice(0, 300),
      input.thumbnailUrl ?? existing.thumbnail_url,
      input.durationText !== undefined ? input.durationText : existing.duration_text,
      Math.round(input.positionSeconds ?? existing.position_seconds),
      input.durationSeconds !== undefined
        ? input.durationSeconds === null
          ? null
          : Math.round(input.durationSeconds)
        : existing.duration_seconds,
      now,
      now,
      existing.id,
      userId,
    )
    await markDirty('watch_history', existing.id, userId)
    const row = await db.getFirstAsync<HistoryRow>('SELECT * FROM watch_history WHERE id = ?', existing.id)
    await trimHistory(userId)
    return historyFromRow(row!)
  }
  const id = newId()
  await db.runAsync(
    `INSERT INTO watch_history
       (id, user_id, video_id, title, channel_id, channel_title, thumbnail_url, duration_text,
        position_seconds, duration_seconds, watched_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    userId,
    input.videoId,
    (input.title ?? 'YouTube video').slice(0, 300),
    input.channelId ?? null,
    (input.channelTitle ?? '').slice(0, 300),
    input.thumbnailUrl ?? thumbnailFor(input.videoId),
    input.durationText ?? null,
    Math.round(input.positionSeconds ?? 0),
    input.durationSeconds === undefined || input.durationSeconds === null
      ? null
      : Math.round(input.durationSeconds),
    now,
    now,
    now,
  )
  await markDirty('watch_history', id, userId)
  const row = await db.getFirstAsync<HistoryRow>('SELECT * FROM watch_history WHERE id = ?', id)
  await trimHistory(userId)
  return historyFromRow(row!)
}

async function trimHistory(userId: string): Promise<void> {
  const db = await getDb()
  const cutoff = await db.getFirstAsync<{ watched_at: string }>(
    'SELECT watched_at FROM watch_history WHERE user_id = ? AND deleted_at IS NULL ORDER BY watched_at DESC LIMIT 1 OFFSET 100',
    userId,
  )
  if (!cutoff) return
  const now = nowIso()
  await db.runAsync(
    'UPDATE watch_history SET deleted_at = ?, updated_at = ? WHERE user_id = ? AND deleted_at IS NULL AND watched_at < ?',
    now,
    now,
    userId,
    cutoff.watched_at,
  )
}

export async function deleteWatchHistory(userId: string, videoId: string): Promise<boolean> {
  const db = await getDb()
  const row = await db.getFirstAsync<{ id: string }>(
    'SELECT id FROM watch_history WHERE user_id = ? AND video_id = ? AND deleted_at IS NULL',
    userId,
    videoId,
  )
  if (!row) return false
  const now = nowIso()
  await db.runAsync(
    'UPDATE watch_history SET deleted_at = ?, updated_at = ? WHERE id = ? AND user_id = ?',
    now,
    now,
    row.id,
    userId,
  )
  await markDirty('watch_history', row.id, userId)
  return true
}

export async function clearWatchHistory(userId: string): Promise<void> {
  const db = await getDb()
  const now = nowIso()
  await db.runAsync(
    'UPDATE watch_history SET deleted_at = ?, updated_at = ? WHERE user_id = ? AND deleted_at IS NULL',
    now,
    now,
    userId,
  )
  const rows = await db.getAllAsync<{ id: string }>(
    'SELECT id FROM watch_history WHERE user_id = ? AND deleted_at = ?',
    userId,
    now,
  )
  for (const row of rows) await markDirty('watch_history', row.id, userId)
}

/* ---------------------------- video section ------------------------------ */

export interface VideoDestination {
  sectionId: string
  sectionName: string
  groupId: string
}

/**
 * Resolves where words learned from a video file: the video's group when
 * known, otherwise an auto-created "My Videos" group — then a section named
 * after the video inside that group's category.
 *
 * A category alone is enough: its group is found or created on the spot
 * (see ensureVideoGroupForCategory), and a group alone is enough too, its
 * category is read back. Dangling ids (a deleted category/group) degrade
 * to the My Videos fallback instead of filing into a tombstone.
 */
const resolveSectionInFlight = new Map<string, Promise<VideoDestination | null>>()

export async function resolveVideoSection(
  userId: string,
  shelf: { groupId: string | null; categoryId: string | null; title: string },
): Promise<VideoDestination | null> {
  // Concurrent resolutions for the same shelf (local import racing a first
  // word save) must not both list-then-create the same section.
  const flightKey = `${userId}:${shelf.groupId ?? ''}:${shelf.categoryId ?? ''}:${shelf.title.trim().toLowerCase().slice(0, 60)}`
  const existing = resolveSectionInFlight.get(flightKey)
  if (existing) return existing
  const flight = resolveVideoSectionInner(userId, shelf).finally(() => {
    resolveSectionInFlight.delete(flightKey)
  })
  resolveSectionInFlight.set(flightKey, flight)
  return flight
}

async function resolveVideoSectionInner(
  userId: string,
  shelf: { groupId: string | null; categoryId: string | null; title: string },
): Promise<VideoDestination | null> {
  try {
    const { createSection, listSections } = await import('./words')
    let groupId = shelf.groupId
    let categoryId = shelf.categoryId
    if (!categoryId && groupId) {
      const group = await getVideoGroup(userId, groupId)
      if (group) categoryId = group.categoryId
      else groupId = null
    }
    if (categoryId) {
      const category = await getCategory(userId, categoryId)
      if (!category) {
        categoryId = null
        groupId = null
      } else if (!groupId) {
        const group = await ensureVideoGroupForCategory(userId, categoryId)
        if (group) groupId = group.id
      } else {
        const group = await getVideoGroup(userId, groupId)
        if (!group || group.categoryId !== categoryId) {
          const ensured = await ensureVideoGroupForCategory(userId, categoryId)
          if (ensured) groupId = ensured.id
        }
      }
    }
    if (!groupId || !categoryId) {
      const library = await listLibrary(userId)
      const mine = library.find((group) => group.name.toLowerCase() === 'my videos')
      if (mine) {
        groupId = mine.id
        categoryId = mine.categoryId
      } else {
        const created = await createVideoGroup(userId, 'My Videos')
        groupId = created.id
        categoryId = created.categoryId
      }
    }
    const clean = shelf.title.trim().slice(0, 60) || 'Video words'
    const sections = await listSections(userId)
    const found = sections.find(
      (section) =>
        section.categoryId === categoryId &&
        section.name.toLowerCase() === clean.toLowerCase(),
    )
    if (found) return { sectionId: found.id, sectionName: found.name, groupId }
    const created = await createSection(userId, categoryId, clean)
    return { sectionId: created.id, sectionName: created.name, groupId }
  } catch {
    return null
  }
}

/* ------------------------------- captions -------------------------------- */

export interface CachedCaptions {
  videoId: string
  title: string
  track: { lang: string; kind: 'manual' | 'asr'; cues: { start: number; end: number; text: string }[] }
  meta: {
    videoId: string
    title: string
    channelId: string | null
    channelTitle: string
    thumbnailUrl: string
    durationSeconds: number | null
    viewCount: number | null
    description: string
    publishedAt: string | null
  } | null
  fetchedAt: string
}

export async function readCachedCaptions(videoId: string): Promise<CachedCaptions | null> {
  const db = await getDb()
  const row = await db.getFirstAsync<{
    video_id: string
    title: string
    captions_json: string
    meta_json: string | null
    fetched_at: string
  }>('SELECT * FROM video_captions WHERE video_id = ?', videoId)
  if (!row) return null
  try {
    return {
      videoId: row.video_id,
      title: row.title,
      track: JSON.parse(row.captions_json) as CachedCaptions['track'],
      meta: row.meta_json ? (JSON.parse(row.meta_json) as CachedCaptions['meta']) : null,
      fetchedAt: row.fetched_at,
    }
  } catch {
    return null
  }
}

export async function writeCachedCaptions(
  videoId: string,
  title: string,
  track: CachedCaptions['track'],
  meta: CachedCaptions['meta'],
): Promise<void> {
  const db = await getDb()
  await db.runAsync(
    `INSERT INTO video_captions (video_id, title, captions_json, meta_json, fetched_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(video_id) DO UPDATE SET title = excluded.title,
       captions_json = excluded.captions_json, meta_json = excluded.meta_json, fetched_at = excluded.fetched_at`,
    videoId,
    title,
    JSON.stringify(track),
    meta ? JSON.stringify(meta) : null,
    nowIso(),
  )
}

/* ------------------------------ kv helpers ------------------------------- */

export async function readJson<T>(key: string): Promise<T | null> {
  const raw = await kvGet(key)
  if (!raw) return null
  try {
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}

export async function writeJson(key: string, value: unknown): Promise<void> {
  await kvSet(key, JSON.stringify(value))
}

/* --------------------------- worker calls -------------------------------- */

export interface PlaylistPage {
  playlistId: string
  title: string | null
  videos: {
    videoId: string
    title: string
    thumbnailUrl?: string
    channelId?: string | null
    channelTitle?: string
    durationText?: string | null
  }[]
  nextCursor: string | null
  thumbnailUrl?: string | null
  channelId?: string | null
  channelTitle?: string | null
  videoCountText?: string | null
}

/** Paginated playlist proxy; used by the preview sheet and the playlist view. */
export async function fetchPlaylistPage(
  profileId: string,
  playlistId: string,
  cursor: string | null,
  limit = 25,
  query = '',
): Promise<PlaylistPage> {
  const { getJson } = await import('./api')
  const params = new URLSearchParams({ limit: String(limit) })
  if (cursor) params.set('cursor', cursor)
  if (query.trim()) params.set('q', query.trim())
  return getJson<PlaylistPage>(
    profileId,
    `/captions/playlist/${encodeURIComponent(playlistId)}?${params.toString()}`,
  )
}

export interface CaptionsResponse {
  videoId: string
  title: string
  track: { lang: string; kind: 'manual' | 'asr'; cues: { start: number; end: number; text: string }[] }
  meta: CachedCaptions['meta']
  cached: boolean
}

/** Worker captions first, local cache second, so repeats work offline. */
export async function fetchCaptions(profileId: string, videoId: string): Promise<CaptionsResponse> {
  const { getJson } = await import('./api')
  try {
    const response = await getJson<CaptionsResponse>(profileId, `/captions/${videoId}`)
    await writeCachedCaptions(videoId, response.title, response.track, response.meta)
    return response
  } catch (error) {
    const cached = await readCachedCaptions(videoId)
    if (cached) {
      return {
        videoId: cached.videoId,
        title: cached.title,
        track: cached.track,
        meta: cached.meta,
        cached: true,
      }
    }
    throw error
  }
}

export function channelSummaryToFollow(
  channel: YoutubeChannelSummary,
): FollowChannelRequest {
  return {
    channelId: channel.channelId,
    title: channel.title || undefined,
    handle: channel.handle || undefined,
    avatarUrl: channel.avatarUrl || undefined,
    bannerUrl: channel.bannerUrl || undefined,
    description: channel.description || undefined,
    subscriberText: channel.subscriberText || undefined,
    category: channel.category,
  }
}

export async function categoryForGroup(
  userId: string,
  groupId: string,
): Promise<Category | null> {
  const group = await getVideoGroup(userId, groupId)
  if (!group) return null
  return getCategory(userId, group.categoryId)
}

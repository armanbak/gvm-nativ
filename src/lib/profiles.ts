import { DEFAULT_SETTINGS, normalizeSettings, type Settings } from '@wortschatz/shared/settings'
import { getDb, kvDelete, kvGet, kvSet, newId, nowIso } from './db'
import { DEFAULT_SERVER_URL } from './api'
import { deleteDownloadedFile, listVideoDownloads } from './downloads'
import { deleteServerToken, saveServerToken } from './server-token'

/** A local-first profile. `serverUserId` is set once it is linked for sync. */
export interface LocalProfile {
  id: string
  name: string
  settings: Settings
  serverUrl: string | null
  serverUserId: string | null
  linkedAt: string | null
  createdAt: string
  updatedAt: string
}

interface ProfileRow {
  id: string
  name: string
  settings_json: string
  server_url: string | null
  server_user_id: string | null
  linked_at: string | null
  created_at: string
  updated_at: string
}

const ACTIVE_KEY = 'activeProfileId'

function toProfile(row: ProfileRow): LocalProfile {
  let raw: Partial<Settings> = {}
  try {
    raw = JSON.parse(row.settings_json) as Partial<Settings>
  } catch {
    raw = {}
  }
  return {
    id: row.id,
    name: row.name,
    settings: normalizeSettings(raw),
    serverUrl: row.server_url,
    serverUserId: row.server_user_id,
    linkedAt: row.linked_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export async function listProfiles(): Promise<LocalProfile[]> {
  const db = await getDb()
  const rows = await db.getAllAsync<ProfileRow>(
    'SELECT * FROM profiles ORDER BY created_at ASC',
  )
  return rows.map(toProfile)
}

export async function getProfile(id: string): Promise<LocalProfile | null> {
  const db = await getDb()
  const row = await db.getFirstAsync<ProfileRow>('SELECT * FROM profiles WHERE id = ?', id)
  return row ? toProfile(row) : null
}

export async function getActiveProfile(): Promise<LocalProfile | null> {
  const id = await kvGet(ACTIVE_KEY)
  if (!id) return null
  const profile = await getProfile(id)
  if (!profile) await kvDelete(ACTIVE_KEY)
  return profile
}

export async function setActiveProfile(id: string): Promise<void> {
  await kvSet(ACTIVE_KEY, id)
}

export async function clearActiveProfile(): Promise<void> {
  await kvDelete(ACTIVE_KEY)
}

export async function createLocalProfile(
  name: string,
  settings: Partial<Settings> = {},
): Promise<LocalProfile> {
  const db = await getDb()
  const id = newId()
  const now = nowIso()
  const normalized = normalizeSettings({ ...DEFAULT_SETTINGS, ...settings })
  // New accounts start on the default server; the user still chooses (or
  // creates) the sync account on it before anything syncs.
  await db.runAsync(
    `INSERT INTO profiles (id, name, settings_json, server_url, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    id,
    name,
    JSON.stringify(normalized),
    DEFAULT_SERVER_URL,
    now,
    now,
  )
  return (await getProfile(id))!
}

export async function saveProfileSettings(id: string, settings: Settings): Promise<void> {
  const db = await getDb()
  await db.runAsync(
    'UPDATE profiles SET settings_json = ?, updated_at = ? WHERE id = ?',
    JSON.stringify(settings),
    nowIso(),
    id,
  )
}

export async function renameProfile(id: string, name: string): Promise<void> {
  const db = await getDb()
  await db.runAsync(
    'UPDATE profiles SET name = ?, updated_at = ? WHERE id = ?',
    name.trim(),
    nowIso(),
    id,
  )
}

export async function linkProfile(
  id: string,
  serverUrl: string,
  serverUserId: string,
  token: string,
  serverName = '',
): Promise<void> {
  const db = await getDb()
  const now = nowIso()
  const previous = await db.getFirstAsync<{
    server_url: string | null
    server_user_id: string | null
  }>('SELECT server_url, server_user_id FROM profiles WHERE id = ?', id)
  const changed =
    previous?.server_url !== serverUrl || previous?.server_user_id !== serverUserId
  await db.runAsync(
    `UPDATE profiles
     SET server_url = ?, server_user_id = ?, linked_at = ?, updated_at = ?
     WHERE id = ?`,
    serverUrl,
    serverUserId,
    now,
    now,
    id,
  )
  // A different account means the old cursor points into another server's
  // change feed, so start over from a snapshot.
  if (changed) await db.runAsync('DELETE FROM sync_state WHERE profile_id = ?', id)
  await saveServerToken(id, token)
  await kvDelete(`lastServerUser:${id}`)
  if (serverName) await kvSet(`serverProfileName:${id}`, serverName)
  else await kvDelete(`serverProfileName:${id}`)
}

/** The server-side profile name is display-only, so it stays out of the DB. */
export async function readServerProfileName(id: string): Promise<string | null> {
  return kvGet(`serverProfileName:${id}`)
}

export async function unlinkProfile(id: string): Promise<void> {
  const db = await getDb()
  const previous = await db.getFirstAsync<{ server_user_id: string | null }>(
    'SELECT server_user_id FROM profiles WHERE id = ?',
    id,
  )
  await db.runAsync(
    `UPDATE profiles
     SET server_url = NULL, server_user_id = NULL, linked_at = NULL, updated_at = ?
     WHERE id = ?`,
    nowIso(),
    id,
  )
  await deleteServerToken(id)
  await kvDelete(`serverProfileName:${id}`)
  if (previous?.server_user_id) {
    // Kept so a later link cannot quietly pull the same server rows over a
    // different local profile that still owns them.
    await kvSet(`lastServerUser:${id}`, previous.server_user_id)
  }
  await db.runAsync('DELETE FROM sync_state WHERE profile_id = ?', id)
}

export async function deleteProfile(id: string): Promise<void> {
  const db = await getDb()
  // Offline videos are device-local but still belong to this profile; collect
  // their files before the rows disappear so deleting a profile frees the MP4s.
  const downloads = await listVideoDownloads(id).catch(() => [])
  // Same for playlist covers pulled onto this phone.
  const playlistCovers = await db
    .getAllAsync<{ local_cover_uri: string | null }>(
      'SELECT local_cover_uri FROM saved_playlists WHERE user_id = ? AND local_cover_uri IS NOT NULL',
      id,
    )
    .catch(() => [] as { local_cover_uri: string | null }[])
  await db.withTransactionAsync(async () => {
    for (const table of [
      'profiles',
      'categories',
      'sections',
      'words',
      'section_words',
      'category_words',
      'meanings',
      'examples',
      'video_groups',
      'library_videos',
      'saved_playlists',
      'followed_channels',
      'watch_history',
      'video_downloads',
      'user_books',
      'book_highlights',
      'saved_reading_texts',
      'misc_items',
      'sync_dirty',
      'sync_state',
    ]) {
      if (table === 'profiles') {
        await db.runAsync('DELETE FROM profiles WHERE id = ?', id)
      } else if (table === 'sync_state') {
        await db.runAsync('DELETE FROM sync_state WHERE profile_id = ?', id)
      } else {
        await db.runAsync(`DELETE FROM ${table} WHERE user_id = ?`, id)
      }
    }
    await db.runAsync('DELETE FROM words_fts WHERE word_id NOT IN (SELECT id FROM words)')
  })
  for (const download of downloads) {
    deleteDownloadedFile(download.fileUri)
    if (download.thumbnailUrl.startsWith('file://')) {
      deleteDownloadedFile(download.thumbnailUrl)
    }
  }
  for (const cover of playlistCovers) {
    if (cover.local_cover_uri) deleteDownloadedFile(cover.local_cover_uri)
  }
  if ((await kvGet(ACTIVE_KEY)) === id) await kvDelete(ACTIVE_KEY)
  await deleteServerToken(id)
  await kvDelete(`serverProfileName:${id}`)
  await kvDelete(`lastServerUser:${id}`)
}

/** Another local profile already carrying the same server account. */
export async function findConflictingLink(
  serverUrl: string,
  serverUserId: string,
  exceptId: string,
): Promise<{ id: string; name: string } | null> {
  const db = await getDb()
  const row = await db.getFirstAsync<{ id: string; name: string }>(
    `SELECT id, name FROM profiles
     WHERE id != ? AND server_user_id = ? AND lower(trim(server_url, '/')) = lower(trim(?, '/'))
     LIMIT 1`,
    exceptId,
    serverUserId,
    serverUrl,
  )
  if (row) return row

  // A disconnected profile keeps its rows, so linking another local profile
  // to the same server account would overwrite them (ids are the server ids).
  const marks = await db.getAllAsync<{ key: string; value: string }>(
    "SELECT key, value FROM kv WHERE key LIKE 'lastServerUser:%'",
  )
  const match = marks.find(
    (entry) =>
      entry.value === serverUserId &&
      entry.key.slice('lastServerUser:'.length) !== exceptId,
  )
  if (!match) return null
  const previous = await db.getFirstAsync<{ id: string; name: string }>(
    'SELECT id, name FROM profiles WHERE id = ?',
    match.key.slice('lastServerUser:'.length),
  )
  return previous ?? null
}

/** True when a profile exists but has no local words yet. */
export async function isProfileEmpty(id: string): Promise<boolean> {
  const db = await getDb()
  const row = await db.getFirstAsync<{ count: number }>(
    'SELECT COUNT(*) AS count FROM words WHERE user_id = ? AND deleted_at IS NULL',
    id,
  )
  return (row?.count ?? 0) === 0
}

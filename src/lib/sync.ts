import { apiFetch, ApiError, serverConfig } from './api'
import { getDb, kvGet, kvSet, newId, nowIso } from './db'
import { rebuildWordFts, refreshWordFts } from './words'

/**
 * Native sync client. The device pushes rows from `sync_dirty` and pulls the
 * server change feed from its cursor. Conflicts resolve per row with
 * last-write-wins on the row timestamp and the device id as a tiebreak, which
 * is exactly what the worker's `/api/sync` route implements.
 */

type Row = Record<string, unknown>
type Bind = string | number | null

interface EntityConfig {
  entity: string
  table: string
  /** Writable columns, excluding `user_id` (the server always owns it). */
  columns: string[]
  pk: string[]
  entityId: (row: Row) => string
  keyFromId: (id: string) => Row
}

const single = (): Pick<EntityConfig, 'entityId' | 'keyFromId'> => ({
  entityId: (row) => String(row.id),
  keyFromId: (id) => ({ id }),
})

const link = (left: string): Pick<EntityConfig, 'entityId' | 'keyFromId'> => ({
  entityId: (row) => `${String(row[left])}:${String(row.word_id)}`,
  keyFromId: (id) => {
    const split = id.indexOf(':')
    if (split < 0) return { [left]: id, word_id: '' }
    return { [left]: id.slice(0, split), word_id: id.slice(split + 1) }
  },
})

/** Must mirror the worker's entity list and column order. */
const ENTITIES: EntityConfig[] = [
  {
    entity: 'categories',
    table: 'categories',
    columns: ['id', 'name', 'color', 'sort_order', 'created_at', 'updated_at'],
    pk: ['id'],
    ...single(),
  },
  {
    entity: 'sections',
    table: 'sections',
    columns: ['id', 'category_id', 'name', 'sort_order', 'created_at', 'updated_at'],
    pk: ['id'],
    ...single(),
  },
  {
    entity: 'words',
    table: 'words',
    columns: [
      'id',
      'type',
      'lemma',
      'is_important',
      'known_status',
      'cefr_level',
      'notes',
      'details_json',
      'created_at',
      'updated_at',
    ],
    pk: ['id'],
    ...single(),
  },
  {
    entity: 'meanings',
    table: 'meanings',
    columns: [
      'id',
      'word_id',
      'is_main',
      'persian',
      'persian_note',
      'german_explanation',
      'preposition',
      'preposition_case',
      'similar_words_json',
      'sort_order',
      'created_at',
      'updated_at',
    ],
    pk: ['id'],
    ...single(),
  },
  {
    entity: 'examples',
    table: 'examples',
    columns: ['id', 'meaning_id', 'german', 'sort_order', 'created_at', 'updated_at'],
    pk: ['id'],
    ...single(),
  },
  {
    entity: 'section_words',
    table: 'section_words',
    columns: ['section_id', 'word_id', 'sort_order', 'created_at', 'updated_at'],
    pk: ['section_id', 'word_id'],
    ...link('section_id'),
  },
  {
    entity: 'category_words',
    table: 'category_words',
    columns: ['category_id', 'word_id', 'sort_order', 'created_at', 'updated_at'],
    pk: ['category_id', 'word_id'],
    ...link('category_id'),
  },
  {
    entity: 'video_groups',
    table: 'video_groups',
    columns: ['id', 'name', 'category_id', 'created_at', 'updated_at'],
    pk: ['id'],
    ...single(),
  },
  {
    entity: 'library_videos',
    table: 'library_videos',
    columns: [
      'id',
      'group_id',
      'kind',
      'video_id',
      'title',
      'thumbnail_url',
      'channel_id',
      'channel_title',
      'duration_text',
      'created_at',
      'updated_at',
    ],
    pk: ['id'],
    ...single(),
  },
  {
    entity: 'saved_playlists',
    table: 'saved_playlists',
    columns: [
      'id',
      'playlist_id',
      'title',
      'group_id',
      'thumbnail_url',
      'channel_id',
      'channel_title',
      'video_count_text',
      'created_at',
      'updated_at',
    ],
    pk: ['id'],
    ...single(),
  },
  {
    entity: 'followed_channels',
    table: 'followed_channels',
    columns: [
      'id',
      'channel_id',
      'title',
      'handle',
      'avatar_url',
      'banner_url',
      'description',
      'subscriber_text',
      'category',
      'created_at',
      'updated_at',
    ],
    pk: ['id'],
    ...single(),
  },
  {
    entity: 'watch_history',
    table: 'watch_history',
    columns: [
      'id',
      'video_id',
      'title',
      'channel_id',
      'channel_title',
      'thumbnail_url',
      'duration_text',
      'position_seconds',
      'duration_seconds',
      'watched_at',
      'created_at',
      'updated_at',
    ],
    pk: ['id'],
    ...single(),
  },
  {
    entity: 'saved_reading_texts',
    table: 'saved_reading_texts',
    columns: [
      'id',
      'title',
      'level',
      'topic',
      'reading_json',
      'section_id',
      'created_at',
      'updated_at',
    ],
    pk: ['id'],
    ...single(),
  },
]

/** Child tables first, so a wipe never leaves a row pointing at nothing. */
const WIPE_ORDER = [
  'examples',
  'meanings',
  'section_words',
  'category_words',
  'saved_reading_texts',
  'watch_history',
  'followed_channels',
  'saved_playlists',
  'library_videos',
  'video_groups',
  'words',
  'sections',
  'categories',
]

const PUSH_CHUNK = 50

export type SyncMode = 'normal' | 'merge' | 'use-server' | 'replace'

export interface SyncOutcome {
  mode: SyncMode
  appliedPush: number
  skippedPush: number
  appliedRemote: number
  cursor: number
  at: string
}

export interface SyncStatus {
  cursor: number
  lastSyncAt: string | null
  lastError: string | null
  dirty: number
  autoSync: boolean
}

export interface SyncEvent {
  profileId: string
  outcome: SyncOutcome | null
  error: string | null
}

interface SyncResponse {
  cursor: number
  reset: boolean
  hasMore?: boolean
  applied: number
  skipped: number
  changes: Record<string, Row[]>
}

interface PushedRecord {
  config: EntityConfig
  key: Row
  entityId: string
  payload: Row
}

type SyncListener = (event: SyncEvent) => void
const listeners = new Set<SyncListener>()

export function subscribeSync(listener: SyncListener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function emit(event: SyncEvent): void {
  for (const listener of listeners) listener(event)
}

function bind(value: unknown): Bind {
  if (value === null || value === undefined) return null
  if (typeof value === 'string' || typeof value === 'number') return value
  if (typeof value === 'boolean') return value ? 1 : 0
  return JSON.stringify(value)
}

function placeholders(count: number): string {
  return Array.from({ length: count }, () => '?').join(', ')
}

function chunk<T>(values: readonly T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < values.length; i += size) out.push(values.slice(i, i + size))
  return out
}

/** `(timestamp, device)` order; the device breaks exact ties. */
function wins(
  incomingAt: string,
  incomingDevice: string,
  localAt: string,
  localDevice: string | null,
): boolean {
  if (incomingAt > localAt) return true
  if (incomingAt < localAt) return false
  if (!localDevice) return true
  return incomingDevice > localDevice
}

let cachedDeviceId: string | null = null

async function deviceId(): Promise<string> {
  if (cachedDeviceId) return cachedDeviceId
  const stored = await kvGet('syncDeviceId')
  if (stored) {
    cachedDeviceId = stored
    return stored
  }
  const created = `m-${newId()}`
  await kvSet('syncDeviceId', created)
  cachedDeviceId = created
  return created
}

export async function countDirty(profileId: string): Promise<number> {
  const db = await getDb()
  const row = await db.getFirstAsync<{ n: number }>(
    'SELECT COUNT(*) AS n FROM sync_dirty WHERE user_id = ?',
    profileId,
  )
  return row?.n ?? 0
}

export async function readSyncStatus(profileId: string): Promise<SyncStatus> {
  const db = await getDb()
  const state = await db.getFirstAsync<{
    cursor: number
    last_sync_at: string | null
    last_error: string | null
  }>(
    'SELECT cursor, last_sync_at, last_error FROM sync_state WHERE profile_id = ?',
    profileId,
  )
  const dirty = await countDirty(profileId)
  const auto = await kvGet(`syncAuto:${profileId}`)
  return {
    cursor: state?.cursor ?? 0,
    lastSyncAt: state?.last_sync_at ?? null,
    lastError: state?.last_error ?? null,
    dirty,
    autoSync: auto !== '0',
  }
}

export async function isAutoSyncEnabled(profileId: string): Promise<boolean> {
  return (await kvGet(`syncAuto:${profileId}`)) !== '0'
}

export async function setAutoSync(profileId: string, enabled: boolean): Promise<void> {
  await kvSet(`syncAuto:${profileId}`, enabled ? '1' : '0')
}

export function describeSyncError(cause: unknown): string {
  if (cause instanceof ApiError) {
    if (cause.status === 401 || cause.status === 403) {
      return 'The server link expired. Disconnect and link this profile again.'
    }
    if (cause.code === 'not_linked') return cause.message
    return cause.message || 'The server rejected the sync.'
  }
  if (cause instanceof TypeError) {
    return 'The server could not be reached. Check your connection and try again.'
  }
  if (cause instanceof Error && cause.message) return cause.message
  return 'Sync failed. Try again.'
}

async function request(profileId: string, body: Record<string, unknown>): Promise<SyncResponse> {
  const response = await apiFetch(profileId, '/sync', {
    method: 'POST',
    body: JSON.stringify(body),
  })
  return (await response.json()) as SyncResponse
}

async function writeSyncState(
  profileId: string,
  cursor: number,
  error: string | null,
  syncedAt: string | null = null,
): Promise<void> {
  const db = await getDb()
  await db.runAsync(
    `INSERT INTO sync_state (profile_id, cursor, last_sync_at, last_error)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(profile_id) DO UPDATE SET
       cursor = excluded.cursor,
       last_sync_at = COALESCE(excluded.last_sync_at, sync_state.last_sync_at),
       last_error = excluded.last_error`,
    profileId,
    cursor,
    syncedAt,
    error,
  )
}

async function readCursor(profileId: string): Promise<number> {
  const db = await getDb()
  const row = await db.getFirstAsync<{ cursor: number }>(
    'SELECT cursor FROM sync_state WHERE profile_id = ?',
    profileId,
  )
  return row?.cursor ?? 0
}

async function resetCursor(profileId: string): Promise<void> {
  const db = await getDb()
  await db.runAsync(
    `INSERT INTO sync_state (profile_id, cursor, last_sync_at, last_error)
     VALUES (?, 0, NULL, NULL)
     ON CONFLICT(profile_id) DO UPDATE SET cursor = 0, last_sync_at = NULL, last_error = NULL`,
    profileId,
  )
}

async function markAllDirty(profileId: string): Promise<void> {
  const db = await getDb()
  for (const config of ENTITIES) {
    const id =
      config.pk.length === 1
        ? config.pk[0]!
        : `${config.pk[0]} || ':' || ${config.pk[1]}`
    await db.runAsync(
      `INSERT OR IGNORE INTO sync_dirty (entity, entity_id, user_id)
       SELECT '${config.entity}', ${id}, user_id FROM ${config.table} WHERE user_id = ?`,
      profileId,
    )
  }
}

async function wipeLocalData(
  db: Awaited<ReturnType<typeof getDb>>,
  profileId: string,
): Promise<void> {
  await db.runAsync(
    'DELETE FROM words_fts WHERE word_id IN (SELECT id FROM words WHERE user_id = ?)',
    profileId,
  )
  for (const table of WIPE_ORDER) {
    await db.runAsync(`DELETE FROM ${table} WHERE user_id = ?`, profileId)
  }
  await db.runAsync('DELETE FROM sync_dirty WHERE user_id = ?', profileId)
  await db.runAsync('DELETE FROM sync_state WHERE profile_id = ?', profileId)
}

async function selectLocal(
  db: Awaited<ReturnType<typeof getDb>>,
  profileId: string,
  config: EntityConfig,
  key: Row,
): Promise<Row | null> {
  const where = config.pk.map((column) => `${column} = ?`).join(' AND ')
  return db.getFirstAsync<Row>(
    `SELECT * FROM ${config.table} WHERE user_id = ? AND ${where}`,
    profileId,
    ...config.pk.map((column) => bind(key[column])),
  )
}

async function isDirty(
  db: Awaited<ReturnType<typeof getDb>>,
  profileId: string,
  entity: string,
  entityId: string,
): Promise<boolean> {
  const row = await db.getFirstAsync<{ one: number }>(
    'SELECT 1 AS one FROM sync_dirty WHERE entity = ? AND entity_id = ? AND user_id = ?',
    entity,
    entityId,
    profileId,
  )
  return Boolean(row)
}

function payloadFor(config: EntityConfig, row: Row): Row {
  const payload: Row = {}
  for (const column of config.columns) payload[column] = row[column]
  if (row.deleted_at !== null && row.deleted_at !== undefined) {
    payload.deleted_at = row.deleted_at
  }
  return payload
}

async function takeDirtyChunk(
  profileId: string,
  limit: number,
): Promise<{ records: PushedRecord[]; grouped: Record<string, Row[]> }> {
  const db = await getDb()
  const order = ENTITIES.map(
    (config, index) => `WHEN '${config.entity}' THEN ${index}`,
  ).join(' ')
  const dirty = await db.getAllAsync<{ entity: string; entity_id: string }>(
    `SELECT entity, entity_id FROM sync_dirty WHERE user_id = ?
     ORDER BY CASE entity ${order} ELSE 999 END, entity_id
     LIMIT ?`,
    profileId,
    limit,
  )
  if (!dirty.length) return { records: [], grouped: {} }

  const groupedIds = new Map<string, string[]>()
  for (const entry of dirty) {
    const ids = groupedIds.get(entry.entity) ?? []
    ids.push(entry.entity_id)
    groupedIds.set(entry.entity, ids)
  }

  const loaded: { config: EntityConfig; row: Row }[] = []
  for (const config of ENTITIES) {
    const ids = groupedIds.get(config.entity)
    if (!ids?.length) continue
    for (const idsChunk of chunk(ids, 50)) {
      const sql =
        config.pk.length === 1
          ? `SELECT * FROM ${config.table} WHERE user_id = ? AND id IN (${placeholders(idsChunk.length)})`
          : `SELECT * FROM ${config.table} WHERE user_id = ? AND (${config.pk[0]} || ':' || ${config.pk[1]}) IN (${placeholders(idsChunk.length)})`
      const rows = await db.getAllAsync<Row>(sql, profileId, ...idsChunk)
      for (const row of rows) loaded.push({ config, row })
    }
  }

  // Rows can disappear before they are pushed (a hard delete somewhere). Drop
  // those markers instead of retrying them forever.
  const found = new Set(
    loaded.map(({ config, row }) => `${config.entity}:${config.entityId(row)}`),
  )
  for (const entry of dirty) {
    if (found.has(`${entry.entity}:${entry.entity_id}`)) continue
    await db.runAsync(
      'DELETE FROM sync_dirty WHERE entity = ? AND entity_id = ? AND user_id = ?',
      entry.entity,
      entry.entity_id,
      profileId,
    )
  }

  const records: PushedRecord[] = []
  const grouped: Record<string, Row[]> = {}
  for (const { config, row } of loaded) {
    const payload = payloadFor(config, row)
    const key: Row = {}
    for (const column of config.pk) key[column] = row[column]
    records.push({ config, key, entityId: config.entityId(row), payload })
    const rows = grouped[config.entity] ?? []
    rows.push(payload)
    grouped[config.entity] = rows
  }
  return { records, grouped }
}

async function clearPushed(profileId: string, records: PushedRecord[]): Promise<void> {
  const db = await getDb()
  for (const record of records) {
    const local = await selectLocal(db, profileId, record.config, record.key)
    if (!local) continue
    const sameTime = String(local.updated_at ?? '') === String(record.payload.updated_at ?? '')
    const sameDeleted =
      (local.deleted_at ?? null) === (record.payload.deleted_at ?? null)
    if (!sameTime || !sameDeleted) continue
    await db.runAsync(
      'DELETE FROM sync_dirty WHERE entity = ? AND entity_id = ? AND user_id = ?',
      record.config.entity,
      record.entityId,
      profileId,
    )
  }
}

async function applyRemoteRow(
  db: Awaited<ReturnType<typeof getDb>>,
  profileId: string,
  device: string,
  config: EntityConfig,
  row: Row,
  touchedWords: Set<string>,
  touchedMeanings: Set<string>,
): Promise<boolean> {
  const key: Row = {}
  for (const column of config.pk) {
    const value = row[column]
    if (value === undefined || value === null || value === '') return false
    key[column] = value
  }
  const entityId = config.entityId({ ...key, ...row })
  const incomingAt = typeof row.updated_at === 'string' ? row.updated_at : ''
  if (!incomingAt) return false
  const deleted = row.deleted_at !== null && row.deleted_at !== undefined

  const local = await selectLocal(db, profileId, config, key)
  if (local) {
    const localAt = String(local.updated_at ?? '')
    const dirty = await isDirty(db, profileId, config.entity, entityId)
    if (!wins(incomingAt, String(row.device_id ?? ''), localAt, dirty ? device : null)) {
      return false
    }
  }

  // FTS is derived from the word graph, so note every parent before changing it.
  if (config.entity === 'words') {
    touchedWords.add(String(key.id))
  } else if (config.entity === 'meanings') {
    if (deleted && local && typeof local.word_id === 'string') touchedWords.add(local.word_id)
    else if (!deleted && typeof row.word_id === 'string') touchedWords.add(row.word_id)
  } else if (config.entity === 'examples') {
    if (deleted && local && typeof local.meaning_id === 'string') touchedMeanings.add(local.meaning_id)
    else if (!deleted && typeof row.meaning_id === 'string') touchedMeanings.add(row.meaning_id)
  }

  if (deleted) {
    const where = config.pk.map((column) => `${column} = ?`).join(' AND ')
    await db.runAsync(
      `UPDATE ${config.table} SET deleted_at = ?, updated_at = ?
       WHERE user_id = ? AND ${where}`,
      incomingAt,
      incomingAt,
      profileId,
      ...config.pk.map((column) => bind(key[column])),
    )
  } else {
    const columns = ['user_id', ...config.columns, 'deleted_at']
    const values: Bind[] = [
      profileId,
      ...config.columns.map((column) => bind(row[column])),
      null,
    ]
    const updates = [
      ...config.columns.filter((column) => !config.pk.includes(column)),
      'deleted_at',
    ]
      .map((column) => `${column} = excluded.${column}`)
      .join(', ')
    await db.runAsync(
      `INSERT INTO ${config.table} (${columns.join(', ')})
       VALUES (${placeholders(columns.length)})
       ON CONFLICT(${config.pk.join(', ')}) DO UPDATE SET ${updates}`,
      ...values,
    )
  }

  await db.runAsync(
    'DELETE FROM sync_dirty WHERE entity = ? AND entity_id = ? AND user_id = ?',
    config.entity,
    entityId,
    profileId,
  )
  return true
}

async function applyChanges(
  db: Awaited<ReturnType<typeof getDb>>,
  profileId: string,
  device: string,
  changes: Record<string, Row[]>,
  touchedWords: Set<string>,
  touchedMeanings: Set<string>,
): Promise<number> {
  let applied = 0
  for (const config of ENTITIES) {
    const rows = changes[config.entity]
    if (!rows?.length) continue
    for (const row of rows) {
      if (await applyRemoteRow(db, profileId, device, config, row, touchedWords, touchedMeanings)) {
        applied += 1
      }
    }
  }
  return applied
}

async function resolveMeanings(
  profileId: string,
  touchedMeanings: Set<string>,
  touchedWords: Set<string>,
): Promise<void> {
  if (!touchedMeanings.size) return
  const db = await getDb()
  for (const ids of chunk([...touchedMeanings], 50)) {
    const rows = await db.getAllAsync<{ word_id: string }>(
      `SELECT word_id FROM meanings WHERE id IN (${placeholders(ids.length)})`,
      ...ids,
    )
    for (const row of rows) touchedWords.add(row.word_id)
  }
}

async function reindexWords(profileId: string, touchedWords: Set<string>): Promise<void> {
  if (!touchedWords.size) return
  if (touchedWords.size > 25) {
    await rebuildWordFts(profileId)
    return
  }
  for (const wordId of touchedWords) await refreshWordFts(profileId, wordId)
}

async function applyPull(
  profileId: string,
  device: string,
  changes: Record<string, Row[]>,
  touchedWords: Set<string>,
): Promise<number> {
  const db = await getDb()
  const touchedMeanings = new Set<string>()
  let applied = 0
  await db.withTransactionAsync(async () => {
    applied = await applyChanges(db, profileId, device, changes, touchedWords, touchedMeanings)
  })
  await resolveMeanings(profileId, touchedMeanings, touchedWords)
  return applied
}

let activeSync: { profileId: string; promise: Promise<SyncOutcome> } | null = null

export function isSyncing(profileId?: string): boolean {
  if (!activeSync) return false
  return profileId ? activeSync.profileId === profileId : true
}

/**
 * Runs one sync. Calls made while another sync is running queue behind it, so
 * the auto-sync timer and a manual tap can never interleave a push/pull.
 */
export function syncNow(
  profileId: string,
  options: { mode?: SyncMode } = {},
): Promise<SyncOutcome> {
  if (activeSync) {
    const previous = activeSync.promise.catch(() => undefined)
    return previous.then(() => syncNow(profileId, options))
  }
  const promise = runSync(profileId, options)
  activeSync = { profileId, promise }
  promise
    .catch(() => undefined)
    .finally(() => {
      if (activeSync?.promise === promise) activeSync = null
    })
  return promise
}

async function runSync(
  profileId: string,
  options: { mode?: SyncMode },
): Promise<SyncOutcome> {
  const config = await serverConfig(profileId)
  if (!config) throw new Error('Link this profile to your server first.')
  if (!config.token) {
    throw new Error('The server token is missing. Disconnect and link this profile again.')
  }

  const mode = options.mode ?? 'normal'
  const device = await deviceId()
  const touchedWords = new Set<string>()

  // "Use server" fetches the snapshot before touching local data, so a network
  // failure can never leave the device empty.
  if (mode === 'use-server') {
    const snapshot = await request(profileId, { deviceId: device, since: 0, push: {} })
    const db = await getDb()
    let appliedRemote = 0
    await db.withTransactionAsync(async () => {
      await wipeLocalData(db, profileId)
      appliedRemote = await applyChanges(
        db,
        profileId,
        device,
        snapshot.changes,
        touchedWords,
        new Set<string>(),
      )
    })
    await reindexWords(profileId, touchedWords)
    const at = nowIso()
    await writeSyncState(profileId, snapshot.cursor, null, at)
    const outcome: SyncOutcome = {
      mode,
      appliedPush: 0,
      skippedPush: 0,
      appliedRemote,
      cursor: snapshot.cursor,
      at,
    }
    emit({ profileId, outcome, error: null })
    return outcome
  }

  if (mode === 'merge' || mode === 'replace') {
    await markAllDirty(profileId)
    await resetCursor(profileId)
  }

  let cursor = await readCursor(profileId)
  const replacing = mode === 'replace'
  const replaceId = replacing ? `r-${newId()}` : null
  let first = true
  let appliedPush = 0
  let skippedPush = 0
  let appliedRemote = 0
  let more = false
  let reconcile = false
  let rounds = 0

  try {
    while (rounds < 200) {
      rounds += 1
      const chunk = await takeDirtyChunk(profileId, PUSH_CHUNK)
      const hasPush = chunk.records.length > 0
      if (!hasPush && !first && !more) break
      const body: Record<string, unknown> = {
        deviceId: device,
        since: cursor,
        push: chunk.grouped,
      }
      if (replacing) {
        body.replace = true
        body.replaceId = replaceId
      }
      const response = await request(profileId, body)
      first = false
      appliedPush += response.applied ?? 0
      skippedPush += response.skipped ?? 0
      if ((response.skipped ?? 0) > 0) reconcile = true
      if (hasPush) await clearPushed(profileId, chunk.records)
      // While replacing, the wipe's tombstones would delete rows this device
      // has not pushed yet. Pull only after the last chunk is on the server.
      if (!replacing || (!hasPush && !response.hasMore)) {
        appliedRemote += await applyPull(profileId, device, response.changes, touchedWords)
      }
      // Advance only after the page is safely applied: a failed apply must be
      // retried, not skipped because the cursor already moved past it.
      cursor = response.cursor ?? cursor
      more = response.hasMore === true
      await writeSyncState(profileId, cursor, null)
      if (!hasPush && !more) break
    }
  } catch (cause) {
    const message = describeSyncError(cause)
    await writeSyncState(profileId, cursor, message)
    emit({ profileId, outcome: null, error: message })
    throw cause
  }

  // A skipped row lost last-write-wins, but the delta pull may not carry the
  // winning row because it changed before this device's cursor. One snapshot
  // reconciles every such row; conflicts are rare, so this costs little.
  if (reconcile && !replacing) {
    const snapshot = await request(profileId, { deviceId: device, since: 0, push: {} })
    appliedRemote += await applyPull(profileId, device, snapshot.changes, touchedWords)
    cursor = snapshot.cursor ?? cursor
    await writeSyncState(profileId, cursor, null)
  }

  await reindexWords(profileId, touchedWords)
  const at = nowIso()
  await writeSyncState(profileId, cursor, null, at)
  const outcome: SyncOutcome = {
    mode,
    appliedPush,
    skippedPush,
    appliedRemote,
    cursor,
    at,
  }
  emit({ profileId, outcome, error: null })
  return outcome
}

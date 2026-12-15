import * as SQLite from 'expo-sqlite'

/**
 * Local-first database. It mirrors the worker's D1 schema so a row can travel
 * between the phone and the server without translation, and adds tombstones
 * plus a dirty queue for sync.
 */
let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null

/**
 * Tables the native sync protocol carries. Triggers keep `sync_dirty` in step
 * with every write, including writes made by import/restore, so no data-layer
 * function has to remember to mark rows by hand.
 */
const SYNCED_TABLES: { table: string; id: (row: 'NEW' | 'OLD') => string }[] = [
  { table: 'categories', id: (row) => `${row}.id` },
  { table: 'sections', id: (row) => `${row}.id` },
  { table: 'words', id: (row) => `${row}.id` },
  { table: 'meanings', id: (row) => `${row}.id` },
  { table: 'examples', id: (row) => `${row}.id` },
  { table: 'section_words', id: (row) => `${row}.section_id || ':' || ${row}.word_id` },
  { table: 'category_words', id: (row) => `${row}.category_id || ':' || ${row}.word_id` },
  { table: 'video_groups', id: (row) => `${row}.id` },
  { table: 'library_videos', id: (row) => `${row}.id` },
  { table: 'saved_playlists', id: (row) => `${row}.id` },
  { table: 'followed_channels', id: (row) => `${row}.id` },
  { table: 'watch_history', id: (row) => `${row}.id` },
  { table: 'saved_reading_texts', id: (row) => `${row}.id` },
]

function dirtyTriggers(table: string, id: (row: 'NEW' | 'OLD') => string): string {
  return `
CREATE TRIGGER IF NOT EXISTS sync_dirty_${table}_insert AFTER INSERT ON ${table} BEGIN
  INSERT OR IGNORE INTO sync_dirty (entity, entity_id, user_id)
  VALUES ('${table}', ${id('NEW')}, NEW.user_id);
END;
CREATE TRIGGER IF NOT EXISTS sync_dirty_${table}_update AFTER UPDATE ON ${table} BEGIN
  INSERT OR IGNORE INTO sync_dirty (entity, entity_id, user_id)
  VALUES ('${table}', ${id('NEW')}, NEW.user_id);
END;
CREATE TRIGGER IF NOT EXISTS sync_dirty_${table}_delete AFTER DELETE ON ${table} BEGIN
  INSERT OR IGNORE INTO sync_dirty (entity, entity_id, user_id)
  VALUES ('${table}', ${id('OLD')}, OLD.user_id);
END;
`
}

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS profiles (
  id             TEXT PRIMARY KEY NOT NULL,
  name           TEXT NOT NULL,
  settings_json  TEXT NOT NULL DEFAULT '{}',
  server_url     TEXT,
  server_user_id TEXT,
  linked_at      TEXT,
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS categories (
  id         TEXT PRIMARY KEY NOT NULL,
  user_id    TEXT NOT NULL,
  name       TEXT NOT NULL,
  color      TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS categories_user_idx ON categories (user_id, sort_order);

CREATE TABLE IF NOT EXISTS sections (
  id          TEXT PRIMARY KEY NOT NULL,
  user_id     TEXT NOT NULL,
  category_id TEXT NOT NULL,
  name        TEXT NOT NULL,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  deleted_at  TEXT
);
CREATE INDEX IF NOT EXISTS sections_user_idx ON sections (user_id, category_id, sort_order);

CREATE TABLE IF NOT EXISTS words (
  id            TEXT PRIMARY KEY NOT NULL,
  user_id       TEXT NOT NULL,
  type          TEXT NOT NULL,
  lemma         TEXT NOT NULL,
  is_important  INTEGER NOT NULL DEFAULT 0,
  known_status  TEXT NOT NULL DEFAULT 'unknown',
  cefr_level    TEXT,
  notes         TEXT,
  details_json  TEXT NOT NULL DEFAULT '{}',
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL,
  deleted_at    TEXT
);
CREATE INDEX IF NOT EXISTS words_user_updated_idx ON words (user_id, updated_at);
CREATE INDEX IF NOT EXISTS words_user_lemma_idx ON words (user_id, lemma);
CREATE INDEX IF NOT EXISTS words_user_type_idx ON words (user_id, type);

CREATE TABLE IF NOT EXISTS section_words (
  section_id TEXT NOT NULL,
  word_id    TEXT NOT NULL,
  user_id    TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  PRIMARY KEY (section_id, word_id)
);
CREATE INDEX IF NOT EXISTS section_words_word_idx ON section_words (word_id);
CREATE INDEX IF NOT EXISTS section_words_user_idx ON section_words (user_id, section_id);

CREATE TABLE IF NOT EXISTS category_words (
  category_id TEXT NOT NULL,
  word_id     TEXT NOT NULL,
  user_id     TEXT NOT NULL,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  deleted_at  TEXT,
  PRIMARY KEY (category_id, word_id)
);
CREATE INDEX IF NOT EXISTS category_words_word_idx ON category_words (word_id);
CREATE INDEX IF NOT EXISTS category_words_user_idx ON category_words (user_id, category_id);

CREATE TABLE IF NOT EXISTS meanings (
  id                 TEXT PRIMARY KEY NOT NULL,
  user_id            TEXT NOT NULL,
  word_id            TEXT NOT NULL,
  is_main            INTEGER NOT NULL DEFAULT 0,
  persian            TEXT NOT NULL,
  persian_note       TEXT,
  german_explanation TEXT NOT NULL,
  preposition        TEXT,
  preposition_case   TEXT,
  similar_words_json TEXT NOT NULL DEFAULT '[]',
  sort_order         INTEGER NOT NULL DEFAULT 0,
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL,
  deleted_at         TEXT
);
CREATE INDEX IF NOT EXISTS meanings_word_idx ON meanings (word_id, sort_order);

CREATE TABLE IF NOT EXISTS examples (
  id         TEXT PRIMARY KEY NOT NULL,
  user_id    TEXT NOT NULL,
  meaning_id TEXT NOT NULL,
  german     TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS examples_meaning_idx ON examples (meaning_id, sort_order);

CREATE VIRTUAL TABLE IF NOT EXISTS words_fts USING fts5 (
  word_id UNINDEXED,
  lemma,
  persian,
  german,
  examples,
  tokenize = 'unicode61 remove_diacritics 2'
);

CREATE TABLE IF NOT EXISTS video_groups (
  id          TEXT PRIMARY KEY NOT NULL,
  user_id     TEXT NOT NULL,
  name        TEXT NOT NULL,
  category_id TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  deleted_at  TEXT
);
CREATE INDEX IF NOT EXISTS video_groups_user_idx ON video_groups (user_id, created_at);

CREATE TABLE IF NOT EXISTS library_videos (
  id             TEXT PRIMARY KEY NOT NULL,
  user_id        TEXT NOT NULL,
  group_id       TEXT NOT NULL,
  kind           TEXT NOT NULL,
  video_id       TEXT NOT NULL,
  title          TEXT NOT NULL,
  thumbnail_url  TEXT,
  channel_id     TEXT,
  channel_title  TEXT,
  duration_text  TEXT,
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL,
  deleted_at     TEXT
);
CREATE INDEX IF NOT EXISTS library_videos_user_idx ON library_videos (user_id, created_at);
CREATE INDEX IF NOT EXISTS library_videos_group_idx ON library_videos (group_id, created_at);

CREATE TABLE IF NOT EXISTS saved_playlists (
  id               TEXT PRIMARY KEY NOT NULL,
  user_id          TEXT NOT NULL,
  playlist_id      TEXT NOT NULL,
  title            TEXT NOT NULL,
  custom_title     TEXT,
  local_cover_uri  TEXT,
  group_id         TEXT,
  thumbnail_url    TEXT,
  channel_id       TEXT,
  channel_title    TEXT,
  video_count_text TEXT,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL,
  deleted_at       TEXT
);
CREATE INDEX IF NOT EXISTS saved_playlists_user_idx ON saved_playlists (user_id, created_at);

CREATE TABLE IF NOT EXISTS followed_channels (
  id              TEXT PRIMARY KEY NOT NULL,
  user_id         TEXT NOT NULL,
  channel_id      TEXT NOT NULL,
  title           TEXT NOT NULL,
  handle          TEXT NOT NULL DEFAULT '',
  avatar_url      TEXT NOT NULL DEFAULT '',
  banner_url      TEXT NOT NULL DEFAULT '',
  description     TEXT NOT NULL DEFAULT '',
  subscriber_text TEXT NOT NULL DEFAULT '',
  category        TEXT NOT NULL DEFAULT 'other',
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL,
  deleted_at      TEXT
);
CREATE INDEX IF NOT EXISTS followed_channels_user_idx ON followed_channels (user_id, created_at);

CREATE TABLE IF NOT EXISTS watch_history (
  id               TEXT PRIMARY KEY NOT NULL,
  user_id          TEXT NOT NULL,
  video_id         TEXT NOT NULL,
  title            TEXT NOT NULL,
  channel_id       TEXT,
  channel_title   TEXT NOT NULL DEFAULT '',
  thumbnail_url    TEXT NOT NULL,
  duration_text    TEXT,
  position_seconds INTEGER NOT NULL DEFAULT 0,
  duration_seconds INTEGER,
  watched_at       TEXT NOT NULL,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL,
  deleted_at       TEXT
);
CREATE INDEX IF NOT EXISTS watch_history_user_idx ON watch_history (user_id, watched_at);

CREATE TABLE IF NOT EXISTS video_captions (
  video_id      TEXT PRIMARY KEY NOT NULL,
  title         TEXT NOT NULL,
  captions_json TEXT NOT NULL,
  meta_json     TEXT,
  fetched_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS video_downloads (
  id               TEXT PRIMARY KEY NOT NULL,
  user_id          TEXT NOT NULL,
  kind             TEXT NOT NULL DEFAULT 'youtube',
  video_id         TEXT NOT NULL,
  title            TEXT NOT NULL,
  channel_id       TEXT,
  channel_title    TEXT NOT NULL DEFAULT '',
  thumbnail_url    TEXT NOT NULL DEFAULT '',
  duration_seconds INTEGER,
  file_uri         TEXT NOT NULL,
  file_size        INTEGER,
  quality_label    TEXT,
  group_id         TEXT,
  category_id      TEXT,
  captions_json    TEXT NOT NULL DEFAULT '[]',
  position_seconds INTEGER NOT NULL DEFAULT 0,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL,
  UNIQUE (user_id, video_id)
);
CREATE INDEX IF NOT EXISTS video_downloads_user_idx ON video_downloads (user_id, created_at);

-- Persisted download queue: one row per in-flight/paused offline download,
-- including the partial files' resume state, so an interrupted transfer can
-- be continued later (even after an app restart) instead of starting over.
CREATE TABLE IF NOT EXISTS download_queue (
  id                TEXT PRIMARY KEY NOT NULL,
  user_id           TEXT NOT NULL,
  video_id          TEXT NOT NULL,
  kind              TEXT NOT NULL DEFAULT 'youtube',
  video_json        TEXT NOT NULL DEFAULT '{}',
  cues_json         TEXT,
  quality_label     TEXT,
  preferred_quality TEXT,
  phase             TEXT NOT NULL DEFAULT 'queued',
  bytes_written     INTEGER NOT NULL DEFAULT 0,
  total_bytes       INTEGER NOT NULL DEFAULT 0,
  error             TEXT,
  parts_json        TEXT NOT NULL DEFAULT '[]',
  destination_uri   TEXT,
  option_itags_json TEXT,
  local_source_json TEXT,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL,
  UNIQUE (user_id, video_id)
);
CREATE INDEX IF NOT EXISTS download_queue_user_idx ON download_queue (user_id, created_at);

CREATE TABLE IF NOT EXISTS user_books (
  id             TEXT PRIMARY KEY NOT NULL,
  user_id        TEXT NOT NULL,
  book_key       TEXT NOT NULL,
  source         TEXT NOT NULL,
  source_id      TEXT,
  title          TEXT NOT NULL,
  author         TEXT NOT NULL DEFAULT '',
  level          TEXT,
  description    TEXT NOT NULL DEFAULT '',
  cover_url      TEXT,
  chapter_count  INTEGER NOT NULL DEFAULT 0,
  word_count     INTEGER NOT NULL DEFAULT 0,
  added_at       TEXT NOT NULL,
  last_opened_at TEXT,
  updated_at     TEXT NOT NULL,
  deleted_at     TEXT
);
CREATE INDEX IF NOT EXISTS user_books_user_idx ON user_books (user_id, last_opened_at);

CREATE TABLE IF NOT EXISTS book_chapters (
  book_key      TEXT NOT NULL,
  chapter_index INTEGER NOT NULL,
  title         TEXT NOT NULL DEFAULT '',
  text          TEXT NOT NULL,
  word_count    INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (book_key, chapter_index)
);

CREATE TABLE IF NOT EXISTS book_progress (
  user_id         TEXT NOT NULL,
  book_key        TEXT NOT NULL,
  chapter_index   INTEGER NOT NULL DEFAULT 0,
  paragraph_index INTEGER NOT NULL DEFAULT 0,
  scroll_ratio    REAL NOT NULL DEFAULT 0,
  updated_at      TEXT NOT NULL,
  PRIMARY KEY (user_id, book_key)
);

CREATE TABLE IF NOT EXISTS book_highlights (
  id              TEXT PRIMARY KEY NOT NULL,
  user_id         TEXT NOT NULL,
  book_key        TEXT NOT NULL,
  chapter_index   INTEGER NOT NULL,
  paragraph_index INTEGER NOT NULL,
  start_offset    INTEGER NOT NULL,
  end_offset      INTEGER NOT NULL,
  text            TEXT NOT NULL,
  color           TEXT NOT NULL DEFAULT 'yellow',
  note            TEXT,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL,
  deleted_at      TEXT
);
CREATE INDEX IF NOT EXISTS book_highlights_user_book_idx ON book_highlights (user_id, book_key);

CREATE TABLE IF NOT EXISTS saved_reading_texts (
  id           TEXT PRIMARY KEY NOT NULL,
  user_id      TEXT NOT NULL,
  title        TEXT NOT NULL,
  level        TEXT NOT NULL,
  topic        TEXT NOT NULL DEFAULT '',
  reading_json TEXT NOT NULL,
  section_id   TEXT NOT NULL,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  deleted_at   TEXT
);
CREATE INDEX IF NOT EXISTS saved_reading_texts_user_idx ON saved_reading_texts (user_id, updated_at);

CREATE TABLE IF NOT EXISTS misc_items (
  id           TEXT PRIMARY KEY NOT NULL,
  user_id      TEXT NOT NULL,
  kind         TEXT NOT NULL,
  payload_json TEXT NOT NULL DEFAULT '{}',
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  deleted_at   TEXT
);
CREATE INDEX IF NOT EXISTS misc_items_user_kind_idx ON misc_items (user_id, kind, updated_at);

CREATE TABLE IF NOT EXISTS sync_dirty (
  entity    TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  user_id   TEXT NOT NULL,
  PRIMARY KEY (entity, entity_id)
);
${SYNCED_TABLES.map((entry) => dirtyTriggers(entry.table, entry.id)).join('')}
CREATE TABLE IF NOT EXISTS sync_state (
  profile_id     TEXT PRIMARY KEY NOT NULL,
  cursor         INTEGER NOT NULL DEFAULT 0,
  last_sync_at   TEXT,
  last_error     TEXT
);

CREATE TABLE IF NOT EXISTS kv (
  key   TEXT PRIMARY KEY NOT NULL,
  value TEXT NOT NULL
);
`

/**
 * Columns added after a table first shipped. CREATE TABLE IF NOT EXISTS never
 * retrofits them, so existing installs get an ALTER TABLE on open instead.
 */
const COLUMN_MIGRATIONS: { table: string; column: string; definition: string }[] = [
  { table: 'video_downloads', column: 'group_id', definition: 'TEXT' },
  { table: 'video_downloads', column: 'category_id', definition: 'TEXT' },
  // Device-local playlist dressing; deliberately absent from the sync column
  // list, so the server's title/thumbnail columns stay the YouTube originals.
  { table: 'saved_playlists', column: 'custom_title', definition: 'TEXT' },
  { table: 'saved_playlists', column: 'local_cover_uri', definition: 'TEXT' },
]

async function applyColumnMigrations(db: SQLite.SQLiteDatabase): Promise<void> {
  for (const migration of COLUMN_MIGRATIONS) {
    const columns = await db.getAllAsync<{ name: string }>(
      `PRAGMA table_info(${migration.table})`,
    )
    if (!columns.some((column) => column.name === migration.column)) {
      await db.runAsync(
        `ALTER TABLE ${migration.table} ADD COLUMN ${migration.column} ${migration.definition}`,
      )
    }
  }
}

async function initialize(db: SQLite.SQLiteDatabase): Promise<void> {
  await db.execAsync(SCHEMA)
  await applyColumnMigrations(db)
}

async function openAndInitialize(): Promise<SQLite.SQLiteDatabase> {
  const db = await SQLite.openDatabaseAsync('wortschatz.db')
  try {
    await initialize(db)
    return db
  } catch (error) {
    // Android can hand back a dead native handle after the JS runtime was
    // torn down (Fast Refresh, activity recreation). A dead handle rejects
    // every query, which used to leave the profile list empty. Retry once on
    // a brand-new connection before giving up.
    console.warn('SQLite schema setup failed, retrying with a new connection', error)
    await db.closeAsync().catch(() => undefined)
    const fresh = await SQLite.openDatabaseAsync('wortschatz.db', { useNewConnection: true })
    await initialize(fresh)
    return fresh
  }
}

export function openDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = openAndInitialize().catch((error) => {
      // Keep a transient failure from poisoning every later attempt.
      dbPromise = null
      console.error('SQLite database could not be opened', error)
      throw error
    })
  }
  return dbPromise
}

export async function getDb(): Promise<SQLite.SQLiteDatabase> {
  return openDb()
}

export function nowIso(): string {
  return new Date().toISOString()
}

/** Short, sortable, collision-resistant enough for a single-device app. */
export function newId(): string {
  const time = Date.now().toString(36).padStart(9, '0')
  const random = Math.random().toString(36).slice(2, 10).padEnd(8, '0')
  return `${time}${random}`
}

/** Tiny key-value helpers backed by the same database. */
export async function kvGet(key: string): Promise<string | null> {
  const db = await getDb()
  const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM kv WHERE key = ?', key)
  return row?.value ?? null
}

export async function kvSet(key: string, value: string): Promise<void> {
  const db = await getDb()
  await db.runAsync(
    'INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    key,
    value,
  )
}

export async function kvDelete(key: string): Promise<void> {
  const db = await getDb()
  await db.runAsync('DELETE FROM kv WHERE key = ?', key)
}

import type {
  Article,
  CefrLevel,
  Category,
  KnownStatus,
  Section,
  SortOrder,
  StoredWord,
  Word,
  WordAction,
  WordActionResult,
  WordType,
} from '@wortschatz/shared'
import { planBulkSmartDelete, planBulkSmartDeleteInCategory } from '@wortschatz/shared'
import { getDb, newId, nowIso } from './db'

/**
 * Local-first word and folder storage. The tables mirror the worker's D1
 * schema, so a row can travel to the server unchanged once sync is linked.
 */

export interface WordListQuery {
  type?: WordType | 'all'
  article?: Article | 'all'
  known?: 'all' | KnownStatus
  importantOnly?: boolean
  cefr?: CefrLevel | 'all'
  multiMeaningOnly?: boolean
  q?: string
  sort?: SortOrder
  sectionId?: string
  categoryId?: string
  limit?: number
  offset?: number
}

export interface WordPage {
  words: StoredWord[]
  nextCursor: string | null
  /** Every word matching the query, loaded or not — the library's count badge. */
  total: number
}

interface WordRow {
  id: string
  type: string
  lemma: string
  is_important: number
  known_status: string
  cefr_level: string | null
  notes: string | null
  details_json: string
  created_at: string
  updated_at: string
}

interface MeaningRow {
  id: string
  word_id: string
  is_main: number
  persian: string
  persian_note: string | null
  german_explanation: string
  preposition: string | null
  preposition_case: string | null
  similar_words_json: string
  sort_order: number
}

interface ExampleRow {
  meaning_id: string
  german: string
}

interface CategoryRow {
  id: string
  name: string
  color: string
  sort_order: number
  created_at: string
  updated_at: string
}

interface SectionRow {
  id: string
  category_id: string
  name: string
  sort_order: number
  created_at: string
  updated_at: string
}

function placeholders(count: number): string {
  return Array.from({ length: count }, () => '?').join(', ')
}

function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}

function parseJson<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

function toWord(row: WordRow, meanings: MeaningRow[], examples: ExampleRow[]): Word {
  return {
    type: row.type as Word['type'],
    lemma: row.lemma,
    cefrLevel: row.cefr_level as Word['cefrLevel'],
    isImportant: row.is_important === 1,
    knownStatus: row.known_status as Word['knownStatus'],
    notes: row.notes,
    details: parseJson(row.details_json, {} as Word['details']),
    meanings: meanings.map((meaning) => ({
      persian: meaning.persian,
      germanExplanation: meaning.german_explanation,
      persianNote: meaning.persian_note,
      preposition: meaning.preposition,
      prepositionCase: meaning.preposition_case as
        | 'akkusativ'
        | 'dativ'
        | null,
      isMain: meaning.is_main === 1,
      similarWords: parseJson<
        { word: string; differenceFa: string }[]
      >(meaning.similar_words_json, []),
      examples: examples
        .filter((example) => example.meaning_id === meaning.id)
        .map((example) => ({ german: example.german })),
    })),
  } as Word
}

async function hydrate(
  userId: string,
  rows: WordRow[],
): Promise<StoredWord[]> {
  if (!rows.length) return []
  const db = await getDb()
  const ids = rows.map((row) => row.id)
  const meaningRows: MeaningRow[] = []
  const exampleRows: ExampleRow[] = []
  const sectionLinks: { word_id: string; section_id: string }[] = []
  const categoryLinks: { word_id: string; category_id: string }[] = []

  for (const idsChunk of chunk(ids, 100)) {
    meaningRows.push(
      ...(await db.getAllAsync<MeaningRow>(
        `SELECT * FROM meanings WHERE user_id = ? AND deleted_at IS NULL AND word_id IN (${placeholders(idsChunk.length)}) ORDER BY word_id, sort_order`,
        userId,
        ...idsChunk,
      )),
    )
    sectionLinks.push(
      ...(await db.getAllAsync<{ word_id: string; section_id: string }>(
        `SELECT word_id, section_id FROM section_words WHERE user_id = ? AND deleted_at IS NULL AND word_id IN (${placeholders(idsChunk.length)})`,
        userId,
        ...idsChunk,
      )),
    )
    categoryLinks.push(
      ...(await db.getAllAsync<{ word_id: string; category_id: string }>(
        `SELECT word_id, category_id FROM category_words WHERE user_id = ? AND deleted_at IS NULL AND word_id IN (${placeholders(idsChunk.length)})`,
        userId,
        ...idsChunk,
      )),
    )
  }

  for (const meaningChunk of chunk(
    meaningRows.map((meaning) => meaning.id),
    100,
  )) {
    if (!meaningChunk.length) break
    exampleRows.push(
      ...(await db.getAllAsync<ExampleRow>(
        `SELECT meaning_id, german FROM examples WHERE user_id = ? AND deleted_at IS NULL AND meaning_id IN (${placeholders(meaningChunk.length)}) ORDER BY meaning_id, sort_order`,
        userId,
        ...meaningChunk,
      )),
    )
  }

  return rows.map((row) => ({
    ...toWord(
      row,
      meaningRows.filter((meaning) => meaning.word_id === row.id),
      exampleRows,
    ),
    id: row.id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    sectionIds: sectionLinks
      .filter((link) => link.word_id === row.id)
      .map((link) => link.section_id),
    categoryIds: categoryLinks
      .filter((link) => link.word_id === row.id)
      .map((link) => link.category_id),
  }))
}

/** FTS5 MATCH text: punctuation stripped, tokens ANDed, last token prefixed. */
function ftsLemmaQuery(input: string): string | null {
  const tokens = input
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .slice(0, 8)
  if (!tokens.length) return null
  return tokens
    .map((token, index) =>
      index === tokens.length - 1 ? `{lemma} : ${token}*` : `{lemma} : ${token}`,
    )
    .join(' AND ')
}

function ftsColumns(word: Word): [string, string, string] {
  return [
    word.lemma,
    word.meanings
      .flatMap((m) => [m.persian, ...(m.similarWords ?? []).map((s) => s.differenceFa)])
      .join(' '),
    word.meanings
      .flatMap((m) => [
        m.germanExplanation,
        ...(m.similarWords ?? []).map((s) => s.word),
      ])
      .join(' '),
  ]
}

async function writeFts(
  db: Awaited<ReturnType<typeof getDb>>,
  wordId: string,
  word: Word,
): Promise<void> {
  await db.runAsync('DELETE FROM words_fts WHERE word_id = ?', wordId)
  const [lemma, persian, german] = ftsColumns(word)
  const examples = word.meanings
    .flatMap((meaning) => meaning.examples)
    .map((example) => example.german)
    .join(' ')
  await db.runAsync(
    'INSERT INTO words_fts (word_id, lemma, persian, german, examples) VALUES (?, ?, ?, ?, ?)',
    wordId,
    lemma,
    persian,
    german,
    examples,
  )
}

/** Maps the shared list query onto SQL predicates (AND semantics). */
function predicates(userId: string, query: WordListQuery): { sql: string; params: (string | number)[] } {
  const clauses = ['w.user_id = ?', 'w.deleted_at IS NULL']
  const params: (string | number)[] = [userId]
  if (query.type && query.type !== 'all') {
    clauses.push('w.type = ?')
    params.push(query.type)
  }
  if (query.article && query.article !== 'all') {
    clauses.push("json_extract(w.details_json, '$.article') = ?")
    params.push(query.article)
  }
  if (query.known && query.known !== 'all') {
    clauses.push('w.known_status = ?')
    params.push(query.known)
  }
  if (query.importantOnly) clauses.push('w.is_important = 1')
  if (query.cefr && query.cefr !== 'all') {
    clauses.push('w.cefr_level = ?')
    params.push(query.cefr)
  }
  if (query.multiMeaningOnly) {
    clauses.push(
      '(SELECT COUNT(*) FROM meanings m WHERE m.word_id = w.id AND m.deleted_at IS NULL) > 1',
    )
  }
  if (query.sectionId) {
    clauses.push(
      'w.id IN (SELECT word_id FROM section_words WHERE section_id = ? AND deleted_at IS NULL)',
    )
    params.push(query.sectionId)
  }
  if (query.categoryId) {
    clauses.push(
      `(w.id IN (SELECT word_id FROM category_words WHERE category_id = ? AND deleted_at IS NULL)
        OR w.id IN (SELECT sw.word_id FROM section_words sw
          JOIN sections s ON s.id = sw.section_id
          WHERE s.category_id = ? AND sw.deleted_at IS NULL AND s.deleted_at IS NULL))`,
    )
    params.push(query.categoryId, query.categoryId)
  }
  if (query.q?.trim()) {
    const match = ftsLemmaQuery(query.q)
    if (match) {
      clauses.push('w.id IN (SELECT word_id FROM words_fts WHERE words_fts MATCH ?)')
      params.push(match)
    } else {
      clauses.push('0')
    }
  }
  return { sql: clauses.join(' AND '), params }
}

function orderBy(sort: SortOrder | undefined): string {
  if (sort === 'az') return 'w.lemma COLLATE NOCASE ASC, w.id ASC'
  if (sort === 'important')
    return 'w.is_important DESC, w.lemma COLLATE NOCASE ASC, w.id ASC'
  return 'w.created_at DESC, w.id DESC'
}

export async function listWords(
  userId: string,
  query: WordListQuery = {},
): Promise<WordPage> {
  const db = await getDb()
  const limit = query.limit ?? 50
  const offset = query.offset ?? 0
  const where = predicates(userId, query)
  const rows = await db.getAllAsync<WordRow>(
    `SELECT w.* FROM words w WHERE ${where.sql} ORDER BY ${orderBy(query.sort)} LIMIT ? OFFSET ?`,
    ...where.params,
    limit + 1,
    offset,
  )
  const page = rows.slice(0, limit)
  const totalRow = await db.getFirstAsync<{ total: number }>(
    `SELECT COUNT(*) AS total FROM words w WHERE ${where.sql}`,
    ...where.params,
  )
  return {
    words: await hydrate(userId, page),
    nextCursor: rows.length > limit ? String(offset + limit) : null,
    total: totalRow?.total ?? page.length,
  }
}

/** Every word, used by Learn, Stats and export. */
export async function listAllWords(
  userId: string,
  query: WordListQuery = {},
): Promise<StoredWord[]> {
  const all: StoredWord[] = []
  let offset = 0
  for (;;) {
    const page = await listWords(userId, { ...query, limit: 500, offset })
    all.push(...page.words)
    if (!page.nextCursor) break
    offset = Number(page.nextCursor)
  }
  return all
}

export async function getWord(userId: string, id: string): Promise<StoredWord | null> {
  const db = await getDb()
  const row = await db.getFirstAsync<WordRow>(
    'SELECT * FROM words WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
    id,
    userId,
  )
  if (!row) return null
  const [word] = await hydrate(userId, [row])
  return word ?? null
}

/** Rebuilds the local search row for one word after a sync pull. */
export async function refreshWordFts(userId: string, wordId: string): Promise<void> {
  const db = await getDb()
  await db.runAsync('DELETE FROM words_fts WHERE word_id = ?', wordId)
  const word = await getWord(userId, wordId)
  if (!word) return
  await writeFts(db, wordId, word)
}

/** Bulk rebuild used after a large sync pull touches most of the library. */
export async function rebuildWordFts(userId: string): Promise<void> {
  const db = await getDb()
  await db.runAsync(
    'DELETE FROM words_fts WHERE word_id IN (SELECT id FROM words WHERE user_id = ?)',
    userId,
  )
  await db.runAsync(
    `INSERT INTO words_fts (word_id, lemma, persian, german, examples)
     SELECT w.id, w.lemma,
       COALESCE((
         SELECT group_concat(
           m.persian || ' ' || COALESCE((
             SELECT group_concat(json_extract(s.value, '$.differenceFa'), ' ')
             FROM json_each(m.similar_words_json) s
           ), ''),
           ' '
         )
         FROM meanings m WHERE m.word_id = w.id AND m.deleted_at IS NULL
       ), ''),
       COALESCE((
         SELECT group_concat(
           m.german_explanation || ' ' || COALESCE((
             SELECT group_concat(json_extract(s.value, '$.word'), ' ')
             FROM json_each(m.similar_words_json) s
           ), ''),
           ' '
         )
         FROM meanings m WHERE m.word_id = w.id AND m.deleted_at IS NULL
       ), ''),
       COALESCE((
         SELECT group_concat(e.german, ' ')
         FROM examples e
         JOIN meanings m ON m.id = e.meaning_id
         WHERE m.word_id = w.id AND e.deleted_at IS NULL AND m.deleted_at IS NULL
       ), '')
     FROM words w
     WHERE w.user_id = ? AND w.deleted_at IS NULL`,
    userId,
  )
}

/** Every live lemma, used to skip duplicates during AI imports. */
export async function listLemmas(userId: string): Promise<string[]> {
  const db = await getDb()
  const rows = await db.getAllAsync<{ lemma: string }>(
    'SELECT lemma FROM words WHERE user_id = ? AND deleted_at IS NULL',
    userId,
  )
  return rows.map((row) => row.lemma)
}

export async function wordExists(userId: string, id: string): Promise<boolean> {
  const db = await getDb()
  const row = await db.getFirstAsync<{ id: string }>(
    'SELECT id FROM words WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
    id,
    userId,
  )
  return Boolean(row)
}

async function nextOrder(
  table: 'section_words' | 'category_words',
  column: 'section_id' | 'category_id',
  userId: string,
  targetId: string,
): Promise<number> {
  const db = await getDb()
  const row = await db.getFirstAsync<{ next: number }>(
    `SELECT COALESCE(MAX(sort_order) + 1, 0) AS next FROM ${table} WHERE user_id = ? AND ${column} = ?`,
    userId,
    targetId,
  )
  return row?.next ?? 0
}

export async function createWord(
  userId: string,
  word: Word,
  sectionIds: string[] = [],
  categoryIds: string[] = [],
): Promise<StoredWord> {
  const db = await getDb()
  const id = newId()
  const now = nowIso()
  const meaningIds = word.meanings.map(() => newId())

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO words (id, user_id, type, lemma, is_important, known_status, cefr_level, notes, details_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      userId,
      word.type,
      word.lemma,
      word.isImportant ? 1 : 0,
      word.knownStatus,
      word.cefrLevel,
      word.notes,
      JSON.stringify(word.details),
      now,
      now,
    )
    for (let index = 0; index < word.meanings.length; index++) {
      const meaning = word.meanings[index]!
      const meaningId = meaningIds[index]!
      await db.runAsync(
        `INSERT INTO meanings (id, user_id, word_id, is_main, persian, persian_note, german_explanation, preposition, preposition_case, similar_words_json, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        meaningId,
        userId,
        id,
        meaning.isMain ? 1 : 0,
        meaning.persian,
        meaning.persianNote,
        meaning.germanExplanation,
        meaning.preposition,
        meaning.prepositionCase,
        JSON.stringify(meaning.similarWords ?? []),
        index,
        now,
        now,
      )
      for (let exampleIndex = 0; exampleIndex < meaning.examples.length; exampleIndex++) {
        await db.runAsync(
          `INSERT INTO examples (id, user_id, meaning_id, german, sort_order, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          newId(),
          userId,
          meaningId,
          meaning.examples[exampleIndex]!.german,
          exampleIndex,
          now,
          now,
        )
      }
    }
    for (const sectionId of sectionIds) {
      await db.runAsync(
        `INSERT INTO section_words (section_id, word_id, user_id, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        sectionId,
        id,
        userId,
        await nextOrder('section_words', 'section_id', userId, sectionId),
        now,
        now,
      )
    }
    for (const categoryId of categoryIds) {
      await db.runAsync(
        `INSERT INTO category_words (category_id, word_id, user_id, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        categoryId,
        id,
        userId,
        await nextOrder('category_words', 'category_id', userId, categoryId),
        now,
        now,
      )
    }
    await writeFts(db, id, word)
  })

  const stored = await getWord(userId, id)
  if (!stored) throw new Error('The word could not be read back after saving.')
  return stored
}

export async function updateWord(
  userId: string,
  id: string,
  word: Word,
): Promise<StoredWord | null> {
  const db = await getDb()
  const existing = await db.getFirstAsync<{ id: string }>(
    'SELECT id FROM words WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
    id,
    userId,
  )
  if (!existing) return null
  const now = nowIso()
  const meaningIds = word.meanings.map(() => newId())

  await db.withTransactionAsync(async () => {
    // Tombstone the old graph instead of deleting it: sync needs the row to
    // travel as a deletion, and reads already ignore `deleted_at`.
    const oldMeanings = await db.getAllAsync<{ id: string }>(
      'SELECT id FROM meanings WHERE word_id = ? AND user_id = ?',
      id,
      userId,
    )
    for (const oldChunk of chunk(
      oldMeanings.map((row) => row.id),
      100,
    )) {
      if (!oldChunk.length) break
      await db.runAsync(
        `UPDATE examples SET deleted_at = ?, updated_at = ?
         WHERE user_id = ? AND meaning_id IN (${placeholders(oldChunk.length)})`,
        now,
        now,
        userId,
        ...oldChunk,
      )
    }
    await db.runAsync(
      'UPDATE meanings SET deleted_at = ?, updated_at = ? WHERE word_id = ? AND user_id = ?',
      now,
      now,
      id,
      userId,
    )
    await db.runAsync(
      `UPDATE words SET type = ?, lemma = ?, is_important = ?, known_status = ?, cefr_level = ?, notes = ?, details_json = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`,
      word.type,
      word.lemma,
      word.isImportant ? 1 : 0,
      word.knownStatus,
      word.cefrLevel,
      word.notes,
      JSON.stringify(word.details),
      now,
      id,
      userId,
    )
    for (let index = 0; index < word.meanings.length; index++) {
      const meaning = word.meanings[index]!
      const meaningId = meaningIds[index]!
      await db.runAsync(
        `INSERT INTO meanings (id, user_id, word_id, is_main, persian, persian_note, german_explanation, preposition, preposition_case, similar_words_json, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        meaningId,
        userId,
        id,
        meaning.isMain ? 1 : 0,
        meaning.persian,
        meaning.persianNote,
        meaning.germanExplanation,
        meaning.preposition,
        meaning.prepositionCase,
        JSON.stringify(meaning.similarWords ?? []),
        index,
        now,
        now,
      )
      for (let exampleIndex = 0; exampleIndex < meaning.examples.length; exampleIndex++) {
        await db.runAsync(
          `INSERT INTO examples (id, user_id, meaning_id, german, sort_order, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          newId(),
          userId,
          meaningId,
          meaning.examples[exampleIndex]!.german,
          exampleIndex,
          now,
          now,
        )
      }
    }
    await writeFts(db, id, word)
  })

  return getWord(userId, id)
}

/** Tombstones the word so a future sync can tell delete from "never had it". */
export async function deleteWord(userId: string, id: string): Promise<boolean> {
  const db = await getDb()
  const now = nowIso()
  const result = await db.runAsync(
    'UPDATE words SET deleted_at = ?, updated_at = ? WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
    now,
    now,
    id,
    userId,
  )
  await db.runAsync('DELETE FROM words_fts WHERE word_id = ?', id)
  return result.changes > 0
}

export async function deleteWords(userId: string, ids: string[]): Promise<number> {
  let deleted = 0
  for (const id of [...new Set(ids)]) {
    if (await deleteWord(userId, id)) deleted++
  }
  return deleted
}

/* ------------------------------ links ---------------------------------- */

async function sectionIdsOf(userId: string, wordId: string): Promise<string[]> {
  const db = await getDb()
  const rows = await db.getAllAsync<{ section_id: string }>(
    'SELECT section_id FROM section_words WHERE user_id = ? AND word_id = ? AND deleted_at IS NULL',
    userId,
    wordId,
  )
  return rows.map((row) => row.section_id)
}

async function categoryIdsOf(userId: string, wordId: string): Promise<string[]> {
  const db = await getDb()
  const rows = await db.getAllAsync<{ category_id: string }>(
    'SELECT category_id FROM category_words WHERE user_id = ? AND word_id = ? AND deleted_at IS NULL',
    userId,
    wordId,
  )
  return rows.map((row) => row.category_id)
}

export async function sectionIdsByCategory(
  userId: string,
  categoryId: string,
): Promise<string[]> {
  const db = await getDb()
  const rows = await db.getAllAsync<{ id: string }>(
    'SELECT id FROM sections WHERE user_id = ? AND category_id = ? AND deleted_at IS NULL',
    userId,
    categoryId,
  )
  return rows.map((row) => row.id)
}

async function unlinkWordsFromSections(
  userId: string,
  wordIds: string[],
  sectionIds: string[],
): Promise<number> {
  if (!wordIds.length || !sectionIds.length) return 0
  const db = await getDb()
  const now = nowIso()
  let removed = 0
  for (const wordChunk of chunk(wordIds, 100)) {
    for (const sectionChunk of chunk(sectionIds, 100)) {
      const result = await db.runAsync(
        `UPDATE section_words SET deleted_at = ?, updated_at = ?
         WHERE user_id = ? AND deleted_at IS NULL
           AND word_id IN (${placeholders(wordChunk.length)})
           AND section_id IN (${placeholders(sectionChunk.length)})`,
        now,
        now,
        userId,
        ...wordChunk,
        ...sectionChunk,
      )
      removed += result.changes
    }
  }
  return removed
}

async function unlinkWordsFromCategories(
  userId: string,
  wordIds: string[],
  categoryIds: string[],
): Promise<number> {
  if (!wordIds.length || !categoryIds.length) return 0
  const db = await getDb()
  const now = nowIso()
  let removed = 0
  for (const wordChunk of chunk(wordIds, 100)) {
    for (const categoryChunk of chunk(categoryIds, 100)) {
      const result = await db.runAsync(
        `UPDATE category_words SET deleted_at = ?, updated_at = ?
         WHERE user_id = ? AND deleted_at IS NULL
           AND word_id IN (${placeholders(wordChunk.length)})
           AND category_id IN (${placeholders(categoryChunk.length)})`,
        now,
        now,
        userId,
        ...wordChunk,
        ...categoryChunk,
      )
      removed += result.changes
    }
  }
  return removed
}

async function linkWordsToSection(
  userId: string,
  wordIds: string[],
  sectionId: string,
): Promise<number> {
  const db = await getDb()
  const now = nowIso()
  let added = 0
  for (const wordId of wordIds) {
    const existing = await db.getFirstAsync<{ section_id: string }>(
      'SELECT section_id FROM section_words WHERE user_id = ? AND word_id = ? AND section_id = ? AND deleted_at IS NULL',
      userId,
      wordId,
      sectionId,
    )
    if (existing) continue
    const order = await nextOrder('section_words', 'section_id', userId, sectionId)
    await db.runAsync(
      `INSERT INTO section_words (section_id, word_id, user_id, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(section_id, word_id) DO UPDATE SET deleted_at = NULL, updated_at = excluded.updated_at`,
      sectionId,
      wordId,
      userId,
      order,
      now,
      now,
    )
    added++
  }
  return added
}

/** Public single-word link used by the import commit. */
export async function linkWordToSection(
  userId: string,
  wordId: string,
  sectionId: string,
): Promise<boolean> {
  if (!(await wordExists(userId, wordId))) return false
  return (await linkWordsToSection(userId, [wordId], sectionId)) > 0
}

/** Direct category link, used when an import targets a category only. */
export async function linkWordToCategory(
  userId: string,
  wordId: string,
  categoryId: string,
): Promise<boolean> {
  if (!(await wordExists(userId, wordId))) return false
  const db = await getDb()
  const now = nowIso()
  const existing = await db.getFirstAsync<{ category_id: string }>(
    'SELECT category_id FROM category_words WHERE user_id = ? AND word_id = ? AND category_id = ? AND deleted_at IS NULL',
    userId,
    wordId,
    categoryId,
  )
  if (existing) return false
  const order = await nextOrder('category_words', 'category_id', userId, categoryId)
  await db.runAsync(
    `INSERT INTO category_words (category_id, word_id, user_id, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(category_id, word_id) DO UPDATE SET deleted_at = NULL, updated_at = excluded.updated_at`,
    categoryId,
    wordId,
    userId,
    order,
    now,
    now,
  )
  return true
}

/** Shared action dispatcher, mirroring the worker's POST /words/actions. */
export async function runWordAction(
  userId: string,
  action: WordAction,
): Promise<WordActionResult> {
  const db = await getDb()
  const now = nowIso()
  const owned: string[] = []
  for (const id of [...new Set(action.wordIds)]) {
    if (await wordExists(userId, id)) owned.push(id)
  }
  const empty: WordActionResult = { affected: 0, deleted: 0, unlinked: 0 }
  if (!owned.length) return empty

  switch (action.action) {
    case 'move': {
      if (!action.targetSectionId) throw new Error('This action needs a target section.')
      let leave: string[] = []
      if (action.currentSectionId) leave = [action.currentSectionId]
      else if (action.currentCategoryId)
        leave = await sectionIdsByCategory(userId, action.currentCategoryId)
      let affected = 0
      for (const wordId of owned) {
        const current = await sectionIdsOf(userId, wordId)
        if (action.currentSectionId) {
          affected += await unlinkWordsFromSections(
            userId,
            [wordId],
            current.filter((id) => leave.includes(id) && id !== action.targetSectionId),
          )
        } else if (action.currentCategoryId) {
          affected += await unlinkWordsFromSections(
            userId,
            [wordId],
            current.filter((id) => leave.includes(id) && id !== action.targetSectionId),
          )
        } else {
          affected += await unlinkWordsFromSections(userId, [wordId], current)
          await unlinkWordsFromCategories(userId, [wordId], await categoryIdsOf(userId, wordId))
        }
        affected += await linkWordsToSection(userId, [wordId], action.targetSectionId)
      }
      if (action.currentCategoryId) {
        await unlinkWordsFromCategories(userId, owned, [action.currentCategoryId])
      } else if (!action.currentSectionId) {
        for (const wordId of owned) {
          await unlinkWordsFromCategories(userId, [wordId], await categoryIdsOf(userId, wordId))
        }
      }
      return { ...empty, affected }
    }
    case 'copy': {
      const targets =
        action.targetSectionIds ?? (action.targetSectionId ? [action.targetSectionId] : [])
      let affected = 0
      for (const sectionId of targets) {
        affected += await linkWordsToSection(userId, owned, sectionId)
      }
      return { ...empty, affected }
    }
    case 'remove':
    case 'removeFromSection': {
      if (!action.currentSectionId) throw new Error('This action needs a current section.')
      const unlinked = await unlinkWordsFromSections(
        userId,
        owned,
        [action.currentSectionId],
      )
      return { ...empty, affected: unlinked, unlinked }
    }
    case 'markImportant':
    case 'unmarkImportant':
    case 'markKnown':
    case 'markUnknown': {
      const patch =
        action.action === 'markImportant'
          ? 'is_important = 1'
          : action.action === 'unmarkImportant'
            ? 'is_important = 0'
            : action.action === 'markKnown'
              ? "known_status = 'known'"
              : "known_status = 'unknown'"
      let affected = 0
      for (const wordChunk of chunk(owned, 100)) {
        const result = await db.runAsync(
          `UPDATE words SET ${patch}, updated_at = ? WHERE user_id = ? AND id IN (${placeholders(wordChunk.length)})`,
          now,
          userId,
          ...wordChunk,
        )
        affected += result.changes
      }
      return { ...empty, affected }
    }
    case 'deleteAll': {
      const deleted = await deleteWords(userId, owned)
      return { ...empty, affected: deleted, deleted }
    }
    case 'smartDelete': {
      if (action.currentSectionId) {
        const links = new Map<string, string[]>()
        for (const wordId of owned) links.set(wordId, await sectionIdsOf(userId, wordId))
        const plan = planBulkSmartDelete(
          owned.map((wordId) => ({ wordId, sectionIds: links.get(wordId) ?? [] })),
          action.currentSectionId,
        )
        const unlinked = plan.unlinkWordIds.length
          ? await unlinkWordsFromSections(userId, plan.unlinkWordIds, [action.currentSectionId])
          : 0
        const deleted = await deleteWords(userId, plan.deleteWordIds)
        return { affected: unlinked + deleted, deleted, unlinked }
      }
      if (action.currentCategoryId) {
        const categorySectionIds = await sectionIdsByCategory(
          userId,
          action.currentCategoryId,
        )
        const items: { wordId: string; sectionIds: string[]; categoryIds: string[] }[] = []
        for (const wordId of owned) {
          items.push({
            wordId,
            sectionIds: await sectionIdsOf(userId, wordId),
            categoryIds: await categoryIdsOf(userId, wordId),
          })
        }
        const plan = planBulkSmartDeleteInCategory(
          items,
          categorySectionIds,
          action.currentCategoryId,
        )
        const unlinked = plan.unlinkWordIds.length
          ? (await unlinkWordsFromSections(
              userId,
              plan.unlinkWordIds,
              categorySectionIds,
            )) +
            (await unlinkWordsFromCategories(userId, plan.unlinkWordIds, [
              action.currentCategoryId,
            ]))
          : 0
        const deleted = await deleteWords(userId, plan.deleteWordIds)
        return { affected: unlinked + deleted, deleted, unlinked }
      }
      const deleted = await deleteWords(userId, owned)
      return { ...empty, affected: deleted, deleted }
    }
    default:
      throw new Error('That action is not supported.')
  }
}

/* ---------------------------- categories -------------------------------- */

export async function listCategories(userId: string): Promise<Category[]> {
  const db = await getDb()
  const rows = await db.getAllAsync<CategoryRow>(
    'SELECT * FROM categories WHERE user_id = ? AND deleted_at IS NULL ORDER BY sort_order, name COLLATE NOCASE',
    userId,
  )
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    color: row.color as Category['color'],
    sortOrder: row.sort_order,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }))
}

export async function listSections(userId: string): Promise<Section[]> {
  const db = await getDb()
  const rows = await db.getAllAsync<SectionRow>(
    'SELECT * FROM sections WHERE user_id = ? AND deleted_at IS NULL ORDER BY sort_order, name COLLATE NOCASE',
    userId,
  )
  return rows.map((row) => ({
    id: row.id,
    categoryId: row.category_id,
    name: row.name,
    sortOrder: row.sort_order,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }))
}

export async function getCategory(userId: string, id: string): Promise<Category | null> {
  return (await listCategories(userId)).find((category) => category.id === id) ?? null
}

export async function getSection(userId: string, id: string): Promise<Section | null> {
  return (await listSections(userId)).find((section) => section.id === id) ?? null
}

export async function createCategory(
  userId: string,
  name: string,
  color: Category['color'],
): Promise<Category> {
  const db = await getDb()
  const id = newId()
  const now = nowIso()
  const row = await db.getFirstAsync<{ next: number }>(
    'SELECT COALESCE(MAX(sort_order) + 1, 0) AS next FROM categories WHERE user_id = ?',
    userId,
  )
  await db.runAsync(
    `INSERT INTO categories (id, user_id, name, color, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    id,
    userId,
    name.trim(),
    color,
    row?.next ?? 0,
    now,
    now,
  )
  return (await getCategory(userId, id))!
}

export async function updateCategory(
  userId: string,
  id: string,
  patch: { name?: string; color?: Category['color']; sortOrder?: number },
): Promise<Category | null> {
  const db = await getDb()
  const current = await getCategory(userId, id)
  if (!current) return null
  const now = nowIso()
  await db.runAsync(
    'UPDATE categories SET name = ?, color = ?, sort_order = ?, updated_at = ? WHERE id = ? AND user_id = ?',
    patch.name?.trim() ?? current.name,
    patch.color ?? current.color,
    patch.sortOrder ?? current.sortOrder,
    now,
    id,
    userId,
  )
  // A video group mirrors its category 1:1, so a rename must reach it too
  // (renameVideoGroup already renames the category the other way round).
  if (patch.name?.trim()) {
    await db.runAsync(
      'UPDATE video_groups SET name = ?, updated_at = ? WHERE user_id = ? AND category_id = ? AND deleted_at IS NULL',
      patch.name.trim().slice(0, 60),
      now,
      userId,
      id,
    )
  }
  return getCategory(userId, id)
}

export async function deleteCategory(userId: string, id: string): Promise<boolean> {
  const db = await getDb()
  const current = await getCategory(userId, id)
  if (!current) return false
  const now = nowIso()
  const sections = await db.getAllAsync<{ id: string }>(
    'SELECT id FROM sections WHERE user_id = ? AND category_id = ? AND deleted_at IS NULL',
    userId,
    id,
  )
  const videoGroups = await db.getAllAsync<{ id: string }>(
    'SELECT id FROM video_groups WHERE user_id = ? AND category_id = ? AND deleted_at IS NULL',
    userId,
    id,
  )
  await db.withTransactionAsync(async () => {
    for (const section of sections) {
      await db.runAsync(
        'UPDATE section_words SET deleted_at = ?, updated_at = ? WHERE user_id = ? AND section_id = ? AND deleted_at IS NULL',
        now,
        now,
        userId,
        section.id,
      )
      // The server cascades a section delete into its saved reading texts.
      await db.runAsync(
        'UPDATE saved_reading_texts SET deleted_at = ?, updated_at = ? WHERE user_id = ? AND section_id = ? AND deleted_at IS NULL',
        now,
        now,
        userId,
        section.id,
      )
      await db.runAsync(
        'UPDATE sections SET deleted_at = ?, updated_at = ? WHERE id = ? AND user_id = ?',
        now,
        now,
        section.id,
        userId,
      )
    }
    // Video groups belong to the category, so they go with it — together
    // with their library videos and playlist assignments, mirroring
    // deleteVideoGroup. Device-local downloads pointing at this category
    // are unfiled instead of left with dangling ids.
    for (const group of videoGroups) {
      await db.runAsync(
        'UPDATE library_videos SET deleted_at = ?, updated_at = ? WHERE user_id = ? AND group_id = ? AND deleted_at IS NULL',
        now,
        now,
        userId,
        group.id,
      )
      await db.runAsync(
        'UPDATE saved_playlists SET group_id = NULL, updated_at = ? WHERE user_id = ? AND group_id = ? AND deleted_at IS NULL',
        now,
        userId,
        group.id,
      )
      await db.runAsync(
        'UPDATE video_downloads SET group_id = NULL, category_id = NULL, updated_at = ? WHERE user_id = ? AND group_id = ?',
        now,
        userId,
        group.id,
      )
    }
    await db.runAsync(
      'UPDATE video_downloads SET group_id = NULL, category_id = NULL, updated_at = ? WHERE user_id = ? AND category_id = ?',
      now,
      userId,
      id,
    )
    await db.runAsync(
      'UPDATE video_groups SET deleted_at = ?, updated_at = ? WHERE user_id = ? AND category_id = ? AND deleted_at IS NULL',
      now,
      now,
      userId,
      id,
    )
    await db.runAsync(
      'UPDATE category_words SET deleted_at = ?, updated_at = ? WHERE user_id = ? AND category_id = ? AND deleted_at IS NULL',
      now,
      now,
      userId,
      id,
    )
    await db.runAsync(
      'UPDATE categories SET deleted_at = ?, updated_at = ? WHERE id = ? AND user_id = ?',
      now,
      now,
      id,
      userId,
    )
  })
  return true
}

export async function createSection(
  userId: string,
  categoryId: string,
  name: string,
): Promise<Section> {
  const db = await getDb()
  const id = newId()
  const now = nowIso()
  const row = await db.getFirstAsync<{ next: number }>(
    'SELECT COALESCE(MAX(sort_order) + 1, 0) AS next FROM sections WHERE user_id = ? AND category_id = ?',
    userId,
    categoryId,
  )
  await db.runAsync(
    `INSERT INTO sections (id, user_id, category_id, name, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    id,
    userId,
    categoryId,
    name.trim(),
    row?.next ?? 0,
    now,
    now,
  )
  return (await getSection(userId, id))!
}

export async function updateSection(
  userId: string,
  id: string,
  patch: { name?: string; categoryId?: string; sortOrder?: number },
): Promise<Section | null> {
  const db = await getDb()
  const current = await getSection(userId, id)
  if (!current) return null
  await db.runAsync(
    'UPDATE sections SET name = ?, category_id = ?, sort_order = ?, updated_at = ? WHERE id = ? AND user_id = ?',
    patch.name?.trim() ?? current.name,
    patch.categoryId ?? current.categoryId,
    patch.sortOrder ?? current.sortOrder,
    nowIso(),
    id,
    userId,
  )
  return getSection(userId, id)
}

export async function deleteSection(userId: string, id: string): Promise<boolean> {
  const db = await getDb()
  const current = await getSection(userId, id)
  if (!current) return false
  const now = nowIso()
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      'UPDATE section_words SET deleted_at = ?, updated_at = ? WHERE user_id = ? AND section_id = ? AND deleted_at IS NULL',
      now,
      now,
      userId,
      id,
    )
    // Saved reading texts own their section; the server cascades this delete.
    await db.runAsync(
      'UPDATE saved_reading_texts SET deleted_at = ?, updated_at = ? WHERE user_id = ? AND section_id = ? AND deleted_at IS NULL',
      now,
      now,
      userId,
      id,
    )
    await db.runAsync(
      'UPDATE sections SET deleted_at = ?, updated_at = ? WHERE id = ? AND user_id = ?',
      now,
      now,
      id,
      userId,
    )
  })
  return true
}

export async function reorderSections(
  userId: string,
  categoryId: string,
  sectionIds: string[],
): Promise<void> {
  const db = await getDb()
  const now = nowIso()
  await db.withTransactionAsync(async () => {
    for (let index = 0; index < sectionIds.length; index++) {
      await db.runAsync(
        'UPDATE sections SET sort_order = ?, updated_at = ? WHERE id = ? AND user_id = ? AND category_id = ?',
        index,
        now,
        sectionIds[index],
        userId,
        categoryId,
      )
    }
  })
}

/* -------------------------------- stats --------------------------------- */

export interface CategoryStat {
  category: Category
  total: number
  known: number
  sections: { section: Section; total: number; known: number }[]
}

export interface LibraryStats {
  total: number
  known: number
  important: number
  categories: CategoryStat[]
}

export async function libraryStats(userId: string): Promise<LibraryStats> {
  const db = await getDb()
  const totalRow = await db.getFirstAsync<{ total: number; known: number; important: number }>(
    `SELECT COUNT(*) AS total,
            COALESCE(SUM(CASE WHEN known_status = 'known' THEN 1 ELSE 0 END), 0) AS known,
            COALESCE(SUM(is_important), 0) AS important
     FROM words WHERE user_id = ? AND deleted_at IS NULL`,
    userId,
  )
  const categories = await listCategories(userId)
  const sections = await listSections(userId)
  const out: CategoryStat[] = []
  for (const category of categories) {
    const sectionStats: CategoryStat['sections'] = []
    let total = 0
    let known = 0
    for (const section of sections.filter((entry) => entry.categoryId === category.id)) {
      const row = await db.getFirstAsync<{ total: number; known: number }>(
        `SELECT COUNT(*) AS total,
                COALESCE(SUM(CASE WHEN w.known_status = 'known' THEN 1 ELSE 0 END), 0) AS known
         FROM section_words sw JOIN words w ON w.id = sw.word_id
         WHERE sw.user_id = ? AND sw.section_id = ? AND sw.deleted_at IS NULL AND w.deleted_at IS NULL`,
        userId,
        section.id,
      )
      sectionStats.push({
        section,
        total: row?.total ?? 0,
        known: row?.known ?? 0,
      })
      total += row?.total ?? 0
      known += row?.known ?? 0
    }
    // Direct category links whose word is in none of the category's sections.
    const direct = await db.getFirstAsync<{ total: number; known: number }>(
      `SELECT COUNT(*) AS total,
              COALESCE(SUM(CASE WHEN w.known_status = 'known' THEN 1 ELSE 0 END), 0) AS known
       FROM category_words cw JOIN words w ON w.id = cw.word_id
       WHERE cw.user_id = ? AND cw.category_id = ? AND cw.deleted_at IS NULL AND w.deleted_at IS NULL`,
      userId,
      category.id,
    )
    out.push({
      category,
      total: Math.max(total, direct?.total ?? 0),
      known: Math.max(known, direct?.known ?? 0),
      sections: sectionStats,
    })
  }
  return {
    total: totalRow?.total ?? 0,
    known: totalRow?.known ?? 0,
    important: totalRow?.important ?? 0,
    categories: out,
  }
}

/* ----------------------------- duplicates ------------------------------- */

export interface DuplicateGroup {
  key: string
  lemma: string
  type: WordType
  words: StoredWord[]
}

/** Duplicate identity: type + lowercased lemma + article for nouns. */
function duplicateKey(word: StoredWord): string {
  const article =
    word.type === 'noun' ? (word.details as { article?: string }).article ?? '' : ''
  return `${word.type}|${word.lemma.trim().toLowerCase()}|${article}`
}

export async function findDuplicates(userId: string): Promise<DuplicateGroup[]> {
  const words = await listAllWords(userId, { sort: 'az' })
  const map = new Map<string, StoredWord[]>()
  for (const word of words) {
    const key = duplicateKey(word)
    map.set(key, [...(map.get(key) ?? []), word])
  }
  return [...map.entries()]
    .filter(([, group]) => group.length > 1)
    .map(([key, group]) => ({
      key,
      lemma: group[0]!.lemma,
      type: group[0]!.type,
      words: group,
    }))
    .sort((a, b) => a.lemma.localeCompare(b.lemma, 'de'))
}

export async function categoryCounts(
  userId: string,
): Promise<Map<string, { total: number; known: number }>> {
  const stats = await libraryStats(userId)
  return new Map(
    stats.categories.map((entry) => [
      entry.category.id,
      { total: entry.total, known: entry.known },
    ]),
  )
}

export { newId, nowIso }

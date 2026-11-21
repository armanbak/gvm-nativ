import {
  aiReadingResponseSchema,
  type AiReadingResponse,
  type Category,
  type SavedReadingText,
} from '@wortschatz/shared'
import { getDb, newId, nowIso } from '@/lib/db'
import {
  createCategory,
  createSection,
  deleteSection,
  listCategories,
} from '@/lib/words'

/** Saved AI passages and the per-text "Reading" section their words land in. */

const READING_CATEGORY_NAME = 'Reading'

interface SavedRow {
  id: string
  user_id: string
  title: string
  level: string
  topic: string
  reading_json: string
  section_id: string
  created_at: string
  updated_at: string
}

function toSaved(row: SavedRow): SavedReadingText | null {
  try {
    const parsed = aiReadingResponseSchema.safeParse(JSON.parse(row.reading_json))
    if (!parsed.success) return null
    return {
      id: row.id,
      title: row.title,
      level: row.level,
      topic: row.topic,
      reading: parsed.data satisfies AiReadingResponse,
      sectionId: row.section_id,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }
  } catch {
    return null
  }
}

export async function listSavedReadingTexts(
  userId: string,
): Promise<SavedReadingText[]> {
  const db = await getDb()
  const rows = await db.getAllAsync<SavedRow>(
    `SELECT * FROM saved_reading_texts
     WHERE user_id = ? AND deleted_at IS NULL
     ORDER BY updated_at DESC
     LIMIT 200`,
    userId,
  )
  return rows
    .map(toSaved)
    .filter((entry): entry is SavedReadingText => entry !== null)
}

async function readingCategoryId(userId: string): Promise<string> {
  const categories = await listCategories(userId)
  const existing = categories.find(
    (category) => category.name.toLowerCase() === READING_CATEGORY_NAME.toLowerCase(),
  )
  if (existing) return existing.id
  const created = await createCategory(
    userId,
    READING_CATEGORY_NAME,
    'indigo' as Category['color'],
  )
  return created.id
}

/** Saves the passage and creates the section that will collect its words. */
export async function saveReadingText(
  userId: string,
  reading: AiReadingResponse,
  topic: string,
): Promise<SavedReadingText> {
  const db = await getDb()
  const categoryId = await readingCategoryId(userId)
  const section = await createSection(userId, categoryId, reading.title)
  const id = newId()
  const now = nowIso()
  const cleanTopic = topic.trim()
  await db.runAsync(
    `INSERT INTO saved_reading_texts
       (id, user_id, title, level, topic, reading_json, section_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    userId,
    reading.title,
    reading.level,
    cleanTopic,
    JSON.stringify(reading),
    section.id,
    now,
    now,
  )
  return {
    id,
    title: reading.title,
    level: reading.level,
    topic: cleanTopic,
    reading,
    sectionId: section.id,
    createdAt: now,
    updatedAt: now,
  }
}

/**
 * Removes the saved text together with its dedicated section. Words that were
 * saved into the section stay in the library; only the links go away.
 */
export async function deleteSavedReadingText(
  userId: string,
  id: string,
): Promise<boolean> {
  const db = await getDb()
  const row = await db.getFirstAsync<SavedRow>(
    'SELECT * FROM saved_reading_texts WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
    id,
    userId,
  )
  if (!row) return false
  const now = nowIso()
  await db.runAsync(
    'UPDATE saved_reading_texts SET deleted_at = ?, updated_at = ? WHERE id = ?',
    now,
    now,
    id,
  )
  await deleteSection(userId, row.section_id)
  return true
}

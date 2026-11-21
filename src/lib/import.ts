import {
  entryFileKey,
  entryKey,
  entryToWord,
  importInputFromWrapper,
  wordToEntry,
  type Category,
  type CommitResult,
  type ExportEntry,
  type ExportWrapper,
  type ImportInput,
  type ImportItem,
  type ImportPlacement,
  type ImportTarget,
  type Section,
} from '@wortschatz/shared'
import {
  createCategory,
  createSection,
  createWord,
  deleteCategory,
  deleteSection,
  deleteWords,
  getCategory,
  getSection,
  linkWordToCategory,
  linkWordToSection,
  listAllWords,
  listCategories,
  listSections,
  updateWord,
} from './words'

/**
 * Local import/export. Mirrors the worker's commit so a reviewed import writes
 * the same things whether it was pasted, generated or restored from a backup.
 */

export interface ExistingKey {
  key: string
  id: string
}

export async function listExistingKeys(userId: string): Promise<ExistingKey[]> {
  const words = await listAllWords(userId)
  return words.map((word) => ({ key: entryKey(word), id: word.id }))
}

interface FolderState {
  categories: Category[]
  sections: Section[]
  createdCategories: number
  createdSections: number
  categoryByName: Map<string, string>
  sectionByKey: Map<string, string>
}

async function loadFolders(userId: string): Promise<FolderState> {
  const categories = await listCategories(userId)
  const sections = await listSections(userId)
  return {
    categories,
    sections,
    createdCategories: 0,
    createdSections: 0,
    categoryByName: new Map(categories.map((category) => [category.name.toLowerCase(), category.id])),
    sectionByKey: new Map(
      sections.map((section) => [
        `${section.categoryId}\u0000${section.name.toLowerCase()}`,
        section.id,
      ]),
    ),
  }
}

async function ensureCategory(
  userId: string,
  state: FolderState,
  name: string,
  color: Category['color'],
): Promise<string> {
  const trimmed = name.trim()
  const found = state.categoryByName.get(trimmed.toLowerCase())
  if (found) return found
  const created = await createCategory(userId, trimmed, color)
  state.categories.push(created)
  state.categoryByName.set(trimmed.toLowerCase(), created.id)
  state.createdCategories += 1
  return created.id
}

async function ensureSection(
  userId: string,
  state: FolderState,
  categoryId: string,
  name: string,
): Promise<string> {
  const trimmed = name.trim()
  const key = `${categoryId}\u0000${trimmed.toLowerCase()}`
  const found = state.sectionByKey.get(key)
  if (found) return found
  const created = await createSection(userId, categoryId, trimmed)
  state.sections.push(created)
  state.sectionByKey.set(key, created.id)
  state.createdSections += 1
  return created.id
}

async function resolveTarget(
  userId: string,
  state: FolderState,
  target?: ImportTarget,
): Promise<{ sectionId?: string; categoryId?: string }> {
  if (!target) return {}
  if (target.sectionId) {
    const section = await getSection(userId, target.sectionId)
    if (!section) throw new Error('That section no longer exists.')
    return { sectionId: section.id, categoryId: section.categoryId }
  }
  if (target.categoryId && !(await getCategory(userId, target.categoryId))) {
    throw new Error('That category no longer exists.')
  }
  if (!target.newSectionName) {
    return target.categoryId ? { categoryId: target.categoryId } : {}
  }
  const categoryId = target.categoryId
    ? target.categoryId
    : await ensureCategory(
        userId,
        state,
        target.newCategoryName!,
        target.newCategoryColor ?? 'slate',
      )
  return {
    sectionId: await ensureSection(userId, state, categoryId, target.newSectionName),
    categoryId,
  }
}

async function placementsToSections(
  userId: string,
  state: FolderState,
  placements: ImportPlacement[] | undefined,
): Promise<string[]> {
  const ids: string[] = []
  for (const placement of placements ?? []) {
    const categoryId = await ensureCategory(userId, state, placement.category, placement.color)
    ids.push(await ensureSection(userId, state, categoryId, placement.section))
  }
  return ids
}

/** Writes a whole reviewed import. Nothing touches the library before this. */
export async function commitImport(
  userId: string,
  items: ImportItem[],
  target?: ImportTarget,
): Promise<CommitResult> {
  const state = await loadFolders(userId)
  const resolved = await resolveTarget(userId, state, target)
  const targetCategoriesOnly = resolved.categoryId && !resolved.sectionId ? [resolved.categoryId] : []

  const result: CommitResult = {
    added: 0,
    replaced: 0,
    skipped: 0,
    linked: 0,
    categories: 0,
    sections: 0,
  }
  let firstSection: string | undefined

  for (const [index, item] of items.entries()) {
    const sectionIds = new Set<string>()
    if (resolved.sectionId) sectionIds.add(resolved.sectionId)
    for (const id of await placementsToSections(userId, state, item.placements)) {
      sectionIds.add(id)
    }

    if (item.choice === 'skip') {
      result.skipped += 1
      continue
    }

    let word
    try {
      word = entryToWord(item.entry)
    } catch {
      throw new Error(
        `Word ${index + 1} (“${item.entry.lemma}”) is invalid and was not imported.`,
      )
    }

    if (item.choice === 'replace' || item.choice === 'linkOnly') {
      if (!item.existingId) throw new Error('That word no longer exists.')
      if (item.choice === 'replace') {
        const updated = await updateWord(userId, item.existingId, word)
        if (!updated) throw new Error('That word no longer exists.')
        result.replaced += 1
      } else {
        result.linked += 1
      }
      for (const sectionId of sectionIds) {
        await linkWordToSection(userId, item.existingId, sectionId)
        firstSection ??= sectionId
      }
      for (const categoryId of targetCategoriesOnly) {
        await linkWordToCategory(userId, item.existingId, categoryId)
      }
      continue
    }

    const created = await createWord(
      userId,
      word,
      [...sectionIds],
      targetCategoriesOnly,
    )
    result.added += 1
    if (sectionIds.size > 0) firstSection ??= [...sectionIds][0]
    void created
  }

  return {
    ...result,
    categories: state.createdCategories,
    sections: state.createdSections,
    ...(resolved.sectionId ?? firstSection
      ? {
          sectionId: resolved.sectionId ?? firstSection,
          ...(resolved.categoryId ? { categoryId: resolved.categoryId } : {}),
        }
      : {}),
  }
}

/** Deletes every word, folder and link, leaving an empty library. */
export async function clearLibrary(userId: string): Promise<void> {
  const words = await listAllWords(userId)
  if (words.length > 0) {
    await deleteWords(
      userId,
      words.map((word) => word.id),
    )
  }
  for (const section of await listSections(userId)) {
    await deleteSection(userId, section.id)
  }
  for (const category of await listCategories(userId)) {
    await deleteCategory(userId, category.id)
  }
}

/** Deletes everything, then writes a parsed backup or older file verbatim. */
export async function restoreInput(
  userId: string,
  input: ImportInput,
): Promise<CommitResult> {
  await clearLibrary(userId)
  return commitImport(
    userId,
    input.entries.map((entry) => ({
      entry,
      choice: 'add' as const,
      placements: input.placements[entryFileKey(entry)],
    })),
  )
}

/** Deletes every word, folder and link, then replays a backup verbatim. */
export async function restoreImport(
  userId: string,
  backup: ExportWrapper,
): Promise<CommitResult> {
  return restoreInput(userId, importInputFromWrapper(backup))
}

/**
 * The current library in the export shape: categories and sections rebuilt
 * around their words, with unfiled words at the top level.
 */
export async function buildLibraryExport(userId: string): Promise<ExportWrapper> {
  const words = await listAllWords(userId)
  const categories = await listCategories(userId)
  const sections = await listSections(userId)
  const categoryOf = new Map(categories.map((category) => [category.id, category]))
  const sectionOf = new Map(sections.map((section) => [section.id, section]))

  const nodes = new Map<
    string,
    { category: Category; section: Section; words: ExportEntry[] }
  >()
  const order: string[] = []
  const unfiled: ExportEntry[] = []

  for (const word of words) {
    const entry = wordToEntry(word)
    const targets = word.sectionIds
      .map((id) => sectionOf.get(id))
      .filter((section): section is Section => Boolean(section))
    if (!targets.length) {
      unfiled.push(entry)
      continue
    }
    for (const section of targets) {
      const category = categoryOf.get(section.categoryId)
      if (!category) continue
      const key = `${category.id}|${section.id}`
      const node = nodes.get(key) ?? { category, section, words: [] }
      node.words.push(entry)
      if (!nodes.has(key)) order.push(key)
      nodes.set(key, node)
    }
  }

  const byCategory = new Map<string, ExportWrapper['categories'][number]>()
  const categoryOrder: string[] = []
  for (const key of order) {
    const node = nodes.get(key)!
    const existing = byCategory.get(node.category.name)
    if (existing) {
      existing.sections.push({ name: node.section.name, words: node.words })
      continue
    }
    byCategory.set(node.category.name, {
      name: node.category.name,
      color: node.category.color,
      sections: [{ name: node.section.name, words: node.words }],
    })
    categoryOrder.push(node.category.name)
  }

  return {
    format: 'wortschatz-export',
    version: 1,
    exportedAt: new Date().toISOString(),
    scope: 'backup',
    categories: categoryOrder.map((name) => byCategory.get(name)!),
    words: unfiled,
  }
}

import {
  dedupePlacements,
  entryFileKey,
  entryKey,
  type ExportEntry,
  type ImportChoice,
  type ImportItem,
  type ImportPlacement,
} from '@wortschatz/shared'

/** One line of the review list: what it is, whether to take it, and how. */
export interface ReviewRow {
  key: string
  entry: ExportEntry
  selected: boolean
  choice: ImportChoice
  existingId?: string
}

export interface ExistingKey {
  key: string
  id: string
}

function rowKey(entry: ExportEntry, index: number): string {
  return entry.id ? `id:${entry.id}` : `${entryKey(entry)}#${index}`
}

/** Everything starts checked; a word the library already has starts on Skip. */
export function buildRows(entries: ExportEntry[], existing: ExistingKey[]): ReviewRow[] {
  const known = new Map(existing.map((row) => [row.key, row.id]))
  return entries.map((entry, index) => {
    const key = rowKey(entry, index)
    const existingId = known.get(entryKey(entry))
    return {
      key,
      entry,
      selected: true,
      choice: existingId ? 'skip' : 'add',
      ...(existingId ? { existingId } : {}),
    }
  })
}

/** Appends only genuinely new entries; reviewed rows stay untouched. */
export function mergeReviewRows(
  prev: ReviewRow[],
  entries: ExportEntry[],
  existing: ExistingKey[],
): ReviewRow[] {
  const known = new Map(existing.map((row) => [row.key, row.id]))
  const seen = new Set(prev.map((row) => entryFileKey(row.entry)))
  const out = [...prev]
  for (const entry of entries) {
    const fileKey = entryFileKey(entry)
    if (seen.has(fileKey)) continue
    seen.add(fileKey)
    const existingId = known.get(entryKey(entry))
    out.push({
      key: rowKey(entry, out.length),
      entry,
      selected: true,
      choice: existingId ? 'skip' : 'add',
      ...(existingId ? { existingId } : {}),
    })
  }
  return out
}

/** Applies a regenerated/proof-read entry and re-checks its duplicate status. */
export function refreshEntry(
  rows: ReviewRow[],
  oldKey: string,
  entry: ExportEntry,
  existing: ExistingKey[],
): ReviewRow[] {
  const known = new Map(existing.map((row) => [row.key, row.id]))
  return rows.map((row) => {
    if (row.key !== oldKey) return row
    const existingId = known.get(entryKey(entry))
    const choice: ImportChoice = !existingId
      ? 'add'
      : existingId === row.existingId
        ? row.choice === 'add'
          ? 'skip'
          : row.choice
        : 'skip'
    return {
      ...row,
      entry,
      choice,
      ...(existingId ? { existingId } : { existingId: undefined }),
    }
  })
}

export function movePlacements(
  placements: Record<string, ImportPlacement[]>,
  oldKey: string,
  newKey: string,
): Record<string, ImportPlacement[]> {
  if (oldKey === newKey || !(oldKey in placements)) return placements
  const { [oldKey]: moved, ...rest } = placements
  return {
    ...rest,
    [newKey]: dedupePlacements([...(rest[newKey] ?? []), ...(moved ?? [])]),
  }
}

export function mergePlacements(
  prev: Record<string, ImportPlacement[]>,
  next: Record<string, ImportPlacement[]>,
): Record<string, ImportPlacement[]> {
  const out = { ...prev }
  for (const [key, value] of Object.entries(next)) {
    out[key] = dedupePlacements([...(out[key] ?? []), ...value])
  }
  return out
}

export function pendingRows(rows: ReviewRow[]): ReviewRow[] {
  return rows.filter((row) => row.selected && row.choice !== 'skip')
}

export function pendingCount(rows: ReviewRow[]): number {
  return pendingRows(rows).length
}

function replace(rows: ReviewRow[], key: string, patch: Partial<ReviewRow>): ReviewRow[] {
  return rows.map((row) => (row.key === key ? { ...row, ...patch } : row))
}

export function setSelected(rows: ReviewRow[], key: string, selected: boolean): ReviewRow[] {
  return replace(rows, key, { selected })
}

export function setAllSelected(rows: ReviewRow[], selected: boolean): ReviewRow[] {
  return rows.map((row) => ({ ...row, selected }))
}

export function setChoice(rows: ReviewRow[], key: string, choice: ImportChoice): ReviewRow[] {
  return replace(rows, key, { choice })
}

export function existingCount(rows: ReviewRow[]): number {
  return rows.filter((row) => row.existingId).length
}

export type DuplicateChoice = Exclude<ImportChoice, 'add'>

export function setChoiceForExisting(rows: ReviewRow[], choice: DuplicateChoice): ReviewRow[] {
  return rows.map((row) => (row.existingId ? { ...row, choice } : row))
}

export function patchEntry(rows: ReviewRow[], key: string, entry: ExportEntry): ReviewRow[] {
  return replace(rows, key, { entry })
}

export function entryMetaChips(entry: ExportEntry): string[] {
  const chips: string[] = []
  const details = entry.details
  if (entry.type === 'noun') {
    if (details.plural) chips.push(`Plural: ${details.plural}`)
  }
  if (entry.type === 'verb') {
    if (details.mainVerb && details.mainVerb.toLowerCase() !== entry.lemma.toLowerCase()) {
      chips.push(`Base: ${details.mainVerb}`)
    }
    if (details.praeteritum) chips.push(`Präteritum: ${details.praeteritum}`)
    if (details.partizipPerfekt) {
      chips.push(
        `Partizip II: ${[details.auxiliary, details.partizipPerfekt].filter(Boolean).join(' ')}`,
      )
    }
    if (details.isSeparable) chips.push('separable')
    if (details.isReflexive) {
      chips.push(`reflexive${details.reflexiveCase ? ` (${details.reflexiveCase})` : ''}`)
    }
  }
  if (entry.type === 'adjective') {
    if (details.comparative) chips.push(`Comparative: ${details.comparative}`)
    if (details.superlative) chips.push(`Superlative: ${details.superlative}`)
    if (details.opposite) chips.push(`Opposite: ${details.opposite}`)
  }
  if (entry.type === 'phrase' || entry.type === 'adverb' || entry.type === 'other') {
    if (details.register && details.register !== 'neutral') chips.push(details.register)
  }
  if (entry.cefrLevel) chips.push(entry.cefrLevel)
  if (entry.meanings.length > 1) chips.push(`${entry.meanings.length} meanings`)
  const similarCount = entry.meanings.reduce(
    (count, meaning) => count + (meaning.similarWords ?? []).length,
    0,
  )
  if (similarCount > 0) chips.push(`${similarCount} similar`)
  return chips
}

export function mainMeaning(entry: ExportEntry): string {
  return entry.meanings.find((meaning) => meaning.isMain)?.persian ?? ''
}

export function withMainMeaning(entry: ExportEntry, value: string): ExportEntry {
  return {
    ...entry,
    meanings: entry.meanings.map((meaning) =>
      meaning.isMain ? { ...meaning, persian: value } : meaning,
    ),
  }
}

export function toItems(
  rows: ReviewRow[],
  placements: Record<string, ImportItem['placements']>,
): ImportItem[] {
  return pendingRows(rows).map((row) => ({
    entry: row.entry,
    choice: row.choice,
    ...(row.existingId ? { existingId: row.existingId } : {}),
    placements: placements[entryFileKey(row.entry)],
  }))
}

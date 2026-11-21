import {
  countWrapperWords,
  exportWrapperSchema,
  importInputFromLegacy,
  importInputFromWrapper,
  stripJsonFences,
  wortschatzExportSchema,
  type ExportWrapper,
  type ImportInput,
  type ParseIssue,
} from '@wortschatz/shared'

export interface BackupSummary {
  words: number
  categories: number
  sections: number
  date: string | null
}

export interface ParsedBackup {
  input: ImportInput
  /** Only the current file can be restored wholesale; the old one merges. */
  wrapper: ExportWrapper | null
  summary: BackupSummary
}

export function readJson(text: string): unknown | null {
  try {
    return JSON.parse(stripJsonFences(text))
  } catch {
    return null
  }
}

/**
 * Reads a pasted or picked backup. Both the current file and the older one are
 * welcome and both arrive as an `ImportInput`, so merging looks identical.
 */
export function parseBackupFile(
  text: string,
): { ok: true; value: ParsedBackup } | { ok: false; issues: ParseIssue[] } {
  const json = readJson(text)
  if (json === null) {
    return { ok: false, issues: [{ path: 'json', message: 'That is not valid JSON.' }] }
  }

  const current = exportWrapperSchema.safeParse(json)
  if (current.success) {
    const value = current.data
    return {
      ok: true,
      value: {
        input: importInputFromWrapper(value),
        wrapper: value,
        summary: {
          words: countWrapperWords(value),
          categories: value.categories.length,
          sections: value.categories.reduce(
            (total, category) => total + category.sections.length,
            0,
          ),
          date: value.exportedAt || null,
        },
      },
    }
  }

  const older = wortschatzExportSchema.safeParse(json)
  if (older.success) {
    const value = older.data
    return {
      ok: true,
      value: {
        input: importInputFromLegacy(value),
        wrapper: null,
        summary: {
          words: value.words.length,
          categories: value.categories.length,
          sections: value.sections.length,
          date: value.exportedAt ?? null,
        },
      },
    }
  }

  const issues: ParseIssue[] = current.error.issues.slice(0, 4).map((issue) => ({
    path: issue.path.join('.') || 'file',
    message: issue.message,
  }))
  if (issues.length === 0) {
    issues.push({ path: 'file', message: 'That file is not a Wortschatz backup.' })
  }
  return { ok: false, issues }
}

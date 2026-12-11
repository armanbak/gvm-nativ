import { useEffect, useMemo, useState } from 'react'
import { Pressable, TextInput, View } from 'react-native'
import { ArrowLeft, CaretDown, CheckCircle, WarningCircle } from 'phosphor-react-native'
import {
  WORD_TYPE_LABELS,
  entryFileKey,
  exportEntrySchema,
  type CommitResult,
  type ExportEntry,
  type ImportChoice,
  type ImportInput,
  type ImportPlacement,
  type ImportTarget,
} from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { AppText } from '@/components/ui/text'
import { Section as Card } from '@/components/ui/layout'
import { Button, Chip } from '@/components/ui/button'
import { Dialog, Sheet } from '@/components/ui/overlay'
import { Select } from '@/components/ui/field'
import { aiRequest, describeApiError } from '@/lib/api'
import { commitImport, listExistingKeys } from '@/lib/import'
import { EditEntrySheet } from './edit-entry-sheet'
import {
  buildRows,
  entryMetaChips,
  existingCount,
  mainMeaning,
  mergePlacements,
  mergeReviewRows,
  movePlacements,
  pendingCount,
  pendingRows,
  refreshEntry,
  setAllSelected,
  setChoice,
  setChoiceForExisting,
  setSelected,
  toItems,
  withMainMeaning,
  type DuplicateChoice,
  type ExistingKey,
  type ReviewRow,
} from './review-state'

export const DUPLICATE_CHOICES: { value: DuplicateChoice; label: string }[] = [
  { value: 'skip', label: 'Skip' },
  { value: 'keepBoth', label: 'Keep both' },
  { value: 'replace', label: 'Replace existing' },
  { value: 'linkOnly', label: 'Add to section only' },
]

const ROW_CHOICES = DUPLICATE_CHOICES.map((choice) => ({
  value: choice.value as ImportChoice,
  label: choice.label,
}))

function countLine(result: CommitResult): string {
  return [
    `${result.added} added`,
    `${result.replaced} replaced`,
    `${result.skipped} skipped`,
    `${result.linked} linked`,
  ].join(' · ')
}

/**
 * What was parsed, checked against the library, and written in one commit.
 * Rows keep their checkbox, duplicate choice and edits across a retry.
 */
export function ImportReview({
  input,
  target,
  onImported,
  onReset,
  onBack,
}: {
  input: ImportInput
  target?: ImportTarget
  onImported: () => void
  onReset: () => void
  /** Return to the form above without wiping what was typed/fetched. */
  onBack?: () => void
}) {
  const { profile, theme } = useApp()
  const userId = profile?.id
  const [existing, setExisting] = useState<ExistingKey[] | null>(null)
  const [rows, setRows] = useState<ReviewRow[] | null>(null)
  const [placements, setPlacements] = useState<Record<string, ImportPlacement[]>>(
    () => input.placements,
  )
  const [editKey, setEditKey] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<CommitResult | null>(null)

  useEffect(() => {
    if (!userId) return
    let active = true
    void listExistingKeys(userId).then((keys) => {
      if (!active) return
      setExisting(keys)
      setRows((prev) =>
        prev === null ? buildRows(input.entries, keys) : mergeReviewRows(prev, input.entries, keys),
      )
      setPlacements((prev) => mergePlacements(prev, input.placements))
    })
    return () => {
      active = false
    }
  }, [userId, input])

  const chosen = rows ? pendingCount(rows) : 0
  const total = rows?.length ?? 0
  const duplicates = rows ? existingCount(rows) : 0
  const duplicateChoices = useMemo(
    () => (rows ?? []).filter((row) => row.existingId).map((row) => row.choice),
    [rows],
  )
  const bulkChoice =
    duplicateChoices.length > 0 &&
    duplicateChoices.every((choice) => choice === duplicateChoices[0])
      ? duplicateChoices[0]
      : ''
  const editing = rows?.find((row) => row.key === editKey)?.entry ?? null

  async function run(): Promise<void> {
    if (!rows || chosen === 0 || !userId) return
    setError(null)
    const pending = pendingRows(rows)
    const broken = pending.flatMap((row) => {
      const parsed = exportEntrySchema.safeParse(row.entry)
      if (parsed.success) return []
      return [
        `${row.entry.lemma || 'Untitled'}: ${parsed.error.issues[0]?.message ?? 'This entry is invalid.'}`,
      ]
    })
    if (broken.length > 0) {
      setError(
        `Fix ${broken.length === 1 ? 'this word' : 'these words'} before importing: ${broken
          .slice(0, 3)
          .join(' · ')}${broken.length > 3 ? ' · …' : ''}`,
      )
      return
    }
    setBusy(true)
    try {
      const written = await commitImport(userId, toItems(rows, placements), target)
      setResult(written)
      onImported()
    } catch (cause) {
      setError(describeApiError(cause, 'Those words could not be saved.'))
    } finally {
      setBusy(false)
    }
  }

  async function regenerate(row: ReviewRow, task: 'regenerate' | 'verify'): Promise<void> {
    if (!userId) return
    setError(null)
    try {
      const answer = await aiRequest<{ words: import('@wortschatz/shared').AiWord[] }>(userId, {
        task,
        lemma: row.entry.lemma,
        type: row.entry.type,
        ...(task === 'verify' ? { entries: [row.entry] } : {}),
      })
      const first = answer.words[0]
      if (!first) {
        setError('Nothing came back for that word.')
        return
      }
      const next: ExportEntry = {
        ...first,
        ...(row.entry.id ? { id: row.entry.id } : {}),
        isImportant: row.entry.isImportant,
        knownStatus: row.entry.knownStatus,
        notes: row.entry.notes,
      }
      setRows((prev) =>
        prev ? refreshEntry(prev, row.key, next, existing ?? []) : prev,
      )
      setPlacements((prev) =>
        movePlacements(prev, entryFileKey(row.entry), entryFileKey(next)),
      )
    } catch (cause) {
      setError(describeApiError(cause, 'That did not work. Try again.'))
    }
  }

  if (!rows) {
    return (
      <AppText size="sm" muted center style={{ paddingVertical: 24 }}>
        Loading your library…
      </AppText>
    )
  }

  if (result) {
    return (
      <Dialog
        visible
        onClose={onReset}
        title="Import finished"
        description={countLine(result)}
        footer={
          <>
            <Button
              title="Import more"
              variant="primary"
              full
              onPress={() => {
                setResult(null)
                onReset()
              }}
            />
          </>
        }
      >
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginTop: 10 }}>
          <CheckCircle size={18} color={theme.colors.success} style={{ marginTop: 2 }} />
          <AppText size="sm" muted style={{ flex: 1 }}>
            {result.categories > 0 || result.sections > 0
              ? `Created ${result.categories} ${
                  result.categories === 1 ? 'category' : 'categories'
                } and ${result.sections} ${result.sections === 1 ? 'section' : 'sections'}.`
              : 'Everything went to the places you reviewed.'}
          </AppText>
        </View>
      </Dialog>
    )
  }

  return (
    <View style={{ gap: 12 }}>
      {onBack ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back to the form"
          onPress={onBack}
          style={({ pressed }) => ({
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            alignSelf: 'flex-start',
            paddingVertical: 4,
            paddingRight: 12,
            opacity: pressed ? 0.7 : 1,
          })}
        >
          <ArrowLeft size={16} weight="bold" color={theme.colors.textMuted} />
          <AppText size="sm" weight="600" muted>
            Back
          </AppText>
        </Pressable>
      ) : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <AppText size="xs" weight="700" muted style={{ letterSpacing: 0.6, textTransform: 'uppercase' }}>
          {chosen} of {total} {total === 1 ? 'word' : 'words'} will be imported
        </AppText>
        <View style={{ flexDirection: 'row', gap: 4 }}>
          <Button title="All" variant="ghost" small onPress={() => setRows(setAllSelected(rows, true))} />
          <Button title="None" variant="ghost" small onPress={() => setRows(setAllSelected(rows, false))} />
        </View>
      </View>

      {duplicates > 0 ? (
        <Select
          style={{ marginBottom: 0 }}
          label={`For all ${duplicates} ${duplicates === 1 ? 'duplicate' : 'duplicates'}`}
          value={bulkChoice}
          options={[
            ...(bulkChoice === '' ? [{ value: '', label: 'Mixed…' }] : []),
            ...DUPLICATE_CHOICES,
          ]}
          onChange={(value) => {
            if (!value) return
            setRows(setChoiceForExisting(rows, value as DuplicateChoice))
          }}
        />
      ) : null}

      <View style={{ gap: 8 }}>
        {rows.map((row) => {
          const entry = row.entry
          const article = entry.type === 'noun' ? entry.details.article : null
          const metaChips = entryMetaChips(entry)
          return (
            <ReviewRowCard
              key={row.key}
              row={row}
              metaChips={metaChips}
              article={article}
              onSelected={(selected) => setRows(setSelected(rows, row.key, selected))}
              onChoice={(choice) => setRows(setChoice(rows, row.key, choice))}
              onEntry={(next) => {
                setRows(refreshEntry(rows, row.key, next, existing ?? []))
                setPlacements((prev) =>
                  movePlacements(prev, entryFileKey(row.entry), entryFileKey(next)),
                )
              }}
              onEdit={() => setEditKey(row.key)}
              onRegenerate={(task) => void regenerate(row, task)}
            />
          )
        })}
      </View>

      {error ? (
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 6 }}>
          <WarningCircle size={16} color={theme.colors.danger} style={{ marginTop: 2 }} />
          <AppText size="sm" color={theme.colors.danger} style={{ flex: 1 }}>
            {error}
          </AppText>
        </View>
      ) : null}

      <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
        <Button title="Start over" variant="outline" style={{ flex: 1 }} onPress={onReset} />
        <Button
          title={busy ? 'Importing…' : `Import ${chosen} ${chosen === 1 ? 'word' : 'words'}`}
          variant="primary"
          style={{ flex: 1 }}
          loading={busy}
          disabled={chosen === 0}
          onPress={() => void run()}
        />
      </View>

      <Sheet visible={editing !== null} onClose={() => setEditKey(null)} height={94}>
        <EditEntrySheet
          key={editKey ?? 'none'}
          entry={editing}
          onClose={() => setEditKey(null)}
          onSave={(next) => {
            if (!editKey) return
            setRows(refreshEntry(rows, editKey, next, existing ?? []))
            if (editing) {
              setPlacements((prev) =>
                movePlacements(prev, entryFileKey(editing), entryFileKey(next)),
              )
            }
            setEditKey(null)
          }}
        />
      </Sheet>
    </View>
  )
}

function ReviewRowCard({
  row,
  metaChips,
  article,
  onSelected,
  onChoice,
  onEntry,
  onEdit,
  onRegenerate,
}: {
  row: ReviewRow
  metaChips: string[]
  article: string | null
  onSelected: (selected: boolean) => void
  onChoice: (choice: ImportChoice) => void
  onEntry: (entry: ExportEntry) => void
  onEdit: () => void
  onRegenerate: (task: 'regenerate' | 'verify') => void
}) {
  const { theme } = useApp()
  const [expanded, setExpanded] = useState(row.entry.needsReview)
  const entry = row.entry
  const articleColor =
    article === 'der'
      ? theme.colors.der
      : article === 'die'
        ? theme.colors.die
        : article === 'das'
          ? theme.colors.das
          : theme.colors.text

  return (
    <Card style={{ gap: 8, opacity: row.selected ? 1 : 0.6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
        <Pressable
          accessibilityRole="checkbox"
          accessibilityLabel={`Include ${entry.lemma}`}
          accessibilityState={{ checked: row.selected }}
          onPress={() => onSelected(!row.selected)}
          style={{
            width: 22,
            height: 22,
            marginTop: 2,
            borderRadius: 6,
            borderWidth: 1,
            borderColor: row.selected ? theme.colors.accent : theme.colors.borderStrong,
            backgroundColor: row.selected ? theme.colors.accent : theme.colors.surface,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {row.selected ? <CheckCircle size={15} color={theme.colors.onAccent} weight="fill" /> : null}
        </Pressable>

        <View style={{ flex: 1, gap: 7 }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
            {article ? (
              <AppText size="base" weight="600" color={articleColor}>
                {article}
              </AppText>
            ) : null}
            <AppText size="md" weight="700">
              {entry.lemma}
            </AppText>
            <Chip label={WORD_TYPE_LABELS[entry.type]} />
            {entry.needsReview ? <Chip label="Check this one" color={theme.colors.danger} active /> : null}
            {row.existingId ? <Chip label="Already in your library" /> : null}
          </View>

          <TextInput
            accessibilityLabel={`Main meaning for ${entry.lemma}`}
            value={mainMeaning(entry)}
            placeholder="Main Persian meaning"
            placeholderTextColor={theme.colors.textMuted}
            onChangeText={(value) => onEntry(withMainMeaning(entry, value))}
            style={{
              borderWidth: 1,
              borderColor: theme.colors.border,
              borderRadius: theme.radius.control,
              backgroundColor: theme.colors.surface2,
              color: theme.colors.text,
              paddingHorizontal: 10,
              paddingVertical: 10,
              fontSize: 15,
              textAlign: 'right',
            }}
          />

          {row.existingId ? (
            <Select
              label="What should happen to the copy"
              value={row.choice}
              options={ROW_CHOICES}
              onChange={(value) => onChoice(value as ImportChoice)}
              style={{ marginBottom: 0 }}
            />
          ) : null}

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
            <Button
              title="Details"
              variant="ghost"
              small
              icon={
                <CaretDown
                  size={14}
                  color={theme.colors.textMuted}
                  style={{ transform: [{ rotate: expanded ? '180deg' : '0deg' }] }}
                />
              }
              onPress={() => setExpanded((value) => !value)}
            />
            <Button title="Edit all fields" variant="ghost" small onPress={onEdit} />
            <Button
              title="Regenerate"
              variant="ghost"
              small
              onPress={() => onRegenerate('regenerate')}
            />
            <Button
              title="Proof-read"
              variant="ghost"
              small
              onPress={() => onRegenerate('verify')}
            />
          </View>

          {expanded ? (
            <View
              style={{
                borderRadius: theme.radius.control,
                borderWidth: 1,
                borderColor: theme.colors.border,
                backgroundColor: theme.colors.surface2,
                padding: 10,
                gap: 6,
              }}
            >
              {metaChips.length > 0 ? (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5 }}>
                  {metaChips.map((chip) => (
                    <Chip key={chip} label={chip} />
                  ))}
                </View>
              ) : null}
              {entry.meanings.map((meaning, index) => (
                <View key={index} style={{ gap: 1 }}>
                  <AppText size="sm" style={{ lineHeight: 20 }}>
                    <AppText size="sm" weight="600" muted>
                      {index + 1}.{' '}
                    </AppText>
                    <AppText size="sm" weight="600" style={{ writingDirection: 'rtl' }}>
                      {meaning.persian}
                    </AppText>
                    <AppText size="sm" muted>
                      {' '}
                      — {meaning.germanExplanation}
                    </AppText>
                  </AppText>
                  {meaning.preposition ? (
                    <AppText size="xs" muted>
                      {meaning.preposition} +{' '}
                      {meaning.prepositionCase === 'dativ' ? 'Dat.' : 'Akk.'}
                    </AppText>
                  ) : null}
                  {meaning.persianNote ? (
                    <AppText size="xs" muted style={{ writingDirection: 'rtl' }}>
                      {meaning.persianNote}
                    </AppText>
                  ) : null}
                  {(meaning.similarWords ?? []).length > 0 ? (
                    <AppText size="xs" muted>
                      ≠ {(meaning.similarWords ?? []).map((similar) => similar.word).join(', ')}
                    </AppText>
                  ) : null}
                </View>
              ))}
              {entry.needsReview && entry.reviewNote ? (
                <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 6 }}>
                  <WarningCircle size={15} color={theme.colors.warningStrong} style={{ marginTop: 2 }} />
                  <AppText size="sm" color={theme.colors.warningStrong} style={{ flex: 1 }}>
                    {entry.reviewNote}
                  </AppText>
                </View>
              ) : null}
            </View>
          ) : null}
        </View>
      </View>
    </Card>
  )
}

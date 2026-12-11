import { useState } from 'react'
import { ScrollView, View } from 'react-native'
import {
  CEFR_LEVELS,
  KNOWN_STATUS_LABELS,
  KNOWN_STATUSES,
  WORD_TYPE_LABELS,
  WORD_TYPES,
  entryToWord,
  wordToEntry,
  type ExportEntry,
  type Word,
  type WordType,
} from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { AppText } from '@/components/ui/text'
import { Section } from '@/components/ui/layout'
import { Button } from '@/components/ui/button'
import { Input, SegmentedControl, Select, TextArea, Toggle } from '@/components/ui/field'
import { DetailsSection } from '@/features/words/details-fields'
import { MeaningsSection } from '@/features/words/meanings-editor'
import { changeType, validate, type FieldErrors, type WordPatch } from '@/features/words/editor-state'

/**
 * The whole word editor as a bottom sheet, so a row can be fixed without
 * leaving the review list. Mirrors the web's EditEntryDialog.
 */
export function EditEntrySheet({
  entry,
  onClose,
  onSave,
}: {
  entry: ExportEntry | null
  onClose: () => void
  onSave: (entry: ExportEntry) => void
}) {
  const { theme } = useApp()
  const [draft, setDraft] = useState<Word | null>(() => (entry ? entryToWord(entry) : null))
  const [errors, setErrors] = useState<FieldErrors>({})
  const [attempted, setAttempted] = useState(false)
  const [pendingType, setPendingType] = useState<WordType | null>(null)

  const patch = (next: WordPatch) =>
    setDraft((current) => (current ? ({ ...current, ...next } as Word) : null))

  // Switching type rebuilds `details` from defaults; confirm inline (a
  // nested Dialog inside this Sheet would stack two Modals) when grammar
  // fields were entered for the current type.
  function requestTypeChange(next: WordType): void {
    if (!draft || next === draft.type) {
      if (draft) setDraft(changeType(draft, next))
      return
    }
    const entered =
      JSON.stringify(draft.details) !== JSON.stringify(changeType(draft, draft.type).details)
    if (entered) setPendingType(next)
    else setDraft(changeType(draft, next))
  }

  function save(): void {
    if (!draft || !entry) return
    const found = validate(draft)
    setErrors(found)
    setAttempted(true)
    if (Object.keys(found).length > 0) return
    onSave(wordToEntry({ ...draft, ...(entry.id ? { id: entry.id } : {}) }))
    onClose()
  }

  if (!entry) return null

  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: 18, paddingTop: 10, paddingBottom: 12, gap: 10 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <AppText size="lg" weight="700">
          Edit {entry.lemma}
        </AppText>

        {attempted && Object.keys(errors).length > 0 ? (
          <AppText
            size="sm"
            color={theme.colors.danger}
            style={{
              borderWidth: 1,
              borderColor: theme.colors.danger,
              borderRadius: theme.radius.control,
              padding: 10,
            }}
          >
            Some fields still need attention.
          </AppText>
        ) : null}

        {draft ? (
          <>
            <Section title="Identity">
              <View style={{ gap: 12 }}>
                <Input
                  label="Word"
                  value={draft.lemma}
                  maxLength={120}
                  error={attempted ? errors.lemma : undefined}
                  onChangeText={(lemma) => patch({ lemma })}
                  style={{ marginBottom: 0 }}
                />
                <Select
                  label="Type"
                  value={draft.type}
                  options={WORD_TYPES.map((value) => ({
                    value,
                    label: WORD_TYPE_LABELS[value],
                  }))}
                  onChange={(type) => requestTypeChange(type as WordType)}
                  style={{ marginBottom: 0 }}
                />
                {pendingType ? (
                  <View
                    style={{
                      borderWidth: 1,
                      borderColor: theme.colors.danger,
                      backgroundColor: theme.colors.dangerSoft,
                      borderRadius: theme.radius.control,
                      padding: 10,
                      gap: 8,
                    }}
                  >
                    <AppText size="sm">
                      Changing the type discards the grammar details entered so far. Meanings
                      and notes stay.
                    </AppText>
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <Button
                        title="Keep type"
                        small
                        variant="outline"
                        style={{ flex: 1 }}
                        onPress={() => setPendingType(null)}
                      />
                      <Button
                        title="Change anyway"
                        small
                        variant="danger"
                        style={{ flex: 1 }}
                        onPress={() => {
                          setDraft(changeType(draft, pendingType))
                          setPendingType(null)
                        }}
                      />
                    </View>
                  </View>
                ) : null}
                <Select
                  label="CEFR level"
                  value={draft.cefrLevel ?? ''}
                  options={[
                    { value: '', label: 'Not set' },
                    ...CEFR_LEVELS.map((value) => ({ value, label: value })),
                  ]}
                  onChange={(value) =>
                    patch({ cefrLevel: (value || null) as Word['cefrLevel'] })
                  }
                  style={{ marginBottom: 0 }}
                />
                <SegmentedControl
                  options={KNOWN_STATUSES.map((value) => ({
                    value,
                    label: KNOWN_STATUS_LABELS[value],
                  }))}
                  value={draft.knownStatus}
                  scroll={false}
                  onChange={(knownStatus) =>
                    patch({ knownStatus: knownStatus as Word['knownStatus'] })
                  }
                  label="Learning status"
                />
                <Toggle
                  label="Star this word"
                  checked={draft.isImportant}
                  onChange={(isImportant) => patch({ isImportant })}
                />
                <TextArea
                  label="Notes"
                  minHeight={76}
                  maxLength={2000}
                  value={draft.notes ?? ''}
                  error={attempted ? errors.notes : undefined}
                  onChangeText={(notes) => patch({ notes: notes || null })}
                  style={{ marginBottom: 0 }}
                />
              </View>
            </Section>

            <DetailsSection
              word={draft}
              errors={errors}
              attempted={attempted}
              onChange={(details) => patch({ details })}
            />
            <MeaningsSection
              meanings={draft.meanings}
              errors={errors}
              attempted={attempted}
              onChange={(meanings) => patch({ meanings })}
            />
          </>
        ) : null}
      </ScrollView>

      <View
        style={{
          flexDirection: 'row',
          gap: 8,
          paddingHorizontal: 18,
          paddingTop: 10,
          paddingBottom: 18,
          borderTopWidth: 1,
          borderTopColor: theme.colors.border,
        }}
      >
        <Button title="Cancel" variant="outline" style={{ flex: 1 }} onPress={onClose} />
        <Button title="Save" variant="primary" style={{ flex: 1 }} onPress={save} />
      </View>
    </View>
  )
}

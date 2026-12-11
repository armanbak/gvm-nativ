import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react'
import { ActivityIndicator, BackHandler, ScrollView, View } from 'react-native'
import { router } from 'expo-router'
import { Sparkle, Trash } from 'phosphor-react-native'
import {
  CEFR_LEVELS,
  KNOWN_STATUS_LABELS,
  KNOWN_STATUSES,
  WORD_TYPE_LABELS,
  WORD_TYPES,
  type Word,
  type WordType,
} from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { AppText } from '@/components/ui/text'
import { Button, IconButton } from '@/components/ui/button'
import { Input, SegmentedControl, Select, TextArea, Toggle } from '@/components/ui/field'
import { Section } from '@/components/ui/layout'
import { Dialog } from '@/components/ui/overlay'
import { StackPage } from '@/components/ui/stack-page'
import { deleteWord, createWord, getWord, updateWord } from '@/lib/words'
import { cachedScope } from '@/lib/scope'
import { AiWordSheet } from '@/features/ai/ai-word-sheet'
import { DetailsSection } from './details-fields'
import { changeType, isDirty, newDraft, validate, type FieldErrors, type WordPatch } from './editor-state'
import { MeaningsSection } from './meanings-editor'

export function WordEditor({ wordId }: { wordId: string | null }) {
  const { theme, profile } = useApp()
  const isNew = wordId === null
  const [draft, setDraft] = useState<Word | null>(() => newDraft())
  const [saved, setSaved] = useState<Word | null>(null)
  const [loading, setLoading] = useState(!isNew)
  const [errors, setErrors] = useState<FieldErrors>({})
  const [attempted, setAttempted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [confirmLeave, setConfirmLeave] = useState(false)
  const [notFound, setNotFound] = useState(false)
  const [aiOpen, setAiOpen] = useState(false)
  const [pendingType, setPendingType] = useState<WordType | null>(null)
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null)

  useEffect(() => {
    let cancelled = false
    const timer = setTimeout(() => {
      setErrors({})
      setAttempted(false)
      setDraft(newDraft())
      setSaved(null)
      setNotFound(false)
      if (!profile || isNew || !wordId) {
        setLoading(false)
        return
      }
      setLoading(true)
      void getWord(profile.id, wordId)
        .then((word) => {
          if (cancelled) return
          if (!word) {
            // A deleted/unknown id must not present as an editable blank word.
            setNotFound(true)
            return
          }
          const { id: _id, createdAt: _createdAt, updatedAt: _updatedAt, sectionIds: _s, categoryIds: _c, ...value } = word
          setDraft(value)
          setSaved(value)
        })
        .finally(() => {
          if (!cancelled) setLoading(false)
        })
    }, 0)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [profile, isNew, wordId])

  const patch = useCallback((next: WordPatch) => {
    setDraft((current) => (current ? ({ ...current, ...next } as Word) : null))
  }, [])

  // Switching type rebuilds `details` from defaults; when the reader has
  // entered grammar fields for the current type, confirm before discarding.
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

  const navigateBack = useCallback(() => {
    if (router.canGoBack()) router.back()
    else router.replace('/library')
  }, [])

  const dirtyRef = useRef(false)
  // eslint-disable-next-line react-hooks/refs -- latest draft dirtiness for event handlers
  dirtyRef.current =
    !notFound &&
    draft !== null &&
    (saved !== null
      ? isDirty(draft, saved)
      : isNew && JSON.stringify(draft) !== JSON.stringify(newDraft()))

  /** Exit guard: unsaved edits need an explicit discard, from every path. */
  const leave = useCallback(() => {
    if (dirtyRef.current) {
      setConfirmLeave(true)
      return
    }
    navigateBack()
  }, [navigateBack])

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!dirtyRef.current) return false
      setConfirmLeave(true)
      return true
    })
    return () => subscription.remove()
  }, [])

  async function save() {
    if (!draft || !profile || busy) return
    const found = validate(draft)
    setErrors(found)
    setAttempted(true)
    if (Object.keys(found).length > 0) {
      // The banner sits at the top of the form; saving from the bottom
      // otherwise leaves the failure invisible.
      scrollRef.current?.scrollTo({ y: 0, animated: true })
      return
    }
    setBusy(true)
    try {
      if (isNew) {
        const scope = cachedScope(profile.id)
        await createWord(
          profile.id,
          draft,
          scope.scope === 'section' ? [scope.id] : [],
          scope.scope === 'category' ? [scope.id] : [],
        )
      } else if (wordId) {
        await updateWord(profile.id, wordId, draft)
      }
      // A successful save is not a discard: leave without the dirty guard.
      dirtyRef.current = false
      navigateBack()
    } catch {
      setErrors({ word: 'Saving failed. Please try again.' })
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    if (!profile || !wordId || busy) return
    setBusy(true)
    try {
      await deleteWord(profile.id, wordId)
      setConfirmDelete(false)
      dirtyRef.current = false
      navigateBack()
    } catch {
      setErrors({ word: 'Delete failed. Please try again.' })
    } finally {
      setBusy(false)
    }
  }

  if (notFound) {
    return (
      <StackPage title="Edit word" onBackPress={navigateBack}>
        <View style={{ gap: 12, paddingVertical: 24 }}>
          <AppText size="sm" muted>
            This word no longer exists.
          </AppText>
          <Button title="Back" variant="primary" onPress={navigateBack} />
        </View>
      </StackPage>
    )
  }

  if (loading || !draft) {
    return (
      <StackPage title={isNew ? 'Add word' : 'Edit word'} onBackPress={navigateBack}>
        <View style={{ alignItems: 'center', paddingVertical: 40 }}>
          <ActivityIndicator color={theme.colors.accent} />
        </View>
      </StackPage>
    )
  }

  const anyErrors = attempted && Object.keys(errors).length > 0

  return (
    <StackPage
      title={isNew ? 'Add word' : draft.lemma || 'Edit word'}
      onBackPress={leave}
      scrollRef={scrollRef}
      actions={
        !isNew ? (
          <IconButton
            icon={<Trash size={19} color={theme.colors.dangerStrong} />}
            accessibilityLabel="Delete word"
            onPress={() => setConfirmDelete(true)}
          />
        ) : undefined
      }
    >
      <View style={{ gap: 12 }}>
        {anyErrors ? (
          <View
            style={{
              borderRadius: theme.radius.control,
              borderWidth: 1,
              borderColor: theme.colors.danger,
              backgroundColor: theme.colors.dangerSoft,
              padding: 10,
            }}
          >
            <AppText size="sm" color={theme.colors.dangerStrong}>
              Some fields still need attention.
            </AppText>
          </View>
        ) : null}
        {errors.word ? (
          <AppText size="sm" color={theme.colors.dangerStrong}>
            {errors.word}
          </AppText>
        ) : null}

        <Section title="Identity">
          <View style={{ gap: 12 }}>
            <Input
              label="Word"
              value={draft.lemma}
              maxLength={120}
              autoCapitalize="none"
              error={attempted ? errors.lemma : undefined}
              onChangeText={(lemma) => patch({ lemma })}
              style={{ marginBottom: 0 }}
            />
            <Button
              title="Generate this entry with AI"
              variant="outline"
              full
              icon={<Sparkle size={17} weight="bold" color={theme.colors.text} />}
              disabled={draft.lemma.trim().length === 0}
              onPress={() => setAiOpen(true)}
            />
            <Select
              label="Type"
              value={draft.type}
              options={WORD_TYPES.map((value) => ({ value, label: WORD_TYPE_LABELS[value] }))}
              onChange={(type) => requestTypeChange(type as WordType)}
              style={{ marginBottom: 0 }}
            />
            <Select
              label="CEFR level"
              value={draft.cefrLevel ?? ''}
              options={[
                { value: '', label: 'Not set' },
                ...CEFR_LEVELS.map((value) => ({ value, label: value })),
              ]}
              onChange={(value) => patch({ cefrLevel: (value || null) as Word['cefrLevel'] })}
              style={{ marginBottom: 0 }}
            />
            <View style={{ gap: 8 }}>
              <AppText size="base">Learning status</AppText>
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
              />
            </View>
            <Toggle
              label="Star this word"
              checked={draft.isImportant}
              onChange={(isImportant) => patch({ isImportant })}
            />
            <TextArea
              label="Notes"
              value={draft.notes ?? ''}
              maxLength={2000}
              minHeight={80}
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
          onChange={(details) => patch({ details } as WordPatch)}
        />

        <MeaningsSection
          meanings={draft.meanings}
          errors={errors}
          attempted={attempted}
          onChange={(meanings) => patch({ meanings })}
        />

        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Button title="Cancel" variant="outline" onPress={leave} style={{ flex: 1 }} />
          <Button
            title={busy ? 'Saving…' : 'Save'}
            variant="primary"
            loading={busy}
            disabled={busy || (saved !== null && !isDirty(draft, saved))}
            onPress={() => void save()}
            style={{ flex: 1 }}
          />
        </View>
      </View>

      <AiWordSheet
        visible={aiOpen}
        onClose={() => setAiOpen(false)}
        mode="fill"
        task="regenerate"
        initial={draft.lemma}
        initialType={draft.type}
        onFill={(word) => {
          setDraft((current) =>
            current
              ? ({
                  ...word,
                  cefrLevel: current.cefrLevel,
                  isImportant: current.isImportant,
                  knownStatus: current.knownStatus,
                  notes: current.notes,
                } as Word)
              : word,
          )
          setErrors({})
          setAttempted(false)
        }}
      />

      <Dialog
        visible={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title={`Delete ${draft.lemma}?`}
        description="This cannot be undone."
        footer={
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button
              title="Cancel"
              variant="outline"
              onPress={() => setConfirmDelete(false)}
              style={{ flex: 1 }}
            />
            <Button
              title={busy ? 'Deleting…' : 'Delete'}
              variant="danger"
              loading={busy}
              onPress={() => void remove()}
              style={{ flex: 1 }}
            />
          </View>
        }
      />

      <Dialog
        visible={pendingType !== null}
        onClose={() => setPendingType(null)}
        title="Change word type?"
        description="Changing the type discards the grammar details entered so far (plural, verb forms…). Meanings and notes stay."
        footer={
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button
              title="Keep type"
              variant="outline"
              style={{ flex: 1 }}
              onPress={() => setPendingType(null)}
            />
            <Button
              title="Change anyway"
              variant="danger"
              style={{ flex: 1 }}
              onPress={() => {
                if (draft && pendingType) setDraft(changeType(draft, pendingType))
                setPendingType(null)
              }}
            />
          </View>
        }
      />

      <Dialog
        visible={confirmLeave}
        onClose={() => setConfirmLeave(false)}
        title="Discard unsaved changes?"
        description="This word has edits that have not been saved yet."
        footer={
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button
              title="Keep editing"
              variant="outline"
              onPress={() => setConfirmLeave(false)}
              style={{ flex: 1 }}
            />
            <Button
              title="Discard"
              variant="danger"
              onPress={() => {
                setConfirmLeave(false)
                dirtyRef.current = false
                navigateBack()
              }}
              style={{ flex: 1 }}
            />
          </View>
        }
      />
    </StackPage>
  )
}

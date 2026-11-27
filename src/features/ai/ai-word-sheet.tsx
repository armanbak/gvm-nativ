import { useEffect, useMemo, useState } from 'react'
import { ActivityIndicator, Pressable, View } from 'react-native'
import {
  CaretDown,
  CaretRight,
  CheckCircle,
  Sparkle,
  WarningCircle,
  X,
} from 'phosphor-react-native'
import type { AiWord, Category, Section, Word, WordType } from '@wortschatz/shared'
import {
  GEMINI_MODELS,
  WORD_TYPES,
  WORD_TYPE_LABELS,
  aiWordToWord,
  normalizeGermanLemma,
} from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { AppText } from '@/components/ui/text'
import { IconButton, Button } from '@/components/ui/button'
import { Input, Select, TextArea } from '@/components/ui/field'
import { Sheet } from '@/components/ui/overlay'
import { aiRequest, describeApiError } from '@/lib/api'
import { createWord, listLemmas } from '@/lib/words'
import { aiMeanings, displayLemma, MeaningsList } from '@/features/words/word-content'
import { rgba } from '@/theme/tokens'
import { contextMeaningFor } from './context-meaning'

export type AiWordTask =
  | 'generate'
  | 'regenerate'
  | 'derive_noun_from_verb'
  | 'derive_verb_from_noun'
  | 'meaning_for_selection'

interface AiWordSheetProps {
  visible: boolean
  onClose: () => void
  /** `save` writes straight to the library; `fill` hands the answer back. */
  mode: 'save' | 'fill'
  task?: AiWordTask
  initial?: string
  /** German sentences aligned with the requested words, in the same order. */
  contexts?: string[]
  /** Sentence and cue for a subtitle selection lookup. */
  context?: string
  cue?: string
  initialType?: WordType
  sectionIds?: string[]
  categoryIds?: string[]
  categories?: Category[]
  sections?: Section[]
  onFill?: (word: Word) => void
  onSaved?: (count: number) => void
}

function splitWords(text: string): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of text.split(/[\n,;]+/)) {
    const value = raw.trim()
    if (!value) continue
    const key = value.toLocaleLowerCase('de')
    if (seen.has(key)) continue
    seen.add(key)
    out.push(value)
    if (out.length >= 20) break
  }
  return out
}

function AiResult({
  word,
  sentence,
  showPersian,
  onRemove,
}: {
  word: AiWord
  sentence: string
  showPersian: boolean
  onRemove?: () => void
}) {
  const { theme } = useApp()
  const [generalOpen, setGeneralOpen] = useState(true)
  const contextMeaning = contextMeaningFor(word)
  const article = word.type === 'noun' ? word.details.article : null
  const articleColor =
    article === 'der'
      ? theme.colors.der
      : article === 'die'
        ? theme.colors.die
        : article === 'das'
          ? theme.colors.das
          : theme.colors.text

  return (
    <View
      style={{
        borderRadius: theme.radius.card,
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface,
        padding: 12,
        gap: 8,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
        {article ? (
          <AppText size="lg" weight="700" color={articleColor}>
            {article}
          </AppText>
        ) : null}
        <AppText size="lg" weight="700" style={{ flex: 1, minWidth: 0 }}>
          {displayLemma(word.lemma, word.type)}
        </AppText>
        {onRemove ? (
          <IconButton
            icon={<X size={17} color={theme.colors.textMuted} />}
            accessibilityLabel={`Remove ${word.lemma}`}
            size={32}
            onPress={onRemove}
          />
        ) : null}
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
        <View
          style={{
            paddingHorizontal: 8,
            paddingVertical: 2,
            borderRadius: 999,
            backgroundColor: theme.colors.surface2,
          }}
        >
          <AppText size="xs" weight="600" muted>
            {WORD_TYPE_LABELS[word.type]}
          </AppText>
        </View>
        {word.cefrLevel ? (
          <AppText size="xs" weight="700" muted style={{ letterSpacing: 0.5 }}>
            {word.cefrLevel}
          </AppText>
        ) : null}
        {word.needsReview ? (
          <CheckCircle size={15} color={theme.colors.warningStrong} weight="bold" />
        ) : null}
      </View>

      {contextMeaning ? (
        <View
          style={{
            borderRadius: theme.radius.control,
            borderWidth: 1,
            borderColor: rgba(theme.colors.accent, 0.35),
            backgroundColor: theme.colors.accentSoft,
            paddingHorizontal: 10,
            paddingVertical: 8,
            gap: 4,
          }}
        >
          <AppText size="xs" weight="700" muted style={{ letterSpacing: 0.7, textTransform: 'uppercase' }}>
            In this sentence
          </AppText>
          {sentence ? (
            <AppText size="sm" muted style={{ fontStyle: 'italic' }}>
              “{sentence}”
            </AppText>
          ) : null}
          <AppText
            size="base"
            weight="600"
            style={{ writingDirection: 'rtl', textAlign: 'right' }}
          >
            {contextMeaning}
          </AppText>
          {word.contextNote ? (
            <AppText
              size="sm"
              muted
              style={{ writingDirection: 'rtl', textAlign: 'right' }}
            >
              {word.contextNote}
            </AppText>
          ) : null}
        </View>
      ) : null}

      <View>
        {contextMeaning ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${generalOpen ? 'Hide' : 'Show'} general meanings of ${word.lemma}`}
            onPress={() => setGeneralOpen((open) => !open)}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 4 }}
          >
            {generalOpen ? (
              <CaretDown size={14} color={theme.colors.textMuted} />
            ) : (
              <CaretRight size={14} color={theme.colors.textMuted} />
            )}
            <AppText size="xs" weight="700" muted style={{ letterSpacing: 0.7, textTransform: 'uppercase' }}>
              General meanings
            </AppText>
          </Pressable>
        ) : null}
        {!contextMeaning || generalOpen ? (
          <MeaningsList meanings={aiMeanings(word)} showPersian={showPersian} />
        ) : null}
      </View>

      {word.needsReview && word.reviewNote ? (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'flex-start',
            gap: 7,
            borderRadius: theme.radius.control,
            backgroundColor: theme.colors.warningSoft,
            paddingHorizontal: 9,
            paddingVertical: 7,
          }}
        >
          <WarningCircle size={15} color={theme.colors.warningStrong} style={{ marginTop: 2 }} />
          <AppText size="sm" color={theme.colors.warningStrong} style={{ flex: 1 }}>
            {word.reviewNote}
          </AppText>
        </View>
      ) : null}
    </View>
  )
}

/** One AI surface for creating, regenerating and deriving a word entry. */
export function AiWordSheet({
  visible,
  onClose,
  mode,
  task = 'generate',
  initial = '',
  contexts = [],
  context,
  cue,
  initialType = 'noun',
  sectionIds = [],
  categoryIds = [],
  onFill,
  onSaved,
}: AiWordSheetProps) {
  const { theme, profile, settings } = useApp()
  const [text, setText] = useState(initial)
  const [type, setType] = useState<WordType>(initialType)
  const [model, setModel] = useState(settings.defaultModel)
  const [busy, setBusy] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [results, setResults] = useState<AiWord[]>([])
  const [skipped, setSkipped] = useState<string[]>([])

  useEffect(() => {
    if (!visible) return
    const timer = setTimeout(() => {
      setText(initial)
      setType(initialType)
      setModel(settings.defaultModel)
      setResults([])
      setError(null)
      setSkipped([])
    }, 0)
    return () => clearTimeout(timer)
  }, [visible, initial, initialType, settings.defaultModel])

  const words = useMemo(
    () => (task === 'generate' ? splitWords(text) : []),
    [task, text],
  )
  const canRun = task === 'generate' ? words.length > 0 : text.trim().length > 0

  async function run() {
    if (!profile || !canRun || busy) return
    setBusy(true)
    setError(null)
    setSkipped([])
    try {
      const body: Record<string, unknown> = {
        task,
        model,
      }
      if (task === 'generate') {
        body.words = words
        if (contexts.length === words.length) body.contexts = contexts
      } else if (task === 'meaning_for_selection') {
        body.selection = text.trim()
        if (context) body.context = context
        if (cue) body.cue = cue
      } else {
        body.lemma = text.trim()
        body.type = type
      }
      const answer = await aiRequest<{ words: AiWord[] }>(profile.id, body)
      setResults(answer.words ?? [])
      if (!answer.words?.length) {
        setError('Nothing came back for that. Check the spelling and try again.')
      }
    } catch (cause) {
      setError(describeApiError(cause, 'Something went wrong while talking to Gemini.'))
    } finally {
      setBusy(false)
    }
  }

  async function save() {
    if (!profile || !results.length || saving) return
    setSaving(true)
    setError(null)
    try {
      const existing = new Set((await listLemmas(profile.id)).map(normalizeGermanLemma))
      const duplicates: string[] = []
      let saved = 0
      for (const answer of results) {
        const key = normalizeGermanLemma(answer.lemma)
        if (existing.has(key)) {
          duplicates.push(answer.lemma)
          continue
        }
        try {
          await createWord(profile.id, aiWordToWord(answer), sectionIds, categoryIds)
          existing.add(key)
          saved++
        } catch {
          duplicates.push(`${answer.lemma} (invalid)`)
        }
      }
      setSkipped(duplicates)
      if (saved > 0) onSaved?.(saved)
      if (saved > 0 && duplicates.length === 0) onClose()
      else if (saved === 0) {
        setError(
          duplicates.length
            ? 'Every entry was already in your library or failed validation.'
            : 'Nothing could be saved.',
        )
      }
    } catch (cause) {
      setError(describeApiError(cause, 'Saving failed. Please try again.'))
    } finally {
      setSaving(false)
    }
  }

  function removeResult(index: number) {
    setResults((current) => current.filter((_, i) => i !== index))
  }

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={
        task === 'meaning_for_selection'
          ? 'Save this word'
          : mode === 'save'
            ? 'Add with AI'
            : 'Generate with AI'
      }
      height={92}
      footer={
        results.length ? (
          <View style={{ gap: 8 }}>
            {skipped.length ? (
              <AppText size="sm" muted>
                Skipped: {skipped.join(', ')}
              </AppText>
            ) : null}
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Button
                title="Cancel"
                variant="outline"
                onPress={onClose}
                style={{ flex: 1 }}
              />
              {mode === 'save' ? (
                <Button
                  title={
                    saving
                      ? 'Saving…'
                      : `Save ${results.length} ${results.length === 1 ? 'word' : 'words'}`
                  }
                  variant="primary"
                  loading={saving}
                  onPress={() => void save()}
                  style={{ flex: 1 }}
                />
              ) : (
                <Button
                  title="Use first entry"
                  variant="primary"
                  onPress={() => {
                    const first = results[0]
                    if (first) {
                      onFill?.(aiWordToWord(first))
                      onClose()
                    }
                  }}
                  style={{ flex: 1 }}
                />
              )}
            </View>
          </View>
        ) : undefined
      }
    >
      <View style={{ gap: 12 }}>
        {task === 'meaning_for_selection' && context ? (
          <View
            style={{
              borderRadius: theme.radius.control,
              borderWidth: 1,
              borderColor: theme.colors.border,
              backgroundColor: theme.colors.surface2,
              padding: 10,
            }}
          >
            <AppText size="xs" weight="600" muted style={{ marginBottom: 3 }}>
              IN CONTEXT
            </AppText>
            <AppText size="sm" content>
              {context}
            </AppText>
          </View>
        ) : null}
        {task === 'generate' ? (
          <TextArea
            label="German words or phrases"
            value={text}
            onChangeText={setText}
            placeholder={'Bahnhof\nübermorgen, sich beeilen'}
            autoCapitalize="none"
            minHeight={96}
          />
        ) : (
          <Input
            label={task === 'meaning_for_selection' ? 'Selected text' : 'Word'}
            value={text}
            onChangeText={setText}
            placeholder={task === 'meaning_for_selection' ? 'Selected text' : 'Word'}
            autoCapitalize="none"
          />
        )}
        {task !== 'generate' && task !== 'meaning_for_selection' ? (
          <Select
            label="Type"
            value={type}
            options={WORD_TYPES.map((value) => ({ value, label: WORD_TYPE_LABELS[value] }))}
            onChange={(value) => setType(value as WordType)}
          />
        ) : null}
        <Select
          label="Model"
          value={model}
          options={GEMINI_MODELS.map((entry) => ({ value: entry.id, label: entry.label }))}
          onChange={setModel}
        />

        <Button
          title={
            busy
              ? 'Asking the server…'
              : task === 'meaning_for_selection'
                ? 'Look up word'
                : 'Generate'
          }
          variant="primary"
          icon={busy ? <ActivityIndicator size="small" color={theme.colors.onAccent} /> : <Sparkle size={17} weight="bold" color={theme.colors.onAccent} />}
          disabled={!canRun || busy}
          onPress={() => void run()}
          full
        />

        {error ? (
          <View style={{ flexDirection: 'row', gap: 7, alignItems: 'flex-start' }}>
            <WarningCircle size={17} color={theme.colors.dangerStrong} style={{ marginTop: 3 }} />
            <AppText size="sm" color={theme.colors.dangerStrong} style={{ flex: 1 }}>
              {error}
            </AppText>
          </View>
        ) : null}

        {results.length > 0 ? (
          <View style={{ gap: 10, marginTop: 2 }}>
            {results.map((word, index) => (
              <AiResult
                key={`${word.lemma}-${index}`}
                word={word}
                sentence={
                  task === 'meaning_for_selection' ? (context ?? '') : (contexts[index] ?? '')
                }
                showPersian
                onRemove={() => removeResult(index)}
              />
            ))}
          </View>
        ) : null}
      </View>
    </Sheet>
  )
}

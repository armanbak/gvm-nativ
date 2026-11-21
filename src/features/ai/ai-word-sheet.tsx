import { useEffect, useMemo, useState } from 'react'
import { ActivityIndicator, Pressable, ScrollView, View } from 'react-native'
import { Sparkle, Trash, WarningCircle } from 'phosphor-react-native'
import type { AiWord, Category, Section, Word, WordType } from '@wortschatz/shared'
import {
  WORD_TYPES,
  WORD_TYPE_LABELS,
  aiWordToWord,
  normalizeGermanLemma,
} from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { AppText } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Input, Select } from '@/components/ui/field'
import { Sheet } from '@/components/ui/overlay'
import { aiRequest, describeApiError } from '@/lib/api'
import { createWord, listLemmas } from '@/lib/words'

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

function AiPreview({ word }: { word: AiWord }) {
  const { theme } = useApp()
  const main = word.meanings.find((meaning) => meaning.isMain) ?? word.meanings[0]
  return (
    <View
      style={{
        borderRadius: theme.radius.control,
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface2,
        padding: 10,
        gap: 3,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <AppText size="md" weight="600" style={{ flex: 1 }}>
          {word.lemma}
        </AppText>
        <AppText size="xs" weight="600" muted>
          {WORD_TYPE_LABELS[word.type]}
          {word.cefrLevel ? ` · ${word.cefrLevel}` : ''}
        </AppText>
      </View>
      <AppText size="sm" muted numberOfLines={2}>
        {main?.germanExplanation}
      </AppText>
      {main?.persian ? (
        <AppText size="sm" style={{ writingDirection: 'rtl', textAlign: 'right' }}>
          {main.persian}
        </AppText>
      ) : null}
      {word.needsReview ? (
        <View style={{ flexDirection: 'row', gap: 5, alignItems: 'flex-start' }}>
          <WarningCircle size={14} color={theme.colors.warningStrong} style={{ marginTop: 3 }} />
          <AppText size="xs" color={theme.colors.warningStrong} style={{ flex: 1 }}>
            {word.reviewNote ?? 'The model flagged this entry for review.'}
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
      setResults([])
      setError(null)
      setSkipped([])
    }, 0)
    return () => clearTimeout(timer)
  }, [visible, initial, initialType])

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
        model: settings.defaultModel,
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
      description={
        task === 'meaning_for_selection'
          ? 'The sentence around the word is sent with it, so the entry matches how it is used here.'
          : mode === 'save'
            ? 'Type words separated by commas or new lines. The server fills every entry.'
            : 'The answer fills the editor; nothing is saved until you press Save.'
      }
      height={88}
      footer={
        results.length ? (
          <View style={{ gap: 8 }}>
            {skipped.length ? (
              <AppText size="sm" muted>
                Skipped: {skipped.join(', ')}
              </AppText>
            ) : null}
            {mode === 'save' ? (
              <Button
                title={saving ? 'Saving…' : `Save ${results.length} ${results.length === 1 ? 'word' : 'words'}`}
                variant="primary"
                full
                loading={saving}
                onPress={() => void save()}
              />
            ) : (
              <Button
                title="Use the first entry"
                variant="primary"
                full
                onPress={() => {
                  const first = results[0]
                  if (first) {
                    onFill?.(aiWordToWord(first))
                    onClose()
                  }
                }}
              />
            )}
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
          <Input
            label="Words"
            value={text}
            onChangeText={setText}
            placeholder="Bahnhof, erledigen, aufgeben"
            autoCapitalize="none"
            multiline
            numberOfLines={3}
          />
        ) : (
          <Input
            label="Word"
            value={text}
            onChangeText={setText}
            placeholder="Word"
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
          <View style={{ gap: 8 }}>
            <AppText size="xs" weight="700" muted style={{ letterSpacing: 0.7, textTransform: 'uppercase' }}>
              Results
            </AppText>
            <ScrollView style={{ maxHeight: 320 }} contentContainerStyle={{ gap: 8 }}>
              {results.map((word, index) => (
                <View key={`${word.lemma}-${index}`} style={{ flexDirection: 'row', gap: 6 }}>
                  <View style={{ flex: 1 }}>
                    <AiPreview word={word} />
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${word.lemma}`}
                    onPress={() => removeResult(index)}
                    style={{ paddingTop: 12 }}
                  >
                    <Trash size={17} color={theme.colors.textMuted} />
                  </Pressable>
                </View>
              ))}
            </ScrollView>
          </View>
        ) : null}
      </View>
    </Sheet>
  )
}

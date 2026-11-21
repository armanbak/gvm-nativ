import { useMemo, useState } from 'react'
import { ActivityIndicator, Image, View } from 'react-native'
import * as ImagePicker from 'expo-image-picker'
import { ArrowsClockwise, Camera, X } from 'phosphor-react-native'
import {
  EXTRACT_MARKING_LABELS,
  EXTRACT_MARKINGS,
  GEMINI_MODELS,
  entriesFromAiWords,
  entryKey,
  normalizeExtractedWord,
  normalizeGermanLemma,
  parseWordList,
  type AiExtractItem,
  type AiWord,
  type ExportEntry,
  type ExtractMarking,
} from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { AppText } from '@/components/ui/text'
import { Section as Card } from '@/components/ui/layout'
import { Button } from '@/components/ui/button'
import { Select, TextArea } from '@/components/ui/field'
import { aiRequest, describeApiError } from '@/lib/api'
import { preparePhoto } from '@/features/review/photo'
import { ImportReview } from './import-review'
import { CopyPromptButton } from './ai-json-panel'
import { TargetSectionSelect, useTargetSection } from './target-section-select'
import {
  invalidRetryWords,
  runBatches,
  type BatchFailure,
  type InvalidReport,
} from './batch-fetch'

const MAX_WORDS = 200
const MODEL_OPTIONS = GEMINI_MODELS.map((model) => ({ value: model.id, label: model.label }))
const MARKING_OPTIONS = EXTRACT_MARKINGS.map((value) => ({
  value,
  label: EXTRACT_MARKING_LABELS[value],
}))

function clampBatchSize(value: unknown): number {
  const size = typeof value === 'number' ? Math.round(value) : Number.NaN
  if (!Number.isFinite(size)) return 5
  return Math.min(5, Math.max(1, size))
}

function countTyped(text: string): number {
  return text
    .split(/[\n,;]+/)
    .map((word) => word.trim())
    .filter(Boolean).length
}

/** A plain list of German words, filled in small batches by Gemini. */
export function WordListPanel() {
  const { profile, settings, theme } = useApp()
  const userId = profile?.id
  const batchSizeSetting = clampBatchSize(settings.aiBatchSize)
  const [model, setModel] = useState(settings.defaultModel)
  const { targetSectionId, setTargetSectionId, target, categories, sections } = useTargetSection()
  const [text, setText] = useState('')
  const [photoWords, setPhotoWords] = useState<AiExtractItem[]>([])
  const [photoBusy, setPhotoBusy] = useState(false)
  const [readingPhoto, setReadingPhoto] = useState(false)
  const [photo, setPhoto] = useState<string | null>(null)
  const [photoUri, setPhotoUri] = useState<string | null>(null)
  const [marking, setMarking] = useState<ExtractMarking>('all')
  const [photoError, setPhotoError] = useState<string | null>(null)
  const [photoNotice, setPhotoNotice] = useState<string | null>(null)
  const [entries, setEntries] = useState<ExportEntry[] | null>(null)
  const [failed, setFailed] = useState<string[]>([])
  const [failures, setFailures] = useState<BatchFailure[]>([])
  const [invalid, setInvalid] = useState<InvalidReport[]>([])
  const [notices, setNotices] = useState<string[]>([])
  const [progress, setProgress] = useState<{ done: number; total: number; wait: number | null } | null>(
    null,
  )
  const [error, setError] = useState<string | null>(null)
  const [runId, setRunId] = useState(0)

  const typedWords = useMemo(() => parseWordList(text), [text])
  const words = useMemo(() => {
    const seen = new Set(typedWords.map((word) => normalizeGermanLemma(word)))
    const merged = [...typedWords]
    for (const item of photoWords) {
      const key = normalizeGermanLemma(item.word)
      if (!key || seen.has(key)) continue
      seen.add(key)
      merged.push(item.word)
    }
    return merged
  }, [typedWords, photoWords])
  const duplicates = Math.max(0, countTyped(text) - typedWords.length)
  const overLimit = words.length > MAX_WORDS

  function contextFor(word: string): string {
    const key = normalizeGermanLemma(word)
    const match = photoWords.find((item) => normalizeGermanLemma(item.word) === key)
    return match?.context?.trim() ?? ''
  }

  async function pickPhoto(): Promise<void> {
    if (!userId) return
    setPhotoError(null)
    setPhotoNotice(null)
    setPhotoBusy(true)
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 1,
        allowsMultipleSelection: false,
      })
      if (result.canceled) return
      const asset = result.assets[0]
      if (!asset) return
      const prepared = await preparePhoto(asset.uri)
      setPhoto(prepared.data)
      setPhotoUri(prepared.uri)
    } catch {
      setPhotoError('The photo could not be read. Try taking it again.')
    } finally {
      setPhotoBusy(false)
    }
  }

  function clearPhoto(): void {
    setPhoto(null)
    setPhotoUri(null)
    setPhotoError(null)
    setPhotoNotice(null)
  }

  async function readPhoto(): Promise<void> {
    if (!photo || !userId || readingPhoto) return
    setPhotoError(null)
    setPhotoNotice(null)
    setReadingPhoto(true)
    try {
      const answer = await aiRequest<{ extraction: { words: AiExtractItem[] } }>(userId, {
        task: 'extract_words',
        image: { mimeType: 'image/jpeg', data: photo },
        marking,
        model,
      })
      const existing = new Set(words.map((word) => normalizeGermanLemma(word)))
      const additions: AiExtractItem[] = []
      for (const raw of answer.extraction.words) {
        const item = normalizeExtractedWord(raw)
        const key = normalizeGermanLemma(item.word)
        if (existing.has(key)) continue
        if (additions.some((entry) => normalizeGermanLemma(entry.word) === key)) continue
        existing.add(key)
        additions.push(item)
      }
      if (additions.length === 0) {
        setPhotoNotice(
          answer.extraction.words.length === 0
            ? 'No marked words were found. Try another marking or a sharper photo.'
            : 'Those words are already in the list.',
        )
        return
      }
      setPhotoWords((previous) => [...previous, ...additions])
      setPhotoNotice(
        `Added ${additions.length} ${additions.length === 1 ? 'word' : 'words'} from the photo.`,
      )
    } catch (cause) {
      setPhotoError(
        describeApiError(cause, 'The words could not be read. Try again or choose another marking.'),
      )
    } finally {
      setReadingPhoto(false)
    }
  }

  async function runInBatches(queue: string[], batchSize: number = batchSizeSetting) {
    if (!userId) {
      return {
        entries: [] as ExportEntry[],
        missed: queue,
        failures: [] as BatchFailure[],
        invalid: [] as InvalidReport[],
        notices: [] as string[],
        firstError: null as unknown,
      }
    }
    const hasContexts = queue.some((word) => contextFor(word).trim().length > 0)
    const outcome = await runBatches({
      queue,
      batchSize,
      model,
      send: (request) =>
        aiRequest<{ words: AiWord[]; invalid?: []; slot?: never }>(userId, request),
      makeRequest: hasContexts
        ? (batch, index, batchCount, keyOffset, requestModel) => ({
            task: 'generate',
            model: requestModel,
            words: batch,
            contexts: batch.map((word) => contextFor(word)),
            batchIndex: index,
            batchCount,
            keyOffset,
          })
        : undefined,
      onProgress: (done, total, waitSeconds) => setProgress({ done, total, wait: waitSeconds }),
    })
    setProgress(null)
    return {
      entries: entriesFromAiWords(outcome.found),
      missed: outcome.missed,
      failures: outcome.failures,
      invalid: outcome.invalid,
      notices: outcome.notices,
      firstError: outcome.failures[0]?.error ?? null,
    }
  }

  async function run(queue: string[], opts?: { append?: boolean; batchSize?: number }): Promise<void> {
    if (queue.length === 0) return
    const append = opts?.append === true
    setError(null)
    if (!append) {
      setEntries(null)
      setFailed([])
      setRunId((id) => id + 1)
    }
    const result = await runInBatches(queue, opts?.batchSize ?? batchSizeSetting)
    setFailures(result.failures)
    setInvalid(result.invalid)
    setNotices(result.notices)
    setEntries((prev) => {
      if (!append) return result.entries
      const seen = new Set((prev ?? []).map((entry) => entryKey(entry)))
      const fresh = result.entries.filter((entry) => {
        const key = entryKey(entry)
        if (seen.has(key)) return false
        seen.add(key)
        return true
      })
      return [...(prev ?? []), ...fresh]
    })
    setFailed(result.missed)
    if (result.entries.length === 0) {
      setError(
        result.firstError
          ? describeApiError(
              result.firstError,
              'Nothing came back for that list. Check the spelling and try again.',
            )
          : 'Nothing came back for that list. Check the spelling and try again.',
      )
    } else if (result.missed.length > 0 && result.firstError) {
      setError(describeApiError(result.firstError, 'Some words did not come back.'))
    }
  }

  function reset(): void {
    setText('')
    setPhotoWords([])
    clearPhoto()
    setEntries(null)
    setFailed([])
    setFailures([])
    setInvalid([])
    setNotices([])
    setError(null)
  }

  return (
    <View style={{ gap: 12 }}>
      <TextArea
        label="German words"
        value={text}
        minHeight={140}
        placeholder={'Bahnhof\nübermorgen, sich beeilen'}
        onChangeText={setText}
      />
      {photoWords.length > 0 ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {photoWords.map((item) => (
            <View
              key={normalizeGermanLemma(item.word)}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 2,
                borderWidth: 1,
                borderColor: theme.colors.border,
                borderRadius: 999,
                backgroundColor: theme.colors.surface2,
                paddingLeft: 10,
                paddingRight: 2,
                paddingVertical: 2,
                maxWidth: '100%',
              }}
            >
              <AppText size="xs" numberOfLines={1} style={{ maxWidth: 220 }}>
                {item.word}
              </AppText>
              <Button
                variant="ghost"
                small
                accessibilityLabel={`Remove ${item.word} from the word list`}
                icon={<X size={12} color={theme.colors.textMuted} weight="bold" />}
                onPress={() =>
                  setPhotoWords((previous) =>
                    previous.filter(
                      (entry) =>
                        normalizeGermanLemma(entry.word) !== normalizeGermanLemma(item.word),
                    ),
                  )
                }
              />
            </View>
          ))}
        </View>
      ) : null}
      <AppText size="xs" weight="600" muted style={{ letterSpacing: 0.4 }}>
        {words.length === 0
          ? 'One word per line, or separated by commas.'
          : overLimit
            ? `That is ${words.length} words — the most in one go is ${MAX_WORDS}.`
            : `${words.length} ${words.length === 1 ? 'word' : 'words'} to look up` +
              (duplicates > 0
                ? `, ${duplicates} ${duplicates === 1 ? 'duplicate' : 'duplicates'} removed`
                : '')}
      </AppText>

      <Select label="Model" value={model} options={MODEL_OPTIONS} onChange={setModel} />

      <Card style={{ gap: 10 }}>
        <AppText size="base" weight="700">
          Or read the words from a photo
        </AppText>
        <AppText size="sm" muted>
          Photograph a marked German text. Only the words under your marks are added to the list
          above, together with their sentence.
        </AppText>
        {photoUri ? (
          <View style={{ gap: 8 }}>
            <Image
              source={{ uri: photoUri }}
              accessibilityLabel="Marked text photo"
              resizeMode="contain"
              style={{
                width: '100%',
                height: 200,
                borderRadius: theme.radius.control,
                backgroundColor: theme.colors.surface2,
              }}
            />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              <Button
                title="Choose another"
                variant="outline"
                small
                disabled={readingPhoto}
                onPress={() => void pickPhoto()}
              />
              <Button
                title="Remove"
                variant="ghost"
                small
                disabled={readingPhoto}
                onPress={clearPhoto}
              />
            </View>
          </View>
        ) : (
          <Button
            title={photoBusy ? 'Preparing the photo…' : 'Choose a photo'}
            variant="outline"
            full
            loading={photoBusy}
            onPress={() => void pickPhoto()}
          />
        )}
        <Select
          label="Which mark?"
          value={marking}
          options={MARKING_OPTIONS}
          onChange={(value) => setMarking(value as ExtractMarking)}
        />
        <Button
          title={readingPhoto ? 'Reading the photo…' : 'Read words from photo'}
          variant="outline"
          full
          loading={readingPhoto}
          disabled={!photo}
          icon={<Camera size={16} color={theme.colors.text} weight="bold" />}
          onPress={() => void readPhoto()}
        />
        {photoError ? (
          <AppText size="sm" color={theme.colors.danger}>
            {photoError}
          </AppText>
        ) : null}
        {photoNotice ? (
          <AppText size="sm" muted>
            {photoNotice}
          </AppText>
        ) : null}
      </Card>

      <TargetSectionSelect
        value={targetSectionId}
        onChange={setTargetSectionId}
        categories={categories}
        sections={sections}
      />

      <Card style={{ gap: 8 }}>
        <AppText size="xs" weight="700" muted style={{ letterSpacing: 0.6, textTransform: 'uppercase' }}>
          Prefer another model?
        </AppText>
        <CopyPromptButton />
      </Card>

      <Button
        title={progress ? 'Thinking…' : 'Fill them in with AI'}
        variant="outline"
        full
        disabled={words.length === 0 || overLimit || progress !== null}
        loading={progress !== null}
        onPress={() => void run(words)}
      />

      {progress ? (
        <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <ActivityIndicator color={theme.colors.accent} />
          <View style={{ flex: 1 }}>
            <AppText size="sm" weight="600">
              Batch {Math.min(progress.done + 1, progress.total)} of {progress.total}
            </AppText>
            <AppText size="xs" muted>
              {progress.wait !== null
                ? `Rate limited by the AI — waiting ${progress.wait}s before retrying.`
                : 'Small batches keep every answer complete.'}
            </AppText>
          </View>
        </Card>
      ) : null}

      {error ? (
        <AppText size="sm" color={theme.colors.danger}>
          {error}
        </AppText>
      ) : null}

      {failed.length > 0 && progress === null ? (
        <Card style={{ gap: 8 }}>
          <AppText size="sm">
            {failed.length} {failed.length === 1 ? 'word' : 'words'} did not come back.
          </AppText>
          <Button
            title="Retry failed words"
            variant="soft"
            small
            icon={<ArrowsClockwise size={15} color={theme.colors.accentStrong} />}
            onPress={() => void run(failed, { append: true })}
          />
        </Card>
      ) : null}

      {invalid.length > 0 && progress === null ? (
        <Card style={{ gap: 8 }}>
          <AppText size="sm">
            {invalid.length} {invalid.length === 1 ? 'entry' : 'entries'} failed validation.
          </AppText>
          <AppText size="xs" muted>
            Tricky words do better alone — each is resent on its own.
          </AppText>
          <Button
            title="Retry invalid one by one"
            variant="soft"
            small
            icon={<ArrowsClockwise size={15} color={theme.colors.accentStrong} />}
            onPress={() => void run(invalidRetryWords(invalid), { append: true, batchSize: 1 })}
          />
        </Card>
      ) : null}

      {progress === null && failures.length > 0 ? (
        <Card style={{ gap: 4 }}>
          <AppText size="xs" weight="700" muted style={{ letterSpacing: 0.6, textTransform: 'uppercase' }}>
            What did not come back
          </AppText>
          {failures.slice(0, 6).map((failure) => (
            <AppText key={`${failure.batchIndex}-${failure.words.join('-')}`} size="xs" muted>
              Batch {failure.batchIndex + 1}: {failure.words.join(', ')}
              {failure.error
                ? ` — ${describeApiError(failure.error, 'The request failed.')}`
                : ' — the model returned no words.'}
            </AppText>
          ))}
          {notices.map((notice) => (
            <AppText key={notice} size="xs" muted>
              {notice}
            </AppText>
          ))}
        </Card>
      ) : null}

      {entries && entries.length > 0 ? (
        <ImportReview
          key={runId}
          input={{ entries, placements: {} }}
          target={target}
          onImported={() => {
            setText('')
            setPhotoWords([])
          }}
          onReset={reset}
        />
      ) : null}
    </View>
  )
}


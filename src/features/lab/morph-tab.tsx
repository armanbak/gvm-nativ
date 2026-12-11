import { useEffect, useState } from 'react'
import { ActivityIndicator, View } from 'react-native'
import { ArrowCounterClockwise, Flask, Sparkle } from 'phosphor-react-native'
import { GEMINI_MODELS, aiWordToWord, type AiWord } from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { AppText } from '@/components/ui/text'
import { Section as Card } from '@/components/ui/layout'
import { Button, Chip } from '@/components/ui/button'
import { Input, SegmentedControl, Select } from '@/components/ui/field'
import { aiRequest, describeApiError } from '@/lib/api'
import { createWord } from '@/lib/words'
import { LabResultCard } from './lab-result-card'
import { TransformStage } from './transform-stage'
import {
  DIRECTION_LABEL,
  cleanLemma,
  detectDirection,
  taskForDirection,
  type LabDirection,
  type LabHistoryEntry,
  type LabMode,
} from './lab-utils'

const MODEL_OPTIONS = GEMINI_MODELS.map((model) => ({ value: model.id, label: model.label }))
const TRY_THESE = ['laufen', 'Antwort', 'schön', 'Besprechung']
const DIRECTIONS = [
  { value: 'auto', label: 'Auto' },
  { value: 'verb-to-noun', label: 'Verb → Noun' },
  { value: 'noun-to-verb', label: 'Noun → Verb' },
]

type Status = 'idle' | 'loading' | 'ready' | 'empty' | 'error'

/** Verb ⇄ Noun: derive the everyday counterpart and save it in one go. */
export function MorphTab({
  userId,
  showPersian,
  defaultModel,
  initialSource,
  onSaved,
}: {
  userId: string
  showPersian: boolean
  defaultModel: string
  initialSource?: string | null
  onSaved: (entry: LabHistoryEntry) => void
}) {
  const { theme } = useApp()
  const [input, setInput] = useState(initialSource ?? '')
  const [mode, setMode] = useState<LabMode>('auto')
  const [model, setModel] = useState(defaultModel)
  const [status, setStatus] = useState<Status>('idle')
  const [results, setResults] = useState<AiWord[]>([])
  const [resolved, setResolved] = useState<{ source: string; direction: LabDirection } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [fieldError, setFieldError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  const busy = status === 'loading'

  async function transform(lemmaOverride?: string) {
    if (busy) return
    const raw = lemmaOverride ?? input
    const lemma = cleanLemma(raw)
    if (!lemma) {
      setFieldError('Type a German word first.')
      return
    }
    setFieldError(null)
    setError(null)
    setNotice(null)
    setSaved(false)
    const direction = detectDirection(lemma, mode)
    setResolved({ source: lemma, direction })
    setStatus('loading')
    setResults([])
    try {
      const answer = await aiRequest<{ words: AiWord[] }>(userId, {
        task: taskForDirection(direction),
        model,
        lemma,
      })
      if (!answer.words?.length) {
        setStatus('empty')
      } else {
        setResults(answer.words)
        setStatus('ready')
      }
    } catch (cause) {
      setStatus('error')
      setError(describeApiError(cause, 'Something went wrong while talking to Gemini.'))
    }
  }

  // A history tap remounts this tab with the source prefilled; run it at once
  // instead of leaving the learner to scroll up and press Transform.
  useEffect(() => {
    if (!initialSource) return
    const timer = setTimeout(() => void transform(initialSource), 0)
    return () => clearTimeout(timer)
    // Mount only: replay remounts via key, so this never re-fires.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function save() {
    if (results.length === 0 || !resolved) return
    setSaving(true)
    try {
      for (const answer of results) {
        await createWord(userId, aiWordToWord(answer), [])
      }
      setSaved(true)
      const first = results[0]!
      onSaved({
        id: `${Date.now()}-${first.lemma}`,
        kind: 'morph',
        source: resolved.source,
        direction: resolved.direction,
        resultLemma: first.lemma,
        resultType: first.type,
        at: new Date().toISOString(),
      })
      setNotice(`Saved ${results.length} ${results.length === 1 ? 'word' : 'words'} to your library.`)
    } catch {
      setError('That word could not be saved. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  function reverse() {
    const target = results[0]?.lemma
    if (!target || !resolved) return
    setMode(resolved.direction === 'verb-to-noun' ? 'noun-to-verb' : 'verb-to-noun')
    setInput(target)
    setResults([])
    setResolved(null)
    setStatus('idle')
    setSaved(false)
    setNotice(null)
  }

  return (
    <View style={{ gap: 12 }}>
      <Card style={{ gap: 12 }}>
        <Input
          label="German word"
          value={input}
          maxLength={120}
          placeholder="laufen, Antwort, schön …"
          autoCapitalize="none"
          autoCorrect={false}
          error={fieldError ?? undefined}
          onChangeText={(value) => {
            setInput(value)
            if (fieldError) setFieldError(null)
          }}
          style={{ marginBottom: 0 }}
        />

        <SegmentedControl
          options={DIRECTIONS}
          value={mode}
          onChange={(value) => setMode(value as LabMode)}
          label="Transform direction"
        />

        <Select
          label="Model"
          value={model}
          options={MODEL_OPTIONS}
          onChange={setModel}
          style={{ marginBottom: 0 }}
        />

        <Button
          title={busy ? 'Transforming…' : 'Transform'}
          variant="primary"
          full
          loading={busy}
          disabled={input.trim().length === 0}
          icon={<Sparkle size={17} weight="bold" color={theme.colors.onAccent} />}
          onPress={() => void transform()}
        />

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 7 }}>
          <AppText size="xs" weight="700" muted style={{ letterSpacing: 0.7, textTransform: 'uppercase' }}>
            Try:
          </AppText>
          {TRY_THESE.map((sample) => (
            <Chip
              key={sample}
              label={sample}
              onPress={
                busy
                  ? undefined
                  : () => {
                      setInput(sample)
                      void transform(sample)
                    }
              }
            />
          ))}
        </View>
      </Card>

      {resolved ? (
        <View style={{ gap: 8 }}>
          <TransformStage
            source={resolved.source}
            target={status === 'ready' ? (results[0]?.lemma ?? null) : null}
            direction={resolved.direction}
            loading={busy}
          />
          <AppText size="xs" weight="700" muted center style={{ letterSpacing: 0.7, textTransform: 'uppercase' }}>
            {DIRECTION_LABEL[resolved.direction]}
            {mode === 'auto' ? ' · auto-detected' : ''}
          </AppText>
        </View>
      ) : null}

      {status === 'idle' && !resolved ? (
        <Card style={{ alignItems: 'center', paddingVertical: 28, gap: 8 }}>
          <Flask size={28} color={theme.colors.textMuted} />
          <AppText size="md" weight="700" center>
            Nothing brewing yet
          </AppText>
        </Card>
      ) : null}

      {busy && !resolved ? (
        <View style={{ alignItems: 'center', paddingVertical: 40 }}>
          <ActivityIndicator size="large" color={theme.colors.accent} />
        </View>
      ) : null}

      {status === 'ready' && results.length > 0 ? (
        <View style={{ gap: 10 }}>
          <LabResultCard
            words={results}
            showPersian={showPersian}
            saving={saving}
            saved={saved}
            onSave={() => void save()}
          />
          <Button
            title="Reverse it back"
            variant="outline"
            full
            icon={<ArrowCounterClockwise size={17} color={theme.colors.text} />}
            onPress={reverse}
          />
        </View>
      ) : null}

      {status === 'empty' && resolved ? (
        <Card style={{ alignItems: 'center', paddingVertical: 24, gap: 6 }}>
          <AppText size="md" weight="700" center>
            No common derivation found
          </AppText>
        </Card>
      ) : null}

      {status === 'error' && error ? (
        <Card>
          <AppText size="sm" color={theme.colors.danger}>
            {error}
          </AppText>
        </Card>
      ) : null}

      {notice ? (
        <AppText size="sm" weight="600" center color={theme.colors.successStrong}>
          {notice}
        </AppText>
      ) : null}
    </View>
  )
}

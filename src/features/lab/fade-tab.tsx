import { useEffect, useState } from 'react'
import { ActivityIndicator, View } from 'react-native'
import { CheckCircle, Sparkle, Translate } from 'phosphor-react-native'
import { GEMINI_MODELS, aiWordToWord, type AiWord } from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { AppText } from '@/components/ui/text'
import { Section as Card } from '@/components/ui/layout'
import { Button, Chip } from '@/components/ui/button'
import { Input, Select } from '@/components/ui/field'
import { aiRequest, describeApiError } from '@/lib/api'
import { createWord } from '@/lib/words'
import { AiResultPicker } from './lab-result-card'
import type { LabHistoryEntry } from './lab-utils'

const MODEL_OPTIONS = GEMINI_MODELS.map((model) => ({ value: model.id, label: model.label }))
const TRY_THESE = ['دوست داشتن', 'زیبا', 'سفر', 'غذا خوردن']

type Status = 'idle' | 'loading' | 'ready' | 'empty' | 'error'

/**
 * Persian → German: type a Persian word, pick the best German translation
 * from ranked candidates, then save the chosen entry to the library.
 */
export function FaDeTab({
  userId,
  defaultModel,
  initialSource,
  onSaved,
}: {
  userId: string
  defaultModel: string
  initialSource?: string | null
  onSaved: (entry: LabHistoryEntry) => void
}) {
  const { theme } = useApp()
  const [input, setInput] = useState(initialSource ?? '')
  const [model, setModel] = useState(defaultModel)
  const [status, setStatus] = useState<Status>('idle')
  const [source, setSource] = useState<string | null>(null)
  const [results, setResults] = useState<AiWord[]>([])
  const [selected, setSelected] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [fieldError, setFieldError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  const busy = status === 'loading'

  async function translate(persianOverride?: string) {
    if (busy) return
    const persian = (persianOverride ?? input).trim().slice(0, 120)
    if (!persian) {
      setFieldError('Type a Persian word first.')
      return
    }
    setFieldError(null)
    setError(null)
    setNotice(null)
    setSaved(false)
    setSource(persian)
    setStatus('loading')
    setResults([])
    setSelected(0)
    try {
      const answer = await aiRequest<{ words: AiWord[] }>(userId, {
        task: 'translate_from_persian',
        model,
        persian,
      })
      if (!answer.words?.length) {
        setStatus('empty')
      } else {
        setResults(answer.words)
        setSelected(0)
        setStatus('ready')
      }
    } catch (cause) {
      setStatus('error')
      setError(describeApiError(cause, 'Something went wrong while talking to Gemini.'))
    }
  }

  // A history tap remounts this tab with the source prefilled; run it at once
  // instead of leaving the learner to scroll up and press Translate.
  useEffect(() => {
    if (!initialSource) return
    const timer = setTimeout(() => void translate(initialSource), 0)
    return () => clearTimeout(timer)
    // Mount only: replay remounts via key, so this never re-fires.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function save() {
    const chosen = results[selected]
    if (!chosen || !source) return
    setSaving(true)
    try {
      await createWord(userId, aiWordToWord(chosen), [])
      setSaved(true)
      onSaved({
        id: `${Date.now()}-${chosen.lemma}`,
        kind: 'fade',
        source,
        direction: 'noun-to-verb',
        resultLemma: chosen.lemma,
        resultType: chosen.type,
        at: new Date().toISOString(),
      })
      setNotice(`Saved ${chosen.lemma} to your library.`)
    } catch {
      setError('That word could not be saved. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <View style={{ gap: 12 }}>
      <Card style={{ gap: 12 }}>
        <Input
          label="Persian word"
          value={input}
          maxLength={120}
          placeholder="دوست داشتن …"
          autoCapitalize="none"
          autoCorrect={false}
          textAlign="right"
          error={fieldError ?? undefined}
          onChangeText={(value) => {
            setInput(value)
            if (fieldError) setFieldError(null)
          }}
          style={{ marginBottom: 0 }}
        />

        <Select label="Model" value={model} options={MODEL_OPTIONS} onChange={setModel} style={{ marginBottom: 0 }} />

        <Button
          title={busy ? 'Translating…' : 'Translate'}
          variant="primary"
          full
          loading={busy}
          disabled={input.trim().length === 0}
          icon={<Sparkle size={17} weight="bold" color={theme.colors.onAccent} />}
          onPress={() => void translate()}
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
                      void translate(sample)
                    }
              }
            />
          ))}
        </View>
      </Card>

      {status === 'idle' ? (
        <Card style={{ alignItems: 'center', paddingVertical: 28, gap: 8 }}>
          <Translate size={28} color={theme.colors.textMuted} />
          <AppText size="md" weight="700" center>
            Nothing translated yet
          </AppText>
        </Card>
      ) : null}

      {busy ? (
        <View style={{ alignItems: 'center', paddingVertical: 40 }}>
          <ActivityIndicator size="large" color={theme.colors.accent} />
        </View>
      ) : null}

      {status === 'ready' && results.length > 0 ? (
        <View style={{ gap: 10 }}>
          <AppText size="xs" weight="700" muted style={{ letterSpacing: 0.7, textTransform: 'uppercase' }}>
            {results.length} {results.length === 1 ? 'candidate' : 'candidates'} for “{source}”
          </AppText>
          <AiResultPicker
            words={results}
            showPersian
            selected={selected}
            onSelect={(index) => {
              setSelected(index)
              setSaved(false)
              setNotice(null)
            }}
          />
          <Button
            title={
              saved
                ? 'Saved to your library'
                : saving
                  ? 'Saving…'
                  : 'Save to library'
            }
            variant="primary"
            full
            disabled={saved}
            loading={saving}
            icon={
              saved ? (
                <CheckCircle size={17} color={theme.colors.onAccent} weight="fill" />
              ) : undefined
            }
            onPress={() => void save()}
          />
        </View>
      ) : null}

      {status === 'empty' ? (
        <Card style={{ alignItems: 'center', paddingVertical: 24, gap: 6 }}>
          <AppText size="md" weight="700" center>
            No common translation found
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

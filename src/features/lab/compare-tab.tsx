import { useState } from 'react'
import { ActivityIndicator, View } from 'react-native'
import { ArrowsLeftRight, Sparkle } from 'phosphor-react-native'
import { GEMINI_MODELS, type AiCompareResponse } from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { AppText } from '@/components/ui/text'
import { Section as Card } from '@/components/ui/layout'
import { Button, Chip } from '@/components/ui/button'
import { Select, TextArea } from '@/components/ui/field'
import { aiRequest, describeApiError } from '@/lib/api'

const MODEL_OPTIONS = GEMINI_MODELS.map((model) => ({ value: model.id, label: model.label }))
const SAMPLES = [
  ['sprechen', 'reden', 'sagen'],
  ['gehen', 'laufen', 'fahren'],
  ['kennen', 'wissen', 'können'],
]

/** Splits comma, semicolon or line separated input and drops exact repeats. */
export function parseCompareWords(value: string): string[] {
  const seen = new Set<string>()
  const words: string[] = []
  for (const raw of value.split(/[,;\n]+/)) {
    const word = raw.trim().replace(/\s+/g, ' ')
    if (!word) continue
    const key = word.toLocaleLowerCase('de')
    if (seen.has(key)) continue
    seen.add(key)
    words.push(word)
  }
  return words
}

type Status = 'idle' | 'loading' | 'ready' | 'error'

/**
 * Ask how a handful of German words differ. The answer names the shared idea,
 * then gives one concrete nuance and example per word plus the sharpest pairs.
 */
export function CompareTab({ userId, defaultModel }: { userId: string; defaultModel: string }) {
  const { theme } = useApp()
  const [input, setInput] = useState('')
  const [model, setModel] = useState(defaultModel)
  const [status, setStatus] = useState<Status>('idle')
  const [answer, setAnswer] = useState<AiCompareResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [fieldError, setFieldError] = useState<string | null>(null)

  const words = parseCompareWords(input)
  const busy = status === 'loading'

  async function compare() {
    if (words.length < 2) {
      setFieldError('Type at least two German words.')
      return
    }
    if (words.length > 8) {
      setFieldError('Compare at most eight words at a time.')
      return
    }
    setFieldError(null)
    setError(null)
    setAnswer(null)
    setStatus('loading')
    try {
      const result = await aiRequest<{ comparison: AiCompareResponse }>(userId, {
        task: 'compare_words',
        words,
        model,
      })
      setAnswer(result.comparison)
      setStatus('ready')
    } catch (cause) {
      setError(describeApiError(cause, 'Something went wrong while talking to Gemini.'))
      setStatus('error')
    }
  }

  return (
    <View style={{ gap: 12 }}>
      <Card style={{ gap: 12 }}>
        <TextArea
          label="German words to compare"
          value={input}
          minHeight={96}
          maxLength={1000}
          placeholder={'sprechen, reden, sagen\nOne per line or separated by commas'}
          autoCapitalize="none"
          autoCorrect={false}
          error={fieldError ?? undefined}
          help={
            words.length === 0
              ? 'Two to eight words.'
              : `${words.length} word${words.length === 1 ? '' : 's'} ready.`
          }
          onChangeText={(value) => {
            setInput(value)
            if (fieldError) setFieldError(null)
          }}
        />

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 7 }}>
          <AppText size="xs" weight="700" muted style={{ letterSpacing: 0.7, textTransform: 'uppercase' }}>
            Try:
          </AppText>
          {SAMPLES.map((sample) => (
            <Chip
              key={sample.join('-')}
              label={sample.join(' / ')}
              onPress={() => {
                setInput(sample.join(', '))
                setFieldError(null)
              }}
            />
          ))}
        </View>

        <Select label="Model" value={model} options={MODEL_OPTIONS} onChange={setModel} />

        <Button
          title={busy ? 'Comparing…' : 'Compare words'}
          variant="primary"
          full
          loading={busy}
          disabled={words.length < 2}
          icon={<Sparkle size={17} weight="bold" color={theme.colors.onAccent} />}
          onPress={() => void compare()}
        />
      </Card>

      {status === 'idle' ? (
        <Card style={{ alignItems: 'center', paddingVertical: 28, gap: 8 }}>
          <ArrowsLeftRight size={28} color={theme.colors.textMuted} />
          <AppText size="md" weight="700" center>
            Which word fits?
          </AppText>
          <AppText size="sm" muted center>
            Enter two or more words that are easy to confuse. The AI explains the shared meaning,
            the nuance of each word and the sharpest differences.
          </AppText>
        </Card>
      ) : null}

      {busy ? (
        <View style={{ alignItems: 'center', paddingVertical: 40 }}>
          <ActivityIndicator size="large" color={theme.colors.accent} />
        </View>
      ) : null}

      {status === 'error' && error ? (
        <Card>
          <AppText size="sm" color={theme.colors.danger}>
            {error}
          </AppText>
        </Card>
      ) : null}

      {status === 'ready' && answer ? (
        <View style={{ gap: 10 }}>
          <Card>
            <AppText size="xs" weight="700" muted style={{ letterSpacing: 0.7, textTransform: 'uppercase' }}>
              The short answer
            </AppText>
            <AppText size="base" style={{ marginTop: 4, lineHeight: 23, writingDirection: 'rtl', textAlign: 'right' }}>
              {answer.summary}
            </AppText>
          </Card>

          {answer.items.map((item) => (
            <Card key={item.word} style={{ gap: 5 }}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', gap: 7 }}>
                <AppText size="lg" weight="700">
                  {item.word}
                </AppText>
                {item.level ? <Chip label={item.level} active /> : null}
              </View>
              <AppText size="base" weight="600" style={{ writingDirection: 'rtl', textAlign: 'right' }}>
                {item.meaning}
              </AppText>
              <AppText size="sm" muted style={{ lineHeight: 21, writingDirection: 'rtl', textAlign: 'right' }}>
                {item.nuance}
              </AppText>
              <View
                style={{
                  borderRadius: theme.radius.control,
                  backgroundColor: theme.colors.surface2,
                  paddingHorizontal: 10,
                  paddingVertical: 8,
                  marginTop: 3,
                }}
              >
                <AppText size="sm" style={{ fontStyle: 'italic' }}>
                  {item.example}
                </AppText>
              </View>
            </Card>
          ))}

          {answer.pairs.length > 0 ? (
            <Card style={{ gap: 8 }}>
              <AppText size="xs" weight="700" muted style={{ letterSpacing: 0.7, textTransform: 'uppercase' }}>
                Head to head
              </AppText>
              {answer.pairs.map((pair) => (
                <View
                  key={`${pair.a}-${pair.b}`}
                  style={{
                    borderRadius: theme.radius.control,
                    backgroundColor: theme.colors.surface2,
                    padding: 10,
                    gap: 3,
                  }}
                >
                  <AppText size="sm" weight="700">
                    {pair.a} ↔ {pair.b}
                  </AppText>
                  <AppText size="sm" style={{ lineHeight: 21 }}>
                    {pair.difference}
                  </AppText>
                </View>
              ))}
            </Card>
          ) : null}
        </View>
      ) : null}
    </View>
  )
}

import { useEffect, useState } from 'react'
import { ActivityIndicator, View } from 'react-native'
import { Clock, Microphone, Sparkle, Timer } from 'phosphor-react-native'
import {
  EXAM_LEVELS,
  EXAM_PROVIDERS,
  EXAM_PROVIDER_LABELS,
  GEMINI_MODELS,
  MAX_SPEECH_TARGET_CHARS,
  type AiSpeechInvalid,
  type AiSpeechResponse,
  type AiSpeakingPrompt,
  type ExamLevel,
  type ExamProvider,
  type SpeechMode,
} from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { AppText } from '@/components/ui/text'
import { Section as Card } from '@/components/ui/layout'
import { Button } from '@/components/ui/button'
import { Input, SegmentedControl, Select, TextArea } from '@/components/ui/field'
import { aiRequest, describeApiError } from '@/lib/api'
import { AudioRecorder, formatClock, type LocalRecording } from './audio-recorder'
import { SpeakingResult } from './speaking-result'

const MODEL_OPTIONS = GEMINI_MODELS.map((model) => ({ value: model.id, label: model.label }))
const LEVEL_OPTIONS = EXAM_LEVELS.map((level) => ({ value: level, label: level }))
const PROVIDER_OPTIONS = EXAM_PROVIDERS.map((provider) => ({
  value: provider,
  label: EXAM_PROVIDER_LABELS[provider],
}))
const MODE_OPTIONS = [
  { value: 'presentation', label: 'Präsentation' },
  { value: 'pronunciation', label: 'Aussprache' },
]

type Status = 'idle' | 'loading' | 'ready' | 'error'

/**
 * Speaking practice beside the text check: record a short exam-style
 * presentation or read a sentence aloud, and get a transcript plus examiner
 * feedback. The audio goes to Gemini once; nothing is stored.
 */
export function SpeakingCheck() {
  const { profile, settings, theme } = useApp()
  const [mode, setMode] = useState<SpeechMode>('presentation')
  const [level, setLevel] = useState<ExamLevel>('B1')
  const [provider, setProvider] = useState<ExamProvider>('goethe')
  const [topic, setTopic] = useState('')
  const [target, setTarget] = useState('')
  const [model, setModel] = useState(settings.defaultModel)
  const [recording, setRecording] = useState<LocalRecording | null>(null)
  const [status, setStatus] = useState<Status>('idle')
  const [speech, setSpeech] = useState<AiSpeechResponse | null>(null)
  const [invalid, setInvalid] = useState<AiSpeechInvalid[]>([])
  const [error, setError] = useState<string | null>(null)
  const [prompt, setPrompt] = useState<AiSpeakingPrompt | null>(null)
  const [promptError, setPromptError] = useState<string | null>(null)
  const [promptBusy, setPromptBusy] = useState(false)
  const [remaining, setRemaining] = useState(0)
  const [timerRunning, setTimerRunning] = useState(false)
  const countdownActive = timerRunning && remaining > 0

  useEffect(() => {
    if (!countdownActive) return
    const interval = setInterval(() => {
      setRemaining((current) => Math.max(0, current - 1))
    }, 1000)
    return () => clearInterval(interval)
  }, [countdownActive])

  const userId = profile?.id
  const busy = status === 'loading'
  const trimmedTarget = target.trim()
  const canCheck =
    Boolean(userId) && !busy && recording !== null && (mode === 'presentation' || trimmedTarget.length > 0)

  async function makePrompt(): Promise<void> {
    if (!userId || promptBusy) return
    setPromptBusy(true)
    setPromptError(null)
    try {
      const answer = await aiRequest<{ speaking: AiSpeakingPrompt }>(userId, {
        task: 'speaking_prompt',
        examLevel: level,
        speakingTopic: topic.trim() || undefined,
        model,
      })
      setPrompt(answer.speaking)
      setRemaining(answer.speaking.minutes * 60)
      setTimerRunning(true)
      setSpeech(null)
      setStatus('idle')
      setError(null)
    } catch (cause) {
      setPromptError(
        describeApiError(
          cause,
          'Das Sprechtraining konnte nicht erstellt werden. Versuch es noch einmal.',
        ),
      )
    } finally {
      setPromptBusy(false)
    }
  }

  async function check(): Promise<void> {
    if (!canCheck || !recording || !userId) return
    setTimerRunning(false)
    setStatus('loading')
    setError(null)
    try {
      const answer = await aiRequest<{ speech: AiSpeechResponse; invalid?: AiSpeechInvalid[] }>(
        userId,
        {
          task: 'speak_review',
          audio: {
            mimeType: recording.mimeType,
            data: recording.data,
            ...(recording.durationSeconds !== undefined
              ? { durationSeconds: recording.durationSeconds }
              : {}),
          },
          speechMode: mode,
          ...(mode === 'presentation'
            ? { examTheme: prompt?.topic ?? (topic.trim() || undefined) }
            : { speechTarget: trimmedTarget }),
          examLevel: level,
          examProvider: provider,
          model,
        },
      )
      setSpeech(answer.speech)
      setInvalid(answer.invalid ?? [])
      setStatus('ready')
    } catch (cause) {
      setStatus('error')
      setError(describeApiError(cause, 'The examiner could not hear that. Try again.'))
    }
  }

  function reset(): void {
    setSpeech(null)
    setInvalid([])
    setError(null)
    setRecording(null)
    setStatus('idle')
    setTimerRunning(false)
    if (prompt) setRemaining(prompt.minutes * 60)
  }

  return (
    <View style={{ gap: 14 }}>
      {status !== 'ready' ? (
        <Card style={{ gap: 14 }}>
          <SegmentedControl
            options={MODE_OPTIONS}
            value={mode}
            onChange={(value) => {
              setMode(value as SpeechMode)
              setSpeech(null)
              setStatus('idle')
              setError(null)
              if (value === 'pronunciation') setTimerRunning(false)
            }}
            label="Speaking task"
          />
          <AppText size="sm" muted style={{ lineHeight: 20 }}>
            {mode === 'presentation'
              ? 'Record a 2–4 minute talk on an everyday topic, like the Präsentation task in a Goethe/ÖSD exam.'
              : 'Read the sentence aloud. The examiner compares what you said with the target and comments on audible pronunciation.'}
          </AppText>

          <SegmentedControl
            options={LEVEL_OPTIONS}
            value={level}
            onChange={(value) => setLevel(value as ExamLevel)}
            scroll={false}
            label="Target level"
          />

          <Select
            label="Exam"
            value={provider}
            options={PROVIDER_OPTIONS}
            onChange={(value) => setProvider(value as ExamProvider)}
          />

          {mode === 'presentation' ? (
            <View
              style={{
                borderRadius: theme.radius.control,
                borderWidth: 1,
                borderColor: theme.colors.border,
                backgroundColor: theme.colors.surface2,
                padding: 12,
                gap: 10,
              }}
            >
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Clock size={16} color={theme.colors.text} weight="bold" />
                  <AppText size="base" weight="600">
                    Sprechen practice prompt
                  </AppText>
                </View>
                {prompt ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                    <Timer
                      size={16}
                      weight="bold"
                      color={remaining === 0 ? theme.colors.danger : theme.colors.text}
                    />
                    <AppText
                      size="base"
                      weight="700"
                      color={remaining === 0 ? theme.colors.danger : theme.colors.text}
                    >
                      {formatClock(remaining)}
                    </AppText>
                  </View>
                ) : null}
              </View>

              <Input
                label="Theme (optional)"
                value={topic}
                maxLength={120}
                placeholder="Mein Lieblingshobby, Umwelt, Wohnen …"
                onChangeText={setTopic}
              />

              <Button
                title={promptBusy ? 'Writing…' : 'Generate topic'}
                variant="outline"
                full
                loading={promptBusy}
                icon={<Sparkle size={16} color={theme.colors.text} weight="bold" />}
                onPress={() => void makePrompt()}
              />

              {promptError ? (
                <AppText size="sm" color={theme.colors.danger}>
                  {promptError}
                </AppText>
              ) : null}

              {prompt ? (
                <View
                  style={{
                    borderTopWidth: 1,
                    borderTopColor: theme.colors.border,
                    paddingTop: 10,
                    gap: 8,
                  }}
                >
                  <AppText size="base" weight="700">
                    {prompt.topic}
                  </AppText>
                  <AppText size="base" style={{ lineHeight: 22 }}>
                    {prompt.situation}
                  </AppText>
                  {prompt.points.map((point, index) => (
                    <AppText key={index} size="base" style={{ lineHeight: 22 }}>
                      • {point}
                    </AppText>
                  ))}
                  <AppText size="sm" muted>
                    Speak for about {prompt.minutes} minutes. The timer started when the topic was
                    generated.
                  </AppText>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    <Button
                      title={countdownActive ? 'Pause timer' : 'Start timer'}
                      variant="outline"
                      small
                      onPress={() => setTimerRunning((running) => !running)}
                    />
                    <Button
                      title="Reset timer"
                      variant="ghost"
                      small
                      onPress={() => {
                        setRemaining(prompt.minutes * 60)
                        setTimerRunning(false)
                      }}
                    />
                  </View>
                </View>
              ) : null}
            </View>
          ) : (
            <TextArea
              label="Sentence to read"
              value={target}
              minHeight={84}
              maxLength={MAX_SPEECH_TARGET_CHARS}
              placeholder="Am Wochenende probiere ich neue Rezepte aus, manchmal zusammen mit Freunden."
              onChangeText={setTarget}
            />
          )}

          <AudioRecorder
            recording={recording}
            onChange={setRecording}
            disabled={busy}
            label={mode === 'presentation' ? 'Record presentation' : 'Record sentence'}
          />

          <Select label="Model" value={model} options={MODEL_OPTIONS} onChange={setModel} />

          <Button
            title={status === 'loading' ? 'The examiner is listening…' : 'Check my speaking'}
            variant="primary"
            full
            loading={busy}
            disabled={!canCheck}
            icon={<Sparkle size={17} color={theme.colors.onAccent} weight="bold" />}
            onPress={() => void check()}
          />

          {mode === 'presentation' && !recording ? (
            <AppText size="xs" muted center>
              Record a take first — the examiner needs audio to grade.
            </AppText>
          ) : null}
        </Card>
      ) : null}

      {status === 'idle' ? (
        <Card style={{ alignItems: 'center', paddingVertical: 28, gap: 8 }}>
          <Microphone size={28} color={theme.colors.textMuted} />
          <AppText size="md" weight="700" center>
            Nothing to listen to yet
          </AppText>
          <AppText size="sm" muted center>
            Record a short presentation or read a sentence aloud, then press Check my speaking. You
            get a faithful transcript, an exam-style grade and concrete fixes.
          </AppText>
        </Card>
      ) : null}

      {status === 'loading' ? (
        <Card style={{ alignItems: 'center', paddingVertical: 28, gap: 10 }}>
          <ActivityIndicator size="large" color={theme.colors.accent} />
          <AppText size="sm" muted center>
            Transcribing and marking the recording…
          </AppText>
        </Card>
      ) : null}

      {status === 'error' && error ? (
        <Card style={{ gap: 10 }}>
          <AppText size="sm" color={theme.colors.danger}>
            {error}
          </AppText>
          <Button title="Try again" variant="outline" full onPress={() => void check()} />
        </Card>
      ) : null}

      {status === 'ready' && speech ? (
        <SpeakingResult speech={speech} invalid={invalid} onReset={reset} />
      ) : null}
    </View>
  )
}

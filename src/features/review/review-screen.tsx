import { useEffect, useState } from 'react'
import { ActivityIndicator, Image, Pressable, View } from 'react-native'
import * as ImagePicker from 'expo-image-picker'
import {
  ChalkboardTeacher,
  Clock,
  Sparkle,
  Timer,
  Trash,
  X,
} from 'phosphor-react-native'
import {
  CEFR_LEVELS,
  GEMINI_MODELS,
  MAX_REVIEW_TEXT_CHARS,
  type AiReviewInvalid,
  type AiReviewResponse,
  type AiWritingPrompt,
} from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { Page, PageHeader, Section as Card } from '@/components/ui/layout'
import { AppText } from '@/components/ui/text'
import { Button, IconButton } from '@/components/ui/button'
import { Input, SegmentedControl, Select, TextArea } from '@/components/ui/field'
import { aiRequest, describeApiError } from '@/lib/api'
import { preparePhoto, type ReviewPhoto } from './photo'
import { ReviewResult } from './review-result'
import { SpeakingCheck } from './speaking-check'
import {
  addReviewHistory,
  clearReviewHistory,
  loadReviewHistory,
  removeReviewHistory,
  scoreLabel,
  type ReviewHistoryEntry,
} from './review-history'

const MODEL_OPTIONS = GEMINI_MODELS.map((model) => ({ value: model.id, label: model.label }))
const LEVEL_OPTIONS = CEFR_LEVELS.map((level) => ({ value: level, label: level }))
const PRACTICE_OPTIONS = [
  { value: 'writing', label: 'Schreiben' },
  { value: 'speaking', label: 'Sprechen' },
]

type Status = 'idle' | 'loading' | 'ready' | 'error'
type PracticeMode = 'writing' | 'speaking'

function formatClock(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}:${seconds.toString().padStart(2, '0')}`
}

/**
 * The exam room: type a German text or photograph it, pick the target level,
 * and get a Goethe/telc/ÖSD-style correction with a grade — all in German.
 * Nothing is saved; the photo never leaves the review request itself.
 */
export function ReviewScreen() {
  const { profile, settings, theme } = useApp()
  const [mode, setMode] = useState<PracticeMode>('writing')

  const [text, setText] = useState('')
  const [level, setLevel] = useState('B1')
  const [model, setModel] = useState(settings.defaultModel)
  const [photo, setPhoto] = useState<ReviewPhoto | null>(null)
  const [photoError, setPhotoError] = useState<string | null>(null)
  const [photoBusy, setPhotoBusy] = useState(false)
  const [status, setStatus] = useState<Status>('idle')
  const [review, setReview] = useState<AiReviewResponse | null>(null)
  const [invalid, setInvalid] = useState<AiReviewInvalid[]>([])
  const [error, setError] = useState<string | null>(null)
  const [prompt, setPrompt] = useState<AiWritingPrompt | null>(null)
  const [promptTopic, setPromptTopic] = useState('')
  const [promptError, setPromptError] = useState<string | null>(null)
  const [promptBusy, setPromptBusy] = useState(false)
  const [remaining, setRemaining] = useState(0)
  const [timerRunning, setTimerRunning] = useState(false)
  const [history, setHistory] = useState<ReviewHistoryEntry[]>([])

  const userId = profile?.id

  useEffect(() => {
    if (!userId) return
    let active = true
    void loadReviewHistory(userId).then((entries) => {
      if (active) setHistory(entries)
    })
    return () => {
      active = false
    }
  }, [userId])

  // Schreiben countdown: one second at a time, stopped exactly at zero.
  const countdownActive = timerRunning && remaining > 0
  useEffect(() => {
    if (!countdownActive) return
    const interval = setInterval(() => {
      setRemaining((current) => Math.max(0, current - 1))
    }, 1000)
    return () => clearInterval(interval)
  }, [countdownActive])

  const trimmed = text.trim()
  const busy = status === 'loading' || photoBusy
  const canCheck = Boolean(userId) && !busy && (trimmed.length > 0 || photo !== null)

  async function pickPhoto(): Promise<void> {
    if (photoBusy) return
    setPhotoBusy(true)
    setPhotoError(null)
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 1,
        allowsMultipleSelection: false,
      })
      if (result.canceled) return
      const asset = result.assets[0]
      if (!asset) return
      setPhoto(await preparePhoto(asset.uri))
    } catch (cause) {
      setPhotoError(
        cause instanceof Error && cause.message === 'size'
          ? 'That photo is too large. Pick one under 8 MB.'
          : 'Could not read that photo. Try another one.',
      )
    } finally {
      setPhotoBusy(false)
    }
  }

  async function makePrompt(): Promise<void> {
    if (!userId || promptBusy) return
    setPromptBusy(true)
    setPromptError(null)
    try {
      const answer = await aiRequest<{ writing: AiWritingPrompt }>(userId, {
        task: 'writing_prompt',
        examLevel: level,
        writingTopic: promptTopic.trim() || undefined,
        model,
      })
      setPrompt(answer.writing)
      setRemaining(answer.writing.minutes * 60)
      setTimerRunning(true)
      setText('')
      setReview(null)
      setStatus('idle')
    } catch (cause) {
      setPromptError(
        describeApiError(
          cause,
          'Das Prüfungsthema konnte nicht erstellt werden. Versuch es noch einmal.',
        ),
      )
    } finally {
      setPromptBusy(false)
    }
  }

  async function check(): Promise<void> {
    if (!canCheck || !userId) return
    setStatus('loading')
    setError(null)
    try {
      const answer = await aiRequest<{ review: AiReviewResponse; invalid?: AiReviewInvalid[] }>(
        userId,
        {
          task: 'review_text',
          ...(trimmed.length > 0 ? { text: trimmed } : {}),
          ...(photo ? { image: { mimeType: photo.mimeType, data: photo.data } } : {}),
          targetLevel: level,
          model,
        },
      )
      setReview(answer.review)
      setInvalid(answer.invalid ?? [])
      setStatus('ready')
      setHistory(
        await addReviewHistory(userId, {
          level,
          topic: prompt?.topic ?? null,
          text: trimmed.length > 0 ? trimmed : null,
          score: answer.review.grade.score,
          examGrade: answer.review.grade.examGrade,
          review: answer.review,
          invalid: answer.invalid ?? [],
        }),
      )
    } catch (cause) {
      setStatus('error')
      setError(describeApiError(cause, 'The examiner could not read that. Try again.'))
    }
  }

  function reset(): void {
    setText('')
    setPhoto(null)
    setPhotoError(null)
    setReview(null)
    setInvalid([])
    setError(null)
    setStatus('idle')
    setTimerRunning(false)
  }

  return (
    <Page>
      <PageHeader
        title="Text Check"
        description={
          mode === 'writing'
            ? 'Write German or photograph it — the examiner marks every mistake and grades it.'
            : 'Speak German — generate an exam topic with a timer, record a presentation or read a sentence, and get an examiner’s transcript and feedback.'
        }
      />

      <View style={{ marginBottom: 16 }}>
        <SegmentedControl
          options={PRACTICE_OPTIONS}
          value={mode}
          onChange={(value) => setMode(value as PracticeMode)}
          label="Practice skill"
        />
      </View>

      {mode === 'speaking' ? (
        <SpeakingCheck />
      ) : (
        <View style={{ gap: 14 }}>
          {status !== 'ready' ? (
            <Card style={{ gap: 14 }}>
              <View style={{ gap: 4 }}>
                <SegmentedControl
                  options={LEVEL_OPTIONS}
                  value={level}
                  onChange={setLevel}
                  scroll={false}
                  label="Your target level"
                />
                <AppText size="sm" muted>
                  The grade is calibrated to {level}: the same text scores higher at A1 than at C1.
                </AppText>
              </View>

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
                      Schreiben practice prompt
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
                  value={promptTopic}
                  placeholder="Umwelt, Wohnen, Arbeit …"
                  onChangeText={setPromptTopic}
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
                    {prompt.tasks.map((task, index) => (
                      <AppText key={index} size="base" style={{ lineHeight: 22 }}>
                        {index + 1}. {task.instruction}
                        {task.points !== null ? (
                          <AppText size="sm" muted>
                            {' '}
                            ({task.points} Punkte)
                          </AppText>
                        ) : null}
                      </AppText>
                    ))}
                    <AppText size="sm" muted>
                      Write at least {prompt.minWords} words. The timer runs for {prompt.minutes}{' '}
                      minutes.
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

              <TextArea
                label="German text"
                value={text}
                minHeight={150}
                maxLength={MAX_REVIEW_TEXT_CHARS}
                placeholder="Gestern ich habe ein schönes Film gesehen …"
                onChangeText={setText}
              />
              <AppText size="xs" weight="600" muted style={{ letterSpacing: 0.5, textTransform: 'uppercase' }}>
                {trimmed.length === 0
                  ? 'Type your text, add a photo, or both.'
                  : `${trimmed.length} of ${MAX_REVIEW_TEXT_CHARS} characters`}
              </AppText>

              <View style={{ gap: 8 }}>
                <AppText size="sm" weight="600" muted>
                  Photo (optional)
                </AppText>
                {photo ? (
                  <View
                    style={{
                      borderRadius: theme.radius.control,
                      borderWidth: 1,
                      borderColor: theme.colors.border,
                      overflow: 'hidden',
                    }}
                  >
                    <Image
                      source={{ uri: photo.uri }}
                      accessibilityLabel="Selected photo"
                      style={{ width: '100%', height: 220, backgroundColor: theme.colors.surface2 }}
                      resizeMode="contain"
                    />
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        paddingHorizontal: 10,
                        paddingVertical: 6,
                        backgroundColor: theme.colors.surface2,
                      }}
                    >
                      <AppText size="xs" muted>
                        {Math.round(photo.data.length / 1000)} KB, prepared for the examiner
                      </AppText>
                      <IconButton
                        icon={<X size={15} color={theme.colors.textMuted} />}
                        accessibilityLabel="Remove photo"
                        size={30}
                        onPress={() => {
                          setPhoto(null)
                          setPhotoError(null)
                        }}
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
                {photoError ? (
                  <AppText size="sm" color={theme.colors.danger}>
                    {photoError}
                  </AppText>
                ) : null}
              </View>

              <Select label="Model" value={model} options={MODEL_OPTIONS} onChange={setModel} />

              <Button
                title={status === 'loading' ? 'The examiner is reading…' : 'Check my text'}
                variant="primary"
                full
                loading={status === 'loading'}
                disabled={!canCheck}
                icon={<Sparkle size={17} color={theme.colors.onAccent} weight="bold" />}
                onPress={() => void check()}
              />
            </Card>
          ) : null}

          {status === 'idle' ? (
            <Card style={{ alignItems: 'center', paddingVertical: 28, gap: 8 }}>
              <ChalkboardTeacher size={28} color={theme.colors.textMuted} />
              <AppText size="md" weight="700" center>
                Nothing to grade yet
              </AppText>
              <AppText size="sm" muted center>
                Write a few German sentences above — or photograph a page — and press Check my
                text. Every grammar and vocabulary mistake comes back with a correction, in
                German.
              </AppText>
            </Card>
          ) : null}

          {status === 'loading' ? (
            <Card style={{ alignItems: 'center', paddingVertical: 28, gap: 10 }}>
              <ActivityIndicator size="large" color={theme.colors.accent} />
              <AppText size="sm" muted center>
                Reading and marking your text…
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

          {status === 'ready' && review ? (
            <ReviewResult review={review} invalid={invalid} onReset={reset} />
          ) : null}

          {history.length > 0 && userId ? (
            <Card style={{ gap: 8, marginTop: 4 }}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <AppText size="base" weight="700">
                  Verlauf
                </AppText>
                <Button
                  title="Alles löschen"
                  variant="ghost"
                  small
                  icon={<Trash size={15} color={theme.colors.textMuted} />}
                  onPress={() => {
                    void clearReviewHistory(userId).then(() => setHistory([]))
                  }}
                />
              </View>
              <View>
                {history.map((entry) => (
                  <View
                    key={entry.id}
                    style={{
                      flexDirection: 'row',
                      flexWrap: 'wrap',
                      alignItems: 'center',
                      gap: 8,
                      borderTopWidth: 1,
                      borderTopColor: theme.colors.border,
                      paddingVertical: 6,
                    }}
                  >
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        setReview(entry.review)
                        setInvalid(entry.invalid)
                        setLevel(entry.level)
                        setStatus('ready')
                      }}
                      style={({ pressed }) => ({ flex: 1, minWidth: 180, opacity: pressed ? 0.7 : 1 })}
                    >
                      <AppText size="sm" weight="600">
                        {entry.topic ?? 'Freies Schreiben'} · {entry.level}
                      </AppText>
                      <AppText size="xs" muted>
                        {new Date(entry.createdAt).toLocaleString('de-DE')} · {entry.score} von 100
                        {' · '}
                        {scoreLabel(entry.score)}
                      </AppText>
                    </Pressable>
                    <IconButton
                      icon={<Trash size={15} color={theme.colors.textMuted} />}
                      accessibilityLabel="Eintrag löschen"
                      size={30}
                      onPress={() => {
                        void removeReviewHistory(userId, entry.id).then(setHistory)
                      }}
                    />
                  </View>
                ))}
              </View>
            </Card>
          ) : null}
        </View>
      )}
    </Page>
  )
}

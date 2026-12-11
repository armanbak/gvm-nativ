import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, BackHandler, Pressable, View } from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import { ArrowLeft, CheckCircle, ListPlus, Sparkle, Trash, X, XCircle } from 'phosphor-react-native'
import {
  CEFR_LEVELS,
  type AiReadingResponse,
  type SavedReadingText,
} from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { useRefreshAfterSync } from '@/state/use-refresh-after-sync'
import { Page, PageHeader, Section as Card } from '@/components/ui/layout'
import { AppText } from '@/components/ui/text'
import { Button, IconButton } from '@/components/ui/button'
import { Input, SegmentedControl } from '@/components/ui/field'
import { AiWordSheet } from '@/features/ai/ai-word-sheet'
import { aiRequest, describeApiError } from '@/lib/api'
import { beginInteractiveAi, endInteractiveAi } from '@/lib/ai-activity'
import {
  clearReaderQueue,
  loadReaderQueue,
  removeReaderQueue,
  toggleReaderQueue,
} from '@/lib/reader-queue'
import {
  deleteSavedReadingText,
  listSavedReadingTexts,
  saveReadingText,
} from '@/lib/reading-texts'
import { saveScope } from '@/lib/scope'
import { readPersianCache, writePersianCache } from './persian-cache'
import {
  normalizeReadingWord,
  readingCacheKey,
  sentenceAround,
  tokenizeReading,
  type ReadingToken,
} from './reading-text'
import { useReadingPrefetch } from './use-reading-prefetch'

const LEVEL_OPTIONS = CEFR_LEVELS.map((level) => ({ value: level, label: level }))

interface Bubble {
  word: string
  sentence: string
  persian: string | null
  note: string | null
  loading: boolean
  error: string | null
}

function scoreLine(score: number, total: number): string {
  return `${score} von ${total} richtig`
}

/**
 * AI reading practice: an original exam-style text, tap-to-translate Persian,
 * a per-text reading list and a scored comprehension quiz. Every saved text
 * gets its own section under the Reading category.
 */
export function PracticeReader() {
  const { profile, settings, theme } = useApp()
  const router = useRouter()
  const userId = profile?.id
  const [level, setLevel] = useState('B1')
  const [topic, setTopic] = useState('')
  const [passage, setPassage] = useState<AiReadingResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [generating, setGenerating] = useState(false)
  const [bubble, setBubble] = useState<Bubble | null>(null)
  const [queue, setQueue] = useState<string[]>([])
  const [queueOpen, setQueueOpen] = useState(false)
  const [answers, setAnswers] = useState<Record<number, number>>({})
  const [submitted, setSubmitted] = useState(false)
  const [savedTexts, setSavedTexts] = useState<SavedReadingText[]>([])
  const [savedId, setSavedId] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [aiSeed, setAiSeed] = useState<string | null>(null)
  const [aiContexts, setAiContexts] = useState<string[]>([])
  const [aiFromQueue, setAiFromQueue] = useState(false)
  /** Token the reader has reached; the prefetch window starts here. */
  const [frontier, setFrontier] = useState(0)
  const requestId = useRef(0)

  useEffect(() => {
    let active = true
    void loadReaderQueue().then((entries) => {
      if (active) setQueue(entries)
    })
    return () => {
      active = false
    }
  }, [])

  const loadSaved = useCallback(async () => {
    if (!userId) return
    setSavedTexts(await listSavedReadingTexts(userId))
  }, [userId])

  useEffect(() => {
    const timer = setTimeout(() => void loadSaved(), 0)
    return () => clearTimeout(timer)
  }, [loadSaved])
  useRefreshAfterSync(loadSaved)

  const tokens = useMemo(() => (passage ? tokenizeReading(passage.text) : []), [passage])
  const readingKey = useMemo(() => (passage ? readingCacheKey(passage) : null), [passage])
  const highlighted = useMemo(
    () => new Set(queue.map((entry) => entry.toLocaleLowerCase('de'))),
    [queue],
  )
  const contextsByWord = useMemo(() => {
    const map: Record<string, string> = {}
    if (!passage) return map
    for (const token of tokens) {
      const word = normalizeReadingWord(token.text)
      const key = word.toLocaleLowerCase('de')
      if (!word || map[key]) continue
      map[key] = sentenceAround(passage.text, token.start)
    }
    return map
  }, [passage, tokens])

  const currentSaved = savedTexts.find((entry) => entry.id === savedId) ?? null

  // Hardware back closes the open passage, matching its Zurück button.
  useFocusEffect(
    useCallback(() => {
      if (!passage) return undefined
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        setPassage(null)
        setBubble(null)
        return true
      })
      return () => subscription.remove()
    }, [passage]),
  )

  useReadingPrefetch({ text: passage?.text ?? null, readingKey, frontier })

  async function generate(): Promise<void> {
    if (!userId || generating) return
    setGenerating(true)
    setError(null)
    try {
      const answer = await aiRequest<{ reading: AiReadingResponse }>(userId, {
        task: 'reading_text',
        readingLevel: level,
        ...(topic.trim() ? { readingTopic: topic.trim() } : {}),
        model: settings.defaultModel,
      })
      setPassage(answer.reading)
      setSavedId(null)
      setBubble(null)
      setAnswers({})
      setSubmitted(false)
      setFrontier(0)
      setQueueOpen(false)
    } catch (cause) {
      setError(
        describeApiError(
          cause,
          'Der Lesetext konnte nicht erstellt werden. Versuch es noch einmal.',
        ),
      )
    } finally {
      setGenerating(false)
    }
  }

  async function saveCurrent(): Promise<void> {
    if (!userId || !passage || saving) return
    setSaving(true)
    setError(null)
    try {
      const saved = await saveReadingText(userId, passage, topic)
      setSavedTexts((current) => [saved, ...current])
      setSavedId(saved.id)
    } catch (cause) {
      setError(describeApiError(cause, 'Der Lesetext konnte nicht gespeichert werden.'))
    } finally {
      setSaving(false)
    }
  }

  function openSaved(entry: SavedReadingText): void {
    setPassage(entry.reading)
    setLevel(entry.reading.level)
    setTopic(entry.topic)
    setSavedId(entry.id)
    setBubble(null)
    setAnswers({})
    setSubmitted(false)
    setFrontier(0)
    setError(null)
  }

  async function removeSaved(entry: SavedReadingText): Promise<void> {
    if (!userId) return
    try {
      await deleteSavedReadingText(userId, entry.id)
      setSavedTexts((current) => current.filter((row) => row.id !== entry.id))
      if (savedId === entry.id) setSavedId(null)
    } catch (cause) {
      setError(describeApiError(cause, 'Der gespeicherte Lesetext konnte nicht gelöscht werden.'))
    }
  }

  async function tapWord(token: ReadingToken, index: number): Promise<void> {
    if (!passage) return
    const word = normalizeReadingWord(token.text)
    if (!word) return
    setFrontier(index)
    // One tap collects the word and shows its meaning; the next tap on the
    // same word removes it from the reading list again, like Watch.
    const toggled = await toggleReaderQueue(word)
    setQueue(toggled.queue)
    if (!toggled.added) {
      requestId.current += 1
      setBubble((current) =>
        current && current.word.toLocaleLowerCase('de') === word.toLocaleLowerCase('de')
          ? null
          : current,
      )
      return
    }

    const sentence = sentenceAround(passage.text, token.start)
    const id = requestId.current + 1
    requestId.current = id
    const cached = await readPersianCache(
      readingKey,
      word,
      sentence,
      settings.bubbleModel,
    )
    if (cached?.persian) {
      setBubble({
        word,
        sentence,
        persian: cached.persian,
        note: cached.persianNote,
        loading: false,
        error: null,
      })
      return
    }

    setBubble({ word, sentence, persian: null, note: null, loading: true, error: null })
    beginInteractiveAi()
    try {
      const answer = await aiRequest<{
        persian: string | null
        persianNote: string | null
      }>(userId!, {
        task: 'persian_only',
        selection: word,
        context: sentence,
        model: settings.bubbleModel,
      })
      if (requestId.current !== id) return
      if (answer.persian) {
        await writePersianCache(
          readingKey,
          word,
          sentence,
          {
            persian: answer.persian,
            persianNote: answer.persianNote ?? null,
            source: 'ai',
          },
          settings.bubbleModel,
        )
      }
      setBubble({
        word,
        sentence,
        persian: answer.persian,
        note: answer.persianNote ?? null,
        loading: false,
        error: answer.persian ? null : 'Keine Übersetzung gefunden.',
      })
    } catch {
      if (requestId.current !== id) return
      setBubble({
        word,
        sentence,
        persian: null,
        note: null,
        loading: false,
        error: 'Keine Übersetzung gefunden.',
      })
    } finally {
      endInteractiveAi()
    }
  }

  function openQueueAi(): void {
    setAiContexts(
      queue.map(
        (entry) =>
          contextsByWord[entry.toLocaleLowerCase('de')] ??
          (passage ? sentenceAround(passage.text, 0) : ''),
      ),
    )
    setAiFromQueue(true)
    setAiSeed(queue.join('\n'))
  }

  function openBubbleAi(): void {
    if (!bubble) return
    setAiContexts([bubble.sentence])
    setAiFromQueue(false)
    setAiSeed(bubble.word)
  }

  const score = passage
    ? passage.questions.reduce(
        (total, question, index) =>
          total + (answers[index] === question.answerIndex ? 1 : 0),
        0,
      )
    : 0
  const answeredAll = passage
    ? Object.keys(answers).length === passage.questions.length
    : false

  if (!profile) return null

  return (
    <Page>
      <PageHeader title="Read" />

      <View style={{ gap: 12 }}>
      {/* While a passage is open the generator and saved list hide, so the
          text starts at the top instead of below the fold. */}
      {!passage ? (
        <>
      <Card style={{ gap: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
          <AppText size="lg" weight="700">
            Lesetraining
          </AppText>
          <AppText size="xs" weight="600" muted>
            Goethe/telc/ÖSD-Stil · KI-generiert
          </AppText>
        </View>

        <SegmentedControl
          options={LEVEL_OPTIONS}
          value={level}
          onChange={setLevel}
          label="Niveau"
          scroll
        />
        <Input
          label="Thema (optional)"
          value={topic}
          onChangeText={setTopic}
          placeholder="Umwelt, Reisen, Arbeit …"
          maxLength={120}
          style={{ marginBottom: 0 }}
        />
        <Button
          title={generating ? 'Wird geschrieben…' : 'Text erzeugen'}
          variant="primary"
          full
          loading={generating}
          icon={<Sparkle size={17} weight="bold" color={theme.colors.onAccent} />}
          onPress={() => void generate()}
        />

        {error ? (
          <AppText size="sm" color={theme.colors.danger}>
            {error}
          </AppText>
        ) : null}
      </Card>

      {savedTexts.length > 0 ? (
        <Card style={{ gap: 8 }}>
          <AppText size="base" weight="700">
            Gespeicherte Texte ({savedTexts.length})
          </AppText>
          {savedTexts.map((entry, index) => (
            <View
              key={entry.id}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 8,
                borderTopWidth: index > 0 ? 1 : 0,
                borderTopColor: theme.colors.border,
                paddingTop: index > 0 ? 8 : 0,
              }}
            >
              <Pressable
                accessibilityRole="button"
                onPress={() => openSaved(entry)}
                style={{ flex: 1, minWidth: 0, minHeight: 44, justifyContent: 'center' }}
              >
                <AppText size="sm" weight="600">
                  {entry.title}
                </AppText>
              </Pressable>
              <AppText size="xs" weight="600" muted>
                {entry.level}
              </AppText>
              <IconButton
                icon={<Trash size={16} color={theme.colors.textMuted} />}
                accessibilityLabel={`${entry.title} löschen`}
                onPress={() => void removeSaved(entry)}
              />
            </View>
          ))}
        </Card>
      ) : null}
        </>
      ) : null}

      {passage ? (
        <Card style={{ gap: 12 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Zurück zu den Texten"
            onPress={() => {
              setPassage(null)
              setBubble(null)
            }}
            style={({ pressed }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              alignSelf: 'flex-start',
              paddingVertical: 8,
              paddingRight: 12,
              opacity: pressed ? 0.7 : 1,
            })}
          >
            <ArrowLeft size={16} weight="bold" color={theme.colors.textMuted} />
            <AppText size="sm" weight="600" muted>
              Zurück
            </AppText>
          </Pressable>
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <AppText size="md" weight="700">
                {passage.title}
              </AppText>
              <AppText size="xs" weight="600" muted>
                {passage.level}
              </AppText>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              {currentSaved ? (
                <Button
                  title="Wortliste öffnen"
                  variant="outline"
                  small
                  onPress={() => {
                    if (!userId) return
                    void saveScope(userId, {
                      scope: 'section',
                      id: currentSaved.sectionId,
                    }).then(() => router.push('/library'))
                  }}
                />
              ) : (
                <Button
                  title={saving ? 'Speichern…' : 'Text speichern'}
                  variant="outline"
                  small
                  loading={saving}
                  onPress={() => void saveCurrent()}
                />
              )}
              <Button
                variant="outline"
                small
                accessibilityLabel={`Leseliste (${queue.length})`}
                icon={<ListPlus size={17} color={theme.colors.text} weight="bold" />}
                onPress={() => setQueueOpen((open) => !open)}
              />
            </View>
          </View>

          {queueOpen ? (
            <View
              style={{
                borderRadius: theme.radius.control,
                borderWidth: 1,
                borderColor: theme.colors.border,
                backgroundColor: theme.colors.surface2,
                padding: 10,
                gap: 8,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <AppText size="md" weight="700">
                  Leseliste
                </AppText>
                <AppText size="xs" muted>
                  {queue.length} gesammelt
                </AppText>
              </View>
              {queue.length === 0 ? (
                <AppText size="sm" muted>
                  Die Leseliste ist leer.
                </AppText>
              ) : (
                <>
                  {queue.map((entry, index) => (
                    <View
                      key={entry}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 8,
                        borderTopWidth: index > 0 ? 1 : 0,
                        borderTopColor: theme.colors.border,
                        paddingTop: index > 0 ? 6 : 0,
                      }}
                    >
                      <AppText size="sm" style={{ flex: 1 }}>
                        {entry}
                      </AppText>
                      <IconButton
                        icon={<X size={15} color={theme.colors.textMuted} />}
                        accessibilityLabel={`${entry} entfernen`}
                        onPress={() => {
                          void removeReaderQueue(entry).then(setQueue)
                        }}
                      />
                    </View>
                  ))}
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    <Button
                      title="Alle mit KI ausarbeiten"
                      variant="primary"
                      small
                      icon={<Sparkle size={16} weight="bold" color={theme.colors.onAccent} />}
                      onPress={openQueueAi}
                    />
                    <Button
                      title="Leeren"
                      variant="outline"
                      small
                      icon={<Trash size={16} color={theme.colors.text} />}
                      onPress={() => {
                        void clearReaderQueue().then(() => setQueue([]))
                      }}
                    />
                  </View>
                </>
              )}
            </View>
          ) : null}

          <View>
            <AppText
              size="lg"
              style={{
                lineHeight: 32,
                fontFamily: theme.font.content,
                fontWeight: theme.font.contentWeight,
              }}
            >
              {tokens.map((token, index) => {
                const word = normalizeReadingWord(token.text)
                const key = `${token.start}-${index}`
                if (!word) return <AppText key={key} size="lg">{token.text} </AppText>
                const marked = highlighted.has(word.toLocaleLowerCase('de'))
                return (
                  <AppText
                    key={key}
                    size="lg"
                    onPress={() => void tapWord(token, index)}
                    suppressHighlighting
                    style={{
                      lineHeight: 32,
                      color: marked ? theme.colors.accentStrong : theme.colors.text,
                      backgroundColor: marked ? theme.colors.accentSoft : 'transparent',
                      borderRadius: 3,
                    }}
                  >
                    {token.text}
                    {index < tokens.length - 1 ? ' ' : ''}
                  </AppText>
                )
              })}
            </AppText>
          </View>

          {bubble ? (
            <View
              style={{
                borderRadius: theme.radius.control,
                borderWidth: 1,
                borderColor: theme.colors.border,
                backgroundColor: theme.colors.surface2,
                padding: 12,
                gap: 6,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <AppText size="base" weight="600" style={{ flex: 1 }}>
                  {bubble.word}
                </AppText>
                <Button title="Schließen" variant="ghost" small onPress={() => setBubble(null)} />
              </View>
              {bubble.loading ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <ActivityIndicator size="small" color={theme.colors.accent} />
                  <AppText size="sm" muted>
                    Wird übersetzt …
                  </AppText>
                </View>
              ) : null}
              {bubble.error ? (
                <AppText size="sm" color={theme.colors.danger}>
                  {bubble.error}
                </AppText>
              ) : null}
              {bubble.persian ? (
                <AppText
                  size="base"
                  style={{ writingDirection: 'rtl', textAlign: 'right', lineHeight: 26 }}
                >
                  {bubble.persian}
                </AppText>
              ) : null}
              {bubble.note ? (
                <AppText
                  size="sm"
                  muted
                  style={{ writingDirection: 'rtl', textAlign: 'right' }}
                >
                  {bubble.note}
                </AppText>
              ) : null}
              <Button
                title="In die Wortliste"
                variant="outline"
                onPress={openBubbleAi}
              />
            </View>
          ) : null}

          <View style={{ gap: 10, borderTopWidth: 1, borderTopColor: theme.colors.border, paddingTop: 12 }}>
            <AppText size="md" weight="700">
              Verständnisfragen
            </AppText>
            {passage.questions.map((question, index) => {
              const chosen = answers[index]
              return (
                <View key={index} style={{ gap: 6 }}>
                  <AppText size="sm" weight="600">
                    {index + 1}. {question.question}
                  </AppText>
                  {question.options.map((option, optionIndex) => {
                    const selected = chosen === optionIndex
                    const showState =
                      submitted && (selected || optionIndex === question.answerIndex)
                    const correct = optionIndex === question.answerIndex
                    const border = showState && correct
                      ? theme.colors.success
                      : showState && selected
                        ? theme.colors.danger
                        : selected
                          ? theme.colors.accent
                          : theme.colors.border
                    const background = showState && correct
                      ? theme.colors.successSoft
                      : showState && selected
                        ? theme.colors.dangerSoft
                        : selected
                          ? theme.colors.accentSoft
                          : theme.colors.surface2
                    return (
                      <Pressable
                        key={optionIndex}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: selected, disabled: submitted }}
                        disabled={submitted}
                        onPress={() => setAnswers((current) => ({ ...current, [index]: optionIndex }))}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'flex-start',
                          gap: 8,
                          borderRadius: theme.radius.control,
                          borderWidth: 1,
                          borderColor: border,
                          backgroundColor: background,
                          paddingVertical: 11,
                          paddingHorizontal: 12,
                        }}
                      >
                        <View
                          style={{
                            width: 16,
                            height: 16,
                            marginTop: 2,
                            borderRadius: 8,
                            borderWidth: 1.5,
                            borderColor: selected ? theme.colors.accent : theme.colors.borderStrong,
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          {selected ? (
                            <View
                              style={{
                                width: 8,
                                height: 8,
                                borderRadius: 4,
                                backgroundColor: theme.colors.accent,
                              }}
                            />
                          ) : null}
                        </View>
                        <AppText size="sm" style={{ flex: 1 }}>
                          {option}
                        </AppText>
                        {showState && correct ? (
                          <CheckCircle size={17} color={theme.colors.success} weight="fill" />
                        ) : null}
                        {showState && selected && !correct ? (
                          <XCircle size={17} color={theme.colors.danger} weight="fill" />
                        ) : null}
                      </Pressable>
                    )
                  })}
                  {submitted && question.explanation ? (
                    <AppText size="xs" muted>
                      {question.explanation}
                    </AppText>
                  ) : null}
                  {submitted && chosen !== undefined && chosen !== question.answerIndex ? (
                    <AppText size="xs" color={theme.colors.danger}>
                      Diese Antwort ist nicht richtig.
                    </AppText>
                  ) : null}
                </View>
              )
            })}

            {!submitted ? (
              <Button
                title="Antworten prüfen"
                variant="primary"
                full
                disabled={!answeredAll}
                onPress={() => setSubmitted(true)}
              />
            ) : (
              <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                <AppText size="sm" weight="700">
                  {scoreLine(score, passage.questions.length)}
                </AppText>
                <Button
                  title="Noch einmal"
                  variant="outline"
                  small
                  onPress={() => {
                    setAnswers({})
                    setSubmitted(false)
                  }}
                />
              </View>
            )}
          </View>
        </Card>
      ) : null}
      </View>

      <AiWordSheet
        visible={aiSeed !== null}
        onClose={() => setAiSeed(null)}
        mode="save"
        initial={aiSeed ?? ''}
        contexts={aiContexts}
        sectionIds={currentSaved ? [currentSaved.sectionId] : []}
        onSaved={() => {
          setBubble(null)
          if (!aiFromQueue) return
          void clearReaderQueue().then(() => {
            setQueue([])
            setAiFromQueue(false)
          })
        }}
      />
    </Page>
  )
}

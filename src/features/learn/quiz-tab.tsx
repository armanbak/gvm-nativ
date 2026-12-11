import { useCallback, useEffect, useMemo, useState } from 'react'
import { ActivityIndicator, BackHandler, Pressable, View } from 'react-native'
import { useFocusEffect } from 'expo-router'
import { ArrowLeft, ArrowRight, CheckCircle, List, Play, XCircle } from 'phosphor-react-native'
import {
  buildArticleQuestions,
  buildVerbPrepQuestions,
  verbPrepSources,
  type ArticleQuestion,
  type Category,
  type Section,
  type VerbPrepQuestion,
} from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { AppText } from '@/components/ui/text'
import { Section as Card } from '@/components/ui/layout'
import { Button } from '@/components/ui/button'
import { useWordPages } from '@/features/library/use-word-pages'
import type { BrowsedScope } from '@/lib/scope'
import { describeScope, scopeQuery } from '@/features/shared/word-query'

type Mode = 'articles' | 'verbprep'
type QuizQuestion = ArticleQuestion | VerbPrepQuestion

const MODE_COPY: Record<Mode, { title: string; blurb: string }> = {
  articles: { title: 'Articles', blurb: 'der, die or das — one guess each time.' },
  verbprep: { title: 'Verb + preposition', blurb: 'Fill the blank with the right preposition.' },
}

function Option({
  label,
  article,
  state,
  onPress,
}: {
  label: string
  article?: string | null
  state: 'idle' | 'correct' | 'wrong' | 'dim'
  onPress: () => void
}) {
  const { theme } = useApp()
  const tone =
    article === 'der'
      ? theme.colors.der
      : article === 'die'
        ? theme.colors.die
        : article === 'das'
          ? theme.colors.das
          : theme.colors.text
  const border =
    state === 'correct'
      ? theme.colors.success
      : state === 'wrong'
        ? theme.colors.danger
        : theme.colors.border
  const background =
    state === 'correct'
      ? theme.colors.successSoft
      : state === 'wrong'
        ? theme.colors.dangerSoft
        : theme.colors.surface
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: state !== 'idle' }}
      disabled={state !== 'idle'}
      onPress={onPress}
      style={({ pressed }) => ({
        flex: 1,
        minHeight: 48,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 8,
        paddingHorizontal: 14,
        paddingVertical: 10,
        borderRadius: theme.radius.control,
        borderWidth: 1,
        borderColor: border,
        backgroundColor: background,
        opacity: state === 'dim' ? 0.6 : pressed ? 0.8 : 1,
      })}
    >
      <AppText size="md" weight="600" color={article ? tone : undefined}>
        {label}
      </AppText>
      {state === 'correct' ? (
        <CheckCircle size={18} color={theme.colors.success} weight="fill" />
      ) : state === 'wrong' ? (
        <XCircle size={18} color={theme.colors.danger} weight="fill" />
      ) : null}
    </Pressable>
  )
}

function QuestionCard({
  question,
  picked,
  onPick,
}: {
  question: QuizQuestion
  picked: string | null
  onPick: (option: string) => void
}) {
  const { theme } = useApp()
  const answered = picked !== null
  const prompt =
    question.kind === 'article'
      ? `Which article belongs to “${question.lemma}”?`
      : question.sentence

  return (
    <Card style={{ gap: 10 }}>
      <AppText size="xs" weight="700" muted style={{ letterSpacing: 0.7, textTransform: 'uppercase' }}>
        {question.kind === 'article' ? 'Article' : 'Verb + preposition'}
      </AppText>
      <AppText size="lg" weight="600" style={{ lineHeight: 27 }}>
        {prompt}
      </AppText>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {question.options.map((option) => {
          const isCorrect = option === question.correct
          const isPicked = option === picked
          const state: 'idle' | 'correct' | 'wrong' | 'dim' = !answered
            ? 'idle'
            : isCorrect
              ? 'correct'
              : isPicked
                ? 'wrong'
                : 'dim'
          return (
            <View
              key={option}
              style={{ flexBasis: question.options.length === 3 ? '31%' : '46%', flexGrow: 1 }}
            >
              <Option
                label={option}
                article={question.kind === 'article' ? option : null}
                state={state}
                onPress={() => onPick(option)}
              />
            </View>
          )
        })}
      </View>

      {answered ? (
        <AppText
          size="md"
          weight="600"
          color={picked === question.correct ? theme.colors.success : theme.colors.danger}
        >
          {picked === question.correct
            ? 'Correct.'
            : `Not quite — the answer is ${question.correct}.`}
        </AppText>
      ) : null}
    </Card>
  )
}

/** Multiple-choice practice built from the words already in the library. */
export function QuizTab({
  userId,
  scope,
  categories,
  sections,
}: {
  userId: string
  scope: BrowsedScope
  categories: Category[]
  sections: Section[]
}) {
  const { theme, dataVersion } = useApp()
  const scopePart = useMemo(() => scopeQuery(scope, categories, sections), [scope, categories, sections])
  const query = useMemo(() => ({ ...scopePart }), [scopePart])
  const pages = useWordPages(userId, query, 200, dataVersion)
  const { loadAll } = pages

  // A folder can hold thousands of words: quiz on all of them, not just the
  // first page the list query happens to return.
  useEffect(() => {
    void loadAll()
  }, [loadAll])

  const words = pages.words
  const scopeLabel = describeScope(categories, sections, scope)
  const [mode, setMode] = useState<Mode | null>(null)
  const [questions, setQuestions] = useState<QuizQuestion[]>([])
  const [current, setCurrent] = useState(0)
  const [picked, setPicked] = useState<string | null>(null)
  const [score, setScore] = useState(0)

  // Hardware back returns from a running/finished quiz to mode select,
  // matching the on-screen Back / Other mode buttons.
  useFocusEffect(
    useCallback(() => {
      if (!mode) return undefined
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        setMode(null)
        return true
      })
      return () => subscription.remove()
    }, [mode]),
  )

  const nounCount = useMemo(() => words.filter((word) => word.type === 'noun').length, [words])
  const prepCount = useMemo(() => verbPrepSources(words).length, [words])

  function start(next: Mode) {
    const sources = next === 'verbprep' ? verbPrepSources(words) : []
    const built =
      next === 'articles'
        ? buildArticleQuestions(words, words.length)
        : buildVerbPrepQuestions(sources, sources.length)
    setQuestions(built)
    setMode(next)
    setCurrent(0)
    setPicked(null)
    setScore(0)
  }

  function pick(option: string) {
    if (picked !== null || !questions[current]) return
    setPicked(option)
    if (option === questions[current]!.correct) setScore((value) => value + 1)
  }

  function next() {
    setPicked(null)
    setCurrent((value) => value + 1)
  }

  if (pages.loading) {
    return (
      <View style={{ alignItems: 'center', paddingVertical: 56 }}>
        <ActivityIndicator size="large" color={theme.colors.accent} />
      </View>
    )
  }

  if (pages.error && words.length === 0) {
    return (
      <Card style={{ alignItems: 'center', paddingVertical: 28, gap: 10 }}>
        <AppText size="md" weight="600" color={theme.colors.danger}>
          Your words could not be loaded.
        </AppText>
        <Button title="Try again" variant="outline" onPress={() => pages.refetch()} />
      </Card>
    )
  }

  if (words.length === 0) {
    return (
      <Card style={{ alignItems: 'center', paddingVertical: 30, gap: 10 }}>
        <List size={30} color={theme.colors.textMuted} />
        <AppText size="md" weight="700" center>
          Nothing to quiz on yet
        </AppText>
      </Card>
    )
  }

  if (mode === null) {
    return (
      <View style={{ gap: 10 }}>
        <AppText size="xs" weight="700" muted style={{ letterSpacing: 0.7, textTransform: 'uppercase' }}>
          Practising {scopeLabel}.
        </AppText>
        {(['articles', 'verbprep'] as Mode[]).map((option) => {
          const available = option === 'articles' ? nounCount : prepCount
          return (
            <Pressable
              key={option}
              accessibilityRole="button"
              disabled={available === 0 || pages.fetchingMore}
              onPress={() => start(option)}
              style={({ pressed }) => ({
                borderRadius: theme.radius.card,
                borderWidth: 1,
                borderColor: theme.colors.border,
                backgroundColor: theme.colors.surface,
                padding: theme.layout.cardPad,
                opacity: available === 0 || pages.fetchingMore ? 0.5 : pressed ? 0.8 : 1,
              })}
            >
              <AppText size="lg" weight="700">
                {MODE_COPY[option].title}
              </AppText>
              <AppText size="base" muted style={{ marginTop: 4 }}>
                {MODE_COPY[option].blurb}
              </AppText>
              <AppText size="xs" weight="700" muted style={{ marginTop: 10, letterSpacing: 0.6, textTransform: 'uppercase' }}>
                {pages.fetchingMore
                  ? 'Loading every word…'
                  : available === 0
                    ? 'No words ready for this one yet'
                    : `${available} ${available === 1 ? 'entry' : 'entries'} available`}
              </AppText>
            </Pressable>
          )
        })}
      </View>
    )
  }

  if (current >= questions.length) {
    const perfect = score === questions.length && questions.length > 0
    return (
      <Card style={{ alignItems: 'center', paddingVertical: 28, gap: 8 }}>
        <AppText size="2xl" weight="700" center>
          {score} / {questions.length}
        </AppText>
        <AppText size="base" muted center>
          {perfect ? 'Every answer was right. Nicely done.' : 'Worth another round — the misses will come back.'}
        </AppText>
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
          <Button
            title="Again"
            variant="primary"
            icon={<Play size={16} color={theme.colors.onAccent} weight="bold" />}
            onPress={() => start(mode)}
          />
          <Button title="Other mode" variant="outline" onPress={() => setMode(null)} />
        </View>
      </Card>
    )
  }

  const question = questions[current]!
  return (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <AppText size="lg" weight="700">
            {MODE_COPY[mode].title}
          </AppText>
          <AppText size="sm" muted>
            {current + 1} of {questions.length} · {score} correct
          </AppText>
        </View>
        <Button
          title="Back"
          variant="ghost"
          small
          icon={<ArrowLeft size={15} color={theme.colors.textMuted} weight="bold" />}
          onPress={() => setMode(null)}
        />
      </View>

      <QuestionCard question={question} picked={picked} onPick={pick} />

      {picked !== null ? (
        <Button
          title={current + 1 === questions.length ? 'See results' : 'Next question'}
          variant="primary"
          full
          icon={<ArrowRight size={17} color={theme.colors.onAccent} />}
          onPress={next}
        />
      ) : null}
    </View>
  )
}

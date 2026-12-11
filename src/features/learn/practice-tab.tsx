import { useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, Pressable, View } from 'react-native'
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle,
  CircleIcon as Circle,
  Funnel,
  GraduationCap,
  Sparkle,
} from 'phosphor-react-native'
import {
  EMPTY_FILTERS,
  activeFilterCount,
  shuffle,
  type Category,
  type FilterState,
  type Section,
  type StoredWord,
} from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { AppText } from '@/components/ui/text'
import { Section as Card } from '@/components/ui/layout'
import { Button } from '@/components/ui/button'
import { FilterSheet } from '@/features/library/filter-sheet'
import { useWordPages } from '@/features/library/use-word-pages'
import type { BrowsedScope } from '@/lib/scope'
import { runWordAction } from '@/lib/words'
import { describeScope, filtersToQuery, scopeQuery } from '@/features/shared/word-query'
import { FlashCard } from './flash-card'

/** Flashcard practice: grade each card, then move on. */
export function PracticeTab({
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
  const { theme, settings, dataVersion } = useApp()
  const [filters, setFilters] = useState<FilterState>(EMPTY_FILTERS)
  const [filterOpen, setFilterOpen] = useState(false)

  const filterKey = JSON.stringify(filters)
  const scopePart = useMemo(() => scopeQuery(scope, categories, sections), [scope, categories, sections])
  const query = useMemo(
    () => ({ ...filtersToQuery(filters, 'newest'), ...scopePart }),
    [filters, scopePart],
  )
  const pages = useWordPages(userId, query, 200, dataVersion)
  const deckKey = `${JSON.stringify(scopePart)}|${filterKey}`

  const [deck, setDeck] = useState<StoredWord[]>([])
  const [index, setIndex] = useState(0)
  const [flipped, setFlipped] = useState(false)
  const [graded, setGraded] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const builtForKey = useRef<string | null>(null)
  const { loading: pagesLoading, loadAll: loadAllPages } = pages

  // One shuffled deck per place/filter combination. Grading must never
  // reshuffle or reset the session; only a new scope/filter or restart does.
  useEffect(() => {
    if (pagesLoading) return
    if (builtForKey.current === deckKey) return
    builtForKey.current = deckKey
    let cancelled = false
    void loadAllPages()
      .then((result) => {
        if (cancelled) return
        setDeck(shuffle(result.words))
        setIndex(0)
        setFlipped(false)
        setGraded(false)
        setNote(null)
      })
      .catch(() => {
        if (!cancelled) setNote('Your words could not be loaded.')
      })
    return () => {
      cancelled = true
    }
  }, [deckKey, pagesLoading, loadAllPages])

  const current = deck[index]
  const finished = deck.length > 0 && index >= deck.length
  const activeFilters = activeFilterCount(filters)
  const scopeLabel = describeScope(categories, sections, scope)

  function patchCurrent(patch: { knownStatus?: 'known' | 'unknown'; isImportant?: boolean }) {
    setDeck((cards) =>
      cards.map((card, i) => (i === index ? ({ ...card, ...patch } as StoredWord) : card)),
    )
  }

  async function mark(knownStatus: 'known' | 'unknown') {
    if (!current || graded) return
    patchCurrent({ knownStatus })
    setFlipped(true)
    setGraded(true)
    try {
      await runWordAction(userId, {
        action: knownStatus === 'known' ? 'markKnown' : 'markUnknown',
        wordIds: [current.id],
      })
    } catch {
      setNote('That could not be saved. Your progress here still stands.')
    }
  }

  async function toggleStar() {
    if (!current) return
    const isImportant = !current.isImportant
    patchCurrent({ isImportant })
    try {
      await runWordAction(userId, {
        action: isImportant ? 'markImportant' : 'unmarkImportant',
        wordIds: [current.id],
      })
    } catch {
      setNote('The star could not be saved.')
    }
  }

  function restart() {
    setDeck(shuffle(pages.words.length > 0 ? pages.words : deck))
    setIndex(0)
    setFlipped(false)
    setGraded(false)
    setNote(null)
  }

  const progress =
    deck.length === 0 ? 0 : Math.round((Math.min(index, deck.length) / deck.length) * 100)

  return (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
        <AppText size="xs" weight="700" muted style={{ letterSpacing: 0.7, textTransform: 'uppercase', flexBasis: '100%' }}>
          Practising {scopeLabel}.
        </AppText>
        <Button
          title={activeFilters > 0 ? `Filters · ${activeFilters}` : 'Filters'}
          variant="outline"
          small
          icon={<Funnel size={15} color={theme.colors.text} />}
          onPress={() => setFilterOpen(true)}
        />
        {deck.length > 0 ? (
          <Button
            title="Shuffle again"
            variant="outline"
            small
            icon={<Sparkle size={15} color={theme.colors.text} weight="bold" />}
            onPress={restart}
          />
        ) : null}
      </View>

      <FilterSheet
        visible={filterOpen}
        filters={filters}
        onClose={() => setFilterOpen(false)}
        onChange={setFilters}
        onClear={() => setFilters(EMPTY_FILTERS)}
      />

      {pages.loading && deck.length === 0 ? (
        <View style={{ alignItems: 'center', paddingVertical: 56 }}>
          <ActivityIndicator size="large" color={theme.colors.accent} />
        </View>
      ) : deck.length === 0 ? (
        <Card style={{ alignItems: 'center', paddingVertical: 30, gap: 10 }}>
          <GraduationCap size={30} color={theme.colors.textMuted} />
          <AppText size="md" weight="700" center>
            {activeFilters > 0 ? 'No words match these filters' : 'Nothing to review yet'}
          </AppText>
          {activeFilters > 0 ? (
            <Button title="Clear filters" variant="outline" onPress={() => setFilters(EMPTY_FILTERS)} />
          ) : null}
        </Card>
      ) : finished ? (
        <Card style={{ alignItems: 'center', paddingVertical: 28, gap: 8 }}>
          <AppText size="lg" weight="700" center>
            Session complete
          </AppText>
          <AppText size="base" muted center>
            You went through {deck.length} {deck.length === 1 ? 'card' : 'cards'}.
          </AppText>
          <Button title="Start again" variant="primary" onPress={restart} />
        </Card>
      ) : (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <AppText size="xs" weight="700" muted style={{ letterSpacing: 0.6 }}>
              {index + 1} / {deck.length}
            </AppText>
            <View
              accessibilityRole="progressbar"
              accessibilityValue={{ min: 0, max: 100, now: progress }}
              style={{
                flex: 1,
                height: 6,
                borderRadius: 999,
                backgroundColor: theme.colors.border,
                overflow: 'hidden',
              }}
            >
              <View style={{ width: `${progress}%`, height: '100%', backgroundColor: theme.colors.accent }} />
            </View>
          </View>

          <FlashCard
            word={current!}
            flipped={flipped}
            showPersian={settings.showPersian}
            onFlip={() => setFlipped((value) => !value)}
            onToggleStar={() => void toggleStar()}
          />

          {note ? (
            <AppText size="sm" color={theme.colors.dangerStrong}>
              {note}
            </AppText>
          ) : null}

          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button
              accessibilityLabel="Still learning"
              variant="outline"
              icon={<Circle size={17} color={theme.colors.text} />}
              disabled={graded}
              onPress={() => void mark('unknown')}
              style={{ flex: 1, paddingHorizontal: 10 }}
            >
              <AppText
                size="base"
                weight="600"
                color={theme.colors.text}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.8}
              >
                Still learning
              </AppText>
            </Button>
            <Button
              accessibilityLabel="I know this"
              variant="primary"
              icon={
                <CheckCircle
                  size={17}
                  color={theme.colors.onAccent}
                />
              }
              disabled={graded}
              onPress={() => void mark('known')}
              style={{ flex: 1, paddingHorizontal: 10 }}
            >
              <AppText
                size="base"
                weight="600"
                color={theme.colors.onAccent}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.8}
              >
                I know this
              </AppText>
            </Button>
          </View>

          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Button
              title="Previous"
              variant="ghost"
              small
              icon={<ArrowLeft size={16} color={theme.colors.textMuted} />}
              disabled={index === 0}
              onPress={() => {
                setFlipped(false)
                setGraded(false)
                setIndex((value) => Math.max(0, value - 1))
              }}
            />
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setFlipped(false)
                setGraded(false)
                setIndex((value) => value + 1)
              }}
              style={({ pressed }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                paddingHorizontal: 12,
                paddingVertical: 11,
                opacity: pressed ? 0.6 : 1,
              })}
            >
              <AppText size="sm" weight="600" muted>
                Skip
              </AppText>
              <ArrowRight size={16} color={theme.colors.textMuted} />
            </Pressable>
          </View>
        </>
      )}
    </View>
  )
}

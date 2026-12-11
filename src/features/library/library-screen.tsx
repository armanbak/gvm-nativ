import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ActivityIndicator,
  BackHandler,
  FlatList,
  Pressable,
  ScrollView,
  TextInput,
  View,
} from 'react-native'
import { router, useFocusEffect } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import * as Clipboard from 'expo-clipboard'
import {
  ArrowsLeftRight,
  CheckCircle,
  CircleIcon as Circle,
  ClipboardText,
  Copy,
  Funnel,
  ListPlus,
  MagnifyingGlass,
  PencilSimple,
  PlusCircle,
  Sparkle,
  Star,
  Trash,
  TrashSimple,
  X,
} from 'phosphor-react-native'
import {
  EMPTY_FILTERS,
  WORD_TYPE_LABELS,
  activeFilterCount,
  type Category,
  type FilterState,
  type Section,
  type SortOrder,
  type StoredWord,
  type Word,
  type WordAction,
} from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { useRefreshAfterSync } from '@/state/use-refresh-after-sync'
import { Page, PageHeader, Section as Card } from '@/components/ui/layout'
import { AppText } from '@/components/ui/text'
import { Button, Chip, IconButton } from '@/components/ui/button'
import { SegmentedControl } from '@/components/ui/field'
import { Dialog, Sheet } from '@/components/ui/overlay'
import { Pulse } from '@/components/ui/motion'
import {
  WordCard,
  categoryDotColor,
  type WordCardAction,
} from '@/features/words/word-content'
import { SectionPicker } from '@/features/words/section-picker'
import { AiWordSheet } from '@/features/ai/ai-word-sheet'
import {
  createWord,
  findDuplicates,
  listCategories,
  listSections,
  runWordAction,
  updateWord,
  deleteWord,
  type DuplicateGroup,
} from '@/lib/words'
import { cachedScope, loadScope, saveScope, type BrowsedScope } from '@/lib/scope'
import { tabBarHeight } from '@/theme/chrome'
import { bodySize } from '@/theme/tokens'
import { fontFamily as resolveFontFamily } from '@/theme/fonts'
import { FilterSheet } from './filter-sheet'
import { LibraryFab } from './library-fab'
import { useWordPages } from './use-word-pages'

const SORT_OPTIONS = [
  { value: 'newest', label: 'Newest' },
  { value: 'az', label: 'A–Z' },
  { value: 'important', label: 'Starred' },
]

function WordSeparator() {
  return <View style={{ height: 8 }} />
}

function wordAsText(word: StoredWord): string {
  const head = word.type === 'noun' ? `${word.details.article} ${word.lemma}` : word.lemma
  const lines = [`${head} (${WORD_TYPE_LABELS[word.type]})`]
  word.meanings.forEach((meaning, index) => {
    lines.push(`${index + 1}. ${meaning.germanExplanation}`)
    lines.push(`   ${meaning.persian}`)
    meaning.examples.forEach((example) => lines.push(`   - ${example.german}`))
    ;(meaning.similarWords ?? []).forEach((similar) =>
      lines.push(`   ~ ${similar.word} — ${similar.differenceFa}`),
    )
  })
  return lines.join('\n')
}

function MenuRow({
  icon,
  label,
  onPress,
  danger = false,
}: {
  icon: React.ReactNode
  label: string
  onPress: () => void
  danger?: boolean
}) {
  const { theme } = useApp()
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        paddingVertical: 11,
        paddingHorizontal: 8,
        borderRadius: theme.radius.control,
        backgroundColor: pressed ? theme.colors.surface2 : 'transparent',
      })}
    >
      {icon}
      <AppText size="base" weight="500" color={danger ? theme.colors.dangerStrong : undefined}>
        {label}
      </AppText>
    </Pressable>
  )
}

function SearchField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const { theme, settings } = useApp()
  const [draft, setDraft] = useState(value)
  const [lastValue, setLastValue] = useState(value)

  if (value !== lastValue) {
    setLastValue(value)
    setDraft(value)
  }

  useEffect(() => {
    if (draft === value) return
    const timer = setTimeout(() => onChange(draft), 250)
    return () => clearTimeout(timer)
  }, [draft, value, onChange])
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        borderWidth: 1,
        borderColor: theme.colors.border,
        borderRadius: theme.radius.control,
        backgroundColor: theme.colors.surface,
        minHeight: theme.layout.controlH,
        paddingHorizontal: theme.layout.fieldPx,
      }}
    >
      <MagnifyingGlass size={18} color={theme.colors.textMuted} />
      <TextInput
        value={draft}
        onChangeText={setDraft}
        placeholder="Search by word title"
        placeholderTextColor={theme.colors.textMuted}
        autoCapitalize="none"
        autoCorrect={false}
        inputMode="search"
        style={{
          flex: 1,
          color: theme.colors.text,
          fontSize: bodySize(theme),
          fontFamily: resolveFontFamily(
            theme.classic ? 'inter' : settings.fontFamily,
            Number(theme.font.uiWeight),
          ),
          paddingVertical: 10,
        }}
      />
      {draft ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Clear search"
          onPress={() => {
            setDraft('')
            onChange('')
          }}
          hitSlop={12}
        >
          <X size={16} color={theme.colors.textMuted} />
        </Pressable>
      ) : null}
    </View>
  )
}

function ScopeRail({
  categories,
  sections,
  scope,
  onSelect,
}: {
  categories: Category[]
  sections: Section[]
  scope: BrowsedScope
  onSelect: (scope: BrowsedScope) => void
}) {
  const { theme } = useApp()
  const activeCategoryId =
    scope.scope === 'category' ? scope.id : scope.scope === 'section' ? sections.find((s) => s.id === scope.id)?.categoryId : undefined
  const categorySections = sections.filter((section) => section.categoryId === activeCategoryId)
  return (
    <View style={{ gap: 8 }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        <Chip large label="All words" active={scope.scope === 'all'} onPress={() => onSelect({ scope: 'all' })} />
        {categories.map((category) => (
          <Chip
            large
            key={category.id}
            label={
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <View
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: 999,
                    backgroundColor: categoryDotColor(category.color, theme.mode),
                  }}
                />
                <AppText size="sm" weight="500" color={category.id === activeCategoryId ? theme.colors.accentStrong : theme.colors.textMuted}>
                  {category.name}
                </AppText>
              </View>
            }
            active={category.id === activeCategoryId}
            onPress={() => onSelect({ scope: 'category', id: category.id })}
          />
        ))}
      </ScrollView>
      {activeCategoryId && categorySections.length > 0 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          <Chip
            large
            label="Whole category"
            active={scope.scope === 'category' && scope.id === activeCategoryId}
            onPress={() => onSelect({ scope: 'category', id: activeCategoryId })}
          />
          {categorySections.map((section) => (
            <Chip
              large
              key={section.id}
              label={section.name}
              active={scope.scope === 'section' && scope.id === section.id}
              onPress={() => onSelect({ scope: 'section', id: section.id })}
            />
          ))}
        </ScrollView>
      ) : null}
    </View>
  )
}

export function LibraryScreen() {
  const { profile, settings, theme, dataVersion } = useApp()
  const insets = useSafeAreaInsets()
  const [categories, setCategories] = useState<Category[]>([])
  const [sections, setSections] = useState<Section[]>([])
  const [scope, setScope] = useState<BrowsedScope>(() =>
    profile ? cachedScope(profile.id) : { scope: 'all' },
  )
  const [filters, setFilters] = useState<FilterState>(EMPTY_FILTERS)
  const [sort, setSort] = useState<SortOrder>('newest')
  const [filterOpen, setFilterOpen] = useState(false)
  const [selectMode, setSelectMode] = useState(false)
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [status, setStatus] = useState<string | null>(null)
  const [aiOpen, setAiOpen] = useState(false)
  const [aiFill, setAiFill] = useState<{ task: 'regenerate' | 'derive_noun_from_verb' | 'derive_verb_from_noun'; word: StoredWord } | null>(null)
  const [menuWord, setMenuWord] = useState<StoredWord | null>(null)
  const [picker, setPicker] = useState<{
    mode: 'move' | 'copy'
    wordIds: string[]
    disabledSectionIds: string[]
  } | null>(null)
  const [confirm, setConfirm] = useState<{
    action: 'smartDelete' | 'deleteAll'
    wordIds: string[]
    lemma?: string
  } | null>(null)
  const [duplicatesOpen, setDuplicatesOpen] = useState(false)
  const [duplicates, setDuplicates] = useState<DuplicateGroup[] | null>(null)
  const [duplicateKeep, setDuplicateKeep] = useState<Record<string, string>>({})
  const [duplicatesBusy, setDuplicatesBusy] = useState(false)

  const query = useMemo(
    () => ({
      type: filters.type === 'all' ? undefined : filters.type,
      article: filters.article === 'all' ? undefined : filters.article,
      known: filters.known === 'all' ? undefined : filters.known,
      importantOnly: filters.importantOnly || undefined,
      cefr: filters.cefr === 'all' ? undefined : filters.cefr,
      multiMeaningOnly: filters.multiMeaningOnly || undefined,
      q: filters.q.trim() || undefined,
      sort,
      sectionId: scope.scope === 'section' ? scope.id : undefined,
      categoryId: scope.scope === 'category' ? scope.id : undefined,
    }),
    [filters, sort, scope],
  )
  const pageSize = settings.wordsPerPage === -1 ? 200 : settings.wordsPerPage
  const pages = useWordPages(profile?.id, query, pageSize, dataVersion)
  const queryKey = JSON.stringify(query)
  const autoLoaded = useRef<string | null>(null)

  const refreshFolders = useCallback(async () => {
    if (!profile) return
    const [nextCategories, nextSections] = await Promise.all([
      listCategories(profile.id),
      listSections(profile.id),
    ])
    setCategories(nextCategories)
    setSections(nextSections)
    const stored = await loadScope(profile.id)
    setScope((current) => {
      if (stored.scope === 'category' && !nextCategories.some((entry) => entry.id === stored.id)) return { scope: 'all' }
      if (stored.scope === 'section' && !nextSections.some((entry) => entry.id === stored.id)) return { scope: 'all' }
      return current.scope === 'all' ? current : stored
    })
  }, [profile])

  useFocusEffect(
    useCallback(() => {
      void refreshFolders()
    }, [refreshFolders]),
  )

  // Hardware back leaves select mode instead of exiting the app (this tab is
  // first in the stack, so the default would quit with a live selection).
  useFocusEffect(
    useCallback(() => {
      if (!selectMode) return undefined
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        setSelectMode(false)
        setSelected(new Set())
        return true
      })
      return () => subscription.remove()
    }, [selectMode]),
  )
  useRefreshAfterSync(refreshFolders)

  useEffect(() => {
    if (!status) return
    const timer = setTimeout(() => setStatus(null), 3200)
    return () => clearTimeout(timer)
  }, [status])

  const [selectionKey, setSelectionKey] = useState(queryKey)
  if (selectionKey !== queryKey) {
    setSelectionKey(queryKey)
    setSelected(new Set())
    setSelectMode(false)
  }

  // "Show all" drains the whole list as soon as the first page arrives, so the
  // reader never has to tap Load more. Guarded to fire exactly once per list:
  // the drain itself flips isLoadingAll, then clears hasMore.
  const { loading: pagesLoading, isLoadingAll, hasMore, loadAll } = pages
  useEffect(() => {
    if (settings.wordsPerPage !== -1) return
    if (pagesLoading || isLoadingAll || !hasMore) return
    if (autoLoaded.current === queryKey) return
    autoLoaded.current = queryKey
    void loadAll().catch(() => setStatus('Could not load all words. Try again.'))
  }, [settings.wordsPerPage, pagesLoading, isLoadingAll, hasMore, loadAll, queryKey])

  /** After a save/delete reshapes the list: back to page one and auto-drain again. */
  const resetPages = useCallback(() => {
    autoLoaded.current = null
    pages.reset()
  }, [pages])

  const chooseScope = useCallback(
    (next: BrowsedScope) => {
      setScope(next)
      if (profile) void saveScope(profile.id, next)
    },
    [profile],
  )

  const notify = useCallback((message: string) => setStatus(message), [])

  const run = useCallback(
    async (action: WordAction['action'], wordIds: string[], extra?: Record<string, unknown>) => {
      if (!profile || wordIds.length === 0) return false
      try {
        let affected = 0
        for (let index = 0; index < wordIds.length; index += 500) {
          const result = await runWordAction(profile.id, {
            action,
            wordIds: wordIds.slice(index, index + 500),
            ...extra,
          } as WordAction)
          affected += result.affected || 0
        }
        const count = affected || wordIds.length
        notify(`${count} ${count === 1 ? 'word' : 'words'} updated`)
        if (action === 'markImportant') {
          pages.patchWords(wordIds, (word) => ({ ...word, isImportant: true }))
        } else if (action === 'unmarkImportant') {
          pages.patchWords(wordIds, (word) => ({ ...word, isImportant: false }))
        } else if (action === 'markKnown') {
          pages.patchWords(wordIds, (word) => ({ ...word, knownStatus: 'known' }))
        } else if (action === 'markUnknown') {
          pages.patchWords(wordIds, (word) => ({ ...word, knownStatus: 'unknown' }))
        } else if (
          action === 'deleteAll' ||
          action === 'smartDelete' ||
          action === 'removeFromSection'
        ) {
          pages.removeWords(wordIds)
        } else if (action === 'move' && scope.scope !== 'all') {
          pages.removeWords(wordIds)
        }
        return true
      } catch {
        notify('That did not work. Please try again.')
        return false
      }
    },
    [profile, pages, scope.scope, notify],
  )

  const selectedIds = useMemo(() => [...selected], [selected])

  const allSelected = selectedIds.length > 0 && selectedIds.length === pages.words.length && !pages.hasMore

  const selectAll = useCallback(async () => {
    if (allSelected) {
      setSelected(new Set())
      return
    }
    try {
      const result = await pages.loadAll()
      // Another drain (auto-load) or a query change beat us to it: selecting
      // from a stale result would check words from a list that is gone.
      if (result.cancelled) return
      setSelected(new Set(result.words.map((word) => word.id)))
      if (result.truncated) notify('Selected the first 10,000 words.')
    } catch {
      notify('Could not load all words. Try again.')
    }
  }, [allSelected, pages, notify])

  const setMain = useCallback(
    async (word: StoredWord, index: number) => {
      if (!profile) return
      const meanings = word.meanings.map((meaning, i) => ({ ...meaning, isMain: i === index }))
      pages.patchWords([word.id], (current) => ({ ...current, meanings }))
      try {
        await updateWord(profile.id, word.id, { ...word, meanings } as Word)
      } catch {
        notify('Could not change the main meaning.')
      }
    },
    [profile, pages, notify],
  )

  const disabledSectionIds = useMemo(() => {
    if (selectedIds.length === 0) return []
    const links = new Map(pages.words.map((word) => [word.id, word.sectionIds] as const))
    return sections
      .filter((section) => selectedIds.every((id) => links.get(id)?.includes(section.id)))
      .map((section) => section.id)
  }, [selectedIds, pages.words, sections])

  const runAndClose = useCallback(
    async (action: WordAction['action'], wordIds: string[], extra?: Record<string, unknown>) => {
      const done = await run(action, wordIds, extra)
      if (done && ['deleteAll', 'move', 'copy', 'smartDelete'].includes(action)) {
        setSelected(new Set())
        setSelectMode(false)
      }
      return done
    },
    [run],
  )

  async function openDuplicates() {
    if (!profile) return
    setDuplicatesOpen(true)
    setDuplicates(null)
    setDuplicateKeep({})
    try {
      const groups = await findDuplicates(profile.id)
      setDuplicates(groups)
      const keep: Record<string, string> = {}
      for (const group of groups) {
        const oldest = [...group.words].sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0]
        if (oldest) keep[group.key] = oldest.id
      }
      setDuplicateKeep(keep)
    } catch {
      setDuplicates([])
    }
  }

  async function removeDuplicates() {
    if (!profile || !duplicates || duplicatesBusy) return
    const removable = duplicates.flatMap((group) =>
      group.words.filter((word) => word.id !== duplicateKeep[group.key]).map((word) => word.id),
    )
    if (!removable.length) return
    setDuplicatesBusy(true)
    try {
      for (const id of removable) await deleteWord(profile.id, id)
      setStatus(`Removed ${removable.length} duplicate${removable.length === 1 ? '' : 's'}.`)
      setDuplicates((current) =>
        current
          ? current
              .map((group) => ({
                ...group,
                words: group.words.filter((word) => !removable.includes(word.id)),
              }))
              .filter((group) => group.words.length > 1)
          : current,
      )
      resetPages()
    } catch {
      setStatus('Not every duplicate could be deleted. Try again.')
    } finally {
      setDuplicatesBusy(false)
    }
  }

  const filtered = activeFilterCount(filters) > 0

  const handleCardAction = useCallback(function handleCardAction(
    action: WordCardAction,
    word: StoredWord,
  ) {
    switch (action) {
      case 'more':
        setMenuWord(word)
        return
      case 'edit':
        router.push(`/words/${word.id}`)
        return
      case 'regenerate':
        setMenuWord(null)
        setAiFill({ task: 'regenerate', word })
        return
      case 'deriveNoun':
        setMenuWord(null)
        setAiFill({ task: 'derive_noun_from_verb', word })
        return
      case 'deriveVerb':
        setMenuWord(null)
        setAiFill({ task: 'derive_verb_from_noun', word })
        return
      case 'star':
        void run(word.isImportant ? 'unmarkImportant' : 'markImportant', [word.id])
        return
      case 'known':
        void run(word.knownStatus === 'known' ? 'markUnknown' : 'markKnown', [word.id])
        return
      case 'move':
        setMenuWord(null)
        setPicker({ mode: 'move', wordIds: [word.id], disabledSectionIds: word.sectionIds })
        return
      case 'copyToSection':
        setMenuWord(null)
        setPicker({ mode: 'copy', wordIds: [word.id], disabledSectionIds: word.sectionIds })
        return
      case 'removeFromSection':
        setMenuWord(null)
        if (scope.scope === 'section') {
          void run('removeFromSection', [word.id], { currentSectionId: scope.id })
        }
        return
      case 'smartDelete':
      case 'deleteAll':
        setMenuWord(null)
        setConfirm({ action, wordIds: [word.id], lemma: word.lemma })
        return
      case 'copyWord':
        setMenuWord(null)
        void Clipboard.setStringAsync(wordAsText(word)).then(() =>
          notify(`Copied ${word.lemma}`),
        )
        return
    }
  }, [notify, run, scope])

  const toggleSelect = useCallback((id: string) => {
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  const renderWord = useCallback(
    ({ item }: { item: StoredWord }) => (
      <WordCard
        word={item}
        showPersian={settings.showPersian}
        selectMode={selectMode}
        selected={selected.has(item.id)}
        inSection={scope.scope === 'section'}
        onToggleSelect={toggleSelect}
        onAction={handleCardAction}
        onSetMain={setMain}
      />
    ),
    [settings.showPersian, selectMode, selected, scope.scope, toggleSelect, handleCardAction, setMain],
  )

  // Title, category rail, search and status scroll away with the words —
  // the whole page is one list, exactly as it was in the old ScrollView.
  const listHeader = (
    <>
      <PageHeader
        title="Library"
        actions={
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            {settings.showDuplicates ? (
              <Button
                title="Duplicates"
                variant="outline"
                small
                icon={<Copy size={16} color={theme.colors.text} />}
                onPress={() => void openDuplicates()}
              />
            ) : null}
          </View>
        }
      />

      <ScopeRail categories={categories} sections={sections} scope={scope} onSelect={chooseScope} />

      <View style={{ marginTop: 12, marginBottom: 12, gap: 8 }}>
        <SearchField
          value={filters.q}
          onChange={(q) => setFilters((current) => ({ ...current, q }))}
        />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <View style={{ flex: 1 }}>
            <SegmentedControl
              options={SORT_OPTIONS}
              value={sort}
              onChange={(value) => setSort(value as SortOrder)}
            />
          </View>
          <Button
            title={filtered ? `Filters · ${activeFilterCount(filters)}` : 'Filters'}
            variant="outline"
            small
            icon={<Funnel size={16} color={theme.colors.text} />}
            onPress={() => setFilterOpen(true)}
          />
        </View>
      </View>

    </>
  )

  if (!profile) return null

  return (
    <View style={{ flex: 1 }}>
      <Page scroll={false} aboveNav={false}>
        <FlatList
          style={{ flex: 1 }}
          showsVerticalScrollIndicator={false}
          automaticallyAdjustKeyboardInsets
          keyboardShouldPersistTaps="handled"
          data={pages.words}
          keyExtractor={(word) => word.id}
          renderItem={renderWord}
          ListHeaderComponent={listHeader}
          ItemSeparatorComponent={WordSeparator}
          contentContainerStyle={{
            flexGrow: 1,
            paddingBottom: tabBarHeight(insets.bottom) + (selectMode ? 96 : 8),
          }}
          initialNumToRender={8}
          maxToRenderPerBatch={6}
          windowSize={9}
          onEndReachedThreshold={0.6}
          onEndReached={() => {
            if (pages.hasMore && !pages.fetchingMore) void pages.loadMore()
          }}
          ListEmptyComponent={
            pages.loading ? (
              <Pulse>
                <View style={{ gap: 8 }}>
                  {[0, 1, 2].map((index) => (
                    <Card key={index}>
                      <View style={{ height: 18, width: '45%', borderRadius: 6, backgroundColor: theme.colors.surface2 }} />
                      <View style={{ height: 14, width: '75%', borderRadius: 6, backgroundColor: theme.colors.surface2, marginTop: 10 }} />
                      <View style={{ height: 14, width: '55%', borderRadius: 6, backgroundColor: theme.colors.surface2, marginTop: 8 }} />
                    </Card>
                  ))}
                </View>
              </Pulse>
            ) : pages.error ? (
              <Card style={{ alignItems: 'center', paddingVertical: 32, gap: 10 }}>
                <AppText size="md" weight="600">
                  Could not load your words.
                </AppText>
                <Button title="Try again" variant="outline" onPress={() => pages.refetch()} />
              </Card>
            ) : (
              <Card style={{ alignItems: 'center', paddingVertical: 32, gap: 10 }}>
                <AppText size="md" weight="600" center>
                  {filtered ? 'No words match these filters' : 'Nothing here yet'}
                </AppText>
                {filtered ? (
                  <Button
                    title="Clear filters"
                    variant="outline"
                    onPress={() => setFilters({ ...EMPTY_FILTERS, q: filters.q })}
                  />
                ) : null}
              </Card>
            )
          }
          ListFooterComponent={
            pages.words.length === 0 ? <View /> : (
              <View style={{ alignItems: 'center', paddingVertical: 10, gap: 10 }}>
                {pages.hasMore ? (
                  <Button
                    title={pages.fetchingMore ? 'Loading…' : 'Load more'}
                    variant="outline"
                    loading={pages.fetchingMore}
                    onPress={() => void pages.loadMore()}
                  />
                ) : null}
                <AppText size="sm" muted>
                  {(pages.total ?? pages.words.length).toLocaleString()}{' '}
                  {(pages.total ?? pages.words.length) === 1 ? 'word' : 'words'}
                </AppText>
              </View>
            )
          }
        />
      </Page>

      {!selectMode ? (
        <LibraryFab
          hasWords={pages.words.length > 0}
          onAddAi={() => setAiOpen(true)}
          onAddManual={() => router.push('/words/new')}
          onSelect={() => setSelectMode(true)}
        />
      ) : null}

      {/* Viewport-pinned status toast: in the list header it was invisible
          mid-list and shoved the content down whenever it appeared. */}
      {status && !selectMode ? (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: 16,
            right: 16,
            bottom: tabBarHeight(insets.bottom) + 8,
            alignItems: 'center',
            paddingRight: 72,
          }}
        >
          <View
            style={{
              borderRadius: 999,
              borderWidth: 1,
              borderColor: theme.colors.border,
              backgroundColor: theme.colors.surface,
              paddingHorizontal: 14,
              paddingVertical: 7,
            }}
          >
            <AppText size="sm" weight="600" center>
              {status}
            </AppText>
          </View>
        </View>
      ) : null}

      {selectMode ? (
        <View
          style={{
            position: 'absolute',
            left: 10,
            right: 10,
            bottom: tabBarHeight(insets.bottom) + 8,
            borderRadius: theme.radius.card,
            borderWidth: 1,
            borderColor: theme.colors.border,
            backgroundColor: theme.colors.surface,
            padding: 10,
            gap: 8,
            shadowColor: '#000',
            shadowOpacity: 0.18,
            shadowRadius: 12,
            shadowOffset: { width: 0, height: 4 },
            elevation: 4,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <AppText size="sm" weight="600" style={{ flex: 1 }}>
              {status ?? `${selectedIds.length} of ${pages.words.length} selected`}
            </AppText>
            <Button
              title={allSelected ? 'None' : 'All'}
              variant="ghost"
              small
              loading={pages.isLoadingAll}
              onPress={() => void selectAll()}
            />
            <IconButton
              icon={<X size={18} color={theme.colors.text} />}
              accessibilityLabel="Leave select mode"
              size={34}
              onPress={() => {
                setSelectMode(false)
                setSelected(new Set())
              }}
            />
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 7 }}>
            <Button title="Unstar" variant="soft" small onPress={() => void runAndClose('unmarkImportant', selectedIds)} disabled={selectedIds.length === 0} />
            <Button title="Learning" variant="soft" small onPress={() => void runAndClose('markUnknown', selectedIds)} disabled={selectedIds.length === 0} />
            <Button title="Known" variant="soft" small onPress={() => void runAndClose('markKnown', selectedIds)} disabled={selectedIds.length === 0} />
            <Button title="Star" variant="soft" small onPress={() => void runAndClose('markImportant', selectedIds)} disabled={selectedIds.length === 0} />
            {scope.scope !== 'all' ? (
              <Button
                title="Move"
                variant="soft"
                small
                disabled={selectedIds.length === 0 || sections.length === 0}
                onPress={() =>
                  setPicker({ mode: 'move', wordIds: selectedIds, disabledSectionIds })
                }
              />
            ) : null}
            <Button
              title="Copy"
              variant="soft"
              small
              disabled={selectedIds.length === 0 || sections.length === 0}
              onPress={() => setPicker({ mode: 'copy', wordIds: selectedIds, disabledSectionIds })}
            />
            {scope.scope !== 'all' ? (
              <Button
                title="Smart delete"
                variant="soft"
                small
                disabled={selectedIds.length === 0}
                onPress={() => setConfirm({ action: 'smartDelete', wordIds: selectedIds })}
              />
            ) : null}
            <Button
              title="Delete"
              variant="danger"
              small
              disabled={selectedIds.length === 0}
              onPress={() => setConfirm({ action: 'deleteAll', wordIds: selectedIds })}
            />
          </ScrollView>
        </View>
      ) : null}

      <FilterSheet
        visible={filterOpen}
        filters={filters}
        onClose={() => setFilterOpen(false)}
        onChange={setFilters}
        onClear={() => setFilters({ ...EMPTY_FILTERS, q: filters.q })}
      />

      <AiWordSheet
        visible={aiOpen}
        onClose={() => setAiOpen(false)}
        mode="save"
        task="generate"
        sectionIds={scope.scope === 'section' ? [scope.id] : []}
        categoryIds={scope.scope === 'category' ? [scope.id] : []}
        onSaved={(count) => {
          notify(`Added ${count} ${count === 1 ? 'word' : 'words'}`)
          resetPages()
        }}
      />

      <AiWordSheet
        visible={aiFill !== null}
        onClose={() => setAiFill(null)}
        mode="fill"
        task={aiFill?.task ?? 'regenerate'}
        initial={aiFill?.word.lemma ?? ''}
        initialType={
          aiFill?.task === 'regenerate'
            ? aiFill.word.type
            : aiFill?.task === 'derive_noun_from_verb'
              ? 'noun'
              : 'verb'
        }
        onFill={(word) => {
          if (!aiFill) return
          const source = aiFill.word
          const merged = {
            ...word,
            cefrLevel: source.cefrLevel,
            isImportant: source.isImportant,
            knownStatus: source.knownStatus,
            notes: source.notes,
          } as Word
          if (aiFill.task === 'regenerate' && profile) {
            void updateWord(profile.id, source.id, merged)
              .then(() => {
                notify('Regenerated')
                resetPages()
              })
              .catch(() => notify('That did not work. Please try again.'))
            return
          }
          if (profile) {
            const scope = cachedScope(profile.id)
            void createWord(
              profile.id,
              word,
              scope.scope === 'section' ? [scope.id] : [],
              scope.scope === 'category' ? [scope.id] : [],
            )
              .then(() => {
                notify('Created')
                resetPages()
              })
              .catch(() => notify('That did not work. Please try again.'))
          }
        }}
      />

      <Sheet
        visible={menuWord !== null}
        onClose={() => setMenuWord(null)}
        title={menuWord?.lemma ?? 'Word'}
        height={82}
      >
        {menuWord ? (
          <View>
            <MenuRow icon={<PencilSimple size={17} color={theme.colors.text} />} label="Edit" onPress={() => { setMenuWord(null); router.push(`/words/${menuWord.id}`) }} />
            <MenuRow icon={<Sparkle size={17} weight="bold" color={theme.colors.text} />} label="Regenerate with AI" onPress={() => handleCardAction('regenerate', menuWord)} />
            <MenuRow icon={<Star size={17} color={theme.colors.text} />} label={menuWord.isImportant ? 'Mark unimportant' : 'Mark important'} onPress={() => { setMenuWord(null); void run(menuWord.isImportant ? 'unmarkImportant' : 'markImportant', [menuWord.id]) }} />
            <MenuRow icon={menuWord.knownStatus === 'known' ? <Circle size={17} color={theme.colors.text} /> : <CheckCircle size={17} color={theme.colors.text} />} label={menuWord.knownStatus === 'known' ? 'Mark unknown' : 'Mark known'} onPress={() => { setMenuWord(null); void run(menuWord.knownStatus === 'known' ? 'markUnknown' : 'markKnown', [menuWord.id]) }} />
            {scope.scope !== 'all' ? (
              <MenuRow icon={<ArrowsLeftRight size={17} color={theme.colors.text} />} label="Move to section" onPress={() => handleCardAction('move', menuWord)} />
            ) : null}
            <MenuRow icon={<ListPlus size={17} color={theme.colors.text} />} label="Copy to section" onPress={() => handleCardAction('copyToSection', menuWord)} />
            {scope.scope === 'section' ? (
              <MenuRow icon={<X size={17} color={theme.colors.text} />} label="Remove from this section" onPress={() => handleCardAction('removeFromSection', menuWord)} />
            ) : null}
            <MenuRow icon={<TrashSimple size={17} color={theme.colors.text} />} label="Smart delete" onPress={() => handleCardAction('smartDelete', menuWord)} />
            <MenuRow icon={<Trash size={17} color={theme.colors.dangerStrong} />} label="Delete everywhere" danger onPress={() => handleCardAction('deleteAll', menuWord)} />
            {menuWord.type === 'verb' ? (
              <MenuRow icon={<PlusCircle size={17} color={theme.colors.text} />} label="Create noun from this verb" onPress={() => handleCardAction('deriveNoun', menuWord)} />
            ) : null}
            {menuWord.type === 'noun' ? (
              <MenuRow icon={<PlusCircle size={17} color={theme.colors.text} />} label="Create verb from this noun" onPress={() => handleCardAction('deriveVerb', menuWord)} />
            ) : null}
            <MenuRow icon={<ClipboardText size={17} color={theme.colors.text} />} label="Copy word" onPress={() => handleCardAction('copyWord', menuWord)} />
          </View>
        ) : null}
      </Sheet>

      <SectionPicker
        visible={picker !== null}
        categories={categories}
        sections={sections}
        title={picker?.mode === 'copy' ? 'Copy to sections' : 'Move to section'}
        disabledSectionIds={picker?.disabledSectionIds}
        onClose={() => setPicker(null)}
        onPick={
          picker?.mode === 'move'
            ? (targetSectionId) => {
                void runAndClose('move', picker.wordIds, {
                  targetSectionId,
                  currentSectionId: scope.scope === 'section' ? scope.id : undefined,
                  currentCategoryId: scope.scope === 'category' ? scope.id : undefined,
                })
                setPicker(null)
              }
            : undefined
        }
        onPickMultiple={
          picker?.mode === 'copy'
            ? (targetSectionIds) => {
                void runAndClose('copy', picker.wordIds, { targetSectionIds })
                setPicker(null)
              }
            : undefined
        }
        confirmLabel="Copy"
      />

      <Dialog
        visible={confirm !== null}
        onClose={() => setConfirm(null)}
        title={
          confirm?.lemma
            ? `${confirm.action === 'smartDelete' ? 'Smart delete' : 'Delete'} ${confirm.lemma}?`
            : `${confirm?.action === 'smartDelete' ? 'Smart delete' : 'Delete'} ${confirm?.wordIds.length ?? 0} words?`
        }
        description="This cannot be undone."
        footer={
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button title="Cancel" variant="outline" onPress={() => setConfirm(null)} style={{ flex: 1 }} />
            <Button
              title={confirm?.action === 'smartDelete' ? 'Smart delete' : 'Delete'}
              variant="danger"
              onPress={() => {
                if (!confirm) return
                const extra =
                  confirm.action === 'smartDelete'
                    ? {
                        currentSectionId: scope.scope === 'section' ? scope.id : undefined,
                        currentCategoryId: scope.scope === 'category' ? scope.id : undefined,
                      }
                    : undefined
                void runAndClose(confirm.action, confirm.wordIds, extra)
                setConfirm(null)
              }}
              style={{ flex: 1 }}
            />
          </View>
        }
      />

      <Sheet
        visible={duplicatesOpen}
        onClose={() => setDuplicatesOpen(false)}
        title="Duplicate words"
        height={85}
        footer={
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button title="Close" variant="outline" onPress={() => setDuplicatesOpen(false)} style={{ flex: 1 }} />
            <Button
              title={duplicatesBusy ? 'Deleting…' : 'Delete duplicates'}
              variant="danger"
              loading={duplicatesBusy}
              disabled={!duplicates || duplicatesBusy}
              onPress={() => void removeDuplicates()}
              style={{ flex: 1 }}
            />
          </View>
        }
      >
        {duplicates === null ? (
          <View style={{ alignItems: 'center', paddingVertical: 30 }}>
            <ActivityIndicator color={theme.colors.accent} />
          </View>
        ) : duplicates.length === 0 ? (
          <AppText muted center style={{ paddingVertical: 24 }}>
            No duplicates found.
          </AppText>
        ) : (
          <View style={{ gap: 12 }}>
            {duplicates.map((group) => (
              <View
                key={group.key}
                style={{
                  borderRadius: theme.radius.control,
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                  padding: 10,
                  gap: 5,
                }}
              >
                <AppText size="sm" weight="700">
                  {group.lemma} <AppText size="sm" muted>· {group.words.length} copies</AppText>
                </AppText>
                {group.words.map((word) => {
                  const kept = duplicateKeep[group.key] === word.id
                  return (
                    <Pressable
                      key={word.id}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: kept }}
                      onPress={() =>
                        setDuplicateKeep((current) => ({ ...current, [group.key]: word.id }))
                      }
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 8,
                        paddingVertical: 6,
                      }}
                    >
                      <View
                        style={{
                          width: 16,
                          height: 16,
                          borderRadius: 999,
                          borderWidth: 2,
                          borderColor: kept ? theme.colors.accent : theme.colors.borderStrong,
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        {kept ? (
                          <View
                            style={{
                              width: 7,
                              height: 7,
                              borderRadius: 999,
                              backgroundColor: theme.colors.accent,
                            }}
                          />
                        ) : null}
                      </View>
                      <AppText size="sm" style={{ flex: 1 }}>
                        {word.type === 'noun' ? `${word.details.article} ` : ''}
                        {word.lemma}{' '}
                        <AppText size="sm" muted>
                          · {word.type} · {new Date(word.createdAt).toLocaleDateString()}
                        </AppText>
                      </AppText>
                      <AppText size="xs" muted>
                        {kept ? 'Keep' : 'Delete'}
                      </AppText>
                    </Pressable>
                  )
                })}
              </View>
            ))}
          </View>
        )}
      </Sheet>
    </View>
  )
}

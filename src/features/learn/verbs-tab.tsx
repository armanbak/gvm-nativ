import { useEffect, useMemo, useState } from 'react'
import { ActivityIndicator, Modal, Pressable, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { CaretDown, SquaresFour } from 'phosphor-react-native'
import { verbGroupKey, type Category, type Section, type StoredWord } from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { AppText } from '@/components/ui/text'
import { Section as Card } from '@/components/ui/layout'
import { Button } from '@/components/ui/button'
import { WordCard } from '@/features/words/word-content'
import { useWordActions } from '@/features/words/word-actions'
import { useWordPages } from '@/features/library/use-word-pages'
import { aboveTabBar } from '@/theme/chrome'

interface Group {
  key: string
  label: string
  words: StoredWord[]
}

function isVerb(word: StoredWord): word is Extract<StoredWord, { type: 'verb' }> {
  return word.type === 'verb'
}

/** Every verb as its library card, under collapsible base-form groups. */
export function VerbsTab({
  userId,
  categories,
  sections,
}: {
  userId: string
  categories: Category[]
  sections: Section[]
}) {
  const { theme, settings, dataVersion } = useApp()
  const insets = useSafeAreaInsets()
  const pages = useWordPages(userId, {}, 200, dataVersion)
  const { loadAll } = pages
  // Drain every page: the first 200 words alone silently dropped later verbs.
  useEffect(() => {
    void loadAll()
  }, [loadAll])
  const [status, setStatus] = useState<string | null>(null)
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())

  useEffect(() => {
    if (!status) return
    const timer = setTimeout(() => setStatus(null), 3000)
    return () => clearTimeout(timer)
  }, [status])

  const actions = useWordActions({
    userId,
    categories,
    sections,
    onChanged: pages.refetch,
    onPatch: pages.patchWords,
    onRemove: pages.removeWords,
    notify: setStatus,
  })

  // Lone verbs have no family to show: only base forms with two or more verbs.
  const groups = useMemo<Group[]>(() => {
    const byKey = new Map<string, StoredWord[]>()
    for (const word of pages.words.filter(isVerb)) {
      const key = verbGroupKey(word.lemma, word.details.mainVerb, word.details.isSeparable)
      byKey.set(key, [...(byKey.get(key) ?? []), word])
    }
    return [...byKey.entries()]
      .map(([label, words]) => ({ key: label, label, words }))
      .filter((group) => group.words.length > 1)
      .sort((a, b) => b.words.length - a.words.length || a.label.localeCompare(b.label))
  }, [pages.words])
  const hasVerbs = useMemo(() => pages.words.some(isVerb), [pages.words])

  function toggle(key: string) {
    setOpen((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  if (pages.loading) {
    return (
      <View style={{ alignItems: 'center', paddingVertical: 56 }}>
        <ActivityIndicator size="large" color={theme.colors.accent} />
      </View>
    )
  }

  if (pages.error && pages.words.length === 0) {
    return (
      <Card style={{ alignItems: 'center', paddingVertical: 28, gap: 10 }}>
        <AppText size="md" weight="600" color={theme.colors.danger}>
          Your verbs could not be loaded.
        </AppText>
        <Button title="Try again" variant="outline" onPress={() => pages.refetch()} />
      </Card>
    )
  }

  if (groups.length === 0) {
    return (
      <>
        <Card style={{ alignItems: 'center', paddingVertical: 30, gap: 10 }}>
          <SquaresFour size={30} color={theme.colors.textMuted} />
          <AppText size="md" weight="700" center>
            {hasVerbs ? 'No verb groups yet' : 'No verbs yet'}
          </AppText>
        </Card>
        {actions.node}
      </>
    )
  }

  return (
    <View style={{ gap: 12 }}>
      {groups.map((group) => {
        const expanded = open.has(group.key)
        return (
          <Card key={group.key} style={{ gap: 0 }}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded }}
              onPress={() => toggle(group.key)}
              style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingVertical: 6 }}
            >
              <AppText size="lg" weight="700" style={{ flex: 1 }}>
                {group.label}
              </AppText>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <AppText size="xs" weight="700" muted style={{ letterSpacing: 0.6, textTransform: 'uppercase' }}>
                  {group.words.length} verbs
                </AppText>
                <CaretDown
                  size={17}
                  weight="bold"
                  color={theme.colors.textMuted}
                  style={{ transform: [{ rotate: expanded ? '180deg' : '0deg' }] }}
                />
              </View>
            </Pressable>
            {expanded ? (
              <View
                style={{
                  marginTop: 6,
                  paddingTop: 6,
                  borderTopWidth: 1,
                  borderTopColor: theme.colors.border,
                  gap: 9,
                }}
              >
                {group.words.map((word) => (
                  <WordCard
                    key={word.id}
                    word={word}
                    showPersian={settings.showPersian}
                    selectMode={false}
                    selected={false}
                    inSection={false}
                    onAction={actions.onCardAction}
                    onSetMain={actions.onSetMain}
                  />
                ))}
              </View>
            ) : null}
          </Card>
        )
      })}

      {actions.node}

      {/* Viewport-pinned toast: an absolute pill inside the scroll content
          landed at the very end of the list, off-screen mid-list. */}
      <Modal
        visible={!!status}
        transparent
        animationType="fade"
        onRequestClose={() => setStatus(null)}
      >
        <View
          pointerEvents="none"
          style={{
            flex: 1,
            justifyContent: 'flex-end',
            paddingHorizontal: 16,
            paddingBottom: aboveTabBar(insets.bottom) + 8,
          }}
        >
          <View
            style={{
              borderRadius: 999,
              borderWidth: 1,
              borderColor: theme.colors.border,
              backgroundColor: theme.colors.surface,
              paddingHorizontal: 16,
              paddingVertical: 9,
              alignItems: 'center',
            }}
          >
            <AppText size="sm" weight="600" center>
              {status}
            </AppText>
          </View>
        </View>
      </Modal>
    </View>
  )
}

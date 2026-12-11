import { useCallback, useState } from 'react'
import { ActivityIndicator, View } from 'react-native'
import { useFocusEffect } from 'expo-router'
import type { Category, Section } from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { useRefreshAfterSync } from '@/state/use-refresh-after-sync'
import { Page, PageHeader } from '@/components/ui/layout'
import { SegmentedControl } from '@/components/ui/field'
import { listCategories, listSections } from '@/lib/words'
import { loadScope, type BrowsedScope } from '@/lib/scope'
import { PracticeTab } from './practice-tab'
import { QuizTab } from './quiz-tab'
import { VerbsTab } from './verbs-tab'
import { FocusHeaderChip } from '@/features/focus/focus-header-chip'

const TABS = [
  { value: 'practice', label: 'Practice' },
  { value: 'quiz', label: 'Quiz' },
  { value: 'verbs', label: 'Verbs' },
] as const

type LearnTab = (typeof TABS)[number]['value']

/** Practice, quiz and verb groups in one place. */
export function LearnScreen() {
  const { profile, theme } = useApp()
  const [tab, setTab] = useState<LearnTab>('practice')
  const [categories, setCategories] = useState<Category[]>([])
  const [sections, setSections] = useState<Section[]>([])
  const [scope, setScope] = useState<BrowsedScope>({ scope: 'all' })
  const [ready, setReady] = useState(false)

  const reload = useCallback(async () => {
    if (!profile) {
      setReady(true)
      return
    }
    try {
      const [nextCategories, nextSections, stored] = await Promise.all([
        listCategories(profile.id),
        listSections(profile.id),
        loadScope(profile.id),
      ])
      setCategories(nextCategories)
      setSections(nextSections)
      // A deleted place falls back to everything instead of an empty session.
      if (stored.scope === 'section' && !nextSections.some((section) => section.id === stored.id)) {
        setScope({ scope: 'all' })
      } else if (
        stored.scope === 'category' &&
        !nextCategories.some((category) => category.id === stored.id)
      ) {
        setScope({ scope: 'all' })
      } else {
        setScope(stored)
      }
    } finally {
      setReady(true)
    }
  }, [profile])

  useFocusEffect(
    useCallback(() => {
      void reload()
    }, [reload]),
  )
  useRefreshAfterSync(reload)

  return (
    <Page>
      <PageHeader title="Learn" actions={<FocusHeaderChip />} />

      <View style={{ alignSelf: 'flex-start', marginBottom: 14 }}>
        <SegmentedControl
          options={TABS.map((entry) => ({ value: entry.value, label: entry.label }))}
          value={tab}
          onChange={(value) => setTab(value as LearnTab)}
        />
      </View>

      {!profile || !ready ? (
        <View style={{ alignItems: 'center', paddingVertical: 56 }}>
          <ActivityIndicator size="large" color={theme.colors.accent} />
        </View>
      ) : tab === 'practice' ? (
        <PracticeTab
          userId={profile.id}
          scope={scope}
          categories={categories}
          sections={sections}
        />
      ) : tab === 'quiz' ? (
        <QuizTab
          userId={profile.id}
          scope={scope}
          categories={categories}
          sections={sections}
        />
      ) : (
        <VerbsTab userId={profile.id} categories={categories} sections={sections} />
      )}
    </Page>
  )
}

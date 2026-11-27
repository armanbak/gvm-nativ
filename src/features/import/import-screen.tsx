import { useState } from 'react'
import { View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { Page, PageHeader } from '@/components/ui/layout'
import { SegmentedControl } from '@/components/ui/field'
import { AiJsonPanel } from './ai-json-panel'
import { BackupPanel } from './backup-panel'
import { ExportPanel } from './export-panel'
import { WordListPanel } from './word-list-panel'

const TABS = [
  { value: 'ai', label: 'AI answer' },
  { value: 'list', label: 'Word list' },
  { value: 'backup', label: 'Backup file' },
] as const

type ImportTab = (typeof TABS)[number]['value']

const TAB_IDS = new Set<string>(TABS.map((tab) => tab.value))

/** Import and export hub: three ways in, two ways out. */
export function ImportScreen() {
  const params = useLocalSearchParams<{ tab?: string }>()
  const requested = typeof params.tab === 'string' ? params.tab : 'ai'
  const [tab, setTab] = useState<ImportTab>(
    TAB_IDS.has(requested) ? (requested as ImportTab) : 'ai',
  )
  const [lastRequested, setLastRequested] = useState(requested)

  // A link can open this screen on a specific tab (for example Restore backup).
  if (requested !== lastRequested) {
    setLastRequested(requested)
    if (TAB_IDS.has(requested)) setTab(requested as ImportTab)
  }

  function selectTab(value: ImportTab): void {
    setTab(value)
    router.setParams({ tab: value })
  }

  return (
    <Page>
      <PageHeader title="Import & export" />

      <View style={{ gap: 14 }}>
        <ExportPanel />

        <SegmentedControl
          options={TABS.map((entry) => ({ value: entry.value, label: entry.label }))}
          value={tab}
          onChange={(value) => selectTab(value as ImportTab)}
          label="Import method"
        />

        {tab === 'ai' ? <AiJsonPanel /> : null}
        {tab === 'list' ? <WordListPanel /> : null}
        {tab === 'backup' ? <BackupPanel /> : null}
      </View>
    </Page>
  )
}

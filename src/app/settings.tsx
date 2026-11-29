import { ScrollView, View } from 'react-native'
import { useLocalSearchParams, router } from 'expo-router'
import { StackPage } from '@/components/ui/stack-page'
import { SegmentedControl } from '@/components/ui/field'
import { AppearanceSection } from '@/features/settings/appearance-section'
import { NavigationSection } from '@/features/settings/navigation-section'
import { AiSection } from '@/features/settings/ai-section'
import { PlayerSection } from '@/features/settings/player-section'
import { ReadingSection } from '@/features/settings/reading-section'
import { AccountSection } from '@/features/settings/account-section'

const TABS = [
  { value: 'interface', label: 'Interface' },
  { value: 'navigation', label: 'Navigation' },
  { value: 'ai', label: 'AI' },
  { value: 'player', label: 'Player' },
  { value: 'read', label: 'Read' },
  { value: 'account', label: 'Account' },
] as const

type SettingsTab = (typeof TABS)[number]['value']

const TAB_IDS = new Set<string>(TABS.map((tab) => tab.value))

/** User preferences, split into interface, AI, player, reading and account. */
export default function SettingsScreen() {
  const params = useLocalSearchParams<{ tab?: string }>()
  const requested = typeof params.tab === 'string' ? params.tab : 'interface'
  const tab: SettingsTab = TAB_IDS.has(requested) ? (requested as SettingsTab) : 'interface'

  function selectTab(value: SettingsTab): void {
    router.setParams({ tab: value })
  }

  return (
    <StackPage title="Settings" scroll={false} showSettings={false} background>
      <View style={{ marginBottom: 12 }}>
        <SegmentedControl
          options={TABS.map((item) => ({ value: item.value, label: item.label }))}
          value={tab}
          onChange={(value) => selectTab(value as SettingsTab)}
          label="Settings section"
        />
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ gap: 14, paddingBottom: 28 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {tab === 'interface' ? <AppearanceSection /> : null}
        {tab === 'navigation' ? <NavigationSection /> : null}
        {tab === 'ai' ? <AiSection /> : null}
        {tab === 'player' ? <PlayerSection /> : null}
        {tab === 'read' ? <ReadingSection /> : null}
        {tab === 'account' ? <AccountSection /> : null}
      </ScrollView>
    </StackPage>
  )
}

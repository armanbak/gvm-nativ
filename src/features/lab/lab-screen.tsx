import { useCallback, useRef, useState, type ComponentRef } from 'react'
import { Pressable, ScrollView, View } from 'react-native'
import { useFocusEffect } from 'expo-router'
import { ClockCounterClockwise, Trash } from 'phosphor-react-native'
import { useApp } from '@/state/app-provider'
import { useRefreshAfterSync } from '@/state/use-refresh-after-sync'
import { Page, PageHeader, Section as Card } from '@/components/ui/layout'
import { AppText } from '@/components/ui/text'
import { IconButton } from '@/components/ui/button'
import { SegmentedControl } from '@/components/ui/field'
import {
  clearLabHistory,
  directionLabelFor,
  loadLabHistory,
  recordLabHistory,
  type LabHistoryEntry,
} from './lab-utils'
import { MorphTab } from './morph-tab'
import { FaDeTab } from './fade-tab'
import { AdjTab } from './adj-tab'
import { CompareTab } from './compare-tab'

const TABS = [
  { value: 'morph', label: 'Verb ⇄ Noun' },
  { value: 'fade', label: 'Fa → De' },
  { value: 'adjective', label: '⇄ Adjective' },
  { value: 'compare', label: 'Vergleich' },
] as const

type LabTab = (typeof TABS)[number]['value']

/**
 * Word Lab: morph German words between verbs and nouns, derive adjectives,
 * compare confusable words, or start from Persian.
 */
export function LabScreen() {
  const { profile, settings, theme } = useApp()
  const [tab, setTab] = useState<LabTab>('morph')
  const [history, setHistory] = useState<LabHistoryEntry[]>([])
  const [replay, setReplay] = useState<{ kind: LabHistoryEntry['kind']; source: string } | null>(null)
  const [replaySeq, setReplaySeq] = useState(0)
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null)

  const reloadHistory = useCallback(async () => {
    if (!profile) return
    setHistory(await loadLabHistory(profile.id))
  }, [profile])

  useFocusEffect(
    useCallback(() => {
      void reloadHistory()
    }, [reloadHistory]),
  )
  useRefreshAfterSync(reloadHistory)

  async function saveHistory(entry: LabHistoryEntry) {
    if (!profile) return
    setHistory(await recordLabHistory(profile.id, entry))
  }

  function replayEntry(entry: LabHistoryEntry) {
    if (entry.kind === 'fade') setTab('fade')
    else if (entry.kind === 'adjective') setTab('adjective')
    else setTab('morph')
    setReplay({ kind: entry.kind, source: entry.source })
    setReplaySeq((seq) => seq + 1)
    scrollRef.current?.scrollTo({ y: 0, animated: true })
  }

  if (!profile) return null

  return (
    <Page scrollRef={scrollRef}>
      <PageHeader title="Word Lab" />

      <View style={{ marginBottom: 14 }}>
        <SegmentedControl
          options={TABS.map((entry) => ({ value: entry.value, label: entry.label }))}
          value={tab}
          onChange={(value) => {
            setTab(value as LabTab)
            setReplay(null)
          }}
          label="Lab mode"
        />
      </View>

      {tab === 'morph' ? (
        <MorphTab
          key={replay?.kind === 'morph' ? `morph-${replaySeq}` : 'morph'}
          userId={profile.id}
          showPersian={settings.showPersian}
          defaultModel={settings.defaultModel}
          initialSource={replay?.kind === 'morph' ? replay.source : null}
          onSaved={(entry) => void saveHistory(entry)}
        />
      ) : tab === 'fade' ? (
        <FaDeTab
          key={replay?.kind === 'fade' ? `fade-${replaySeq}` : 'fade'}
          userId={profile.id}
          defaultModel={settings.defaultModel}
          initialSource={replay?.kind === 'fade' ? replay.source : null}
          onSaved={(entry) => void saveHistory(entry)}
        />
      ) : tab === 'adjective' ? (
        <AdjTab
          key={replay?.kind === 'adjective' ? `adj-${replaySeq}` : 'adj'}
          userId={profile.id}
          showPersian={settings.showPersian}
          defaultModel={settings.defaultModel}
          initialSource={replay?.kind === 'adjective' ? replay.source : null}
          onSaved={(entry) => void saveHistory(entry)}
        />
      ) : (
        <CompareTab userId={profile.id} defaultModel={settings.defaultModel} />
      )}

      {tab !== 'compare' && history.length > 0 ? (
        <Card style={{ marginTop: 12, gap: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <ClockCounterClockwise size={15} color={theme.colors.textMuted} />
              <AppText size="xs" weight="700" muted style={{ letterSpacing: 0.7, textTransform: 'uppercase' }}>
                Recent transforms
              </AppText>
            </View>
            <IconButton
              icon={<Trash size={16} color={theme.colors.textMuted} />}
              accessibilityLabel="Clear history"
              size={36}
              onPress={() => {
                void clearLabHistory(profile.id).then(() => setHistory([]))
              }}
            />
          </View>
          <View style={{ gap: 4 }}>
            {history.map((entry) => (
              <Pressable
                key={entry.id}
                accessibilityRole="button"
                onPress={() => replayEntry(entry)}
                style={({ pressed }) => ({
                  flexDirection: 'row',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  gap: 6,
                  paddingHorizontal: 8,
                  paddingVertical: 10,
                  borderRadius: theme.radius.control,
                  backgroundColor: pressed ? theme.colors.surface2 : 'transparent',
                })}
              >
                <AppText size="sm" weight="600">
                  {entry.source}
                </AppText>
                <AppText size="sm" muted>
                  →
                </AppText>
                <AppText size="sm" weight="600" color={theme.colors.accentStrong}>
                  {entry.resultLemma}
                </AppText>
                <View
                  style={{
                    borderWidth: 1,
                    borderColor: theme.colors.border,
                    borderRadius: 999,
                    paddingHorizontal: 8,
                    paddingVertical: 1,
                  }}
                >
                  <AppText size="xs" muted>
                    {directionLabelFor(entry)}
                  </AppText>
                </View>
              </Pressable>
            ))}
          </View>
        </Card>
      ) : null}
    </Page>
  )
}

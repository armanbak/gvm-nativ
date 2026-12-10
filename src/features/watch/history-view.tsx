import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { ClockCounterClockwise, Trash, YoutubeLogo } from 'phosphor-react-native'
import type { WatchHistoryItem, YoutubeVideoSummary } from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { rgba } from '@/theme/tokens'
import { AppText } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/overlay'
import { SectionHeader, HistoryRow, Pulse, WatchEmpty } from './watch-ui'

export function WatchHistoryView({
  items,
  loading,
  error,
  onPlay,
  onRemove,
  onClear,
  onOpenSearch,
}: {
  items: WatchHistoryItem[]
  loading: boolean
  error: boolean
  onPlay: (video: YoutubeVideoSummary, resumeSeconds?: number) => void
  onRemove: (item: WatchHistoryItem) => void
  onClear: () => Promise<void>
  onOpenSearch: () => void
}) {
  const { theme } = useApp()
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [clearing, setClearing] = useState(false)

  function play(item: WatchHistoryItem): void {
    onPlay(
      {
        videoId: item.videoId,
        title: item.title,
        channelId: item.channelId,
        channelTitle: item.channelTitle,
        channelAvatarUrl: null,
        thumbnailUrl: item.thumbnailUrl,
        durationText: item.durationText,
        durationSeconds: item.durationSeconds,
        viewCountText: null,
        publishedText: null,
        publishedAt: null,
      },
      item.positionSeconds,
    )
  }

  return (
    <View style={{ marginTop: 16, gap: 20 }}>
      <SectionHeader
        title="Watch history"
        description={
          loading
            ? 'Loading your resume points…'
            : `${items.length} video${items.length === 1 ? '' : 's'} synced across your devices.`
        }
        action={
          items.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: clearing }}
              disabled={clearing}
              onPress={() => setConfirmOpen(true)}
              style={({ pressed }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                gap: 8,
                minHeight: 36,
                paddingHorizontal: 8,
                opacity: clearing ? 0.45 : pressed ? 0.75 : 1,
              })}
            >
              <Trash size={16} weight="bold" color={theme.colors.textMuted} />
              <AppText size="sm" muted>
                Clear all
              </AppText>
            </Pressable>
          ) : undefined
        }
      />

      {error ? (
        <View
          style={{
            borderRadius: 16,
            borderWidth: 1,
            borderColor: rgba(theme.colors.danger, 0.3),
            backgroundColor: rgba(theme.colors.dangerSoft, 0.5),
            padding: 16,
          }}
        >
          <AppText size="sm" weight="600">
            Your watch history could not be loaded.
          </AppText>
          <AppText size="sm" muted style={{ marginTop: 2 }}>
            Check the connection and try again.
          </AppText>
        </View>
      ) : null}

      {loading ? (
        <View style={{ gap: 12 }}>
          {Array.from({ length: 4 }, (_, index) => (
            <Pulse
              key={index}
              style={{
                flexDirection: 'row',
                gap: 12,
                borderRadius: 16,
                borderWidth: 1,
                borderColor: theme.colors.border,
                backgroundColor: theme.colors.surface,
                padding: 12,
              }}
            >
              <View
                style={{
                  width: 150,
                  aspectRatio: 16 / 9,
                  flexShrink: 0,
                  borderRadius: 12,
                  backgroundColor: theme.colors.surface2,
                }}
              />
              <View style={{ flex: 1, gap: 8, paddingVertical: 4 }}>
                <View style={{ height: 16, width: '80%', borderRadius: 4, backgroundColor: theme.colors.surface2 }} />
                <View style={{ height: 12, width: '50%', borderRadius: 4, backgroundColor: theme.colors.surface2 }} />
                <View style={{ height: 12, width: '33%', borderRadius: 4, backgroundColor: theme.colors.surface2 }} />
              </View>
            </Pulse>
          ))}
        </View>
      ) : null}

      {!loading && !error && items.length === 0 ? (
        <WatchEmpty
          icon={<ClockCounterClockwise size={28} weight="duotone" color={theme.colors.accentStrong} />}
          title="Nothing watched yet"
        >
          <AppText size="sm" muted center>
            Videos you play will show up here, ready to resume where you stopped.
          </AppText>
          <View style={{ marginTop: 16 }}>
            <Button
              title="Find something to watch"
              variant="primary"
              icon={<YoutubeLogo size={18} weight="fill" />}
              onPress={onOpenSearch}
            />
          </View>
        </WatchEmpty>
      ) : null}

      {!loading && items.length > 0 ? (
        <View style={{ gap: 10 }}>
          {items.map((item) => (
            <HistoryRow
              key={item.id}
              item={item}
              onPlay={() => play(item)}
              onRemove={() => onRemove(item)}
            />
          ))}
        </View>
      ) : null}

      <Dialog
        visible={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title="Clear watch history?"
        description="This removes every resume point. Your saved videos and library groups stay untouched."
        rowFooter
        footer={
          <>
            <View style={{ flex: 1 }}>
              <Button
                title="Cancel"
                variant="outline"
                full
                onPress={() => setConfirmOpen(false)}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Button
                title={clearing ? 'Working…' : 'Clear history'}
                variant="danger"
                full
                disabled={clearing}
                onPress={() => {
                  setClearing(true)
                  void onClear()
                    .catch(() => undefined)
                    .then(() => {
                      setClearing(false)
                      setConfirmOpen(false)
                    })
                }}
              />
            </View>
          </>
        }
      />
    </View>
  )
}

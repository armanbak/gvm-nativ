import { useState } from 'react'
import { View } from 'react-native'
import { ClockCounterClockwise, YoutubeLogo } from 'phosphor-react-native'
import type { WatchHistoryItem, YoutubeVideoSummary } from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { AppText } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/overlay'
import { SectionHeader, HistoryRow, WatchEmpty } from './watch-ui'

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
    <View style={{ gap: 16 }}>
      <SectionHeader
        title="Watch history"
        description={
          loading
            ? 'Loading your resume points…'
            : `${items.length} video${items.length === 1 ? '' : 's'} saved on this device.`
        }
        action={
          items.length > 0 ? (
            <Button
              title="Clear all"
              small
              variant="ghost"
              onPress={() => setConfirmOpen(true)}
            />
          ) : undefined
        }
      />

      {error ? (
        <View style={{ borderRadius: 16, borderWidth: 1, borderColor: theme.colors.danger, padding: 14 }}>
          <AppText size="sm" weight="600">
            Your watch history could not be loaded.
          </AppText>
          <AppText size="sm" muted>
            Check the connection and try again.
          </AppText>
        </View>
      ) : null}

      {!loading && !error && items.length === 0 ? (
        <WatchEmpty
          icon={<ClockCounterClockwise size={28} weight="duotone" />}
          title="Nothing watched yet"
        >
          <AppText size="sm" muted center>
            Videos you play will show up here, ready to resume where you stopped.
          </AppText>
          <View style={{ marginTop: 12 }}>
            <Button
              title="Find something to watch"
              variant="primary"
              small
              icon={<YoutubeLogo size={16} weight="fill" />}
              onPress={onOpenSearch}
            />
          </View>
        </WatchEmpty>
      ) : null}

      {items.length > 0 ? (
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
        footer={
          <>
            <Button
              title={clearing ? 'Clearing…' : 'Clear history'}
              variant="danger"
              full
              loading={clearing}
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
            <Button
              title="Cancel"
              variant="ghost"
              full
              onPress={() => setConfirmOpen(false)}
            />
          </>
        }
      />
    </View>
  )
}

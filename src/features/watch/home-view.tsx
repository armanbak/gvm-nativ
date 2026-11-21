import { Image, Pressable, View } from 'react-native'
import {
  ArrowRight,
  ArrowsClockwise,
  Compass,
  PlayCircle,
  Sparkle,
  Users,
  YoutubeLogo,
} from 'phosphor-react-native'
import { STARTER_CHANNELS, type FollowedChannel, type WatchHistoryItem, type YoutubeHome, type YoutubeVideoSummary } from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { AppText } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Section } from '@/components/ui/layout'
import {
  HorizontalScroll,
  SectionHeader,
  VideoCard,
  VideoRow,
  WatchEmpty,
} from './watch-ui'
import { historyToVideo, watchProgress } from './helpers'
import { LatestChannelPicker } from './dialogs'

export function WatchHomeView({
  home,
  channels,
  loading,
  error,
  followingStarterBusy,
  refreshing,
  selectedChannelIds,
  onSelectChannelIds,
  onPlay,
  onOpenChannel,
  onOpenChannels,
  onOpenSearch,
  onOpenHistory,
  onFollowStarter,
  onRefresh,
  onRemoveHistory,
}: {
  home: YoutubeHome | null
  channels: FollowedChannel[]
  loading: boolean
  error: boolean
  followingStarterBusy: boolean
  refreshing: boolean
  selectedChannelIds: string[]
  onSelectChannelIds: (ids: string[]) => void
  onPlay: (video: YoutubeVideoSummary, resumeSeconds?: number) => void
  onOpenChannel: (channelId: string) => void
  onOpenChannels: () => void
  onOpenSearch: (query?: string) => void
  onOpenHistory: () => void
  onFollowStarter: () => void
  onRefresh: () => void
  onRemoveHistory: (item: WatchHistoryItem) => void
}) {
  const { theme } = useApp()
  const history = home?.history ?? []
  const feed = home?.feed ?? []
  const followed = channels.length > 0 ? channels : (home?.followed ?? [])
  const followingCount = Math.max(home?.followingCount ?? 0, followed.length)
  const starterTotal = home?.starterTotal ?? STARTER_CHANNELS.length
  const selectedChannels = new Set(selectedChannelIds)
  const visibleFeed =
    selectedChannels.size > 0
      ? feed.filter((video) => video.channelId && selectedChannels.has(video.channelId))
      : feed

  return (
    <View style={{ gap: 22 }}>
      {error ? (
        <View
          style={{
            borderRadius: theme.radius.card,
            borderWidth: 1,
            borderColor: theme.colors.danger,
            backgroundColor: theme.colors.surface,
            padding: 14,
          }}
        >
          <AppText size="sm" weight="600">
            The home feed could not be loaded.
          </AppText>
          <AppText size="sm" muted>
            Search and channel browsing still work.
          </AppText>
        </View>
      ) : null}

      {!loading && followed.length > 0 ? (
        <View>
          <SectionHeader
            title="Your channels"
            action={
              <Button
                title="Manage"
                small
                variant="ghost"
                icon={<ArrowRight size={14} weight="bold" />}
                onPress={onOpenChannels}
              />
            }
          />
          <HorizontalScroll>
            {followed.map((channel) => (
              <Pressable
                key={channel.channelId}
                accessibilityLabel={`Open ${channel.title}`}
                onPress={() => onOpenChannel(channel.channelId)}
                style={{ width: 88, alignItems: 'center' }}
              >
                <View
                  style={{
                    width: 58,
                    height: 58,
                    borderRadius: 999,
                    overflow: 'hidden',
                    backgroundColor: theme.colors.surface2,
                    borderWidth: 2,
                    borderColor: theme.colors.surface,
                  }}
                >
                  {channel.avatarUrl ? (
                    <Image
                      source={{ uri: channel.avatarUrl }}
                      style={{ width: '100%', height: '100%' }}
                    />
                  ) : (
                    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
                      <Users size={20} color={theme.colors.textMuted} />
                    </View>
                  )}
                </View>
                <AppText size="xs" weight="600" numberOfLines={1} style={{ marginTop: 5 }}>
                  {channel.title}
                </AppText>
                <AppText size="xs" muted numberOfLines={1}>
                  {channel.subscriberText || 'YouTube'}
                </AppText>
              </Pressable>
            ))}
          </HorizontalScroll>
        </View>
      ) : null}

      {!loading && history.length > 0 ? (
        <View>
          <SectionHeader
            title="Continue watching"
            action={
              <Button
                title="View all"
                small
                variant="ghost"
                icon={<PlayCircle size={14} weight="bold" />}
                onPress={onOpenHistory}
              />
            }
          />
          <HorizontalScroll>
            {history.slice(0, 12).map((item) => {
              const video = historyToVideo(item)
              return (
                <View key={item.videoId} style={{ width: 230 }}>
                  <VideoCard
                    video={video}
                    progress={watchProgress(item)}
                    onPlay={() => onPlay(video, item.positionSeconds)}
                    onRemove={() => onRemoveHistory(item)}
                  />
                </View>
              )
            })}
          </HorizontalScroll>
        </View>
      ) : null}

      {feed.length > 0 || followed.length > 0 ? (
        <View>
          <SectionHeader
            title="Latest from your channels"
            description="One newest upload from each selected channel."
            action={
              <Button
                title={refreshing ? 'Refreshing…' : 'Refresh'}
                small
                variant="outline"
                icon={<ArrowsClockwise size={13} weight="bold" />}
                disabled={refreshing}
                onPress={onRefresh}
              />
            }
          />
          <LatestChannelPicker
            channels={followed}
            selectedIds={selectedChannelIds}
            onChange={onSelectChannelIds}
          />
          {visibleFeed.length > 0 ? (
            <View style={{ gap: 18 }}>
              {visibleFeed.map((video) => (
                <VideoRow
                  key={video.videoId}
                  video={video}
                  onPlay={() => onPlay(video)}
                  onOpenChannel={
                    video.channelId ? () => onOpenChannel(video.channelId!) : undefined
                  }
                />
              ))}
            </View>
          ) : loading ? (
            <AppText size="sm" muted>
              Loading the latest uploads…
            </AppText>
          ) : (
            <AppText size="sm" muted>
              No uploads from the selected channels yet. Pick more channels above or refresh.
            </AppText>
          )}
        </View>
      ) : null}

      {loading && feed.length === 0 && followed.length === 0 ? (
        <View>
          <SectionHeader title="Latest from your channels" />
          <AppText size="sm" muted>
            Loading the latest uploads…
          </AppText>
        </View>
      ) : null}

      {!loading && feed.length === 0 && history.length === 0 && followingCount === 0 && !error ? (
        <WatchEmpty icon={<YoutubeLogo size={28} weight="duotone" />} title="Your home feed is waiting">
          <AppText size="sm" muted center>
            Follow a few channels, or use the starter pack. Their newest videos will appear here,
            and anything you watch will be ready to resume.
          </AppText>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12, justifyContent: 'center' }}>
            <Button
              title="Search YouTube"
              variant="primary"
              small
              icon={<Compass size={15} weight="bold" />}
              onPress={() => onOpenSearch()}
            />
            <Button
              title={followingStarterBusy ? 'Adding channels…' : 'Follow the starter pack'}
              variant="outline"
              small
              icon={<Sparkle size={15} weight="bold" />}
              disabled={followingStarterBusy}
              onPress={onFollowStarter}
            />
          </View>
          <AppText size="xs" weight="600" muted style={{ marginTop: 8 }}>
            {starterTotal} starting points
          </AppText>
        </WatchEmpty>
      ) : null}

      {!loading && !error && followed.length > 0 && feed.length === 0 && history.length === 0 ? (
        <Section title="Your channels">
          <AppText size="sm" muted>
            Follow more channels, or refresh to ask YouTube for the newest uploads again.
          </AppText>
        </Section>
      ) : null}
    </View>
  )
}

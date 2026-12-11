import { useEffect } from 'react'
import { Pressable, useWindowDimensions, View } from 'react-native'
import { Image } from 'expo-image'
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated'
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
import { rgba } from '@/theme/tokens'
import { AppText } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import {
  HorizontalScroll,
  SectionHeader,
  TextLink,
  VideoCard,
  VideoGrid,
  VideoSkeleton,
  WatchEmpty,
} from './watch-ui'
import { historyToVideo, watchProgress } from './helpers'
import { LatestChannelPicker } from './dialogs'

function RefreshPill({ refreshing, onRefresh }: { refreshing: boolean; onRefresh: () => void }) {
  const { theme } = useApp()
  const rotation = useSharedValue(0)
  useEffect(() => {
    if (refreshing && theme.motion !== 'reduced') {
      rotation.value = 0
      rotation.value = withRepeat(
        withTiming(360, { duration: 900, easing: Easing.linear }),
        -1,
        false,
      )
    } else {
      rotation.value = 0
    }
  }, [refreshing, rotation, theme.motion])
  const spinStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${rotation.value}deg` }],
  }))
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: refreshing }}
      disabled={refreshing}
      onPress={onRefresh}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        borderRadius: 999,
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface,
        paddingHorizontal: 10,
        paddingVertical: 6,
        opacity: refreshing ? 0.6 : pressed ? 0.8 : 1,
      })}
    >
      <Animated.View style={spinStyle}>
        <ArrowsClockwise size={13} weight="bold" color={theme.colors.textMuted} />
      </Animated.View>
      <AppText size="xs" weight="600" muted>
        Refresh
      </AppText>
    </Pressable>
  )
}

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
  const { width } = useWindowDimensions()
  const wide = width >= 640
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
    <View style={{ marginTop: 16, gap: 24 }}>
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
            The home feed could not be loaded.
          </AppText>
          <AppText size="sm" muted style={{ marginTop: 2 }}>
            Search and channel browsing still work.
          </AppText>
        </View>
      ) : null}

      {!loading && followed.length > 0 ? (
        <View>
          <SectionHeader
            title="Your channels"
            action={
              <TextLink
                label="Manage"
                icon={<ArrowRight size={15} weight="bold" color={theme.colors.accentStrong} />}
                onPress={onOpenChannels}
              />
            }
          />
          <View style={{ marginHorizontal: -4 }}>
            <HorizontalScroll>
              {followed.map((channel) => (
                <Pressable
                  key={channel.channelId}
                  accessibilityLabel={`Open ${channel.title}`}
                  onPress={() => onOpenChannel(channel.channelId)}
                  style={({ pressed }) => ({
                    width: 104,
                    flexShrink: 0,
                    borderRadius: 16,
                    padding: 8,
                    alignItems: 'center',
                    backgroundColor: pressed ? theme.colors.surface2 : 'transparent',
                  })}
                >
                  <View
                    style={{
                      width: 64,
                      height: 64,
                      borderRadius: 999,
                      overflow: 'hidden',
                      backgroundColor: theme.colors.surface2,
                      borderWidth: 2,
                      borderColor: theme.colors.surface,
                      shadowColor: '#14161e',
                      shadowOpacity: 0.08,
                      shadowRadius: 4,
                      shadowOffset: { width: 0, height: 1 },
                      elevation: 1,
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
                  <AppText size="xs" weight="600" numberOfLines={1} center style={{ marginTop: 8 }}>
                    {channel.title}
                  </AppText>
                  <AppText size="xs" muted numberOfLines={1} center style={{ fontSize: 10, lineHeight: 14 }}>
                    {channel.subscriberText || 'YouTube'}
                  </AppText>
                </Pressable>
              ))}
            </HorizontalScroll>
          </View>
        </View>
      ) : null}

      {!loading && history.length > 0 ? (
        <View>
          <SectionHeader
            title="Continue watching"
            action={
              <TextLink
                label="View all"
                iconBefore
                icon={<PlayCircle size={15} weight="bold" color={theme.colors.accentStrong} />}
                onPress={onOpenHistory}
              />
            }
          />
          <View style={{ marginHorizontal: -4 }}>
            <HorizontalScroll>
              {history.slice(0, 12).map((item) => {
                const video = historyToVideo(item)
                return (
                  <View key={item.videoId} style={{ width: wide ? 300 : 250, flexShrink: 0 }}>
                    <VideoCard
                      video={video}
                      progress={watchProgress(item)}
                      onPlay={() => onPlay(video, item.positionSeconds)}
                      onRemove={() => onRemoveHistory(item)}
                      onOpenChannel={
                        video.channelId ? () => onOpenChannel(video.channelId!) : undefined
                      }
                    />
                  </View>
                )
              })}
            </HorizontalScroll>
          </View>
        </View>
      ) : null}

      {feed.length > 0 || followed.length > 0 ? (
        <View>
          <SectionHeader
            title="Latest from your channels"
            description="One newest upload from each selected channel."
            action={
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                {wide ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                    <YoutubeLogo size={16} weight="fill" color={theme.colors.textMuted} />
                    <AppText size="xs" weight="600" muted>
                      Public YouTube feed
                    </AppText>
                  </View>
                ) : null}
                <RefreshPill refreshing={refreshing} onRefresh={onRefresh} />
              </View>
            }
          />
          <LatestChannelPicker
            channels={followed}
            selectedIds={selectedChannelIds}
            onChange={onSelectChannelIds}
          />
          <View style={{ marginTop: 16 }}>
            {visibleFeed.length > 0 ? (
              <VideoGrid>
                {visibleFeed.map((video) => (
                  <VideoCard
                    key={video.videoId}
                    video={video}
                    onPlay={() => onPlay(video)}
                    onOpenChannel={
                      video.channelId ? () => onOpenChannel(video.channelId!) : undefined
                    }
                  />
                ))}
              </VideoGrid>
            ) : loading ? (
              <VideoSkeleton count={3} />
            ) : (
              <View
                style={{
                  borderRadius: 16,
                  borderWidth: 1,
                  borderStyle: 'dashed',
                  borderColor: theme.colors.border,
                  backgroundColor: rgba(theme.colors.surface2, 0.6),
                  padding: 16,
                }}
              >
                <AppText size="sm" muted>
                  No uploads from the selected channels yet. Pick more channels above or refresh.
                </AppText>
              </View>
            )}
          </View>
        </View>
      ) : null}

      {loading && feed.length === 0 && followed.length === 0 ? (
        <View>
          <SectionHeader title="Latest from your channels" />
          <VideoSkeleton count={3} />
        </View>
      ) : null}

      {!loading && feed.length === 0 && history.length === 0 && followingCount === 0 && !error ? (
        <WatchEmpty icon={<YoutubeLogo size={28} weight="duotone" color={theme.colors.accentStrong} />} title="Your home feed is waiting">
          <AppText size="sm" muted center>
            Follow a few channels, or use the starter pack. Their newest videos will appear here,
            and anything you watch will be ready to resume.
          </AppText>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 16, justifyContent: 'center' }}>
            <Button
              title="Search YouTube"
              variant="primary"
              icon={<Compass size={17} weight="bold" />}
              onPress={() => onOpenSearch()}
            />
            <Button
              title={followingStarterBusy ? 'Adding channels…' : 'Follow the starter pack'}
              variant="outline"
              icon={<Sparkle size={17} weight="bold" />}
              disabled={followingStarterBusy}
              onPress={onFollowStarter}
            />
          </View>
          <AppText size="xs" weight="600" muted style={{ marginTop: 12 }}>
            {starterTotal} starting points
          </AppText>
        </WatchEmpty>
      ) : null}
    </View>
  )
}

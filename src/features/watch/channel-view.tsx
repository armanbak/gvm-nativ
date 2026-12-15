import { useEffect, useState } from 'react'
import { Linking, Pressable, useWindowDimensions, View } from 'react-native'
import { Image } from 'expo-image'
import { LinearGradient } from 'expo-linear-gradient'
import { ArrowLeft, ArrowSquareOut, List, Users } from 'phosphor-react-native'
import type {
  YoutubeChannelPage,
  YoutubeChannelSummary,
  YoutubePlaylistSummary,
  YoutubeVideoSummary,
} from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { AppText } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { fetchChannelPage } from './watch-api'
import {
  FollowButton,
  PlaylistCard,
  Pulse,
  VideoCard,
  VideoGrid,
  VideoSkeleton,
  WatchEmpty,
} from './watch-ui'

function uniqueVideos(videos: YoutubeVideoSummary[]): YoutubeVideoSummary[] {
  const seen = new Set<string>()
  return videos.filter((video) => {
    if (seen.has(video.videoId)) return false
    seen.add(video.videoId)
    return true
  })
}

function uniquePlaylists(playlists: YoutubePlaylistSummary[]): YoutubePlaylistSummary[] {
  const seen = new Set<string>()
  return playlists.filter((playlist) => {
    if (seen.has(playlist.playlistId)) return false
    seen.add(playlist.playlistId)
    return true
  })
}

function ClampedText({ text, lines }: { text: string; lines: number }) {
  const { theme } = useApp()
  const [expanded, setExpanded] = useState(false)
  const long = text.length > 220
  return (
    <View>
      <AppText size="sm" muted leading={1.625} numberOfLines={expanded ? undefined : lines}>
        {text}
      </AppText>
      {long ? (
        <Pressable onPress={() => setExpanded((value) => !value)} style={{ marginTop: 4, alignSelf: 'flex-start' }}>
          <AppText size="xs" weight="600" color={theme.colors.accentStrong}>
            {expanded ? 'Show less' : 'Show more'}
          </AppText>
        </Pressable>
      ) : null}
    </View>
  )
}

export function WatchChannelView({
  channelId,
  following,
  savedPlaylistIds,
  onBack,
  onPlay,
  onOpenPlaylist,
  onSavePlaylist,
  onFollowChannel,
  onUnfollowChannel,
}: {
  channelId: string
  following: boolean
  savedPlaylistIds: Set<string>
  onBack: () => void
  onPlay: (video: YoutubeVideoSummary) => void
  onOpenPlaylist: (playlistId: string) => void
  onSavePlaylist: (playlist: YoutubePlaylistSummary) => void
  onFollowChannel: (channel: YoutubeChannelSummary) => Promise<void>
  onUnfollowChannel: (channelId: string) => void
}) {
  const { theme, profile } = useApp()
  const { width } = useWindowDimensions()
  const wide = width >= 640
  const [tab, setTab] = useState<'videos' | 'playlists' | 'about'>('videos')
  const [page, setPage] = useState<YoutubeChannelPage | null>(null)
  const [channel, setChannel] = useState<YoutubeChannelSummary | null>(null)
  const [extraVideos, setExtraVideos] = useState<YoutubeVideoSummary[]>([])
  const [extraPlaylists, setExtraPlaylists] = useState<YoutubePlaylistSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [updating, setUpdating] = useState(false)
  const [error, setError] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [busy, setBusy] = useState(false)
  const [retryNonce, setRetryNonce] = useState(0)
  const queryTab = tab === 'about' ? 'videos' : tab

  useEffect(() => {
    let cancelled = false
    void fetchChannelPage(profile?.id ?? '', channelId, queryTab)
      .then((result) => {
        if (cancelled) return
        if (result.channel) setChannel(result.channel)
        setPage(result)
        setError(false)
        setLoading(false)
        setUpdating(false)
      })
      .catch(() => {
        if (cancelled) return
        setError(true)
        setLoading(false)
        setUpdating(false)
      })
    return () => {
      cancelled = true
    }
  }, [channelId, queryTab, profile?.id, retryNonce])

  const videos = uniqueVideos([...(page?.videos ?? []), ...extraVideos])
  const playlists = uniquePlaylists([...(page?.playlists ?? []), ...extraPlaylists])

  async function loadMore(): Promise<void> {
    if (!page?.nextCursor || loadingMore) return
    setLoadingMore(true)
    try {
      const next = await fetchChannelPage(
        profile?.id ?? '',
        channelId,
        queryTab,
        page.nextCursor,
      )
      if (tab === 'videos') setExtraVideos((current) => [...current, ...next.videos])
      else setExtraPlaylists((current) => [...current, ...next.playlists])
      setPage((current) => (current ? { ...current, nextCursor: next.nextCursor } : next))
    } catch {
      /* a retry is just another tap */
    } finally {
      setLoadingMore(false)
    }
  }

  if (loading && !channel) {
    return (
      <View style={{ marginTop: 16, gap: 20 }}>
        <Pressable
          accessibilityRole="button"
          onPress={onBack}
          style={({ pressed }) => ({
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            alignSelf: 'flex-start',
            opacity: pressed ? 0.7 : 1,
          })}
        >
          <ArrowLeft size={16} weight="bold" color={theme.colors.textMuted} />
          <AppText size="sm" weight="600" muted>
            Back
          </AppText>
        </Pressable>
        <Pulse
          style={{
            height: wide ? 224 : 160,
            borderRadius: 24,
            backgroundColor: theme.colors.surface2,
          }}
        />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
          <Pulse
            style={{
              width: 96,
              height: 96,
              borderRadius: 999,
              backgroundColor: theme.colors.surface2,
              flexShrink: 0,
            }}
          />
          <View style={{ flex: 1, minWidth: 0, gap: 8 }}>
            <Pulse style={{ height: 20, width: '100%', borderRadius: 4, backgroundColor: theme.colors.surface2 }} />
            <Pulse style={{ height: 12, width: '60%', borderRadius: 4, backgroundColor: theme.colors.surface2 }} />
          </View>
        </View>
        <VideoSkeleton count={6} />
      </View>
    )
  }

  // A failed tab switch must not replace an already-loaded channel page;
  // the full-page error is only for when nothing ever loaded.
  if (!channel) {
    return (
      <View style={{ marginTop: 16 }}>
        <WatchEmpty
          icon={<Users size={28} weight="duotone" color={theme.colors.accentStrong} />}
          title="This channel could not be loaded"
        >
          <AppText size="sm" muted center>
            YouTube may be rate-limiting the request. Go back and try again in a moment.
          </AppText>
          <View style={{ marginTop: 16 }}>
            <Button
              title="Back"
              variant="outline"
              icon={<ArrowLeft size={17} weight="bold" />}
              onPress={onBack}
            />
          </View>
        </WatchEmpty>
      </View>
    )
  }

  const avatarSize = wide ? 112 : 96

  return (
    <View style={{ marginTop: 16, gap: 24 }}>
      <Pressable
        accessibilityRole="button"
        onPress={onBack}
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
          alignSelf: 'flex-start',
          opacity: pressed ? 0.7 : 1,
        })}
      >
        <ArrowLeft size={16} weight="bold" color={theme.colors.textMuted} />
        <AppText size="sm" weight="600" muted>
          Back
        </AppText>
      </Pressable>

      {error ? (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
            borderRadius: theme.radius.control,
            borderWidth: 1,
            borderColor: theme.colors.danger,
            backgroundColor: theme.colors.dangerSoft,
            paddingHorizontal: 12,
            paddingVertical: 10,
          }}
        >
          <AppText size="sm" color={theme.colors.dangerStrong} style={{ flex: 1 }}>
            This part of the channel could not be loaded.
          </AppText>
          <Button
            title="Try again"
            small
            variant="outline"
            onPress={() => {
              setError(false)
              setRetryNonce((nonce) => nonce + 1)
            }}
          />
        </View>
      ) : null}

      <View
        style={{
          borderRadius: 24,
          borderWidth: 1,
          borderColor: theme.colors.border,
          backgroundColor: theme.colors.surface,
          overflow: 'hidden',
          shadowColor: '#14161e',
          shadowOpacity: theme.mode === 'dark' ? 0.25 : 0.05,
          shadowRadius: 6,
          shadowOffset: { width: 0, height: 1 },
          elevation: 1,
        }}
      >
        <View style={{ height: wide ? 160 : 112, backgroundColor: theme.colors.surface2 }}>
          <LinearGradient
            colors={[theme.colors.accentSoft, theme.colors.surface2, theme.colors.dieSoft]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}
          />
          {channel.bannerUrl ? (
            <Image source={{ uri: channel.bannerUrl }} style={{ width: '100%', height: '100%' }} contentFit="cover" transition={120} />
          ) : null}
          <LinearGradient
            colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.35)']}
            style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}
          />
        </View>
        <View style={{ paddingHorizontal: wide ? 28 : 20, paddingBottom: wide ? 24 : 20 }}>
          <View
            style={{
              marginTop: wide ? -56 : -48,
              flexDirection: wide ? 'row' : 'column',
              alignItems: wide ? 'flex-end' : 'stretch',
              gap: 16,
            }}
          >
            <View
              style={{
                width: avatarSize,
                height: avatarSize,
                borderRadius: 999,
                overflow: 'hidden',
                borderWidth: 4,
                borderColor: theme.colors.surface,
                backgroundColor: theme.colors.surface2,
                shadowColor: '#000',
                shadowOpacity: 0.18,
                shadowRadius: 8,
                shadowOffset: { width: 0, height: 3 },
                elevation: 3,
                alignSelf: wide ? 'auto' : 'flex-start',
              }}
            >
              {channel.avatarUrl ? (
                <Image source={{ uri: channel.avatarUrl }} style={{ width: '100%', height: '100%' }} />
              ) : (
                <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
                  <Users size={32} color={theme.colors.textMuted} />
                </View>
              )}
            </View>
            <View style={{ flex: 1, minWidth: 0, paddingBottom: 4 }}>
              <AppText size="2xl" weight="700" numberOfLines={1} style={{ letterSpacing: -0.5 }}>
                {channel.title}
              </AppText>
              <AppText size="sm" muted style={{ marginTop: 2 }}>
                {[channel.handle, channel.subscriberText].filter(Boolean).join(' · ')}
              </AppText>
            </View>
            <FollowButton
              following={following}
              busy={busy}
              onPress={() => {
                setBusy(true)
                void (following
                  ? Promise.resolve(onUnfollowChannel(channel.channelId))
                  : onFollowChannel(channel)
                )
                  .catch(() => undefined)
                  .then(() => setBusy(false))
              }}
            />
          </View>
          {channel.description ? (
            <View style={{ marginTop: 16, maxWidth: 768 }}>
              <ClampedText text={channel.description} lines={3} />
            </View>
          ) : null}
        </View>
      </View>

      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          borderBottomWidth: 1,
          borderBottomColor: theme.colors.border,
          paddingBottom: 8,
        }}
      >
        <View style={{ flexDirection: 'row', gap: 4 }}>
          {(
            [
              { value: 'videos', label: 'Videos' },
              { value: 'playlists', label: 'Playlists' },
              { value: 'about', label: 'About' },
            ] as const
          ).map((item) => {
            const active = tab === item.value
            return (
              <Pressable
                key={item.value}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => {
                  // A new tab starts from its own first page, but the previous
                  // list stays on screen until it arrives (web refetch keeps it).
                  setTab(item.value)
                  setExtraVideos([])
                  setExtraPlaylists([])
                  if (channel) setUpdating(true)
                }}
                style={({ pressed }) => ({
                  borderRadius: 999,
                  paddingHorizontal: 16,
                  paddingVertical: 8,
                  backgroundColor: active ? theme.colors.accentSoft : 'transparent',
                  opacity: pressed ? 0.8 : 1,
                })}
              >
                <AppText
                  size="sm"
                  weight="700"
                  color={active ? theme.colors.accentStrong : theme.colors.textMuted}
                >
                  {item.label}
                </AppText>
              </Pressable>
            )
          })}
        </View>
        {updating ? (
          <AppText size="xs" weight="600" muted>
            Updating…
          </AppText>
        ) : null}
      </View>

      {tab === 'videos' ? (
        <View>
          {videos.length > 0 ? (
            <VideoGrid>
              {videos.map((video) => (
                <VideoCard key={video.videoId} video={video} onPlay={() => onPlay(video)} />
              ))}
            </VideoGrid>
          ) : updating ? (
            <VideoSkeleton count={3} />
          ) : (
            <WatchEmpty title="No public videos">
              <AppText size="sm" muted center>
                This channel has no videos on its public tab right now.
              </AppText>
            </WatchEmpty>
          )}
          {page?.nextCursor ? (
            <View style={{ alignItems: 'center', marginTop: 16 }}>
              <Button
                title={loadingMore ? 'Loading…' : 'Load more'}
                variant="outline"
                disabled={loadingMore}
                style={{ minWidth: 200, alignSelf: 'center' }}
                onPress={() => void loadMore()}
              />
            </View>
          ) : null}
        </View>
      ) : null}

      {tab === 'playlists' ? (
        <View>
          {playlists.length > 0 ? (
            <View style={{ gap: 12 }}>
              {playlists.map((playlist) => (
                <PlaylistCard
                  key={playlist.playlistId}
                  playlist={playlist}
                  saved={savedPlaylistIds.has(playlist.playlistId)}
                  onOpen={() => onOpenPlaylist(playlist.playlistId)}
                  onSave={() => onSavePlaylist(playlist)}
                />
              ))}
            </View>
          ) : updating ? (
            <VideoSkeleton count={3} />
          ) : (
            <WatchEmpty
              icon={<List size={28} weight="duotone" color={theme.colors.accentStrong} />}
              title="No public playlists"
            >
              <AppText size="sm" muted center>
                YouTube did not return any playlists for this channel.
              </AppText>
            </WatchEmpty>
          )}
          {page?.nextCursor ? (
            <View style={{ alignItems: 'center', marginTop: 16 }}>
              <Button
                title={loadingMore ? 'Loading…' : 'Load more'}
                variant="outline"
                disabled={loadingMore}
                style={{ minWidth: 200, alignSelf: 'center' }}
                onPress={() => void loadMore()}
              />
            </View>
          ) : null}
        </View>
      ) : null}

      {tab === 'about' ? (
        <View style={{ flexDirection: width >= 1024 ? 'row' : 'column', gap: 16 }}>
          <View
            style={{
              flex: 1,
              borderRadius: 16,
              borderWidth: 1,
              borderColor: theme.colors.border,
              backgroundColor: theme.colors.surface,
              padding: 20,
              shadowColor: '#14161e',
              shadowOpacity: theme.mode === 'dark' ? 0.25 : 0.05,
              shadowRadius: 6,
              shadowOffset: { width: 0, height: 1 },
              elevation: 1,
            }}
          >
            <AppText size="lg" weight="700">
              About this channel
            </AppText>
            <View style={{ marginTop: 8 }}>
              {channel.description ? (
                <ClampedText text={channel.description} lines={6} />
              ) : (
                <AppText size="sm" muted leading={1.625}>
                  This public channel has no description.
                </AppText>
              )}
            </View>
          </View>
          <View
            style={{
              width: width >= 1024 ? 300 : '100%',
              borderRadius: 16,
              borderWidth: 1,
              borderColor: theme.colors.border,
              backgroundColor: theme.colors.surface,
              padding: 20,
              shadowColor: '#14161e',
              shadowOpacity: theme.mode === 'dark' ? 0.25 : 0.05,
              shadowRadius: 6,
              shadowOffset: { width: 0, height: 1 },
              elevation: 1,
            }}
          >
            <AppText size="lg" weight="700">
              Details
            </AppText>
            <View style={{ marginTop: 12, gap: 12 }}>
              {(
                [
                  { term: 'Handle', value: channel.handle || '—' },
                  { term: 'Subscribers', value: channel.subscriberText || 'Not public' },
                  { term: 'Category', value: channel.category },
                ] as const
              ).map((row) => (
                <View key={row.term}>
                  <AppText
                    size="xs"
                    weight="700"
                    muted
                    style={{ letterSpacing: 0.9, textTransform: 'uppercase' }}
                  >
                    {row.term}
                  </AppText>
                  <AppText size="sm" weight="600" style={{ marginTop: 2 }}>
                    {row.value}
                  </AppText>
                </View>
              ))}
            </View>
            <Button
              title="Open on YouTube"
              variant="outline"
              small
              full
              icon={<ArrowSquareOut size={16} weight="bold" />}
              style={{ marginTop: 16 }}
              onPress={() => {
                void Linking.openURL(`https://www.youtube.com/channel/${channel.channelId}`)
              }}
            />
          </View>
        </View>
      ) : null}
    </View>
  )
}

import { useEffect, useState } from 'react'
import { Image, Linking, View } from 'react-native'
import { ArrowLeft, ArrowSquareOut, Users } from 'phosphor-react-native'
import type {
  YoutubeChannelPage,
  YoutubeChannelSummary,
  YoutubePlaylistSummary,
  YoutubeVideoSummary,
} from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { AppText } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { SegmentedControl } from '@/components/ui/field'
import { fetchChannelPage } from './watch-api'
import {
  FollowButton,
  PlaylistCard,
  SectionHeader,
  VideoCard,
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
  const [tab, setTab] = useState<'videos' | 'playlists' | 'about'>('videos')
  const [page, setPage] = useState<YoutubeChannelPage | null>(null)
  const [channel, setChannel] = useState<YoutubeChannelSummary | null>(null)
  const [extraVideos, setExtraVideos] = useState<YoutubeVideoSummary[]>([])
  const [extraPlaylists, setExtraPlaylists] = useState<YoutubePlaylistSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [busy, setBusy] = useState(false)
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
      })
      .catch(() => {
        if (cancelled) return
        setError(true)
        setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [channelId, queryTab, profile?.id])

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
      <View style={{ gap: 14 }}>
        <AppText size="sm" muted>
          Loading channel…
        </AppText>
      </View>
    )
  }

  if (error || !channel) {
    return (
      <WatchEmpty icon={<Users size={28} weight="duotone" />} title="This channel could not be loaded">
        <AppText size="sm" muted center>
          YouTube may be rate-limiting the request. Go back and try again in a moment.
        </AppText>
        <View style={{ marginTop: 12 }}>
          <Button
            title="Back"
            variant="outline"
            small
            icon={<ArrowLeft size={16} weight="bold" />}
            onPress={onBack}
          />
        </View>
      </WatchEmpty>
    )
  }

  return (
    <View style={{ gap: 18 }}>
      <Button
        title="Back"
        small
        variant="ghost"
        icon={<ArrowLeft size={16} weight="bold" />}
        onPress={onBack}
      />

      <View
        style={{
          borderRadius: 22,
          borderWidth: 1,
          borderColor: theme.colors.border,
          overflow: 'hidden',
          backgroundColor: theme.colors.surface,
        }}
      >
        <View style={{ height: 110, backgroundColor: theme.colors.surface2 }}>
          {channel.bannerUrl ? (
            <Image source={{ uri: channel.bannerUrl }} style={{ width: '100%', height: '100%' }} />
          ) : null}
        </View>
        <View style={{ padding: 16, marginTop: -34, flexDirection: 'row', alignItems: 'flex-end', gap: 12 }}>
          <View
            style={{
              width: 72,
              height: 72,
              borderRadius: 999,
              overflow: 'hidden',
              borderWidth: 4,
              borderColor: theme.colors.surface,
              backgroundColor: theme.colors.surface2,
            }}
          >
            {channel.avatarUrl ? (
              <Image source={{ uri: channel.avatarUrl }} style={{ width: '100%', height: '100%' }} />
            ) : (
              <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
                <Users size={24} color={theme.colors.textMuted} />
              </View>
            )}
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <AppText size="lg" weight="700" numberOfLines={1}>
              {channel.title}
            </AppText>
            <AppText size="sm" muted numberOfLines={1}>
              {[channel.handle, channel.subscriberText].filter(Boolean).join(' · ')}
            </AppText>
          </View>
        </View>
        {channel.description ? (
          <AppText size="sm" muted style={{ paddingHorizontal: 16, paddingBottom: 12 }}>
            {channel.description}
          </AppText>
        ) : null}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingBottom: 16 }}>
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
          <Button
            title="Open on YouTube"
            small
            variant="ghost"
            icon={<ArrowSquareOut size={15} weight="bold" />}
            onPress={() => {
              void Linking.openURL(`https://www.youtube.com/channel/${channel.channelId}`)
            }}
          />
        </View>
      </View>

      <SegmentedControl
        options={[
          { value: 'videos', label: 'Videos' },
          { value: 'playlists', label: 'Playlists' },
          { value: 'about', label: 'About' },
        ]}
        value={tab}
        onChange={(value) => {
          setTab(value as typeof tab)
          setPage(null)
          setExtraVideos([])
          setExtraPlaylists([])
          setLoading(true)
          setError(false)
        }}
      />

      {tab === 'about' ? (
        <View style={{ gap: 8 }}>
          <SectionHeader title="About this channel" />
          <AppText size="sm" muted>
            {channel.description || 'This channel has no public description.'}
          </AppText>
          <AppText size="sm" muted>
            {[channel.handle, channel.subscriberText].filter(Boolean).join(' · ')}
          </AppText>
        </View>
      ) : null}

      {tab === 'videos' ? (
        <View style={{ gap: 16 }}>
          {videos.length > 0 ? (
            videos.map((video) => (
              <VideoCard key={video.videoId} video={video} onPlay={() => onPlay(video)} />
            ))
          ) : !loading ? (
            <WatchEmpty title="No public videos">
              <AppText size="sm" muted center>
                This channel has no videos on its public tab right now.
              </AppText>
            </WatchEmpty>
          ) : (
            <AppText size="sm" muted>
              Loading videos…
            </AppText>
          )}
          {page?.nextCursor ? (
            <Button
              title={loadingMore ? 'Loading…' : 'Load more'}
              variant="outline"
              full
              loading={loadingMore}
              onPress={() => void loadMore()}
            />
          ) : null}
        </View>
      ) : null}

      {tab === 'playlists' ? (
        <View style={{ gap: 18 }}>
          {playlists.length > 0 ? (
            playlists.map((playlist) => (
              <PlaylistCard
                key={playlist.playlistId}
                playlist={playlist}
                saved={savedPlaylistIds.has(playlist.playlistId)}
                onOpen={() => onOpenPlaylist(playlist.playlistId)}
                onSave={() => onSavePlaylist(playlist)}
              />
            ))
          ) : !loading ? (
            <WatchEmpty title="No public playlists">
              <AppText size="sm" muted center>
                This channel does not expose playlists on its public page.
              </AppText>
            </WatchEmpty>
          ) : (
            <AppText size="sm" muted>
              Loading playlists…
            </AppText>
          )}
          {page?.nextCursor ? (
            <Button
              title={loadingMore ? 'Loading…' : 'Load more'}
              variant="outline"
              full
              loading={loadingMore}
              onPress={() => void loadMore()}
            />
          ) : null}
        </View>
      ) : null}
    </View>
  )
}

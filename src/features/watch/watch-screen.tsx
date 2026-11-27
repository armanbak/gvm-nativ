import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { View } from 'react-native'
import type {
  FollowedChannel,
  SavedPlaylist,
  WatchHistoryItem,
  YoutubeHome,
  YoutubePlaylistSummary,
  YoutubeVideoSummary,
} from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { useRefreshAfterSync } from '@/state/use-refresh-after-sync'
import { Page, PageHeader } from '@/components/ui/layout'
import { AppText } from '@/components/ui/text'
import { SegmentedControl } from '@/components/ui/field'
import type { VideoDownload } from '@/lib/downloads'
import {
  clearWatchHistory,
  deleteWatchHistory,
  followChannel as followChannelLocal,
  listFollowedChannels,
  listLibrary,
  listSavedPlaylists,
  listWatchHistory,
  savePlaylist,
  unfollowChannel as unfollowChannelLocal,
  type VideoGroupWithVideos,
} from '@/lib/videos'
import { channelSummaryToFollow } from '@/lib/videos'
import { fetchHome, followStarterPack } from './watch-api'
import {
  readWatchHomeCache,
  thumbnailFor,
  writeWatchHomeCache,
  formatSeconds,
} from './helpers'
import { WatchHomeView } from './home-view'
import { WatchSearchView } from './search-view'
import { WatchHistoryView } from './history-view'
import { WatchChannelsView } from './channels-view'
import { WatchChannelView } from './channel-view'
import { WatchPlaylistsView } from './playlists-view'
import { WatchPlaylistView } from './playlist-view'
import { WatchLibraryView } from './library-view'
import { WatchDownloadsView } from './downloads-view'
import { WatchPlayerView, type PlayerTarget } from './player-view'

type WatchView =
  | 'home'
  | 'search'
  | 'history'
  | 'channels'
  | 'channel'
  | 'playlists'
  | 'playlist'
  | 'library'
  | 'downloads'
  | 'player'

const NAV_ITEMS: { value: WatchView; label: string }[] = [
  { value: 'home', label: 'Home' },
  { value: 'search', label: 'Search' },
  { value: 'history', label: 'History' },
  { value: 'channels', label: 'Channels' },
  { value: 'playlists', label: 'Playlists' },
  { value: 'library', label: 'Library' },
  { value: 'downloads', label: 'Downloads' },
  { value: 'player', label: 'Player' },
]

function navValue(view: WatchView): WatchView {
  if (view === 'channel') return 'channels'
  if (view === 'playlist') return 'playlists'
  return view
}

function minimalVideo(videoId: string, title: string): YoutubeVideoSummary {
  return {
    videoId,
    title,
    channelId: null,
    channelTitle: 'YouTube',
    channelAvatarUrl: null,
    thumbnailUrl: thumbnailFor(videoId),
    durationText: null,
    durationSeconds: null,
    viewCountText: null,
    publishedText: null,
    publishedAt: null,
  }
}

/** Learn from videos: YouTube captions, local files and pasted subtitle tracks. */
export function WatchScreen() {
  const { profile, settings, theme, updateSettings } = useApp()
  const [view, setView] = useState<WatchView>('home')
  const [searchQuery, setSearchQuery] = useState('')
  const [channelId, setChannelId] = useState<string | null>(null)
  const [playlistId, setPlaylistId] = useState<string | null>(null)
  const [playerTarget, setPlayerTarget] = useState<PlayerTarget | null>(null)
  const [playerNonce, setPlayerNonce] = useState(0)
  /** The tab view that opened the player, so Back returns there. */
  const [playerReturn, setPlayerReturn] = useState<WatchView>('home')

  const [home, setHome] = useState<YoutubeHome | null>(null)
  const [homeError, setHomeError] = useState(false)
  const [homeRefreshing, setHomeRefreshing] = useState(false)
  const [channels, setChannels] = useState<FollowedChannel[]>([])
  const [channelsLoading, setChannelsLoading] = useState(true)
  const [playlists, setPlaylists] = useState<SavedPlaylist[]>([])
  const [playlistsLoading, setPlaylistsLoading] = useState(true)
  const [playlistsError, setPlaylistsError] = useState(false)
  const [library, setLibrary] = useState<VideoGroupWithVideos[]>([])
  const [libraryLoading, setLibraryLoading] = useState(true)
  const [history, setHistory] = useState<WatchHistoryItem[]>([])
  const [historyLoading, setHistoryLoading] = useState(true)
  const [historyError, setHistoryError] = useState(false)
  const [followingStarterBusy, setFollowingStarterBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  const retryRef = useRef(0)
  const selectedChannelIds = settings.watchFeedChannelIds
  const followedIds = useMemo(
    () => new Set(channels.map((channel) => channel.channelId)),
    [channels],
  )
  const ignoredIds = useMemo(
    () => new Set(settings.ignoredChannelIds),
    [settings.ignoredChannelIds],
  )
  const savedPlaylistIds = useMemo(
    () => new Set(playlists.map((playlist) => playlist.playlistId)),
    [playlists],
  )

  const loadLocal = useCallback(async () => {
    if (!profile) return
    const [nextChannels, nextPlaylists, nextLibrary, nextHistory] = await Promise.all([
      listFollowedChannels(profile.id),
      listSavedPlaylists(profile.id),
      listLibrary(profile.id),
      listWatchHistory(profile.id),
    ])
    setChannels(nextChannels)
    setPlaylists(nextPlaylists)
    setLibrary(nextLibrary)
    setHistory(nextHistory)
    setChannelsLoading(false)
    setPlaylistsLoading(false)
    setLibraryLoading(false)
    setHistoryLoading(false)
  }, [profile])

  const reloadHistory = useCallback(async () => {
    if (!profile) return
    try {
      const items = await listWatchHistory(profile.id)
      setHistory(items)
      setHistoryError(false)
    } catch {
      setHistoryError(true)
    } finally {
      setHistoryLoading(false)
    }
  }, [profile])

  const reloadLibrary = useCallback(async () => {
    if (!profile) return
    try {
      setLibrary(await listLibrary(profile.id))
    } finally {
      setLibraryLoading(false)
    }
  }, [profile])

  const reloadPlaylists = useCallback(async () => {
    if (!profile) return
    try {
      setPlaylists(await listSavedPlaylists(profile.id))
      setPlaylistsError(false)
    } catch {
      setPlaylistsError(true)
    } finally {
      setPlaylistsLoading(false)
    }
  }, [profile])

  useRefreshAfterSync(loadLocal)

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadLocal().catch(() => {
        setChannelsLoading(false)
        setPlaylistsLoading(false)
        setLibraryLoading(false)
        setHistoryLoading(false)
      })
    }, 0)
    return () => clearTimeout(timer)
  }, [loadLocal])

  useEffect(() => {
    if (!profile) return
    let cancelled = false
    void readWatchHomeCache(selectedChannelIds).then((cached) => {
      if (!cancelled && cached) setHome(cached)
    })
    return () => {
      cancelled = true
    }
  }, [profile, selectedChannelIds])

  const refreshHome = useCallback(
    async (silent = false) => {
      if (!profile) return
      if (!silent) setHomeRefreshing(true)
      try {
        const result = await fetchHome(profile.id, selectedChannelIds)
        setHome(result)
        setHomeError(false)
        retryRef.current = 0
        void writeWatchHomeCache(result, selectedChannelIds)
      } catch {
        setHomeError(true)
      } finally {
        if (!silent) setHomeRefreshing(false)
      }
    },
    [profile, selectedChannelIds],
  )

  useEffect(() => {
    if (!profile) return
    let cancelled = false
    const timer = setTimeout(() => {
      if (cancelled) return
      void refreshHome()
    }, 0)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [profile, refreshHome])

  useEffect(() => {
    if (view !== 'history') return
    const timer = setTimeout(() => void reloadHistory(), 0)
    return () => clearTimeout(timer)
  }, [view, reloadHistory])

  useEffect(() => {
    if (!home || homeError) return
    if (home.feed.length > 0 || home.followed.length === 0) {
      retryRef.current = 0
      return
    }
    if (retryRef.current >= 2) return
    const timer = setTimeout(() => {
      retryRef.current += 1
      void refreshHome(true)
    }, 2_500)
    return () => clearTimeout(timer)
  }, [home, homeError, refreshHome])

  const openPlayer = useCallback(
    (target: PlayerTarget) => {
      setPlayerReturn(view === 'player' ? 'home' : view)
      setPlayerTarget(target)
      setPlayerNonce((value) => value + 1)
      setView('player')
    },
    [view],
  )

  const openSearch = useCallback((query?: string) => {
    if (query !== undefined) setSearchQuery(query)
    setView('search')
  }, [])

  const openChannel = useCallback((id: string) => {
    setChannelId(id)
    setView('channel')
  }, [])

  const openPlaylist = useCallback((id: string) => {
    setPlaylistId(id)
    setView('playlist')
  }, [])

  const handlePlayVideo = useCallback(
    (video: YoutubeVideoSummary, resumeSeconds?: number) => {
      openPlayer({ video, resumeSeconds })
    },
    [openPlayer],
  )

  const handlePlayPlaylistVideo = useCallback(
    (id: string, title: string) => {
      openPlayer({ video: minimalVideo(id, title) })
    },
    [openPlayer],
  )

  const handlePlayLibraryVideo = useCallback(
    (video: VideoGroupWithVideos['videos'][number]) => {
      const group = library.find((row) => row.id === video.groupId)
      openPlayer({
        video: {
          videoId: video.videoId,
          title: video.title,
          channelId: video.channelId ?? null,
          channelTitle: video.channelTitle ?? 'YouTube',
          channelAvatarUrl: null,
          thumbnailUrl: video.thumbnailUrl ?? thumbnailFor(video.videoId),
          durationText: video.durationText ?? null,
          durationSeconds: null,
          viewCountText: null,
          publishedText: null,
          publishedAt: null,
        },
        shelf: group
          ? { groupId: group.id, categoryId: group.categoryId, title: video.title }
          : null,
      })
    },
    [library, openPlayer],
  )

  const handlePlayDownload = useCallback(
    (download: VideoDownload) => {
      const youtube =
        download.kind === 'youtube' && !download.videoId.startsWith('local:')
      openPlayer({
        video: {
          videoId: download.videoId,
          title: download.title,
          channelId: download.channelId,
          channelTitle: download.channelTitle || (youtube ? 'YouTube' : 'Your file'),
          channelAvatarUrl: null,
          thumbnailUrl:
            download.thumbnailUrl ||
            (youtube ? thumbnailFor(download.videoId) : ''),
          durationText: download.durationSeconds
            ? formatSeconds(download.durationSeconds)
            : null,
          durationSeconds: download.durationSeconds,
          viewCountText: null,
          publishedText: null,
          publishedAt: null,
        },
        resumeSeconds: download.positionSeconds,
        download,
      })
    },
    [openPlayer],
  )

  const handleRemoveHistory = useCallback(
    async (item: WatchHistoryItem) => {
      if (!profile) return
      await deleteWatchHistory(profile.id, item.videoId)
      await reloadHistory()
      void refreshHome(true)
    },
    [profile, reloadHistory, refreshHome],
  )

  const handleClearHistory = useCallback(async () => {
    if (!profile) return
    await clearWatchHistory(profile.id)
    await reloadHistory()
    void refreshHome(true)
  }, [profile, reloadHistory, refreshHome])

  const handleFollowChannel = useCallback(
    async (channel: Parameters<typeof channelSummaryToFollow>[0]) => {
      if (!profile) return
      await followChannelLocal(profile.id, channelSummaryToFollow(channel))
      setChannels(await listFollowedChannels(profile.id))
      void refreshHome(true)
    },
    [profile, refreshHome],
  )

  const handleUnfollowChannel = useCallback(
    (id: string) => {
      if (!profile) return
      void unfollowChannelLocal(profile.id, id)
        .then(() => listFollowedChannels(profile.id))
        .then((rows) => {
          setChannels(rows)
          void refreshHome(true)
        })
        .catch(() => undefined)
    },
    [profile, refreshHome],
  )

  const handleIgnoreChannel = useCallback(
    (id: string) => {
      if (settings.ignoredChannelIds.includes(id)) return
      updateSettings({ ignoredChannelIds: [...settings.ignoredChannelIds, id] })
    },
    [settings.ignoredChannelIds, updateSettings],
  )

  const handleRestoreChannel = useCallback(
    (id: string) => {
      updateSettings({
        ignoredChannelIds: settings.ignoredChannelIds.filter((value) => value !== id),
      })
    },
    [settings.ignoredChannelIds, updateSettings],
  )

  const handleFollowStarter = useCallback(async () => {
    if (!profile || followingStarterBusy) return
    setFollowingStarterBusy(true)
    setNotice(null)
    try {
      await followStarterPack(profile.id)
      setChannels(await listFollowedChannels(profile.id))
      await refreshHome(true)
      setNotice('Starter channels added.')
    } catch {
      setNotice('The starter pack could not be added. Link your server profile first.')
    } finally {
      setFollowingStarterBusy(false)
    }
  }, [profile, followingStarterBusy, refreshHome])

  const handleSavePlaylist = useCallback(
    async (playlist: YoutubePlaylistSummary) => {
      if (!profile) return
      try {
        await savePlaylist(profile.id, {
          playlistId: playlist.playlistId,
          title: playlist.title,
          thumbnailUrl: playlist.thumbnailUrl,
          channelId: playlist.channelId,
          channelTitle: playlist.channelTitle,
          videoCountText: playlist.videoCountText,
        })
        await reloadPlaylists()
        setNotice(`Saved “${playlist.title}”.`)
      } catch {
        setNotice('That playlist could not be saved.')
      }
    },
    [profile, reloadPlaylists],
  )

  const handleHistoryChanged = useCallback(() => {
    void reloadHistory()
  }, [reloadHistory])

  const activeNav = navValue(view)
  const savedPlaylist = playlistId
    ? playlists.find((playlist) => playlist.playlistId === playlistId) ?? null
    : null

  // The player owns the window: its fixed stage must not sit inside Page's
  // scroll view, and fullscreen moves that same stage over the whole screen.
  if (view === 'player') {
    return (
      <WatchPlayerView
        key={playerNonce}
        target={playerTarget}
        library={library}
        onBack={() => setView(playerReturn)}
        onOpenChannel={openChannel}
        onOpenPlaylist={openPlaylist}
        onOpenLibrary={() => setView('library')}
        onOpenSearch={() => openSearch()}
        onHistoryChanged={handleHistoryChanged}
      />
    )
  }

  return (
    <Page>
      <PageHeader title="Watch" />

      <View style={{ marginBottom: 14 }}>
        <SegmentedControl
          options={NAV_ITEMS}
          value={activeNav}
          onChange={(value) => {
            setNotice(null)
            setView(value as WatchView)
          }}
        />
      </View>

      {notice ? (
        <View
          style={{
            borderRadius: 12,
            backgroundColor: theme.colors.surface2,
            paddingHorizontal: 12,
            paddingVertical: 8,
            marginBottom: 12,
          }}
        >
          <AppText size="sm" muted>
            {notice}
          </AppText>
        </View>
      ) : null}

      {view === 'home' ? (
        <WatchHomeView
          home={home}
          channels={channels}
          loading={!home && !homeError}
          error={homeError}
          followingStarterBusy={followingStarterBusy}
          refreshing={homeRefreshing}
          selectedChannelIds={selectedChannelIds}
          onSelectChannelIds={(ids) => updateSettings({ watchFeedChannelIds: ids })}
          onPlay={handlePlayVideo}
          onOpenChannel={openChannel}
          onOpenChannels={() => setView('channels')}
          onOpenSearch={openSearch}
          onOpenHistory={() => setView('history')}
          onFollowStarter={() => void handleFollowStarter()}
          onRefresh={() => void refreshHome()}
          onRemoveHistory={(item) => void handleRemoveHistory(item)}
        />
      ) : null}

      {view === 'search' ? (
        <WatchSearchView
          key={searchQuery}
          query={searchQuery}
          followedIds={followedIds}
          savedPlaylistIds={savedPlaylistIds}
          onSearch={(query) => setSearchQuery(query)}
          onPlay={handlePlayVideo}
          onOpenChannel={openChannel}
          onOpenPlaylist={openPlaylist}
          onOpenChannels={() => setView('channels')}
          onSavePlaylist={(playlist) => void handleSavePlaylist(playlist)}
        />
      ) : null}

      {view === 'history' ? (
        <WatchHistoryView
          items={history}
          loading={historyLoading}
          error={historyError}
          onPlay={handlePlayVideo}
          onRemove={(item) => void handleRemoveHistory(item)}
          onClear={handleClearHistory}
          onOpenSearch={() => openSearch()}
        />
      ) : null}

      {view === 'channels' ? (
        <WatchChannelsView
          channels={channels}
          loading={channelsLoading}
          followedIds={followedIds}
          ignoredIds={ignoredIds}
          followingStarterBusy={followingStarterBusy}
          showStarterSuggestions={settings.showStarterSuggestions}
          onOpenChannel={openChannel}
          onFollowChannel={handleFollowChannel}
          onUnfollowChannel={handleUnfollowChannel}
          onFollowStarter={() => void handleFollowStarter()}
          onIgnoreChannel={handleIgnoreChannel}
          onRestoreChannel={handleRestoreChannel}
          onHideStarterSuggestions={() => updateSettings({ showStarterSuggestions: false })}
        />
      ) : null}

      {view === 'channel' && channelId ? (
        <WatchChannelView
          channelId={channelId}
          following={followedIds.has(channelId)}
          savedPlaylistIds={savedPlaylistIds}
          onBack={() => setView('channels')}
          onPlay={handlePlayVideo}
          onOpenPlaylist={openPlaylist}
          onSavePlaylist={(playlist) => void handleSavePlaylist(playlist)}
          onFollowChannel={handleFollowChannel}
          onUnfollowChannel={handleUnfollowChannel}
        />
      ) : null}

      {view === 'playlists' ? (
        <WatchPlaylistsView
          playlists={playlists}
          groups={library}
          loading={playlistsLoading}
          error={playlistsError}
          onOpenPlaylist={openPlaylist}
          onChanged={() => void reloadPlaylists()}
        />
      ) : null}

      {view === 'playlist' && playlistId ? (
        <WatchPlaylistView
          playlistId={playlistId}
          saved={savedPlaylist}
          groups={library}
          onBack={() => setView('playlists')}
          onPlay={handlePlayPlaylistVideo}
          onChanged={() => {
            void reloadPlaylists()
            void reloadLibrary()
          }}
        />
      ) : null}

      {view === 'library' ? (
        <WatchLibraryView
          library={library}
          loading={libraryLoading}
          error={false}
          onPlay={handlePlayLibraryVideo}
          onChanged={() => {
            void reloadLibrary()
            void reloadPlaylists()
          }}
        />
      ) : null}

      {view === 'downloads' ? (
        <WatchDownloadsView
          profileId={profile?.id ?? null}
          onPlay={handlePlayDownload}
          onOpenPlayer={() => {
            setPlayerReturn('downloads')
            setPlayerTarget(null)
            setPlayerNonce((value) => value + 1)
            setView('player')
          }}
        />
      ) : null}
    </Page>
  )
}

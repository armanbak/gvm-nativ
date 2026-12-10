import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react'
import { Pressable, ScrollView, useWindowDimensions, View } from 'react-native'
import {
  ClockCounterClockwise,
  DownloadSimple,
  FolderSimple,
  House,
  List,
  MagnifyingGlass,
  PlayCircle,
  Users,
  X,
} from 'phosphor-react-native'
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
import { rgba } from '@/theme/tokens'
import { WatchSearchBar } from './watch-ui'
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
import { LibraryFab, WatchLibraryView, type LibraryFabActions } from './library-view'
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

const NAV_ITEMS: { value: WatchView; label: string; Icon: typeof House }[] = [
  { value: 'home', label: 'Home', Icon: House },
  { value: 'search', label: 'Search', Icon: MagnifyingGlass },
  { value: 'history', label: 'History', Icon: ClockCounterClockwise },
  { value: 'channels', label: 'Channels', Icon: Users },
  { value: 'playlists', label: 'Playlists', Icon: List },
  { value: 'library', label: 'Library', Icon: FolderSimple },
  // Native-only: offline downloads have no web counterpart; kept per request.
  { value: 'downloads', label: 'Downloads', Icon: DownloadSimple },
  { value: 'player', label: 'Player', Icon: PlayCircle },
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
  const [searchInput, setSearchInput] = useState('')
  const { width: viewportWidth } = useWindowDimensions()
  const wide = viewportWidth >= 640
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
  const [channelsError, setChannelsError] = useState(false)
  const pageScrollRef = useRef<ComponentRef<typeof ScrollView>>(null)
  const pageScrollOffset = useRef(0)
  const [fabActions, setFabActions] = useState<LibraryFabActions | null>(null)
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
    const channelsPromise = listFollowedChannels(profile.id).catch(() => {
      setChannelsError(true)
      return [] as FollowedChannel[]
    })
    const [nextChannels, nextPlaylists, nextLibrary, nextHistory] = await Promise.all([
      channelsPromise,
      listSavedPlaylists(profile.id),
      listLibrary(profile.id),
      listWatchHistory(profile.id),
    ])
    setChannelsError(false)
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

  const openSearch = useCallback(
    (query?: string) => {
      const next = query ?? searchQuery
      if (query !== undefined) setSearchQuery(query)
      setSearchInput(next)
      setView('search')
    },
    [searchQuery],
  )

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
      setNotice('The starter pack is now in your channels.')
    } catch {
      setNotice('The starter pack could not be followed. Try again.')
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
        setNotice(`“${playlist.title}” was saved with its photo.`)
      } catch {
        setNotice('That playlist could not be saved. Try again.')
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

  const pageContent = (
    <Page
      background
      scrollRef={pageScrollRef}
      onScroll={(event) => {
        pageScrollOffset.current = event.nativeEvent.contentOffset.y
      }}
    >
      <PageHeader title="Watch" />

      <View
        style={{
          borderRadius: 16,
          borderWidth: 1,
          borderColor: theme.colors.border,
          backgroundColor: theme.colors.surface,
          padding: 8,
          shadowColor: '#14161e',
          shadowOpacity: theme.mode === 'dark' ? 0.25 : 0.05,
          shadowRadius: 6,
          shadowOffset: { width: 0, height: 1 },
          elevation: 1,
          zIndex: 10,
        }}
      >
        <WatchSearchBar
          profileId={profile?.id ?? null}
          value={searchInput}
          onChange={setSearchInput}
          onSubmit={(query) => openSearch(query)}
        />
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ flexGrow: 0, marginHorizontal: -4, marginTop: 12 }}
        contentContainerStyle={{ gap: 6, paddingHorizontal: 4, paddingBottom: 4 }}
      >
        {NAV_ITEMS.map((item) => {
          const active = item.value === activeNav
          const Icon = item.Icon
          const color = active ? theme.colors.accentStrong : theme.colors.textMuted
          return (
            <Pressable
              key={item.value}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => {
                setNotice(null)
                if (item.value === 'player') {
                  setPlayerReturn(view)
                }
                setView(item.value)
              }}
              style={({ pressed }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                minHeight: 36,
                paddingHorizontal: wide ? 14 : 10,
                borderRadius: 999,
                borderWidth: 1,
                borderColor: active ? rgba(theme.colors.accent, 0.4) : theme.colors.border,
                backgroundColor: active ? theme.colors.accentSoft : theme.colors.surface,
                opacity: pressed ? 0.8 : 1,
              })}
            >
              <Icon size={16} weight={active ? 'fill' : 'bold'} color={color} />
              <AppText
                size="sm"
                weight="600"
                color={color}
                style={wide ? undefined : { fontSize: 13, lineHeight: 18 }}
              >
                {item.label}
              </AppText>
            </Pressable>
          )
        })}
      </ScrollView>

      {notice ? (
        <View
          style={{
            marginTop: 12,
            flexDirection: 'row',
            alignItems: 'flex-start',
            gap: 12,
            borderRadius: 16,
            borderWidth: 1,
            borderColor: rgba(theme.colors.accent, 0.3),
            backgroundColor: rgba(theme.colors.accentSoft, 0.6),
            paddingHorizontal: 16,
            paddingVertical: 12,
          }}
        >
          <AppText size="sm" color={theme.colors.accentStrong} style={{ flex: 1, minWidth: 0 }}>
            {notice}
          </AppText>
          <Pressable
            accessibilityLabel="Dismiss message"
            onPress={() => setNotice(null)}
            style={{ width: 32, height: 32, alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
          >
            <X size={15} weight="bold" color={theme.colors.accentStrong} />
          </Pressable>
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
          onSearch={openSearch}
          onPlay={handlePlayVideo}
          onOpenChannel={openChannel}
          onOpenPlaylist={openPlaylist}
          onOpenChannels={() => setView('channels')}
          onSavePlaylist={(playlist) => void handleSavePlaylist(playlist)}
          onFollowChannel={handleFollowChannel}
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
          error={channelsError}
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
          onScrollToNode={(node) => {
            node?.measureInWindow((_x, y) => {
              const target = Math.max(0, pageScrollOffset.current + y - 8)
              pageScrollRef.current?.scrollTo({ y: target, animated: true })
            })
          }}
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
          onOpenSearch={() => openSearch()}
          onRegisterFab={setFabActions}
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

  if (view === 'library' && fabActions) {
    return (
      <View style={{ flex: 1 }}>
        {pageContent}
        <LibraryFab onAddGroup={fabActions.onAddGroup} onAddVideo={fabActions.onAddVideo} />
      </View>
    )
  }
  return pageContent
}

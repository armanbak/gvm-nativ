import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react'
import { BackHandler, Pressable, ScrollView, useWindowDimensions, View } from 'react-native'
import { useFocusEffect } from 'expo-router'
import {
  ArrowLeft,
  ClockCounterClockwise,
  DownloadSimple,
  FolderSimple,
  House,
  List,
  MagnifyingGlass,
  MusicNote,
  PlayCircle,
  Users,
  X,
} from 'phosphor-react-native'
import type {
  FollowedChannel,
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
  unfollowChannel as unfollowChannelLocal,
  type SavedPlaylistLocal,
  type VideoGroupWithVideos,
} from '@/lib/videos'
import { SavePlaylistSheet } from './dialogs'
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
import { AudioPlayerView } from './audio-player-view'
import { WatchPlayerView, type PlayerTarget } from './player-view'
import { jobPercent, useDownloadJobs } from './download-manager'
import { useMiniPlayer } from '@/state/miniplayer'
import { getVideoDownload, updateVideoDownloadPosition } from '@/lib/downloads'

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
  | 'audioDownloads'
  | 'audio'
  | 'player'

const NAV_ITEMS: { value: Exclude<WatchView, 'audio'>; label: string; Icon: typeof House }[] = [
  { value: 'home', label: 'Home', Icon: House },
  { value: 'search', label: 'Search', Icon: MagnifyingGlass },
  { value: 'history', label: 'History', Icon: ClockCounterClockwise },
  { value: 'channels', label: 'Channels', Icon: Users },
  { value: 'playlists', label: 'Playlists', Icon: List },
  { value: 'library', label: 'Library', Icon: FolderSimple },
  // Native-only: offline downloads have no web counterpart; kept per request.
  { value: 'downloads', label: 'Downloads', Icon: DownloadSimple },
  // Downloaded audio gets its own tab, apart from downloaded videos (and the
  // Local tab's imported files, which never show in either download tab).
  { value: 'audioDownloads', label: 'Audio', Icon: MusicNote },
  { value: 'player', label: 'Player', Icon: PlayCircle },
]

function navValue(view: WatchView): Exclude<WatchView, 'audio'> {
  if (view === 'channel') return 'channels'
  if (view === 'playlist') return 'playlists'
  if (view === 'audio') return 'audioDownloads'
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
  const mini = useMiniPlayer()
  const [view, setView] = useState<WatchView>('home')
  const [searchQuery, setSearchQuery] = useState('')
  const [searchInput, setSearchInput] = useState('')
  const { width: viewportWidth } = useWindowDimensions()
  const wide = viewportWidth >= 640
  const [channelId, setChannelId] = useState<string | null>(null)
  const [playlistId, setPlaylistId] = useState<string | null>(null)
  const [playerTarget, setPlayerTarget] = useState<PlayerTarget | null>(null)
  const [audioDownload, setAudioDownload] = useState<VideoDownload | null>(null)
  const [playerNonce, setPlayerNonce] = useState(0)
  /** The tab view that opened the player, so Back returns there. */
  const [playerReturn, setPlayerReturn] = useState<WatchView>('home')
  /** Where channel/playlist sub-views return to (their origin, not a fixed list). */
  const [channelReturn, setChannelReturn] = useState<WatchView>('channels')
  const [playlistReturn, setPlaylistReturn] = useState<WatchView>('playlists')

  const [home, setHome] = useState<YoutubeHome | null>(null)
  const [homeError, setHomeError] = useState(false)
  const [homeRefreshing, setHomeRefreshing] = useState(false)
  const [channels, setChannels] = useState<FollowedChannel[]>([])
  const [channelsLoading, setChannelsLoading] = useState(true)
  const [channelsError, setChannelsError] = useState(false)
  const pageScrollRef = useRef<ComponentRef<typeof ScrollView>>(null)
  const pageScrollOffset = useRef(0)
  const [fabActions, setFabActions] = useState<LibraryFabActions | null>(null)
  const [playlists, setPlaylists] = useState<SavedPlaylistLocal[]>([])
  const [playlistsLoading, setPlaylistsLoading] = useState(true)
  const [playlistsError, setPlaylistsError] = useState(false)
  const [library, setLibrary] = useState<VideoGroupWithVideos[]>([])
  const [libraryLoading, setLibraryLoading] = useState(true)
  const [libraryError, setLibraryError] = useState(false)
  const [history, setHistory] = useState<WatchHistoryItem[]>([])
  const [historyLoading, setHistoryLoading] = useState(true)
  const [historyError, setHistoryError] = useState(false)
  const [followingStarterBusy, setFollowingStarterBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  // A new sub-view starts at the top of the page; returning from the player
  // keeps the offset so the list is where the reader left it.
  const prevViewRef = useRef(view)
  useEffect(() => {
    const previous = prevViewRef.current
    prevViewRef.current = view
    if (previous === 'player') return
    pageScrollRef.current?.scrollTo({ y: 0, animated: false })
  }, [view, channelId, playlistId])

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
    let channelsOk = true
    const channelsPromise = listFollowedChannels(profile.id).catch(() => {
      channelsOk = false
      setChannelsError(true)
      return [] as FollowedChannel[]
    })
    let libraryOk = true
    const libraryPromise = listLibrary(profile.id).catch(() => {
      libraryOk = false
      setLibraryError(true)
      return null
    })
    // Every read is guarded the same way: one failing query (e.g. the DB
    // busy while a download writes) must not strand the other lists on
    // their loading skeletons or throw the whole load away.
    let playlistsOk = true
    const playlistsPromise = listSavedPlaylists(profile.id).catch(() => {
      playlistsOk = false
      setPlaylistsError(true)
      return null
    })
    let historyOk = true
    const historyPromise = listWatchHistory(profile.id).catch(() => {
      historyOk = false
      setHistoryError(true)
      return null
    })
    const [nextChannels, nextPlaylists, nextLibrary, nextHistory] = await Promise.all([
      channelsPromise,
      playlistsPromise,
      libraryPromise,
      historyPromise,
    ])
    // Only a successful read clears the error; the catch already set it.
    if (channelsOk) setChannelsError(false)
    setChannels(nextChannels)
    if (playlistsOk) {
      setPlaylistsError(false)
      if (nextPlaylists) setPlaylists(nextPlaylists)
    }
    if (libraryOk) {
      setLibraryError(false)
      if (nextLibrary) setLibrary(nextLibrary)
    }
    if (historyOk) {
      setHistoryError(false)
      if (nextHistory) setHistory(nextHistory)
    }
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
      setLibraryError(false)
    } catch {
      setLibraryError(true)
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

  // The library can change in the Local tab (new category/group) during the
  // same session; refresh it when its view is shown again.
  useEffect(() => {
    if (view !== 'library') return
    const timer = setTimeout(() => void reloadLibrary(), 0)
    return () => clearTimeout(timer)
  }, [view, reloadLibrary])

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

  // Hardware back walks the sub-view stack: channel/playlist return to their
  // lists, every other peer view returns Home. The player registers its own
  // handler, so it is left alone here.
  useFocusEffect(
    useCallback(() => {
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        if (view === 'player') return false
        if (view === 'channel') {
          setView(channelReturn)
          return true
        }
        if (view === 'playlist') {
          setView(playlistReturn)
          return true
        }
        if (view === 'audio') {
          setAudioDownload(null)
          setView('audioDownloads')
          return true
        }
        if (view !== 'home') {
          setView('home')
          return true
        }
        return false
      })
      return () => subscription.remove()
    }, [view, channelReturn, playlistReturn]),
  )

  /** Flushes a file/audio cast's position before the session is dropped. */
  const flushMiniPosition = useCallback(() => {
    const session = mini.session
    if (!session || !profile) return
    if (session.kind === 'file' || session.kind === 'audio') {
      const duration = session.durationRef.current
      void updateVideoDownloadPosition(
        profile.id,
        session.videoId,
        session.positionRef.current,
        duration > 0 ? duration : null,
      ).catch(() => undefined)
    }
  }, [mini.session, profile])

  const openPlayer = useCallback(
    (target: PlayerTarget) => {
      // The full player supersedes any minimized cast (one audio at a time);
      // flush its position first so reopening resumes where the cast stopped.
      flushMiniPosition()
      mini.close()
      setPlayerReturn(view === 'player' ? 'home' : view)
      setPlayerTarget(target)
      setPlayerNonce((value) => value + 1)
      setView('player')
    },
    [mini, view, flushMiniPosition],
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

  const openChannel = useCallback(
    (id: string) => {
      // Remember the origin so Back returns there; opening from the player
      // keeps the channels list (the player unmounts on view switch and its
      // exact position cannot be restored by remounting it).
      if (view !== 'channel' && view !== 'player') setChannelReturn(view)
      else if (view === 'player') setChannelReturn('channels')
      setChannelId(id)
      setView('channel')
    },
    [view],
  )

  const openPlaylist = useCallback(
    (id: string) => {
      if (view === 'channel' || view === 'search' || view === 'home') {
        setPlaylistReturn(view)
      } else if (view !== 'playlist') {
        setPlaylistReturn('playlists')
      }
      setPlaylistId(id)
      setView('playlist')
    },
    [view],
  )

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
    (download: VideoDownload, resumeSeconds?: number) => {
      const youtube =
        download.kind === 'youtube' && !download.videoId.startsWith('local:')
      // A local file keeps the category it was filed under, so words learned
      // from Downloads land in the same category + video-named section.
      const localGroup =
        download.kind === 'local' && download.groupId
          ? library.find((group) => group.id === download.groupId) ?? null
          : null
      // A downloaded YouTube video that also lives in a Library group keeps
      // that group as its shelf, exactly as if opened from the Library.
      const libraryGroup = youtube
        ? (library.find((group) =>
            group.videos.some((video) => video.videoId === download.videoId),
          ) ?? null)
        : null
      const libraryVideo = libraryGroup?.videos.find(
        (video) => video.videoId === download.videoId,
      )
      openPlayer({
        shelf:
          download.kind === 'local'
            ? {
                groupId: download.groupId ?? localGroup?.id ?? null,
                categoryId: download.categoryId ?? localGroup?.categoryId ?? null,
                title: download.title,
              }
            : libraryGroup
              ? {
                  groupId: libraryGroup.id,
                  categoryId: libraryGroup.categoryId,
                  title: libraryVideo?.title ?? download.title,
                }
              : null,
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
        resumeSeconds: resumeSeconds ?? download.positionSeconds,
        download,
      })
    },
    [library, openPlayer],
  )

  // Expanding the miniplayer lands back here: reopen the full player at the
  // position the cast reached, for YouTube, offline files and audio alike.
  // The request is claimed by nonce instead of a cancellable timer: clearing
  // it re-renders this screen (new `mini`/`openPlayer` identities), and a
  // cleanup-cancelled timer used to silently swallow the expand entirely.
  const pendingExpand = mini.pendingExpand
  const processedExpandRef = useRef(0)
  useEffect(() => {
    if (!pendingExpand || !profile) return
    if (processedExpandRef.current === pendingExpand.nonce) return
    processedExpandRef.current = pendingExpand.nonce
    const { session, startSeconds, nonce } = pendingExpand
    setTimeout(() => {
      mini.clearPendingExpand()
      if (session.kind === 'youtube') {
        openPlayer({
          video: session.video ?? minimalVideo(session.videoId, session.title),
          resumeSeconds: startSeconds,
        })
        return
      }
      if (session.kind === 'audio') {
        void getVideoDownload(profile.id, session.videoId)
          .catch(() => null)
          .then((download) => {
            const row = download ?? session.download
            if (!row) {
              setNotice('That audio file is no longer on this phone.')
              return
            }
            setAudioDownload(row)
            setView('audio')
          })
        return
      }
      void getVideoDownload(profile.id, session.videoId)
        .catch(() => null)
        .then((download) => {
          const row = download ?? session.download
          if (row) {
            handlePlayDownload(row, startSeconds)
            return
          }
          if (session.fileUri) {
            // A picked file with no downloads row: reopen it as an upload.
            openPlayer({
              video: {
                ...minimalVideo(session.videoId, session.title),
                channelTitle: 'Your file',
                thumbnailUrl: '',
              },
              resumeSeconds: startSeconds,
              uploadSource: {
                name: session.title,
                uri: session.fileUri,
                cues: session.cues ?? [],
                videoKey: session.videoId,
              },
            })
            return
          }
          setNotice('That video file is no longer on this phone.')
        })
    }, 0)
    void nonce
    // Deliberately no cleanup: cancelling on a dependency identity change in
    // the same tick would lose the expand (the processed guard above already
    // prevents a second run).
  }, [pendingExpand, profile, mini, openPlayer, handlePlayDownload])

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

  // Saving from search/a channel opens the naming sheet: your own name for
  // the playlist, its group, and its cover downloaded onto this phone.
  const [savePlaylistTarget, setSavePlaylistTarget] = useState<YoutubePlaylistSummary | null>(null)
  const handleSavePlaylist = useCallback((playlist: YoutubePlaylistSummary) => {
    setSavePlaylistTarget(playlist)
  }, [])

  const handleHistoryChanged = useCallback(() => {
    void reloadHistory()
  }, [reloadHistory])

  const activeNav = navValue(view)

  // The download queue, at a glance: anything queued, running, paused or
  // failed for this profile gets a banner that jumps straight to Downloads.
  const allDownloadJobs = useDownloadJobs()
  const queueJobs = profile
    ? allDownloadJobs.filter((job) => job.userId === profile.id)
    : []
  const runningJob =
    queueJobs.find(
      (job) =>
        job.phase === 'preparing' ||
        job.phase === 'captions' ||
        job.phase === 'downloading' ||
        job.phase === 'merging' ||
        job.phase === 'saving',
    ) ?? null
  const pausedCount = queueJobs.filter(
    (job) => job.phase === 'paused' || job.phase === 'error',
  ).length
  const queuedCount = queueJobs.filter((job) => job.phase === 'queued').length
  const savedPlaylist = playlistId
    ? playlists.find((playlist) => playlist.playlistId === playlistId) ?? null
    : null

  // The player owns the window: its fixed stage must not sit inside Page's
  // scroll view, and fullscreen moves that same stage over the whole screen.
  // The dedicated audio player owns the window, like the video player.
  if (view === 'audio' && audioDownload) {
    return (
      <AudioPlayerView
        download={audioDownload}
        onBack={() => {
          setAudioDownload(null)
          setView('audioDownloads')
        }}
        onMinimize={(session) => {
          mini.minimize(session)
          setAudioDownload(null)
          setView('audioDownloads')
        }}
      />
    )
  }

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
        onMinimize={(session) => {
          mini.minimize(session)
          setView(playerReturn)
        }}
      />
    )
  }

  const pageContent = (
    <Page
      background
      instant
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

      {queueJobs.length > 0 && view !== 'downloads' && view !== 'audioDownloads' ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Open the download queue"
          onPress={() =>
            setView((runningJob ?? queueJobs[0])?.kind === 'audio' ? 'audioDownloads' : 'downloads')
          }
          style={({ pressed }) => ({
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
            marginTop: 12,
            borderRadius: 16,
            borderWidth: 1,
            borderColor: theme.colors.border,
            backgroundColor: theme.colors.surface,
            paddingHorizontal: 16,
            paddingVertical: 12,
            opacity: pressed ? 0.85 : 1,
          })}
        >
          <View
            style={{
              width: 38,
              height: 38,
              borderRadius: 12,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: theme.colors.accentSoft,
              flexShrink: 0,
            }}
          >
            <DownloadSimple size={18} weight="bold" color={theme.colors.accentStrong} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            {runningJob ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <AppText size="sm" weight="700" numberOfLines={1} style={{ flex: 1 }}>
                  {runningJob.video.title}
                </AppText>
                <AppText size="sm" weight="700" style={{ flexShrink: 0 }}>
                  {Math.round(jobPercent(runningJob) * 100)}%
                </AppText>
              </View>
            ) : (
              <AppText size="sm" weight="700" numberOfLines={1}>
                {queuedCount > 0
                  ? `${queuedCount} waiting in the download queue`
                  : `${pausedCount} paused download${pausedCount === 1 ? '' : 's'}`}
              </AppText>
            )}
            <AppText size="xs" muted numberOfLines={1}>
              {[
                runningJob ? 'Downloading now' : null,
                queuedCount > 0 ? `${queuedCount} queued` : null,
                pausedCount > 0
                  ? `${pausedCount} paused — resume any time`
                  : null,
              ]
                .filter(Boolean)
                .join(' · ') || 'Download queue'}
            </AppText>
          </View>
          <AppText size="sm" weight="700" color={theme.colors.accentStrong}>
            Queue
          </AppText>
        </Pressable>
      ) : null}

      {view !== 'home' && view !== 'channel' && view !== 'playlist' ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back to Home"
          onPress={() => setView('home')}
          style={({ pressed }) => ({
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            alignSelf: 'flex-start',
            marginTop: 10,
            paddingVertical: 6,
            paddingRight: 12,
            opacity: pressed ? 0.7 : 1,
          })}
        >
          <ArrowLeft size={16} weight="bold" color={theme.colors.textMuted} />
          <AppText size="sm" weight="600" muted>
            Back to Home
          </AppText>
        </Pressable>
      ) : null}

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
            hitSlop={6}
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
          onUnfollowChannel={handleUnfollowChannel}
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
          onBack={() => setView(channelReturn)}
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
          onBack={() => setView(playlistReturn)}
          onPlay={handlePlayPlaylistVideo}
          onChanged={() => {
            void reloadPlaylists()
            void reloadLibrary()
          }}
        />
      ) : null}

      <SavePlaylistSheet
        visible={savePlaylistTarget !== null}
        onClose={() => setSavePlaylistTarget(null)}
        playlist={savePlaylistTarget}
        groups={library}
        onSaved={(displayName) => {
          void reloadPlaylists()
          setNotice(`“${displayName}” was saved with its cover on this phone.`)
        }}
      />

      {view === 'library' ? (
        <WatchLibraryView
          library={library}
          loading={libraryLoading}
          error={libraryError}
          onPlay={handlePlayLibraryVideo}
          onChanged={() => {
            void reloadLibrary()
            void reloadPlaylists()
          }}
          onOpenSearch={() => openSearch()}
          onRegisterFab={setFabActions}
        />
      ) : null}

      {view === 'downloads' ||
      view === 'audioDownloads' ||
      (view === 'audio' && !audioDownload) ? (
        <WatchDownloadsView
          profileId={profile?.id ?? null}
          scope={view === 'downloads' ? 'videos' : 'audio'}
          onPlay={handlePlayDownload}
          onPlayAudio={(download) => {
            flushMiniPosition()
            mini.close()
            setAudioDownload(download)
            setView('audio')
          }}
          onOpenPlayer={() => {
            setPlayerReturn(view === 'audioDownloads' ? 'audioDownloads' : 'downloads')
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

import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react'
import { router, useFocusEffect, usePathname } from 'expo-router'
import { useSharedValue } from 'react-native-reanimated'
import {
  ActivityIndicator,
  BackHandler,
  Linking,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
} from 'react-native'
import { Image } from 'expo-image'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import * as Clipboard from 'expo-clipboard'
import * as ScreenOrientation from 'expo-screen-orientation'
import * as DocumentPicker from 'expo-document-picker'
import { File } from 'expo-file-system'
import {
  ArrowLeft,
  ArrowSquareOut,
  ArrowsInSimple,
  ArrowsOutSimple,
  BookmarkSimple,
  CaretDown,
  CaretRight,
  ChatText,
  Check,
  CheckCircle,
  Clock,
  Copy,
  Link as LinkIcon,
  ListPlus,
  Minus,
  PictureInPicture,
  PlayCircle,
  Plus,
  SlidersHorizontal,
  Sparkle,
  Pause,
  Play,
  Subtitles,
  Trash,
  UploadSimple,
  Users,
  WarningCircle,
  X,
} from 'phosphor-react-native'
import {
  GEMINI_MODELS,
  PLAYER_SPEEDS,
  aiWordToWord,
  detectSeparableVerb,
  normalizeGermanLemma,
  type CaptionCue,
  type PlayerTheme,
  type SubtitleMode,
  type SubtitleTap,
  type YoutubeVideoSummary,
} from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { useImmersiveChrome } from '@/state/immersive'
import { NAV_ITEMS } from '@/features/navigation/nav-items'
import type { MiniPlayerSession } from '@/state/miniplayer'
import { AppText } from '@/components/ui/text'
import { Button, IconButton } from '@/components/ui/button'
import { Input, Select, Slider, TextArea, Toggle } from '@/components/ui/field'
import { Sheet } from '@/components/ui/overlay'
import { playerThemeColors, rgba } from '@/theme/tokens'
import { AiWordSheet } from '@/features/ai/ai-word-sheet'
import { createWord, listLemmas } from '@/lib/words'
import {
  channelSummaryToFollow,
  fetchCaptions,
  followChannel as followChannelLocal,
  listFollowedChannels,
  resolveVideoSection,
  unfollowChannel as unfollowChannelLocal,
  upsertWatchHistory,
  type CachedCaptions,
} from '@/lib/videos'
import {
  updateVideoDownloadCues,
  updateVideoDownloadPosition,
  type VideoDownload,
} from '@/lib/downloads'
import { aboveTabBar } from '@/theme/chrome'
import { BlurTargetView } from 'expo-blur'
import { fetchRelated } from './watch-api'
import {
  beginInteractiveAi,
  endInteractiveAi,
  loadVideoQueue,
  persianErrorMessage,
  requestMeaningForSelection,
  requestPersianOnly,
  saveVideoQueue,
  useWatchPrefetch,
  type QueueItem,
} from './watch-persian'
import {
  DEFAULT_SUBTITLE_LAYOUT,
  DEFAULT_SUBTITLE_WIDTH,
  SUBTITLE_FONT_SIZE_MAX,
  SUBTITLE_FONT_SIZE_MIN,
  cueAtTime,
  cueWindow,
  formatSeconds,
  parseSubtitleFile,
  relativeDate,
  parseVideoLink,
  pastedKeyFor,
  clampSubtitleSyncOffset,
  readPlayerSession,
  readSubtitleLayout,
  readSubtitleSync,
  uploadKeyFor,
  writePlayerSession,
  writeSubtitleLayout,
  writeSubtitleSync,
  type SubtitleLayout,
} from './helpers'
import {
  clearPersianCache,
  listPersianCache,
  readPersianCache,
  removePersianCache,
  writePersianCache,
  type PersianCacheEntry,
} from '@/features/read/persian-cache'
import { SaveVideoSheet } from './dialogs'
import { SubtitleText } from './subtitle-text'
import {
  SubtitleBubble,
  type BubbleAnchor,
  type BubbleBounds,
} from './subtitle-bubble'
import { SubtitleOverlay } from './subtitle-overlay'
import { SubtitleLines } from './subtitle-lines'
import { PlayerStageChrome, type ChromeDownloadState } from './player-controls'
import {
  jobPercent,
  pauseDownload,
  resumeDownload,
  startLocalDownload,
  useVideoDownload,
} from './download-manager'
import { YouTubePlayer } from './youtube-player'
import { DownloadQualitySheet } from './download-quality-sheet'
import { UploadPlayer } from './upload-player'
import { FollowButton, Pulse, VideoRow } from './watch-ui'

export interface PlayerTarget {
  video: YoutubeVideoSummary
  shelf?: { groupId: string | null; categoryId: string | null; title: string } | null
  resumeSeconds?: number
  /** Set when the row tapped in Downloads is played from disk. */
  download?: VideoDownload | null
  /** A picked file cast back from the miniplayer (no downloads row). */
  uploadSource?: { name: string; uri: string; cues: CaptionCue[]; videoKey: string } | null
}

type Source =
  | { kind: 'none' }
  | { kind: 'youtube'; videoId: string }
  | { kind: 'upload'; name: string; uri: string | null; cues: CaptionCue[]; videoKey: string }
  | {
      kind: 'offline'
      videoId: string
      title: string
      uri: string
      cues: CaptionCue[]
      /** YouTube downloads use their online queue and subtitle layout. */
      provider: 'youtube' | 'local'
      durationSeconds: number | null
      thumbnailUrl: string
      channelId: string | null
      channelTitle: string
    }

interface Bubble {
  /** Monotonic lookup id; lets the popover re-measure on every open. */
  id: number
  word: string
  selection: string
  sentence: string
  cue: string
  persian: string | null
  persianNote: string | null
  lemma: string | null
  formNote: string | null
  source: 'library' | 'ai' | null
  loading: boolean
  error: string | null
  /** Page coordinates of the tapped word; null for lookups from the queue. */
  anchor: BubbleAnchor | null
}

interface WordSheetState {
  selection: string
  sentence: string
  cue?: string
  sectionIds: string[]
  itemId?: string
}

function summaryFromMeta(meta: NonNullable<CachedCaptions['meta']>): YoutubeVideoSummary {
  return {
    videoId: meta.videoId,
    title: meta.title,
    channelId: meta.channelId,
    channelTitle: meta.channelTitle,
    channelAvatarUrl: null,
    thumbnailUrl: meta.thumbnailUrl,
    durationText: meta.durationSeconds ? formatSeconds(meta.durationSeconds) : null,
    durationSeconds: meta.durationSeconds,
    viewCountText: null,
    publishedText: null,
    publishedAt: meta.publishedAt,
  }
}

function queuedFor(queue: QueueItem[], sentence: string): Set<string> {
  const words = new Set<string>()
  for (const item of queue) {
    if (item.sentence !== sentence) continue
    words.add(item.surface.toLocaleLowerCase('de'))
    if (item.infinitive) words.add(item.infinitive.toLocaleLowerCase('de'))
  }
  return words
}

const QUALITY_LABELS: Record<string, string> = {
  highres: '4K',
  hd2160: '2160p',
  hd1440: '1440p',
  hd1080: '1080p',
  hd720: '720p',
  large: '480p',
  medium: '360p',
  small: '240p',
  tiny: '144p',
}

/** Small uppercase heading inside the player settings sheet. */
function SettingsLabel({ children }: { children: string }) {
  return (
    <AppText size="xs" weight="700" muted style={{ letterSpacing: 0.9 }}>
      {children}
    </AppText>
  )
}

/** Learn from a YouTube video, a local video file, or a pasted subtitle track. */
export function WatchPlayerView({
  target,
  library,
  onBack,
  onOpenChannel,
  onOpenPlaylist,
  onOpenLibrary,
  onOpenSearch,
  onHistoryChanged,
  onMinimize,
}: {
  target: PlayerTarget | null
  library: { id: string; name: string; categoryId: string }[]
  onBack: () => void
  onOpenChannel: (channelId: string) => void
  onOpenPlaylist: (playlistId: string) => void
  onOpenLibrary: () => void
  onOpenSearch: () => void
  onHistoryChanged?: () => void
  /** Hands the current video to the movable miniplayer overlay. */
  onMinimize?: (session: Omit<MiniPlayerSession, 'positionRef' | 'durationRef'>) => void
}) {
  const { theme, profile, settings, updateSettings } = useApp()
  const { setImmersive } = useImmersiveChrome()
  const [source, setSource] = useState<Source>(() => {
    if (target?.uploadSource) {
      return {
        kind: 'upload',
        name: target.uploadSource.name,
        uri: target.uploadSource.uri,
        cues: target.uploadSource.cues,
        videoKey: target.uploadSource.videoKey,
      }
    }
    if (target?.download) {
      return {
        kind: 'offline',
        videoId: target.download.videoId,
        title: target.download.title,
        uri: target.download.fileUri,
        cues: target.download.cues,
        provider: target.download.kind === 'youtube' ? 'youtube' : 'local',
        durationSeconds: target.download.durationSeconds,
        thumbnailUrl: target.download.thumbnailUrl,
        channelId: target.download.channelId,
        channelTitle: target.download.channelTitle,
      }
    }
    return target ? { kind: 'youtube', videoId: target.video.videoId } : { kind: 'none' }
  })
  const [activeVideo, setActiveVideo] = useState<YoutubeVideoSummary | null>(
    target?.video ?? null,
  )
  const [shelf, setShelf] = useState<PlayerTarget['shelf']>(target?.shelf ?? null)
  const [captions, setCaptions] = useState<CaptionCue[] | null>(null)
  const [captionMeta, setCaptionMeta] = useState<CachedCaptions['meta']>(null)
  const [captionTitle, setCaptionTitle] = useState('')
  const [fallbackCues, setFallbackCues] = useState<CaptionCue[] | null>(null)
  const [loadingCaptions, setLoadingCaptions] = useState(false)
  const [captionProblem, setCaptionProblem] = useState<string | null>(null)
  const [time, setTime] = useState(target?.download?.positionSeconds ?? 0)
  const [duration, setDuration] = useState(
    target?.video.durationSeconds ?? target?.download?.durationSeconds ?? 0,
  )
  const [playing, setPlaying] = useState(false)
  const [seekSignal, setSeekSignal] = useState<{ time: number; nonce: number } | null>(null)
  const [toggleSignal, setToggleSignal] = useState<{ nonce: number } | null>(null)
  const [startAt, setStartAt] = useState(
    target?.resumeSeconds ?? target?.download?.positionSeconds ?? 0,
  )
  const [playbackRate, setPlaybackRate] = useState<number>(settings.playerSpeed)
  const [quality, setQuality] = useState(settings.playerQuality)
  const [qualities, setQualities] = useState<string[]>([])
  const [autoplay, setAutoplay] = useState(settings.playerAutoplayNext)
  const [sourceOpen, setSourceOpen] = useState(!target)
  const [link, setLink] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [pasting, setPasting] = useState(false)
  const [pastedText, setPastedText] = useState('')
  const [pendingUpload, setPendingUpload] = useState<{
    name: string
    uri: string
    size: number | null
  } | null>(null)
  const [subtitleLayout, setSubtitleLayout] = useState<SubtitleLayout>(
    DEFAULT_SUBTITLE_LAYOUT,
  )
  /** Last drag/resize commit time: storage re-reads landing shortly after a
   *  commit may still hold the pre-drag geometry and must not overwrite it
   *  (the subtitle visibly jumping back to where it was). */
  const layoutCommitRef = useRef(0)
  /** Per-video subtitle shift in seconds; positive delays the captions. */
  const [syncOffset, setSyncOffset] = useState(0)
  const syncOffsetRef = useRef(0)
  const syncDelayRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const syncRepeatRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const [subtitleMoveMode, setSubtitleMoveMode] = useState(false)
  /** Fullscreen local-player tap layer: centre pause button, 2x hold, seek flash. */
  const [fsShowPause, setFsShowPause] = useState(false)
  const [holdFast, setHoldFast] = useState(false)
  const [seekFlash, setSeekFlash] = useState<{ dir: 1 | -1; nonce: number } | null>(null)
  const stageWidthRef = useRef(0)
  /** The video surface the subtitle blur samples (Android dimezis target). */
  const blurTargetRef = useRef<ComponentRef<typeof View>>(null)
  const holdingRef = useRef(false)
  const movedRef = useRef(false)
  const longTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const singleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastTapRef = useRef<{ at: number; side: -1 | 0 | 1 } | null>(null)
  const [transcriptOpen, setTranscriptOpen] = useState(false)
  const [queuePanelOpen, setQueuePanelOpen] = useState(true)
  const [optionsOpen, setOptionsOpen] = useState(false)
  const [focusMode, setFocusMode] = useState(false)
  const [descOpen, setDescOpen] = useState(false)
  const [confirmClearQueue, setConfirmClearQueue] = useState(false)
  const [cachedMeanings, setCachedMeanings] = useState<PersianCacheEntry[]>([])
  const [showCached, setShowCached] = useState(false)
  const [regeneratingKey, setRegeneratingKey] = useState<string | null>(null)
  const [cacheNotice, setCacheNotice] = useState<string | null>(null)
  /** The page scroll view, plus the offsets used to leave and re-enter it
   *  around fullscreen (where the stage is the page's only content). */
  const contentScrollRef = useRef<ComponentRef<typeof ScrollView>>(null)
  const contentOffsetRef = useRef(0)
  const restoreOffsetRef = useRef(0)
  /**
   * Live playback clock (seconds) for the seek bar, updated on the UI thread
   * at the native time-update rate. React state `time` below is repainted at
   * most once per second / cue change — the seek bar never waits for React.
   */
  const playbackClock = useSharedValue(target?.download?.positionSeconds ?? 0)
  const paintedRef = useRef({ sec: -1, cue: -1 })
  const [videoSize, setVideoSize] = useState<{ width: number; height: number } | null>(null)
  /** Fullscreen local video fills the screen (cropped) until toggled to Fit. */
  const [fsFitCover, setFsFitCover] = useState(true)
  const [fsDeckHeight, setFsDeckHeight] = useState(0)
  const fullscreenRef = useRef(false)
  const picInnerRef = useRef<ComponentRef<typeof View>>(null)
  const [followedChannelIds, setFollowedChannelIds] = useState<Set<string>>(new Set())
  const [followBusy, setFollowBusy] = useState(false)
  const [relatedLoading, setRelatedLoading] = useState(false)
  const [queue, setQueue] = useState<QueueItem[]>([])
  const [bubble, setBubble] = useState<Bubble | null>(null)
  const [bubbleBounds, setBubbleBounds] = useState<BubbleBounds | null>(null)
  const [saveOpen, setSaveOpen] = useState(false)
  const [downloadSheetOpen, setDownloadSheetOpen] = useState(false)
  const [related, setRelated] = useState<YoutubeVideoSummary[]>([])
  const [wordSheet, setWordSheet] = useState<WordSheetState | null>(null)
  const [resolving, setResolving] = useState(false)
  const [fetchingQueue, setFetchingQueue] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)
  const [chromeVisible, setChromeVisible] = useState(true)
  const [playbackFailure, setPlaybackFailure] = useState<string | null>(null)
  /** A background tab must not keep a video audible behind another screen. */
  const [focused, setFocused] = useState(true)

  const insets = useSafeAreaInsets()
  const viewport = useWindowDimensions()
  const timeRef = useRef(0)
  // The last self-issued seek target: native time ticks that are still
  // reporting the pre-seek position must not overwrite the optimistic
  // clock (that was the seek bar snapping back, then jumping forward).
  const pendingSeekRef = useRef<{ target: number; at: number } | null>(null)
  const durationRef = useRef(duration)
  const videoKeyRef = useRef<string | null>(null)
  const persianRequests = useRef(
    new Map<
      string,
      Promise<{
        persian: string | null
        persianNote: string | null
        lemma: string | null
        formNote: string | null
        source: 'library' | 'ai' | null
        error: string | null
      }>
    >(),
  )
  const bubbleVersion = useRef(0)
  const queueRef = useRef<QueueItem[]>([])
  /**
   * Words (per sentence) removed by a tap in an instant-only mode still
   * remember that tap, so the next tap puts them back — web parity.
   */
  const removedByTapRef = useRef<Set<string>>(new Set())
  /** The "Saving …" notice this screen is waiting to replace when the job ends. */
  const downloadNoticeRef = useRef<string | null>(null)

  const youtubeId =
    source.kind === 'youtube'
      ? source.videoId
      : source.kind === 'offline' && source.provider === 'youtube'
        ? source.videoId
        : null
  const videoKey =
    source.kind === 'youtube'
      ? `yt:${source.videoId}`
      : source.kind === 'upload'
        ? source.videoKey
        : source.kind === 'offline'
          ? source.provider === 'youtube'
            ? `yt:${source.videoId}`
            : source.videoId
          : null
  const effectiveCues =
    source.kind === 'upload'
      ? fallbackCues ?? source.cues
      : source.kind === 'offline'
        ? // A manually attached file overrides the captions saved with the
          // download; otherwise replay the saved track.
          fallbackCues ?? source.cues
        : fallbackCues ?? captions ?? []
  const studyTitle =
    shelf?.title ??
    (source.kind === 'upload' ? source.name : null) ??
    (source.kind === 'offline' ? source.title : null) ??
    activeVideo?.title ??
    captionTitle ??
    'Video words'
  const group = shelf?.groupId ? library.find((row) => row.id === shelf.groupId) : null
  const categoryId = shelf?.categoryId ?? group?.categoryId ?? null
  const bubbleModel = settings.bubbleModel
  /** Meaning, word sheet or another tab open: playback pauses until it closes. */
  const paused = !focused || bubble !== null || wordSheet !== null
  const downloadVideoId =
    source.kind === 'youtube'
      ? source.videoId
      : source.kind === 'offline'
        ? source.videoId
        : source.kind === 'upload' && source.uri
          ? source.videoKey
          : null
  const {
    record: downloadRecord,
    job: downloadJob,
  } = useVideoDownload(profile?.id ?? null, downloadVideoId)
  const downloadBusy =
    downloadJob !== null &&
    (downloadJob.phase === 'queued' ||
      downloadJob.phase === 'preparing' ||
      downloadJob.phase === 'captions' ||
      downloadJob.phase === 'downloading' ||
      downloadJob.phase === 'merging' ||
      downloadJob.phase === 'saving')
  const downloadState: ChromeDownloadState =
    downloadJob?.phase === 'queued'
      ? 'queued'
      : downloadBusy
        ? 'busy'
        : source.kind === 'offline' || downloadRecord
          ? 'saved'
          : downloadJob?.phase === 'paused'
            ? 'paused'
            : downloadJob?.phase === 'error'
              ? 'error'
              : 'idle'
  const downloadProgress = jobPercent(downloadJob)

  // "Saving …" is a promise, not a state. Replace it with the real outcome so
  // it cannot stay on screen after the transfer has already finished or failed.
  useEffect(() => {
    const pending = downloadNoticeRef.current
    if (!pending || downloadBusy) return
    if (
      downloadJob?.phase === 'error' ||
      (downloadJob?.phase === 'paused' && downloadJob.error)
    ) {
      downloadNoticeRef.current = null
      setNotice((current) =>
        current === pending
          ? `${downloadJob.error ?? 'This video could not be downloaded.'} Tap Download to resume it.`
          : current,
      )
      return
    }
    if (downloadRecord || source.kind === 'offline') {
      downloadNoticeRef.current = null
      setNotice((current) =>
        current === pending
          ? 'Saved to this phone. Play it offline from Downloads.'
          : current,
      )
    }
  }, [downloadBusy, downloadJob, downloadRecord, source.kind])

  // A track attached while a transfer was still running must win over the
  // captions that transfer fetched. Once its row lands, replace them.
  useEffect(() => {
    if (!profile || !downloadVideoId || !downloadRecord || !fallbackCues) return
    void updateVideoDownloadCues(profile.id, downloadVideoId, fallbackCues).catch(
      () => undefined,
    )
  }, [profile, downloadVideoId, downloadRecord, fallbackCues])

  timeRef.current = time
  durationRef.current = duration
  videoKeyRef.current = videoKey
  queueRef.current = queue

  /* ------------------------------ playback -------------------------------- */

  useEffect(() => {
    void readPlayerSession().then((session) => {
      if (typeof session.playbackRate === 'number') setPlaybackRate(session.playbackRate)
      if (session.quality) setQuality(session.quality)
    })
  }, [])

  // A phone video belongs in landscape. The inline card is portrait: leaving
  // fullscreen must not hand a 16:9 card back to a sensor that is still held
  // sideways, which used to push the stage past the bottom of the screen.
  // Unmounting gives the rest of the app its own orientation policy back.
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      void ScreenOrientation.unlockAsync().catch(() => undefined)
    }
  }, [])

  const desiredOrientation = useRef<ScreenOrientation.OrientationLock | null>(null)
  useEffect(() => {
    fullscreenRef.current = fullscreen
    // A portrait phone recording belongs in portrait fullscreen; everything
    // else (YouTube, landscape files, unknown size) goes landscape.
    const portraitVideo = videoSize !== null && videoSize.height > videoSize.width
    const target = fullscreen
      ? portraitVideo
        ? ScreenOrientation.OrientationLock.PORTRAIT_UP
        : ScreenOrientation.OrientationLock.LANDSCAPE
      : ScreenOrientation.OrientationLock.PORTRAIT_UP
    desiredOrientation.current = target
    let cancelled = false
    void (async () => {
      try {
        await ScreenOrientation.lockAsync(target)
      } catch {
        /* orientation locks can be denied by the device */
      }
      // Fast fullscreen toggles can resolve their locks out of order. If this
      // request is stale, restore the newest requested lock instead of leaving
      // the app stuck sideways. A lock that lands after unmount unlocks.
      if (!cancelled) return
      if (!mounted.current) {
        void ScreenOrientation.unlockAsync().catch(() => undefined)
        return
      }
      const current = desiredOrientation.current
      if (current !== null && current !== target) {
        void ScreenOrientation.lockAsync(current).catch(() => undefined)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [fullscreen, videoSize])

  // The same flag hides the tab bar, status bar and Android navigation bar.
  useEffect(() => {
    if (!fullscreen) return
    setImmersive(true)
    return () => setImmersive(false)
  }, [fullscreen, setImmersive])

  // Fullscreen makes the stage the page's only content, so the page scrolls
  // to the top for it. Leaving fullscreen puts the reader back exactly where
  // they opened it instead of at the top of the page.
  const wasFullscreenRef = useRef(false)
  useEffect(() => {
    if (fullscreen) {
      wasFullscreenRef.current = true
      // Fullscreen starts the page at the top; its own offset must not become
      // the place the reader is returned to.
      contentOffsetRef.current = 0
      contentScrollRef.current?.scrollTo({ y: 0, animated: false })
      return
    }
    if (!wasFullscreenRef.current) return
    wasFullscreenRef.current = false
    const offset = restoreOffsetRef.current
    if (offset <= 0) return
    restoreOffsetRef.current = 0
    const restore = () => {
      contentScrollRef.current?.scrollTo({ y: offset, animated: false })
      // Do not depend on the follow-up scroll event: a second fullscreen
      // toggle before it lands would otherwise save 0 and lose the place.
      contentOffsetRef.current = offset
    }
    restore()
    // The portrait lock lands after the first relayout; run once more so the
    // restored offset is not clamped by the temporarily taller page.
    const timer = setTimeout(restore, 200)
    return () => clearTimeout(timer)
  }, [fullscreen])

  // Another tab or a pushed route takes focus: pause instead of playing audio
  // behind it. If fullscreen was active, its hidden chrome must not linger
  // either, so the bars and orientation are restored as well.
  useFocusEffect(
    useCallback(() => {
      setFocused(true)
      return () => {
        setFocused(false)
        setFullscreen(false)
      }
    }, []),
  )

  /** Hands the current YouTube/offline video to the movable miniplayer. */
  function minimizeNow(playingOverride?: boolean): void {
    if (!onMinimize) return
    const sessionPlaying = playingOverride ?? (playing && !paused)
    if (source.kind === 'youtube') {
      onMinimize({
        kind: 'youtube',
        videoId: source.videoId,
        title: studyTitle,
        video: activeVideo,
        startSeconds: timeRef.current,
        playing: sessionPlaying,
        nonce: Date.now(),
      })
    } else if (source.kind === 'offline') {
      onMinimize({
        kind: 'file',
        videoId: source.videoId,
        title: studyTitle,
        fileUri: source.uri,
        download: downloadRecord ?? target?.download ?? null,
        startSeconds: timeRef.current,
        playing: sessionPlaying,
        nonce: Date.now(),
      })
    } else if (source.kind === 'upload' && source.uri) {
      onMinimize({
        kind: 'file',
        videoId: source.videoKey,
        title: studyTitle,
        fileUri: source.uri,
        download: null,
        cues: source.cues,
        startSeconds: timeRef.current,
        playing: sessionPlaying,
        nonce: Date.now(),
      })
    }
  }
  const minimizeRef = useRef(minimizeNow)
  minimizeRef.current = minimizeNow
  const canMinimize =
    !!onMinimize &&
    (source.kind === 'youtube' ||
      source.kind === 'offline' ||
      (source.kind === 'upload' && !!source.uri))

  /**
   * Back casts the video (YouTube included) into the miniplayer instead of
   * dropping playback; the cast's ✕ (or expanding it) is how the reader
   * leaves it for good. Read through a ref so the hardware-back
   * subscription stays stable across renders.
   */
  const backRef = useRef(() => {})
  backRef.current = () => {
    if (canMinimize) {
      // Pass the playing state explicitly: `paused` already reads true the
      // moment hardware back blurs this screen, which would cast the video
      // as paused while the miniplayer autoplays it anyway (desynced icon).
      minimizeRef.current(playing)
      return
    }
    onBack()
  }

  // Leaving the Watch tab mid-playback casts the video into the miniplayer
  // instead of just pausing it, so it keeps playing over the other tabs.
  // Remembered while focused, because `paused` flips true the moment blur lands.
  // Only a TAB switch casts: a pushed stack screen (Settings, word editor)
  // merely blurs this screen too, and casting there would tear the reader out
  // of the full player they are about to return to.
  const pathname = usePathname()
  const wasPlayingBeforeBlurRef = useRef(false)
  useEffect(() => {
    if (focused) wasPlayingBeforeBlurRef.current = playing && !paused
  }, [focused, playing, paused])
  useEffect(() => {
    if (focused || !wasPlayingBeforeBlurRef.current) return
    const tabPath = NAV_ITEMS.some((item) => pathname === `/${item.id}`)
    if (tabPath) minimizeRef.current(true)
  }, [focused, pathname])

  // Android back exits fullscreen before it leaves the player. Both handlers
  // are tied to the Watch tab's focus so another tab's back button is free.
  useFocusEffect(
    useCallback(() => {
      if (!fullscreen) return
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        setFullscreen(false)
        return true
      })
      return () => subscription.remove()
    }, [fullscreen]),
  )

  // Outside fullscreen the player is a sub-view of Watch, so back casts
  // into the miniplayer instead of closing the app (see backRef).
  useFocusEffect(
    useCallback(() => {
      if (fullscreen) return
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        backRef.current()
        return true
      })
      return () => subscription.remove()
    }, [fullscreen]),
  )

  // The controls stay on screen until the Hide button dismisses them. Playback
  // and taps on the picture never show or fade the bar; only the floating
  // Controls pill brings it back.

  useEffect(() => {
    if (source.kind !== 'youtube' || !profile) return
    let cancelled = false
    const timer = setTimeout(() => {
      setLoadingCaptions(true)
      setCaptionProblem(null)
      setCaptions(null)
      setFallbackCues(null)
      void fetchCaptions(profile.id, source.videoId)
        .then((response) => {
          if (cancelled) return
          setCaptions(response.track.cues)
          setCaptionMeta(response.meta)
          setCaptionTitle(response.title)
          setActiveVideo((current) => current ?? (response.meta ? summaryFromMeta(response.meta) : current))
          if (response.meta?.durationSeconds) setDuration(response.meta.durationSeconds)
          setLoadingCaptions(false)
        })
        .catch(() => {
          if (cancelled) return
          setCaptionProblem('German captions could not be loaded.')
          setLoadingCaptions(false)
        })
    }, 0)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [source, profile])

  useEffect(() => {
    if (source.kind !== 'youtube' || !profile) return
    let cancelled = false
    const ignored = new Set(settings.ignoredChannelIds)
    const timer = setTimeout(() => {
      if (!cancelled) setRelatedLoading(true)
    }, 0)
    void fetchRelated(profile.id, source.videoId)
      .then((response) => {
        if (cancelled) return
        setRelated(
          response.videos.filter((video) => !video.channelId || !ignored.has(video.channelId)),
        )
        setRelatedLoading(false)
      })
      .catch(() => {
        if (!cancelled) {
          setRelated([])
          setRelatedLoading(false)
        }
      })
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [source, profile, settings.ignoredChannelIds])

  useEffect(() => {
    if (settings.playerUseGlobalLayout) return
    let cancelled = false
    void readSubtitleLayout(videoKey, settings.playerSubtitleLayout).then((layout) => {
      if (!cancelled && Date.now() - layoutCommitRef.current > 1500) {
        setSubtitleLayout(layout)
      }
    })
    return () => {
      cancelled = true
    }
  }, [videoKey, settings.playerUseGlobalLayout, settings.playerSubtitleLayout])

  // Global mode takes x/y/fontSize from settings but keeps the native box
  // width per video. Only reload it when the video or the mode changes so a
  // resize commit cannot be overwritten by its own settings update.
  useEffect(() => {
    if (!settings.playerUseGlobalLayout) return
    let cancelled = false
    void readSubtitleLayout(videoKey, settings.playerSubtitleLayout).then((next) => {
      if (!cancelled && Date.now() - layoutCommitRef.current > 1500) {
        setSubtitleLayout((current) => ({ ...current, width: next.width }))
      }
    })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the shared layout has no width
  }, [videoKey, settings.playerUseGlobalLayout])

  useEffect(() => {
    if (!videoKey) return
    let cancelled = false
    void readSubtitleSync(videoKey).then((offset) => {
      if (!cancelled) {
        syncOffsetRef.current = offset
        setSyncOffset(offset)
      }
    })
    return () => {
      cancelled = true
    }
  }, [videoKey])

  useEffect(() => {
    if (!videoKey) return
    let cancelled = false
    void loadVideoQueue(videoKey).then((items) => {
      if (!cancelled) setQueue(items)
    })
    return () => {
      cancelled = true
    }
  }, [videoKey])

  useEffect(() => {
    const historyVideoId =
      source.kind === 'youtube'
        ? source.videoId
        : source.kind === 'offline' && source.provider === 'youtube'
          ? source.videoId
          : null
    if (!historyVideoId || !profile) return
    const flush = () => {
      const position = timeRef.current
      if (position < 1) return
      const meta = captionMeta
      const video = activeVideo
      void upsertWatchHistory(profile.id, {
        videoId: historyVideoId,
        title: video?.title ?? (captionTitle || historyVideoId),
        channelId: video?.channelId ?? meta?.channelId ?? null,
        channelTitle: video?.channelTitle ?? meta?.channelTitle ?? '',
        thumbnailUrl: video?.thumbnailUrl ?? meta?.thumbnailUrl,
        durationText: video?.durationText ?? null,
        positionSeconds: Math.round(position),
        durationSeconds: durationRef.current > 0 ? Math.round(durationRef.current) : null,
      })
        .then(() => onHistoryChanged?.())
        .catch(() => undefined)
    }
    if (!playing) {
      flush()
      return
    }
    const first = setTimeout(flush, 2_000)
    const interval = setInterval(flush, 15_000)
    return () => {
      clearTimeout(first)
      clearInterval(interval)
      flush()
    }
  }, [playing, source, profile, activeVideo, captionMeta, captionTitle, onHistoryChanged])

  // Remember where an offline copy stopped, so Downloads resumes it later.
  useEffect(() => {
    if (source.kind !== 'offline' || !profile) return
    const flush = () => {
      if (timeRef.current < 1) return
      void updateVideoDownloadPosition(
        profile.id,
        source.videoId,
        timeRef.current,
        durationRef.current,
      ).catch(() => undefined)
    }
    const interval = setInterval(flush, 10_000)
    return () => {
      clearInterval(interval)
      flush()
    }
  }, [source, profile])

  useWatchPrefetch({
    cues: effectiveCues.length > 0 ? effectiveCues : null,
    time,
    tap: settings.subtitleTap,
    videoKey,
    playing,
    queue,
  })

  /* ------------------------------ source actions --------------------------- */

  function playYouTube(videoId: string, video?: YoutubeVideoSummary, resumeSeconds = 0): void {
    setSource({ kind: 'youtube', videoId })
    setActiveVideo(video ?? null)
    setShelf(null)
    setFallbackCues(null)
    setCaptions(null)
    setCaptionMeta(null)
    setCaptionTitle(video?.title ?? '')
    setCaptionProblem(null)
    setQueue([])
    setBubble(null)
    setRelated([])
    timeRef.current = resumeSeconds
    playbackClock.value = resumeSeconds
    paintedRef.current = { sec: -1, cue: -1 }
    setVideoSize(null)
    setTime(resumeSeconds)
    setStartAt(resumeSeconds)
    setDuration(video?.durationSeconds ?? 0)
    setPlaying(false)
    setProblem(null)
    setNotice(null)
    downloadNoticeRef.current = null
    setPlaybackFailure(null)
    setSourceOpen(false)
    setDownloadSheetOpen(false)
    setFullscreen(false)
    setChromeVisible(true)
  }

  function openLink(): void {
    const parsed = parseVideoLink(link)
    if (parsed.kind === 'video') {
      setLink('')
      playYouTube(parsed.videoId)
      return
    }
    if (parsed.kind === 'playlist') {
      setLink('')
      setSourceOpen(false)
      onOpenPlaylist(parsed.playlistId)
      return
    }
    setProblem('Paste a YouTube video link, for example youtube.com/watch?v=…')
  }

  async function pickVideo(): Promise<void> {
    try {
      // copyToCacheDirectory:false — return the picked file's own URI
      // (content:// on Android) immediately instead of copying a possibly
      // huge video into the cache first, which stalled the pending-upload
      // panel below. Playback, the miniplayer cast and the offline-copy job
      // all read this URI directly (expo-file-system streams the copy).
      const result = await DocumentPicker.getDocumentAsync({
        type: 'video/*',
        copyToCacheDirectory: false,
        multiple: false,
      })
      if (result.canceled) return
      const asset = result.assets[0]
      if (!asset) return
      setPendingUpload({ name: asset.name, uri: asset.uri, size: asset.size ?? null })
      setProblem(null)
      setPasting(false)
    } catch {
      setProblem('That video file could not be opened.')
    }
  }

  async function pickSubtitleFile(): Promise<void> {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['text/vtt', 'text/plain', 'application/x-subrip', '*/*'],
        copyToCacheDirectory: true,
        multiple: false,
      })
      if (result.canceled) return
      const asset = result.assets[0]
      if (!asset) return
      const text = await new File(asset.uri).text()
      const cues = parseSubtitleFile(text)
      if (pendingUpload) startUpload(pendingUpload, cues)
      else if (
        source.kind === 'youtube' ||
        source.kind === 'offline' ||
        (source.kind === 'upload' && source.uri !== null)
      ) {
        attachFallbackCues(cues)
      } else {
        startPasted(cues)
      }
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'That subtitle file could not be read.')
    }
  }

  /** Keeps a manually attached track, including inside an offline copy. */
  function attachFallbackCues(cues: CaptionCue[]): void {
    setFallbackCues(cues)
    setCaptionProblem(null)
    setSourceOpen(false)
    setPasting(false)
    setPastedText('')
    setNotice('Subtitles attached to this video.')
    // If this video (or file) is already saved, replace the captions that
    // travel with it, so offline replay keeps the new track.
    if (profile && downloadVideoId) {
      void updateVideoDownloadCues(profile.id, downloadVideoId, cues).catch(
        () => undefined,
      )
    }
  }

  function startUpload(
    video: { name: string; uri: string; size: number | null },
    cues: CaptionCue[],
  ): void {
    setSource({
      kind: 'upload',
      name: video.name,
      uri: video.uri,
      cues,
      videoKey: uploadKeyFor(video.name, video.size, video.uri),
    })
    setActiveVideo(null)
    setShelf(null)
    setCaptionMeta(null)
    setCaptionTitle(video.name)
    setFallbackCues(null)
    setCaptionProblem(null)
    setPendingUpload(null)
    setSourceOpen(false)
    setDownloadSheetOpen(false)
    setQueue([])
    setBubble(null)
    timeRef.current = 0
    playbackClock.value = 0
    paintedRef.current = { sec: -1, cue: -1 }
    setVideoSize(null)
    setTime(0)
    setStartAt(0)
    setDuration(0)
    setProblem(null)
    setNotice(null)
    setPlaybackFailure(null)
    setFullscreen(false)
    setChromeVisible(true)
  }

  function startPasted(cues: CaptionCue[]): void {
    setSource({
      kind: 'upload',
      name: 'Pasted subtitles',
      uri: null,
      cues,
      videoKey: pastedKeyFor(cues),
    })
    setActiveVideo(null)
    setShelf(null)
    setCaptionMeta(null)
    setCaptionTitle('Pasted subtitles')
    setFallbackCues(null)
    setCaptionProblem(null)
    setPendingUpload(null)
    setSourceOpen(false)
    setDownloadSheetOpen(false)
    setPasting(false)
    setPastedText('')
    setQueue([])
    setBubble(null)
    timeRef.current = 0
    playbackClock.value = 0
    paintedRef.current = { sec: -1, cue: -1 }
    setVideoSize(null)
    setTime(0)
    setStartAt(0)
    setDuration(0)
    setProblem(null)
    setNotice(null)
    setPlaybackFailure(null)
    setFullscreen(false)
    setChromeVisible(true)
  }

  function usePastedSubtitles(): void {
    try {
      const cues = parseSubtitleFile(pastedText)
      if (pendingUpload) startUpload(pendingUpload, cues)
      else if (
        source.kind === 'youtube' ||
        source.kind === 'offline' ||
        (source.kind === 'upload' && source.uri !== null)
      ) {
        attachFallbackCues(cues)
      } else startPasted(cues)
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Those subtitles could not be read.')
    }
  }

  /* ------------------------------- subtitles ------------------------------- */

  const layout: SubtitleLayout = settings.playerUseGlobalLayout
    ? {
        ...settings.playerSubtitleLayout,
        // The shared global layout has no width field, so the box width lives
        // in the native per-video layout and is merged back in here.
        width: subtitleLayout.width ?? DEFAULT_SUBTITLE_WIDTH,
      }
    : subtitleLayout

  function updateLayout(patch: Partial<SubtitleLayout>): void {
    layoutCommitRef.current = Date.now()
    const next: SubtitleLayout = {
      x: layout.x,
      y: layout.y,
      fontSize: layout.fontSize,
      width: layout.width ?? DEFAULT_SUBTITLE_WIDTH,
      ...patch,
    }
    // Keep the native width (and the last placement) with this video; the
    // shared settings shape only carries x, y and fontSize.
    setSubtitleLayout(next)
    void writeSubtitleLayout(videoKey, next)
    if (settings.playerUseGlobalLayout) {
      updateSettings({
        playerSubtitleLayout: {
          x: next.x,
          y: next.y,
          fontSize: next.fontSize,
        },
      })
    }
  }

  /** A drag or resize on the video commits the new geometry and ends move mode. */
  function moveSubtitle(next: SubtitleLayout, commit = true): void {
    if (!commit) return
    updateLayout({
      x: next.x,
      y: next.y,
      ...(typeof next.width === 'number' ? { width: next.width } : {}),
    })
    // The adjustment is finished: bring the deck (and the play controls) back
    // immediately instead of leaving the reader in an empty editing state.
    setSubtitleMoveMode(false)
    setChromeVisible(true)
  }

  function seekBy(delta: number): void {
    const limit = durationRef.current > 0 ? durationRef.current : timeRef.current + Math.abs(delta)
    const next = Math.max(0, Math.min(limit, timeRef.current + delta))
    timeRef.current = next
    pendingSeekRef.current = { target: next, at: Date.now() }
    playbackClock.value = next
    paintedRef.current = { sec: Math.floor(next), cue: -1 }
    setTime(next)
    setSeekSignal({ time: next, nonce: Date.now() })
  }

  function seekTo(seconds: number): void {
    const limit = durationRef.current > 0 ? durationRef.current : seconds
    const next = Math.max(0, Math.min(limit, seconds))
    timeRef.current = next
    pendingSeekRef.current = { target: next, at: Date.now() }
    playbackClock.value = next
    paintedRef.current = { sec: Math.floor(next), cue: -1 }
    setTime(next)
    setSeekSignal({ time: next, nonce: Date.now() })
  }

  const changeSyncOffset = useCallback(
    (delta: number) => {
      const next = clampSubtitleSyncOffset(syncOffsetRef.current + delta)
      syncOffsetRef.current = next
      setSyncOffset(next)
      if (videoKey) void writeSubtitleSync(videoKey, next)
    },
    [videoKey],
  )

  function endSyncHold(): void {
    if (syncDelayRef.current) clearTimeout(syncDelayRef.current)
    if (syncRepeatRef.current) clearInterval(syncRepeatRef.current)
    syncDelayRef.current = null
    syncRepeatRef.current = null
  }

  /** Stepper press: one step now, then repeat while held (like a long-press seek). */
  function beginSyncHold(dir: 1 | -1): void {
    endSyncHold()
    changeSyncOffset(dir * 0.1)
    syncDelayRef.current = setTimeout(() => {
      syncRepeatRef.current = setInterval(() => changeSyncOffset(dir * 0.1), 90)
    }, 450)
  }

  useEffect(
    () => () => {
      if (syncDelayRef.current) clearTimeout(syncDelayRef.current)
      if (syncRepeatRef.current) clearInterval(syncRepeatRef.current)
    },
    [],
  )

  // Fresh values for the stable PanResponder tap layer below.
  const playingRef = useRef(playing)
  playingRef.current = playing
  const seekByRef = useRef(seekBy)
  seekByRef.current = seekBy
  const seekSecondsRef = useRef(settings.playerSeekSeconds)
  seekSecondsRef.current = settings.playerSeekSeconds

  // The centre pause button fades like a normal player, but stays while paused.
  useEffect(() => {
    if (!fsShowPause || !playing) return
    const timer = setTimeout(() => setFsShowPause(false), 2500)
    return () => clearTimeout(timer)
  }, [fsShowPause, playing])

  useEffect(() => {
    if (!seekFlash) return
    const timer = setTimeout(() => setSeekFlash(null), 650)
    return () => clearTimeout(timer)
  }, [seekFlash])

  // Leaving fullscreen gates every holdFast consumer at render time, and the
  // next touch grant clears any stale hold (see the tap layer below).
  useEffect(
    () => () => {
      if (longTimerRef.current) clearTimeout(longTimerRef.current)
      if (singleTimerRef.current) clearTimeout(singleTimerRef.current)
    },
    [],
  )

  function changeRate(rate: number): void {
    setPlaybackRate(rate)
    void writePlayerSession({ playbackRate: rate })
  }

  function changeQuality(next: string): void {
    setQuality(next)
    void writePlayerSession({ quality: next })
  }

  /**
   * Opens the quality picker for YouTube links, or keeps a local file. The
   * same button pauses an active/queued transfer (keeping its partial file)
   * and resumes a paused one.
   */
  function requestDownload(): void {
    if (!profile || !downloadVideoId) {
      setNotice('Open a video before saving it for offline viewing.')
      return
    }
    if (downloadBusy) {
      pauseDownload(profile.id, downloadVideoId)
      downloadNoticeRef.current = null
      setNotice('Download paused. Resume it any time — the part already downloaded is kept.')
      return
    }
    if (downloadJob?.phase === 'paused' || downloadJob?.phase === 'error') {
      resumeDownload(profile.id, downloadVideoId)
      downloadNoticeRef.current = 'Resuming download…'
      setNotice('Resuming download…')
      return
    }
    if (source.kind === 'offline') {
      setNotice(
        'This video is already saved on this phone. Delete it in Downloads to download it again in another quality.',
      )
      return
    }
    if (downloadRecord) {
      // The row is useful only while its file is still on disk. A cleared file
      // means this is effectively a missing download, so replace it.
      let intact = false
      try {
        intact = new File(downloadRecord.fileUri).exists
      } catch {
        intact = false
      }
      if (intact) {
        setNotice(
          'This video is already saved on this phone. Delete it in Downloads to download it again in another quality.',
        )
        return
      }
    }
    if (source.kind === 'youtube') {
      setDownloadSheetOpen(true)
      return
    }
    if (source.kind === 'upload' && source.uri) {
      setNotice('Keeping this video file on the phone…')
      void startLocalDownload(profile.id, {
        name: source.name,
        uri: source.uri,
        // Carry a manually attached track into the offline copy too.
        cues: effectiveCues,
        durationSeconds: durationRef.current > 0 ? durationRef.current : null,
        sourceKey: source.videoKey,
      })
    }
  }

  function openFullscreen(): void {
    // Remember where the reader was in the page before the stage takes it over.
    restoreOffsetRef.current = contentOffsetRef.current
    setChromeVisible(true)
    setSubtitleMoveMode(false)
    setFullscreen(true)
  }

  function closeFullscreen(): void {
    setSubtitleMoveMode(false)
    setChromeVisible(true)
    setFullscreen(false)
  }

  function handleTime(next: number): void {
    const pending = pendingSeekRef.current
    if (pending) {
      if (Math.abs(next - pending.target) <= 2) {
        pendingSeekRef.current = null
      } else if (Date.now() - pending.at < 800) {
        // Still reporting the pre-seek spot: keep the optimistic position
        // instead of snapping the bar back, then jumping forward again.
        return
      } else {
        pendingSeekRef.current = null
      }
    }
    timeRef.current = next
    // The seek bar reads this shared clock on the UI thread every tick; the
    // React tree below only repaints when the displayed second or the active
    // subtitle cue changes. Repainting this whole screen (transcript, queue,
    // related list) at the native 10Hz tick was the player's lag.
    playbackClock.value = next
    const sec = Math.floor(next)
    const cue =
      effectiveCues.length > 0 ? cueAtTime(effectiveCues, next - syncOffsetRef.current) : -1
    if (sec !== paintedRef.current.sec || cue !== paintedRef.current.cue) {
      paintedRef.current = { sec, cue }
      setTime(next)
    }
  }

  function handleDuration(next: number): void {
    if (next > 0 && next !== durationRef.current) setDuration(next)
  }

  function handlePlaying(next: boolean): void {
    setPlaying(next)
    if (!next) playbackClock.value = timeRef.current
  }

  function handleEnded(): void {
    handlePlaying(false)
    if (source.kind === 'offline' || source.kind === 'upload') {
      // A finished file starts from the top next time instead of reopening at
      // its last frame (which would instantly end again).
      seekTo(0)
      setStartAt(0)
      if (source.kind === 'offline' && profile) {
        void updateVideoDownloadPosition(
          profile.id,
          source.videoId,
          0,
          durationRef.current,
        ).catch(() => undefined)
      }
      return
    }
    if (source.kind !== 'youtube') return
    const next = related.find((video) => video.videoId !== source.videoId)
    if (autoplay && next) {
      playYouTube(next.videoId, next)
      setNotice(`Playing next: ${next.title}`)
    }
  }

  /* ------------------------------- Persian --------------------------------- */

  function updateQueuePersian(
    surface: string,
    sentence: string,
    persian: string | null,
    persianNote: string | null,
    model: string,
    status: 'ready' | 'failed',
  ): void {
    const key = videoKeyRef.current
    setQueue((current) => {
      const next = current.map((item) =>
        item.surface === surface && item.sentence === sentence
          ? {
              ...item,
              persian,
              persianNote,
              persianStatus: status,
              persianSentence: sentence,
              persianModel: model,
            }
          : item,
      )
      void saveVideoQueue(key, next)
      return next
    })
  }

  async function fetchPersian(
    word: string,
    selection: string,
    sentence: string,
    cue: string,
  ): Promise<{
    persian: string | null
    persianNote: string | null
    lemma: string | null
    formNote: string | null
    source: 'library' | 'ai' | null
    error: string | null
  }> {
    if (!profile)
      return {
        persian: null,
        persianNote: null,
        lemma: null,
        formNote: null,
        source: null,
        error: 'No profile is active.',
      }
    const cached = await readPersianCache(videoKeyRef.current, selection, sentence, bubbleModel)
    if (cached) {
      updateQueuePersian(word, sentence, cached.persian, cached.persianNote, bubbleModel, 'ready')
      return {
        persian: cached.persian,
        persianNote: cached.persianNote,
        lemma: cached.lemma ?? null,
        formNote: cached.formNote ?? null,
        source: cached.source,
        error: null,
      }
    }
    const requestKey = `${bubbleModel}|||${selection.toLocaleLowerCase('de')}|||${sentence}`
    const inflight = persianRequests.current.get(requestKey)
    if (inflight) return inflight
    const pending = (async () => {
      beginInteractiveAi()
      try {
        const answer = await requestPersianOnly(profile.id, {
          selection,
          context: sentence,
          cue,
          model: bubbleModel,
        })
        if (answer.persian) {
          await writePersianCache(
            videoKeyRef.current,
            selection,
            sentence,
            {
              persian: answer.persian,
              persianNote: answer.persianNote,
              lemma: answer.lemma ?? null,
              formNote: answer.formNote ?? null,
              source: 'ai',
            },
            bubbleModel,
          )
        }
        updateQueuePersian(
          word,
          sentence,
          answer.persian,
          answer.persianNote,
          bubbleModel,
          answer.persian ? 'ready' : 'failed',
        )
        return {
          persian: answer.persian,
          persianNote: answer.persianNote,
          lemma: answer.lemma ?? null,
          formNote: answer.formNote ?? null,
          source: answer.source ?? null,
          error: answer.error,
        }
      } catch (error) {
        updateQueuePersian(word, sentence, null, null, bubbleModel, 'failed')
        return {
          persian: null,
          persianNote: null,
          lemma: null,
          formNote: null,
          source: null,
          error: persianErrorMessage(error),
        }
      } finally {
        endInteractiveAi()
      }
    })()
    persianRequests.current.set(requestKey, pending)
    void pending.finally(() => persianRequests.current.delete(requestKey))
    return pending
  }

  function nextCueText(index: number): string {
    return effectiveCues[index + 1]?.text ?? ''
  }

  function cueIndexFor(sentence: string): number {
    return effectiveCues.findIndex((cue) => cue.text === sentence)
  }

  async function openBubble(
    word: string,
    sentence: string,
    anchor?: BubbleAnchor,
  ): Promise<void> {
    const index = cueIndexFor(sentence)
    const cue = effectiveCues[index]?.text ?? sentence
    const next = index >= 0 ? nextCueText(index) : ''
    const detected = detectSeparableVerb(word, sentence, cue, next)
    const selection = detected?.infinitive ?? word
    const version = bubbleVersion.current + 1
    bubbleVersion.current = version
    setBubble({
      id: version,
      word,
      selection,
      sentence,
      cue,
      persian: null,
      persianNote: null,
      lemma: null,
      formNote: null,
      source: null,
      loading: true,
      error: null,
      anchor: anchor ?? null,
    })
    const result = await fetchPersian(word, selection, sentence, cue)
    if (bubbleVersion.current !== version) return
    setBubble((current) =>
      current && current.word === word
        ? {
            ...current,
            persian: result.persian,
            persianNote: result.persianNote,
            lemma: result.lemma,
            formNote: result.formNote,
            source: result.source,
            loading: false,
            error: result.error,
          }
        : current,
    )
  }

  function toggleQueue(word: string, sentence: string, atTime?: number): void {
    const normalized = word.toLocaleLowerCase('de')
    const existing = queueRef.current.find(
      (item) => item.surface.toLocaleLowerCase('de') === normalized && item.sentence === sentence,
    )
    if (existing) {
      const next = queueRef.current.filter((item) => item.id !== existing.id)
      setQueue(next)
      void saveVideoQueue(videoKey, next)
      return
    }
    if (queueRef.current.length >= settings.queueLimit) {
      setNotice(`The queue is full (${settings.queueLimit} words). Save or remove a word first.`)
      return
    }
    const index = cueIndexFor(sentence)
    const cue = effectiveCues[index]?.text ?? sentence
    const detected = detectSeparableVerb(word, sentence, cue, index >= 0 ? nextCueText(index) : '')
    const item: QueueItem = {
      id: `q${Date.now()}-${Math.round(Math.random() * 1_000_000)}`,
      surface: word,
      sentence,
      cue,
      videoId: youtubeId,
      videoTitle: studyTitle,
      time: atTime ?? timeRef.current,
      groupId: shelf?.groupId ?? null,
      categoryId,
      videoKey: videoKey ?? 'adhoc',
      infinitive:
        detected && detected.infinitive.toLocaleLowerCase('de') !== normalized
          ? detected.infinitive
          : null,
      particle: detected?.particle ?? null,
      persian: null,
      persianNote: null,
      persianStatus: 'idle',
      persianSentence: null,
      persianModel: null,
    }
    const next = [...queueRef.current, item]
    setQueue(next)
    void saveVideoQueue(videoKey, next)
    setNotice(null)
  }

  function tapSubtitleWord(
    word: string,
    sentence: string,
    point?: BubbleAnchor,
  ): void {
    const normalized = word.toLocaleLowerCase('de')
    const queued = queueRef.current.find(
      (item) =>
        item.surface.toLocaleLowerCase('de') === normalized && item.sentence === sentence,
    )
    const removedKey = `${normalized}|${sentence}`

    if (settings.subtitleTap === 'queue') {
      // Same tap toggles: the first adds, the next removes.
      toggleQueue(word, sentence)
      return
    }
    // Web parity for the Persian modes: a word that is already queued is
    // removed on tap in both, so the highlight behaves like a toggle.
    if (queued) {
      removedByTapRef.current.add(removedKey)
      toggleQueue(word, sentence)
      if (settings.subtitleTap === 'persian') {
        // "Persian + queue": the second tap is the undo of the add. Close the
        // bubble and stop there; only the adding tap opens one.
        if (bubble && bubble.word === word && bubble.sentence === sentence) {
          setBubble(null)
        }
        return
      }
    } else if (
      settings.subtitleTap === 'persian' ||
      removedByTapRef.current.has(removedKey)
    ) {
      removedByTapRef.current.delete(removedKey)
      toggleQueue(word, sentence)
    }

    // Only a word tapped inside the inline picture keeps its bubble over the
    // picture; transcript taps may float anywhere on the page. The picture
    // scrolls with the page now, so measure it at tap time instead of trusting
    // a rect captured at layout: its window position depends on scroll offset.
    const open = (bounds: BubbleBounds | null) => {
      setBubbleBounds(bounds)
      void openBubble(word, sentence, point)
    }
    if (fullscreen || !point || !picInnerRef.current) {
      open(null)
      return
    }
    picInnerRef.current.measureInWindow((x, y, w, h) => {
      if (w <= 0 || h <= 0) {
        open(null)
        return
      }
      const inside =
        point.x >= x && point.x <= x + w && point.y >= y && point.y <= y + h
      open(inside ? { x, y, width: w, height: h } : null)
    })
  }

  /* -------------------------------- queue ---------------------------------- */

  /**
   * Where a queued word files. A queue item snapshots its category/title when
   * tapped, but the file may have been renamed or moved since — the current
   * shelf (this playback's assignment) wins over that stale snapshot.
   */
  async function resolveQueueDestination(item: QueueItem) {
    if (!profile) return null
    return resolveVideoSection(
      profile.id,
      shelf
        ? { groupId: shelf.groupId, categoryId, title: shelf.title }
        : {
            groupId: item.groupId,
            categoryId: item.categoryId,
            title: item.videoTitle ?? studyTitle,
          },
    )
  }

  async function openWordSheet(item: QueueItem): Promise<void> {
    if (!profile || resolving) return
    setResolving(true)
    try {
      const dest = await resolveQueueDestination(item)
      setWordSheet({
        selection: item.infinitive ?? item.surface,
        sentence: item.sentence,
        cue: item.cue ?? undefined,
        sectionIds: dest ? [dest.sectionId] : [],
        itemId: item.id,
      })
    } finally {
      setResolving(false)
    }
  }

  async function openBubbleWordSheet(): Promise<void> {
    if (!bubble || !profile || resolving) return
    setResolving(true)
    try {
      const dest = await resolveVideoSection(profile.id, {
        groupId: shelf?.groupId ?? null,
        categoryId,
        title: studyTitle,
      })
      setWordSheet({
        selection: bubble.lemma?.trim() || bubble.selection,
        sentence: bubble.sentence,
        cue: bubble.cue,
        sectionIds: dest ? [dest.sectionId] : [],
      })
      setBubble(null)
    } finally {
      setResolving(false)
    }
  }

  async function fetchQueueMeanings(): Promise<void> {
    if (!profile || fetchingQueue) return
    const items = [...queueRef.current]
    if (items.length === 0) return
    setFetchingQueue(true)
    setNotice(null)
    let saved = 0
    let skipped = 0
    let failed = 0
    const done = new Set<string>()
    try {
      const existing = new Set((await listLemmas(profile.id)).map(normalizeGermanLemma))
      for (const item of items) {
        try {
          const answers = await requestMeaningForSelection(profile.id, {
            selection: item.infinitive ?? item.surface,
            context: item.sentence,
            cue: item.cue ?? undefined,
            model: settings.defaultModel,
          })
          const answer = answers[0]
          if (!answer) {
            failed += 1
            continue
          }
          const key = normalizeGermanLemma(answer.lemma)
          if (existing.has(key)) {
            skipped += 1
            done.add(item.id)
            continue
          }
          const dest = await resolveQueueDestination(item)
          await createWord(
            profile.id,
            aiWordToWord(answer),
            dest ? [dest.sectionId] : [],
            [],
          )
          existing.add(key)
          done.add(item.id)
          saved += 1
        } catch {
          failed += 1
        }
      }
      const next = queueRef.current.filter((item) => !done.has(item.id))
      setQueue(next)
      void saveVideoQueue(videoKey, next)
      setNotice(
        [
          saved > 0 ? `Saved ${saved} word${saved === 1 ? '' : 's'}.` : null,
          skipped > 0 ? `${skipped} already in the library.` : null,
          failed > 0 ? `${failed} could not be fetched.` : null,
        ]
          .filter(Boolean)
          .join(' ') || 'Nothing was saved.',
      )
    } finally {
      setFetchingQueue(false)
    }
  }

  /* ----------------------------- meta actions ------------------------------ */

  useEffect(() => {
    if (!profile) return
    let cancelled = false
    void listFollowedChannels(profile.id)
      .then((rows) => {
        if (!cancelled) setFollowedChannelIds(new Set(rows.map((row) => row.channelId)))
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [profile])

  useEffect(() => {
    if (!optionsOpen) return
    let cancelled = false
    void listPersianCache(videoKey).then((entries) => {
      if (!cancelled) setCachedMeanings(entries)
    })
    return () => {
      cancelled = true
    }
  }, [optionsOpen, videoKey])

  // Web auto-fetch: once a batch is ready, look its meanings up on its own.
  const autoFetchAttempted = useRef('')
  useEffect(() => {
    if (!settings.autoFetchMeanings || fetchingQueue) return
    if (queue.length < settings.autoFetchBatchSize) return
    const signature = queue.map((item) => item.id).sort().join(',')
    if (autoFetchAttempted.current === signature) return
    autoFetchAttempted.current = signature
    void fetchQueueMeanings()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fetchQueueMeanings reads refs
  }, [settings.autoFetchMeanings, settings.autoFetchBatchSize, queue, fetchingQueue])

  function refreshCached(): void {
    void listPersianCache(videoKey).then(setCachedMeanings)
  }

  function forgetMeaning(entry: PersianCacheEntry): void {
    void removePersianCache(videoKey, entry.selection, entry.sentence).then(() => {
      setCacheNotice(`Removed “${entry.selection}”.`)
      refreshCached()
    })
  }

  function forgetEveryMeaning(): void {
    void clearPersianCache(videoKey).then(() => {
      setCacheNotice('Every saved meaning for this video was removed.')
      refreshCached()
    })
  }

  async function regenerateMeaning(entry: PersianCacheEntry): Promise<void> {
    if (regeneratingKey) return
    const key = `${entry.selection}|||${entry.sentence}`
    setRegeneratingKey(key)
    setCacheNotice(null)
    try {
      await removePersianCache(videoKey, entry.selection, entry.sentence)
      const result = await fetchPersian(
        entry.selection,
        entry.selection,
        entry.sentence,
        entry.sentence,
      )
      setCacheNotice(
        result.persian
          ? `New meaning for “${entry.selection}”.`
          : `No new meaning came back for “${entry.selection}”.`,
      )
    } finally {
      setRegeneratingKey(null)
      refreshCached()
    }
  }

  function resetPlayer(): void {
    setProblem(null)
    setSource({ kind: 'none' })
    setActiveVideo(null)
    setShelf(null)
    setFallbackCues(null)
    setCaptions(null)
    setCaptionMeta(null)
    setCaptionTitle('')
    setCaptionProblem(null)
    setQueue([])
    setBubble(null)
    setRelated([])
    timeRef.current = 0
    playbackClock.value = 0
    paintedRef.current = { sec: -1, cue: -1 }
    setVideoSize(null)
    setTime(0)
    setStartAt(0)
    setDuration(0)
    setPlaying(false)
    setNotice(null)
    setPlaybackFailure(null)
    setSourceOpen(true)
    setTranscriptOpen(false)
    setDownloadSheetOpen(false)
    setFullscreen(false)
    setChromeVisible(true)
  }

  function copyVideoLink(): void {
    if (!youtubeId) return
    void Clipboard.setStringAsync(`https://www.youtube.com/watch?v=${youtubeId}`).then(
      () => setNotice('Video link copied.'),
      () => setNotice('The link could not be copied.'),
    )
  }

  async function toggleMetaFollow(): Promise<void> {
    if (!profile || !metaChannelId || followBusy) return
    setFollowBusy(true)
    try {
      if (followedChannelIds.has(metaChannelId)) {
        await unfollowChannelLocal(profile.id, metaChannelId)
        setFollowedChannelIds((current) => {
          const next = new Set(current)
          next.delete(metaChannelId)
          return next
        })
      } else {
        await followChannelLocal(
          profile.id,
          channelSummaryToFollow({
            channelId: metaChannelId,
            title: metaChannelTitle,
            handle: '',
            avatarUrl: metaChannelAvatar ?? '',
            bannerUrl: '',
            description: '',
            subscriberText: '',
            category: 'other' as const,
          }),
        )
        setFollowedChannelIds((current) => new Set(current).add(metaChannelId))
      }
    } catch {
      setNotice('That channel could not be updated. Try again.')
    } finally {
      setFollowBusy(false)
    }
  }

  /* -------------------------------- render --------------------------------- */

  // Cue lookups run on subtitle time: the playback clock shifted by this
  // video's sync offset (positive delays the captions on screen).
  const subtitleTime = time - syncOffset
  const youtubeCueWindow =
    effectiveCues.length > 0
      ? cueWindow(
          effectiveCues,
          subtitleTime,
          settings.subtitleMode === 'overlay' ? settings.subtitleOverlayLines : settings.subtitleLines,
        )
      : []
  // Web parity: cueAtTime takes the LAST cue containing `time`. YouTube
  // rolling captions overlap, so a first-match find highlighted the previous
  // line while the last shown line was the one being spoken.
  const cueAt = effectiveCues.length > 0 ? cueAtTime(effectiveCues, subtitleTime) : -1
  const activeCueIndex = cueAt >= 0 ? cueAt : undefined
  const overlayCues = settings.subtitleMode === 'overlay' ? youtubeCueWindow : []
  const lineCues = settings.subtitleMode === 'lines' ? youtubeCueWindow : []
  const position = time
  const saveVideoInput =
    source.kind === 'youtube'
      ? activeVideo ?? (captionMeta ? summaryFromMeta(captionMeta) : null)
      : source.kind === 'offline' && source.provider === 'youtube'
        ? activeVideo
        : null
  // A link opened without server metadata still downloads: the on-device
  // resolver fills in the title, channel and duration from the stream.
  const downloadSource: YoutubeVideoSummary | null =
    source.kind === 'youtube'
      ? activeVideo ??
        (captionMeta ? summaryFromMeta(captionMeta) : null) ?? {
          videoId: source.videoId,
          title: captionTitle || studyTitle,
          channelId: null,
          channelTitle: '',
          channelAvatarUrl: null,
          thumbnailUrl: `https://i.ytimg.com/vi/${source.videoId}/hqdefault.jpg`,
          durationText: null,
          durationSeconds: duration > 0 ? duration : null,
          viewCountText: null,
          publishedText: null,
          publishedAt: null,
        }
      : null
  const hasVideo =
    source.kind === 'youtube' ||
    source.kind === 'offline' ||
    (source.kind === 'upload' && source.uri !== null)
  const canSeek = hasVideo
  const pc = playerThemeColors(settings, theme)
  const isYoutubeLike =
    source.kind === 'youtube' || (source.kind === 'offline' && source.provider === 'youtube')
  /** Local file playback (downloaded copy or picked file): the app owns its taps. */
  const isLocalPlayer =
    source.kind === 'offline' || (source.kind === 'upload' && source.uri !== null)
  const effectivePlaybackRate = holdFast && fullscreen ? 2 : playbackRate
  const showSourcePanel = sourceOpen || source.kind === 'none'
  const metaChannelId =
    captionMeta?.channelId ??
    activeVideo?.channelId ??
    (source.kind === 'offline' ? source.channelId : null)
  const metaChannelTitle =
    captionMeta?.channelTitle ??
    activeVideo?.channelTitle ??
    (source.kind === 'offline' ? source.channelTitle : '') ??
    ''
  const metaChannelAvatar = activeVideo?.channelAvatarUrl ?? null
  const metaViews = activeVideo?.viewCountText ?? null
  const metaPublished =
    activeVideo?.publishedText ??
    (activeVideo?.publishedAt ? relativeDate(activeVideo.publishedAt) : null)
  const metaDescription = captionMeta?.description ?? ''
  /** Fullscreen always paints overlay-count cues over the picture. */
  const fsOverlayCues =
    effectiveCues.length > 0
      ? cueWindow(effectiveCues, subtitleTime, settings.subtitleOverlayLines)
      : []
  const overlayIndexes = fullscreen ? fsOverlayCues : overlayCues
  /** Inline the deck sits below the picture; fullscreen it floats over it,
      so cues must clear the measured deck height while it is showing.
      Moving subtitles hides that deck (see the chrome below), so the whole
      stage is available while positioning. */
  const overlayBottomInset =
    fullscreen && chromeVisible && !subtitleMoveMode ? fsDeckHeight + 2 : 12
  const bubbleQueueWords = bubble ? queuedFor(queue, bubble.sentence) : null
  const bubbleQueued =
    bubble !== null &&
    bubbleQueueWords !== null &&
    (bubbleQueueWords.has(bubble.word.toLocaleLowerCase('de')) ||
      bubbleQueueWords.has(bubble.selection.toLocaleLowerCase('de')))

  const panelIndexes =
    settings.subtitleMode === 'lines'
      ? lineCues
      : source.kind === 'upload' && !source.uri && effectiveCues.length > 0
        ? cueWindow(effectiveCues, subtitleTime, settings.subtitleLines)
        : []

  const qualityOptions = (() => {
    const levels = [...new Set(qualities.filter(Boolean))]
    const options = [{ value: 'auto', label: 'Auto' }]
    for (const level of levels) {
      options.push({ value: level, label: QUALITY_LABELS[level] ?? level })
    }
    if (quality !== 'auto' && !levels.includes(quality)) {
      options.push({ value: quality, label: QUALITY_LABELS[quality] ?? quality })
    }
    return options
  })()

  const playerElement =
    source.kind === 'youtube' ? (
      <YouTubePlayer
        key={source.videoId}
        videoId={source.videoId}
        seekSignal={seekSignal}
        toggleSignal={toggleSignal}
        paused={paused}
        startSeconds={startAt}
        playbackRate={playbackRate}
        quality={quality}
        fill
        onTime={handleTime}
        onDurationChange={handleDuration}
        onPlayingChange={handlePlaying}
        onQualitiesChange={setQualities}
        onEnded={handleEnded}
        onPlaybackError={setPlaybackFailure}
        // An app-owned tap layer over the iframe keeps vertical drags
        // scrollable with the page (the WebView would otherwise swallow
        // them), and tapping the picture still toggles playback.
        onTap={fullscreen ? undefined : () => setToggleSignal({ nonce: Date.now() })}
      />
    ) : source.kind === 'offline' ? (
      <UploadPlayer
        key={source.uri}
        uri={source.uri}
        paused={paused}
        startSeconds={startAt}
        playbackRate={effectivePlaybackRate}
        seekSignal={seekSignal}
        toggleSignal={toggleSignal}
        fill
        contentFit={fullscreen && fsFitCover ? 'cover' : 'contain'}
        surfaceKey={fullscreen ? 'fs' : 'inline'}
        nativeControls={false}
        onTime={handleTime}
        onDurationChange={handleDuration}
        onPlayingChange={handlePlaying}
        onEnded={handleEnded}
        onPlaybackError={setPlaybackFailure}
        onVideoSize={(width, height) => setVideoSize({ width, height })}
      />
    ) : source.kind === 'upload' && source.uri ? (
      <UploadPlayer
        key={source.uri}
        uri={source.uri}
        paused={paused}
        startSeconds={startAt}
        playbackRate={effectivePlaybackRate}
        seekSignal={seekSignal}
        toggleSignal={toggleSignal}
        fill
        contentFit={fullscreen && fsFitCover ? 'cover' : 'contain'}
        surfaceKey={fullscreen ? 'fs' : 'inline'}
        nativeControls={false}
        onTime={handleTime}
        onDurationChange={handleDuration}
        onPlayingChange={handlePlaying}
        onEnded={handleEnded}
        onPlaybackError={setPlaybackFailure}
        onVideoSize={(width, height) => setVideoSize({ width, height })}
      />
    ) : (
      <View style={styles.placeholder}>
        <Subtitles size={34} color="rgba(255,255,255,0.6)" />
        <AppText size="sm" weight="600" color="rgba(255,255,255,0.8)">
          {source.kind === 'upload' ? 'Subtitle study' : 'No video selected'}
        </AppText>
      </View>
    )

  const panelCardStyle = {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surface,
    padding: 16,
    shadowColor: '#14161e',
    shadowOpacity: theme.mode === 'dark' ? 0.25 : 0.05,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  } as const

  const transcriptPanel =
    transcriptOpen && effectiveCues.length > 0 ? (
      <View style={panelCardStyle}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <AppText size="lg" weight="700">
              Transcript
            </AppText>
            <AppText size="xs" muted style={{ marginTop: 2 }}>
              Tap a word to add it to the queue; tap it again to remove it. Queued words stay
              highlighted here and in the subtitles.
            </AppText>
          </View>
          <IconButton
            size={32}
            accessibilityLabel="Close transcript"
            icon={<X size={16} weight="bold" color={theme.colors.textMuted} />}
            onPress={() => setTranscriptOpen(false)}
          />
        </View>
        <ScrollView
          nestedScrollEnabled
          showsVerticalScrollIndicator={false}
          style={{ marginTop: 12, maxHeight: Math.round(viewport.height * 0.62) }}
          contentContainerStyle={{ gap: 4 }}
        >
          {effectiveCues.map((cue, index) => {
            const active = index === activeCueIndex
            return (
              <Pressable
                key={`${cue.start}-${index}`}
                accessibilityRole="button"
                accessibilityLabel={cue.text}
                onPress={() => seekTo(cue.start + 0.01 + syncOffset)}
                style={({ pressed }) => ({
                  flexDirection: 'row',
                  gap: 12,
                  borderRadius: 14,
                  paddingHorizontal: 8,
                  paddingVertical: 6,
                  backgroundColor: active || pressed ? theme.colors.surface2 : 'transparent',
                })}
              >
                <AppText size="xs" muted style={{ marginTop: 2, fontSize: 12, lineHeight: 16 }}>
                  {formatSeconds(cue.start)}
                </AppText>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <SubtitleText
                    text={cue.text}
                    queued={queuedFor(queue, cue.text)}
                    size="base"
                    content
                    weight={active ? '600' : '400'}
                    onTap={(word) => toggleQueue(word, cue.text, cue.start + syncOffset)}
                  />
                </View>
              </Pressable>
            )
          })}
        </ScrollView>
      </View>
    ) : null

  const queuePanel =
    queue.length > 0 ? (
      <View style={panelCardStyle}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <ListPlus size={20} weight="bold" color={theme.colors.text} />
            <AppText size="lg" weight="700">
              Queue
            </AppText>
            <AppText
              size="xs"
              weight="700"
              muted
              style={{ letterSpacing: 0.9, textTransform: 'uppercase' }}
            >
              {`${queue.length}/${settings.queueLimit}`}
            </AppText>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Button
              title="Clear"
              variant="ghost"
              small
              onPress={() => {
                setQueue([])
                void saveVideoQueue(videoKey, [])
              }}
            />
            <IconButton
              size={36}
              accessibilityLabel={queuePanelOpen ? 'Collapse queue' : 'Expand queue'}
              icon={
                queuePanelOpen ? (
                  <CaretDown size={18} color={theme.colors.textMuted} />
                ) : (
                  <CaretRight size={18} color={theme.colors.textMuted} />
                )
              }
              onPress={() => setQueuePanelOpen((value) => !value)}
            />
          </View>
        </View>
        {queuePanelOpen ? (
          <>
            {queue.length >= settings.queueLimit ? (
              <AppText size="sm" muted style={{ marginTop: 8 }}>
                Queue is full — clear it or raise the limit in Settings → Video.
              </AppText>
            ) : null}
            <View style={{ marginTop: 12, gap: 8 }}>
              {queue.map((item) => {
                const unit = item.infinitive ?? item.surface
                const tappedLabel =
                  item.infinitive && item.infinitive !== item.surface ? item.sentence : null
                return (
                  <View
                    key={item.id}
                    style={{
                      borderRadius: theme.radius.control,
                      borderWidth: 1,
                      borderColor: theme.colors.border,
                      backgroundColor: theme.colors.surface2,
                      paddingHorizontal: 12,
                      paddingVertical: 8,
                    }}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <AppText size="base" weight="600" numberOfLines={1}>
                          {unit}
                        </AppText>
                        {tappedLabel ? (
                          <AppText size="sm" muted numberOfLines={1}>
                            {tappedLabel}
                          </AppText>
                        ) : null}
                      </View>
                      <Button
                        title="Explain"
                        variant="ghost"
                        small
                        icon={<Sparkle size={16} weight="bold" />}
                        disabled={fetchingQueue || resolving}
                        onPress={() => void openWordSheet(item)}
                      />
                      <IconButton
                        size={36}
                        accessibilityLabel={`Remove ${unit} from the queue`}
                        icon={<X size={18} color={theme.colors.textMuted} />}
                        onPress={() => {
                          const next = queue.filter((row) => row.id !== item.id)
                          setQueue(next)
                          void saveVideoQueue(videoKey, next)
                        }}
                      />
                    </View>
                  </View>
                )
              })}
            </View>
            <Button
              title={fetchingQueue ? 'Looking up…' : `Look up all ${queue.length}`}
              variant="primary"
              full
              style={{ marginTop: 12 }}
              disabled={fetchingQueue}
              onPress={() => void fetchQueueMeanings()}
            />
          </>
        ) : null}
      </View>
    ) : null

  const chromeProps = {
    playing,
    position,
    clock: playbackClock,
    duration,
    fitCover: fsFitCover,
    canToggleFit: fullscreen && isLocalPlayer,
    onToggleFit: () => setFsFitCover((value) => !value),
    onHeightChange: (height: number) => {
      if (height !== fsDeckHeight) setFsDeckHeight(height)
    },
    seekSeconds: settings.playerSeekSeconds,
    fullscreen,
    canSeek,
    playbackFailed: playbackFailure !== null,
    downloadState,
    downloadProgress,
    canDownload: downloadVideoId !== null,
    canMoveSubtitles: overlayIndexes.length > 0,
    moveSubtitles: subtitleMoveMode,
    insetTop: insets.top,
    insetBottom: insets.bottom,
    insetLeft: insets.left,
    insetRight: insets.right,
    onTogglePlayback: () => setToggleSignal({ nonce: Date.now() }),
    onSeekTo: seekTo,
    onSeekBy: seekBy,
    onToggleFullscreen: () => {
      if (fullscreen) closeFullscreen()
      else openFullscreen()
    },
    onOpenOptions: () => {
      setConfirmClearQueue(false)
      setOptionsOpen(true)
    },
    onDownload: requestDownload,
    onToggleMoveSubtitles: () => setSubtitleMoveMode((active) => !active),
    onShowControls: () => setChromeVisible(true),
    onHideControls: () => setChromeVisible(false),
  }

  /**
   * Fullscreen tap layer for local files, like a normal media player: a tap
   * outside the subtitles shows the centre pause button, a double tap on the
   * left/right thirds seeks by the reader's selected amount, and holding the
   * picture plays at 2x until release. YouTube keeps its own in-frame taps.
   * Plain JS timers/refs (no worklets) so every callback reads fresh values.
   */
  const stageResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          movedRef.current = false
          holdingRef.current = false
          setHoldFast(false)
          if (longTimerRef.current) clearTimeout(longTimerRef.current)
          longTimerRef.current = setTimeout(() => {
            if (!playingRef.current) return
            holdingRef.current = true
            setHoldFast(true)
          }, 300)
        },
        onPanResponderMove: (_event, gesture) => {
          if (Math.abs(gesture.dx) > 12 || Math.abs(gesture.dy) > 12) {
            movedRef.current = true
            if (!holdingRef.current && longTimerRef.current) clearTimeout(longTimerRef.current)
          }
        },
        onPanResponderRelease: (event) => {
          if (longTimerRef.current) clearTimeout(longTimerRef.current)
          if (holdingRef.current) {
            holdingRef.current = false
            setHoldFast(false)
            lastTapRef.current = null
            return
          }
          if (movedRef.current) {
            lastTapRef.current = null
            return
          }
          const now = Date.now()
          const width = stageWidthRef.current || 1
          const x = event.nativeEvent.locationX
          const side: -1 | 0 | 1 = x < width / 3 ? -1 : x > (2 * width) / 3 ? 1 : 0
          if (side === 0) {
            lastTapRef.current = null
            setFsShowPause((value) => !value)
            return
          }
          const last = lastTapRef.current
          if (last && last.side === side && now - last.at < 320) {
            lastTapRef.current = null
            if (singleTimerRef.current) clearTimeout(singleTimerRef.current)
            seekByRef.current(side * seekSecondsRef.current)
            setSeekFlash({ dir: side, nonce: now })
            return
          }
          lastTapRef.current = { at: now, side }
          if (singleTimerRef.current) clearTimeout(singleTimerRef.current)
          singleTimerRef.current = setTimeout(() => {
            lastTapRef.current = null
            setFsShowPause((value) => !value)
          }, 320)
        },
        onPanResponderTerminate: () => {
          if (longTimerRef.current) clearTimeout(longTimerRef.current)
          if (singleTimerRef.current) clearTimeout(singleTimerRef.current)
          holdingRef.current = false
          setHoldFast(false)
          lastTapRef.current = null
        },
      }),
    [],
  )

  return (
    <View style={[styles.root, { backgroundColor: theme.colors.bg }]}>
      {/*
        One player instance for both modes, and it sits in the normal page
        flow: scrolling the page moves the stage away instead of a pinned
        overlay following the reader. Fullscreen reuses the same instance as
        the page's only (non-scrolling) content, so the WebView never remounts;
        the stack morphs from the inline card (source panel + picture + deck +
        lines) to a full-screen column (picture flexing above the deck).
      */}
      <ScrollView
        ref={contentScrollRef}
        style={styles.content}
        scrollEnabled={!fullscreen}
        onScroll={(event) => {
          // While fullscreen the page is the stage alone; remembering that
          // offset would lose the reader's real place in the page.
          if (fullscreenRef.current) return
          contentOffsetRef.current = event.nativeEvent.contentOffset.y
        }}
        scrollEventThrottle={16}
        contentContainerStyle={
          fullscreen
            ? { flexGrow: 1 }
            : {
                paddingTop: insets.top + 12,
                paddingHorizontal: 16,
                paddingBottom: aboveTabBar(insets.bottom),
                gap: 16,
              }
        }
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        nestedScrollEnabled
      >
      <View style={fullscreen ? styles.stackFullscreen : { gap: 12 }}>
        {!fullscreen ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back"
            onPress={() => backRef.current()}
            style={({ pressed }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              alignSelf: 'flex-start',
              paddingVertical: 6,
              paddingRight: 12,
              opacity: pressed ? 0.7 : 1,
            })}
          >
            <ArrowLeft size={18} weight="bold" color={theme.colors.text} />
            <AppText size="sm" weight="700">
              Back
            </AppText>
          </Pressable>
        ) : null}
        {!fullscreen && showSourcePanel ? (
          <View
            style={{
              borderRadius: theme.radius.card,
              borderWidth: 1,
              borderColor: theme.colors.border,
              backgroundColor: theme.colors.surface,
              padding: viewport.width >= 640 ? 20 : 16,
              shadowColor: '#14161e',
              shadowOpacity: theme.mode === 'dark' ? 0.3 : 0.07,
              shadowRadius: 10,
              shadowOffset: { width: 0, height: 3 },
              elevation: 2,
            }}
          >
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
              <View style={{ flex: 1, minWidth: 200 }}>
                <AppText size="lg" weight="700">
                  Open a video
                </AppText>
                <AppText size="sm" muted style={{ marginTop: 2 }}>
                  Paste a YouTube link, or upload a local video with its subtitle file.
                </AppText>
              </View>
              {source.kind !== 'none' ? (
                <IconButton
                  size={36}
                  accessibilityLabel="Close source panel"
                  icon={<X size={17} weight="bold" color={theme.colors.textMuted} />}
                  onPress={() => {
                    setSourceOpen(false)
                    setPendingUpload(null)
                  }}
                />
              ) : null}
            </View>

            {pendingUpload ? (
              <View
                style={{
                  marginTop: 12,
                  borderRadius: theme.radius.control,
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                  padding: 12,
                  gap: 8,
                }}
              >
                <AppText size="sm" weight="600" numberOfLines={1}>
                  {pendingUpload.name}
                </AppText>
                <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                  <Button
                    title="Choose subtitles"
                    small
                    variant="primary"
                    icon={<UploadSimple size={15} weight="bold" />}
                    onPress={() => void pickSubtitleFile()}
                  />
                  <Button
                    title="Paste subtitles"
                    small
                    variant="outline"
                    onPress={() => setPasting(true)}
                  />
                  <Button
                    title="Start without"
                    small
                    variant="ghost"
                    onPress={() => startUpload(pendingUpload, [])}
                  />
                </View>
              </View>
            ) : (
              <>
                <View
                  style={{
                    marginTop: 12,
                    flexDirection: viewport.width >= 640 ? 'row' : 'column',
                    gap: 8,
                    alignItems: viewport.width >= 640 ? 'flex-end' : 'stretch',
                  }}
                >
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Input
                      label="YouTube link"
                      value={link}
                      onChangeText={setLink}
                      placeholder="Paste a video or playlist URL…"
                      autoCapitalize="none"
                      autoCorrect={false}
                      onSubmitEditing={openLink}
                      style={{ marginBottom: 0 }}
                    />
                  </View>
                  <Button
                    title="Load video"
                    variant="primary"
                    icon={<LinkIcon size={18} weight="bold" />}
                    style={viewport.width >= 640 ? { flexShrink: 0 } : { alignSelf: 'stretch' }}
                    onPress={openLink}
                  />
                </View>

                <View
                  style={{
                    marginTop: 16,
                    borderTopWidth: 1,
                    borderTopColor: theme.colors.border,
                    paddingTop: 12,
                  }}
                >
                  <AppText
                    size="xs"
                    weight="700"
                    muted
                    style={{ letterSpacing: 0.9, textTransform: 'uppercase', marginBottom: 8 }}
                  >
                    Or upload your own
                  </AppText>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <Button
                      title="Video file"
                      variant="outline"
                      icon={<UploadSimple size={18} weight="bold" />}
                      style={{ flex: 1 }}
                      onPress={() => void pickVideo()}
                    />
                    <Button
                      title="Subtitle file (.vtt/.srt)"
                      variant="outline"
                      icon={<UploadSimple size={18} weight="bold" />}
                      style={{ flex: 1 }}
                      onPress={() => void pickSubtitleFile()}
                    />
                  </View>
                </View>

                <Button
                  title={pasting ? 'Hide subtitle box' : 'Paste subtitles'}
                  variant="ghost"
                  full
                  icon={<Subtitles size={16} weight="bold" />}
                  style={{ marginTop: 4 }}
                  onPress={() => setPasting((value) => !value)}
                />
              </>
            )}

            {pasting ? (
              <View style={{ marginTop: 8, gap: 8 }}>
                <TextArea
                  label="Subtitle text (.vtt or .srt)"
                  value={pastedText}
                  onChangeText={setPastedText}
                  placeholder={'1\n00:00:01,000 --> 00:00:04,000\nGuten Tag, wie geht es dir?'}
                  minHeight={140}
                />
                <Button
                  title="Use these subtitles"
                  variant="primary"
                  full
                  disabled={!pastedText.trim()}
                  onPress={usePastedSubtitles}
                />
                <Button
                  title="Choose a subtitle file instead"
                  variant="outline"
                  full
                  onPress={() => void pickSubtitleFile()}
                />
              </View>
            ) : null}

            {problem ? (
              <AppText size="base" color={theme.colors.dangerStrong} style={{ marginTop: 12 }}>
                {problem}
              </AppText>
            ) : null}
          </View>
        ) : null}

        <View
          style={
            fullscreen
              ? styles.cardFullscreen
              : {
                  borderRadius: viewport.width >= 640 ? 24 : 16,
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                  backgroundColor: '#0b0d12',
                  overflow: 'hidden',
                  shadowColor: '#000',
                  shadowOpacity: 0.45,
                  shadowRadius: 30,
                  shadowOffset: { width: 0, height: 12 },
                  elevation: 6,
                }
          }
        >
          <View style={fullscreen ? styles.pictureOuterFullscreen : undefined}>
            <View
              ref={picInnerRef}
              style={fullscreen ? styles.pictureFullscreen : styles.pictureInline}
            >
              <BlurTargetView ref={blurTargetRef} style={{ flex: 1 }}>
                {playerElement}
              </BlurTargetView>
              {fullscreen && isLocalPlayer && !subtitleMoveMode ? (
                <>
                  <View
                    {...stageResponder.panHandlers}
                    onLayout={(event: LayoutChangeEvent) => {
                      stageWidthRef.current = event.nativeEvent.layout.width
                    }}
                    style={StyleSheet.absoluteFill}
                  />
                  {fsShowPause || !playing ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={playing ? 'Pause video' : 'Play video'}
                      onPress={() => setToggleSignal({ nonce: Date.now() })}
                      style={styles.fsCenterButton}
                    >
                      {playing ? (
                        <Pause size={34} weight="fill" color="#fff" />
                      ) : (
                        <Play size={34} weight="fill" color="#fff" />
                      )}
                    </Pressable>
                  ) : null}
                </>
              ) : null}
              {overlayIndexes.length > 0 ? (
                <SubtitleOverlay
                  key={fullscreen ? 'subtitles-fullscreen' : 'subtitles-inline'}
                  cues={effectiveCues}
                  indexes={overlayIndexes}
                  activeIndex={activeCueIndex}
                  layout={layout}
                  blur={settings.subtitleBlur}
                  blurTarget={blurTargetRef}
                  bottomInset={overlayBottomInset}
                  moveMode={subtitleMoveMode}
                  onMove={moveSubtitle}
                  onMoveModeChange={setSubtitleMoveMode}
                  queued={(sentence) => queuedFor(queue, sentence)}
                  onTap={tapSubtitleWord}
                />
              ) : null}
              {fullscreen && isLocalPlayer && seekFlash ? (
                <View
                  pointerEvents="none"
                  style={[
                    styles.fsSeekFlash,
                    seekFlash.dir < 0 ? { left: 20 } : { right: 20 },
                  ]}
                >
                  <AppText size="sm" weight="700" color="#fff">
                    {seekFlash.dir < 0 ? '−' : '+'}
                    {settings.playerSeekSeconds}s
                  </AppText>
                </View>
              ) : null}
              {fullscreen && isLocalPlayer && holdFast ? (
                <View pointerEvents="none" style={styles.fsHoldPill}>
                  <AppText size="sm" weight="700" color="#fff">
                    2×
                  </AppText>
                </View>
              ) : null}
            </View>
          </View>

          {/* Entering subtitle move mode hides the fullscreen deck (and its
              Controls pill, inside PlayerStageChrome) until the session
              ends — tap the captions, the 10s timeout, or leaving
              fullscreen — which restores whatever chromeVisible was. The
              inline deck sits below the picture and hosts the Move button,
              so it stays. */}
          <PlayerStageChrome
            {...chromeProps}
            fullscreen={fullscreen}
            visible={fullscreen ? chromeVisible && !subtitleMoveMode : true}
          />

          {!fullscreen && panelIndexes.length > 0 ? (
            <View
              style={{
                borderTopWidth: 1,
                borderTopColor: pc.border,
                backgroundColor: pc.surface,
                padding: viewport.width >= 640 ? 16 : 12,
              }}
            >
              <SubtitleLines
                cues={effectiveCues}
                indexes={panelIndexes}
                activeIndex={activeCueIndex}
                follow={settings.subtitleFollow}
                onFollowChange={(follow) => updateSettings({ subtitleFollow: follow })}
                queued={(sentence) => queuedFor(queue, sentence)}
                onTap={tapSubtitleWord}
                onSeek={(seconds) => seekTo(seconds + syncOffset)}
                colors={pc}
              />
            </View>
          ) : null}
        </View>
      </View>

      {!fullscreen ? (
        <>
        {source.kind === 'youtube' ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, paddingHorizontal: 4, minHeight: 24 }}>
            {loadingCaptions ? (
              <>
                <ActivityIndicator size="small" color={theme.colors.accent} />
                <AppText size="xs" muted style={{ fontSize: 11, lineHeight: 14 }}>
                  Loading German subtitles…
                </AppText>
              </>
            ) : effectiveCues.length > 0 ? (
              <>
                <Check size={13} weight="bold" color={theme.colors.successStrong} />
                <AppText size="xs" muted style={{ fontSize: 11, lineHeight: 14 }}>
                  {fallbackCues ? 'Using your pasted subtitles' : 'German subtitles ready'}
                </AppText>
              </>
            ) : !captionProblem ? (
              <>
                <Clock size={13} color={theme.colors.textMuted} />
                <AppText size="xs" muted style={{ fontSize: 11, lineHeight: 14 }}>
                  Looking for a German track…
                </AppText>
              </>
            ) : null}
          </View>
        ) : null}

        {source.kind === 'youtube' && captionProblem && !fallbackCues ? (
          <View
            style={{
              borderRadius: 16,
              borderWidth: 1,
              borderColor: rgba(theme.colors.warning, 0.4),
              backgroundColor: rgba(theme.colors.warningSoft, 0.6),
              padding: 16,
            }}
          >
            <AppText size="sm" weight="600">
              German subtitles are not available.
            </AppText>
            <AppText size="sm" muted style={{ marginTop: 4 }}>
              {captionProblem}
            </AppText>
            <Button
              title={pasting ? 'Hide subtitle paste' : 'Paste subtitles instead'}
              variant="ghost"
              small
              style={{ marginTop: 8, alignSelf: 'flex-start', paddingHorizontal: 8 }}
              onPress={() => {
                setPasting((value) => !value)
                setProblem(null)
              }}
            />
            {pasting ? (
              <View style={{ marginTop: 8, gap: 8 }}>
                <TextArea
                  label="Subtitles (.vtt or .srt text)"
                  value={pastedText}
                  onChangeText={setPastedText}
                  placeholder={'WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nHallo Welt'}
                  minHeight={130}
                />
                <Button
                  title="Use pasted subtitles"
                  variant="primary"
                  full
                  disabled={!pastedText.trim()}
                  onPress={usePastedSubtitles}
                />
              </View>
            ) : null}
          </View>
        ) : null}

        {source.kind === 'offline' && effectiveCues.length === 0 ? (
          <View
            style={{
              borderRadius: 16,
              borderWidth: 1,
              borderColor: theme.colors.border,
              backgroundColor: theme.colors.surface,
              padding: 16,
              gap: 8,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 7 }}>
              <Subtitles size={17} color={theme.colors.textMuted} style={{ marginTop: 2 }} />
              <AppText size="sm" muted style={{ flex: 1 }}>
                No German captions were saved with this download.
              </AppText>
            </View>
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              <Button
                title="Paste subtitles"
                small
                variant="outline"
                onPress={() => {
                  setPasting(true)
                  setSourceOpen(true)
                }}
              />
              <Button
                title="Choose file"
                small
                variant="ghost"
                onPress={() => void pickSubtitleFile()}
              />
            </View>
          </View>
        ) : null}

        {problem && !(source.kind === 'youtube' && captionProblem) ? (
          <View style={{ flexDirection: 'row', gap: 7, alignItems: 'flex-start' }}>
            <WarningCircle size={17} color={theme.colors.dangerStrong} style={{ marginTop: 2 }} />
            <AppText size="sm" color={theme.colors.dangerStrong} style={{ flex: 1 }}>
              {problem}
            </AppText>
          </View>
        ) : null}

        {notice ? (
          <View style={{ flexDirection: 'row', gap: 7, alignItems: 'flex-start' }}>
            <CheckCircle size={17} color={theme.colors.success} style={{ marginTop: 2 }} />
            <AppText size="sm" muted style={{ flex: 1 }}>
              {notice}
            </AppText>
            <IconButton
              accessibilityLabel="Dismiss notice"
              icon={<X size={14} color={theme.colors.textMuted} />}
              onPress={() => setNotice(null)}
            />
          </View>
        ) : null}

        {isYoutubeLike ? (
          <View
            style={
              viewport.width >= 1024 && !focusMode && settings.showRelatedVideos
                ? { flexDirection: 'row', gap: 20, alignItems: 'flex-start' }
                : { gap: 16 }
            }
          >
            <View style={{ flex: 1, minWidth: 0, gap: 16 }}>
              <View
                style={{
                  borderRadius: 16,
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                  backgroundColor: theme.colors.surface,
                  padding: 16,
                  shadowColor: '#14161e',
                  shadowOpacity: theme.mode === 'dark' ? 0.25 : 0.05,
                  shadowRadius: 6,
                  shadowOffset: { width: 0, height: 1 },
                  elevation: 1,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                  <PlayCircle size={14} weight="fill" color={theme.colors.textMuted} />
                  <AppText
                    size="xs"
                    weight="700"
                    muted
                    style={{ letterSpacing: 0.9, textTransform: 'uppercase' }}
                  >
                    Now playing
                  </AppText>
                </View>
                <AppText
                  size={viewport.width >= 640 ? '2xl' : 'xl'}
                  weight="700"
                  leading={1.375}
                  style={{ letterSpacing: -0.3 }}
                >
                  {studyTitle}
                </AppText>
                <View style={{ marginTop: 12, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
                  <View
                    style={{
                      width: 40,
                      height: 40,
                      borderRadius: 999,
                      overflow: 'hidden',
                      backgroundColor: theme.colors.surface2,
                      flexShrink: 0,
                    }}
                  >
                    {metaChannelAvatar ? (
                      <Image source={{ uri: metaChannelAvatar }} style={{ width: '100%', height: '100%' }} />
                    ) : metaChannelTitle ? (
                      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
                        <AppText size="sm" weight="700" color={theme.colors.accentStrong}>
                          {metaChannelTitle.slice(0, 1).toUpperCase()}
                        </AppText>
                      </View>
                    ) : (
                      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
                        <Users size={18} color={theme.colors.textMuted} />
                      </View>
                    )}
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Pressable
                      accessibilityRole="button"
                      disabled={!metaChannelId}
                      onPress={() => metaChannelId && onOpenChannel(metaChannelId)}
                    >
                      <AppText size="sm" weight="700" numberOfLines={1}>
                        {metaChannelTitle || 'YouTube'}
                      </AppText>
                    </Pressable>
                    <AppText size="xs" muted numberOfLines={1}>
                      {[metaViews, metaPublished].filter(Boolean).join(' · ') || 'Public YouTube video'}
                    </AppText>
                  </View>
                  {metaChannelId ? (
                    <FollowButton
                      following={followedChannelIds.has(metaChannelId)}
                      busy={followBusy}
                      onPress={() => void toggleMetaFollow()}
                    />
                  ) : null}
                </View>

                <View
                  style={{
                    marginTop: 16,
                    flexDirection: 'row',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    gap: 6,
                    borderTopWidth: 1,
                    borderTopColor: theme.colors.border,
                    paddingTop: 12,
                  }}
                >
                  {saveVideoInput ? (
                    <Button
                      title="Save"
                      variant="primary"
                      small
                      icon={<BookmarkSimple size={17} weight="bold" />}
                      onPress={() => setSaveOpen(true)}
                    />
                  ) : null}
                  {effectiveCues.length > 0 ? (
                    <Button
                      title="Transcript"
                      variant="outline"
                      small
                      icon={<ChatText size={16} weight="bold" />}
                      onPress={() => setTranscriptOpen((value) => !value)}
                    />
                  ) : null}
                  <View style={{ marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', gap: 2 }}>
                    <IconButton
                      size={36}
                      accessibilityLabel={focusMode ? 'Show related videos' : 'Theater mode'}
                      icon={
                        focusMode ? (
                          <ArrowsInSimple size={17} weight="bold" color={theme.colors.textMuted} />
                        ) : (
                          <ArrowsOutSimple size={17} weight="bold" color={theme.colors.textMuted} />
                        )
                      }
                      onPress={() => setFocusMode((value) => !value)}
                    />
                    {canMinimize ? (
                      <IconButton
                        size={36}
                        accessibilityLabel="Minimize to miniplayer"
                        icon={<PictureInPicture size={17} weight="bold" color={theme.colors.textMuted} />}
                        onPress={() => minimizeNow()}
                      />
                    ) : null}
                    <IconButton
                      size={36}
                      accessibilityLabel="Copy link"
                      icon={<Copy size={16} weight="bold" color={theme.colors.textMuted} />}
                      onPress={copyVideoLink}
                    />
                    <IconButton
                      size={36}
                      accessibilityLabel="New source"
                      icon={<LinkIcon size={16} weight="bold" color={theme.colors.textMuted} />}
                      onPress={resetPlayer}
                    />
                    <IconButton
                      size={36}
                      accessibilityLabel="Open on YouTube"
                      icon={<ArrowSquareOut size={16} weight="bold" color={theme.colors.textMuted} />}
                      onPress={() => {
                        if (youtubeId) void Linking.openURL(`https://www.youtube.com/watch?v=${youtubeId}`)
                      }}
                    />
                  </View>
                </View>

                {metaDescription ? (
                  <View
                    style={{
                      marginTop: 16,
                      borderRadius: 12,
                      backgroundColor: theme.colors.surface2,
                      paddingHorizontal: 12,
                      paddingVertical: 8,
                    }}
                  >
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ expanded: descOpen }}
                      onPress={() => setDescOpen((value) => !value)}
                      style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}
                    >
                      <AppText size="sm" weight="600">
                        {metaDescription.length > 300 ? 'Description' : 'About this video'}
                      </AppText>
                      <CaretDown
                        size={15}
                        weight="bold"
                        color={theme.colors.textMuted}
                        style={{ transform: [{ rotate: descOpen ? '180deg' : '0deg' }] }}
                      />
                    </Pressable>
                    {descOpen ? (
                      <AppText size="sm" muted leading={1.625} style={{ marginTop: 8 }}>
                        {metaDescription}
                      </AppText>
                    ) : null}
                  </View>
                ) : metaChannelId ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => onOpenChannel(metaChannelId)}
                    style={({ pressed }) => ({
                      marginTop: 16,
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 6,
                      alignSelf: 'flex-start',
                      opacity: pressed ? 0.7 : 1,
                    })}
                  >
                    <Users size={16} weight="bold" color={theme.colors.accentStrong} />
                    <AppText size="sm" weight="600" color={theme.colors.accentStrong}>
                      Visit channel
                    </AppText>
                  </Pressable>
                ) : null}
              </View>

              {transcriptPanel}
              {queuePanel}
            </View>

            {!focusMode && settings.showRelatedVideos ? (
              <View style={{ width: viewport.width >= 1024 ? 340 : '100%', flexShrink: 0, gap: 12 }}>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <AppText size="lg" weight="700">
                    Related videos
                  </AppText>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                    <Pressable
                      accessibilityRole="switch"
                      accessibilityState={{ checked: autoplay }}
                      onPress={() => {
                        const next = !autoplay
                        setAutoplay(next)
                        updateSettings({ playerAutoplayNext: next })
                      }}
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
                    >
                      <View
                        style={{
                          width: 36,
                          height: 20,
                          borderRadius: 999,
                          backgroundColor: autoplay ? theme.colors.accent : theme.colors.border,
                        }}
                      >
                        <View
                          style={{
                            position: 'absolute',
                            top: 2,
                            left: autoplay ? 18 : 2,
                            width: 16,
                            height: 16,
                            borderRadius: 999,
                            backgroundColor: '#ffffff',
                          }}
                        />
                      </View>
                      <AppText size="xs" weight="600" muted>
                        Autoplay
                      </AppText>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Remove recommendations"
                      onPress={() => {
                        updateSettings({ showRelatedVideos: false })
                        setNotice('Recommendations are hidden. Turn them back on in Settings → Video.')
                      }}
                      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 4, opacity: pressed ? 0.7 : 1 })}
                    >
                      <X size={13} weight="bold" color={theme.colors.textMuted} />
                      <AppText size="xs" weight="600" muted>
                        Remove
                      </AppText>
                    </Pressable>
                  </View>
                </View>
                {relatedLoading ? (
                  <View style={{ gap: 12 }}>
                    {Array.from({ length: 3 }, (_, index) => (
                      <View key={index} style={{ flexDirection: 'row', gap: 10 }}>
                        <Pulse
                          style={{
                            width: 130,
                            aspectRatio: 16 / 9,
                            borderRadius: 12,
                            backgroundColor: theme.colors.surface2,
                            flexShrink: 0,
                          }}
                        />
                        <View style={{ flex: 1, gap: 8, paddingVertical: 4 }}>
                          <Pulse style={{ height: 12, borderRadius: 4, backgroundColor: theme.colors.surface2 }} />
                          <Pulse style={{ height: 12, width: '66%', borderRadius: 4, backgroundColor: theme.colors.surface2 }} />
                        </View>
                      </View>
                    ))}
                  </View>
                ) : related.length === 0 ? (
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
                      No related videos came back. Search for another channel or topic.
                    </AppText>
                  </View>
                ) : (
                  <View style={{ gap: 12 }}>
                    {related.slice(0, 8).map((video) => (
                      <VideoRow
                        key={video.videoId}
                        related
                        video={video}
                        onPlay={() => playYouTube(video.videoId, video)}
                        onOpenChannel={
                          video.channelId ? () => onOpenChannel(video.channelId!) : undefined
                        }
                      />
                    ))}
                  </View>
                )}
              </View>
            ) : null}
          </View>
        ) : (
          <View style={{ gap: 16 }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', gap: 8 }}>
              <View style={{ flex: 1, minWidth: 200 }}>
                <AppText size="xl" weight="700" style={{ letterSpacing: -0.3 }}>
                  {studyTitle}
                </AppText>
                <AppText size="sm" muted style={{ marginTop: 2 }}>
                  {`Local video · ${effectiveCues.length} subtitle lines`}
                </AppText>
              </View>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                {effectiveCues.length > 0 ? (
                  <Button
                    title="Transcript"
                    variant="outline"
                    small
                    icon={<ChatText size={16} weight="bold" />}
                    onPress={() => setTranscriptOpen((value) => !value)}
                  />
                ) : null}
                {canMinimize ? (
                  <Button
                    title="Miniplayer"
                    variant="outline"
                    small
                    icon={<PictureInPicture size={16} weight="bold" />}
                    onPress={() => minimizeNow()}
                  />
                ) : null}
                <Button
                  title="Open another file"
                  variant="outline"
                  small
                  icon={<UploadSimple size={16} weight="bold" />}
                  onPress={() => setSourceOpen(true)}
                />
              </View>
            </View>
            {transcriptPanel}
            {queuePanel}
          </View>
        )}

        {/* The top Back scrolls away with the stage; a reader who scrolled
            down to the transcript/queue needs an exit down here too. */}
        <Button
          title="Back"
          variant="outline"
          icon={<ArrowLeft size={16} weight="bold" />}
          onPress={() => backRef.current()}
        />
        </>
      ) : null}
      </ScrollView>


      {/* --------------------------- player settings --------------------------- */}

      <Sheet
        visible={optionsOpen}
        onClose={() => setOptionsOpen(false)}
        title="Player settings"
        description="Subtitles, taps and playback for this video."
        compactHeader
        scrimColor="rgba(0,0,0,0.65)"
        height={90}
        headerIcon={
          <View
            style={{
              width: 36,
              height: 36,
              borderRadius: 12,
              backgroundColor: theme.colors.accentSoft,
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <SlidersHorizontal size={18} weight="bold" color={theme.colors.accentStrong} />
          </View>
        }
      >
        <View style={{ gap: 12 }}>
          <Select
            label="Subtitle type"
            value={settings.subtitleMode}
            options={[
              { value: 'overlay', label: 'On video' },
              { value: 'lines', label: 'Lines below' },
            ]}
            onChange={(value) => updateSettings({ subtitleMode: value as SubtitleMode })}
            style={{ marginBottom: 0 }}
          />
          <Select
            label="Word tap action"
            value={settings.subtitleTap}
            options={[
              { value: 'persian', label: 'Persian + queue' },
              { value: 'persian_only', label: 'Persian only' },
              { value: 'queue', label: 'Queue only' },
            ]}
            onChange={(value) => updateSettings({ subtitleTap: value as SubtitleTap })}
            style={{ marginBottom: 0 }}
          />
          <Select
            label="Bubble translation model"
            value={settings.bubbleModel}
            options={GEMINI_MODELS.map((model) => ({ value: model.id, label: model.label }))}
            onChange={(value) => updateSettings({ bubbleModel: value })}
            style={{ marginBottom: 0 }}
          />
          <Select
            label="Player color theme"
            value={settings.playerTheme}
            options={[
              { value: 'app', label: 'Match app' },
              { value: 'midnight', label: 'Midnight' },
              { value: 'graphite', label: 'Graphite' },
              { value: 'paper', label: 'Paper' },
              { value: 'sand', label: 'Sand' },
              { value: 'ocean', label: 'Ocean' },
              { value: 'plum', label: 'Plum' },
            ]}
            onChange={(value) => updateSettings({ playerTheme: value as PlayerTheme })}
            style={{ marginBottom: 0 }}
          />
          <Select
            label="Playback speed"
            value={String(playbackRate)}
            options={PLAYER_SPEEDS.map((speed) => ({
              value: String(speed),
              label: `${speed}×`,
            }))}
            onChange={(value) => changeRate(Number(value))}
            style={{ marginBottom: 0 }}
          />
          {effectiveCues.length > 0 ? (
            <View>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <AppText
                  size="xs"
                  weight="700"
                  muted
                  style={{ letterSpacing: 0.9, textTransform: 'uppercase' }}
                >
                  Subtitle sync
                </AppText>
                {syncOffset !== 0 ? (
                  <Button
                    title="Reset"
                    variant="outline"
                    small
                    style={{ flexShrink: 0 }}
                    onPress={() => changeSyncOffset(-syncOffsetRef.current)}
                  />
                ) : null}
              </View>
              <View style={{ marginTop: 8, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Subtitles earlier"
                  onPressIn={() => beginSyncHold(-1)}
                  onPressOut={endSyncHold}
                  style={({ pressed }) => ({
                    width: 44,
                    height: 44,
                    borderRadius: 22,
                    borderWidth: 1,
                    borderColor: theme.colors.border,
                    backgroundColor: theme.colors.surface,
                    alignItems: 'center',
                    justifyContent: 'center',
                    opacity: pressed ? 0.7 : 1,
                  })}
                >
                  <Minus size={18} weight="bold" color={theme.colors.text} />
                </Pressable>
                <AppText
                  size="base"
                  weight="700"
                  style={{ flex: 1, textAlign: 'center', fontVariant: ['tabular-nums'] }}
                >
                  {syncOffset === 0
                    ? 'In sync'
                    : `${syncOffset > 0 ? '+' : '−'}${Math.abs(syncOffset).toFixed(1)}s`}
                </AppText>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Subtitles later"
                  onPressIn={() => beginSyncHold(1)}
                  onPressOut={endSyncHold}
                  style={({ pressed }) => ({
                    width: 44,
                    height: 44,
                    borderRadius: 22,
                    borderWidth: 1,
                    borderColor: theme.colors.border,
                    backgroundColor: theme.colors.surface,
                    alignItems: 'center',
                    justifyContent: 'center',
                    opacity: pressed ? 0.7 : 1,
                  })}
                >
                  <Plus size={18} weight="bold" color={theme.colors.text} />
                </Pressable>
              </View>
              <AppText size="xs" muted style={{ marginTop: 6 }}>
                Shift subtitles to match the audio (+ shows them later). Hold to repeat. Saved for
                this video.
              </AppText>
            </View>
          ) : null}
          {source.kind === 'youtube' ? (
            <Select
              label="Video quality"
              value={quality}
              options={qualityOptions}
              onChange={changeQuality}
              style={{ marginBottom: 0 }}
            />
          ) : null}
        </View>

        <View
          style={{
            marginTop: 16,
            borderTopWidth: 1,
            borderTopColor: theme.colors.border,
            paddingTop: 16,
            gap: 12,
          }}
        >
          <SettingsLabel>Subtitle display</SettingsLabel>
          {settings.subtitleMode === 'overlay' ? (
            <>
              <Select
                label="Lines on video"
                value={String(settings.subtitleOverlayLines)}
                options={[1, 2, 3, 4, 5].map((value) => ({
                  value: String(value),
                  label: value === 1 ? '1 line' : `${value} lines`,
                }))}
                onChange={(value) =>
                  updateSettings({ subtitleOverlayLines: Number(value) as 1 | 2 | 3 | 4 | 5 })
                }
                style={{ marginBottom: 0 }}
              />
              <AppText size="xs" muted>
                Earlier lines stay visible so there is more time to tap a word.
              </AppText>
              <View>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <AppText
                    size="xs"
                    weight="700"
                    muted
                    style={{ letterSpacing: 0.9, textTransform: 'uppercase' }}
                  >
                    Subtitle size
                  </AppText>
                  <AppText size="xs" weight="600" muted style={{ fontVariant: ['tabular-nums'] }}>
                    {`${layout.fontSize}px`}
                  </AppText>
                </View>
                <View style={{ marginTop: 8 }}>
                  <Slider
                    label="Subtitle size"
                    value={layout.fontSize}
                    min={SUBTITLE_FONT_SIZE_MIN}
                    max={SUBTITLE_FONT_SIZE_MAX}
                    onChange={(fontSize) => updateLayout({ fontSize })}
                  />
                </View>
                <View style={{ marginTop: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <AppText size="xs" muted style={{ flex: 1, maxWidth: 256 }}>
                    {settings.playerUseGlobalLayout
                      ? 'Use Move in the player bar to reposition it. This position applies to every video.'
                      : 'Use Move in the player bar to reposition it. Remembered for this video.'}
                  </AppText>
                  <Button
                    title="Reset"
                    variant="outline"
                    small
                    style={{ flexShrink: 0 }}
                    onPress={() =>
                      updateLayout({ x: DEFAULT_SUBTITLE_LAYOUT.x, y: DEFAULT_SUBTITLE_LAYOUT.y })
                    }
                  />
                </View>
              </View>
              <Toggle
                label="Blur the video behind subtitles"
                checked={settings.subtitleBlur}
                onChange={(checked) => updateSettings({ subtitleBlur: checked })}
              />
            </>
          ) : (
            <Select
              label="Subtitle lines"
              value={String(settings.subtitleLines)}
              options={[1, 2, 3, 4, 5].map((value) => ({
                value: String(value),
                label: value === 1 ? '1 line' : `${value} lines`,
              }))}
              onChange={(value) =>
                updateSettings({ subtitleLines: Number(value) as 1 | 2 | 3 | 4 | 5 })
              }
              style={{ marginBottom: 0 }}
            />
          )}
          <Toggle
            label="Follow the current line"
            checked={settings.subtitleFollow}
            onChange={(checked) => updateSettings({ subtitleFollow: checked })}
          />
          <Toggle
            label="Show Persian text"
            checked={settings.showPersian}
            onChange={(checked) => updateSettings({ showPersian: checked })}
          />
        </View>

        <View
          style={{
            marginTop: 16,
            borderTopWidth: 1,
            borderTopColor: theme.colors.border,
            paddingTop: 16,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <SettingsLabel>{`Saved meanings (${cachedMeanings.length})`}</SettingsLabel>
            {cachedMeanings.length > 0 ? (
              <Pressable accessibilityRole="button" onPress={forgetEveryMeaning}>
                <AppText size="xs" weight="600" muted style={{ textDecorationLine: 'underline' }}>
                  Clear all
                </AppText>
              </Pressable>
            ) : null}
          </View>
          <AppText size="xs" muted style={{ marginTop: 4 }}>
            Generated answers stay on this device for this video. Remove one to ask again.
          </AppText>
          {cachedMeanings.length === 0 ? (
            <AppText size="sm" muted style={{ marginTop: 8 }}>
              No meanings saved for this video yet.
            </AppText>
          ) : (
            <>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: showCached }}
                onPress={() => setShowCached((value) => !value)}
                style={({ pressed }) => ({
                  marginTop: 8,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  minHeight: 32,
                  paddingHorizontal: 8,
                  opacity: pressed ? 0.7 : 1,
                })}
              >
                <AppText size="xs" muted>
                  {showCached ? 'Hide saved meanings' : 'Show saved meanings'}
                </AppText>
                <AppText size="xs" muted>
                  {cachedMeanings.length}
                </AppText>
              </Pressable>
              {showCached ? (
                <ScrollView
                  nestedScrollEnabled
                  showsVerticalScrollIndicator={false}
                  style={{ marginTop: 8, maxHeight: 224 }}
                  contentContainerStyle={{ gap: 4 }}
                >
                  {cachedMeanings.map((entry) => {
                    const key = `${entry.selection}|||${entry.sentence}`
                    const busyEntry = regeneratingKey === key
                    const modelText =
                      GEMINI_MODELS.find((model) => model.id === entry.model)?.label ?? entry.model
                    return (
                      <View
                        key={key}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'flex-start',
                          gap: 8,
                          borderRadius: theme.radius.control,
                          borderWidth: 1,
                          borderColor: theme.colors.border,
                          backgroundColor: theme.colors.surface2,
                          paddingHorizontal: 8,
                          paddingVertical: 6,
                        }}
                      >
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <AppText size="sm" weight="600" numberOfLines={1}>
                            {entry.selection}
                          </AppText>
                          <AppText size="xs" muted numberOfLines={1}>
                            {entry.result.persian}
                          </AppText>
                          <AppText
                            size="xs"
                            weight="600"
                            muted
                            style={{ fontSize: 10, lineHeight: 14, letterSpacing: 0.5, textTransform: 'uppercase' }}
                          >
                            {modelText}
                          </AppText>
                        </View>
                        <View style={{ flexDirection: 'row', alignItems: 'center', flexShrink: 0 }}>
                          {busyEntry ? (
                            <Pulse>
                              <Sparkle size={14} color={theme.colors.textMuted} />
                            </Pulse>
                          ) : (
                            <IconButton
                              size={28}
                              accessibilityLabel={`Regenerate the meaning for ${entry.selection}`}
                              icon={<Sparkle size={14} color={theme.colors.textMuted} />}
                              onPress={() => void regenerateMeaning(entry)}
                            />
                          )}
                          <IconButton
                            size={28}
                            accessibilityLabel={`Remove the saved meaning for ${entry.selection}`}
                            icon={<Trash size={14} color={theme.colors.textMuted} />}
                            onPress={() => forgetMeaning(entry)}
                          />
                        </View>
                      </View>
                    )
                  })}
                </ScrollView>
              ) : null}
            </>
          )}
          {cacheNotice ? (
            <AppText size="xs" muted style={{ marginTop: 8 }}>
              {cacheNotice}
            </AppText>
          ) : null}
        </View>

        <View
          style={{
            marginTop: 16,
            borderTopWidth: 1,
            borderTopColor: theme.colors.border,
            paddingTop: 12,
            gap: 8,
          }}
        >
          <Button
            title={
              confirmClearQueue
                ? `Really clear ${queue.length} ${queue.length === 1 ? 'word' : 'words'}?`
                : `Clear this video's queue (${queue.length})`
            }
            variant="outline"
            full
            disabled={queue.length === 0}
            onPress={() => {
              if (!confirmClearQueue) {
                setConfirmClearQueue(true)
                return
              }
              setQueue([])
              void saveVideoQueue(videoKey, [])
              setConfirmClearQueue(false)
            }}
          />
          <Button
            title="All settings"
            variant="ghost"
            full
            onPress={() => {
              setOptionsOpen(false)
              router.push('/settings')
            }}
          />
        </View>
      </Sheet>

      <SubtitleBubble
        visible={bubble !== null}
        bubbleId={bubble?.id ?? 0}
        anchor={bubble?.anchor ?? null}
        bounds={bubbleBounds}
        word={bubble?.word ?? ''}
        persian={bubble?.persian ?? null}
        persianNote={bubble?.persianNote ?? null}
        lemma={bubble?.lemma ?? null}
        formNote={bubble?.formNote ?? null}
        source={bubble?.source ?? null}
        loading={bubble?.loading ?? false}
        error={bubble?.error ?? null}
        queued={bubbleQueued}
        showQueueStatus={settings.subtitleTap === 'persian'}
        onWordTap={() => {
          // A second tap on the bubbled word: web parity removes it from the
          // queue (and closes the bubble in Persian + queue mode).
          if (bubble) tapSubtitleWord(bubble.word, bubble.sentence, bubble.anchor ?? undefined)
        }}
        resolving={resolving}
        onClose={() => setBubble(null)}
        onRetry={() => {
          if (bubble) void openBubble(bubble.word, bubble.sentence, bubble.anchor ?? undefined)
        }}
        onSave={() => void openBubbleWordSheet()}
      />

      <DownloadQualitySheet
        visible={downloadSheetOpen && downloadSource !== null}
        video={downloadSheetOpen ? downloadSource : null}
        cues={effectiveCues}
        onClose={() => setDownloadSheetOpen(false)}
        onStarted={(qualityLabel) => {
          const message = `Saving ${qualityLabel} and its German captions…`
          downloadNoticeRef.current = message
          setNotice(message)
        }}
      />

      <SaveVideoSheet
        visible={saveOpen}
        onClose={() => setSaveOpen(false)}
        video={saveVideoInput}
        groups={library.map((row) => ({
          id: row.id,
          name: row.name,
          categoryId: row.categoryId,
          createdAt: '',
          updatedAt: '',
          videos: [],
        }))}
        onSaved={(saved) => {
          // Shelf the video right away: words learned from here on file into
          // the group it was just saved to, not the My Videos fallback.
          const group = library.find((row) => row.id === saved.groupId)
          if (group) {
            setShelf({ groupId: group.id, categoryId: group.categoryId, title: saved.title })
          }
          setNotice('Video saved to your library.')
        }}
        onOpenLibrary={() => {
          setSaveOpen(false)
          onOpenLibrary()
        }}
      />

      <AiWordSheet
        visible={wordSheet !== null}
        onClose={() => setWordSheet(null)}
        mode="save"
        task="meaning_for_selection"
        initial={wordSheet?.selection ?? ''}
        context={wordSheet?.sentence}
        cue={wordSheet?.cue}
        sectionIds={wordSheet?.sectionIds ?? []}
        onSaved={(count) => {
          setNotice(`${count} word${count === 1 ? '' : 's'} saved to your library.`)
          if (wordSheet?.itemId) {
            const next = queueRef.current.filter((item) => item.id !== wordSheet.itemId)
            setQueue(next)
            void saveVideoQueue(videoKey, next)
          }
        }}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  stackFullscreen: {
    flex: 1,
    width: '100%',
    backgroundColor: '#000',
  },
  cardFullscreen: {
    flex: 1,
    backgroundColor: '#000',
    overflow: 'hidden',
  },
  pictureOuterFullscreen: {
    flex: 1,
    backgroundColor: '#000',
  },
  // Fullscreen the picture fills the whole screen edge to edge (the deck
  // floats over it); the video's own scaling decides fit vs fill.
  pictureFullscreen: {
    flex: 1,
    width: '100%',
    backgroundColor: '#000',
    overflow: 'hidden',
    position: 'relative',
  },
  pictureInline: {
    width: '100%',
    aspectRatio: 16 / 9,
    // YouTube refuses to display an embedded player smaller than 200×200.
    // A narrow phone gives a 16:9 card less height than that; the extra
    // height becomes letterboxing around the picture instead of a dead player.
    minHeight: 210,
    backgroundColor: '#000',
    overflow: 'hidden',
    position: 'relative',
  },
  placeholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 24,
  },
  content: { flex: 1 },
  fsCenterButton: {
    position: 'absolute',
    left: '50%',
    top: '50%',
    marginLeft: -38,
    marginTop: -38,
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: 'rgba(0,0,0,0.55)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.25)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fsSeekFlash: {
    position: 'absolute',
    top: '50%',
    marginTop: -16,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(0,0,0,0.6)',
  },
  fsHoldPill: {
    position: 'absolute',
    top: 16,
    left: '50%',
    marginLeft: -22,
    width: 44,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
  },
})

import { useCallback, useEffect, useRef, useState } from 'react'
import { useFocusEffect } from 'expo-router'
import {
  ActivityIndicator,
  BackHandler,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
  type ViewInstance,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import * as ScreenOrientation from 'expo-screen-orientation'
import * as DocumentPicker from 'expo-document-picker'
import { File } from 'expo-file-system'
import {
  ArrowLeft,
  ArrowsOutCardinal,
  BookmarkSimple,
  CheckCircle,
  ClosedCaptioning,
  DownloadSimple,
  Link as LinkIcon,
  ListPlus,
  Plus,
  Sparkle,
  Subtitles,
  TextT,
  Trash,
  UploadSimple,
  VideoCamera,
  WarningCircle,
  X,
  YoutubeLogo,
} from 'phosphor-react-native'
import {
  GEMINI_MODELS,
  PLAYER_SEEK_OPTIONS,
  PLAYER_SPEEDS,
  aiWordToWord,
  detectSeparableVerb,
  normalizeGermanLemma,
  type CaptionCue,
  type SubtitleTap,
  type YoutubeVideoSummary,
} from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { useImmersiveChrome } from '@/state/immersive'
import { AppText } from '@/components/ui/text'
import { Button, IconButton } from '@/components/ui/button'
import { Input, Select, SegmentedControl, TextArea, Toggle } from '@/components/ui/field'
import { Sheet } from '@/components/ui/overlay'
import { AiWordSheet } from '@/features/ai/ai-word-sheet'
import { createWord, listLemmas } from '@/lib/words'
import {
  fetchCaptions,
  resolveVideoSection,
  upsertWatchHistory,
  type CachedCaptions,
} from '@/lib/videos'
import {
  updateVideoDownloadCues,
  updateVideoDownloadPosition,
  type VideoDownload,
} from '@/lib/downloads'
import { aboveTabBar } from '@/theme/chrome'
import { fetchRelated } from './watch-api'
import {
  beginInteractiveAi,
  clearVideoQueue,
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
  SUBTITLE_WIDTH_MAX,
  SUBTITLE_WIDTH_MIN,
  cueWindow,
  formatSeconds,
  parseSubtitleFile,
  parseVideoLink,
  pastedKeyFor,
  readPlayerSession,
  readSubtitleLayout,
  uploadKeyFor,
  writePlayerSession,
  writeSubtitleLayout,
  type SubtitleLayout,
} from './helpers'
import { readPersianCache, writePersianCache } from '@/features/read/persian-cache'
import { SaveVideoSheet, SheetRow } from './dialogs'
import { SubtitleText } from './subtitle-text'
import {
  SubtitleBubble,
  type BubbleAnchor,
  type BubbleBounds,
} from './subtitle-bubble'
import { SubtitleOverlay } from './subtitle-overlay'
import { SubtitleLines } from './subtitle-lines'
import { PlayerStageChrome, INLINE_DECK_HEIGHT, type ChromeDownloadState } from './player-controls'
import {
  cancelDownload,
  jobPercent,
  startLocalDownload,
  useVideoDownload,
} from './download-manager'
import { YouTubePlayer } from './youtube-player'
import { DownloadQualitySheet } from './download-quality-sheet'
import { UploadPlayer } from './upload-player'
import { PausedPoster } from './paused-poster'
import { SectionHeader, VideoRow } from './watch-ui'

export interface PlayerTarget {
  video: YoutubeVideoSummary
  shelf?: { groupId: string; categoryId: string; title: string } | null
  resumeSeconds?: number
  /** Set when the row tapped in Downloads is played from disk. */
  download?: VideoDownload | null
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

/** Header above the fixed inline stage: back button, title and channel. */
const TOP_BAR_HEIGHT = 56

/** Small uppercase heading inside the player options sheet. */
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
}: {
  target: PlayerTarget | null
  library: { id: string; name: string; categoryId: string }[]
  onBack: () => void
  onOpenChannel: (channelId: string) => void
  onOpenPlaylist: (playlistId: string) => void
  onOpenLibrary: () => void
  onOpenSearch: () => void
  onHistoryChanged?: () => void
}) {
  const { theme, profile, settings, updateSettings } = useApp()
  const { setImmersive } = useImmersiveChrome()
  const [source, setSource] = useState<Source>(() => {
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
  const [subtitleMoveMode, setSubtitleMoveMode] = useState(false)
  const [layoutOpen, setLayoutOpen] = useState(false)
  const [transcriptOpen, setTranscriptOpen] = useState(false)
  const [queueOpen, setQueueOpen] = useState(false)
  const [optionsOpen, setOptionsOpen] = useState(false)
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
  /** Painted height of the inline deck below the picture. */
  const [inlineDeckHeight, setInlineDeckHeight] = useState(INLINE_DECK_HEIGHT)
  /** Painted height of the fullscreen deck, reported by the chrome itself. */
  const [fullscreenDeckHeight, setFullscreenDeckHeight] = useState(150)
  const [playbackFailure, setPlaybackFailure] = useState<string | null>(null)
  const [youtubeReady, setYoutubeReady] = useState(false)
  const [youtubePaused, setYoutubePaused] = useState(false)
  /** A background tab must not keep a video audible behind another screen. */
  const [focused, setFocused] = useState(true)

  const insets = useSafeAreaInsets()
  const viewport = useWindowDimensions()
  const videoCardRef = useRef<ViewInstance>(null)
  const timeRef = useRef(0)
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
    (downloadJob.phase === 'preparing' ||
      downloadJob.phase === 'captions' ||
      downloadJob.phase === 'downloading' ||
      downloadJob.phase === 'merging' ||
      downloadJob.phase === 'saving')
  const downloadState: ChromeDownloadState = downloadBusy
    ? 'busy'
    : source.kind === 'offline' || downloadRecord
      ? 'saved'
      : downloadJob?.phase === 'error'
        ? 'error'
        : 'idle'
  const downloadProgress = jobPercent(downloadJob)

  // "Saving …" is a promise, not a state. Replace it with the real outcome so
  // it cannot stay on screen after the transfer has already finished or failed.
  useEffect(() => {
    const pending = downloadNoticeRef.current
    if (!pending || downloadBusy) return
    if (downloadJob?.phase === 'error') {
      downloadNoticeRef.current = null
      setNotice((current) =>
        current === pending
          ? downloadJob.error ?? 'This video could not be downloaded.'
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
    const target = fullscreen
      ? ScreenOrientation.OrientationLock.LANDSCAPE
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
  }, [fullscreen])

  // The same flag hides the tab bar, status bar and Android navigation bar.
  useEffect(() => {
    if (!fullscreen) return
    setImmersive(true)
    return () => setImmersive(false)
  }, [fullscreen, setImmersive])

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

  // Outside fullscreen the player is a sub-view of Watch, so back returns to
  // the list that opened it instead of closing the app.
  useFocusEffect(
    useCallback(() => {
      if (fullscreen) return
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        onBack()
        return true
      })
      return () => subscription.remove()
    }, [fullscreen, onBack]),
  )

  // The controls are an overlay, so they step out of the picture while the
  // video runs and come back on a tap. Pausing keeps them in place.
  useEffect(() => {
    if (!chromeVisible || !playing || paused) return
    const timer = setTimeout(() => setChromeVisible(false), 4_500)
    return () => clearTimeout(timer)
  }, [chromeVisible, playing, paused])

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
    void fetchRelated(profile.id, source.videoId)
      .then((response) => {
        if (cancelled) return
        setRelated(
          response.videos.filter((video) => !video.channelId || !ignored.has(video.channelId)),
        )
      })
      .catch(() => {
        if (!cancelled) setRelated([])
      })
    return () => {
      cancelled = true
    }
  }, [source, profile, settings.ignoredChannelIds])

  useEffect(() => {
    if (settings.playerUseGlobalLayout) return
    let cancelled = false
    void readSubtitleLayout(videoKey, settings.playerSubtitleLayout).then((layout) => {
      if (!cancelled) setSubtitleLayout(layout)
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
      if (!cancelled) {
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
    setTime(resumeSeconds)
    setStartAt(resumeSeconds)
    setDuration(video?.durationSeconds ?? 0)
    setPlaying(false)
    setProblem(null)
    setNotice(null)
    downloadNoticeRef.current = null
    setPlaybackFailure(null)
    setYoutubeReady(false)
    setYoutubePaused(false)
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
      const result = await DocumentPicker.getDocumentAsync({
        type: 'video/*',
        copyToCacheDirectory: true,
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
  }

  function seekBy(delta: number): void {
    const limit = durationRef.current > 0 ? durationRef.current : timeRef.current + Math.abs(delta)
    const next = Math.max(0, Math.min(limit, timeRef.current + delta))
    setTime(next)
    setSeekSignal({ time: next, nonce: Date.now() })
  }

  function seekTo(seconds: number): void {
    const limit = durationRef.current > 0 ? durationRef.current : seconds
    const next = Math.max(0, Math.min(limit, seconds))
    setTime(next)
    setSeekSignal({ time: next, nonce: Date.now() })
  }

  function changeRate(rate: number): void {
    setPlaybackRate(rate)
    void writePlayerSession({ playbackRate: rate })
  }

  function changeQuality(next: string): void {
    setQuality(next)
    void writePlayerSession({ quality: next })
  }

  /**
   * Opens the quality picker for YouTube links, or keeps a local file. An
   * active transfer is cancelled by the same button, as before.
   */
  function requestDownload(): void {
    if (!profile || !downloadVideoId) {
      setNotice('Open a video before saving it for offline viewing.')
      return
    }
    if (downloadBusy) {
      cancelDownload(profile.id, downloadVideoId)
      downloadNoticeRef.current = null
      setNotice('Download cancelled.')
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
    if (downloadJob?.phase === 'error') cancelDownload(profile.id, downloadVideoId)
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
    timeRef.current = next
    setTime(next)
  }

  /** A tap on the picture shows or hides the transport overlay. */
  function toggleChrome(): void {
    setChromeVisible((value) => !value)
  }

  function handlePlaying(next: boolean): void {
    setPlaying(next)
    // A pause or the end of the video always brings the transport back.
    if (!next) setChromeVisible(true)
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
    if (settings.subtitleTap === 'queue') {
      toggleQueue(word, sentence)
      return
    }
    if (settings.subtitleTap === 'persian' && !queued) {
      // "Persian + queue" adds the word once; the bubble owns removal so a
      // later tap can still show the meaning of an already saved word.
      toggleQueue(word, sentence)
    }
    // Only a word tapped inside the picture should keep its bubble over the
    // picture; transcript taps may float anywhere on the page. In fullscreen
    // the whole window is the picture.
    const showBubble = (nextBounds: BubbleBounds | null): void => {
      setBubbleBounds(nextBounds)
      // The subtitle layer already moved the tap point up by the exact lift it
      // applies when the bubble opens, so the card keeps pointing at the word.
      void openBubble(word, sentence, point)
    }
    // Open the popover first. A measure callback can be delayed or skipped on
    // the new architecture, and gating the bubble on it made word taps look
    // dead: the queue updated, but no meaning ever appeared. The bounds only
    // refine the clamp, so a late measurement can safely move the bubble.
    showBubble(null)
    const card = videoCardRef.current
    if (fullscreen || !point || !card) return
    card.measureInWindow((x, y, width, height) => {
      const inside =
        point.x >= x &&
        point.x <= x + width &&
        point.y >= y &&
        point.y <= y + height
      if (inside) setBubbleBounds({ x, y, width, height })
    })
  }

  /* -------------------------------- queue ---------------------------------- */

  async function openWordSheet(item: QueueItem): Promise<void> {
    if (!profile || resolving) return
    setResolving(true)
    try {
      const dest = await resolveVideoSection(profile.id, {
        groupId: item.groupId,
        categoryId: item.categoryId,
        title: item.videoTitle ?? studyTitle,
      })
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
          const dest = await resolveVideoSection(profile.id, {
            groupId: item.groupId,
            categoryId: item.categoryId,
            title: item.videoTitle ?? studyTitle,
          })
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

  /* -------------------------------- render --------------------------------- */

  const youtubeCueWindow =
    effectiveCues.length > 0
      ? cueWindow(
          effectiveCues,
          time,
          settings.subtitleMode === 'overlay' ? settings.subtitleOverlayLines : settings.subtitleLines,
        )
      : []
  const activeCueIndex =
    effectiveCues.length > 0
      ? youtubeCueWindow.find((index) => {
          const cue = effectiveCues[index]
          return cue && time >= cue.start && time < cue.end
        })
      : undefined
  const overlayCues = settings.subtitleMode === 'overlay' ? youtubeCueWindow : []
  const lineCues = settings.subtitleMode === 'lines' ? youtubeCueWindow : []
  const stageCueIndexes =
    settings.subtitleMode === 'overlay' ? overlayCues : lineCues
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
  const sourceLabel =
    source.kind === 'youtube'
      ? 'YouTube'
      : source.kind === 'offline'
        ? source.provider === 'youtube'
          ? 'Offline copy'
          : 'Your file'
        : source.kind === 'upload'
          ? source.uri
            ? 'Your file'
            : 'Subtitle study'
          : 'Choose a source'
  // Size the inline card from the short edge. Right after leaving fullscreen
  // the window can still report landscape dimensions for a moment; using the
  // long edge there painted a stage taller than the portrait screen.
  const inlineStageWidth = Math.max(220, Math.min(viewport.width, viewport.height) - 24)
  const inlineStageLeft = Math.max(0, (viewport.width - inlineStageWidth) / 2)
  const inlineStageHeight = Math.round(inlineStageWidth * (9 / 16))
  const inlineStageTop = insets.top + TOP_BAR_HEIGHT
  const youtubeThumbnail =
    source.kind === 'youtube'
      ? activeVideo?.thumbnailUrl ||
        captionMeta?.thumbnailUrl ||
        `https://i.ytimg.com/vi/${source.videoId}/hqdefault.jpg`
      : ''
  // The iframe paints its own title and "More videos" overlay while paused.
  // Cover it with a poster of our own, but never over an error or before the
  // player is configured (its slow-loading note has the recovery buttons).
  const posterVisible =
    source.kind === 'youtube' &&
    youtubeReady &&
    youtubePaused &&
    playbackFailure === null
  /** Fullscreen always paints cues over the picture, even in lines mode. */
  const overlayIndexes = fullscreen ? stageCueIndexes : overlayCues
  const overlayBottomInset = chromeVisible
    ? fullscreen
      ? fullscreenDeckHeight + 8
      : 12
    : fullscreen
      ? insets.bottom + 10
      : 12
  const bubbleQueueWords = bubble ? queuedFor(queue, bubble.sentence) : null
  const bubbleQueued =
    bubble !== null &&
    bubbleQueueWords !== null &&
    (bubbleQueueWords.has(bubble.word.toLocaleLowerCase('de')) ||
      bubbleQueueWords.has(bubble.selection.toLocaleLowerCase('de')))

  const chromeProps = {
    title: studyTitle,
    subtitle: sourceLabel,
    playing,
    position,
    duration,
    seekSeconds: settings.playerSeekSeconds,
    fullscreen,
    canSeek,
    offline: source.kind === 'offline',
    playbackFailed: playbackFailure !== null,
    downloadState,
    downloadProgress,
    queueCount: queue.length,
    canDownload: downloadVideoId !== null,
    canMoveSubtitles: overlayIndexes.length > 0,
    moveSubtitles: subtitleMoveMode,
    insetTop: insets.top,
    insetBottom: insets.bottom,
    insetLeft: insets.left,
    insetRight: insets.right,
    onBack: fullscreen ? closeFullscreen : onBack,
    onTogglePlayback: () => setToggleSignal({ nonce: Date.now() }),
    onSeekTo: seekTo,
    onSeekBy: seekBy,
    onToggleFullscreen: () => {
      if (fullscreen) closeFullscreen()
      else openFullscreen()
    },
    onOpenTranscript: () => setTranscriptOpen(true),
    onOpenOptions: () => setOptionsOpen(true),
    onOpenQueue: () => setQueueOpen(true),
    onDownload: requestDownload,
    onToggleMoveSubtitles: () => setSubtitleMoveMode((active) => !active),
    onShowControls: () => setChromeVisible(true),
    onHideControls: () => setChromeVisible(false),
  }

  return (
    <View style={[styles.root, { backgroundColor: theme.colors.bg }]}>
      {!fullscreen ? (
        <View
          key="topbar"
          style={[
            styles.topBar,
            {
              paddingTop: insets.top + 8,
              backgroundColor: theme.colors.bg,
              borderBottomColor: theme.colors.border,
            },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back"
            onPress={onBack}
            style={({ pressed }) => [
              styles.backPill,
              {
                backgroundColor: theme.colors.surface2,
                borderColor: theme.colors.border,
                opacity: pressed ? 0.62 : 1,
              },
            ]}
          >
            <ArrowLeft size={18} weight="bold" color={theme.colors.text} />
          </Pressable>
          <View style={{ flex: 1, minWidth: 0 }}>
            <AppText size="sm" weight="700" numberOfLines={1}>
              {studyTitle}
            </AppText>
            <AppText size="xs" muted numberOfLines={1}>
              {sourceLabel}
            </AppText>
          </View>
          {activeVideo?.channelId ? (
            <Pressable
              accessibilityRole="link"
              accessibilityLabel={`Open ${activeVideo.channelTitle || 'channel'}`}
              onPress={() => onOpenChannel(activeVideo.channelId!)}
              style={({ pressed }) => [
                styles.channelPill,
                {
                  borderColor: theme.colors.border,
                  backgroundColor: theme.colors.surface2,
                  opacity: pressed ? 0.6 : 1,
                },
              ]}
            >
              <AppText size="xs" weight="600" color={theme.colors.accentStrong}>
                Channel
              </AppText>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {/*
        One player instance for both modes. Going fullscreen only changes this
        stage's position and size: the WebView or native video never unmounts,
        so position, buffers and subtitles carry over without a seek dance.
      */}
      <View
        key="stage"
        ref={videoCardRef}
        collapsable={false}
        style={[
          styles.stage,
          fullscreen
            ? styles.stageFullscreen
            : {
                top: inlineStageTop,
                left: inlineStageLeft,
                width: inlineStageWidth,
                height: inlineStageHeight,
                borderWidth: 1,
                borderColor: theme.colors.border,
                borderRadius: theme.radius.card,
              },
        ]}
      >
        {source.kind === 'youtube' ? (
          <YouTubePlayer
            key={source.videoId}
            videoId={source.videoId}
            seekSignal={seekSignal}
            toggleSignal={toggleSignal}
            paused={paused}
            startSeconds={startAt}
            playbackRate={playbackRate}
            quality={quality}
            fill={fullscreen}
            onTime={handleTime}
            onDurationChange={setDuration}
            onPlayingChange={handlePlaying}
            onQualitiesChange={setQualities}
            onEnded={handleEnded}
            onPlaybackError={setPlaybackFailure}
            onReadyChange={setYoutubeReady}
            onPausedChange={setYoutubePaused}
            onTap={toggleChrome}
          />
        ) : source.kind === 'offline' ? (
          <UploadPlayer
            key={source.uri}
            uri={source.uri}
            paused={paused}
            startSeconds={startAt}
            playbackRate={playbackRate}
            seekSignal={seekSignal}
            toggleSignal={toggleSignal}
            fill={fullscreen}
            nativeControls={false}
            onTime={handleTime}
            onDurationChange={setDuration}
            onPlayingChange={handlePlaying}
            onEnded={handleEnded}
            onTap={toggleChrome}
            onPlaybackError={setPlaybackFailure}
          />
        ) : source.kind === 'upload' && source.uri ? (
          <UploadPlayer
            key={source.uri}
            uri={source.uri}
            paused={paused}
            startSeconds={startAt}
            playbackRate={playbackRate}
            seekSignal={seekSignal}
            toggleSignal={toggleSignal}
            fill={fullscreen}
            nativeControls={false}
            onTime={handleTime}
            onDurationChange={setDuration}
            onPlayingChange={handlePlaying}
            onEnded={handleEnded}
            onTap={toggleChrome}
            onPlaybackError={setPlaybackFailure}
          />
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              chromeVisible ? 'Hide player controls' : 'Show player controls'
            }
            onPress={toggleChrome}
            style={styles.placeholder}
          >
            <Subtitles size={34} color="rgba(255,255,255,0.6)" />
            <AppText size="sm" weight="600" color="rgba(255,255,255,0.8)">
              {source.kind === 'upload' ? 'Subtitle study' : 'No video selected'}
            </AppText>
          </Pressable>
        )}

        {posterVisible ? (
          <PausedPoster
            thumbnailUrl={youtubeThumbnail}
            started={time > 0.25}
            fullscreen={fullscreen}
            onPlay={() => {
              setChromeVisible(true)
              setToggleSignal({ nonce: Date.now() })
            }}
          />
        ) : null}

        {overlayIndexes.length > 0 ? (
          <SubtitleOverlay
            key={fullscreen ? 'subtitles-fullscreen' : 'subtitles-inline'}
            cues={effectiveCues}
            indexes={overlayIndexes}
            activeIndex={activeCueIndex}
            layout={layout}
            blur={settings.subtitleBlur}
            bottomInset={overlayBottomInset}
            bubbleOpen={bubble !== null}
            moveMode={subtitleMoveMode}
            onMove={moveSubtitle}
            onMoveModeChange={setSubtitleMoveMode}
            queued={(sentence) => queuedFor(queue, sentence)}
            onTap={tapSubtitleWord}
          />
        ) : null}

        {fullscreen ? (
          <PlayerStageChrome
            {...chromeProps}
            visible={chromeVisible}
            onHeightChange={setFullscreenDeckHeight}
          />
        ) : null}
      </View>

      {!fullscreen ? (
        <View
          style={{
            position: 'absolute',
            top: inlineStageTop + inlineStageHeight - 1,
            left: inlineStageLeft,
            width: inlineStageWidth,
            borderWidth: 1,
            borderTopWidth: 0,
            borderColor: theme.colors.border,
            borderBottomLeftRadius: theme.radius.card,
            borderBottomRightRadius: theme.radius.card,
            overflow: 'hidden',
            backgroundColor: theme.colors.surface,
            zIndex: 3,
          }}
        >
          <PlayerStageChrome
            {...chromeProps}
            fullscreen={false}
            visible
            onHeightChange={setInlineDeckHeight}
          />
        </View>
      ) : null}

      <ScrollView
        key="content"
        style={[styles.content, fullscreen ? { opacity: 0 } : null]}
        pointerEvents={fullscreen ? 'none' : 'auto'}
        accessibilityElementsHidden={fullscreen}
        importantForAccessibility={fullscreen ? 'no-hide-descendants' : 'auto'}
        contentContainerStyle={{
          paddingTop: inlineStageTop + inlineStageHeight + inlineDeckHeight + 16,
          paddingHorizontal: 16,
          paddingBottom: aboveTabBar(insets.bottom),
          gap: 14,
        }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
          {source.kind === 'none' ? (
            <View
              style={{
                borderRadius: 18,
                borderWidth: 1,
                borderColor: theme.colors.border,
                backgroundColor: theme.colors.surface,
                paddingVertical: 22,
                paddingHorizontal: 18,
                alignItems: 'center',
                gap: 10,
              }}
            >
              <View
                style={{
                  width: 54,
                  height: 54,
                  borderRadius: 18,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: theme.colors.accentSoft,
                }}
              >
                <Subtitles size={27} weight="duotone" color={theme.colors.accentStrong} />
              </View>
              <AppText size="md" weight="700">
                Nothing open yet
              </AppText>
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 2, flexWrap: 'wrap', justifyContent: 'center' }}>
                <Button
                  title="Open a video"
                  variant="primary"
                  small
                  onPress={() => setSourceOpen(true)}
                />
                <Button
                  title="Paste subtitles"
                  variant="outline"
                  small
                  onPress={() => {
                    setPasting(true)
                    setSourceOpen(true)
                  }}
                />
              </View>
            </View>
          ) : null}

          {source.kind === 'youtube' && loadingCaptions ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <ActivityIndicator size="small" color={theme.colors.accent} />
              <AppText size="sm" muted>
                Loading German captions…
              </AppText>
            </View>
          ) : null}

          {captionProblem ? (
            <View
              style={{
                borderRadius: 14,
                borderWidth: 1,
                borderColor: theme.colors.warningStrong,
                padding: 12,
                gap: 8,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 7 }}>
                <WarningCircle
                  size={17}
                  color={theme.colors.warningStrong}
                  style={{ marginTop: 2 }}
                />
                <AppText size="sm" muted style={{ flex: 1 }}>
                  {captionProblem}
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

          {source.kind === 'offline' && effectiveCues.length === 0 ? (
            <View
              style={{
                borderRadius: 14,
                borderWidth: 1,
                borderColor: theme.colors.border,
                backgroundColor: theme.colors.surface,
                padding: 12,
                gap: 8,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 7 }}>
                <Subtitles
                  size={17}
                  color={theme.colors.textMuted}
                  style={{ marginTop: 2 }}
                />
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

          {problem ? (
            <View style={{ flexDirection: 'row', gap: 7, alignItems: 'flex-start' }}>
              <WarningCircle
                size={17}
                color={theme.colors.dangerStrong}
                style={{ marginTop: 2 }}
              />
              <AppText size="sm" color={theme.colors.dangerStrong} style={{ flex: 1 }}>
                {problem}
              </AppText>
            </View>
          ) : null}

          {notice ? (
            <View style={{ flexDirection: 'row', gap: 7, alignItems: 'flex-start' }}>
              <CheckCircle
                size={17}
                color={theme.colors.success}
                style={{ marginTop: 2 }}
              />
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

          {settings.subtitleMode === 'lines' && lineCues.length > 0 ? (
            <SubtitleLines
              cues={effectiveCues}
              indexes={lineCues}
              activeIndex={activeCueIndex}
              follow={settings.subtitleFollow}
              onFollowChange={(follow) => updateSettings({ subtitleFollow: follow })}
              queued={(sentence) => queuedFor(queue, sentence)}
              onTap={tapSubtitleWord}
              onSeek={seekTo}
            />
          ) : null}

          {source.kind === 'upload' && !source.uri && effectiveCues.length > 0 ? (
            <View
              style={{
                borderRadius: 14,
                borderWidth: 1,
                borderColor: theme.colors.border,
                backgroundColor: theme.colors.surface,
                padding: 12,
                gap: 8,
              }}
            >
              <SectionHeader title="Subtitle transcript" />
              {effectiveCues.slice(0, 200).map((cue, index) => (
                <View key={`${cue.start}-${index}`} style={{ flexDirection: 'row', gap: 8 }}>
                  <Button
                    title={formatSeconds(cue.start)}
                    small
                    variant="ghost"
                    onPress={() => seekTo(cue.start)}
                  />
                  <View style={{ flex: 1 }}>
                    <SubtitleText
                      text={cue.text}
                      queued={queuedFor(queue, cue.text)}
                      onTap={(word, point) => tapSubtitleWord(word, cue.text, point)}
                    />
                  </View>
                </View>
              ))}
            </View>
          ) : null}

          {settings.showRelatedVideos && related.length > 0 ? (
            <View>
              <SectionHeader title="Related videos" />
              <View style={{ gap: 14 }}>
                {related.slice(0, 8).map((video) => (
                  <VideoRow
                    key={video.videoId}
                    video={video}
                    onPlay={() => playYouTube(video.videoId, video)}
                    onOpenChannel={
                      video.channelId
                        ? () => onOpenChannel(video.channelId!)
                        : undefined
                    }
                  />
                ))}
              </View>
            </View>
          ) : null}
      </ScrollView>

      {/* ------------------------------- sheets ------------------------------- */}

      <Sheet
        visible={sourceOpen}
        onClose={() => {
          setSourceOpen(false)
          // Picking a file is not a commitment; closing the sheet forgets it.
          setPendingUpload(null)
        }}
        title="Open something to study"
        height={86}
      >
        <View style={{ gap: 12 }}>
          {pendingUpload ? (
            <View
              style={{
                borderRadius: 14,
                borderWidth: 1,
                borderColor: theme.colors.border,
                padding: 12,
                gap: 8,
              }}
            >
              <AppText size="sm" weight="600">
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
          ) : null}

          {!pendingUpload ? (
            <>
              <Input
                label="YouTube link"
                value={link}
                onChangeText={setLink}
                placeholder="https://www.youtube.com/watch?v=…"
                autoCapitalize="none"
                autoCorrect={false}
                onSubmitEditing={openLink}
              />
              <Button
                title="Open link"
                variant="primary"
                full
                icon={<LinkIcon size={16} weight="bold" />}
                disabled={!link.trim()}
                onPress={openLink}
              />
              <View style={{ height: 1, backgroundColor: theme.colors.border, marginVertical: 4 }} />
              <Button
                title="Upload a video file"
                variant="outline"
                full
                icon={<UploadSimple size={16} weight="bold" />}
                onPress={() => void pickVideo()}
              />
              <Button
                title={pasting ? 'Hide subtitle box' : 'Paste subtitles'}
                variant="ghost"
                full
                icon={<Subtitles size={16} weight="bold" />}
                onPress={() => setPasting((value) => !value)}
              />
            </>
          ) : null}

          {pasting ? (
            <View style={{ gap: 8 }}>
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

          {source.kind === 'youtube' && effectiveCues.length === 0 && !loadingCaptions ? (
            <AppText size="sm" muted>
              No captions loaded.
            </AppText>
          ) : null}

          {problem ? (
            <AppText size="sm" color={theme.colors.dangerStrong}>
              {problem}
            </AppText>
          ) : null}
        </View>
      </Sheet>

      <Sheet
        visible={layoutOpen}
        onClose={() => setLayoutOpen(false)}
        title="Subtitle placement"
        height={62}
      >
        <View style={{ gap: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Button
              title="A−"
              small
              variant="outline"
              disabled={layout.fontSize <= SUBTITLE_FONT_SIZE_MIN}
              onPress={() =>
                updateLayout({
                  fontSize: Math.max(SUBTITLE_FONT_SIZE_MIN, layout.fontSize - 1),
                })
              }
            />
            <AppText size="sm" weight="600">
              {layout.fontSize} px
            </AppText>
            <Button
              title="A+"
              small
              variant="outline"
              disabled={layout.fontSize >= SUBTITLE_FONT_SIZE_MAX}
              onPress={() =>
                updateLayout({
                  fontSize: Math.min(SUBTITLE_FONT_SIZE_MAX, layout.fontSize + 1),
                })
              }
            />
          </View>
          <View>
            <AppText size="sm" weight="600" style={{ marginBottom: 6 }}>
              Vertical position
            </AppText>
            <SegmentedControl
              options={[
                { value: '18', label: 'Top' },
                { value: '50', label: 'Middle' },
                { value: '84', label: 'Bottom' },
              ]}
              value={String(layout.y)}
              onChange={(value) => updateLayout({ y: Number(value) })}
            />
          </View>
          <View>
            <AppText size="sm" weight="600" style={{ marginBottom: 6 }}>
              Horizontal position
            </AppText>
            <SegmentedControl
              options={[
                { value: '18', label: 'Left' },
                { value: '50', label: 'Centre' },
                { value: '82', label: 'Right' },
              ]}
              value={String(layout.x)}
              onChange={(value) => updateLayout({ x: Number(value) })}
            />
          </View>
          <View>
            <AppText size="sm" weight="600" style={{ marginBottom: 6 }}>
              Box width
            </AppText>
            <SegmentedControl
              options={[
                { value: '60', label: 'Narrow' },
                { value: '80', label: 'Medium' },
                { value: '95', label: 'Wide' },
              ]}
              value={String('width' in layout && layout.width ? layout.width : 80)}
              onChange={(value) =>
                updateLayout({
                  width: Math.max(
                    SUBTITLE_WIDTH_MIN,
                    Math.min(SUBTITLE_WIDTH_MAX, Number(value)),
                  ),
                })
              }
            />
          </View>
          <Button
            title="Reset placement"
            variant="ghost"
            full
            onPress={() =>
              updateLayout({
                x: DEFAULT_SUBTITLE_LAYOUT.x,
                y: DEFAULT_SUBTITLE_LAYOUT.y,
                fontSize: DEFAULT_SUBTITLE_LAYOUT.fontSize,
                width: DEFAULT_SUBTITLE_LAYOUT.width ?? 80,
              })
            }
          />
        </View>
      </Sheet>

      <Sheet
        visible={transcriptOpen}
        onClose={() => setTranscriptOpen(false)}
        title="Transcript"
        height={88}
      >
        <View style={{ gap: 10 }}>
          {effectiveCues.length === 0 ? (
            <AppText size="sm" muted>
              No subtitle cues are loaded for this video.
            </AppText>
          ) : (
            effectiveCues.map((cue, index) => (
              <View key={`${cue.start}-${index}`} style={{ flexDirection: 'row', gap: 8 }}>
                <Button
                  title={formatSeconds(cue.start)}
                  small
                  variant="ghost"
                  onPress={() => seekTo(cue.start)}
                />
                <View style={{ flex: 1 }}>
                  <SubtitleText
                    text={cue.text}
                    queued={queuedFor(queue, cue.text)}
                    size={index === activeCueIndex ? 'base' : 'sm'}
                    weight={index === activeCueIndex ? '600' : '400'}
                    onTap={(word) => toggleQueue(word, cue.text, cue.start)}
                  />
                </View>
              </View>
            ))
          )}
        </View>
      </Sheet>

      <Sheet
        visible={queueOpen}
        onClose={() => setQueueOpen(false)}
        title={`Lookup queue (${queue.length})`}
        height={86}
        footer={
          <View style={{ gap: 8 }}>
            <Button
              title={
                fetchingQueue
                  ? 'Fetching meanings…'
                  : `Fetch ${Math.min(queue.length, settings.autoFetchBatchSize * 4)} full ${
                      queue.length === 1 ? 'entry' : 'entries'
                    }`
              }
              variant="primary"
              full
              icon={<Sparkle size={16} weight="bold" />}
              loading={fetchingQueue}
              disabled={queue.length === 0}
              onPress={() => void fetchQueueMeanings()}
            />
            <Button
              title="Clear queue"
              variant="ghost"
              full
              icon={<Trash size={15} weight="bold" />}
              disabled={queue.length === 0}
              onPress={() => {
                setQueue([])
                void clearVideoQueue(videoKey)
              }}
            />
          </View>
        }
      >
        <View style={{ gap: 12 }}>
          {queue.length === 0 ? (
            <AppText size="sm" muted>
              The queue is empty.
            </AppText>
          ) : (
            queue.map((item) => (
              <View
                key={item.id}
                style={{
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                  padding: 10,
                  gap: 5,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <AppText size="base" weight="700">
                      {item.surface}
                      {item.infinitive && item.infinitive !== item.surface ? (
                        <AppText size="xs" muted>
                          {'  '}→ {item.infinitive}
                        </AppText>
                      ) : null}
                    </AppText>
                    <AppText size="xs" muted numberOfLines={2}>
                      {item.sentence}
                    </AppText>
                  </View>
                  <IconButton
                    accessibilityLabel={`Remove ${item.surface}`}
                    icon={<X size={15} color={theme.colors.textMuted} />}
                    onPress={() => {
                      const next = queue.filter((row) => row.id !== item.id)
                      setQueue(next)
                      void saveVideoQueue(videoKey, next)
                    }}
                  />
                </View>
                {item.persianStatus === 'ready' && item.persian ? (
                  <AppText
                    size="sm"
                    style={{
                      writingDirection: 'rtl',
                      textAlign: 'right',
                      fontFamily: 'vazirmatn-600',
                      lineHeight: 26,
                    }}
                  >
                    {item.persian}
                  </AppText>
                ) : item.persianStatus === 'failed' ? (
                  <AppText size="xs" color={theme.colors.dangerStrong}>
                    The quick meaning failed.
                  </AppText>
                ) : (
                  <Button
                    title="Look up meaning"
                    small
                    variant="ghost"
                    onPress={() => {
                      setQueueOpen(false)
                      setBubbleBounds(null)
                      void openBubble(item.surface, item.sentence)
                    }}
                  />
                )}
                <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                  <Button
                    title="Save word"
                    small
                    variant="primary"
                    icon={<Plus size={14} weight="bold" />}
                    loading={resolving}
                    onPress={() => void openWordSheet(item)}
                  />
                  {item.time !== null ? (
                    <Button
                      title={`Go to ${formatSeconds(item.time)}`}
                      small
                      variant="ghost"
                      onPress={() => {
                        seekTo(item.time ?? 0)
                        setQueueOpen(false)
                      }}
                    />
                  ) : null}
                </View>
              </View>
            ))
          )}
        </View>
      </Sheet>

      <Sheet
        visible={optionsOpen}
        onClose={() => setOptionsOpen(false)}
        title="Player options"
        height={90}
      >
        <View style={{ gap: 18 }}>
          <View style={{ gap: 7 }}>
            <SettingsLabel>TOOLS</SettingsLabel>
            <View
              style={{
                borderWidth: 1,
                borderColor: theme.colors.border,
                borderRadius: theme.radius.control,
                paddingHorizontal: 12,
                paddingVertical: 2,
              }}
            >
              <SheetRow
                title="Change source"
                description={sourceLabel}
                first
                icon={
                  source.kind === 'youtube' ? (
                    <YoutubeLogo size={19} weight="fill" color={theme.colors.textMuted} />
                  ) : (
                    <VideoCamera size={19} weight="fill" color={theme.colors.textMuted} />
                  )
                }
                onPress={() => {
                  setOptionsOpen(false)
                  setSourceOpen(true)
                }}
              />
              <SheetRow
                title="Transcript"
                description={
                  effectiveCues.length > 0
                    ? `${effectiveCues.length} subtitle cues`
                    : 'No subtitle cues loaded'
                }
                icon={<ClosedCaptioning size={19} weight="bold" color={theme.colors.textMuted} />}
                onPress={() => {
                  setOptionsOpen(false)
                  setTranscriptOpen(true)
                }}
              />
              <SheetRow
                title="Lookup queue"
                description={
                  queue.length > 0
                    ? `${queue.length} word${queue.length === 1 ? '' : 's'} waiting`
                    : undefined
                }
                icon={<ListPlus size={19} weight="bold" color={theme.colors.textMuted} />}
                onPress={() => {
                  setOptionsOpen(false)
                  setQueueOpen(true)
                }}
              />
              <SheetRow
                title="Subtitle placement"
                icon={<TextT size={19} weight="bold" color={theme.colors.textMuted} />}
                onPress={() => {
                  setOptionsOpen(false)
                  setLayoutOpen(true)
                }}
              />
              {canSeek &&
              ((settings.subtitleMode === 'overlay' && overlayCues.length > 0) ||
                (fullscreen && stageCueIndexes.length > 0)) ? (
                <SheetRow
                  title={subtitleMoveMode ? 'Finish moving subtitles' : 'Move subtitles'}
                  icon={
                    <ArrowsOutCardinal
                      size={19}
                      weight="bold"
                      color={subtitleMoveMode ? theme.colors.accentStrong : theme.colors.textMuted}
                    />
                  }
                  onPress={() => {
                    setOptionsOpen(false)
                    setSubtitleMoveMode((active) => !active)
                  }}
                />
              ) : null}
              {downloadSource ? (
                <SheetRow
                  title={
                    downloadState === 'saved'
                      ? 'Downloaded for offline'
                      : downloadState === 'busy'
                        ? 'Cancel download'
                        : downloadState === 'error'
                          ? 'Try the download again'
                          : 'Download video'
                  }
                  description={
                    downloadState === 'saved'
                      ? 'Stored on this phone'
                      : downloadState === 'busy'
                        ? 'Saving…'
                        : undefined
                  }
                  icon={
                    <DownloadSimple
                      size={19}
                      weight="bold"
                      color={
                        downloadState === 'saved' || downloadState === 'busy'
                          ? theme.colors.accentStrong
                          : theme.colors.textMuted
                      }
                    />
                  }
                  onPress={() => {
                    setOptionsOpen(false)
                    requestDownload()
                  }}
                />
              ) : null}
              {saveVideoInput ? (
                <SheetRow
                  title="Save video to library"
                  icon={<BookmarkSimple size={19} weight="bold" color={theme.colors.textMuted} />}
                  onPress={() => {
                    setOptionsOpen(false)
                    setSaveOpen(true)
                  }}
                />
              ) : null}
            </View>
          </View>

          <View style={{ gap: 10 }}>
            <SettingsLabel>PLAYBACK</SettingsLabel>
            <Select
              label="Playback speed"
              value={String(playbackRate)}
              options={PLAYER_SPEEDS.map((speed) => ({
                value: String(speed),
                label: `${speed}×`,
              }))}
              onChange={(value) => changeRate(Number(value))}
            />
            {canSeek ? (
              <Select
                label="Skip seconds"
                value={String(settings.playerSeekSeconds)}
                options={PLAYER_SEEK_OPTIONS.map((value) => ({
                  value: String(value),
                  label: `${value} seconds`,
                }))}
                onChange={(value) =>
                  updateSettings({
                    playerSeekSeconds: Number(value) as (typeof PLAYER_SEEK_OPTIONS)[number],
                  })
                }
              />
            ) : null}
            {source.kind === 'youtube' && qualities.length > 0 ? (
              <Select
                label="Streaming quality"
                value={quality}
                options={[
                  { value: 'auto', label: 'Auto' },
                  ...qualities.map((value) => ({ value, label: value })),
                ]}
                onChange={changeQuality}
              />
            ) : null}
            {source.kind === 'youtube' ? (
              <Toggle
                label="Autoplay the next related video"
                checked={autoplay}
                onChange={(checked) => {
                  setAutoplay(checked)
                  updateSettings({ playerAutoplayNext: checked })
                }}
              />
            ) : null}
          </View>

          <View style={{ gap: 10 }}>
            <SettingsLabel>SUBTITLES</SettingsLabel>
            <SegmentedControl
              options={[
                { value: 'overlay', label: 'On video' },
                { value: 'lines', label: 'Lines below' },
              ]}
              value={settings.subtitleMode}
              onChange={(value) =>
                updateSettings({ subtitleMode: value === 'lines' ? 'lines' : 'overlay' })
              }
            />
            <SegmentedControl
              options={[
                { value: 'persian', label: 'Persian + queue' },
                { value: 'persian_only', label: 'Persian only' },
                { value: 'queue', label: 'Queue only' },
              ]}
              value={settings.subtitleTap}
              onChange={(value) => updateSettings({ subtitleTap: value as SubtitleTap })}
            />
            <Select
              label="Lines on the video"
              value={String(settings.subtitleOverlayLines)}
              options={[1, 2, 3, 4, 5].map((value) => ({
                value: String(value),
                label: String(value),
              }))}
              onChange={(value) =>
                updateSettings({ subtitleOverlayLines: Number(value) as 1 | 2 | 3 | 4 | 5 })
              }
            />
            <Select
              label="Lines below the video"
              value={String(settings.subtitleLines)}
              options={[1, 2, 3, 4, 5].map((value) => ({
                value: String(value),
                label: String(value),
              }))}
              onChange={(value) =>
                updateSettings({ subtitleLines: Number(value) as 1 | 2 | 3 | 4 | 5 })
              }
            />
            <Toggle
              label="Blur behind subtitles"
              checked={settings.subtitleBlur}
              onChange={(checked) => updateSettings({ subtitleBlur: checked })}
            />
          </View>

          <View style={{ gap: 10 }}>
            <SettingsLabel>STUDY</SettingsLabel>
            <Select
              label="Instant Persian model"
              value={settings.bubbleModel}
              options={GEMINI_MODELS.map((model) => ({ value: model.id, label: model.label }))}
              onChange={(value) => updateSettings({ bubbleModel: value })}
              searchable
            />
            <Toggle
              label="Show Persian in the library"
              checked={settings.showPersian}
              onChange={(checked) => updateSettings({ showPersian: checked })}
            />
            {source.kind === 'youtube' ? (
              <Toggle
                label="Show related videos"
                checked={settings.showRelatedVideos}
                onChange={(checked) => updateSettings({ showRelatedVideos: checked })}
              />
            ) : null}
          </View>
        </View>
      </Sheet>

      <SubtitleBubble
        visible={bubble !== null}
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
        onSaved={() => setNotice('Video saved to your library.')}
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
  topBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingBottom: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backPill: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  channelPill: {
    height: 30,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stage: {
    position: 'absolute',
    overflow: 'hidden',
    backgroundColor: '#000',
    zIndex: 2,
  },
  stageFullscreen: {
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderWidth: 0,
    borderRadius: 0,
    zIndex: 10,
  },
  placeholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 24,
  },
  content: { flex: 1 },
})

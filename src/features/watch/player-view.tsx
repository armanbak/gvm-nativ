import { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, View } from 'react-native'
import * as DocumentPicker from 'expo-document-picker'
import { File } from 'expo-file-system'
import {
  ArrowClockwise,
  ArrowCounterClockwise,
  ArrowLeft,
  BookmarkSimple,
  CheckCircle,
  ClosedCaptioning,
  Link as LinkIcon,
  ListPlus,
  Pause,
  Play,
  Plus,
  SlidersHorizontal,
  Sparkle,
  Subtitles,
  TextT,
  Trash,
  UploadSimple,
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
  modelLabel,
  normalizeGermanLemma,
  separableSplitLabel,
  type CaptionCue,
  type SubtitleTap,
  type YoutubeVideoSummary,
} from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { AppText } from '@/components/ui/text'
import { Button, Chip, IconButton } from '@/components/ui/button'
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
import { SaveVideoSheet } from './dialogs'
import { SubtitleText } from './subtitle-text'
import { YouTubePlayer } from './youtube-player'
import { UploadPlayer } from './upload-player'
import { SectionHeader, VideoRow } from './watch-ui'

export interface PlayerTarget {
  video: YoutubeVideoSummary
  shelf?: { groupId: string; categoryId: string; title: string } | null
  resumeSeconds?: number
}

type Source =
  | { kind: 'none' }
  | { kind: 'youtube'; videoId: string }
  | { kind: 'upload'; name: string; uri: string | null; cues: CaptionCue[]; videoKey: string }

interface Bubble {
  word: string
  selection: string
  sentence: string
  cue: string
  splitLabel: string | null
  persian: string | null
  persianNote: string | null
  loading: boolean
  error: string | null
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
  const [source, setSource] = useState<Source>(
    target ? { kind: 'youtube', videoId: target.video.videoId } : { kind: 'none' },
  )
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
  const [time, setTime] = useState(0)
  const [duration, setDuration] = useState(target?.video.durationSeconds ?? 0)
  const [playing, setPlaying] = useState(false)
  const [seekSignal, setSeekSignal] = useState<{ time: number; nonce: number } | null>(null)
  const [toggleSignal, setToggleSignal] = useState<{ nonce: number } | null>(null)
  const [startAt, setStartAt] = useState(target?.resumeSeconds ?? 0)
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
  const [layoutOpen, setLayoutOpen] = useState(false)
  const [transcriptOpen, setTranscriptOpen] = useState(false)
  const [queueOpen, setQueueOpen] = useState(false)
  const [optionsOpen, setOptionsOpen] = useState(false)
  const [queue, setQueue] = useState<QueueItem[]>([])
  const [bubble, setBubble] = useState<Bubble | null>(null)
  const [saveOpen, setSaveOpen] = useState(false)
  const [related, setRelated] = useState<YoutubeVideoSummary[]>([])
  const [wordSheet, setWordSheet] = useState<WordSheetState | null>(null)
  const [resolving, setResolving] = useState(false)
  const [fetchingQueue, setFetchingQueue] = useState(false)

  const timeRef = useRef(0)
  const durationRef = useRef(duration)
  const videoKeyRef = useRef<string | null>(null)
  const persianRequests = useRef(new Map<string, Promise<{ persian: string | null; persianNote: string | null; error: string | null }>>())
  const bubbleVersion = useRef(0)
  const queueRef = useRef<QueueItem[]>([])

  const youtubeId = source.kind === 'youtube' ? source.videoId : null
  const videoKey =
    source.kind === 'youtube'
      ? `yt:${source.videoId}`
      : source.kind === 'upload'
        ? source.videoKey
        : null
  const effectiveCues =
    source.kind === 'upload' ? source.cues : fallbackCues ?? captions ?? []
  const studyTitle =
    shelf?.title ??
    (source.kind === 'upload' ? source.name : null) ??
    activeVideo?.title ??
    captionTitle ??
    'Video words'
  const group = shelf?.groupId ? library.find((row) => row.id === shelf.groupId) : null
  const categoryId = shelf?.categoryId ?? group?.categoryId ?? null
  const bubbleModel = settings.bubbleModel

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
          setCaptionProblem(
            'German captions could not be loaded. You can paste a subtitle file and study the video anyway.',
          )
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
    if (source.kind !== 'youtube' || !profile) return
    const flush = () => {
      const position = timeRef.current
      if (position < 1) return
      const meta = captionMeta
      const video = activeVideo
      void upsertWatchHistory(profile.id, {
        videoId: source.videoId,
        title: video?.title ?? (captionTitle || source.videoId),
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
    setSourceOpen(false)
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
      else if (source.kind === 'youtube') {
        setFallbackCues(cues)
        setCaptionProblem(null)
        setSourceOpen(false)
        setNotice('Subtitles attached to this video.')
      } else {
        startPasted(cues)
      }
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'That subtitle file could not be read.')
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
    setQueue([])
    setBubble(null)
    setTime(0)
    setStartAt(0)
    setDuration(0)
    setProblem(null)
    setNotice(null)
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
    setPasting(false)
    setPastedText('')
    setQueue([])
    setBubble(null)
    setTime(0)
    setStartAt(0)
    setDuration(0)
    setProblem(null)
    setNotice(null)
  }

  function usePastedSubtitles(): void {
    try {
      const cues = parseSubtitleFile(pastedText)
      if (pendingUpload) startUpload(pendingUpload, cues)
      else if (source.kind === 'youtube') {
        setFallbackCues(cues)
        setCaptionProblem(null)
        setPasting(false)
        setPastedText('')
        setSourceOpen(false)
        setNotice('Subtitles attached to this video.')
      } else startPasted(cues)
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Those subtitles could not be read.')
    }
  }

  /* ------------------------------- subtitles ------------------------------- */

  const layout = settings.playerUseGlobalLayout ? settings.playerSubtitleLayout : subtitleLayout

  function updateLayout(patch: Partial<SubtitleLayout>): void {
    const next: SubtitleLayout = {
      x: layout.x,
      y: layout.y,
      fontSize: layout.fontSize,
      width: 'width' in layout && typeof layout.width === 'number' ? layout.width : 80,
      ...patch,
    }
    setSubtitleLayout(next)
    if (!settings.playerUseGlobalLayout) void writeSubtitleLayout(videoKey, next)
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
  ): Promise<{ persian: string | null; persianNote: string | null; error: string | null }> {
    if (!profile) return { persian: null, persianNote: null, error: 'No profile is active.' }
    const cached = await readPersianCache(videoKeyRef.current, selection, sentence, bubbleModel)
    if (cached) {
      updateQueuePersian(word, sentence, cached.persian, cached.persianNote, bubbleModel, 'ready')
      return { persian: cached.persian, persianNote: cached.persianNote, error: null }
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
            { persian: answer.persian, persianNote: answer.persianNote, source: 'ai' },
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
        return answer
      } catch (error) {
        updateQueuePersian(word, sentence, null, null, bubbleModel, 'failed')
        return {
          persian: null,
          persianNote: null,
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

  async function openBubble(word: string, sentence: string): Promise<void> {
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
      splitLabel: separableSplitLabel(word, sentence, cue, next),
      persian: null,
      persianNote: null,
      loading: true,
      error: null,
    })
    const result = await fetchPersian(word, selection, sentence, cue)
    if (bubbleVersion.current !== version) return
    setBubble((current) =>
      current && current.word === word
        ? {
            ...current,
            persian: result.persian,
            persianNote: result.persianNote,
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

  function tapSubtitleWord(word: string, sentence: string): void {
    const normalized = word.toLocaleLowerCase('de')
    const queued = queueRef.current.find(
      (item) =>
        item.surface.toLocaleLowerCase('de') === normalized && item.sentence === sentence,
    )
    if (settings.subtitleTap === 'queue') {
      toggleQueue(word, sentence)
      return
    }
    if (queued) {
      toggleQueue(word, sentence)
      if (settings.subtitleTap === 'persian') {
        setBubble(null)
        return
      }
    } else {
      toggleQueue(word, sentence)
    }
    void openBubble(word, sentence)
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
        selection: bubble.selection,
        sentence: bubble.sentence,
        cue: bubble.cue,
        sectionIds: dest ? [dest.sectionId] : [],
      })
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
  const position = time
  const saveVideoInput =
    source.kind === 'youtube'
      ? activeVideo ?? (captionMeta ? summaryFromMeta(captionMeta) : null)
      : null
  const canSeek = source.kind === 'youtube' || (source.kind === 'upload' && source.uri !== null)
  const hasVideo =
    source.kind === 'youtube' || (source.kind === 'upload' && source.uri !== null)

  const paused = bubble !== null || !playing

  return (
    <View style={{ gap: 14 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Button
          title="Back"
          small
          variant="ghost"
          icon={<ArrowLeft size={16} weight="bold" />}
          onPress={onBack}
        />
        <AppText size="sm" weight="600" numberOfLines={1} style={{ flex: 1 }}>
          {studyTitle}
        </AppText>
        {activeVideo?.channelId ? (
          <Button
            title="Channel"
            small
            variant="ghost"
            onPress={() => onOpenChannel(activeVideo.channelId!)}
          />
        ) : null}
      </View>

      <View
        style={{
          borderRadius: theme.radius.card,
          overflow: 'hidden',
          backgroundColor: '#000',
          borderWidth: 1,
          borderColor: theme.colors.border,
        }}
      >
        {source.kind === 'youtube' ? (
          <YouTubePlayer
            videoId={source.videoId}
            seekSignal={seekSignal}
            toggleSignal={toggleSignal}
            paused={paused}
            startSeconds={startAt}
            playbackRate={playbackRate}
            quality={quality}
            onTime={setTime}
            onDurationChange={setDuration}
            onPlayingChange={setPlaying}
            onQualitiesChange={setQualities}
            onEnded={() => {
              setPlaying(false)
              const next = related.find((video) => video.videoId !== source.videoId)
              if (autoplay && next) {
                playYouTube(next.videoId, next)
                setNotice(`Playing next: ${next.title}`)
              }
            }}
          />
        ) : source.kind === 'upload' && source.uri ? (
          <UploadPlayer
            uri={source.uri}
            paused={paused}
            playbackRate={playbackRate}
            seekSignal={seekSignal}
            onTime={setTime}
            onDurationChange={setDuration}
            onPlayingChange={setPlaying}
            onEnded={() => setPlaying(false)}
          />
        ) : (
          <View
            style={{
              aspectRatio: 16 / 9,
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
            }}
          >
            <Subtitles size={34} color="rgba(255,255,255,0.6)" />
            <AppText size="sm" weight="600" color="rgba(255,255,255,0.8)">
              {source.kind === 'upload' ? 'Subtitle study' : 'No video selected'}
            </AppText>
            <AppText size="xs" color="rgba(255,255,255,0.55)" center>
              {source.kind === 'upload'
                ? 'Tap any word to study it. There is no video timeline.'
                : 'Open a link, upload a video or paste subtitles.'}
            </AppText>
          </View>
        )}

        {settings.subtitleMode === 'overlay' && overlayCues.length > 0 ? (
          <View
            pointerEvents="box-none"
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              top: `${layout.y}%`,
              paddingHorizontal: 10,
              alignItems:
                layout.x < 34 ? 'flex-start' : layout.x > 66 ? 'flex-end' : 'center',
            }}
          >
            <View
              style={{
                maxWidth: `${'width' in layout && layout.width ? layout.width : 88}%`,
                backgroundColor: settings.subtitleBlur ? 'rgba(0,0,0,0.72)' : 'rgba(0,0,0,0.55)',
                borderRadius: 8,
                paddingHorizontal: 8,
                paddingVertical: 5,
                gap: 2,
              }}
            >
              {overlayCues.map((index) => {
                const cue = effectiveCues[index]
                if (!cue) return null
                const active = index === activeCueIndex
                return (
                  <SubtitleText
                    key={`${index}-${cue.start}`}
                    text={cue.text}
                    queued={queuedFor(queue, cue.text)}
                    size={layout.fontSize >= 24 ? 'lg' : layout.fontSize >= 18 ? 'md' : 'sm'}
                    color={active ? '#fff' : 'rgba(255,255,255,0.78)'}
                    center
                    weight={active ? '600' : '500'}
                    onTap={(word) => tapSubtitleWord(word, cue.text)}
                  />
                )
              })}
            </View>
          </View>
        ) : null}
      </View>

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
            <WarningCircle size={17} color={theme.colors.warningStrong} style={{ marginTop: 2 }} />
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

      {problem ? (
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

      {settings.subtitleMode === 'lines' && lineCues.length > 0 ? (
        <View
          style={{
            borderRadius: 14,
            borderWidth: 1,
            borderColor: theme.colors.border,
            backgroundColor: theme.colors.surface,
            padding: 12,
            gap: 6,
          }}
        >
          {lineCues.map((index) => {
            const cue = effectiveCues[index]
            if (!cue) return null
            const active = index === activeCueIndex
            return (
              <SubtitleText
                key={`${index}-${cue.start}`}
                text={cue.text}
                queued={queuedFor(queue, cue.text)}
                size={active ? 'md' : 'sm'}
                color={active ? theme.colors.text : theme.colors.textMuted}
                weight={active ? '600' : '400'}
                onTap={(word) => tapSubtitleWord(word, cue.text)}
              />
            )
          })}
        </View>
      ) : null}

      {hasVideo ? (
        <View
          style={{
            borderRadius: 14,
            borderWidth: 1,
            borderColor: theme.colors.border,
            backgroundColor: theme.colors.surface,
            padding: 10,
            gap: 8,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <IconButton
              accessibilityLabel="Rewind"
              icon={<ArrowCounterClockwise size={20} weight="bold" />}
              onPress={() => seekBy(-settings.playerSeekSeconds)}
            />
            <IconButton
              accessibilityLabel={playing ? 'Pause' : 'Play'}
              icon={
                playing ? (
                  <Pause size={22} weight="fill" />
                ) : (
                  <Play size={22} weight="fill" />
                )
              }
              onPress={() => setToggleSignal({ nonce: Date.now() })}
            />
            <IconButton
              accessibilityLabel="Forward"
              icon={<ArrowClockwise size={20} weight="bold" />}
              onPress={() => seekBy(settings.playerSeekSeconds)}
            />
            <AppText size="xs" muted style={{ marginLeft: 4 }}>
              {formatSeconds(position)}
              {duration > 0 ? ` / ${formatSeconds(duration)}` : ''}
            </AppText>
          </View>
          <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
            {PLAYER_SPEEDS.map((speed) => (
              <Chip
                key={speed}
                label={`${speed}×`}
                active={playbackRate === speed}
                onPress={() => changeRate(speed)}
              />
            ))}
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <Button
              title="Source"
              small
              variant="ghost"
              icon={<YoutubeLogo size={15} weight="fill" />}
              onPress={() => setSourceOpen(true)}
            />
            <Button
              title="Subtitles"
              small
              variant="ghost"
              icon={<ClosedCaptioning size={15} weight="bold" />}
              onPress={() => setTranscriptOpen(true)}
            />
            <Button
              title={`Queue ${queue.length}`}
              small
              variant={queue.length > 0 ? 'soft' : 'ghost'}
              icon={<ListPlus size={15} weight="bold" />}
              onPress={() => setQueueOpen(true)}
            />
            <Button
              title="Options"
              small
              variant="ghost"
              icon={<SlidersHorizontal size={15} weight="bold" />}
              onPress={() => setOptionsOpen(true)}
            />
            {saveVideoInput ? (
              <Button
                title="Save"
                small
                variant="ghost"
                icon={<BookmarkSimple size={15} weight="bold" />}
                onPress={() => setSaveOpen(true)}
              />
            ) : null}
          </View>
        </View>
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
          <SectionHeader
            title="Subtitle transcript"
            description="Tap any word to add it to the queue. Timings are kept from the file."
          />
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
                  onTap={(word) => tapSubtitleWord(word, cue.text)}
                />
              </View>
            </View>
          ))}
        </View>
      ) : null}

      {bubble ? (
        <View
          style={{
            borderRadius: 16,
            borderWidth: 1,
            borderColor: theme.colors.accent,
            backgroundColor: theme.colors.surface,
            padding: 14,
            gap: 8,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <AppText size="md" weight="700">
                {bubble.word}
                {bubble.splitLabel ? (
                  <AppText size="xs" muted>
                    {'  '}
                    {bubble.splitLabel}
                  </AppText>
                ) : null}
              </AppText>
              <AppText size="xs" muted numberOfLines={2}>
                {bubble.cue}
              </AppText>
            </View>
            <IconButton
              accessibilityLabel="Close meaning"
              icon={<X size={16} color={theme.colors.textMuted} />}
              onPress={() => setBubble(null)}
            />
          </View>
          {bubble.loading ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <ActivityIndicator size="small" color={theme.colors.accent} />
              <AppText size="sm" muted>
                Asking for the meaning in this sentence…
              </AppText>
            </View>
          ) : bubble.error ? (
            <AppText size="sm" color={theme.colors.dangerStrong}>
              {bubble.error}
            </AppText>
          ) : (
            <>
              <AppText
                size="lg"
                weight="600"
                style={{ writingDirection: 'rtl', textAlign: 'right' }}
              >
                {bubble.persian}
              </AppText>
              {bubble.persianNote ? (
                <AppText
                  size="sm"
                  muted
                  style={{ writingDirection: 'rtl', textAlign: 'right' }}
                >
                  {bubble.persianNote}
                </AppText>
              ) : null}
            </>
          )}
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            <Button
              title="Save word"
              small
              variant="primary"
              icon={<Sparkle size={14} weight="bold" />}
              loading={resolving}
              onPress={() => void openBubbleWordSheet()}
            />
            <Button
              title="Retry"
              small
              variant="outline"
              onPress={() => void openBubble(bubble.word, bubble.sentence)}
            />
            <Button
              title="Queue"
              small
              variant="ghost"
              icon={<ListPlus size={14} weight="bold" />}
              onPress={() => toggleQueue(bubble.word, bubble.sentence)}
            />
          </View>
        </View>
      ) : null}

      {settings.showRelatedVideos && related.length > 0 ? (
        <View>
          <SectionHeader
            title="Related videos"
            description="Ignored channels stay out of this shelf."
          />
          <View style={{ gap: 14 }}>
            {related.slice(0, 8).map((video) => (
              <VideoRow
                key={video.videoId}
                video={video}
                onPlay={() => playYouTube(video.videoId, video)}
                onOpenChannel={
                  video.channelId ? () => onOpenChannel(video.channelId!) : undefined
                }
              />
            ))}
          </View>
        </View>
      ) : null}

      {/* ------------------------------- sheets ------------------------------- */}

      <Sheet
        visible={sourceOpen}
        onClose={() => setSourceOpen(false)}
        title="Open something to study"
        description="A YouTube link, a local video with subtitles, or pasted captions."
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
              <AppText size="sm" muted>
                Add a subtitle file, or start without subtitles.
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
              This video has no loaded captions yet. Paste subtitles or choose a file to study it.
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
        description="Per-video unless a global layout is selected in Settings."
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
                x: settings.playerSubtitleLayout.x,
                y: settings.playerSubtitleLayout.y,
                fontSize: settings.playerSubtitleLayout.fontSize,
                width: 80,
              })
            }
          />
        </View>
      </Sheet>

      <Sheet
        visible={transcriptOpen}
        onClose={() => setTranscriptOpen(false)}
        title="Transcript"
        description="Tap a timestamp to seek. Tapping words always adds them to the queue."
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
        description="Words tapped in the subtitles. Fetch full entries to file them in the library."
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
              Tap a word in the subtitles to add it here. A second tap removes it.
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
                    style={{ writingDirection: 'rtl', textAlign: 'right' }}
                  >
                    {item.persian}
                  </AppText>
                ) : item.persianStatus === 'failed' ? (
                  <AppText size="xs" color={theme.colors.dangerStrong}>
                    The quick meaning failed. Fetch the full entry instead.
                  </AppText>
                ) : (
                  <Button
                    title="Look up meaning"
                    small
                    variant="ghost"
                    onPress={() => void openBubble(item.surface, item.sentence)}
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
        description="These settings apply everywhere and are saved on this device."
        height={86}
      >
        <View style={{ gap: 12 }}>
          <View>
            <AppText size="sm" weight="600" style={{ marginBottom: 6 }}>
              Subtitle display
            </AppText>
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
          </View>
          <View>
            <AppText size="sm" weight="600" style={{ marginBottom: 6 }}>
              Tapping a word
            </AppText>
            <SegmentedControl
              options={[
                { value: 'persian', label: 'Persian + queue' },
                { value: 'persian_only', label: 'Persian only' },
                { value: 'queue', label: 'Queue only' },
              ]}
              value={settings.subtitleTap}
              onChange={(value) =>
                updateSettings({ subtitleTap: value as SubtitleTap })
              }
            />
          </View>
          <Select
            label="Subtitle lines (below video)"
            value={String(settings.subtitleLines)}
            options={[1, 2, 3, 4, 5].map((value) => ({
              value: String(value),
              label: String(value),
            }))}
            onChange={(value) =>
              updateSettings({ subtitleLines: Number(value) as 1 | 2 | 3 | 4 | 5 })
            }
          />
          <Select
            label="Subtitle lines (overlay)"
            value={String(settings.subtitleOverlayLines)}
            options={[1, 2, 3, 4, 5].map((value) => ({
              value: String(value),
              label: String(value),
            }))}
            onChange={(value) =>
              updateSettings({ subtitleOverlayLines: Number(value) as 1 | 2 | 3 | 4 | 5 })
            }
          />
          <Toggle
            label="Blur behind subtitles"
            checked={settings.subtitleBlur}
            onChange={(checked) => updateSettings({ subtitleBlur: checked })}
          />
          <Toggle
            label="Show Persian in the library"
            checked={settings.showPersian}
            onChange={(checked) => updateSettings({ showPersian: checked })}
          />
          <Toggle
            label="Autoplay the next related video"
            checked={autoplay}
            onChange={(checked) => {
              setAutoplay(checked)
              updateSettings({ playerAutoplayNext: checked })
            }}
          />
          <Toggle
            label="Show related videos"
            checked={settings.showRelatedVideos}
            onChange={(checked) => updateSettings({ showRelatedVideos: checked })}
          />
          <Select
            label="Instant Persian model"
            value={settings.bubbleModel}
            options={GEMINI_MODELS.map((model) => ({ value: model.id, label: model.label }))}
            onChange={(value) => updateSettings({ bubbleModel: value })}
            searchable
          />
          <AppText size="xs" muted>
            Quick meanings use {modelLabel(settings.bubbleModel)}. Full entries use{' '}
            {modelLabel(settings.defaultModel)}.
          </AppText>
          <Button
            title="Subtitle placement"
            variant="outline"
            full
            icon={<TextT size={16} weight="bold" />}
            onPress={() => {
              setOptionsOpen(false)
              setLayoutOpen(true)
            }}
          />
          {qualities.length > 0 ? (
            <Select
              label="Video quality"
              value={quality}
              options={[
                { value: 'auto', label: 'Auto' },
                ...qualities.map((value) => ({ value, label: value })),
              ]}
              onChange={changeQuality}
            />
          ) : null}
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
        </View>
      </Sheet>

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

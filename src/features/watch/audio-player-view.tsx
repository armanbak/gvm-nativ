import { useCallback, useEffect, useRef, useState } from 'react'
import { Button, IconButton } from '@/components/ui/button'
import { FlatList, Pressable, StyleSheet, View } from 'react-native'
import { Image } from 'expo-image'
import {
  setAudioModeAsync,
  useAudioPlayer,
  useAudioPlayerStatus,
} from 'expo-audio'
import { useFocusEffect, usePathname } from 'expo-router'
import {
  ArrowLeft,
  ArrowClockwise,
  ArrowCounterClockwise,
  CaretDown,
  CaretRight,
  CheckCircle,
  ListPlus,
  MusicNote,
  Pause,
  PictureInPicture,
  Play,
  SlidersHorizontal,
  Sparkle,
  X,
} from 'phosphor-react-native'
import {
  PLAYER_SEEK_OPTIONS,
  aiWordToWord,
  detectSeparableVerb,
  normalizeGermanLemma,
  type CaptionCue,
  type PlayerSeekSeconds,
} from '@wortschatz/shared'
import type { VideoDownload } from '@/lib/downloads'
import { updateVideoDownloadPosition } from '@/lib/downloads'
import { createWord, listLemmas } from '@/lib/words'
import { resolveVideoSection } from '@/lib/videos'
import type { MiniPlayerSession } from '@/state/miniplayer'
import { NAV_ITEMS } from '@/features/navigation/nav-items'
import { useApp } from '@/state/app-provider'
import { rgba } from '@/theme/tokens'
import { Page } from '@/components/ui/layout'
import { AppText } from '@/components/ui/text'
import { Select, Slider, Toggle } from '@/components/ui/field'
import { Sheet } from '@/components/ui/overlay'
import { cueAtTime, formatSeconds } from './helpers'
import { SubtitleText } from './subtitle-text'
import { SubtitleBubble, type BubbleAnchor } from './subtitle-bubble'
import { AiWordSheet } from '@/features/ai/ai-word-sheet'
import { kvGet, kvSet } from '@/lib/db'
import {
  beginInteractiveAi,
  endInteractiveAi,
  loadVideoQueue,
  persianErrorMessage,
  requestMeaningForSelection,
  requestPersianOnly,
  saveVideoQueue,
  type QueueItem,
} from './watch-persian'
import { readPersianCache, writePersianCache } from '@/features/read/persian-cache'

const RATES = [0.75, 1, 1.25, 1.5, 2]

const VIEWABILITY_CONFIG = { itemVisiblePercentThreshold: 50 }

/**
 * The special player for audio-only downloads: artwork, transport + seek,
 * playback rate, the saved German subtitles as a tappable transcript, and
 * lock-screen/background playback (the app can be minimized or locked and
 * the audio keeps playing). Position is flushed back to the download row so
 * reopening resumes where listening stopped.
 */
export function AudioPlayerView({
  download,
  onBack,
  onMinimize,
}: {
  download: VideoDownload
  onBack: () => void
  /** Hands this audio to the movable miniplayer cast. */
  onMinimize?: (session: Omit<MiniPlayerSession, 'positionRef' | 'durationRef'>) => void
}) {
  const { theme, profile, settings, updateSettings } = useApp()
  const player = useAudioPlayer(download.fileUri)
  const status = useAudioPlayerStatus(player)
  const [rateIndex, setRateIndex] = useState(() => {
    let nearest = 1
    RATES.forEach((rate, index) => {
      if (Math.abs(rate - settings.playerSpeed) < Math.abs(RATES[nearest]! - settings.playerSpeed)) {
        nearest = index
      }
    })
    return nearest
  })
  const resumeApplied = useRef(false)
  const flush = useCallback(
    (time: number, duration: number) => {
      if (!profile) return
      void updateVideoDownloadPosition(
        profile.id,
        download.videoId,
        time,
        duration > 0 ? duration : download.durationSeconds,
      ).catch(() => undefined)
    },
    [profile, download.videoId, download.durationSeconds],
  )
  const flushRef = useRef(flush)
  useEffect(() => {
    flushRef.current = flush
  }, [flush])

  const duration = status.duration > 0 ? status.duration : (download.durationSeconds ?? 0)
  const currentTime = status.currentTime
  const ended = duration > 0 && currentTime >= duration - 0.15 && !status.playing
  const activeCue = cueAtTime(download.cues, currentTime)
  const rate = RATES[rateIndex]!

  // Transcript follow state: the list tracks the playing line until the
  // reader drags it away; tapping a line (or Play) resumes following.
  const listRef = useRef<FlatList<CaptionCue>>(null)
  const visibleRangeRef = useRef({ first: 0, last: 0 })
  const scrollFailRef = useRef(0)
  const [following, setFollowing] = useState(true)
  const onViewableItemsChanged = useCallback(
    ({ viewableItems }: { viewableItems: { index: number | null | undefined }[] }) => {
      if (viewableItems.length === 0) return
      visibleRangeRef.current = {
        first: viewableItems[0]!.index ?? 0,
        last: viewableItems[viewableItems.length - 1]!.index ?? 0,
      }
    },
    [],
  )

  useEffect(() => {
    if (!following || activeCue < 0 || download.cues.length === 0) return
    const { first, last } = visibleRangeRef.current
    if (activeCue >= first - 2 && activeCue <= last + 2) return
    scrollFailRef.current = 0
    listRef.current?.scrollToIndex({ index: activeCue, animated: true, viewPosition: 0.35 })
  }, [activeCue, following, download.cues.length])

  // The transcript list is opt-in (off by default, remembered per device):
  // the preview card above already shows the current line.
  const [showTranscript, setShowTranscript] = useState(false)
  useEffect(() => {
    let cancelled = false
    void kvGet('audio.transcript.v1').then((value) => {
      if (!cancelled && value === '1') setShowTranscript(true)
    })
    return () => {
      cancelled = true
    }
  }, [])

  function toggleTranscript(): void {
    setShowTranscript((visible) => {
      const next = !visible
      void kvSet('audio.transcript.v1', next ? '1' : '0')
      return next
    })
  }

  // How large the preview subtitle reads. Kept separately from the video
  // overlay's layout: audio has no stage geometry to remember and its card
  // wants a comfortable reading size on its own.
  const [subtitleSize, setSubtitleSize] = useState(24)
  useEffect(() => {
    let cancelled = false
    void kvGet('audio.subtitle.size.v1').then((value) => {
      const parsed = Number(value)
      if (!cancelled && Number.isFinite(parsed) && parsed > 0) {
        setSubtitleSize(Math.min(34, Math.max(16, Math.round(parsed))))
      }
    })
    return () => {
      cancelled = true
    }
  }, [])

  function changeSubtitleSize(size: number): void {
    setSubtitleSize(size)
    void kvSet('audio.subtitle.size.v1', String(size))
  }

  // Word-tap meaning bubble, mirroring the video player's: separable-verb
  // detection, cache first, then the instant-Persian request.
  const [bubble, setBubble] = useState<{
    id: number
    word: string
    sentence: string
    cueIndex: number
    anchor: BubbleAnchor | null
    persian: string | null
    persianNote: string | null
    lemma: string | null
    formNote: string | null
    source: 'library' | 'ai' | null
    error: string | null
    loading: boolean
  } | null>(null)
  const bubbleVersion = useRef(0)
  const [aiSeed, setAiSeed] = useState<{ word: string; sentence: string } | null>(null)
  const [optionsOpen, setOptionsOpen] = useState(false)
  const [queueNotice, setQueueNotice] = useState<string | null>(null)
  // Queue panel state, matching the video player: collapsible card, a pending
  // "Explain" lookup, and the AI sheet a queued word is sent to.
  const [queuePanelOpen, setQueuePanelOpen] = useState(true)
  const [fetchingQueue, setFetchingQueue] = useState(false)
  const [resolving, setResolving] = useState(false)
  const [wordSheet, setWordSheet] = useState<{
    selection: string
    sentence: string
    cue?: string
    sectionIds: string[]
    itemId?: string
  } | null>(null)

  // Word queue, the same store the video player uses (per-video persisted
  // list keyed by the yt: cache key this audio shares with its video).
  const cacheKey = `yt:${download.videoId}`
  const [queue, setQueue] = useState<QueueItem[]>([])
  const queueRef = useRef<QueueItem[]>([])
  const autoFetchAttempted = useRef('')
  useEffect(() => {
    queueRef.current = queue
  }, [queue])
  useEffect(() => {
    let cancelled = false
    void loadVideoQueue(cacheKey).then((items) => {
      if (!cancelled) setQueue(items)
    })
    return () => {
      cancelled = true
    }
    // One load per audio file.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Auto-fetch, same rule as the video player: once a batch is ready, look
  // its meanings up and save them on its own.
  useEffect(() => {
    if (!settings.autoFetchMeanings || fetchingQueue) return
    if (queue.length < settings.autoFetchBatchSize) return
    const signature = queue.map((item) => item.id).sort().join(',')
    if (autoFetchAttempted.current === signature) return
    autoFetchAttempted.current = signature
    void fetchQueueMeanings()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fetchQueueMeanings reads refs
  }, [settings.autoFetchMeanings, settings.autoFetchBatchSize, queue, fetchingQueue])

  function patchQueuePersian(
    word: string,
    sentence: string,
    persian: string | null,
    persianNote: string | null,
    status: QueueItem['persianStatus'],
  ): void {
    const normalized = word.toLocaleLowerCase('de')
    const current = queueRef.current
    if (
      !current.some(
        (item) => item.surface.toLocaleLowerCase('de') === normalized && item.sentence === sentence,
      )
    ) {
      return
    }
    const next = current.map((item) =>
      item.surface.toLocaleLowerCase('de') === normalized && item.sentence === sentence
        ? { ...item, persian, persianNote, persianStatus: status, persianModel: settings.bubbleModel }
        : item,
    )
    setQueue(next)
    void saveVideoQueue(cacheKey, next)
  }

  /** Fetches Persian for a queued word in the background (cache first). */
  async function fetchQueuePersian(item: QueueItem): Promise<void> {
    if (!profile) return
    const selection = item.infinitive ?? item.surface
    try {
      const cached = await readPersianCache(cacheKey, selection, item.sentence, settings.bubbleModel)
      if (cached) {
        patchQueuePersian(item.surface, item.sentence, cached.persian, cached.persianNote, 'ready')
        return
      }
      beginInteractiveAi()
      try {
        const answer = await requestPersianOnly(profile.id, {
          selection,
          context: item.sentence,
          cue: item.sentence,
          model: settings.bubbleModel,
        })
        if (answer.persian) {
          await writePersianCache(
            cacheKey,
            selection,
            item.sentence,
            {
              persian: answer.persian,
              persianNote: answer.persianNote,
              lemma: answer.lemma ?? null,
              formNote: answer.formNote ?? null,
              source: 'ai',
            },
            settings.bubbleModel,
          )
        }
        patchQueuePersian(
          item.surface,
          item.sentence,
          answer.persian,
          answer.persianNote,
          answer.persian ? 'ready' : 'failed',
        )
      } finally {
        endInteractiveAi()
      }
    } catch {
      patchQueuePersian(item.surface, item.sentence, null, null, 'failed')
    }
  }

  /** Same toggle the video player uses: queued → remove, else add (with the
   *  queue-limit guard) and fetch its Persian in the background. */
  function toggleQueue(word: string, sentence: string, atTime: number): void {
    const normalized = word.toLocaleLowerCase('de')
    const existing = queueRef.current.find(
      (item) => item.surface.toLocaleLowerCase('de') === normalized && item.sentence === sentence,
    )
    if (existing) {
      const next = queueRef.current.filter((item) => item.id !== existing.id)
      setQueue(next)
      void saveVideoQueue(cacheKey, next)
      setQueueNotice(null)
      return
    }
    if (queueRef.current.length >= settings.queueLimit) {
      setQueueNotice(`The queue is full (${settings.queueLimit} words). Save or remove a word first.`)
      return
    }
    const cueIdx = download.cues.findIndex((candidate) => candidate.text === sentence)
    const detected = detectSeparableVerb(
      word,
      sentence,
      sentence,
      cueIdx >= 0 ? (download.cues[cueIdx + 1]?.text ?? '') : '',
    )
    const item: QueueItem = {
      id: `q${Date.now()}-${Math.round(Math.random() * 1_000_000)}`,
      surface: word,
      sentence,
      cue: sentence,
      videoId: download.videoId,
      videoTitle: download.title,
      time: atTime,
      groupId: download.groupId,
      categoryId: download.categoryId,
      videoKey: cacheKey,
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
    void saveVideoQueue(cacheKey, next)
    setQueueNotice(null)
    if (settings.subtitleTap === 'persian') void fetchQueuePersian(item)
  }

  function queuedFor(sentence: string): Set<string> | undefined {
    const words = queue
      .filter((item) => item.sentence === sentence)
      .map((item) => item.surface.toLocaleLowerCase('de'))
    return words.length > 0 ? new Set(words) : undefined
  }

  /* -------------------------------- queue ---------------------------------- */

  /**
   * Where a queued word files. The download's current assignment wins over
   * the snapshot taken when the word was tapped, mirroring how the video
   * player prefers the shelf it is playing from.
   */
  async function queueDestinationFor(item: QueueItem) {
    if (!profile) return null
    return resolveVideoSection(profile.id, {
      groupId: download.groupId ?? item.groupId,
      categoryId: download.categoryId ?? item.categoryId,
      title: download.title || item.videoTitle || 'Audio words',
    })
  }

  /** Opens the same AI word sheet the video queue's Explain button uses. */
  async function openQueueWordSheet(item: QueueItem): Promise<void> {
    if (!profile || resolving) return
    setResolving(true)
    try {
      const dest = await queueDestinationFor(item)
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

  /** Looks up and saves every queued word to the library, like the video. */
  async function fetchQueueMeanings(): Promise<void> {
    if (!profile || fetchingQueue) return
    const items = [...queueRef.current]
    if (items.length === 0) return
    setFetchingQueue(true)
    setQueueNotice(null)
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
          const dest = await queueDestinationFor(item)
          await createWord(profile.id, aiWordToWord(answer), dest ? [dest.sectionId] : [], [])
          existing.add(key)
          done.add(item.id)
          saved += 1
        } catch {
          failed += 1
        }
      }
      const next = queueRef.current.filter((item) => !done.has(item.id))
      setQueue(next)
      void saveVideoQueue(cacheKey, next)
      setQueueNotice(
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

  /** Word tap shared by the preview card and the transcript, honouring the
   *  subtitle-tap setting exactly like the video player. */
  function tapAudioWord(
    word: string,
    sentence: string,
    cueIndex: number,
    point: BubbleAnchor | undefined,
    seek: boolean,
  ): void {
    if (settings.subtitleTap === 'queue') {
      toggleQueue(word, sentence, download.cues[cueIndex]?.start ?? currentTime)
      return
    }
    const normalized = word.toLocaleLowerCase('de')
    const alreadyQueued = queueRef.current.some(
      (item) => item.surface.toLocaleLowerCase('de') === normalized && item.sentence === sentence,
    )
    if (alreadyQueued) {
      toggleQueue(word, sentence, download.cues[cueIndex]?.start ?? currentTime)
      if (settings.subtitleTap === 'persian' && bubble?.word === word && bubble.sentence === sentence) {
        setBubble(null)
        return
      }
    } else if (settings.subtitleTap === 'persian') {
      toggleQueue(word, sentence, download.cues[cueIndex]?.start ?? currentTime)
    }
    void openAudioBubble(word, cueIndex, point, seek)
  }

  async function openAudioBubble(
    word: string,
    cueIndex: number,
    anchor?: BubbleAnchor,
    seekToCue = true,
  ): Promise<void> {
    const cue = download.cues[cueIndex]
    if (!cue) return
    if (seekToCue) {
      void player.seekTo(cue.start + 0.01).catch(() => undefined)
      if (!status.playing) player.play()
      setFollowing(true)
    }
    const sentence = cue.text
    const next = download.cues[cueIndex + 1]?.text ?? ''
    const detected = detectSeparableVerb(word, sentence, sentence, next)
    const selection = detected?.infinitive ?? word
    bubbleVersion.current += 1
    const version = bubbleVersion.current
    setBubble({
      id: version,
      word,
      sentence,
      cueIndex,
      anchor: anchor ?? null,
      persian: null,
      persianNote: null,
      lemma: null,
      formNote: null,
      source: null,
      error: null,
      loading: true,
    })
    if (!profile) {
      setBubble((current) =>
        current && current.id === version
          ? { ...current, loading: false, error: 'No profile is active.' }
          : current,
      )
      return
    }
    const model = settings.bubbleModel
    try {
      const cached = await readPersianCache(cacheKey, selection, sentence, model)
      if (bubbleVersion.current !== version) return
      if (cached) {
        patchQueuePersian(word, sentence, cached.persian, cached.persianNote, 'ready')
        setBubble((current) =>
          current && current.id === version
            ? {
                ...current,
                loading: false,
                persian: cached.persian,
                persianNote: cached.persianNote,
                lemma: cached.lemma ?? null,
                formNote: cached.formNote ?? null,
                source: cached.source,
              }
            : current,
        )
        return
      }
      beginInteractiveAi()
      try {
        const answer = await requestPersianOnly(profile.id, {
          selection,
          context: sentence,
          cue: sentence,
          model,
        })
        if (answer.persian) {
          await writePersianCache(
            cacheKey,
            selection,
            sentence,
            {
              persian: answer.persian,
              persianNote: answer.persianNote,
              lemma: answer.lemma ?? null,
              formNote: answer.formNote ?? null,
              source: 'ai',
            },
            model,
          )
        }
        patchQueuePersian(
          word,
          sentence,
          answer.persian,
          answer.persianNote,
          answer.persian ? 'ready' : 'failed',
        )
        if (bubbleVersion.current !== version) return
        setBubble((current) =>
          current && current.id === version
            ? {
                ...current,
                loading: false,
                persian: answer.persian,
                persianNote: answer.persianNote,
                lemma: answer.lemma ?? null,
                formNote: answer.formNote ?? null,
                source: answer.source ?? null,
                error: answer.error,
              }
            : current,
        )
      } finally {
        endInteractiveAi()
      }
    } catch (error) {
      patchQueuePersian(word, sentence, null, null, 'failed')
      if (bubbleVersion.current !== version) return
      setBubble((current) =>
        current && current.id === version
          ? { ...current, loading: false, error: persianErrorMessage(error) }
          : current,
      )
    }
  }

  // Background-capable audio session + lock-screen controls while mounted.
  useEffect(() => {
    void setAudioModeAsync({
      playsInSilentMode: true,
      shouldPlayInBackground: true,
      interruptionMode: 'doNotMix',
      allowsRecording: false,
    }).catch(() => undefined)
    return () => {
      flushRef.current(player.currentTime, player.duration)
      try {
        player.pause()
      } catch {
        /* already stopped */
      }
      try {
        player.clearLockScreenControls()
      } catch {
        /* already cleared */
      }
      void setAudioModeAsync({
        playsInSilentMode: true,
        shouldPlayInBackground: false,
        allowsRecording: false,
      }).catch(() => undefined)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per mount
  }, [])

  useEffect(() => {
    if (!status.isLoaded) return
    try {
      player.setActiveForLockScreen(true, {
        title: download.title,
        artist: download.channelTitle || undefined,
        artworkUrl: download.thumbnailUrl || undefined,
      })
    } catch {
      /* lock screen controls are best-effort */
    }
    if (!resumeApplied.current) {
      resumeApplied.current = true
      player.setPlaybackRate(rate)
      if (download.positionSeconds > 5) {
        void player.seekTo(download.positionSeconds).catch(() => undefined)
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- on load only
  }, [status.isLoaded])

  // Flush the listening position periodically so a killed app resumes well.
  useEffect(() => {
    if (!status.playing) return
    const timer = setInterval(() => {
      flushRef.current(player.currentTime, player.duration)
    }, 5_000)
    return () => clearInterval(timer)
  }, [status.playing, player])

  /** Hands the audio to the movable miniplayer cast at the current spot. */
  const minimizeNow = useCallback(() => {
    if (!onMinimize) return
    flushRef.current(player.currentTime, player.duration)
    onMinimize({
      kind: 'audio',
      videoId: download.videoId,
      title: download.title,
      fileUri: download.fileUri,
      download,
      startSeconds: player.currentTime,
      playing: status.playing,
      nonce: Date.now(),
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- player/status read at tap time
  }, [onMinimize, download])
  const minimizeRef = useRef(minimizeNow)
  useEffect(() => {
    minimizeRef.current = minimizeNow
  }, [minimizeNow])

  // Leaving the Watch tab mid-playback casts the audio like a video cast, so
  // it stays controllable instead of playing invisibly behind other tabs.
  // A pushed stack screen (Settings) only pauses — same rule as the player.
  const pathname = usePathname()
  const [focused, setFocused] = useState(true)
  useFocusEffect(
    useCallback(() => {
      setFocused(true)
      return () => setFocused(false)
    }, []),
  )
  const wasPlayingBeforeBlurRef = useRef(false)
  useEffect(() => {
    if (focused) wasPlayingBeforeBlurRef.current = status.playing
  }, [focused, status.playing])
  useEffect(() => {
    if (focused || !wasPlayingBeforeBlurRef.current) return
    const tabPath = NAV_ITEMS.some((item) => pathname === `/${item.id}`)
    if (tabPath) minimizeRef.current()
  }, [focused, pathname])

  function togglePlay(): void {
    if (status.playing) {
      player.pause()
      flushRef.current(player.currentTime, player.duration)
      return
    }
    if (ended) void player.seekTo(0).catch(() => undefined)
    setFollowing(true)
    player.play()
  }

  // Scrubbing drives the thumb from the drag value, not the (lagging)
  // native status: while dragging, status.currentTime still reports the
  // pre-seek spot and would fight the thumb back on every tick. The local
  // value clears itself shortly after the last change, once the player
  // has converged on the seek target.
  const [scrubValue, setScrubValue] = useState<number | null>(null)
  const scrubTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const scrubTokenRef = useRef(0)
  useEffect(
    () => () => {
      if (scrubTimerRef.current) clearTimeout(scrubTimerRef.current)
    },
    [],
  )

  function audioScrub(value: number): void {
    setScrubValue(value)
    void player.seekTo(value).catch(() => undefined)
    scrubTokenRef.current += 1
    const token = scrubTokenRef.current
    if (scrubTimerRef.current) clearTimeout(scrubTimerRef.current)
    scrubTimerRef.current = setTimeout(() => {
      if (scrubTokenRef.current === token) setScrubValue(null)
    }, 1200)
  }

  function seekBy(delta: number): void {
    const next = Math.min(Math.max(0, currentTime + delta), duration || currentTime + delta)
    void player.seekTo(next).catch(() => undefined)
  }

  function cycleRate(): void {
    const next = (rateIndex + 1) % RATES.length
    setRateIndex(next)
    player.setPlaybackRate(RATES[next]!)
  }

  // Preview card: the active line plus the following ones, counted by the
  // same subtitle-lines setting the video player uses (1 = active line only).
  const previewStart = activeCue >= 0 ? activeCue : 0
  const previewLineCount = Math.max(1, settings.subtitleLines)
  const previewCues = download.cues.slice(previewStart, previewStart + previewLineCount)
  const subtitleLineHeight = Math.round(subtitleSize * 1.375)
  // Give the card a stable floor for the configured number of lines so cue
  // changes do not make the queue and transcript below it jump around while
  // the reader is listening.
  const previewMinHeight = previewLineCount * subtitleLineHeight + (previewLineCount - 1) * 6 + 32
  const seekStep = settings.playerSeekSeconds

  // The queue card matches the video player's panel exactly.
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

  const queuePanel =
    queue.length > 0 ? (
      <View style={panelCardStyle}>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
          }}
        >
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
                void saveVideoQueue(cacheKey, [])
                setQueueNotice(null)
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
                        onPress={() => void openQueueWordSheet(item)}
                      />
                      <IconButton
                        size={36}
                        accessibilityLabel={`Remove ${unit} from the queue`}
                        icon={<X size={18} color={theme.colors.textMuted} />}
                        onPress={() => {
                          const next = queue.filter((row) => row.id !== item.id)
                          setQueue(next)
                          void saveVideoQueue(cacheKey, next)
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

  return (
    <Page background>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Back to audio downloads"
        onPress={onBack}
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
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Button
          title="Settings"
          variant="ghost"
          small
          icon={<SlidersHorizontal size={15} weight="bold" />}
          onPress={() => setOptionsOpen(true)}
        />
        {onMinimize ? (
        <Button
          title="Miniplayer"
          small
          variant="outline"
          icon={<PictureInPicture size={15} weight="bold" />}
          onPress={minimizeNow}
        />
        ) : null}
      </View>
      </View>

      <View style={{ gap: 16, marginTop: 8 }}>
        {download.thumbnailUrl ? (
          <Image
            source={{ uri: download.thumbnailUrl }}
            style={[
              styles.artwork,
              { borderRadius: theme.radius.card, borderColor: theme.colors.border },
            ]}
            contentFit="cover" transition={120}
          />
        ) : (
          <View
            style={[
              styles.artwork,
              styles.artworkFallback,
              {
                borderRadius: theme.radius.card,
                borderColor: theme.colors.border,
                backgroundColor: theme.colors.surface2,
              },
            ]}
          >
            <MusicNote size={44} weight="fill" color={theme.colors.textMuted} />
          </View>
        )}

        <View style={{ gap: 3 }}>
          <AppText size="xl" weight="700" leading={1.3}>
            {download.title}
          </AppText>
          <AppText size="sm" muted numberOfLines={1}>
            {download.channelTitle || 'Audio download'}
            {download.durationSeconds
              ? ` · ${formatSeconds(download.durationSeconds)}`
              : ''}
          </AppText>
        </View>

        {/* Transport comes before the subtitle card so a changing cue can
            never push the seek bar or the buttons around while listening. */}
        <View style={{ gap: 4 }}>
          <Slider
            label="Seek"
            value={scrubValue ?? currentTime}
            min={0}
            max={duration}
            step={0.1}
            onChange={audioScrub}
          />
          <View style={styles.timeRow}>
            <AppText size="xs" muted style={{ fontVariant: ['tabular-nums'] }}>
              {formatSeconds(scrubValue ?? currentTime)}
            </AppText>
            <AppText size="xs" muted style={{ fontVariant: ['tabular-nums'] }}>
              {formatSeconds(duration)}
            </AppText>
          </View>
        </View>

        <View style={styles.transport}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Back ${seekStep} seconds`}
            onPress={() => seekBy(-seekStep)}
            style={({ pressed }) => [
              styles.skipButton,
              {
                borderColor: theme.colors.border,
                backgroundColor: theme.colors.surface,
                opacity: pressed ? 0.65 : 1,
              },
            ]}
          >
            <ArrowCounterClockwise size={19} weight="bold" color={theme.colors.text} />
            <AppText size="xs" weight="700" muted style={{ fontVariant: ['tabular-nums'] }}>
              {`${seekStep}s`}
            </AppText>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={status.playing ? 'Pause' : ended ? 'Play again' : 'Play'}
            onPress={togglePlay}
            style={({ pressed }) => [
              styles.playButton,
              {
                backgroundColor: theme.colors.accent,
                opacity: pressed ? 0.85 : 1,
                shadowColor: theme.colors.accent,
              },
            ]}
          >
            {status.playing ? (
              <Pause size={28} weight="fill" color={theme.colors.onAccent} />
            ) : (
              <Play size={28} weight="fill" color={theme.colors.onAccent} />
            )}
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Forward ${seekStep} seconds`}
            onPress={() => seekBy(seekStep)}
            style={({ pressed }) => [
              styles.skipButton,
              {
                borderColor: theme.colors.border,
                backgroundColor: theme.colors.surface,
                opacity: pressed ? 0.65 : 1,
              },
            ]}
          >
            <AppText size="xs" weight="700" muted style={{ fontVariant: ['tabular-nums'] }}>
              {`${seekStep}s`}
            </AppText>
            <ArrowClockwise size={19} weight="bold" color={theme.colors.text} />
          </Pressable>
        </View>

        {/* Speed sits on its own line so the play button stays dead centre
            between two equal skip pills at every font size and setting. */}
        <View style={{ alignItems: 'center' }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Playback speed ${rate}x`}
            onPress={cycleRate}
            style={({ pressed }) => [
              styles.rateButton,
              {
                borderColor: theme.colors.border,
                backgroundColor: theme.colors.surface,
                opacity: pressed ? 0.7 : 1,
              },
            ]}
          >
            <AppText size="sm" weight="700" style={{ fontVariant: ['tabular-nums'] }}>
              {`${rate}× speed`}
            </AppText>
          </Pressable>
        </View>

        <View
          style={[
            styles.subtitleCard,
            {
              minHeight: previewMinHeight,
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
              borderRadius: theme.radius.card,
            },
          ]}
        >
          {download.cues.length === 0 ? (
            <AppText size="sm" muted center>
              No subtitles were saved with this audio.
            </AppText>
          ) : (
            <>
              {previewCues.map((cue, index) => {
                const isActive = activeCue >= 0 && index === 0
                return (
                  <SubtitleText
                    key={`${cue.start}-${previewStart + index}`}
                    text={cue.text}
                    queued={queuedFor(cue.text)}
                    fontSize={subtitleSize}
                    content
                    weight={isActive ? '700' : '500'}
                    color={isActive ? theme.colors.text : theme.colors.textMuted}
                    center
                    lineHeight={subtitleLineHeight}
                    // Hand the tap's page point to the bubble: without it the
                    // popover falls back to the centre of the screen, far from
                    // the word the reader actually touched.
                    onTap={(word, point) =>
                      tapAudioWord(word, cue.text, previewStart + index, point, false)
                    }
                  />
                )
              })}
            </>
          )}
        </View>

        {queueNotice ? (
          <View style={{ flexDirection: 'row', gap: 7, alignItems: 'flex-start' }}>
            <CheckCircle size={17} color={theme.colors.success} style={{ marginTop: 2 }} />
            <AppText size="sm" muted style={{ flex: 1 }}>
              {queueNotice}
            </AppText>
            <IconButton
              accessibilityLabel="Dismiss notice"
              icon={<X size={14} color={theme.colors.textMuted} />}
              onPress={() => setQueueNotice(null)}
            />
          </View>
        ) : null}

        {queuePanel}

        {status.isBuffering ? (
          <AppText size="xs" muted center>
            Loading audio…
          </AppText>
        ) : null}

        {download.cues.length > 0 ? (
          <View style={{ gap: 8 }}>
            <View
              style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}
            >
              <AppText size="xs" weight="700" muted style={{ letterSpacing: 0.9 }}>
                TRANSCRIPT — TAP A LINE TO JUMP THERE
              </AppText>
              <Button
                title={showTranscript ? 'Hide' : 'Show'}
                variant="ghost"
                small
                onPress={toggleTranscript}
              />
            </View>
            {showTranscript ? (
              <>
            {!following ? (
              <Button
                title="Jump to current line"
                small
                variant="ghost"
                onPress={() => setFollowing(true)}
              />
            ) : null}
            <View
              style={[
                styles.transcript,
                {
                  backgroundColor: theme.colors.surface,
                  borderColor: theme.colors.border,
                  borderRadius: theme.radius.card,
                },
              ]}
            >
              {/* Virtualized: a long audio mounts only the rows near the
                  viewport instead of 1,000+ pressables in the page scroll. */}
              <FlatList
                ref={listRef}
                data={download.cues}
                keyExtractor={(cue, index) => `${cue.start}-${index}`}
                extraData={activeCue}
                nestedScrollEnabled
                style={{ maxHeight: 380 }}
                initialNumToRender={14}
                maxToRenderPerBatch={14}
                windowSize={7}
                showsVerticalScrollIndicator={false}
                onScrollBeginDrag={() => setFollowing(false)}
                onViewableItemsChanged={onViewableItemsChanged}
                viewabilityConfig={VIEWABILITY_CONFIG}
                onScrollToIndexFailed={(info) => {
                  scrollFailRef.current += 1
                  if (scrollFailRef.current > 2) return
                  listRef.current?.scrollToOffset({
                    offset: info.averageItemLength * info.index,
                    animated: false,
                  })
                  const target = info.index
                  setTimeout(() => {
                    listRef.current?.scrollToIndex({
                      index: target,
                      animated: true,
                      viewPosition: 0.35,
                    })
                  }, 250)
                }}
                renderItem={({ item: cue, index }) => {
                  const active = index === activeCue
                  return (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={cue.text}
                      onPress={() => {
                        setFollowing(true)
                        void player.seekTo(cue.start + 0.01).catch(() => undefined)
                        if (!status.playing) player.play()
                      }}
                      style={({ pressed }) => ({
                        flexDirection: 'row',
                        gap: 12,
                        paddingVertical: 8,
                        paddingHorizontal: 12,
                        borderRadius: 10,
                        backgroundColor: active
                          ? rgba(theme.colors.accent, 0.14)
                          : 'transparent',
                        opacity: pressed ? 0.75 : 1,
                      })}
                    >
                      <AppText
                        size="xs"
                        weight="700"
                        muted
                        style={{ fontVariant: ['tabular-nums'], paddingTop: 3, minWidth: 44 }}
                      >
                        {formatSeconds(cue.start)}
                      </AppText>
                      <SubtitleText
                        text={cue.text}
                        queued={queuedFor(cue.text)}
                        size="base"
                        content
                        weight={active ? '700' : '400'}
                        color={active ? theme.colors.text : undefined}
                        style={{ flex: 1 }}
                        onTap={(word, point) => tapAudioWord(word, cue.text, index, point, true)}
                      />
                    </Pressable>
                  )
                }}
              />
            </View>
              </>
            ) : null}
          </View>
        ) : null}

        {/* The top Back scrolls away above a long transcript; repeat it here. */}
        <Button title="Back to audio downloads" variant="outline" full onPress={onBack} />
      </View>

      <Sheet visible={optionsOpen} onClose={() => setOptionsOpen(false)} title="Audio settings">
        <View style={{ gap: 12 }}>
          <Select
            label="Subtitle lines"
            value={String(settings.subtitleLines)}
            options={[1, 2, 3, 4, 5].map((n) => ({
              value: String(n),
              label: n === 1 ? '1 line' : `${n} lines`,
            }))}
            onChange={(value) =>
              updateSettings({
                subtitleLines: Number(value) as typeof settings.subtitleLines,
              })
            }
          />
          <View>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <AppText size="xs" weight="700" muted style={{ letterSpacing: 0.9 }}>
                Subtitle size
              </AppText>
              <AppText size="xs" weight="600" muted style={{ fontVariant: ['tabular-nums'] }}>
                {`${subtitleSize}px`}
              </AppText>
            </View>
            <View style={{ marginTop: 8 }}>
              <Slider
                label="Subtitle size"
                value={subtitleSize}
                min={16}
                max={34}
                onChange={changeSubtitleSize}
              />
            </View>
          </View>
          <Select
            label="Rewind / forward step"
            value={String(settings.playerSeekSeconds)}
            options={PLAYER_SEEK_OPTIONS.map((value) => ({
              value: String(value),
              label: `${value} seconds`,
            }))}
            onChange={(value) =>
              updateSettings({ playerSeekSeconds: Number(value) as PlayerSeekSeconds })
            }
          />
          <Select
            label="Word tap"
            value={settings.subtitleTap}
            options={[
              { value: 'persian', label: 'Persian + queue' },
              { value: 'persian_only', label: 'Persian only' },
              { value: 'queue', label: 'Queue only' },
            ]}
            onChange={(value) =>
              updateSettings({ subtitleTap: value as typeof settings.subtitleTap })
            }
          />
          <Toggle
            label="Show Persian text"
            checked={settings.showPersian}
            onChange={(showPersian) => updateSettings({ showPersian })}
          />
        </View>
      </Sheet>

      {bubble ? (
        <SubtitleBubble
          visible
          bubbleId={bubble.id}
          anchor={bubble.anchor}
          word={bubble.word}
          persian={bubble.persian}
          persianNote={bubble.persianNote}
          lemma={bubble.lemma}
          formNote={bubble.formNote}
          source={bubble.source}
          loading={bubble.loading}
          error={bubble.error}
          queued={false}
          showQueueStatus={false}
          resolving={false}
          onClose={() => setBubble(null)}
          onRetry={() =>
            void openAudioBubble(bubble.word, bubble.cueIndex, bubble.anchor ?? undefined)
          }
          onSave={() => setAiSeed({ word: bubble.word, sentence: bubble.sentence })}
        />
      ) : null}

      <AiWordSheet
        visible={aiSeed !== null}
        onClose={() => setAiSeed(null)}
        mode="save"
        initial={aiSeed?.word ?? ''}
        contexts={aiSeed ? [aiSeed.sentence] : []}
        onSaved={() => {
          setAiSeed(null)
          setBubble(null)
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
          setQueueNotice(`${count} word${count === 1 ? '' : 's'} saved to your library.`)
          if (wordSheet?.itemId) {
            const next = queueRef.current.filter((item) => item.id !== wordSheet.itemId)
            setQueue(next)
            void saveVideoQueue(cacheKey, next)
          }
        }}
      />
    </Page>
  )
}

const styles = StyleSheet.create({
  artwork: { width: '100%', aspectRatio: 16 / 9, borderWidth: 1 },
  artworkFallback: { alignItems: 'center', justifyContent: 'center' },
  subtitleCard: {
    borderWidth: 1,
    paddingHorizontal: 18,
    paddingVertical: 16,
    gap: 6,
    alignItems: 'center',
  },
  timeRow: { flexDirection: 'row', justifyContent: 'space-between' },
  transport: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  skipButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    height: 44,
    minWidth: 78,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1,
  },
  playButton: {
    width: 68,
    height: 68,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    shadowOpacity: 0.35,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 5,
  },
  rateButton: {
    minWidth: 96,
    height: 36,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  transcript: { borderWidth: 1, padding: 8, gap: 2 },
})

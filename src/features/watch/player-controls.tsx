import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  PanResponder,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
} from 'react-native'
import Animated, {
  Easing,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated'
import { LinearGradient } from 'expo-linear-gradient'
import {
  ArrowClockwise,
  ArrowCounterClockwise,
  ArrowsInSimple,
  ArrowsOutCardinal,
  ArrowsOutSimple,
  CheckCircle,
  Clock,
  CloudArrowDown,
  CornersIn,
  CornersOut,
  DownloadSimple,
  EyeSlash,
  Pause,
  Play,
  SlidersHorizontal,
  WarningCircle,
} from 'phosphor-react-native'
import { useApp } from '@/state/app-provider'
import { playerThemeColors, rgba, type PlayerThemeColors } from '@/theme/tokens'
import { AppText } from '@/components/ui/text'
import { formatSeconds } from './helpers'

/**
 * Fallback height of the inline control deck below the picture, before it has
 * measured itself. The deck mirrors the web player's bar: a 44px play button,
 * a full-width seek row on phones and a 40px action row.
 */
export const INLINE_DECK_HEIGHT = 152

/** Visual download state, derived by the player from the manager store. */
export type ChromeDownloadState = 'idle' | 'busy' | 'saved' | 'error' | 'queued' | 'paused'

interface StageChromeProps {
  playing: boolean
  position: number
  /**
   * Live playback clock in seconds, updated on the UI thread by the player
   * screen. The seek bar animates from this shared value instead of
   * re-rendering React at the native time-update rate.
   */
  clock: SharedValue<number>
  duration: number
  /** Fullscreen local video is scaled to cover (crop) instead of fit. */
  fitCover?: boolean
  /** Offer the Fit/Fill toggle (fullscreen, local file). */
  canToggleFit?: boolean
  onToggleFit?: () => void
  seekSeconds: number
  visible: boolean
  fullscreen: boolean
  /** A real video (or offline copy) is loaded, so seek/play make sense. */
  canSeek: boolean
  /** A local file failed to load: do not offer a misleading play button. */
  playbackFailed?: boolean
  downloadState: ChromeDownloadState
  downloadProgress: number
  /** The source can be downloaded, so the deck offers the action. */
  canDownload?: boolean
  /** Overlay subtitles can be moved while the picture is visible. */
  canMoveSubtitles?: boolean
  moveSubtitles?: boolean
  /** Safe-area insets, used only when this chrome fills the screen. */
  insetTop?: number
  insetBottom?: number
  insetLeft?: number
  insetRight?: number
  onTogglePlayback: () => void
  onSeekTo: (seconds: number) => void
  onSeekBy: (seconds: number) => void
  onToggleFullscreen: () => void
  onOpenOptions: () => void
  onDownload: () => void
  onToggleMoveSubtitles: () => void
  /** Bring the deck back after the Hide button dismissed it. */
  onShowControls: () => void
  /** Dismiss the deck without pausing, like the web player's Hide bar. */
  onHideControls: () => void
  /** Reports the deck's painted height so subtitles can stay above it. */
  onHeightChange?: (height: number) => void
}

function clamp(value: number, min = 0, max = 1): number {
  return Math.min(max, Math.max(min, value))
}

/**
 * Web .player-seek: slim track, solid thumb with an accent halo.
 *
 * The fill and thumb are driven by shared values (the live playback clock, or
 * the scrub position while dragging) and animated with transforms on the UI
 * thread. The previous version set React state on every time tick and every
 * pan move, re-rendering the whole player screen and laying out a percentage
 * width each frame — the visible progress-bar lag.
 */
function SeekBar({
  position,
  duration,
  clock,
  onSeekTo,
  onScrub,
  pc,
}: {
  position: number
  duration: number
  clock: SharedValue<number>
  onSeekTo: (seconds: number) => void
  /** Reports the scrub target while dragging so the time label can follow
   *  the thumb instead of freezing on the pre-drag position (null = ended). */
  onScrub?: (seconds: number | null) => void
  pc: PlayerThemeColors
}) {
  const widthSV = useSharedValue(0)
  const scrubbing = useSharedValue(0)
  const scrubPos = useSharedValue(0)
  const widthRef = useRef(0)
  const durationRef = useRef(duration)
  const onSeekRef = useRef(onSeekTo)
  const onScrubRef = useRef(onScrub)
  const scrubSentRef = useRef({ value: -1, at: 0 })

  useEffect(() => {
    durationRef.current = duration
    onSeekRef.current = onSeekTo
    onScrubRef.current = onScrub
  })

  // Throttled scrub reporting: the label re-renders the deck, so only send
  // on a meaningful step or ~90ms elapsed, not on every pan move.
  const reportScrub = useCallback((seconds: number) => {
    const last = scrubSentRef.current
    const now = Date.now()
    if (Math.abs(seconds - last.value) < 0.25 && now - last.at < 90) return
    scrubSentRef.current = { value: seconds, at: now }
    onScrubRef.current?.(seconds)
  }, [])

  /* eslint-disable react-hooks/immutability -- shared values are mutable by design; the responder writes them on the UI thread */
  const responder = useMemo(
    () =>
      // eslint-disable-next-line react-hooks/refs -- handlers read refs at event time
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (event) => {
          if (widthRef.current <= 0 || durationRef.current <= 0) return
          scrubbing.value = 1
          scrubPos.value =
            clamp(event.nativeEvent.locationX / widthRef.current) * durationRef.current
          reportScrub(scrubPos.value)
        },
        onPanResponderMove: (event) => {
          if (widthRef.current <= 0 || durationRef.current <= 0) return
          scrubbing.value = 1
          scrubPos.value =
            clamp(event.nativeEvent.locationX / widthRef.current) * durationRef.current
          reportScrub(scrubPos.value)
        },
        onPanResponderRelease: (event) => {
          if (widthRef.current > 0 && durationRef.current > 0) {
            const ratio = clamp(event.nativeEvent.locationX / widthRef.current)
            onSeekRef.current(ratio * durationRef.current)
          }
          scrubbing.value = 0
          onScrubRef.current?.(null)
        },
        onPanResponderTerminate: () => {
          scrubbing.value = 0
          onScrubRef.current?.(null)
        },
      }),
    [scrubbing, scrubPos, reportScrub],
  )
  /* eslint-enable react-hooks/immutability */

  // The mapper runs on the UI runtime: it must not call plain JS functions
  // (clamp above) — worklets cannot synchronously call back into JS, and
  // doing so crashes the process. Inline the clamping arithmetic instead.
  const ratio = useDerivedValue(() => {
    const shown = scrubbing.value === 1 ? scrubPos.value : clock.value
    if (duration <= 0) return 0
    const value = shown / duration
    return value < 0 ? 0 : value > 1 ? 1 : value
  }, [duration, clock, scrubbing, scrubPos])

  const fillStyle = useAnimatedStyle(() => ({
    transform: [{ scaleX: Math.max(0, Math.min(1, ratio.value)) }],
  }))
  const thumbStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: ratio.value * widthSV.value - 7 },
      { scale: scrubbing.value === 1 ? 1.3 : 1 },
    ],
  }))
  const haloStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: ratio.value * widthSV.value - 11 },
      { scale: scrubbing.value === 1 ? 1.3 : 1 },
    ],
    opacity: scrubbing.value === 1 ? 1 : 0.75,
  }))

  return (
    <View
      {...responder.panHandlers}
      accessibilityRole="adjustable"
      accessibilityLabel="Seek video"
      accessibilityValue={{
        min: 0,
        max: Math.round(duration),
        now: Math.round(position),
      }}
      onLayout={(event) => {
        const next = event.nativeEvent.layout.width
        widthRef.current = next
        widthSV.value = next
      }}
      style={[styles.seekHit, duration <= 0 && { opacity: 0.4 }]}
    >
      <View style={[styles.seekTrack, { backgroundColor: rgba(pc.text, 0.16) }]}>
        <Animated.View
          style={[
            styles.seekFill,
            { backgroundColor: pc.accent, transformOrigin: 'left center' },
            fillStyle,
          ]}
        />
      </View>
      <Animated.View
        pointerEvents="none"
        style={[styles.seekHalo, { backgroundColor: rgba(pc.accent, 0.22) }, haloStyle]}
      />
      <Animated.View
        pointerEvents="none"
        style={[styles.seekThumb, { backgroundColor: pc.text }, thumbStyle]}
      />
    </View>
  )
}

/** Round transport/action button in the deck, matching the web bar's pills. */
function DeckButton({
  icon,
  label,
  text,
  onPress,
  active = false,
  accent = false,
  size = 40,
  showLabel = false,
  pc,
}: {
  icon: ReactNode
  label: string
  text?: string
  onPress?: () => void
  active?: boolean
  accent?: boolean
  size?: number
  showLabel?: boolean
  pc: PlayerThemeColors
}) {
  const foreground = accent
    ? pc.onAccent
    : active
      ? pc.accentStrong
      : pc.textMuted
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      hitSlop={4}
      style={({ pressed }) => [
        styles.deckButton,
        {
          minWidth: size,
          height: size,
          paddingHorizontal: showLabel ? 12 : 0,
          borderRadius: 999,
          borderWidth: accent ? 0 : 1,
          borderColor: active ? rgba(pc.accent, 0.45) : pc.border,
          backgroundColor: accent ? pc.accent : active ? pc.accentSoft : pc.surface2,
          opacity: pressed ? 0.75 : 1,
        },
      ]}
    >
      {icon}
      {showLabel && text ? (
        <AppText size="xs" weight="600" color={foreground} numberOfLines={1}>
          {text}
        </AppText>
      ) : null}
    </Pressable>
  )
}

/** The control deck itself: transport, seek rail and the action cluster. */
function ControlDeck({
  playing,
  position,
  clock,
  duration,
  seekSeconds,
  fullscreen,
  canSeek,
  playbackFailed,
  downloadState,
  downloadProgress,
  canDownload,
  canMoveSubtitles,
  moveSubtitles,
  fitCover = false,
  canToggleFit = false,
  onToggleFit,
  insetBottom,
  insetLeft,
  insetRight,
  onTogglePlayback,
  onSeekTo,
  onSeekBy,
  onToggleFullscreen,
  onOpenOptions,
  onDownload,
  onToggleMoveSubtitles,
  onHideControls,
  onHeightChange,
}: StageChromeProps) {
  const { theme, settings } = useApp()
  const viewport = useWindowDimensions()
  const basePc = playerThemeColors(settings, theme)
  // Fullscreen the deck floats over the picture on a dark scrim, so it reads
  // the same whatever player theme the inline deck uses.
  const pc: PlayerThemeColors = fullscreen
    ? {
        ...basePc,
        surface: 'rgba(10,12,18,0.92)',
        surface2: 'rgba(255,255,255,0.10)',
        border: 'rgba(255,255,255,0.16)',
        text: '#ffffff',
        textMuted: 'rgba(255,255,255,0.74)',
        accentSoft: rgba(basePc.accent, 0.28),
      }
    : basePc
  const percent = Math.round(downloadProgress * 100)
  // While scrubbing, the current-time label shows the thumb's target (the
  // React `position` only updates once the seek lands, which read as lag).
  const [scrubTime, setScrubTime] = useState<number | null>(null)
  const showLabels = viewport.width >= 640
  const wide = viewport.width >= 640
  const disabledSeek = !canSeek || playbackFailed
  const atStart = position <= 0.25
  const atEnd = duration > 0 && position >= duration - 0.25

  function reportHeight(event: LayoutChangeEvent): void {
    const height = Math.round(event.nativeEvent.layout.height)
    if (height > 0) onHeightChange?.(height)
  }

  const downloadIcon =
    downloadState === 'busy' ? (
      <AppText size="xs" weight="700" color={pc.text}>
        {percent > 0 ? `${percent}%` : '…'}
      </AppText>
    ) : downloadState === 'saved' ? (
      <CheckCircle size={18} weight="fill" color={pc.accentStrong} />
    ) : downloadState === 'error' ? (
      <WarningCircle size={18} weight="fill" color={theme.colors.warningStrong} />
    ) : downloadState === 'paused' ? (
      <Pause size={18} weight="fill" color={pc.accentStrong} />
    ) : downloadState === 'queued' ? (
      <Clock size={17} weight="bold" color={pc.textMuted} />
    ) : (
      <DownloadSimple size={17} weight="bold" color={pc.textMuted} />
    )

  const seekRow = (
    <View style={[styles.seekRow, wide ? styles.seekRowWide : styles.seekRowFull]}>
      <AppText
        size="xs"
        weight="600"
        color={rgba(pc.text, 0.8)}
        style={[styles.time, styles.timeCurrent]}
        numberOfLines={1}
      >
        {formatSeconds(scrubTime ?? position)}
      </AppText>
      <SeekBar
        position={position}
        duration={duration}
        clock={clock}
        onSeekTo={onSeekTo}
        onScrub={setScrubTime}
        pc={pc}
      />
      <AppText
        size="xs"
        weight="500"
        color={pc.textMuted}
        style={[styles.time, styles.timeDuration]}
        numberOfLines={1}
      >
        {duration > 0 ? formatSeconds(duration) : '--:--'}
      </AppText>
    </View>
  )

  return (
    <View
      onLayout={reportHeight}
      style={[
        styles.deck,
        fullscreen ? styles.deckFullscreen : null,
        {
          borderTopColor: pc.border,
          paddingTop: fullscreen ? 10 : wide ? 14 : 12,
          paddingBottom: fullscreen ? (insetBottom ?? 0) + 12 : wide ? 14 : 12,
          paddingLeft: (fullscreen ? (insetLeft ?? 0) : 0) + (wide ? 12 : 8),
          paddingRight: (fullscreen ? (insetRight ?? 0) : 0) + (wide ? 16 : 12),
        },
      ]}
    >
      <LinearGradient
        pointerEvents="none"
        colors={
          fullscreen
            ? ['rgba(3,4,8,0)', 'rgba(3,4,8,0.62)', 'rgba(3,4,8,0.9)']
            : [pc.surface, pc.surface2]
        }
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 1 }}
        style={fullscreen ? styles.fsScrim : StyleSheet.absoluteFill}
      />
      <View style={styles.transportRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={playing ? 'Pause video' : 'Play video'}
          disabled={disabledSeek}
          onPress={onTogglePlayback}
          style={({ pressed }) => [
            styles.playButton,
            {
              backgroundColor: pc.accent,
              shadowColor: pc.accent,
              opacity: disabledSeek ? 0.4 : pressed ? 0.85 : 1,
            },
          ]}
        >
          {playing ? (
            <Pause size={17} weight="fill" color={pc.onAccent} />
          ) : (
            <Play size={17} weight="fill" color={pc.onAccent} />
          )}
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Rewind ${seekSeconds} seconds`}
          disabled={disabledSeek || atStart}
          onPress={() => onSeekBy(-seekSeconds)}
          hitSlop={4}
          style={({ pressed }) => [
            styles.transportButton,
            { opacity: disabledSeek || atStart ? 0.35 : pressed ? 0.6 : 1 },
          ]}
        >
          <ArrowCounterClockwise size={18} weight="bold" color={pc.textMuted} />
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Forward ${seekSeconds} seconds`}
          disabled={disabledSeek || atEnd}
          onPress={() => onSeekBy(seekSeconds)}
          hitSlop={4}
          style={({ pressed }) => [
            styles.transportButton,
            { opacity: disabledSeek || atEnd ? 0.35 : pressed ? 0.6 : 1 },
          ]}
        >
          <ArrowClockwise size={18} weight="bold" color={pc.textMuted} />
        </Pressable>

        {wide ? seekRow : null}
      </View>

      {!wide ? seekRow : null}

      <View style={[styles.actionRow, { marginTop: 8 }]}>
        {canMoveSubtitles ? (
          <DeckButton
            pc={pc}
            icon={
              <ArrowsOutCardinal
                size={16}
                weight="bold"
                color={moveSubtitles ? pc.accentStrong : pc.textMuted}
              />
            }
            label={moveSubtitles ? 'Finish moving subtitles' : 'Move subtitles'}
            text="Move"
            active={moveSubtitles}
            size={40}
            showLabel={showLabels}
            onPress={onToggleMoveSubtitles}
          />
        ) : null}
        <View style={styles.actionSpacer} />
        <DeckButton
          pc={pc}
          icon={<SlidersHorizontal size={16} weight="bold" color={pc.textMuted} />}
          label="Settings"
          text="Settings"
          size={40}
          showLabel={showLabels}
          onPress={onOpenOptions}
        />
        {canDownload ? (
          <DeckButton
            pc={pc}
            icon={downloadIcon}
            label={
              downloadState === 'saved'
                ? 'Downloaded for offline'
                : downloadState === 'busy'
                  ? `Downloading ${percent}%`
                  : downloadState === 'paused'
                    ? 'Download paused — tap to resume'
                    : downloadState === 'queued'
                      ? 'In the download queue — tap to pause'
                      : 'Download for offline'
            }
            text="Download"
            active={downloadState === 'saved'}
            size={40}
            showLabel={showLabels}
            onPress={onDownload}
          />
        ) : null}
        {fullscreen && canToggleFit ? (
          <DeckButton
            pc={pc}
            icon={
              fitCover ? (
                <CornersIn size={16} weight="bold" color={fitCover ? pc.accentStrong : pc.textMuted} />
              ) : (
                <CornersOut size={16} weight="bold" color={pc.textMuted} />
              )
            }
            label={fitCover ? 'Fit whole video in screen' : 'Fill the whole screen'}
            text={fitCover ? 'Fit' : 'Fill'}
            active={fitCover}
            size={40}
            showLabel={showLabels}
            onPress={onToggleFit}
          />
        ) : null}
        {fullscreen ? (
          <DeckButton
            pc={pc}
            icon={<EyeSlash size={16} weight="bold" color={pc.textMuted} />}
            label="Hide player bar"
            text="Hide bar"
            size={40}
            showLabel={showLabels}
            onPress={onHideControls}
          />
        ) : null}
        <DeckButton
          pc={pc}
          icon={
            fullscreen ? (
              <ArrowsInSimple size={16} weight="bold" color={pc.onAccent} />
            ) : (
              <ArrowsOutSimple size={16} weight="bold" color={pc.onAccent} />
            )
          }
          label={fullscreen ? 'Exit fullscreen' : 'Fullscreen'}
          text={fullscreen ? 'Exit' : 'Fullscreen'}
          accent
          size={40}
          showLabel={showLabels}
          onPress={onToggleFullscreen}
        />
      </View>
    </View>
  )
}

/**
 * Controls for the picture. Inline, the deck sits directly under the picture
 * inside the player card. Fullscreen uses the web column layout: the picture
 * flexes above a shrink-0 deck, and Hide bar swaps the deck for a compact
 * floating Controls pill in the top-right corner (download progress stays
 * top-left while the bar is hidden).
 */
export function PlayerStageChrome(props: StageChromeProps) {
  const { theme, settings } = useApp()
  const {
    fullscreen,
    visible,
    moveSubtitles,
    downloadState,
    downloadProgress,
    insetTop,
    insetLeft,
    insetRight,
  } = props
  const pc = playerThemeColors(settings, theme)
  const safeTop = fullscreen ? (insetTop ?? 0) : 0
  const safeLeft = fullscreen ? (insetLeft ?? 0) : 0
  const safeRight = fullscreen ? (insetRight ?? 0) : 0
  const visibility = useSharedValue(visible ? 1 : 0)
  const percent = Math.round(downloadProgress * 100)
  const reduce = theme.motion === 'reduced'

  useEffect(() => {
    const next = visible ? 1 : 0
    visibility.value = reduce
      ? next
      : withTiming(next, {
          duration: visible ? 180 : 220,
          easing: Easing.bezier(0.22, 1, 0.36, 1),
        })
  }, [visible, visibility, reduce])

  const deckStyle = useAnimatedStyle(() => ({
    opacity: visibility.value,
    transform: [{ translateY: (1 - visibility.value) * 26 }],
  }))

  if (!fullscreen) {
    return (
      <Animated.View pointerEvents={visible ? 'box-none' : 'none'} style={deckStyle}>
        <ControlDeck {...props} />
      </Animated.View>
    )
  }

  return (
    <>
      {visible ? (
        <Animated.View pointerEvents="box-none" style={[styles.fsDeck, deckStyle]}>
          <ControlDeck {...props} />
        </Animated.View>
      ) : moveSubtitles ? (
        // Moving subtitles hides the deck entirely — no Controls pill to
        // bring it back over the caption being positioned. Ending the move
        // session restores the deck (visible flips back in player-view).
        null
      ) : (
        <View
          style={[
            styles.hiddenBar,
            {
              top: Math.max(12, safeTop + 12),
              right: safeRight + 12,
              backgroundColor: rgba(pc.surface, 0.9),
              borderColor: pc.border,
            },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Show player bar"
            onPress={props.onShowControls}
            style={({ pressed }) => [styles.hiddenButton, { opacity: pressed ? 0.65 : 1 }]}
          >
            <SlidersHorizontal size={14} weight="bold" color={pc.textMuted} />
            <AppText size="xs" weight="600" color={pc.textMuted}>
              Controls
            </AppText>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Exit fullscreen"
            onPress={props.onToggleFullscreen}
            style={({ pressed }) => [
              styles.hiddenExit,
              { backgroundColor: pc.accent, opacity: pressed ? 0.7 : 1 },
            ]}
          >
            <ArrowsInSimple size={15} weight="bold" color={pc.onAccent} />
          </Pressable>
        </View>
      )}
      {!visible && (downloadState === 'busy' || downloadState === 'paused' || downloadState === 'queued') ? (
        <View
          pointerEvents="none"
          style={[
            styles.hiddenProgress,
            {
              top: Math.max(12, safeTop + 12),
              left: safeLeft + 12,
              backgroundColor: rgba(pc.surface, 0.92),
              borderColor: pc.border,
            },
          ]}
        >
          {downloadState === 'paused' ? (
            <Pause size={15} weight="fill" color={pc.textMuted} />
          ) : (
            <CloudArrowDown size={15} weight="bold" color={pc.textMuted} />
          )}
          <AppText size="xs" weight="700" color={pc.text}>
            {downloadState === 'paused'
              ? 'Paused'
              : downloadState === 'queued'
                ? 'Queued'
                : percent > 0
                  ? `${percent}%`
                  : 'Saving…'}
          </AppText>
        </View>
      ) : null}
    </>
  )
}

const styles = StyleSheet.create({
  deck: {
    overflow: 'hidden',
    borderTopWidth: 1,
  },
  deckFullscreen: {
    overflow: 'visible',
    borderTopWidth: 0,
  },
  fsScrim: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: -32,
    bottom: 0,
  },
  fsDeck: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 5,
  },
  transportRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  seekRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  seekRowWide: {
    flex: 1,
    minWidth: 0,
  },
  seekRowFull: {
    width: '100%',
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  actionSpacer: { flex: 1, minWidth: 0 },
  playButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    shadowOpacity: 0.28,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 3,
  },
  transportButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  time: {
    width: 36,
    fontVariant: ['tabular-nums'],
    fontSize: 11,
    lineHeight: 14,
  },
  timeCurrent: { textAlign: 'right' },
  timeDuration: { textAlign: 'left' },
  seekHit: {
    flex: 1,
    height: 28,
    justifyContent: 'center',
    position: 'relative',
  },
  seekTrack: {
    height: 4,
    borderRadius: 2,
    overflow: 'hidden',
  },
  seekFill: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: '100%',
    borderRadius: 2,
  },
  seekHalo: {
    position: 'absolute',
    width: 22,
    height: 22,
    borderRadius: 999,
    left: 0,
    top: 3,
  },
  seekThumb: {
    position: 'absolute',
    width: 14,
    height: 14,
    borderRadius: 999,
    left: 0,
    top: 7,
    shadowColor: '#000',
    shadowOpacity: 0.3,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
  deckButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    position: 'relative',
  },
  hiddenBar: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 999,
    borderWidth: 1,
    padding: 4,
    shadowColor: '#000',
    shadowOpacity: 0.3,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
  hiddenButton: {
    height: 32,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    borderRadius: 999,
  },
  hiddenExit: {
    width: 32,
    height: 32,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hiddenProgress: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderWidth: 1,
  },
})

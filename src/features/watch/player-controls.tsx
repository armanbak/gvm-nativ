import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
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
  useSharedValue,
  withTiming,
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
  duration: number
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

/** Web .player-seek: 4px track, solid 13px thumb with a 4px accent halo. */
function SeekBar({
  position,
  duration,
  onSeekTo,
  pc,
}: {
  position: number
  duration: number
  onSeekTo: (seconds: number) => void
  pc: PlayerThemeColors
}) {
  const [width, setWidth] = useState(0)
  const [scrub, setScrub] = useState<number | null>(null)
  const widthRef = useRef(0)
  const durationRef = useRef(duration)
  const onSeekRef = useRef(onSeekTo)

  useEffect(() => {
    widthRef.current = width
    durationRef.current = duration
    onSeekRef.current = onSeekTo
  })

  const responder = useMemo(
    () =>
      // eslint-disable-next-line react-hooks/refs -- handlers read refs at event time
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (event) => {
          if (widthRef.current <= 0 || durationRef.current <= 0) return
          setScrub(clamp(event.nativeEvent.locationX / widthRef.current) * durationRef.current)
        },
        onPanResponderMove: (event) => {
          if (widthRef.current <= 0 || durationRef.current <= 0) return
          setScrub(clamp(event.nativeEvent.locationX / widthRef.current) * durationRef.current)
        },
        onPanResponderRelease: (event) => {
          if (widthRef.current > 0 && durationRef.current > 0) {
            const ratio = clamp(event.nativeEvent.locationX / widthRef.current)
            onSeekRef.current(ratio * durationRef.current)
          }
          setScrub(null)
        },
        onPanResponderTerminate: () => setScrub(null),
      }),
    [],
  )

  const painted = scrub ?? position
  const ratio = duration > 0 ? clamp(painted / duration) : 0
  const thumbLeft = Math.max(0, Math.min(Math.max(0, width - 14), ratio * width - 7))

  return (
    <View
      {...responder.panHandlers}
      accessibilityRole="adjustable"
      accessibilityLabel="Seek video"
      accessibilityValue={{
        min: 0,
        max: Math.round(duration),
        now: Math.round(painted),
      }}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      style={[styles.seekHit, duration <= 0 && { opacity: 0.4 }]}
    >
      <View style={[styles.seekTrack, { backgroundColor: rgba(pc.text, 0.14) }]}>
        <View
          style={[
            styles.seekFill,
            { width: `${ratio * 100}%`, backgroundColor: pc.accent },
          ]}
        />
      </View>
      <View
        pointerEvents="none"
        style={[
          styles.seekHalo,
          {
            left: thumbLeft - 4,
            backgroundColor: rgba(pc.accent, 0.18),
          },
        ]}
      />
      <View
        pointerEvents="none"
        style={[
          styles.seekThumb,
          {
            left: thumbLeft,
            backgroundColor: pc.text,
          },
        ]}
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
  const pc = playerThemeColors(settings, theme)
  const percent = Math.round(downloadProgress * 100)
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
        {formatSeconds(position)}
      </AppText>
      <SeekBar position={position} duration={duration} onSeekTo={onSeekTo} pc={pc} />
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
        {
          borderTopColor: pc.border,
          paddingTop: fullscreen ? 10 : wide ? 14 : 12,
          paddingBottom: fullscreen ? (insetBottom ?? 0) + 12 : wide ? 14 : 12,
          paddingLeft: (fullscreen ? (insetLeft ?? 0) : 0) + (wide ? 16 : 12),
          paddingRight: (fullscreen ? (insetRight ?? 0) : 0) + (wide ? 16 : 12),
        },
      ]}
    >
      <LinearGradient
        pointerEvents="none"
        colors={[pc.surface, pc.surface2]}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 1 }}
        style={StyleSheet.absoluteFill}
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
        <Animated.View pointerEvents="box-none" style={deckStyle}>
          <ControlDeck {...props} />
        </Animated.View>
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
  seekFill: { height: 4, borderRadius: 2 },
  seekHalo: {
    position: 'absolute',
    width: 21,
    height: 21,
    borderRadius: 999,
    top: 3.5,
  },
  seekThumb: {
    position: 'absolute',
    width: 13,
    height: 13,
    borderRadius: 999,
    top: 7.5,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 3,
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

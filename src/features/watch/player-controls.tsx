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
  ClosedCaptioning,
  CloudArrowDown,
  DownloadSimple,
  EyeSlash,
  ListPlus,
  Pause,
  Play,
  SlidersHorizontal,
  WarningCircle,
} from 'phosphor-react-native'
import { useApp } from '@/state/app-provider'
import { AppText } from '@/components/ui/text'
import { formatSeconds } from './helpers'

/**
 * The inline player card reserves this strip under the picture for the control
 * deck, mirroring the web player's bar below the video. Fullscreen measures its
 * own deck because the safe-area inset is added there.
 */
export const INLINE_DECK_HEIGHT = 96

/** Visual download state, derived by the player from the manager store. */
export type ChromeDownloadState = 'idle' | 'busy' | 'saved' | 'error'

interface StageChromeProps {
  title: string
  subtitle: string
  playing: boolean
  position: number
  duration: number
  seekSeconds: number
  visible: boolean
  fullscreen: boolean
  /** A real video (or offline copy) is loaded, so seek/play make sense. */
  canSeek: boolean
  offline: boolean
  /** A local file failed to load: do not offer a misleading play button. */
  playbackFailed?: boolean
  downloadState: ChromeDownloadState
  downloadProgress: number
  /** Words in the lookup queue, surfaced as a dot on the queue button. */
  queueCount?: number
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
  onBack: () => void
  onTogglePlayback: () => void
  onSeekTo: (seconds: number) => void
  onSeekBy: (seconds: number) => void
  onToggleFullscreen: () => void
  onOpenTranscript: () => void
  onOpenOptions: () => void
  onOpenQueue: () => void
  onDownload: () => void
  onToggleMoveSubtitles: () => void
  /** Bring the deck back after it faded out. */
  onShowControls: () => void
  /** Fade the deck out without pausing, like the web player's Hide. */
  onHideControls: () => void
  /** Reports the deck's painted height so subtitles can stay above it. */
  onHeightChange?: (height: number) => void
}

function clamp(value: number, min = 0, max = 1): number {
  return Math.min(max, Math.max(min, value))
}

function withAlpha(hex: string, alpha: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex)
  if (!m) return hex
  const n = Number.parseInt(m[1]!, 16)
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`
}

/** A slim seek rail with a glowing thumb and a time bubble, as on the web. */
function SeekBar({
  position,
  duration,
  onSeekTo,
}: {
  position: number
  duration: number
  onSeekTo: (seconds: number) => void
}) {
  const { theme } = useApp()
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
  const track = withAlpha(theme.colors.text, theme.mode === 'dark' ? 0.2 : 0.14)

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
      style={styles.seekHit}
    >
      {scrub !== null ? (
        <View
          pointerEvents="none"
          style={[
            styles.scrubPill,
            {
              left: Math.max(0, Math.min(width - 54, ratio * width - 27)),
              backgroundColor: theme.colors.accent,
            },
          ]}
        >
          <AppText size="xs" weight="700" color={theme.colors.onAccent}>
            {formatSeconds(scrub)}
          </AppText>
        </View>
      ) : null}
      <View style={[styles.seekTrack, { backgroundColor: track }]}>
        <View
          style={[
            styles.seekFill,
            { width: `${ratio * 100}%`, backgroundColor: theme.colors.accent },
          ]}
        />
      </View>
      <View
        pointerEvents="none"
        style={[
          styles.seekThumb,
          {
            left: thumbLeft,
            backgroundColor: theme.colors.text,
            borderColor: withAlpha(theme.colors.accent, 0.32),
            opacity: duration > 0 ? 1 : 0,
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
  size = 34,
  showLabel = false,
  dot = false,
}: {
  icon: ReactNode
  label: string
  text?: string
  onPress?: () => void
  active?: boolean
  accent?: boolean
  size?: number
  showLabel?: boolean
  dot?: boolean
}) {
  const { theme } = useApp()
  const foreground = accent
    ? theme.colors.onAccent
    : active
      ? theme.colors.accentStrong
      : theme.colors.textMuted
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
          borderRadius: size / 2,
          borderWidth: accent ? 0 : 1,
          borderColor: active ? withAlpha(theme.colors.accent, 0.45) : theme.colors.border,
          backgroundColor: accent
            ? theme.colors.accent
            : active
              ? theme.colors.accentSoft
              : theme.colors.surface2,
          opacity: pressed ? 0.68 : 1,
        },
      ]}
    >
      {icon}
      {showLabel && text ? (
        <AppText size="xs" weight="700" color={foreground} numberOfLines={1}>
          {text}
        </AppText>
      ) : null}
      {dot ? (
        <View
          pointerEvents="none"
          style={[
            styles.notificationDot,
            {
              backgroundColor: theme.colors.accent,
              borderColor: theme.colors.surface2,
            },
          ]}
        />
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
  queueCount,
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
  onOpenTranscript,
  onOpenOptions,
  onOpenQueue,
  onDownload,
  onToggleMoveSubtitles,
  onHideControls,
  onHeightChange,
}: StageChromeProps) {
  const { theme } = useApp()
  const viewport = useWindowDimensions()
  const percent = Math.round(downloadProgress * 100)
  const safeBottom = fullscreen ? (insetBottom ?? 0) : 0
  const safeLeft = fullscreen ? (insetLeft ?? 0) : 0
  const safeRight = fullscreen ? (insetRight ?? 0) : 0
  const playSize = fullscreen ? 46 : 40
  const buttonSize = fullscreen ? 38 : 32
  const showLabels = fullscreen && viewport.width >= 600
  const disabledSeek = !canSeek || playbackFailed
  const atStart = position <= 0.25
  const atEnd = duration > 0 && position >= duration - 0.25
  const iconColor = theme.colors.text

  function reportHeight(event: LayoutChangeEvent): void {
    if (!fullscreen) return
    const height = Math.round(event.nativeEvent.layout.height)
    if (height > 0) onHeightChange?.(height)
  }

  const downloadIcon =
    downloadState === 'busy' ? (
      <AppText size="xs" weight="700" color={theme.colors.text}>
        {percent > 0 ? `${percent}%` : '…'}
      </AppText>
    ) : downloadState === 'saved' ? (
      <CheckCircle size={18} weight="fill" color={theme.colors.accent} />
    ) : downloadState === 'error' ? (
      <WarningCircle size={18} weight="fill" color={theme.colors.warningStrong} />
    ) : (
      <DownloadSimple size={17} weight="bold" color={theme.colors.textMuted} />
    )

  return (
    <View
      onLayout={reportHeight}
      style={[
        styles.deck,
        fullscreen
          ? { paddingBottom: safeBottom + 10 }
          : { height: INLINE_DECK_HEIGHT },
        {
          borderTopWidth: 1,
          borderTopColor: theme.colors.border,
        },
      ]}
    >
      <LinearGradient
        pointerEvents="none"
        colors={[theme.colors.surface, theme.colors.surface2]}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <View
        style={[
          styles.deckBody,
          {
            paddingTop: fullscreen ? 10 : 8,
            paddingBottom: fullscreen ? 0 : 8,
            paddingLeft: safeLeft + (fullscreen ? 16 : 12),
            paddingRight: safeRight + (fullscreen ? 16 : 12),
            gap: fullscreen ? 8 : 6,
          },
        ]}
      >
        <View style={styles.transportRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={playing ? 'Pause video' : 'Play video'}
            disabled={disabledSeek}
            onPress={onTogglePlayback}
            style={({ pressed }) => [
              styles.playButton,
              {
                width: playSize,
                height: playSize,
                borderRadius: playSize / 2,
                backgroundColor: theme.colors.accent,
                opacity: disabledSeek ? 0.4 : pressed ? 0.78 : 1,
              },
            ]}
          >
            {playing ? (
              <Pause size={fullscreen ? 21 : 18} weight="fill" color={theme.colors.onAccent} />
            ) : (
              <Play size={fullscreen ? 21 : 18} weight="fill" color={theme.colors.onAccent} />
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
              {
                width: buttonSize,
                height: buttonSize,
                opacity: disabledSeek || atStart ? 0.35 : pressed ? 0.6 : 1,
              },
            ]}
          >
            <ArrowCounterClockwise size={fullscreen ? 20 : 17} weight="bold" color={iconColor} />
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Forward ${seekSeconds} seconds`}
            disabled={disabledSeek || atEnd}
            onPress={() => onSeekBy(seekSeconds)}
            hitSlop={4}
            style={({ pressed }) => [
              styles.transportButton,
              {
                width: buttonSize,
                height: buttonSize,
                opacity: disabledSeek || atEnd ? 0.35 : pressed ? 0.6 : 1,
              },
            ]}
          >
            <ArrowClockwise size={fullscreen ? 20 : 17} weight="bold" color={iconColor} />
          </Pressable>

          <AppText
            size="xs"
            weight="600"
            color={theme.colors.text}
            style={styles.time}
            numberOfLines={1}
          >
            {formatSeconds(position)}
          </AppText>

          {canSeek ? (
            <SeekBar position={position} duration={duration} onSeekTo={onSeekTo} />
          ) : (
            <View style={styles.seekSpacer} />
          )}

          <AppText
            size="xs"
            weight="500"
            muted
            style={styles.time}
            numberOfLines={1}
          >
            {duration > 0 ? formatSeconds(duration) : '--:--'}
          </AppText>
        </View>

        <View style={styles.actionRow}>
          {canMoveSubtitles ? (
            <DeckButton
              icon={
                <ArrowsOutCardinal
                  size={16}
                  weight="bold"
                  color={moveSubtitles ? theme.colors.accentStrong : theme.colors.textMuted}
                />
              }
              label={moveSubtitles ? 'Finish moving subtitles' : 'Move subtitles'}
              text="Move"
              active={moveSubtitles}
              size={buttonSize}
              showLabel={showLabels}
              onPress={onToggleMoveSubtitles}
            />
          ) : null}
          <View style={styles.actionSpacer} />
          {canDownload ? (
            <DeckButton
              icon={downloadIcon}
              label={
                downloadState === 'saved'
                  ? 'Downloaded for offline'
                  : downloadState === 'busy'
                    ? `Downloading ${percent}%`
                    : 'Download for offline'
              }
              text="Download"
              active={downloadState === 'saved'}
              size={buttonSize}
              showLabel={showLabels}
              onPress={onDownload}
            />
          ) : null}
          <DeckButton
            icon={<ClosedCaptioning size={17} weight="bold" color={theme.colors.textMuted} />}
            label="Transcript"
            text="Transcript"
            size={buttonSize}
            showLabel={showLabels}
            onPress={onOpenTranscript}
          />
          <DeckButton
            icon={<ListPlus size={17} weight="bold" color={theme.colors.textMuted} />}
            label={
              (queueCount ?? 0) > 0
                ? `Lookup queue. ${queueCount} word${queueCount === 1 ? '' : 's'} waiting`
                : 'Lookup queue'
            }
            text="Queue"
            size={buttonSize}
            showLabel={showLabels}
            dot={(queueCount ?? 0) > 0}
            onPress={onOpenQueue}
          />
          <DeckButton
            icon={<SlidersHorizontal size={17} weight="bold" color={theme.colors.textMuted} />}
            label="Player options"
            text="Settings"
            size={buttonSize}
            showLabel={showLabels}
            onPress={onOpenOptions}
          />
          {fullscreen && onHideControls ? (
            <DeckButton
              icon={<EyeSlash size={17} weight="bold" color={theme.colors.textMuted} />}
              label="Hide player controls"
              text="Hide"
              size={buttonSize}
              showLabel={showLabels}
              onPress={onHideControls}
            />
          ) : null}
          <DeckButton
            icon={
              fullscreen ? (
                <ArrowsInSimple size={17} weight="bold" color={theme.colors.onAccent} />
              ) : (
                <ArrowsOutSimple size={17} weight="bold" color={theme.colors.onAccent} />
              )
            }
            label={fullscreen ? 'Exit fullscreen' : 'Fullscreen'}
            text={fullscreen ? 'Exit' : 'Fullscreen'}
            accent
            size={buttonSize}
            showLabel={showLabels}
            onPress={onToggleFullscreen}
          />
        </View>
      </View>
    </View>
  )
}

/**
 * Controls for the picture. The inline card paints the same surface deck the
 * web player puts under the video; fullscreen floats it over the bottom edge,
 * fades it out during playback and leaves a small "Controls" pill behind.
 */
export function PlayerStageChrome(props: StageChromeProps) {
  const { theme } = useApp()
  const { fullscreen, visible, downloadState, downloadProgress, insetTop, insetLeft, insetRight } = props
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
  const topStyle = useAnimatedStyle(() => ({
    opacity: visibility.value,
    transform: [{ translateY: (1 - visibility.value) * -10 }],
  }))

  if (!fullscreen) {
    return (
      <Animated.View
        pointerEvents={visible ? 'box-none' : 'none'}
        style={[styles.inlineHolder, deckStyle]}
      >
        <ControlDeck {...props} />
      </Animated.View>
    )
  }

  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      <Animated.View
        pointerEvents={visible ? 'box-none' : 'none'}
        style={[StyleSheet.absoluteFill, topStyle]}
      >
        <LinearGradient
          pointerEvents="none"
          colors={['rgba(4,6,10,0.84)', 'rgba(4,6,10,0.28)', 'transparent']}
          locations={[0, 0.6, 1]}
          style={[styles.topGradient, { height: safeTop + 104 }]}
        />
        <View
          pointerEvents="box-none"
          style={[
            styles.topRow,
            {
              paddingTop: safeTop + 10,
              paddingLeft: safeLeft + 16,
              paddingRight: safeRight + 16,
            },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Exit fullscreen"
            onPress={props.onBack}
            hitSlop={4}
            style={({ pressed }) => [
              styles.backButton,
              { opacity: pressed ? 0.62 : 1 },
            ]}
          >
            <ArrowsInSimple size={18} weight="bold" color="#fff" />
          </Pressable>
          <View pointerEvents="none" style={styles.topText}>
            <AppText size="sm" weight="600" color="#fff" numberOfLines={1}>
              {props.title}
            </AppText>
            <View style={styles.topMeta}>
              {props.offline ? (
                <View style={styles.offlineChip}>
                  <CheckCircle size={11} weight="fill" color="#8ce3b0" />
                  <AppText size="xs" weight="700" color="#d9ffe7">
                    Offline
                  </AppText>
                </View>
              ) : null}
              <AppText
                size="xs"
                weight="500"
                color="rgba(255,255,255,0.68)"
                numberOfLines={1}
              >
                {props.subtitle}
              </AppText>
            </View>
          </View>
        </View>
      </Animated.View>

      <Animated.View
        pointerEvents={visible ? 'box-none' : 'none'}
        style={[styles.deckHolder, deckStyle]}
      >
        <ControlDeck {...props} />
      </Animated.View>

      {!visible ? (
        <View
          style={[
            styles.hiddenBar,
            {
              top: safeTop + 12,
              right: safeRight + 12,
              backgroundColor: withAlpha(theme.colors.surface, 0.94),
              borderColor: theme.colors.border,
            },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Show player controls"
            onPress={props.onShowControls}
            style={({ pressed }) => [styles.hiddenButton, { opacity: pressed ? 0.65 : 1 }]}
          >
            <SlidersHorizontal size={14} weight="bold" color={theme.colors.textMuted} />
            <AppText size="xs" weight="600" muted>
              Controls
            </AppText>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Exit fullscreen"
            onPress={props.onToggleFullscreen}
            style={({ pressed }) => [
              styles.hiddenExit,
              { backgroundColor: theme.colors.accent, opacity: pressed ? 0.7 : 1 },
            ]}
          >
            <ArrowsInSimple size={15} weight="bold" color={theme.colors.onAccent} />
          </Pressable>
        </View>
      ) : null}

      {!visible && downloadState === 'busy' ? (
        <View
          pointerEvents="none"
          style={[
            styles.hiddenProgress,
            {
              top: safeTop + 12,
              left: safeLeft + 12,
              backgroundColor: withAlpha(theme.colors.surface, 0.92),
              borderColor: theme.colors.border,
            },
          ]}
        >
          <CloudArrowDown size={15} weight="bold" color={theme.colors.textMuted} />
          <AppText size="xs" weight="700" color={theme.colors.text}>
            {percent > 0 ? `${percent}%` : 'Saving…'}
          </AppText>
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  deck: {
    overflow: 'hidden',
  },
  inlineHolder: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: INLINE_DECK_HEIGHT,
  },
  deckHolder: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
  },
  deckBody: {},
  transportRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  actionSpacer: { flex: 1, minWidth: 0 },
  playButton: {
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.24,
    shadowRadius: 9,
    shadowOffset: { width: 0, height: 3 },
    elevation: 3,
  },
  transportButton: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  time: {
    minWidth: 30,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  seekSpacer: { flex: 1 },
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
  seekThumb: {
    position: 'absolute',
    width: 13,
    height: 13,
    borderRadius: 7,
    top: 7.5,
    borderWidth: 4,
    shadowColor: '#000',
    shadowOpacity: 0.28,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
  scrubPill: {
    position: 'absolute',
    bottom: 22,
    minWidth: 54,
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 7,
    zIndex: 2,
  },
  deckButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    position: 'relative',
  },
  notificationDot: {
    position: 'absolute',
    top: 1,
    right: 1,
    width: 8,
    height: 8,
    borderRadius: 4,
    borderWidth: 1.5,
  },
  topGradient: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
  topRow: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  backButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(8,10,14,0.48)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
  },
  topText: { flex: 1, minWidth: 0, gap: 2 },
  topMeta: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  offlineChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    borderRadius: 999,
    paddingHorizontal: 6,
    paddingVertical: 1,
    backgroundColor: 'rgba(34, 197, 94, 0.18)',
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
    shadowOpacity: 0.22,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
  hiddenButton: {
    height: 30,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    borderRadius: 999,
  },
  hiddenExit: {
    width: 30,
    height: 30,
    borderRadius: 15,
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

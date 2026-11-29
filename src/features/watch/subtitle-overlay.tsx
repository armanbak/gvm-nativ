import { useEffect, useMemo, useRef, useState } from 'react'
import {
  PanResponder,
  StyleSheet,
  View,
  type LayoutChangeEvent,
} from 'react-native'
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'
import { BlurView } from 'expo-blur'
import type { CaptionCue } from '@wortschatz/shared'
import { ArrowsHorizontal, ArrowsOutCardinal } from 'phosphor-react-native'
import { useApp } from '@/state/app-provider'
import { SubtitleText } from './subtitle-text'
import {
  SUBTITLE_WIDTH_MAX,
  SUBTITLE_WIDTH_MIN,
  type SubtitleLayout,
} from './helpers'

interface SubtitleOverlayProps {
  cues: CaptionCue[]
  /** Cue indexes to paint, already limited by the reader's line setting. */
  indexes: number[]
  activeIndex?: number
  layout: SubtitleLayout
  blur: boolean
  /** Keep low subtitles above an overlaid control bar. */
  bottomInset?: number
  /** Lift the cue a little while the word bubble is on screen. */
  bubbleOpen?: boolean
  /** Reveals the drag and resize grips and lets the bubble be moved directly. */
  moveMode?: boolean
  /** Called while dragging (`commit` false) and once on release (`commit` true). */
  onMove?: (layout: SubtitleLayout, commit?: boolean) => void
  /** Ends the temporary edit session after a drag, a resize or a timeout. */
  onMoveModeChange?: (active: boolean) => void
  queued: (sentence: string) => Set<string>
  onTap: (word: string, sentence: string, point?: { x: number; y: number }) => void
}

/**
 * How far the cue lifts while the meaning bubble is open. The bubble is
 * anchored to the tapped word, so the player applies the same offset to the
 * anchor; the cue and its bubble travel together instead of the bubble
 * pointing at empty picture.
 */
export const SUBTITLE_BUBBLE_LIFT = 24

/**
 * The drag grip floats above the cue. Its wrapper reserves this much space so
 * the grip stays inside the parent's bounds and remains touchable on Android.
 */
const GRIP_GAP = 30

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max))
}

function withAlpha(hex: string, alpha: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex)
  if (!m) return hex
  const n = Number.parseInt(m[1]!, 16)
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`
}

/**
 * The tappable caption layer. It is positioned in percentages so the same
 * component works over the inline 16:9 card and the fullscreen stage, and its
 * grips can move and resize it while the player's Move mode is on.
 */
export function SubtitleOverlay({
  cues,
  indexes,
  activeIndex,
  layout,
  blur,
  bottomInset,
  bubbleOpen = false,
  moveMode = false,
  onMove,
  onMoveModeChange,
  queued,
  onTap,
}: SubtitleOverlayProps) {
  const { theme } = useApp()
  const [stage, setStage] = useState({ width: 0, height: 0 })
  const [box, setBox] = useState({ width: 0, height: 0 })
  const [drag, setDrag] = useState<{ dx: number; dy: number } | null>(null)
  const [resizeWidth, setResizeWidth] = useState<number | null>(null)
  const layoutRef = useRef(layout)
  const stageRef = useRef(stage)
  const boxRef = useRef(box)
  const onMoveRef = useRef(onMove)
  const onMoveModeChangeRef = useRef(onMoveModeChange)
  const bottomInsetRef = useRef(bottomInset)
  const bubbleOpenRef = useRef(bubbleOpen)
  /** Centre of the bubble as it is painted, in stage pixels. */
  const dragStart = useRef({ x: 0, y: 0 })
  const resizeStart = useRef({ width: 80 })

  // The responders below are created once per mode so a running gesture is not
  // rebuilt when the player re-renders; these refs give them fresh values.
  useEffect(() => {
    layoutRef.current = layout
    stageRef.current = stage
    boxRef.current = box
    onMoveRef.current = onMove
    onMoveModeChangeRef.current = onMoveModeChange
    bottomInsetRef.current = bottomInset
    bubbleOpenRef.current = bubbleOpen
  })

  // A Move session is temporary: hide the grips after ten seconds if the
  // reader changes their mind. A gesture keeps them alive while it runs.
  useEffect(() => {
    if (!moveMode || drag || resizeWidth !== null) return
    const timer = setTimeout(() => onMoveModeChange?.(false), 10_000)
    return () => clearTimeout(timer)
  }, [moveMode, drag, resizeWidth, onMoveModeChange])

  const dragResponder = useMemo(
    () =>
      // eslint-disable-next-line react-hooks/refs -- handlers read refs at event time
      PanResponder.create({
        onStartShouldSetPanResponder: () => moveMode,
        onMoveShouldSetPanResponder: () => moveMode,
        onStartShouldSetPanResponderCapture: () => moveMode,
        onMoveShouldSetPanResponderCapture: () => moveMode,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          // Start from the painted centre, not the stored percentage: the
          // renderer may have clamped the bubble to stay above the controls.
          const stage = stageRef.current
          const box = boxRef.current
          const renderedWidth =
            stage.width > 0
              ? Math.max(
                  60,
                  Math.min(
                    stage.width - 16,
                    (stage.width * (layoutRef.current.width ?? 80)) / 100,
                  ),
                )
              : box.width
          const renderedHeight = box.height
          const left =
            stage.width > 0
              ? clamp(
                  stage.width * (layoutRef.current.x / 100) - renderedWidth / 2,
                  8,
                  Math.max(8, stage.width - renderedWidth - 8),
                )
              : 0
          const bottomLimit = Math.max(
            8,
            stage.height -
              (bottomInsetRef.current ?? 0) -
              (bubbleOpenRef.current ? SUBTITLE_BUBBLE_LIFT : 0),
          )
          const top =
            stage.height > 0 && renderedHeight > 0
              ? clamp(
                  stage.height * (layoutRef.current.y / 100) - renderedHeight / 2,
                  8,
                  Math.max(8, bottomLimit - renderedHeight - 8),
                )
              : 0
          dragStart.current = {
            x: left + renderedWidth / 2,
            y: top + renderedHeight / 2,
          }
          setDrag({ dx: 0, dy: 0 })
        },
        onPanResponderMove: (_event, gesture) => {
          setDrag({ dx: gesture.dx, dy: gesture.dy })
        },
        onPanResponderRelease: (_event, gesture) => {
          const stage = stageRef.current
          const box = boxRef.current
          const width = stage.width || 1
          const height = stage.height || 1
          // Keep the whole bubble inside the stage. The renderer also keeps it
          // above the controls; the stored position is the reader's intent, so
          // it can move down again when those controls are hidden.
          const halfWidth = box.width / 2
          const halfHeight = box.height / 2
          const centreX = dragStart.current.x + gesture.dx
          const centreY = dragStart.current.y + gesture.dy
          const minX = halfWidth + 8
          const maxX = Math.max(minX, width - halfWidth - 8)
          const minY = halfHeight + 8
          const maxY = Math.max(minY, height - halfHeight - 8)
          setDrag(null)
          onMoveRef.current?.(
            {
              ...layoutRef.current,
              x: clamp((clamp(centreX, minX, maxX) / width) * 100, 0, 100),
              y: clamp((clamp(centreY, minY, maxY) / height) * 100, 0, 100),
            },
            true,
          )
          onMoveModeChangeRef.current?.(false)
        },
        onPanResponderTerminate: () => {
          setDrag(null)
          onMoveRef.current?.({ ...layoutRef.current }, true)
          onMoveModeChangeRef.current?.(false)
        },
      }),
    [moveMode],
  )

  const resizeResponder = useMemo(
    () =>
      // eslint-disable-next-line react-hooks/refs -- handlers read refs at event time
      PanResponder.create({
        onStartShouldSetPanResponder: () => moveMode,
        onMoveShouldSetPanResponder: () => moveMode,
        onStartShouldSetPanResponderCapture: () => moveMode,
        onMoveShouldSetPanResponderCapture: () => moveMode,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          resizeStart.current = {
            width: layoutRef.current.width ?? 80,
          }
          setResizeWidth(layoutRef.current.width ?? 80)
        },
        onPanResponderMove: (_event, gesture) => {
          const stageWidth = stageRef.current.width || 1
          // The centre is fixed, so moving the right edge by dx widens the box
          // by 2·dx in stage percentages.
          const delta = (gesture.dx / stageWidth) * 200
          setResizeWidth(
            clamp(resizeStart.current.width + delta, SUBTITLE_WIDTH_MIN, SUBTITLE_WIDTH_MAX),
          )
        },
        onPanResponderRelease: (_event, gesture) => {
          // Read the final pointer delta from the release event instead of a
          // state effect: effects can still be pending when the gesture ends,
          // which would commit the previous (or starting) width.
          const stageWidth = stageRef.current.width || 1
          const delta = (gesture.dx / stageWidth) * 200
          const next = clamp(
            resizeStart.current.width + delta,
            SUBTITLE_WIDTH_MIN,
            SUBTITLE_WIDTH_MAX,
          )
          setResizeWidth(null)
          onMoveRef.current?.({ ...layoutRef.current, width: next }, true)
          onMoveModeChangeRef.current?.(false)
        },
        onPanResponderTerminate: () => {
          setResizeWidth(null)
          onMoveModeChangeRef.current?.(false)
        },
      }),
    [moveMode],
  )

  const widthPercent = resizeWidth ?? layout.width ?? 80
  const width =
    stage.width > 0
      ? Math.max(
          60,
          Math.min(stage.width - 16, (stage.width * widthPercent) / 100),
        )
      : undefined
  const height = box.height
  const left =
    stage.width > 0 && width !== undefined
      ? clamp(
          stage.width * (layout.x / 100) - width / 2 + (drag?.dx ?? 0),
          8,
          Math.max(8, stage.width - width - 8),
        )
      : 0
  const desiredTop = stage.height * (layout.y / 100) - height / 2 + (drag?.dy ?? 0)
  const normalLimit = Math.max(8, stage.height - (bottomInset ?? 0))
  const bubbleLimit = Math.max(8, normalLimit - SUBTITLE_BUBBLE_LIFT)
  const normalTop = clamp(desiredTop, 8, Math.max(8, normalLimit - height - 8))
  const bubbleTop = clamp(desiredTop, 8, Math.max(8, bubbleLimit - height - 8))
  /** How far the cue actually moves when the bubble opens (often zero). */
  const bubbleLift = Math.max(0, normalTop - bubbleTop)
  const top =
    stage.height > 0 && height > 0 ? (bubbleOpen ? bubbleTop : normalTop) : 0

  // Cue height, control visibility and the fullscreen deck all move the
  // subtitle slot. Ease between them so the change reads as motion instead of
  // a jump; a drag must track the finger with no added lag.
  const animatedTop = useSharedValue(top)
  const placed = useRef(false)
  useEffect(() => {
    if (stage.height <= 0 || height <= 0) return
    if (!placed.current) {
      placed.current = true
      animatedTop.value = top
      return
    }
    animatedTop.value = drag
      ? top
      : withTiming(top, {
          duration: 260,
          easing: Easing.bezier(0.22, 1, 0.36, 1),
        })
  }, [top, height, stage.height, drag, animatedTop])
  const topStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: animatedTop.value }],
  }))

  if (indexes.length === 0) return null

  function measureStage(event: LayoutChangeEvent): void {
    const { width: nextWidth, height: nextHeight } = event.nativeEvent.layout
    if (Math.round(nextWidth) !== Math.round(stage.width) || Math.round(nextHeight) !== Math.round(stage.height)) {
      setStage({ width: nextWidth, height: nextHeight })
    }
  }

  const gripVisible = moveMode || drag !== null || resizeWidth !== null

  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill} onLayout={measureStage}>
      <Animated.View
        style={[
          {
            position: 'absolute',
            left,
            top: -GRIP_GAP,
            width,
            opacity: stage.width > 0 && height > 0 ? 1 : 0,
            borderRadius: 10,
          },
          topStyle,
        ]}
      >
        <View pointerEvents="none" style={{ height: GRIP_GAP }} />
        <View
          onLayout={(event) => {
            const next = event.nativeEvent.layout
            if (Math.round(next.width) !== Math.round(box.width) || Math.round(next.height) !== Math.round(box.height)) {
              setBox({ width: next.width, height: next.height })
            }
          }}
          style={styles.bubble}
        >
          {blur ? (
            <BlurView
              pointerEvents="none"
              intensity={26}
              tint="dark"
              style={StyleSheet.absoluteFill}
            />
          ) : null}
          <View
            pointerEvents="none"
            style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.75)' }]}
          />
          {indexes.map((index) => {
            const cue = cues[index]
            if (!cue) return null
            const active = index === activeIndex
            return (
              <SubtitleText
                key={`${index}-${cue.start}`}
                text={cue.text}
                queued={queued(cue.text)}
                size={
                  layout.fontSize >= 28
                    ? 'xl'
                    : layout.fontSize >= 22
                      ? 'lg'
                      : layout.fontSize >= 17
                        ? 'md'
                        : 'sm'
                }
                color={active ? '#fff' : 'rgba(255,255,255,0.55)'}
                center
                weight="500"
                tone="video"
                onTap={
                  gripVisible
                    ? () => {}
                    : (word, point) =>
                        onTap(
                          word,
                          cue.text,
                          point ? { x: point.x, y: point.y - bubbleLift } : undefined,
                        )
                }
              />
            )
          })}
        </View>

        {gripVisible ? (
          <View
            pointerEvents="none"
            style={[
              styles.ring,
              {
                top: GRIP_GAP - 4,
                borderColor: withAlpha(theme.colors.accent, 0.35),
              },
            ]}
          />
        ) : null}

        {gripVisible ? (
          <>
            <View
              {...dragResponder.panHandlers}
              accessibilityRole="adjustable"
              accessibilityLabel="Drag subtitles"
              hitSlop={6}
              style={[styles.dragGrip, { borderColor: 'rgba(255,255,255,0.15)' }]}
            >
              <ArrowsOutCardinal size={14} weight="bold" color="rgba(255,255,255,0.8)" />
            </View>
            <View
              {...resizeResponder.panHandlers}
              accessibilityRole="adjustable"
              accessibilityLabel="Resize subtitles"
              hitSlop={6}
              style={[
                styles.resizeGrip,
                {
                  top: GRIP_GAP + height / 2 - 16,
                  borderColor: 'rgba(255,255,255,0.15)',
                },
              ]}
            >
              <ArrowsHorizontal size={14} weight="bold" color="rgba(255,255,255,0.8)" />
            </View>
          </>
        ) : null}
      </Animated.View>
    </View>
  )
}

const styles = StyleSheet.create({
  bubble: {
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    gap: 2,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOpacity: 0.55,
    shadowRadius: 30,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
  ring: {
    position: 'absolute',
    top: -4,
    left: -4,
    right: -4,
    bottom: -4,
    borderWidth: 2,
    borderRadius: 12,
  },
  dragGrip: {
    position: 'absolute',
    top: 0,
    left: '50%',
    marginLeft: -14,
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1,
    backgroundColor: 'rgba(11,14,20,0.9)',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.45,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  resizeGrip: {
    position: 'absolute',
    right: 0,
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    backgroundColor: 'rgba(11,14,20,0.9)',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.45,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
})

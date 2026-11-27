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
import { LinearGradient } from 'expo-linear-gradient'
import type { CaptionCue } from '@wortschatz/shared'
import { DotsSixVertical } from 'phosphor-react-native'
import { useApp } from '@/state/app-provider'
import { SubtitleText } from './subtitle-text'
import type { SubtitleLayout } from './helpers'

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
  /** Reveals the drag grip and lets the bubble be moved directly. */
  moveMode?: boolean
  /** Called while dragging (`commit` false) and once on release (`commit` true). */
  onMove?: (layout: SubtitleLayout, commit?: boolean) => void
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

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max))
}

/**
 * The tappable caption layer. It is positioned in percentages so the same
 * component works over the inline 16:9 card and the fullscreen stage, and it
 * can be dragged directly when the player's Move mode is on.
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
  queued,
  onTap,
}: SubtitleOverlayProps) {
  const { theme } = useApp()
  const [stage, setStage] = useState({ width: 0, height: 0 })
  const [box, setBox] = useState({ width: 0, height: 0 })
  const [drag, setDrag] = useState<{ dx: number; dy: number } | null>(null)
  const layoutRef = useRef(layout)
  const stageRef = useRef(stage)
  const boxRef = useRef(box)
  const onMoveRef = useRef(onMove)
  const bottomInsetRef = useRef(bottomInset)
  const bubbleOpenRef = useRef(bubbleOpen)
  /** Centre of the bubble as it is painted, in stage pixels. */
  const dragStart = useRef({ x: 0, y: 0 })

  // The responder below is created once per mode so a running drag is not
  // rebuilt when the player re-renders; these refs give it fresh values.
  useEffect(() => {
    layoutRef.current = layout
    stageRef.current = stage
    boxRef.current = box
    onMoveRef.current = onMove
    bottomInsetRef.current = bottomInset
    bubbleOpenRef.current = bubbleOpen
  })

  const panResponder = useMemo(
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
        },
        onPanResponderTerminate: () => {
          setDrag(null)
          onMoveRef.current?.({ ...layoutRef.current }, true)
        },
      }),
    [moveMode],
  )

  const width =
    stage.width > 0
      ? Math.max(60, Math.min(stage.width - 16, (stage.width * (layout.width ?? 80)) / 100))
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

  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill} onLayout={measureStage}>
      <Animated.View
        {...(moveMode ? panResponder.panHandlers : {})}
        accessibilityRole={moveMode ? 'adjustable' : undefined}
        accessibilityLabel={moveMode ? 'Subtitle position. Drag to move.' : undefined}
        onLayout={(event) => {
          const next = event.nativeEvent.layout
          if (Math.round(next.width) !== Math.round(box.width) || Math.round(next.height) !== Math.round(box.height)) {
            setBox({ width: next.width, height: next.height })
          }
        }}
        style={[
          {
            position: 'absolute',
            left,
            top: 0,
            width,
            opacity: stage.width > 0 && height > 0 ? 1 : 0,
            borderRadius: 16,
            borderWidth: moveMode ? 1 : 0,
            borderColor: theme.colors.accent,
            borderStyle: moveMode ? 'dashed' : 'solid',
            padding: moveMode ? 3 : 0,
            shadowColor: '#000',
            shadowOpacity: 0.38,
            shadowRadius: 18,
            shadowOffset: { width: 0, height: 7 },
            elevation: 6,
          },
          topStyle,
        ]}
      >
        <View
          style={[
            styles.bubble,
            {
              backgroundColor: blur ? 'rgba(6,8,12,0.84)' : 'rgba(6,8,12,0.62)',
              borderColor: 'rgba(255,255,255,0.13)',
            },
          ]}
        >
          <LinearGradient
            pointerEvents="none"
            colors={[theme.colors.accent, 'rgba(255,255,255,0)']}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={styles.accentRule}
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
                color={active ? '#fff' : 'rgba(255,255,255,0.7)'}
                center
                weight={active ? '600' : '500'}
                tone="video"
                style={{
                  textShadowColor: 'rgba(0,0,0,0.7)',
                  textShadowRadius: 6,
                  textShadowOffset: { width: 0, height: 1 },
                }}
                onTap={
                  moveMode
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
        {moveMode ? (
          <View
            pointerEvents="none"
            style={[
              styles.dragPill,
              { backgroundColor: theme.colors.accent },
            ]}
          >
            <DotsSixVertical size={13} weight="bold" color={theme.colors.onAccent} />
          </View>
        ) : null}
      </Animated.View>
    </View>
  )
}

const styles = StyleSheet.create({
  bubble: {
    borderRadius: 13,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 9,
    gap: 3,
    overflow: 'hidden',
  },
  accentRule: {
    position: 'absolute',
    top: 0,
    left: 16,
    right: 16,
    height: 2,
    borderRadius: 2,
    opacity: 0.9,
  },
  dragPill: {
    position: 'absolute',
    top: -15,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
})

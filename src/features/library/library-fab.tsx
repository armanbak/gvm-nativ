import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated'
import { Plus } from 'phosphor-react-native'
import { useApp } from '@/state/app-provider'
import { kvGet, kvSet } from '@/lib/db'
import { aboveTabBar } from '@/theme/chrome'

const STORAGE_KEY = 'library.fab.v2'
const FAB_SIZE = 56
const EDGE = 16
const SPRING = { damping: 30, stiffness: 420, mass: 0.8 }

interface FabSpot {
  side: 'left' | 'right'
  /** Distance from the bottom of the window to the bottom of the button. */
  bottom: number
}

function parseSpot(raw: string | null): FabSpot | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<FabSpot>
    if (
      (parsed.side === 'left' || parsed.side === 'right') &&
      typeof parsed.bottom === 'number' &&
      Number.isFinite(parsed.bottom)
    ) {
      return { side: parsed.side, bottom: parsed.bottom }
    }
  } catch {
    /* an old or hand-edited value simply falls back to the default corner */
  }
  return null
}

/** Keeps the button on-screen and clear of the floating tab bar. */
function clampBottom(bottom: number, height: number, topInset: number, bottomInset: number): number {
  const min = aboveTabBar(bottomInset)
  const max = Math.max(min, height - topInset - FAB_SIZE - 8)
  return Math.min(Math.max(bottom, min), max)
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable)

/**
 * The library's add button: a + that opens Add with AI directly and can be
 * dragged around the screen unless the "lock" setting pins it to the corner.
 * Long-press enters select mode when there is something to select.
 */
export function LibraryFab({
  hasWords,
  onAddAi,
  onSelect,
}: {
  hasWords: boolean
  onAddAi: () => void
  onSelect: () => void
}) {
  const { theme, settings } = useApp()
  const insets = useSafeAreaInsets()
  const { width, height } = useWindowDimensions()
  const locked = settings.fabLocked
  const reduceMotion = theme.motion !== 'full'

  const [spot, setSpot] = useState<FabSpot | null>(null)
  const [loaded, setLoaded] = useState(false)

  const x = useSharedValue(0)
  const y = useSharedValue(0)
  const appear = useSharedValue(0)
  const fabScale = useSharedValue(1)
  const dragStartX = useSharedValue(0)
  const dragStartY = useSharedValue(0)
  const dragging = useSharedValue(false)
  const placed = useRef(false)
  const longPressed = useRef(false)

  const effectiveSpot = locked ? null : spot
  const anchorBottom = clampBottom(
    effectiveSpot?.bottom ?? aboveTabBar(insets.bottom),
    height,
    insets.top,
    insets.bottom,
  )
  const anchorSide = effectiveSpot?.side ?? 'right'
  // Precomputed for the drag worklet: imported helpers cannot run on the UI
  // thread, so the limits travel as plain numbers.
  const maxFabY = Math.max(
    insets.top + 8,
    height - aboveTabBar(insets.bottom) - FAB_SIZE,
  )

  // Read the remembered spot once. Until it lands the button is not rendered,
  // so it never flashes at the default corner first.
  useEffect(() => {
    let alive = true
    void kvGet(STORAGE_KEY)
      .then((raw) => {
        if (!alive) return
        setSpot(parseSpot(raw))
        setLoaded(true)
      })
      .catch(() => {
        if (alive) setLoaded(true)
      })
    return () => {
      alive = false
    }
  }, [])

  // Place, and after release spring, the button at its spot.
  useEffect(() => {
    if (!loaded) return
    const target = {
      x: anchorSide === 'left' ? EDGE : width - FAB_SIZE - EDGE,
      y: height - anchorBottom - FAB_SIZE,
    }
    if (!placed.current) {
      x.set(target.x)
      y.set(target.y)
      placed.current = true
      appear.set(reduceMotion ? 1 : withTiming(1, { duration: 180 }))
      return
    }
    if (reduceMotion) {
      x.set(target.x)
      y.set(target.y)
      return
    }
    x.set(withSpring(target.x, SPRING))
    y.set(withSpring(target.y, SPRING))
  }, [anchorBottom, anchorSide, appear, height, loaded, reduceMotion, width, x, y])

  const commitSpot = useCallback(
    (next: FabSpot) => {
      const safe: FabSpot = {
        side: next.side,
        bottom: clampBottom(next.bottom, height, insets.top, insets.bottom),
      }
      setSpot(safe)
      void kvSet(STORAGE_KEY, JSON.stringify(safe)).catch(() => undefined)
    },
    [height, insets.bottom, insets.top],
  )

  const pan = useMemo(
    () =>
      Gesture.Pan()
        .enabled(!locked)
        .minDistance(6)
        .onStart(() => {
          dragging.set(true)
          dragStartX.set(x.value)
          dragStartY.set(y.value)
          fabScale.set(withSpring(1.08, SPRING))
        })
        .onUpdate((event) => {
          const maxX = Math.max(EDGE, width - FAB_SIZE - EDGE)
          x.set(Math.min(Math.max(dragStartX.value + event.translationX, EDGE), maxX))
          y.set(
            Math.min(Math.max(dragStartY.value + event.translationY, insets.top + 8), maxFabY),
          )
        })
        .onFinalize(() => {
          if (dragging.value) {
            dragging.set(false)
            const side: FabSpot['side'] =
              x.value + FAB_SIZE / 2 < width / 2 ? 'left' : 'right'
            const bottom = height - (y.value + FAB_SIZE)
            runOnJS(commitSpot)({ side, bottom })
          }
          fabScale.set(withSpring(1, SPRING))
        }),
    [
      commitSpot,
      dragStartX,
      dragStartY,
      dragging,
      fabScale,
      height,
      insets.top,
      locked,
      maxFabY,
      width,
      x,
      y,
    ],
  )

  const fabStyle = useAnimatedStyle(() => ({
    opacity: appear.value,
    transform: [
      { translateX: x.value },
      { translateY: y.value },
      { scale: fabScale.value },
    ],
  }))

  if (!loaded) return null

  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      <GestureDetector gesture={pan}>
        <Animated.View style={[styles.fabAnchor, fabStyle]}>
          <AnimatedPressable
            accessibilityRole="button"
            accessibilityLabel="Add words with AI"
            delayLongPress={450}
            onLongPress={() => {
              if (!hasWords) return
              longPressed.current = true
              onSelect()
            }}
            onPress={() => {
              if (longPressed.current) {
                longPressed.current = false
                return
              }
              onAddAi()
            }}
            onPressIn={() => {
              longPressed.current = false
              if (!dragging.value && !reduceMotion) {
                fabScale.set(withTiming(0.92, { duration: 90 }))
              }
            }}
            onPressOut={() => {
              fabScale.set(withSpring(1, SPRING))
            }}
            style={[
              styles.fab,
              {
                backgroundColor: theme.colors.accent,
                shadowColor: theme.mode === 'dark' ? '#000000' : '#14161e',
              },
            ]}
          >
            <Plus size={26} color={theme.colors.onAccent} weight="bold" />
          </AnimatedPressable>
        </Animated.View>
      </GestureDetector>
    </View>
  )
}

const styles = StyleSheet.create({
  fabAnchor: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: FAB_SIZE,
    height: FAB_SIZE,
  },
  fab: {
    width: FAB_SIZE,
    height: FAB_SIZE,
    borderRadius: FAB_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    shadowOpacity: 0.24,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
})

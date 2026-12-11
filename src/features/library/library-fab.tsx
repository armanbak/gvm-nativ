import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { BackHandler, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from 'react-native-reanimated'
import { PencilSimple, Plus, Sparkle, SquaresFour } from 'phosphor-react-native'
import { useApp } from '@/state/app-provider'
import { AppText } from '@/components/ui/text'
import { kvGet, kvSet } from '@/lib/db'
import { aboveTabBar } from '@/theme/chrome'

const STORAGE_KEY = 'library.fab.v2'
const FAB_SIZE = 56
const EDGE = 16
const MENU_WIDTH = 240
/** Matches the web FAB's framer-motion spring (stiffness 480, damping 34). */
const SPRING = { damping: 34, stiffness: 480 }
const ACTION_SPRING = SPRING
/** Finger travel below this is a tap; above it is a drag. Matches the web FAB. */
const TAP_SLOP_PX = 10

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
 * The library's only add entry point, matching the web app: a + that expands
 * into Add-with-AI and Select actions. It can be dragged around the screen
 * unless the "lock" setting pins it to the corner, and it remembers its spot.
 */
export function LibraryFab({
  hasWords,
  onAddAi,
  onAddManual,
  onSelect,
}: {
  hasWords: boolean
  onAddAi: () => void
  /** Manual entry (the word editor); the route existed but was unreachable. */
  onAddManual?: () => void
  onSelect: () => void
}) {
  const { theme, settings } = useApp()
  const insets = useSafeAreaInsets()
  const { width, height } = useWindowDimensions()
  const locked = settings.fabLocked
  const reduceMotion = theme.motion !== 'full'

  const [spot, setSpot] = useState<FabSpot | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [open, setOpen] = useState(false)

  const x = useSharedValue(0)
  const y = useSharedValue(0)
  const appear = useSharedValue(0)
  const fabScale = useSharedValue(1)
  const plusTurn = useSharedValue(0)
  const aiProgress = useSharedValue(0)
  const selectProgress = useSharedValue(0)
  const dragStartX = useSharedValue(0)
  const dragStartY = useSharedValue(0)
  const dragging = useSharedValue(false)
  const placed = useRef(false)

  const effectiveSpot = locked ? null : spot
  const anchorBottom = clampBottom(
    effectiveSpot?.bottom ?? aboveTabBar(insets.bottom),
    height,
    insets.top,
    insets.bottom,
  )
  const anchorSide = effectiveSpot?.side ?? 'right'
  // The menu renders above the FAB; when the dragged spot sits near the top
  // there is no room, so flip the menu below the FAB instead of clipping it.
  const menuBelow = height - anchorBottom - FAB_SIZE < 186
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
    // The web FAB glides to its snap point with a 0.25s ease-out transition.
    const snap = { duration: 250, easing: Easing.out(Easing.cubic) }
    x.set(withTiming(target.x, snap))
    y.set(withTiming(target.y, snap))
  }, [anchorBottom, anchorSide, appear, height, loaded, reduceMotion, width, x, y])

  // The menu mirrors the web FAB: the + turns into an × while the actions
  // stagger upward, and everything settles back with the same spring.
  useEffect(() => {
    if (reduceMotion) {
      plusTurn.value = open ? 1 : 0
      aiProgress.value = open ? 1 : 0
      selectProgress.value = open ? 1 : 0
      return
    }
    plusTurn.value = withSpring(open ? 1 : 0, ACTION_SPRING)
    if (open) {
      aiProgress.value = withDelay(0, withSpring(1, ACTION_SPRING))
      selectProgress.value = withDelay(50, withSpring(1, ACTION_SPRING))
    } else {
      aiProgress.value = withTiming(0, { duration: 110 })
      selectProgress.value = withTiming(0, { duration: 90 })
    }
  }, [aiProgress, open, plusTurn, reduceMotion, selectProgress])

  // Android back closes the action list before it leaves the screen.
  useEffect(() => {
    if (!open) return
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      setOpen(false)
      return true
    })
    return () => subscription.remove()
  }, [open])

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
        .enabled(!locked && !open)
        .minDistance(TAP_SLOP_PX)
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
      open,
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
  const plusStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${plusTurn.value * 45}deg` }],
  }))
  const aiStyle = useAnimatedStyle(() => ({
    opacity: aiProgress.value,
    transform: [
      { translateY: (1 - aiProgress.value) * 12 },
      { scale: 0.9 + aiProgress.value * 0.1 },
    ],
  }))
  const selectStyle = useAnimatedStyle(() => ({
    opacity: selectProgress.value,
    transform: [
      { translateY: (1 - selectProgress.value) * 12 },
      { scale: 0.9 + selectProgress.value * 0.1 },
    ],
  }))

  if (!loaded) return null

  const alignRight = anchorSide === 'right'

  function runAction(action: () => void): void {
    setOpen(false)
    action()
  }

  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      {open ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close library actions"
          style={StyleSheet.absoluteFill}
          onPress={() => setOpen(false)}
        />
      ) : null}
      <GestureDetector gesture={pan}>
        <Animated.View style={[styles.fabAnchor, fabStyle]}>
          <Animated.View
            pointerEvents={open ? 'auto' : 'none'}
            accessibilityElementsHidden={!open}
            importantForAccessibility={open ? 'auto' : 'no-hide-descendants'}
            style={[
              styles.menu,
              menuBelow ? { top: FAB_SIZE + 8, bottom: 'auto', flexDirection: 'column' } : null,
              alignRight ? { right: 0, alignItems: 'flex-end' } : { left: 0, alignItems: 'flex-start' },
            ]}
          >
            <Animated.View style={aiStyle}>
              <Pressable
                accessibilityRole="button"
                onPress={() => runAction(onAddAi)}
                style={({ pressed }) => [
                  styles.action,
                  {
                    backgroundColor: theme.colors.surface,
                    borderColor: theme.colors.border,
                    shadowColor: theme.mode === 'dark' ? '#000000' : '#14161e',
                    opacity: pressed ? 0.86 : 1,
                  },
                ]}
              >
                <Sparkle size={20} weight="bold" color={theme.colors.text} />
                <AppText size="base" weight="600">
                  Add with AI
                </AppText>
              </Pressable>
            </Animated.View>
            {onAddManual ? (
              <Animated.View style={selectStyle}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => runAction(onAddManual)}
                  style={({ pressed }) => [
                    styles.action,
                    {
                      backgroundColor: theme.colors.surface,
                      borderColor: theme.colors.border,
                      shadowColor: theme.mode === 'dark' ? '#000000' : '#14161e',
                      opacity: pressed ? 0.86 : 1,
                    },
                  ]}
                >
                  <PencilSimple size={20} color={theme.colors.text} />
                  <AppText size="base" weight="600">
                    Add a word
                  </AppText>
                </Pressable>
              </Animated.View>
            ) : null}
            {hasWords ? (
              <Animated.View style={selectStyle}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => runAction(onSelect)}
                  style={({ pressed }) => [
                    styles.action,
                    {
                      backgroundColor: theme.colors.surface,
                      borderColor: theme.colors.border,
                      shadowColor: theme.mode === 'dark' ? '#000000' : '#14161e',
                      opacity: pressed ? 0.86 : 1,
                    },
                  ]}
                >
                  <SquaresFour size={20} color={theme.colors.text} />
                  <AppText size="base" weight="600">
                    Select
                  </AppText>
                </Pressable>
              </Animated.View>
            ) : null}
          </Animated.View>

          <AnimatedPressable
            accessibilityRole="button"
            accessibilityLabel={open ? 'Close actions' : 'Add words or select'}
            accessibilityState={{ expanded: open }}
            onPress={() => setOpen((value) => !value)}
            onPressIn={() => {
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
            <Animated.View style={plusStyle}>
              <Plus size={26} color={theme.colors.onAccent} weight="bold" />
            </Animated.View>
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
  menu: {
    position: 'absolute',
    bottom: FAB_SIZE + 8,
    width: MENU_WIDTH,
    flexDirection: 'column-reverse',
    gap: 8,
  },
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 999,
    borderWidth: 1,
    paddingVertical: 10,
    paddingLeft: 16,
    paddingRight: 20,
    shadowOpacity: 0.18,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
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

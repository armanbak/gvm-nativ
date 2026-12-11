import { useEffect, type ReactNode } from 'react'
import type { StyleProp, ViewStyle } from 'react-native'
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from 'react-native-reanimated'
import { useApp } from '@/state/app-provider'

export const EASE_OUT_EXPO = Easing.bezier(0.22, 1, 0.36, 1)

/**
 * One soft rise-and-fade when a component first mounts. Only `opacity` and
 * `transform` move, so the animation runs on the UI thread and never touches
 * layout. `index` staggers a list's first screenful; the delay is capped so
 * items further down never wait noticeably (or animate mid-scroll for long).
 */
export function FadeInUp({
  children,
  index = 0,
  distance = 14,
  duration = 340,
  animate = true,
  style,
}: {
  children: ReactNode
  index?: number
  distance?: number
  duration?: number
  /** False for items deep in a list: they mount mid-scroll, not on entry. */
  animate?: boolean
  style?: StyleProp<ViewStyle>
}) {
  const { theme } = useApp()
  const reduced = theme.motion === 'reduced' || !animate
  const progress = useSharedValue(reduced ? 1 : 0)
  useEffect(() => {
    if (reduced) {
      progress.value = 1
      return
    }
    progress.value = withDelay(
      Math.min(index, 6) * 45,
      withTiming(1, { duration, easing: EASE_OUT_EXPO }),
    )
  }, [progress, reduced, index, duration])
  const animated = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [
      { translateY: (1 - progress.value) * distance },
      { scale: 0.995 + progress.value * 0.005 },
    ],
  }))
  return (
    <Animated.View style={[animated, style]}>{children}</Animated.View>
  )
}

/** A gentle opacity pulse for one container (skeletons). One shared value
 *  for many placeholder blocks, never one per block. */
export function Pulse({
  children,
  style,
}: {
  children: ReactNode
  style?: StyleProp<ViewStyle>
}) {
  const { theme } = useApp()
  const reduced = theme.motion === 'reduced'
  const opacity = useSharedValue(1)
  useEffect(() => {
    if (reduced) {
      opacity.value = 1
      return
    }
    opacity.value = withRepeat(
      withTiming(0.55, { duration: 750, easing: Easing.inOut(Easing.ease) }),
      -1,
      true,
    )
    return () => {
      opacity.value = 1
    }
  }, [opacity, reduced])
  const animated = useAnimatedStyle(() => ({ opacity: opacity.value }))
  return <Animated.View style={[animated, style]}>{children}</Animated.View>
}

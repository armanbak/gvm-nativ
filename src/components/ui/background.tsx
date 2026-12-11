import { useEffect, useMemo } from 'react'
import { StyleSheet, View, useWindowDimensions } from 'react-native'
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated'
import Svg, { Circle, Defs, LinearGradient as SvgLinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg'
import { useApp } from '@/state/app-provider'
import type { Theme } from '@/theme/tokens'

interface Blob {
  cx: number
  cy: number
  r: number
  color: string
  opacity: number
}

function blobsFor(theme: Theme, width: number, height: number): Blob[] {
  const { accent, accentStrong, das, die, star, warning } = theme.colors
  const style = theme.background.style
  const i = theme.background.intensity
  const dark = theme.mode === 'dark'
  const base = dark ? 0.5 : 0.38
  const w = width
  const h = height

  switch (style) {
    case 'aura':
      return [
        { cx: w * 0.18, cy: h * 0.08, r: w * 0.85, color: accent, opacity: base * 0.55 * i },
        { cx: w * 0.9, cy: h * 0.25, r: w * 0.75, color: das, opacity: base * 0.4 * i },
        { cx: w * 0.5, cy: h * 0.95, r: w * 0.9, color: accentStrong, opacity: base * 0.34 * i },
      ]
    case 'mesh':
      return [
        { cx: w * 0.05, cy: h * 0.05, r: w * 0.7, color: accent, opacity: base * 0.5 * i },
        { cx: w * 0.95, cy: h * 0.15, r: w * 0.65, color: die, opacity: base * 0.34 * i },
        { cx: w * 0.2, cy: h * 0.85, r: w * 0.7, color: das, opacity: base * 0.32 * i },
        { cx: w * 1.0, cy: h * 0.9, r: w * 0.75, color: star, opacity: base * 0.22 * i },
      ]
    case 'sunset':
      return [
        { cx: w * 0.5, cy: h * 1.02, r: w * 1.0, color: '#ff9a62', opacity: base * 0.5 * i },
        { cx: w * 0.15, cy: h * 0.7, r: w * 0.7, color: '#ff6f91', opacity: base * 0.3 * i },
        { cx: w * 0.9, cy: h * 0.05, r: w * 0.6, color: warning, opacity: base * 0.18 * i },
      ]
    case 'aurora':
      return [
        { cx: w * 0.2, cy: h * 0.2, r: w * 0.8, color: '#42d6a4', opacity: base * 0.38 * i },
        { cx: w * 0.85, cy: h * 0.4, r: w * 0.7, color: '#4f8df7', opacity: base * 0.32 * i },
        { cx: w * 0.45, cy: h * 0.95, r: w * 0.9, color: '#8b5cf6', opacity: base * 0.26 * i },
      ]
    case 'lagoon':
      return [
        { cx: w * 0.1, cy: h * 0.1, r: w * 0.8, color: '#45c7d8', opacity: base * 0.38 * i },
        { cx: w * 0.95, cy: h * 0.6, r: w * 0.8, color: '#2f7fc1', opacity: base * 0.32 * i },
      ]
    case 'dawn':
      return [
        { cx: w * 0.2, cy: h * 0.0, r: w * 0.85, color: '#ffb08a', opacity: base * 0.42 * i },
        { cx: w * 0.85, cy: h * 0.25, r: w * 0.7, color: '#ff8fa8', opacity: base * 0.28 * i },
      ]
    case 'dusk':
      return [
        { cx: w * 0.85, cy: h * 0.95, r: w * 0.9, color: '#7a58b8', opacity: base * 0.4 * i },
        { cx: w * 0.1, cy: h * 0.8, r: w * 0.7, color: '#4f5fa8', opacity: base * 0.3 * i },
      ]
    case 'sakura':
      return [
        { cx: w * 0.15, cy: h * 0.12, r: w * 0.75, color: '#f5a8c0', opacity: base * 0.4 * i },
        { cx: w * 0.9, cy: h * 0.75, r: w * 0.8, color: '#e58aa0', opacity: base * 0.28 * i },
      ]
    case 'nebula':
      return [
        { cx: w * 0.15, cy: h * 0.15, r: w * 0.8, color: '#7c3aed', opacity: base * 0.5 * i },
        { cx: w * 0.9, cy: h * 0.5, r: w * 0.75, color: '#db2777', opacity: base * 0.3 * i },
        { cx: w * 0.45, cy: h * 0.9, r: w * 0.8, color: '#2563eb', opacity: base * 0.3 * i },
      ]
    case 'forest-mist':
      return [
        { cx: w * 0.25, cy: h * 0.2, r: w * 0.85, color: '#4fae86', opacity: base * 0.35 * i },
        { cx: w * 0.9, cy: h * 0.8, r: w * 0.8, color: '#2f8f63', opacity: base * 0.26 * i },
      ]
    default:
      return []
  }
}

/** The decorative layer behind every pane: flat, aura, mesh, pattern or scene. */
export function BackgroundLayer() {
  const { theme } = useApp()
  const { width, height } = useWindowDimensions()
  const { style, intensity, animated: drift } = theme.background
  const blobs = useMemo(() => blobsFor(theme, width, height), [theme, width, height])
  const ink = theme.colors.text
  const patterns = style === 'paper' || style === 'grid' || style === 'dots' || style === 'linen'

  // Optional slow drift: one transform on the whole layer (GPU), never a
  // re-render of the gradients. Off unless the user enabled it.
  const driftOn = drift && theme.motion !== 'reduced' && blobs.length > 0
  const driftProgress = useSharedValue(0)
  useEffect(() => {
    if (!driftOn) {
      driftProgress.value = 0
      return
    }
    driftProgress.value = withRepeat(
      withTiming(1, { duration: 26000, easing: Easing.inOut(Easing.ease) }),
      -1,
      true,
    )
    return () => {
      driftProgress.value = 0
    }
  }, [driftOn, driftProgress])
  const driftStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: (driftProgress.value - 0.5) * 22 },
      { translateY: (driftProgress.value - 0.5) * 30 },
      { scale: 1.07 },
    ],
  }))

  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: theme.colors.bg }]}>
      {blobs.length > 0 && (
        <Animated.View style={[StyleSheet.absoluteFill, driftStyle]}>
        <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
          <Defs>
            {blobs.map((blob, index) => (
              <RadialGradient key={index} id={`blob-${index}`} cx="50%" cy="50%" r="50%">
                <Stop offset="0%" stopColor={blob.color} stopOpacity={blob.opacity} />
                <Stop offset="100%" stopColor={blob.color} stopOpacity={0} />
              </RadialGradient>
            ))}
            {(style === 'grid' || style === 'linen') && (
              <SvgLinearGradient id="fade" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0%" stopColor={ink} stopOpacity={0.07 * intensity} />
                <Stop offset="70%" stopColor={ink} stopOpacity={0.015 * intensity} />
                <Stop offset="100%" stopColor={ink} stopOpacity={0} />
              </SvgLinearGradient>
            )}
          </Defs>
          {blobs.map((blob, index) => (
            <Circle
              key={index}
              cx={blob.cx}
              cy={blob.cy}
              r={blob.r}
              fill={`url(#blob-${index})`}
            />
          ))}
          {style === 'grid' &&
            Array.from({ length: 22 }).map((_, i) => (
              <Rect
                key={`gv-${i}`}
                x={i * 32}
                y={0}
                width={1}
                height={height}
                fill={ink}
                opacity={0.04 * intensity}
              />
            ))}
          {style === 'grid' &&
            Array.from({ length: 52 }).map((_, i) => (
              <Rect
                key={`gh-${i}`}
                x={0}
                y={i * 32}
                width={width}
                height={1}
                fill={ink}
                opacity={0.04 * intensity}
              />
            ))}
          {style === 'dots' &&
            Array.from({ length: 24 }).map((_, row) =>
              Array.from({ length: 14 }).map((__, col) => (
                <Circle
                  key={`${row}-${col}`}
                  cx={14 + col * 28}
                  cy={14 + row * 28}
                  r={1.3}
                  fill={ink}
                  opacity={0.09 * intensity}
                />
              )),
            )}
          {style === 'linen' &&
            Array.from({ length: 26 }).map((_, i) => (
              <Rect
                key={`lv-${i}`}
                x={i * 24}
                y={-20}
                width={1}
                height={height + 40}
                fill={ink}
                opacity={0.025 * intensity}
                transform={`rotate(18 ${i * 24} 0)`}
              />
            ))}
        </Svg>
        </Animated.View>
      )}

      {style === 'paper' && (
        <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
          <Defs>
            <SvgLinearGradient id="paperFade" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0%" stopColor={theme.colors.surface2} stopOpacity={0.5 * intensity} />
              <Stop offset="100%" stopColor={theme.colors.bg} stopOpacity={0} />
            </SvgLinearGradient>
          </Defs>
          <Rect width={width} height={height} fill="url(#paperFade)" />
        </Svg>
      )}
      {patterns && (
        <View
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'transparent',
          }}
        />
      )}
    </View>
  )
}

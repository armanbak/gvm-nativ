import { useContext, type ReactNode } from 'react'
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native'
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated'
import { IconContext } from 'phosphor-react-native'
import { useApp } from '@/state/app-provider'
import { AppText, type FontWeightChoice } from './text'

export type ButtonVariant = 'primary' | 'soft' | 'outline' | 'ghost' | 'danger'

interface ButtonProps {
  children?: ReactNode
  title?: string
  onPress?: () => void
  variant?: ButtonVariant
  icon?: ReactNode
  /** Render the icon after the label (web text-links like "Manage →"). */
  iconAfter?: boolean
  disabled?: boolean
  loading?: boolean
  full?: boolean
  small?: boolean
  style?: StyleProp<ViewStyle>
  accessibilityLabel?: string
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable)

/** The one button shell, matching the web's primary/soft/outline/ghost/danger set. */
export function Button({
  children,
  title,
  onPress,
  variant = 'outline',
  icon,
  iconAfter = false,
  disabled = false,
  loading = false,
  full = false,
  small = false,
  style,
  accessibilityLabel,
}: ButtonProps) {
  const { theme } = useApp()
  const iconContext = useContext(IconContext)
  const scale = useSharedValue(1)
  const reduce = theme.motion === 'reduced'
  const animated = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }))
  const palette = {
    primary: {
      background: theme.colors.accent,
      border: theme.colors.accent,
      color: theme.colors.onAccent,
    },
    soft: {
      background: theme.colors.accentSoft,
      // Neutral border like outline/inputs: an accent-tinted border read as
      // a brighter, coloured edge next to the neutral ones in gray themes.
      border: theme.colors.border,
      color: theme.colors.accentStrong,
    },
    outline: {
      background: theme.colors.surface,
      border: theme.colors.borderStrong,
      color: theme.colors.text,
    },
    ghost: {
      background: 'transparent',
      border: 'transparent',
      color: theme.colors.textMuted,
    },
    danger: {
      background: theme.colors.dangerStrong,
      border: theme.colors.dangerStrong,
      color: '#ffffff',
    },
  }[variant]
  const height = small
    ? Math.min(theme.layout.controlH, Math.max(36, theme.layout.controlH - 4))
    : theme.layout.controlH
  const shadow =
    variant === 'primary'
      ? {
          shadowColor: theme.colors.accent,
          shadowOpacity: theme.mode === 'dark' ? 0.38 : 0.22,
          shadowRadius: 10,
          shadowOffset: { width: 0, height: 3 },
          elevation: 2,
        }
      : variant === 'danger'
        ? {
            shadowColor: theme.colors.dangerStrong,
            shadowOpacity: theme.mode === 'dark' ? 0.38 : 0.2,
            shadowRadius: 10,
            shadowOffset: { width: 0, height: 3 },
            elevation: 2,
          }
        : null
  const content = children ?? (
    <AppText
      size={small ? 'sm' : 'base'}
      weight="600"
      color={palette.color}
      numberOfLines={1}
      style={{ marginTop: -1 }}
    >
      {title}
    </AppText>
  )
  return (
    <AnimatedPressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ disabled: disabled || loading }}
      disabled={disabled || loading}
      onPress={onPress}
      onPressIn={() => {
        if (!reduce) scale.set(withTiming(0.97, { duration: 90 }))
      }}
      onPressOut={() => {
        if (!reduce) scale.set(withSpring(1, { damping: 18, stiffness: 420 }))
      }}
      style={[
        styles.base,
        {
          height,
          paddingHorizontal: small ? Math.max(10, theme.layout.controlPx - 4) : theme.layout.controlPx,
          borderRadius: theme.radius.control,
          backgroundColor: palette.background,
          // Disabled buttons drop their border entirely (a faded outline
          // lingering at 45% opacity read as a stray coloured edge).
          borderColor: disabled ? 'transparent' : palette.border,
          opacity: disabled ? 0.45 : 1,
          alignSelf: full ? 'stretch' : 'flex-start',
        },
        shadow,
        animated,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={palette.color} />
      ) : (
        <IconContext.Provider value={{ ...iconContext, color: palette.color }}>
          <View style={styles.inner}>
            {iconAfter ? (
              <>
                {content}
                {icon}
              </>
            ) : (
              <>
                {icon}
                {content}
              </>
            )}
          </View>
        </IconContext.Provider>
      )}
    </AnimatedPressable>
  )
}

interface IconButtonProps {
  icon: ReactNode
  onPress?: () => void
  accessibilityLabel: string
  active?: boolean
  size?: number
  style?: StyleProp<ViewStyle>
}

export function IconButton({ icon, onPress, accessibilityLabel, active, size, style }: IconButtonProps) {
  const { theme } = useApp()
  const dimension = size ?? theme.layout.controlH
  const scale = useSharedValue(1)
  const reduce = theme.motion === 'reduced'
  const animated = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }))
  return (
    <AnimatedPressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      onPressIn={() => {
        if (!reduce) scale.set(withTiming(0.94, { duration: 90 }))
      }}
      onPressOut={() => {
        if (!reduce) scale.set(withSpring(1, { damping: 18, stiffness: 420 }))
      }}
      style={[
        {
          width: dimension,
          height: dimension,
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: theme.radius.control,
          backgroundColor: active ? theme.colors.accentSoft : 'transparent',
        },
        animated,
        style,
      ]}
    >
      {icon}
    </AnimatedPressable>
  )
}

export function Chip({
  label,
  active = false,
  onPress,
  color,
  icon,
  accessibilityLabel,
  large = false,
}: {
  label: ReactNode
  active?: boolean
  onPress?: () => void
  color?: string
  icon?: ReactNode
  accessibilityLabel?: string
  /** Scope-rail size (web chipClass): 36px tall, 14px text, surface ground. */
  large?: boolean
}) {
  const { theme } = useApp()
  const iconContext = useContext(IconContext)
  const foreground = active ? color ?? theme.colors.accentStrong : theme.colors.textMuted
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      hitSlop={onPress ? { top: 8, bottom: 8, left: 4, right: 4 } : undefined}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: large ? 8 : 4,
        minHeight: large ? 36 : 24,
        paddingHorizontal: large ? 12 : 10,
        paddingVertical: large ? 7 : 2,
        borderRadius: 999,
        borderWidth: 1,
        borderColor: active
          ? large
            ? 'transparent'
            : color
              ? withAlpha(color, 0.35)
              : theme.colors.borderStrong
          : theme.colors.border,
        backgroundColor: active
          ? withAlpha(color ?? theme.colors.accent, theme.mode === 'dark' ? 0.18 : 0.12)
          : large
            ? theme.colors.surface
            : theme.colors.surface2,
        opacity: pressed ? 0.75 : 1,
      })}
    >
      <IconContext.Provider value={{ ...iconContext, color: foreground }}>
        {icon}
        {typeof label === 'string' || typeof label === 'number' ? (
          <AppText size={large ? 'sm' : 'xs'} weight="600" color={foreground}>
            {label}
          </AppText>
        ) : (
          // A View label (dot + name) must not be wrapped in Text: on Android
          // a View inside Text does not lay out, so the chip rendered empty.
          label
        )}
      </IconContext.Provider>
    </Pressable>
  )
}

export function Badge({
  children,
  color,
  weight = '600',
}: {
  children: ReactNode
  color?: string
  weight?: FontWeightChoice
}) {
  const { theme } = useApp()
  return (
    <View
      style={{
        paddingHorizontal: 8,
        paddingVertical: 2,
        borderRadius: 999,
        backgroundColor: withAlpha(color ?? theme.colors.accent, theme.mode === 'dark' ? 0.2 : 0.12),
      }}
    >
      <AppText size="xs" weight={weight} color={color ?? theme.colors.accentStrong}>
        {children}
      </AppText>
    </View>
  )
}

function withAlpha(hex: string, alpha: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex)
  if (!m) return hex
  const n = Number.parseInt(m[1]!, 16)
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`
}

const styles = StyleSheet.create({
  base: {
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inner: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
})

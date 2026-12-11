import { useEffect, useState, type ReactNode } from 'react'
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native'
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'
import { CaretDown, Check, MagnifyingGlass } from 'phosphor-react-native'
import { useApp } from '@/state/app-provider'
import { fontFamily as resolveFontFamily } from '@/theme/fonts'
import { AppText, type TextSize } from './text'
import { Sheet } from './overlay'

export function labelStyle(size: TextSize = 'sm') {
  return size
}

interface FieldShellProps {
  label?: string
  error?: string
  children: ReactNode
  style?: StyleProp<ViewStyle>
}

export function FieldShell({ label, error, children, style }: FieldShellProps) {
  const { theme } = useApp()
  return (
    <View style={[{ marginBottom: 12 }, style]}>
      {label ? (
        <AppText
          size="xs"
          weight="700"
          muted
          style={{ marginBottom: 6, letterSpacing: 0.9, textTransform: 'uppercase' }}
        >
          {label}
        </AppText>
      ) : null}
      {children}
      {error ? (
        <AppText size="base" color={theme.colors.danger} style={{ marginTop: 4 }}>
          {error}
        </AppText>
      ) : null}
    </View>
  )
}

interface InputProps extends Omit<TextInputProps, 'style'> {
  label?: string
  error?: string
  style?: StyleProp<ViewStyle>
  right?: ReactNode
  /** Minimum height of the bordered box itself (used by TextArea). */
  minHeight?: number
}

export function Input({ label, error, style, right, minHeight, onFocus, onBlur, ...rest }: InputProps) {
  const { theme, settings } = useApp()
  const [focused, setFocused] = useState(false)
  return (
    <FieldShell label={label} error={error} style={style}>
      <View
        style={[
          styles.inputWrap,
          {
            backgroundColor: theme.colors.surface,
            borderRadius: theme.radius.control,
            minHeight: minHeight ?? theme.layout.controlH,
          },
          // A tall multiline box keeps its text at the top instead of centred.
          rest.multiline ? { alignItems: 'flex-start' as const } : null,
          // Do not add elevation here: on Android, changing elevation when the
          // input gains focus makes the EditText lose focus and closes the IME.
          // The accent border below is the Android focus treatment.
          focused && Platform.OS === 'ios'
            ? {
                shadowColor: theme.colors.accent,
                shadowOpacity: theme.mode === 'dark' ? 0.3 : 0.18,
                shadowRadius: 8,
                shadowOffset: { width: 0, height: 0 },
              }
            : null,
        ]}
      >
        <View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            {
              borderWidth: 1,
              borderRadius: theme.radius.control,
              borderColor: error
                ? theme.colors.danger
                : focused
                  ? withAlpha(theme.colors.accent, 0.56)
                  : theme.colors.border,
            },
          ]}
        />
        <TextInput
          {...rest}
          onFocus={(event) => {
            setFocused(true)
            onFocus?.(event)
          }}
          onBlur={(event) => {
            setFocused(false)
            onBlur?.(event)
          }}
          placeholderTextColor={withAlpha(theme.colors.textMuted, 0.78)}
          selectionColor={withAlpha(theme.colors.accent, 0.18)}
          style={{
            flex: 1,
            minWidth: 0,
            color: theme.colors.text,
            fontSize: Math.round(15 * theme.font.textScale * theme.font.scale),
            paddingHorizontal: theme.layout.fieldPx,
            paddingVertical: 10,
            fontFamily: resolveFontFamily(
              theme.classic ? 'inter' : settings.fontFamily,
              Number(theme.font.uiWeight),
            ),
            fontWeight: undefined,
          }}
        />
        {right ? <View style={{ paddingRight: 8 }}>{right}</View> : null}
      </View>
    </FieldShell>
  )
}

interface TextAreaProps extends InputProps {
  minHeight?: number
}

export function TextArea({ minHeight = 100, style, ...rest }: TextAreaProps) {
  return <Input {...rest} multiline textAlignVertical="top" minHeight={minHeight} style={style} />
}

export interface Option {
  value: string
  label: string
  description?: string
}

interface SelectProps {
  label?: string
  value: string
  options: Option[]
  onChange: (value: string) => void
  placeholder?: string
  searchable?: boolean
  disabled?: boolean
  style?: StyleProp<ViewStyle>
}

export function Select({
  label,
  value,
  options,
  onChange,
  placeholder = 'Choose…',
  searchable = false,
  disabled = false,
  style,
}: SelectProps) {
  const { theme } = useApp()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const current = options.find((option) => option.value === value)
  const filtered = query.trim()
    ? options.filter((option) =>
        `${option.label} ${option.description ?? ''}`.toLowerCase().includes(query.trim().toLowerCase()),
      )
    : options
  return (
    <FieldShell label={label} style={style}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        disabled={disabled}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [
          styles.select,
          {
            backgroundColor: theme.colors.surface,
            borderColor: theme.colors.border,
            borderRadius: theme.radius.control,
            minHeight: theme.layout.controlH,
            paddingHorizontal: theme.layout.fieldPx,
            opacity: disabled ? 0.5 : pressed ? 0.8 : 1,
          },
        ]}
      >
        <AppText size="base" muted={!current} numberOfLines={1} style={{ flex: 1 }}>
          {current?.label ?? placeholder}
        </AppText>
        <CaretDown size={16} color={theme.colors.textMuted} />
      </Pressable>
      <Sheet visible={open} onClose={() => setOpen(false)} title={label ?? 'Choose'}>
        {searchable ? (
          <View
            style={[
              styles.search,
              { borderColor: theme.colors.border, backgroundColor: theme.colors.surface2, borderRadius: theme.radius.control },
            ]}
          >
            <MagnifyingGlass size={16} color={theme.colors.textMuted} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search"
              placeholderTextColor={theme.colors.textMuted}
              style={{ flex: 1, color: theme.colors.text, paddingVertical: 8, fontSize: 15 }}
            />
          </View>
        ) : null}
        {filtered.map((option) => {
          const active = option.value === value
          return (
            <Pressable
              key={option.value}
              onPress={() => {
                onChange(option.value)
                setOpen(false)
                setQuery('')
              }}
              style={({ pressed }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                gap: 10,
                paddingVertical: 11,
                paddingHorizontal: 8,
                borderRadius: theme.radius.control,
                backgroundColor: active
                  ? theme.colors.accentSoft
                  : pressed
                    ? theme.colors.surface2
                    : 'transparent',
              })}
            >
              <View style={{ flex: 1, minWidth: 0 }}>
                <AppText size="base" weight={active ? '600' : '400'} color={active ? theme.colors.accentStrong : undefined}>
                  {option.label}
                </AppText>
                {option.description ? (
                  <AppText size="sm" muted>
                    {option.description}
                  </AppText>
                ) : null}
              </View>
              {active ? <Check size={18} color={theme.colors.accentStrong} weight="bold" /> : null}
            </Pressable>
          )
        })}
      </Sheet>
    </FieldShell>
  )
}

interface ToggleProps {
  label?: string
  checked: boolean
  onChange: (checked: boolean) => void
  disabled?: boolean
}

export function Toggle({ label, checked, onChange, disabled }: ToggleProps) {
  const { theme } = useApp()
  const progress = useSharedValue(checked ? 1 : 0)
  const reduce = theme.motion === 'reduced'
  useEffect(() => {
    progress.value = reduce
      ? checked
        ? 1
        : 0
      : withTiming(checked ? 1 : 0, {
          duration: 180,
          easing: Easing.bezier(0.22, 1, 0.36, 1),
        })
  }, [checked, progress, reduce])
  const knob = useAnimatedStyle(() => ({
    transform: [{ translateX: progress.value * 20 }],
  }))
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked, disabled }}
      disabled={disabled}
      onPress={() => onChange(!checked)}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
        width: '100%',
        paddingHorizontal: 12,
        paddingVertical: 10,
        borderWidth: 1,
        borderColor: theme.colors.border,
        borderRadius: theme.radius.control,
        backgroundColor: theme.colors.surface,
        opacity: disabled ? 0.5 : pressed ? 0.85 : 1,
      })}
    >
      <View style={{ flex: 1, minWidth: 0 }}>
        {label ? (
          <AppText size="md" weight={theme.font.uiWeight}>
            {label}
          </AppText>
        ) : null}
      </View>
      <View
        style={{
          width: 44,
          height: 24,
          borderRadius: 999,
          backgroundColor: checked ? theme.colors.accent : theme.colors.border,
        }}
      >
        <Animated.View
          style={[
            {
              position: 'absolute',
              left: 2,
              top: 2,
              width: 20,
              height: 20,
              borderRadius: 999,
              backgroundColor: '#ffffff',
              shadowColor: '#000',
              shadowOpacity: 0.18,
              shadowRadius: 2,
              shadowOffset: { width: 0, height: 1 },
              elevation: 1,
            },
            knob,
          ]}
        />
      </View>
    </Pressable>
  )
}

export interface SegmentOptionItem {
  value: string
  label: string
  icon?: ReactNode
}

interface SegmentedProps {
  options: SegmentOptionItem[]
  value: string
  onChange: (value: string) => void
  /** Horizontal scrolling for long option sets. */
  scroll?: boolean
  label?: string
  /**
   * `accent` is the web SegmentedControl (accent pill, on-accent text).
   * `surface` is the quiet watch search-type switch (surface pill on surface-2).
   */
  variant?: 'accent' | 'surface'
}

function SegmentOption({
  option,
  active,
  onPress,
  variant,
  paddingHorizontal,
}: {
  option: SegmentOptionItem
  active: boolean
  onPress: () => void
  variant: 'accent' | 'surface'
  paddingHorizontal: number
}) {
  const { theme } = useApp()
  const progress = useSharedValue(active ? 1 : 0)
  const reduce = theme.motion === 'reduced'
  useEffect(() => {
    progress.value = active
      ? reduce
        ? 1
        : withTiming(1, { duration: 200, easing: Easing.bezier(0.22, 1, 0.36, 1) })
      : 0
  }, [active, progress, reduce])
  const pill = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ scale: 0.92 + progress.value * 0.08 }],
  }))
  const radius = theme.classic ? 9 : 999
  const pillBg = theme.classic
    ? theme.colors.surface
    : variant === 'accent'
      ? theme.colors.accent
      : theme.colors.surface
  const textColor = theme.classic
    ? active
      ? theme.colors.accentStrong
      : theme.colors.textMuted
    : variant === 'accent'
      ? active
        ? theme.colors.onAccent
        : theme.colors.textMuted
      : active
        ? theme.colors.text
        : theme.colors.textMuted
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={{
        minHeight: 36,
        paddingHorizontal,
        justifyContent: 'center',
        borderRadius: radius,
      }}
    >
      {active ? (
        <Animated.View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            {
              borderRadius: radius,
              backgroundColor: pillBg,
              shadowColor: '#000',
              shadowOpacity: 0.08,
              shadowRadius: 4,
              shadowOffset: { width: 0, height: 1 },
            },
            pill,
          ]}
        />
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        {option.icon}
        <AppText size="sm" weight="600" color={textColor}>
          {option.label}
        </AppText>
      </View>
    </Pressable>
  )
}

export function SegmentedControl({
  options,
  value,
  onChange,
  scroll = true,
  label,
  variant = 'accent',
}: SegmentedProps) {
  const { theme } = useApp()
  const { width } = useWindowDimensions()
  const paddingHorizontal = width >= 640 ? 14 : 10
  const content = options.map((option) => (
    <SegmentOption
      key={option.value}
      option={option}
      active={option.value === value}
      onPress={() => onChange(option.value)}
      variant={variant}
      paddingHorizontal={paddingHorizontal}
    />
  ))
  const containerStyle = theme.classic
    ? {
        borderRadius: theme.radius.control,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface2,
      }
    : variant === 'accent'
      ? {
          borderRadius: 999,
          borderColor: withAlpha(theme.colors.border, 0.8),
          backgroundColor: withAlpha(theme.colors.surface2, 0.7),
        }
      : {
          borderRadius: 999,
          borderColor: theme.colors.border,
          backgroundColor: theme.colors.surface2,
        }
  return (
    <View
      accessibilityLabel={label}
      style={{
        alignSelf: 'flex-start',
        maxWidth: '100%',
        borderWidth: 1,
        overflow: 'hidden',
        ...containerStyle,
      }}
    >
      {scroll ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ flexGrow: 0 }}
          contentContainerStyle={{ flexDirection: 'row', alignItems: 'center', gap: 4, padding: 4 }}
        >
          {content}
        </ScrollView>
      ) : (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 4,
            padding: 4,
          }}
        >
          {content}
        </View>
      )}
    </View>
  )
}

interface SliderProps {
  label?: string
  value: number
  min: number
  max: number
  step?: number
  onChange: (value: number) => void
}

/** Web-style range slider (accent fill, round thumb) for settings values. */
export function Slider({ label, value, min, max, step = 1, onChange }: SliderProps) {
  const { theme } = useApp()
  const [trackWidth, setTrackWidth] = useState(0)
  const progress = Math.min(1, Math.max(0, (value - min) / (max - min || 1)))
  const commit = (x: number) => {
    if (trackWidth <= 0) return
    const ratio = Math.min(1, Math.max(0, x / trackWidth))
    const raw = min + ratio * (max - min)
    const snapped = Math.round(raw / step) * step
    onChange(Math.min(max, Math.max(min, snapped)))
  }
  return (
    <View
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ min, max, now: value }}
      onLayout={(event) => setTrackWidth(event.nativeEvent.layout.width)}
      // A plain responder keeps this inside scrolling sheets without extra deps.
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderGrant={(event) => commit(event.nativeEvent.locationX)}
      onResponderMove={(event) => commit(event.nativeEvent.locationX)}
      style={{ height: 28, justifyContent: 'center' }}
    >
      <View
        style={{
          height: 4,
          borderRadius: 999,
          backgroundColor: withAlpha(theme.colors.text, 0.14),
        }}
      >
        <View
          style={{
            height: '100%',
            width: `${progress * 100}%`,
            borderRadius: 999,
            backgroundColor: theme.colors.accent,
          }}
        />
      </View>
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          left: progress * trackWidth - 7,
          width: 14,
          height: 14,
          borderRadius: 999,
          backgroundColor: theme.colors.surface,
          borderWidth: 2,
          borderColor: theme.colors.accent,
          shadowColor: '#000',
          shadowOpacity: 0.2,
          shadowRadius: 3,
          shadowOffset: { width: 0, height: 1 },
          elevation: 2,
        }}
      />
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
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  select: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
  },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    paddingHorizontal: 10,
    marginBottom: 8,
  },
})

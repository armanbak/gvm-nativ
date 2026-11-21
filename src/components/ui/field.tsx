import { useState, type ReactNode } from 'react'
import {
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native'
import { CaretDown, Check, MagnifyingGlass } from 'phosphor-react-native'
import { useApp } from '@/state/app-provider'
import { AppText, type TextSize } from './text'
import { Sheet } from './overlay'

export function labelStyle(size: TextSize = 'sm') {
  return size
}

interface FieldShellProps {
  label?: string
  help?: string
  error?: string
  children: ReactNode
  style?: StyleProp<ViewStyle>
}

export function FieldShell({ label, help, error, children, style }: FieldShellProps) {
  const { theme } = useApp()
  return (
    <View style={[{ marginBottom: 12 }, style]}>
      {label ? (
        <AppText size="sm" weight="600" style={{ marginBottom: 6 }}>
          {label}
        </AppText>
      ) : null}
      {children}
      {error ? (
        <AppText size="sm" color={theme.colors.danger} style={{ marginTop: 4 }}>
          {error}
        </AppText>
      ) : help ? (
        <AppText size="sm" muted style={{ marginTop: 4 }}>
          {help}
        </AppText>
      ) : null}
    </View>
  )
}

interface InputProps extends Omit<TextInputProps, 'style'> {
  label?: string
  help?: string
  error?: string
  style?: StyleProp<ViewStyle>
  right?: ReactNode
}

export function Input({ label, help, error, style, right, ...rest }: InputProps) {
  const { theme, settings } = useApp()
  const [focused, setFocused] = useState(false)
  return (
    <FieldShell label={label} help={help} error={error} style={style}>
      <View
        style={[
          styles.inputWrap,
          {
            backgroundColor: theme.colors.surface,
            borderColor: error
              ? theme.colors.danger
              : focused
                ? withAlpha(theme.colors.accent, 0.6)
                : theme.colors.border,
            borderRadius: theme.radius.control,
            minHeight: theme.layout.controlH,
            shadowColor: focused ? theme.colors.accent : 'transparent',
          },
        ]}
      >
        <TextInput
          {...rest}
          onFocus={(event) => {
            setFocused(true)
            rest.onFocus?.(event)
          }}
          onBlur={(event) => {
            setFocused(false)
            rest.onBlur?.(event)
          }}
          placeholderTextColor={withAlpha(theme.colors.textMuted, 0.78)}
          style={{
            flex: 1,
            minWidth: 0,
            color: theme.colors.text,
            fontSize: Math.round(15 * theme.font.textScale),
            paddingHorizontal: theme.layout.fieldPx,
            paddingVertical: 10,
            fontFamily: undefined,
            fontWeight: settings.fontWeight === 'regular' ? '400' : (settings.fontWeight as never),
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

export function TextArea({ minHeight = 100, ...rest }: TextAreaProps) {
  return <Input {...rest} multiline textAlignVertical="top" style={[{ minHeight }, rest.style]} />
}

export interface Option {
  value: string
  label: string
  description?: string
}

interface SelectProps {
  label?: string
  help?: string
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
  help,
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
    <FieldShell label={label} help={help} style={style}>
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
  description?: string
  checked: boolean
  onChange: (checked: boolean) => void
  disabled?: boolean
}

export function Toggle({ label, description, checked, onChange, disabled }: ToggleProps) {
  const { theme } = useApp()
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
        gap: 12,
        minHeight: 40,
        opacity: disabled ? 0.5 : pressed ? 0.8 : 1,
      })}
    >
      <View style={{ flex: 1, minWidth: 0 }}>
        {label ? (
          <AppText size="base" weight="500">
            {label}
          </AppText>
        ) : null}
        {description ? (
          <AppText size="sm" muted>
            {description}
          </AppText>
        ) : null}
      </View>
      <View
        style={{
          width: 44,
          height: 26,
          borderRadius: 999,
          padding: 3,
          alignItems: checked ? 'flex-end' : 'flex-start',
          backgroundColor: checked ? theme.colors.accent : theme.colors.borderStrong,
        }}
      >
        <View
          style={{
            width: 20,
            height: 20,
            borderRadius: 999,
            backgroundColor: checked ? theme.colors.onAccent : theme.colors.surface,
          }}
        />
      </View>
    </Pressable>
  )
}

interface SegmentedProps {
  options: { value: string; label: string }[]
  value: string
  onChange: (value: string) => void
  /** Horizontal scrolling for long option sets. */
  scroll?: boolean
  label?: string
}

export function SegmentedControl({ options, value, onChange, scroll = true, label }: SegmentedProps) {
  const { theme } = useApp()
  const content = options.map((option) => {
    const active = option.value === value
    return (
      <Pressable
        key={option.value}
        accessibilityRole="button"
        accessibilityState={{ selected: active }}
        onPress={() => onChange(option.value)}
        style={{
          paddingHorizontal: 12,
          paddingVertical: 7,
          borderRadius: Math.max(6, theme.radius.control - 4),
          backgroundColor: active ? theme.colors.surface : 'transparent',
          shadowColor: '#000',
          shadowOpacity: active ? 0.06 : 0,
          shadowRadius: 4,
          shadowOffset: { width: 0, height: 1 },
        }}
      >
        <AppText
          size="sm"
          weight={active ? '600' : '500'}
          color={active ? theme.colors.text : theme.colors.textMuted}
        >
          {option.label}
        </AppText>
      </Pressable>
    )
  })
  return (
    <View
      accessibilityLabel={label}
      style={{
        alignSelf: 'flex-start',
        maxWidth: '100%',
        borderRadius: theme.radius.control,
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface2,
        overflow: 'hidden',
      }}
    >
      {scroll ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ flexGrow: 0 }}
          contentContainerStyle={{ flexDirection: 'row', alignItems: 'center', gap: 2, padding: 3 }}
        >
          {content}
        </ScrollView>
      ) : (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 2,
            padding: 3,
          }}
        >
          {content}
        </View>
      )}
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
    borderWidth: 1,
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

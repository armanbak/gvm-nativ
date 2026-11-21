import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { Check, Minus, Plus } from 'phosphor-react-native'
import { useApp } from '@/state/app-provider'
import { AppText } from '@/components/ui/text'
import { Input, SegmentedControl, Toggle, type Option } from '@/components/ui/field'

/** Small settings primitives shared by every section. */

export function OptionRow({
  label,
  help,
  options,
  value,
  onChange,
  wrap = true,
}: {
  label: string
  help?: string
  options: Option[]
  value: string
  onChange: (value: string) => void
  wrap?: boolean
}) {
  return (
    <View style={{ gap: 6, marginBottom: 12 }}>
      <AppText size="sm" weight="600">
        {label}
      </AppText>
      <SegmentedControl
        options={options}
        value={value}
        onChange={onChange}
        label={label}
        scroll={!wrap}
      />
      {help ? (
        <AppText size="xs" muted>
          {help}
        </AppText>
      ) : null}
    </View>
  )
}

export function Stepper({
  label,
  value,
  min,
  max,
  step = 1,
  format,
  onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  format?: (value: number) => string
  onChange: (value: number) => void
}) {
  const { theme } = useApp()
  const clamp = (next: number) => Math.min(max, Math.max(min, next))
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginBottom: 10,
      }}
    >
      <AppText size="sm" weight="600" style={{ flex: 1 }}>
        {label}
      </AppText>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          borderWidth: 1,
          borderColor: theme.colors.border,
          borderRadius: theme.radius.control,
          backgroundColor: theme.colors.surface,
        }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Decrease ${label}`}
          disabled={value <= min}
          onPress={() => onChange(clamp(value - step))}
          style={{ width: 34, height: 32, alignItems: 'center', justifyContent: 'center', opacity: value <= min ? 0.35 : 1 }}
        >
          <Minus size={14} color={theme.colors.text} weight="bold" />
        </Pressable>
        <AppText size="sm" weight="600" style={{ minWidth: 52, textAlign: 'center' }}>
          {format ? format(value) : value}
        </AppText>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Increase ${label}`}
          disabled={value >= max}
          onPress={() => onChange(clamp(value + step))}
          style={{ width: 34, height: 32, alignItems: 'center', justifyContent: 'center', opacity: value >= max ? 0.35 : 1 }}
        >
          <Plus size={14} color={theme.colors.text} weight="bold" />
        </Pressable>
      </View>
    </View>
  )
}

export function ColorField({
  label,
  value,
  fallback,
  onChange,
}: {
  label: string
  value: string
  fallback: string
  onChange: (value: string) => void
}) {
  const { theme } = useApp()
  const [draft, setDraft] = useState(value)
  const shown = value || fallback
  return (
    <View style={{ gap: 4, marginBottom: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View
          style={{
            width: 24,
            height: 24,
            borderRadius: 12,
            backgroundColor: shown,
            borderWidth: 1,
            borderColor: theme.colors.borderStrong,
          }}
        />
        <AppText size="sm" weight="600" style={{ flex: 1 }}>
          {label}
        </AppText>
        {value ? (
          <Pressable accessibilityRole="button" onPress={() => { setDraft(''); onChange('') }}>
            <AppText size="xs" color={theme.colors.accentStrong} weight="600">
              Auto
            </AppText>
          </Pressable>
        ) : null}
      </View>
      <Input
        value={draft}
        onChangeText={setDraft}
        onBlur={() => {
          const clean = draft.trim().toLowerCase()
          if (!clean) {
            onChange('')
            return
          }
          if (/^#[0-9a-f]{6}$/.test(clean)) onChange(clean)
          else setDraft(value)
        }}
        placeholder={fallback}
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={7}
        style={{ marginBottom: 0 }}
      />
    </View>
  )
}

export function Swatch({
  color,
  active,
  label,
  onPress,
}: {
  color: string
  active: boolean
  label: string
  onPress: () => void
}) {
  const { theme } = useApp()
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ checked: active }}
      onPress={onPress}
      style={{
        width: 34,
        height: 34,
        borderRadius: 17,
        borderWidth: 2,
        borderColor: active ? theme.colors.text : 'transparent',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <View
        style={{
          width: 26,
          height: 26,
          borderRadius: 13,
          backgroundColor: color,
          alignItems: 'center',
          justifyContent: 'center',
          borderWidth: 1,
          borderColor: 'rgba(0,0,0,0.08)',
        }}
      >
        {active ? <Check size={13} color="#ffffff" weight="bold" /> : null}
      </View>
    </Pressable>
  )
}

/** A compact label chip used for fonts, palettes and presets. */
export function ChoiceChip({
  label,
  active,
  onPress,
  swatches,
  fontFamily,
}: {
  label: string
  active: boolean
  onPress: () => void
  swatches?: string[]
  fontFamily?: string
}) {
  const { theme } = useApp()
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: active }}
      onPress={onPress}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 7,
        paddingHorizontal: 9,
        paddingVertical: 7,
        borderRadius: theme.radius.control,
        borderWidth: 1,
        borderColor: active ? theme.colors.accent : theme.colors.border,
        backgroundColor: active ? theme.colors.accentSoft : theme.colors.surface,
      }}
    >
      {swatches?.length ? (
        <View style={{ flexDirection: 'row', gap: 2 }}>
          {swatches.map((color) => (
            <View
              key={color}
              style={{
                width: 12,
                height: 12,
                borderRadius: 6,
                backgroundColor: color,
                borderWidth: 1,
                borderColor: 'rgba(0,0,0,0.08)',
              }}
            />
          ))}
        </View>
      ) : null}
      <AppText
        size="sm"
        weight={active ? '600' : '500'}
        style={{ fontFamily }}
        numberOfLines={1}
      >
        {label}
      </AppText>
      {active && !swatches?.length ? (
        <Check size={12} color={theme.colors.accentStrong} weight="bold" />
      ) : null}
    </Pressable>
  )
}

export function ToggleRow({
  label,
  description,
  checked,
  onChange,
}: {
  label: string
  description?: string
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  return <Toggle label={label} description={description} checked={checked} onChange={onChange} />
}

export function SectionHint({ text }: { text: string }) {
  return (
    <AppText size="xs" muted style={{ marginTop: 2, marginBottom: 10 }}>
      {text}
    </AppText>
  )
}

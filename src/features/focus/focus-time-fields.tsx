import { useEffect, useRef, useState } from 'react'
import { Pressable, TextInput, View } from 'react-native'
import { Minus, Plus } from 'phosphor-react-native'
import { useApp } from '@/state/app-provider'
import { AppText } from '@/components/ui/text'
import { Chip } from '@/components/ui/button'
import { formatFocusDuration } from './focus-lock'

const DURATION_PRESETS = [15, 25, 45, 60, 90]

/** Editable hours and minutes with steppers; both fields accept typing. */
function ClockField({
  value,
  min,
  max,
  hourStep = 1,
  minuteStep = 5,
  onChange,
}: {
  value: number
  min: number
  max: number
  hourStep?: number
  minuteStep?: number
  onChange: (minutes: number) => void
}) {
  const maxHour = max >= 1_440 ? 24 : 23
  const [hourText, setHourText] = useState(() => String(Math.floor(value / 60)))
  const [minuteText, setMinuteText] = useState(() =>
    String(value % 60).padStart(2, '0'),
  )
  const lastValue = useRef(value)

  useEffect(() => {
    if (value === lastValue.current) return
    lastValue.current = value
    setHourText(String(Math.floor(value / 60)))
    setMinuteText(String(value % 60).padStart(2, '0'))
  }, [value])

  function emit(hour: number, minute: number): void {
    let total = hour * 60 + minute
    if (total > max) total = max
    if (total < min) total = min
    lastValue.current = total
    onChange(total)
    if (total !== hour * 60 + minute) {
      setHourText(String(Math.floor(total / 60)))
      setMinuteText(String(total % 60).padStart(2, '0'))
    }
  }

  function parsed(text: string): number | null {
    if (!text.trim()) return null
    const number = Number.parseInt(text, 10)
    return Number.isFinite(number) ? number : null
  }

  function changeHour(text: string): void {
    const digits = text.replace(/[^0-9]/g, '').slice(0, 2)
    setHourText(digits)
    const hour = parsed(digits)
    const minute = parsed(minuteText)
    if (hour === null || minute === null) return
    if (hour < 0 || hour > maxHour || minute < 0 || minute > 59) return
    emit(hour, minute)
  }

  function changeMinute(text: string): void {
    const digits = text.replace(/[^0-9]/g, '').slice(0, 2)
    setMinuteText(digits)
    const hour = parsed(hourText)
    const minute = parsed(digits)
    if (hour === null || minute === null) return
    if (hour < 0 || hour > maxHour || minute < 0 || minute > 59) return
    emit(hour, minute)
  }

  function normalize(): void {
    const hour = Math.min(maxHour, Math.max(0, parsed(hourText) ?? 0))
    const minute = Math.min(59, Math.max(0, parsed(minuteText) ?? 0))
    setHourText(String(hour))
    setMinuteText(String(minute).padStart(2, '0'))
    emit(hour, minute)
  }

  function stepHour(delta: number): void {
    const hour = Math.min(
      maxHour,
      Math.max(0, (parsed(hourText) ?? Math.floor(value / 60)) + delta),
    )
    const minute = Math.min(59, Math.max(0, parsed(minuteText) ?? value % 60))
    setHourText(String(hour))
    setMinuteText(String(minute).padStart(2, '0'))
    emit(hour, minute)
  }

  function stepMinute(delta: number): void {
    let hour = parsed(hourText) ?? Math.floor(value / 60)
    let minute = (parsed(minuteText) ?? value % 60) + delta
    if (minute >= 60) {
      minute -= 60
      hour += 1
    } else if (minute < 0) {
      minute += 60
      hour -= 1
    }
    hour = Math.min(maxHour, Math.max(0, hour))
    minute = Math.min(59, Math.max(0, minute))
    setHourText(String(hour))
    setMinuteText(String(minute).padStart(2, '0'))
    emit(hour, minute)
  }

  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
      <Unit
        label="Hours"
        text={hourText}
        onChangeText={changeHour}
        onBlur={normalize}
        onMinus={() => stepHour(-hourStep)}
        onPlus={() => stepHour(hourStep)}
      />
      <AppText
        size="lg"
        weight="700"
        muted
        style={{ paddingBottom: 8, marginHorizontal: -2 }}
      >
        :
      </AppText>
      <Unit
        label="Minutes"
        text={minuteText}
        onChangeText={changeMinute}
        onBlur={normalize}
        onMinus={() => stepMinute(-minuteStep)}
        onPlus={() => stepMinute(minuteStep)}
      />
    </View>
  )
}

function Unit({
  label,
  text,
  onChangeText,
  onBlur,
  onMinus,
  onPlus,
}: {
  label: string
  text: string
  onChangeText: (text: string) => void
  onBlur: () => void
  onMinus: () => void
  onPlus: () => void
}) {
  const { theme } = useApp()
  return (
    <View style={{ gap: 5 }}>
      <AppText size="xs" weight="600" muted>
        {label}
      </AppText>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          borderWidth: 1,
          borderColor: theme.colors.border,
          backgroundColor: theme.colors.surface,
          borderRadius: theme.radius.control,
          overflow: 'hidden',
        }}
      >
        <StepButton label={`Decrease ${label}`} onPress={onMinus}>
          <Minus size={13} weight="bold" color={theme.colors.textMuted} />
        </StepButton>
        <TextInput
          value={text}
          onChangeText={onChangeText}
          onBlur={onBlur}
          keyboardType="number-pad"
          maxLength={2}
          selectTextOnFocus
          accessibilityLabel={label}
          style={{
            width: 44,
            minHeight: 44,
            textAlign: 'center',
            color: theme.colors.text,
            fontSize: Math.round(21 * theme.font.textScale),
            fontWeight: '700',
            fontVariant: ['tabular-nums'],
            paddingVertical: 9,
          }}
        />
        <StepButton label={`Increase ${label}`} onPress={onPlus}>
          <Plus size={13} weight="bold" color={theme.colors.textMuted} />
        </StepButton>
      </View>
    </View>
  )
}

function StepButton({
  label,
  onPress,
  children,
}: {
  label: string
  onPress: () => void
  children: React.ReactNode
}) {
  const { theme } = useApp()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={4}
      style={({ pressed }) => ({
        width: 36,
        height: 44,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: pressed ? theme.colors.surface2 : 'transparent',
      })}
    >
      {children}
    </Pressable>
  )
}

/** Manual focus duration with quick presets and an exact hours/minutes input. */
export function DurationField({
  minutes,
  onChange,
}: {
  minutes: number
  onChange: (minutes: number) => void
}) {
  const { theme } = useApp()
  return (
    <View style={{ gap: 11 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {DURATION_PRESETS.map((preset) => (
          <Chip
            key={preset}
            label={formatFocusDuration(preset)}
            active={minutes === preset}
            onPress={() => onChange(preset)}
          />
        ))}
      </View>
      <ClockField value={minutes} min={1} max={1_440} onChange={onChange} />
      <AppText size="sm" weight="600" color={theme.colors.accentStrong}>
        {formatFocusDuration(minutes)}
      </AppText>
    </View>
  )
}

/** A 24-hour time of day, used by the schedule editor. */
export function TimeOfDayField({
  label,
  minutes,
  onChange,
}: {
  label: string
  minutes: number
  onChange: (minutes: number) => void
}) {
  return (
    <View style={{ gap: 6 }}>
      <AppText size="sm" weight="600">
        {label}
      </AppText>
      <ClockField value={minutes} min={0} max={1_439} onChange={onChange} />
    </View>
  )
}

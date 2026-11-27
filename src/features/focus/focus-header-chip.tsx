import { router } from 'expo-router'
import { LockSimple } from 'phosphor-react-native'
import { useApp } from '@/state/app-provider'
import { Chip } from '@/components/ui/button'
import {
  formatFocusRemaining,
  useFocusLock,
} from './focus-lock'

/** Compact entry point in the Learn header; shows the live countdown. */
export function FocusHeaderChip() {
  const { theme } = useApp()
  const { status } = useFocusLock()
  const remaining = status.remainingMs
  const label = status.active ? formatFocusRemaining(remaining) : 'Focus'
  return (
    <Chip
      label={label}
      active={status.active}
      accessibilityLabel={
        status.active
          ? `Focus lock, ${formatFocusRemaining(remaining)} remaining. Open focus lock.`
          : 'Open focus lock'
      }
      icon={
        <LockSimple
          size={12}
          weight={status.active ? 'fill' : 'bold'}
          color={
            status.active ? theme.colors.accentStrong : theme.colors.textMuted
          }
        />
      }
      onPress={() => router.push('/focus')}
    />
  )
}

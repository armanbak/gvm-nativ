import { useLocalSearchParams } from 'expo-router'
import { FocusScheduleEditor } from '@/features/focus/focus-schedule-editor'

export default function FocusScheduleScreen() {
  const params = useLocalSearchParams<{ id?: string }>()
  const id = typeof params.id === 'string' && params.id ? params.id : undefined
  // Keyed by id so reusing this screen for another schedule never keeps the
  // previous schedule's half-initialised form state.
  return <FocusScheduleEditor key={id ?? 'new'} id={id} />
}

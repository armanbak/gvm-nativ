import { useLocalSearchParams } from 'expo-router'
import { FocusScheduleEditor } from '@/features/focus/focus-schedule-editor'

export default function FocusScheduleScreen() {
  const params = useLocalSearchParams<{ id?: string }>()
  const id = typeof params.id === 'string' && params.id ? params.id : undefined
  return <FocusScheduleEditor id={id} />
}

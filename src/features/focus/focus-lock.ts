import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { AppState, PermissionsAndroid, Platform } from 'react-native'
import {
  focusLockAvailable,
  getFocusLockStatus,
  isFocusAccessibilityEnabled,
  isFocusServiceConnected,
  listFocusApps,
  listFocusSchedules,
  saveFocusSchedules,
  startFocusLock,
  stopFocusLock,
  type FocusLockApp,
  type FocusLockMode,
  type FocusLockStatus,
  type FocusSchedule,
  type StartFocusLockOptions,
} from '../../../modules/focus-lock/src/FocusLockModule'
import { kvGet, kvSet } from '@/lib/db'

export { focusLockAvailable, listFocusApps }
export type { FocusLockApp, FocusLockMode, FocusLockStatus, FocusSchedule, StartFocusLockOptions }

/**
 * Shared focus-lock state. The Learn header chip and the Focus screen both
 * subscribe here, so there is one native poll per second at most and both
 * views always agree on the countdown.
 */

export interface FocusLockSnapshot {
  status: FocusLockStatus
  loading: boolean
  error: string | null
}

function inactiveStatus(): FocusLockStatus {
  return {
    active: false,
    startedAt: null,
    endsAt: null,
    remainingMs: 0,
    allowedPackages: [],
    mode: 'allowed',
    allowQuickSettings: true,
    allowNotifications: true,
  }
}

let snapshot: FocusLockSnapshot = {
  status: inactiveStatus(),
  loading: true,
  error: null,
}
const listeners = new Set<() => void>()
let inFlight: Promise<void> | null = null
let ticker: ReturnType<typeof setInterval> | null = null

function publish(patch: Partial<FocusLockSnapshot>): void {
  snapshot = { ...snapshot, ...patch }
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  ensureTicker()
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0 && ticker !== null) {
      clearInterval(ticker)
      ticker = null
    }
  }
}

function getSnapshot(): FocusLockSnapshot {
  return snapshot
}

/** Only poll the native state while a lock is actually running. */
function ensureTicker(): void {
  if (ticker !== null) return
  ticker = setInterval(() => {
    if (snapshot.status.active && AppState.currentState === 'active') {
      void refreshFocusLock()
    }
  }, 1_000)
}

async function readStatus(): Promise<void> {
  if (!focusLockAvailable) {
    publish({ status: inactiveStatus(), loading: false, error: null })
    return
  }
  try {
    const status = await getFocusLockStatus()
    publish({ status, loading: false, error: null })
  } catch (error) {
    publish({
      loading: false,
      error:
        error instanceof Error
          ? error.message
          : 'The focus lock state could not be read.',
    })
  }
}

export async function refreshFocusLock(): Promise<void> {
  if (inFlight) return inFlight
  const run = readStatus()
  inFlight = run
  try {
    await run
  } finally {
    if (inFlight === run) inFlight = null
  }
}

/**
 * Android 13+ hides notifications (guard/watchdog alerts, media controls)
 * until POST_NOTIFICATIONS is granted; ask once when a lock starts, which
 * is when the reader is present to answer. Best-effort: denial never blocks
 * the lock itself.
 */
async function requestFocusNotificationPermission(): Promise<void> {
  try {
    if (Platform.OS !== 'android') return
    if (typeof Platform.Version === 'number' && Platform.Version < 33) return
    const granted = await PermissionsAndroid.check(
      PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
    )
    if (!granted) {
      await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS)
    }
  } catch {
    /* the prompt is best-effort */
  }
}

export async function startFocusLockSession(
  durationMinutes: number,
  packages: string[],
  options?: StartFocusLockOptions,
): Promise<FocusLockStatus> {
  void requestFocusNotificationPermission()
  const status = await startFocusLock(durationMinutes, packages, options)
  publish({ status, loading: false, error: null })
  return status
}

/** Debug-only; the Focus screen hides its control in release builds. */
export async function stopFocusLockSession(): Promise<FocusLockStatus> {
  const status = await stopFocusLock()
  publish({ status, loading: false, error: null })
  return status
}

export function useFocusLock(): FocusLockSnapshot {
  const value = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  useEffect(() => {
    void refreshFocusLock()
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refreshFocusLock()
    })
    return () => subscription.remove()
  }, [])
  return value
}

/**
 * Accessibility is a user-controlled Android setting, so re-read it whenever
 * the app comes back to the foreground (for example after the setup page).
 * `connected` is separate: the setting can be on while Android has not bound
 * the service yet.
 */
export function useFocusAccessibility(): {
  enabled: boolean
  connected: boolean
  refresh: () => void
} {
  const [enabled, setEnabled] = useState(() => isFocusAccessibilityEnabled())
  const [connected, setConnected] = useState(() => isFocusServiceConnected())
  const refresh = useCallback(() => {
    setEnabled(isFocusAccessibilityEnabled())
    setConnected(isFocusServiceConnected())
  }, [])
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh()
    })
    return () => subscription.remove()
  }, [refresh])
  useEffect(() => {
    // Android can bind the service a moment after the setting is on, and can
    // unbind it later. Poll while the screen is visible so the paused warning
    // appears and clears without the reader toggling anything.
    if (!enabled) return
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') refresh()
    }, 2_000)
    return () => clearInterval(timer)
  }, [enabled, refresh])
  return { enabled, connected, refresh }
}

export interface FocusSchedulesState {
  schedules: FocusSchedule[]
  loading: boolean
  error: string | null
  reload: () => Promise<void>
  save: (schedules: FocusSchedule[]) => Promise<FocusSchedule[]>
}

/** Native-persisted recurring focus windows, shared by the screen and editor. */
export function useFocusSchedules(): FocusSchedulesState {
  const [schedules, setSchedules] = useState<FocusSchedule[]>([])
  const [loading, setLoading] = useState(focusLockAvailable)
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(async () => {
    if (!focusLockAvailable) {
      setLoading(false)
      return
    }
    try {
      setSchedules(await listFocusSchedules())
      setError(null)
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : 'The focus schedules could not be read.',
      )
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    // Deferred so the first paint is not cascaded by the native read.
    const timer = setTimeout(() => void reload(), 0)
    return () => clearTimeout(timer)
  }, [reload])

  const save = useCallback(async (next: FocusSchedule[]) => {
    const saved = await saveFocusSchedules(next)
    setSchedules(saved)
    setError(null)
    return saved
  }, [])

  return { schedules, loading, error, reload, save }
}

/**
 * A saved lock mode: a named combination of duration, lock style, shade
 * toggles and picked apps. Tapping one on the Focus screen starts that lock
 * immediately. Persisted in the app database (device-local, like schedules'
 * device windows are not — these are plain user presets).
 */
export interface FocusLockPreset {
  id: string
  name: string
  durationMinutes: number
  /** Allowed packages in "allowed" mode; blocked packages in "blocked" mode. */
  packages: string[]
  mode: FocusLockMode
  allowQuickSettings: boolean
  allowNotifications: boolean
  createdAt: number
}

const PRESETS_KEY = 'focus_lock_presets_v1'

export function newFocusLockPresetId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

function parseFocusLockPresets(raw: string | null): FocusLockPreset[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.filter((entry): entry is FocusLockPreset => {
      if (typeof entry !== 'object' || entry === null) return false
      const preset = entry as Partial<FocusLockPreset>
      return (
        typeof preset.id === 'string' &&
        typeof preset.name === 'string' &&
        typeof preset.durationMinutes === 'number' &&
        Array.isArray(preset.packages)
      )
    })
  } catch {
    return []
  }
}

export interface FocusLockPresetsState {
  presets: FocusLockPreset[]
  loading: boolean
  error: string | null
  reload: () => Promise<void>
  save: (presets: FocusLockPreset[]) => Promise<FocusLockPreset[]>
}

/** Saved lock-mode presets, shared by the Focus screen list and its editor. */
export function useFocusPresets(): FocusLockPresetsState {
  const [presets, setPresets] = useState<FocusLockPreset[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(async () => {
    try {
      setPresets(parseFocusLockPresets(await kvGet(PRESETS_KEY)))
      setError(null)
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : 'The saved lock modes could not be read.',
      )
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    const timer = setTimeout(() => void reload(), 0)
    return () => clearTimeout(timer)
  }, [reload])

  const save = useCallback(async (next: FocusLockPreset[]) => {
    await kvSet(PRESETS_KEY, JSON.stringify(next))
    setPresets(next)
    setError(null)
    return next
  }, [])

  return { presets, loading, error, reload, save }
}

export function formatFocusRemaining(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1_000))
  const hours = Math.floor(totalSeconds / 3_600)
  const minutes = Math.floor((totalSeconds % 3_600) / 60)
  const seconds = totalSeconds % 60
  const pad = (value: number) => String(value).padStart(2, '0')
  return hours > 0
    ? `${hours}:${pad(minutes)}:${pad(seconds)}`
    : `${minutes}:${pad(seconds)}`
}

export function formatFocusDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`
}

export function formatFocusClock(timestamp: number | null): string {
  if (timestamp === null) return ''
  const date = new Date(timestamp)
  return `${String(date.getHours()).padStart(2, '0')}:${String(
    date.getMinutes(),
  ).padStart(2, '0')}`
}

const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

/** Formats minutes after midnight as a 24-hour clock time. */
export function formatFocusMinutesOfDay(minutes: number): string {
  const normalized = ((Math.round(minutes) % 1_440) + 1_440) % 1_440
  return `${String(Math.floor(normalized / 60)).padStart(2, '0')}:${String(
    normalized % 60,
  ).padStart(2, '0')}`
}

export function formatFocusScheduleDays(days: readonly number[]): string {
  const sorted = Array.from(new Set(days)).sort((a, b) => a - b)
  if (sorted.length === 0) return 'No days'
  if (sorted.length === 7) return 'Every day'
  if (sorted.length === 5 && sorted.every((day, index) => day === index + 1)) {
    return 'Weekdays'
  }
  if (sorted.length === 2 && sorted[0] === 6 && sorted[1] === 7) {
    return 'Weekends'
  }
  return sorted.map((day) => WEEKDAY_LABELS[day - 1] ?? '?').join(', ')
}

/** An end at or before the start means the window runs overnight. */
export function focusScheduleDurationMinutes(
  schedule: Pick<FocusSchedule, 'startMinutes' | 'endMinutes'>,
): number {
  const raw =
    ((schedule.endMinutes - schedule.startMinutes) % 1_440 + 1_440) % 1_440
  return raw === 0 ? 1_440 : raw
}

export function formatFocusScheduleRange(
  schedule: Pick<FocusSchedule, 'startMinutes' | 'endMinutes'>,
): string {
  const overnight = schedule.endMinutes <= schedule.startMinutes
  return `${formatFocusMinutesOfDay(
    schedule.startMinutes,
  )} – ${formatFocusMinutesOfDay(schedule.endMinutes)}${
    overnight ? ' (next day)' : ''
  }`
}

export function nextFocusScheduleOccurrence(
  schedule: Pick<FocusSchedule, 'startMinutes' | 'days' | 'enabled'>,
  from = Date.now(),
): number | null {
  if (!schedule.enabled || schedule.days.length === 0) return null
  for (let offset = 0; offset <= 7; offset += 1) {
    const candidate = new Date(from)
    candidate.setDate(candidate.getDate() + offset)
    candidate.setHours(
      Math.floor(schedule.startMinutes / 60),
      schedule.startMinutes % 60,
      0,
      0,
    )
    if (candidate.getTime() <= from) continue
    const weekday = candidate.getDay() === 0 ? 7 : candidate.getDay()
    if (!schedule.days.includes(weekday)) continue
    return candidate.getTime()
  }
  return null
}

export function formatFocusNextRun(
  schedule: Pick<FocusSchedule, 'startMinutes' | 'days' | 'enabled'>,
  from = Date.now(),
): string {
  const next = nextFocusScheduleOccurrence(schedule, from)
  if (next === null) return 'Not scheduled'
  const date = new Date(next)
  const today = new Date(from)
  const tomorrow = new Date(from)
  tomorrow.setDate(today.getDate() + 1)
  const day =
    date.toDateString() === today.toDateString()
      ? 'Today'
      : date.toDateString() === tomorrow.toDateString()
        ? 'Tomorrow'
        : WEEKDAY_LABELS[(date.getDay() + 6) % 7]
  return `${day} ${formatFocusClock(next)}`
}

import { requireOptionalNativeModule, type NativeModule } from 'expo'
import {
  inactiveFocusLockStatus,
  type FocusLockApp,
  type FocusLockMode,
  type FocusLockStatus,
  type FocusSchedule,
  type StartFocusLockOptions,
} from './FocusLock.types'

interface FocusLockNativeModule extends NativeModule<Record<string, never>> {
  isAccessibilityEnabled(): boolean
  isServiceConnected(): boolean
  canScheduleExactAlarms(): boolean
  isIgnoringBatteryOptimizations(): boolean
  openBatteryOptimizationSettings(): void
  openAccessibilitySettings(): void
  openAppSettings(): void
  openExactAlarmSettings(): void
  getStatusAsync(): Promise<FocusLockStatus>
  startLockAsync(
    durationMinutes: number,
    packages: string[],
    mode?: string | null,
    allowQuickSettings?: boolean | null,
    allowNotifications?: boolean | null,
  ): Promise<FocusLockStatus>
  stopLockAsync(): Promise<FocusLockStatus>
  listAppsAsync(): Promise<FocusLockApp[]>
  getSchedulesAsync(): Promise<FocusSchedule[]>
  setSchedulesAsync(schedules: FocusSchedule[]): Promise<FocusSchedule[]>
}

/**
 * The focus lock is an Android-only local module. Keeping it optional means
 * Expo Go, iOS and the web build still load; the Focus screen explains that the
 * installed Android app is required.
 */
const nativeModule =
  requireOptionalNativeModule<FocusLockNativeModule>('FocusLock') ?? null

export const focusLockAvailable = nativeModule !== null

function normalizeStatus(status: FocusLockStatus): FocusLockStatus {
  return {
    active: status.active === true,
    startedAt: typeof status.startedAt === 'number' ? status.startedAt : null,
    endsAt: typeof status.endsAt === 'number' ? status.endsAt : null,
    remainingMs:
      typeof status.remainingMs === 'number' && status.remainingMs > 0
        ? status.remainingMs
        : 0,
    allowedPackages: Array.isArray(status.allowedPackages)
      ? status.allowedPackages.filter((item): item is string => typeof item === 'string')
      : [],
    mode: status.mode === 'blocked' ? 'blocked' : 'allowed',
    allowQuickSettings: status.allowQuickSettings !== false,
    allowNotifications: status.allowNotifications !== false,
  }
}

function clampInteger(
  value: unknown,
  min: number,
  max: number,
  fallback: number,
): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, Math.round(value)))
}

function normalizeSchedule(schedule: FocusSchedule): FocusSchedule {
  const startMinutes = clampInteger(schedule.startMinutes, 0, 1_439, 0)
  const endMinutes = clampInteger(schedule.endMinutes, 0, 1_439, 0)
  const days = Array.from(
    new Set(
      (Array.isArray(schedule.days) ? schedule.days : []).filter(
        (day): day is number =>
          Number.isInteger(day) && day >= 1 && day <= 7,
      ),
    ),
  ).sort((a, b) => a - b)
  const allowedPackages = Array.from(
    new Set(
      (Array.isArray(schedule.allowedPackages) ? schedule.allowedPackages : [])
        .filter((item): item is string => typeof item === 'string')
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  )
  const id =
    typeof schedule.id === 'string' && schedule.id.trim()
      ? schedule.id.trim()
      : `schedule-${Date.now().toString(36)}-${Math.random()
          .toString(36)
          .slice(2, 8)}`
  return {
    id,
    startMinutes,
    endMinutes,
    days,
    enabled: schedule.enabled !== false,
    allowedPackages,
  }
}

export function isFocusAccessibilityEnabled(): boolean {
  if (!nativeModule) return false
  try {
    return nativeModule.isAccessibilityEnabled()
  } catch {
    return false
  }
}

/** True when Android has the accessibility service bound right now. */
export function isFocusServiceConnected(): boolean {
  if (!nativeModule) return false
  try {
    return nativeModule.isServiceConnected()
  } catch {
    return false
  }
}

/** True when battery savers are told to leave Wortschatz alone. */
export function isFocusIgnoringBatteryOptimizations(): boolean {
  if (!nativeModule) return false
  try {
    return nativeModule.isIgnoringBatteryOptimizations()
  } catch {
    return false
  }
}

export function openFocusBatteryOptimizationSettings(): void {
  if (!nativeModule) {
    throw new Error('The focus lock needs the installed Android app.')
  }
  nativeModule.openBatteryOptimizationSettings()
}

export function canScheduleExactFocusAlarms(): boolean {
  if (!nativeModule) return false
  try {
    return nativeModule.canScheduleExactAlarms()
  } catch {
    return false
  }
}

export function openFocusAccessibilitySettings(): void {
  if (!nativeModule) {
    throw new Error('The focus lock needs the installed Android app.')
  }
  nativeModule.openAccessibilitySettings()
}

export function openFocusAppSettings(): void {
  if (!nativeModule) {
    throw new Error('The focus lock needs the installed Android app.')
  }
  nativeModule.openAppSettings()
}

export function openFocusExactAlarmSettings(): void {
  if (!nativeModule) {
    throw new Error('The focus lock needs the installed Android app.')
  }
  nativeModule.openExactAlarmSettings()
}

export async function getFocusLockStatus(): Promise<FocusLockStatus> {
  if (!nativeModule) return inactiveFocusLockStatus()
  return normalizeStatus(await nativeModule.getStatusAsync())
}

export async function startFocusLock(
  durationMinutes: number,
  packages: string[],
  options?: StartFocusLockOptions,
): Promise<FocusLockStatus> {
  if (!nativeModule) {
    throw new Error('The focus lock needs the installed Android app.')
  }
  return normalizeStatus(
    await nativeModule.startLockAsync(
      durationMinutes,
      packages,
      options?.mode ?? 'allowed',
      options?.allowQuickSettings ?? true,
      options?.allowNotifications ?? true,
    ),
  )
}

/**
 * Debug-only escape hatch. Release builds have no UI that calls this; the lock
 * is meant to end only when its timer does.
 */
export async function stopFocusLock(): Promise<FocusLockStatus> {
  if (!nativeModule) return inactiveFocusLockStatus()
  return normalizeStatus(await nativeModule.stopLockAsync())
}

export async function listFocusApps(): Promise<FocusLockApp[]> {
  if (!nativeModule) return []
  const apps = await nativeModule.listAppsAsync()
  return apps
    .filter(
      (app): app is FocusLockApp =>
        typeof app?.packageName === 'string' &&
        typeof app?.label === 'string',
    )
    .map((app) => ({
      packageName: app.packageName,
      label: app.label,
      icon: typeof app.icon === 'string' ? app.icon : null,
    }))
}

export async function listFocusSchedules(): Promise<FocusSchedule[]> {
  if (!nativeModule) return []
  const schedules = await nativeModule.getSchedulesAsync()
  return schedules
    .filter(
      (schedule): schedule is FocusSchedule =>
        typeof schedule?.id === 'string' &&
        typeof schedule?.startMinutes === 'number' &&
        typeof schedule?.endMinutes === 'number',
    )
    .map(normalizeSchedule)
}

export async function saveFocusSchedules(
  schedules: FocusSchedule[],
): Promise<FocusSchedule[]> {
  if (!nativeModule) {
    throw new Error('The focus lock needs the installed Android app.')
  }
  const saved = await nativeModule.setSchedulesAsync(
    schedules.map(normalizeSchedule),
  )
  return saved.map(normalizeSchedule)
}

export type { FocusLockApp, FocusLockMode, FocusLockStatus, FocusSchedule, StartFocusLockOptions }

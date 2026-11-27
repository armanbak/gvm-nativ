export interface FocusLockStatus {
  active: boolean
  /** Epoch milliseconds, or null while inactive. */
  startedAt: number | null
  /** Epoch milliseconds, or null while inactive. */
  endsAt: number | null
  remainingMs: number
  allowedPackages: string[]
}

export interface FocusLockApp {
  packageName: string
  label: string
  /** Small PNG data URI, or null when the icon could not be read. */
  icon: string | null
}

/**
 * A recurring focus window. Times are minutes after midnight; days use ISO
 * weekdays (1 = Monday … 7 = Sunday). An end earlier than the start means the
 * window runs overnight.
 */
export interface FocusSchedule {
  id: string
  startMinutes: number
  endMinutes: number
  days: number[]
  enabled: boolean
  allowedPackages: string[]
}

export function inactiveFocusLockStatus(): FocusLockStatus {
  return {
    active: false,
    startedAt: null,
    endsAt: null,
    remainingMs: 0,
    allowedPackages: [],
  }
}

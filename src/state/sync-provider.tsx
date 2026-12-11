import { useEffect, type ReactNode } from 'react'
import { AppState } from 'react-native'
import { useApp } from './app-provider'
import {
  countDirty,
  isAutoSyncEnabled,
  syncNow,
} from '@/lib/sync'

const DIRTY_INTERVAL = 3_000
const PULL_INTERVAL = 60_000
const MIN_BACKOFF = 30_000
const MAX_BACKOFF = 5 * 60_000

/**
 * Auto sync. Startup, returning to the foreground, a local write (picked up by
 * the dirty queue) and a slow pull timer all feed the same guarded runner, so
 * only one push/pull is ever in flight. Failed attempts back off exponentially.
 */
export function SyncProvider({ children }: { children: ReactNode }) {
  const { ready, profile, bumpDataVersion } = useApp()
  const profileId = profile?.id ?? null
  const linked = Boolean(profile?.serverUrl && profile?.serverUserId)

  useEffect(() => {
    if (!ready || !profileId || !linked) return
    let cancelled = false
    let running = false
    let nextAllowedAt = 0
    let backoff = MIN_BACKOFF

    const attempt = async (reason: 'startup' | 'foreground' | 'dirty' | 'pull') => {
      if (cancelled || running) return
      try {
        if (Date.now() < nextAllowedAt) return
        if (!(await isAutoSyncEnabled(profileId))) return
        if (reason === 'dirty' && (await countDirty(profileId)) === 0) return
        running = true
        try {
          const outcome = await syncNow(profileId)
          if (outcome.appliedRemote > 0) bumpDataVersion()
          nextAllowedAt = 0
          backoff = MIN_BACKOFF
        } catch {
          nextAllowedAt = Date.now() + backoff
          backoff = Math.min(backoff * 2, MAX_BACKOFF)
        } finally {
          running = false
        }
      } catch {
        nextAllowedAt = Date.now() + backoff
        backoff = Math.min(backoff * 2, MAX_BACKOFF)
      }
    }

    void attempt('startup')
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void attempt('foreground')
    })
    const dirtyTimer = setInterval(() => void attempt('dirty'), DIRTY_INTERVAL)
    const pullTimer = setInterval(() => void attempt('pull'), PULL_INTERVAL)
    return () => {
      cancelled = true
      subscription.remove()
      clearInterval(dirtyTimer)
      clearInterval(pullTimer)
    }
  }, [ready, profileId, linked, bumpDataVersion])

  return <>{children}</>
}

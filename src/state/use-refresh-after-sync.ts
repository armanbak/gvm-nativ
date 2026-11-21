import { useEffect, useRef } from 'react'
import { useApp } from './app-provider'

/**
 * Re-runs `refresh` after a sync pulled changes from another device. The first
 * render is skipped because screens already load their own data on mount or
 * focus, so this only covers data arriving while the screen is visible.
 */
export function useRefreshAfterSync(refresh: () => void | Promise<void>): void {
  const { dataVersion } = useApp()
  const latest = useRef(refresh)
  useEffect(() => {
    latest.current = refresh
  })
  useEffect(() => {
    if (dataVersion === 0) return
    void latest.current()
  }, [dataVersion])
}

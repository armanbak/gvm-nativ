import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { Platform } from 'react-native'
import { NavigationBar } from 'expo-navigation-bar'

/**
 * App-level "the player owns the whole screen" flag. The tab bar and status bar
 * read it directly, so fullscreen never needs a modal or a second navigator.
 */
interface ImmersiveChrome {
  immersive: boolean
  setImmersive: (value: boolean) => void
}

const ImmersiveContext = createContext<ImmersiveChrome>({
  immersive: false,
  setImmersive: () => undefined,
})

/**
 * The native module reports success asynchronously but its TypeScript surface
 * is `void`; handle both shapes so a denied system-bar change cannot surface as
 * an unhandled rejection or crash the player.
 */
function setNavigationBarHidden(hidden: boolean): void {
  try {
    const pending: unknown = NavigationBar.setHidden(hidden)
    if (pending && typeof (pending as Promise<void>).catch === 'function') {
      void (pending as Promise<void>).catch(() => undefined)
    }
  } catch {
    /* Some Android builds refuse to hide the navigation bar. */
  }
}

export function ImmersiveProvider({ children }: { children: ReactNode }) {
  const [immersive, setImmersiveState] = useState(false)
  const setImmersive = useCallback((value: boolean) => setImmersiveState(value), [])

  useEffect(() => {
    if (Platform.OS !== 'android') return
    setNavigationBarHidden(immersive)
  }, [immersive])

  useEffect(() => {
    return () => {
      if (Platform.OS === 'android') setNavigationBarHidden(false)
    }
  }, [])

  const value = useMemo(() => ({ immersive, setImmersive }), [immersive, setImmersive])
  return <ImmersiveContext.Provider value={value}>{children}</ImmersiveContext.Provider>
}

export function useImmersiveChrome(): ImmersiveChrome {
  return useContext(ImmersiveContext)
}

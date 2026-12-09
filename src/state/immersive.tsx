import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react'

/**
 * App-level "the player owns the whole screen" flag. The tab bar, status bar
 * and Android navigation bar read it directly, so fullscreen never needs a
 * modal or a second navigator.
 */
interface ImmersiveChrome {
  immersive: boolean
  setImmersive: (value: boolean) => void
}

const ImmersiveContext = createContext<ImmersiveChrome>({
  immersive: false,
  setImmersive: () => undefined,
})

export function ImmersiveProvider({ children }: { children: ReactNode }) {
  const [immersive, setImmersiveState] = useState(false)
  const setImmersive = useCallback((value: boolean) => setImmersiveState(value), [])

  const value = useMemo(() => ({ immersive, setImmersive }), [immersive, setImmersive])
  return <ImmersiveContext.Provider value={value}>{children}</ImmersiveContext.Provider>
}

export function useImmersiveChrome(): ImmersiveChrome {
  return useContext(ImmersiveContext)
}

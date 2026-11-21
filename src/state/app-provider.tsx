import { useFonts } from 'expo-font'
import * as SplashScreen from 'expo-splash-screen'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useColorScheme } from 'react-native'
import type { Settings } from '@wortschatz/shared/settings'
import { normalizeSettings } from '@wortschatz/shared/settings'
import { FONT_ASSETS } from '@/theme/fonts'
import { buildTheme, type Theme, type ThemeMode } from '@/theme/tokens'
import {
  createLocalProfile,
  getActiveProfile,
  listProfiles,
  saveProfileSettings,
  setActiveProfile as persistActiveProfile,
  clearActiveProfile,
  deleteProfile as removeProfile,
  renameProfile,
  type LocalProfile,
} from '@/lib/profiles'

SplashScreen.preventAutoHideAsync().catch(() => {})

interface AppContextValue {
  ready: boolean
  profile: LocalProfile | null
  profiles: LocalProfile[]
  settings: Settings
  theme: Theme
  themeMode: ThemeMode
  signIn: (id: string) => Promise<void>
  signOut: () => Promise<void>
  createProfile: (name: string) => Promise<LocalProfile>
  refreshProfiles: () => Promise<void>
  updateSettings: (patch: Partial<Settings>) => void
  replaceSettings: (settings: Settings) => void
  updateProfileName: (name: string) => Promise<void>
  deleteProfile: (id: string) => Promise<void>
  reloadProfile: () => Promise<void>
  /** Bumped when a sync pulled changes from another device. */
  dataVersion: number
  bumpDataVersion: () => void
}

const AppContext = createContext<AppContextValue | null>(null)

export function AppProvider({ children }: { children: ReactNode }) {
  const [fontsLoaded, fontError] = useFonts(FONT_ASSETS as never)
  const systemMode = useColorScheme()
  const [ready, setReady] = useState(false)
  const [profile, setProfile] = useState<LocalProfile | null>(null)
  const [profiles, setProfiles] = useState<LocalProfile[]>([])
  const [settings, setSettings] = useState<Settings>(() => normalizeSettings({}))
  const [dataVersion, setDataVersion] = useState(0)
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const bumpDataVersion = useCallback(() => setDataVersion((value) => value + 1), [])

  const refreshProfiles = useCallback(async () => {
    setProfiles(await listProfiles())
  }, [])

  const load = useCallback(async () => {
    const active = await getActiveProfile()
    setProfile(active)
    if (active) setSettings(active.settings)
    setProfiles(await listProfiles())
    return active
  }, [])

  useEffect(() => {
    void (async () => {
      try {
        await load()
      } finally {
        setReady(true)
      }
    })()
  }, [load])

  useEffect(() => {
    if ((fontsLoaded || fontError) && ready) {
      SplashScreen.hideAsync().catch(() => {})
    }
  }, [fontsLoaded, fontError, ready])

  const persist = useCallback(
    (next: Settings) => {
      if (!profile) return
      if (saveTimer.current) clearTimeout(saveTimer.current)
      saveTimer.current = setTimeout(() => {
        void saveProfileSettings(profile.id, next)
      }, 150)
    },
    [profile],
  )

  const updateSettings = useCallback(
    (patch: Partial<Settings>) => {
      setSettings((current) => {
        const next = normalizeSettings({ ...current, ...patch })
        persist(next)
        return next
      })
    },
    [persist],
  )

  const replaceSettings = useCallback(
    (next: Settings) => {
      const normalized = normalizeSettings(next)
      setSettings(normalized)
      persist(normalized)
    },
    [persist],
  )

  const signIn = useCallback(
    async (id: string) => {
      await persistActiveProfile(id)
      const next = await getActiveProfile()
      if (next) {
        setProfile(next)
        setSettings(next.settings)
      }
      await refreshProfiles()
    },
    [refreshProfiles],
  )

  const signOut = useCallback(async () => {
    await clearActiveProfile()
    setProfile(null)
    await refreshProfiles()
  }, [refreshProfiles])

  const createProfile = useCallback(
    async (name: string) => {
      const created = await createLocalProfile(name)
      await refreshProfiles()
      return created
    },
    [refreshProfiles],
  )

  const updateProfileName = useCallback(
    async (name: string) => {
      if (!profile) return
      await renameProfile(profile.id, name)
      await refreshProfiles()
      const next = await getActiveProfile()
      if (next) setProfile(next)
    },
    [profile, refreshProfiles],
  )

  const deleteProfile = useCallback(
    async (id: string) => {
      await removeProfile(id)
      if (profile?.id === id) {
        setProfile(null)
        await clearActiveProfile()
      }
      await refreshProfiles()
    },
    [profile, refreshProfiles],
  )

  const reloadProfile = useCallback(async () => {
    const next = await getActiveProfile()
    setProfile(next)
    if (next) setSettings(next.settings)
  }, [])

  const themeMode: ThemeMode =
    settings.theme === 'system' ? (systemMode === 'dark' ? 'dark' : 'light') : settings.theme
  const theme = useMemo(() => buildTheme(settings, themeMode), [settings, themeMode])

  const value = useMemo<AppContextValue>(
    () => ({
      ready,
      profile,
      profiles,
      settings,
      theme,
      themeMode,
      signIn,
      signOut,
      createProfile,
      refreshProfiles,
      updateSettings,
      replaceSettings,
      updateProfileName,
      deleteProfile,
      reloadProfile,
      dataVersion,
      bumpDataVersion,
    }),
    [
      ready,
      profile,
      profiles,
      settings,
      theme,
      themeMode,
      signIn,
      signOut,
      createProfile,
      refreshProfiles,
      updateSettings,
      replaceSettings,
      updateProfileName,
      deleteProfile,
      reloadProfile,
      dataVersion,
      bumpDataVersion,
    ],
  )

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}

export function useApp(): AppContextValue {
  const value = useContext(AppContext)
  if (!value) throw new Error('useApp must be used inside AppProvider')
  return value
}

/** Theme shortcut for components that do not need the rest of the app state. */
export function useTheme(): Theme {
  return useApp().theme
}

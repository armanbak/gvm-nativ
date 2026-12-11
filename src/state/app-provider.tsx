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
import { CORE_FONT_FAMILIES, fontAssetsFor, loadFontFamilies } from '@/theme/fonts'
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
  /** Why the local profiles could not be read, if they could not. */
  loadError: string | null
  settings: Settings
  theme: Theme
  themeMode: ThemeMode
  signIn: (id: string) => Promise<void>
  signOut: () => Promise<void>
  createProfile: (name: string) => Promise<LocalProfile>
  refreshProfiles: () => Promise<void>
  retryLoad: () => Promise<void>
  updateSettings: (patch: Partial<Settings>) => void
  replaceSettings: (settings: Settings) => void
  updateProfileName: (name: string) => Promise<void>
  deleteProfile: (id: string) => Promise<void>
  reloadProfile: () => Promise<void>
  /** Bumped when a sync pulled changes from another device. */
  dataVersion: number
  bumpDataVersion: () => void
}

function describeLoadError(cause: unknown): string {
  if (cause instanceof Error && cause.message) return cause.message
  return 'The local database could not be opened.'
}

const AppContext = createContext<AppContextValue | null>(null)

export function AppProvider({ children }: { children: ReactNode }) {
  // Only the core families block the splash screen. Every other face loads
  // in the background when a profile (or a settings tap) asks for it.
  const [fontsLoaded, fontError] = useFonts(fontAssetsFor(CORE_FONT_FAMILIES) as never)
  const systemMode = useColorScheme()
  const [ready, setReady] = useState(false)
  const [profile, setProfile] = useState<LocalProfile | null>(null)
  const [profiles, setProfiles] = useState<LocalProfile[]>([])
  const [loadError, setLoadError] = useState<string | null>(null)
  const [settings, setSettings] = useState<Settings>(() => normalizeSettings({}))
  const [dataVersion, setDataVersion] = useState(0)
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const bumpDataVersion = useCallback(() => setDataVersion((value) => value + 1), [])

  const refreshProfiles = useCallback(async () => {
    try {
      setProfiles(await listProfiles())
      setLoadError(null)
    } catch (cause) {
      setLoadError(describeLoadError(cause))
      console.error('Could not load the local profiles', cause)
    }
  }, [])

  const load = useCallback(async () => {
    try {
      const active = await getActiveProfile()
      setProfile(active)
      if (active) setSettings(active.settings)
      await refreshProfiles()
      return active
    } catch (cause) {
      setLoadError(describeLoadError(cause))
      console.error('Could not load the active profile', cause)
      return null
    }
  }, [refreshProfiles])

  const retryLoad = useCallback(async () => {
    setLoadError(null)
    await load()
  }, [load])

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

  // A saved (or freshly picked) typeface that is not in the core set loads
  // now, after the first frame, instead of holding the splash screen.
  const uiFontFamily = settings.fontFamily
  const contentFontFamily = settings.contentFontFamily
  const classicDesign = settings.classicDesign
  useEffect(() => {
    loadFontFamilies(
      classicDesign
        ? ['inter', 'vazirmatn']
        : [uiFontFamily, contentFontFamily, 'vazirmatn'],
    )
  }, [uiFontFamily, contentFontFamily, classicDesign])

  // The debounced write remembers whose settings it holds so a profile
  // switch/unmount flushes it to the right profile instead of dropping it
  // or firing against a stale/deleted row.
  const pendingSave = useRef<{ id: string; next: Settings } | null>(null)
  const flushPendingSave = useCallback(() => {
    if (saveTimer.current) {
      clearTimeout(saveTimer.current)
      saveTimer.current = null
    }
    const pending = pendingSave.current
    pendingSave.current = null
    if (pending) void saveProfileSettings(pending.id, pending.next)
  }, [])
  useEffect(() => flushPendingSave, [flushPendingSave])

  const persist = useCallback(
    (next: Settings) => {
      if (!profile) return
      pendingSave.current = { id: profile.id, next }
      if (saveTimer.current) clearTimeout(saveTimer.current)
      saveTimer.current = setTimeout(() => {
        saveTimer.current = null
        const pending = pendingSave.current
        pendingSave.current = null
        if (pending) void saveProfileSettings(pending.id, pending.next)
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
      flushPendingSave()
      await persistActiveProfile(id)
      const next = await getActiveProfile()
      if (next) {
        setProfile(next)
        setSettings(next.settings)
      }
      await refreshProfiles()
    },
    [refreshProfiles, flushPendingSave],
  )

  const signOut = useCallback(async () => {
    flushPendingSave()
    await clearActiveProfile()
    setProfile(null)
    await refreshProfiles()
  }, [refreshProfiles, flushPendingSave])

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
      // A pending write for the profile being deleted is moot; for any other
      // profile flush it before the switch below can strand it.
      flushPendingSave()
      await removeProfile(id)
      if (profile?.id === id) {
        setProfile(null)
        await clearActiveProfile()
      }
      await refreshProfiles()
    },
    [profile, refreshProfiles, flushPendingSave],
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
      loadError,
      settings,
      theme,
      themeMode,
      signIn,
      signOut,
      createProfile,
      refreshProfiles,
      retryLoad,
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
      loadError,
      settings,
      theme,
      themeMode,
      signIn,
      signOut,
      createProfile,
      refreshProfiles,
      retryLoad,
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

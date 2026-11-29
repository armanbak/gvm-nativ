import { Stack, DarkTheme, DefaultTheme, ThemeProvider } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { useEffect } from 'react'
import { ActivityIndicator, Platform, View } from 'react-native'
import { NavigationBar } from 'expo-navigation-bar'
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { IconContext } from 'phosphor-react-native'
import { AppProvider, useApp } from '@/state/app-provider'
import { SyncProvider } from '@/state/sync-provider'
import { ImmersiveProvider, useImmersiveChrome } from '@/state/immersive'
import { AccountGate } from '@/features/account/account-gate'

function Root() {
  const { ready, profile, theme, themeMode } = useApp()
  const { immersive } = useImmersiveChrome()
  const insets = useSafeAreaInsets()
  const icons = {
    color: theme.colors.text,
    size: 24,
    weight: 'regular' as const,
    mirrored: false,
    duotoneOpacity: 0.2,
  }

  // Android's gesture bar is transparent under edge-to-edge. Paint the inset
  // behind it with the app background so the bar is always legible, and keep
  // its buttons in step with the active theme.
  const showNavBackground =
    Platform.OS === 'android' && !immersive && insets.bottom > 0

  useEffect(() => {
    if (Platform.OS !== 'android') return
    try {
      NavigationBar.setStyle(themeMode === 'dark' ? 'dark' : 'light')
    } catch {
      /* Some OEM builds reject the system-bar style; the filler still shows. */
    }
  }, [themeMode])

  const navBackground = showNavBackground ? (
    <View
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        height: insets.bottom,
        backgroundColor: theme.colors.bg,
        zIndex: 100,
        elevation: 100,
      }}
    />
  ) : null

  if (!ready) {
    return (
      <IconContext.Provider value={icons}>
        <View style={{ flex: 1, backgroundColor: theme.colors.bg }}>
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            <ActivityIndicator color={theme.colors.accent} />
          </View>
          {navBackground}
        </View>
      </IconContext.Provider>
    )
  }

  if (!profile) {
    return (
      <IconContext.Provider value={icons}>
        <StatusBar
          hidden={immersive}
          style={themeMode === 'dark' ? 'light' : 'dark'}
        />
        <View style={{ flex: 1 }}>
          <AccountGate />
          {navBackground}
        </View>
      </IconContext.Provider>
    )
  }

  const base = themeMode === 'dark' ? DarkTheme : DefaultTheme
  const navTheme = {
    ...base,
    dark: themeMode === 'dark',
    colors: {
      ...base.colors,
      primary: theme.colors.accent,
      background: theme.colors.bg,
      card: theme.colors.surface,
      text: theme.colors.text,
      border: theme.colors.border,
      notification: theme.colors.accent,
    },
  }

  return (
    <IconContext.Provider
      value={icons}
    >
      <ThemeProvider value={navTheme}>
        <StatusBar
          hidden={immersive}
          style={themeMode === 'dark' ? 'light' : 'dark'}
        />
        <View style={{ flex: 1 }}>
          <Stack
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: theme.colors.bg },
              animation: theme.motion === 'reduced' ? 'none' : 'slide_from_right',
            }}
          >
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="settings" />
            <Stack.Screen name="focus-schedule" />
            <Stack.Screen name="words/new" options={{ animation: 'slide_from_bottom' }} />
            <Stack.Screen name="words/[wordId]" />
          </Stack>
          {navBackground}
        </View>
      </ThemeProvider>
    </IconContext.Provider>
  )
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ImmersiveProvider>
          <AppProvider>
            <SyncProvider>
              <Root />
            </SyncProvider>
          </AppProvider>
        </ImmersiveProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  )
}

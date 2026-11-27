import { Stack, DarkTheme, DefaultTheme, ThemeProvider } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { ActivityIndicator, View } from 'react-native'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { IconContext } from 'phosphor-react-native'
import { AppProvider, useApp } from '@/state/app-provider'
import { SyncProvider } from '@/state/sync-provider'
import { ImmersiveProvider, useImmersiveChrome } from '@/state/immersive'
import { AccountGate } from '@/features/account/account-gate'

function Root() {
  const { ready, profile, theme, themeMode } = useApp()
  const { immersive } = useImmersiveChrome()
  const icons = {
    color: theme.colors.text,
    size: 24,
    weight: 'regular' as const,
    mirrored: false,
    duotoneOpacity: 0.2,
  }

  if (!ready) {
    return (
      <IconContext.Provider value={icons}>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.bg }}>
          <ActivityIndicator color={theme.colors.accent} />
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
        <AccountGate />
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

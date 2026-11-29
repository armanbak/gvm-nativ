import { Stack, DarkTheme, DefaultTheme, ThemeProvider } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { useEffect, useRef, type ReactNode } from 'react'
import {
  ActivityIndicator,
  Platform,
  StyleSheet,
  View,
  type ViewInstance,
} from 'react-native'
import { NavigationBar } from 'expo-navigation-bar'
import { BlurTargetView, BlurView } from 'expo-blur'
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { IconContext } from 'phosphor-react-native'
import { AppProvider, useApp } from '@/state/app-provider'
import { SyncProvider } from '@/state/sync-provider'
import { ImmersiveProvider, useImmersiveChrome } from '@/state/immersive'
import { AccountGate } from '@/features/account/account-gate'
import { rgba } from '@/theme/tokens'

/**
 * Android's system navigation area is transparent under edge-to-edge, so the
 * app paints it. Blur whatever is behind that strip, then lay a translucent
 * theme-coloured tint over it; the buttons follow the light/dark style set in
 * Root. The blur target is a sibling of the backdrop, never part of it.
 */
function AppFrame({ children }: { children: ReactNode }) {
  const { theme, themeMode } = useApp()
  const { immersive } = useImmersiveChrome()
  const insets = useSafeAreaInsets()
  const blurTarget = useRef<ViewInstance>(null)
  const showBackdrop = Platform.OS === 'android' && !immersive && insets.bottom > 0

  return (
    <View style={{ flex: 1 }}>
      {Platform.OS === 'android' ? (
        <BlurTargetView ref={blurTarget} collapsable={false} style={{ flex: 1 }}>
          {children}
        </BlurTargetView>
      ) : (
        children
      )}
      {showBackdrop ? (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 0,
            height: insets.bottom,
            overflow: 'hidden',
            zIndex: 100,
            elevation: 100,
          }}
        >
          <BlurView
            blurTarget={blurTarget}
            blurMethod="dimezisBlurViewSdk31Plus"
            intensity={themeMode === 'dark' ? 46 : 34}
            tint={themeMode === 'dark' ? 'dark' : 'light'}
            style={StyleSheet.absoluteFill}
          />
          <View
            style={[
              StyleSheet.absoluteFill,
              {
                backgroundColor: rgba(
                  theme.colors.bg,
                  themeMode === 'dark' ? 0.58 : 0.66,
                ),
              },
            ]}
          />
        </View>
      ) : null}
    </View>
  )
}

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

  useEffect(() => {
    if (Platform.OS !== 'android') return
    try {
      NavigationBar.setStyle(themeMode === 'dark' ? 'dark' : 'light')
    } catch {
      /* Some OEM builds reject the system-bar style; the backdrop still shows. */
    }
  }, [themeMode, immersive])

  let content: ReactNode
  if (!ready) {
    content = (
      <View style={{ flex: 1, backgroundColor: theme.colors.bg }}>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator color={theme.colors.accent} />
        </View>
      </View>
    )
  } else if (!profile) {
    content = (
      <>
        <StatusBar
          hidden={immersive}
          style={themeMode === 'dark' ? 'light' : 'dark'}
        />
        <View style={{ flex: 1 }}>
          <AccountGate />
        </View>
      </>
    )
  } else {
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
    content = (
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
        </View>
      </ThemeProvider>
    )
  }

  return (
    <IconContext.Provider value={icons}>
      <AppFrame>{content}</AppFrame>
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

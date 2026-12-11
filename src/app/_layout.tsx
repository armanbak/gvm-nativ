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
import { MiniPlayerProvider } from '@/state/miniplayer'
import { MiniPlayerOverlay } from '@/features/watch/miniplayer-view'
import { loadDownloadQueue } from '@/features/watch/download-manager'
import { AccountGate } from '@/features/account/account-gate'
import { rgba } from '@/theme/tokens'

/**
 * Android's system navigation area is transparent under edge-to-edge, so the
 * app paints it. Blur whatever is behind that strip, then lay a translucent
 * theme-coloured tint over it; the system buttons are themed here as well. The
 * blur target is a sibling of the backdrop, never part of it.
 */
function AppFrame({ children }: { children: ReactNode }) {
  const { theme, themeMode } = useApp()
  const { immersive } = useImmersiveChrome()
  const insets = useSafeAreaInsets()
  const blurTarget = useRef<ViewInstance>(null)
  const showBackdrop = Platform.OS === 'android' && !immersive && insets.bottom > 0

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.bg }}>
      {Platform.OS === 'android' ? (
        <>
          {/*
           * `light` paints light (white) system buttons, `dark` paints dark
           * ones — the opposite of the app theme names. Keep the two mapped
           * explicitly so the buttons always contrast with the tint below.
           */}
          <NavigationBar
            style={themeMode === 'dark' ? 'light' : 'dark'}
            hidden={immersive}
          />
          <BlurTargetView
            ref={blurTarget}
            collapsable={false}
            style={{ flex: 1, backgroundColor: theme.colors.bg }}
          >
            {children}
          </BlurTargetView>
        </>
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
            intensity={themeMode === 'dark' ? 58 : 48}
            tint={themeMode === 'dark' ? 'dark' : 'light'}
            style={StyleSheet.absoluteFill}
          />
          <View
            style={[
              StyleSheet.absoluteFill,
              {
                backgroundColor: rgba(
                  theme.colors.bg,
                  themeMode === 'dark' ? 0.76 : 0.82,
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
  // Resume the persisted download queue as soon as a profile exists, even
  // when the app lands on another tab: queued jobs pump immediately and
  // interrupted ones surface as resumable instead of waiting for a Watch visit.
  useEffect(() => {
    if (profile) void loadDownloadQueue()
  }, [profile])
  const { immersive } = useImmersiveChrome()
  const icons = {
    color: theme.colors.text,
    size: 24,
    weight: 'regular' as const,
    mirrored: false,
    duotoneOpacity: 0.2,
  }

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
        <MiniPlayerProvider>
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
            <MiniPlayerOverlay />
          </View>
        </MiniPlayerProvider>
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

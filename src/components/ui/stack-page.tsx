import { router } from 'expo-router'
import type { ComponentRef, ReactNode, Ref } from 'react'
import { Pressable, ScrollView, View } from 'react-native'
import { ArrowLeft } from 'phosphor-react-native'
import { useApp } from '@/state/app-provider'
import { Page } from './layout'
import { AppText } from './text'
import { SettingsButton } from './settings-button'

/**
 * Page wrapper for stack screens with a compact back header. The header sits
 * OUTSIDE the scrolling content so the back button stays reachable on long
 * forms; `onBackPress` lets a screen guard the exit (e.g. unsaved changes).
 */
export function StackPage({
  title,
  children,
  actions,
  scroll = true,
  showSettings = true,
  background = false,
  onBackPress,
  scrollRef,
}: {
  title: string
  children: ReactNode
  actions?: ReactNode
  scroll?: boolean
  showSettings?: boolean
  /** Settings is the only stack screen with the decorative background. */
  background?: boolean
  /** Overrides the default back navigation (dirty-form guards etc.). */
  onBackPress?: () => void
  /** Lets a form scroll to its error banner after a failed save. */
  scrollRef?: Ref<ComponentRef<typeof ScrollView>>
}) {
  const { theme } = useApp()
  const goBack =
    onBackPress ??
    (() => {
      // The imperative router is briefly unbound while Expo Router rebinds
      // its bridge between navigations; an unguarded call there throws and
      // crashes the app. Retry on the next tick instead.
      const attempt = () => {
        try {
          if (router.canGoBack()) router.back()
          else router.replace('/library')
          return true
        } catch {
          return false
        }
      }
      if (!attempt()) setTimeout(attempt, 50)
    })
  return (
    <Page
      scroll={false}
      aboveNav={false}
      background={background}
      edges={['top', 'bottom', 'left', 'right']}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
          paddingTop: 4,
          paddingBottom: 14,
        }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Go back"
          onPress={goBack}
          hitSlop={6}
          style={({ pressed }) => ({
            width: 44,
            height: 44,
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: theme.radius.control,
            backgroundColor: pressed ? theme.colors.surface2 : 'transparent',
          })}
        >
          <ArrowLeft size={22} color={theme.colors.text} weight="bold" />
        </Pressable>
        <View style={{ flex: 1, minWidth: 0 }}>
          <AppText size="lg" weight="700" numberOfLines={1}>
            {title}
          </AppText>
        </View>
        {actions}
        {showSettings ? <SettingsButton size={36} /> : null}
      </View>
      {scroll ? (
        <ScrollView
          ref={scrollRef}
          style={{ flex: 1 }}
          contentContainerStyle={{ flexGrow: 1, paddingBottom: 24 }}
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets
          showsVerticalScrollIndicator={false}
        >
          {children}
        </ScrollView>
      ) : (
        children
      )}
    </Page>
  )
}

import { router } from 'expo-router'
import type { ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import { ArrowLeft } from 'phosphor-react-native'
import { useApp } from '@/state/app-provider'
import { Page } from './layout'
import { AppText } from './text'
import { SettingsButton } from './settings-button'

/** Page wrapper for stack screens with a compact back header. */
export function StackPage({
  title,
  children,
  actions,
  scroll = true,
  showSettings = true,
  background = false,
}: {
  title: string
  children: ReactNode
  actions?: ReactNode
  scroll?: boolean
  showSettings?: boolean
  /** Settings is the only stack screen with the decorative background. */
  background?: boolean
}) {
  const { theme } = useApp()
  return (
    <Page
      scroll={scroll}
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
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/library'))}
          style={({ pressed }) => ({
            width: 38,
            height: 38,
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
      {children}
    </Page>
  )
}

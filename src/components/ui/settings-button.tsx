import { Pressable, StyleSheet, View } from 'react-native'
import { BlurView } from 'expo-blur'
import { router } from 'expo-router'
import { GearSix } from 'phosphor-react-native'
import { useApp } from '@/state/app-provider'
import { rgba } from '@/theme/tokens'

/**
 * The same glassy gear on every destination. iOS gets a real blur; Android
 * falls back to a translucent surface because blur needs a blur target there.
 */
export function SettingsButton({ size = 40 }: { size?: number }) {
  const { theme } = useApp()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Settings"
      hitSlop={8}
      onPress={() => {
        // Guarded like StackPage: the imperative router can be momentarily
        // unbound while Expo Router rebinds between navigations.
        try {
          router.push('/settings')
        } catch {
          setTimeout(() => {
            try {
              router.push('/settings')
            } catch {
              /* a later tap will work once the bridge has rebound */
            }
          }, 50)
        }
      }}
      style={({ pressed }) => [
        styles.base,
        {
          width: size,
          height: size,
          borderColor: rgba(theme.colors.borderStrong, theme.mode === 'dark' ? 0.65 : 0.8),
          backgroundColor: rgba(theme.colors.surface, theme.mode === 'dark' ? 0.55 : 0.68),
          shadowColor: '#000000',
          shadowOpacity: theme.mode === 'dark' ? 0.3 : 0.08,
          opacity: pressed ? 0.72 : 1,
        },
      ]}
    >
      <BlurView
        intensity={theme.mode === 'dark' ? 34 : 26}
        tint={theme.mode === 'dark' ? 'dark' : 'light'}
        style={StyleSheet.absoluteFill}
      />
      <View style={styles.inner}>
        <GearSix size={Math.round(size * 0.48)} weight="bold" color={theme.colors.text} />
      </View>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  base: {
    borderRadius: 999,
    borderWidth: 1,
    overflow: 'hidden',
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },
  inner: { flex: 1, alignItems: 'center', justifyContent: 'center' },
})

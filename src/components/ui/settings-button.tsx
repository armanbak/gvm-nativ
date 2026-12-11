import { Pressable, StyleSheet, View } from 'react-native'
import { router } from 'expo-router'
import { GearSix } from 'phosphor-react-native'
import { useApp } from '@/state/app-provider'
import { rgba } from '@/theme/tokens'

/**
 * The same gear button on every destination. A translucent surface only —
 * the real blur that used to sit here re-sampled its backdrop on every frame
 * of every page header, which cost more than it was worth.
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

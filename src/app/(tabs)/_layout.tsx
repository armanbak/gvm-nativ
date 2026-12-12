import { useEffect } from 'react'
import { Tabs } from 'expo-router'
import { Pressable, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { BottomTabBarProps } from 'expo-router/js-tabs'
import type { Icon } from 'phosphor-react-native'
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated'
import { useApp } from '@/state/app-provider'
import { rgba } from '@/theme/tokens'
import { GlassBackdrop, glassSurface } from '@/components/ui/glass'
import { useImmersiveChrome } from '@/state/immersive'
import { NAV_ITEMS, orderedNavItems } from '@/features/navigation/nav-items'
import {
  TAB_BAR_HEIGHT,
  TAB_BAR_TOP_PAD,
  tabBarBottomPadding,
} from '@/theme/chrome'

function TabItem({
  label,
  IconComponent,
  active,
  onPress,
  onLongPress,
}: {
  label: string
  IconComponent: Icon
  active: boolean
  onPress: () => void
  onLongPress: () => void
}) {
  const { theme } = useApp()
  const scale = useSharedValue(1)
  const pillProgress = useSharedValue(active ? 1 : 0)
  const reduce = theme.motion === 'reduced'
  useEffect(() => {
    pillProgress.value = active
      ? reduce
        ? 1
        : withTiming(1, { duration: 200, easing: Easing.bezier(0.22, 1, 0.36, 1) })
      : 0
  }, [active, pillProgress, reduce])
  const animated = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }))
  const pillAnimated = useAnimatedStyle(() => ({
    opacity: pillProgress.value,
    transform: [{ scale: 0.92 + pillProgress.value * 0.08 }],
  }))
  // A tiny spring hop when this tab becomes active; one icon at a time.
  const hop = useSharedValue(1)
  useEffect(() => {
    if (!active || reduce) return
    hop.value = 1.18
    hop.value = withSpring(1, { damping: 11, stiffness: 380 })
  }, [active, hop, reduce])
  const hopAnimated = useAnimatedStyle(() => ({
    transform: [{ scale: hop.value }],
  }))
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      onLongPress={onLongPress}
      onPressIn={() => {
        if (theme.motion === 'full') scale.set(withTiming(0.9, { duration: 90 }))
      }}
      onPressOut={() => {
        if (theme.motion === 'full') scale.set(withTiming(1, { duration: 140 }))
      }}
      style={styles.tab}
    >
      {active ? (
        <Animated.View
          style={[
            styles.pill,
            {
              backgroundColor: theme.colors.accentSoft,
              borderColor: rgba(theme.colors.accent, 0.16),
            },
            pillAnimated,
          ]}
        />
      ) : null}
      <Animated.View style={[animated, hopAnimated]}>
        <IconComponent
          size={23}
          weight={active ? 'fill' : 'regular'}
          color={active ? theme.colors.accentStrong : theme.colors.textMuted}
        />
      </Animated.View>
    </Pressable>
  )
}

function BottomBar({ state, emitter, navigateToTab }: BottomTabBarProps) {
  const { theme, settings } = useApp()
  const { immersive } = useImmersiveChrome()
  const insets = useSafeAreaInsets()
  if (immersive) return null

  const routes = new Map(
    state.routes.map((route, index) => [route.name, { route, index }]),
  )
  const items = orderedNavItems(settings.navOrder, settings.hiddenNavItems)

  return (
    <View
      pointerEvents="box-none"
      style={[styles.barWrap, { paddingBottom: tabBarBottomPadding(insets.bottom) }]}
    >
      <View
        style={[
          styles.bar,
          {
            backgroundColor: glassSurface(theme, 0.78),
            borderColor: theme.colors.border,
            shadowColor: '#14161e',
          },
        ]}
      >
        <GlassBackdrop capture intensity={55} style={{ borderRadius: 22, overflow: 'hidden' }} />
        {items.map((item) => {
          const entry = routes.get(item.id)
          if (!entry) return null
          const active = state.index === entry.index
          return (
            <TabItem
              key={item.id}
              label={item.label}
              IconComponent={item.icon}
              active={active}
              onPress={() => {
                const event = emitter.emit({
                  type: 'tabPress',
                  target: entry.route.key,
                  canPreventDefault: true,
                })
                if (!active && !event.defaultPrevented) navigateToTab(entry.route.key)
              }}
              onLongPress={() => {
                emitter.emit({ type: 'tabLongPress', target: entry.route.key })
              }}
            />
          )
        })}
      </View>
    </View>
  )
}

export default function TabsLayout() {
  return (
    <Tabs
      // Explicit: hardware back at a tab root exits instead of jumping to the
      // first tab (the library) and resurrecting its preserved sub-view.
      backBehavior="none"
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: 'transparent' },
        // Inactive tabs freeze their JS instead of re-rendering timers,
        // lists and pulses in the background while another page is on top.
        freezeOnBlur: true,
      }}
      tabBar={(props) => <BottomBar {...props} />}
    >
      {NAV_ITEMS.map((item) => (
        <Tabs.Screen
          key={item.id}
          name={item.id}
          options={{ title: item.label }}
        />
      ))}
    </Tabs>
  )
}

const styles = StyleSheet.create({
  barWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 20,
    paddingHorizontal: 10,
    paddingTop: TAB_BAR_TOP_PAD,
  },
  bar: {
    flexDirection: 'row',
    alignItems: 'stretch',
    height: TAB_BAR_HEIGHT,
    borderRadius: 22,
    borderWidth: 1,
    shadowOpacity: 0.12,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 8 },
    elevation: 0,
    paddingHorizontal: 2,
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 56,
  },
  pill: {
    position: 'absolute',
    left: 4,
    right: 4,
    top: 6,
    bottom: 6,
    borderWidth: 1,
    borderRadius: 16,
  },
})

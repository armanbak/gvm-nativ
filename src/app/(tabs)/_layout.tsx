import { Tabs } from 'expo-router'
import { Pressable, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { BottomTabBarProps } from 'expo-router/js-tabs'
import {
  BookOpen,
  Books,
  ChalkboardTeacher,
  Flask,
  Folders,
  GraduationCap,
  MonitorPlay,
  TrayArrowDown,
  type Icon,
} from 'phosphor-react-native'
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { useApp } from '@/state/app-provider'

const TABS: { name: string; label: string; icon: Icon }[] = [
  { name: 'library', label: 'Library', icon: Books },
  { name: 'read', label: 'Read', icon: BookOpen },
  { name: 'learn', label: 'Learn', icon: GraduationCap },
  { name: 'watch', label: 'Watch', icon: MonitorPlay },
  { name: 'lab', label: 'Lab', icon: Flask },
  { name: 'review', label: 'Text Check', icon: ChalkboardTeacher },
  { name: 'categories', label: 'Categories', icon: Folders },
  { name: 'import', label: 'Import', icon: TrayArrowDown },
]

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
  const animated = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }))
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
        <View
          style={[
            styles.pill,
            {
              backgroundColor: theme.colors.accentSoft,
              borderRadius: theme.radius.control,
            },
          ]}
        />
      ) : null}
      <Animated.View style={animated}>
        <IconComponent
          size={23}
          weight={active ? 'fill' : 'regular'}
          color={active ? theme.colors.accentStrong : theme.colors.textMuted}
        />
      </Animated.View>
    </Pressable>
  )
}

function BottomBar({ state, descriptors, emitter, navigateToTab }: BottomTabBarProps) {
  const { theme } = useApp()
  const insets = useSafeAreaInsets()
  return (
    <View
      style={[
        styles.barWrap,
        { paddingBottom: Math.max(insets.bottom, 10), backgroundColor: 'transparent' },
      ]}
    >
      <View
        style={[
          styles.bar,
          {
            backgroundColor: theme.colors.surface,
            borderColor: theme.colors.border,
            shadowColor: '#14161e',
          },
        ]}
      >
        {state.routes.map((route, index) => {
          const item = TABS.find((tab) => tab.name === route.name)
          if (!item) return null
          const active = state.index === index
          const options = descriptors[route.key]?.options
          return (
            <TabItem
              key={route.key}
              label={item.label}
              IconComponent={item.icon}
              active={active}
              onPress={() => {
                const event = emitter.emit({
                  type: 'tabPress',
                  target: route.key,
                  canPreventDefault: true,
                })
                if (!active && !event.defaultPrevented) navigateToTab(route.key)
              }}
              onLongPress={() => {
                emitter.emit({ type: 'tabLongPress', target: route.key })
                void options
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
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: 'transparent' } }}
      tabBar={(props) => <BottomBar {...props} />}
    >
      {TABS.map((tab) => (
        <Tabs.Screen
          key={tab.name}
          name={tab.name}
          options={{ title: tab.label }}
        />
      ))}
    </Tabs>
  )
}

const styles = StyleSheet.create({
  barWrap: {
    paddingHorizontal: 10,
    paddingTop: 6,
    backgroundColor: 'transparent',
  },
  bar: {
    flexDirection: 'row',
    alignItems: 'stretch',
    height: 58,
    borderRadius: 22,
    borderWidth: 1,
    shadowOpacity: 0.06,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 4,
    paddingHorizontal: 2,
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 52,
  },
  pill: {
    position: 'absolute',
    left: 2,
    right: 2,
    top: 5,
    bottom: 5,
  },
})

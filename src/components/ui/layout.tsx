import { useEffect, type ReactNode } from 'react'
import {
  ScrollView,
  StyleSheet,
  View,
  type ScrollViewProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native'
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'
import { BackgroundLayer } from './background'
import { AppText } from './text'
import { SettingsButton } from './settings-button'
import { LogoMark } from '@/components/brand/logo'
import { useApp } from '@/state/app-provider'
import { aboveTabBar } from '@/theme/chrome'

interface PageProps {
  children: ReactNode
  /** Renders inside a vertical ScrollView. */
  scroll?: boolean
  /** Horizontal gutter. */
  pad?: boolean
  style?: StyleProp<ViewStyle>
  contentStyle?: StyleProp<ViewStyle>
  edges?: ('top' | 'bottom' | 'left' | 'right')[]
  /** Extra room above the floating tab bar. */
  aboveNav?: boolean
  /** Paints the decorative theme background. Only Settings opts in. */
  background?: boolean
  refreshControl?: ScrollViewProps['refreshControl']
}

/** Background, safe area and scroll behaviour shared by every destination. */
export function Page({
  children,
  scroll = true,
  pad = true,
  style,
  contentStyle,
  edges = ['top', 'left', 'right'],
  aboveNav = true,
  background = false,
  refreshControl,
}: PageProps) {
  const { theme } = useApp()
  const insets = useSafeAreaInsets()
  const inner: StyleProp<ViewStyle> = [
    pad && { paddingHorizontal: 16 },
    aboveNav && { paddingBottom: aboveTabBar(insets.bottom) },
    pad && { paddingTop: 8 },
    contentStyle,
  ]
  return (
    <View style={[styles.root, { backgroundColor: theme.colors.bg }, style]}>
      {background ? <BackgroundLayer /> : null}
      <SafeAreaView style={styles.flex} edges={edges}>
        {scroll ? (
          <ScrollView
            style={styles.flex}
            contentContainerStyle={inner}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            refreshControl={refreshControl}
          >
            {children}
          </ScrollView>
        ) : (
          <View style={[styles.flex, inner]}>{children}</View>
        )}
      </SafeAreaView>
    </View>
  )
}

interface PageHeaderProps {
  title: string
  actions?: ReactNode
  /** Optional content directly under the title. */
  children?: ReactNode
  /** The settings gear is part of every page header unless a screen opts out. */
  showSettings?: boolean
  /** Replaces the accent rule with the Wortschatz mark on the home screen. */
  brand?: boolean
}

/** Accent rule, title, trailing actions and the shared settings gear. */
export function PageHeader({
  title,
  actions,
  children,
  showSettings = true,
  brand = false,
}: PageHeaderProps) {
  const { theme } = useApp()
  const accentGrow = useSharedValue(theme.motion === 'reduced' ? 1 : 0)
  useEffect(() => {
    accentGrow.value =
      theme.motion === 'reduced'
        ? 1
        : withTiming(1, { duration: 620, easing: Easing.bezier(0.22, 1, 0.36, 1) })
  }, [accentGrow, theme.motion])
  const accentStyle = useAnimatedStyle(() => ({
    width: 8 + accentGrow.value * 32,
    opacity: accentGrow.value,
  }))
  return (
    <View style={styles.header}>
      <View style={styles.headerTop}>
        <View style={styles.headerText}>
          {brand ? (
            <View style={{ marginBottom: 10 }}>
              <LogoMark size={38} />
            </View>
          ) : (
            <Animated.View
              style={[
                {
                  height: 4,
                  borderRadius: 999,
                  backgroundColor: theme.colors.accent,
                  marginBottom: 10,
                },
                accentStyle,
              ]}
            />
          )}
          <AppText size="xl" weight="700" style={{ letterSpacing: -0.7 }} numberOfLines={2}>
            {title}
          </AppText>
        </View>
        {actions || showSettings ? (
          <View style={styles.headerActions}>
            {actions}
            {showSettings ? <SettingsButton /> : null}
          </View>
        ) : null}
      </View>
      {children}
    </View>
  )
}

interface SectionProps {
  title?: string
  children: ReactNode
  actions?: ReactNode
  style?: StyleProp<ViewStyle>
}

/** A settings/content card with an optional small uppercase heading. */
export function Section({ title, children, actions, style }: SectionProps) {
  const { theme } = useApp()
  const glass = theme.cardStyle === 'glass'
  const rise = useSharedValue(theme.motion === 'reduced' ? 1 : 0)
  useEffect(() => {
    rise.value =
      theme.motion === 'reduced'
        ? 1
        : withTiming(1, { duration: 520, easing: Easing.bezier(0.22, 1, 0.36, 1) })
  }, [rise, theme.motion])
  const riseStyle = useAnimatedStyle(() => ({
    opacity: rise.value,
    transform: [
      { translateY: (1 - rise.value) * 10 },
      { scale: 0.996 + rise.value * 0.004 },
    ],
  }))
  return (
    <Animated.View
      style={[
        {
          backgroundColor: glass ? withAlpha(theme.colors.surface, 0.82) : theme.colors.surface,
          borderColor: glass ? withAlpha(theme.colors.border, 0.7) : theme.colors.border,
          borderWidth: 1,
          borderRadius: theme.radius.card,
          padding: theme.layout.cardPad,
          shadowColor: '#14161e',
          shadowOpacity:
            theme.cardStyle === 'elevated' ? (theme.mode === 'dark' ? 0.32 : 0.1) : 0,
          shadowRadius: 18,
          shadowOffset: { width: 0, height: 8 },
          elevation: theme.cardStyle === 'elevated' ? 2 : 0,
        },
        riseStyle,
        style,
      ]}
    >
      {title || actions ? (
        <View style={styles.sectionHead}>
          {title ? (
            <AppText size="xs" weight="700" muted style={{ letterSpacing: 0.8, textTransform: 'uppercase' }}>
              {title}
            </AppText>
          ) : (
            <View />
          )}
          {actions}
        </View>
      ) : null}
      {children}
    </Animated.View>
  )
}

export function MutedLabel({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <AppText
      size="xs"
      weight="700"
      muted
      style={[{ letterSpacing: 0.8, textTransform: 'uppercase', marginBottom: 8 }, style as never]}
    >
      {children}
    </AppText>
  )
}

export function Divider() {
  const { theme } = useApp()
  return <View style={{ height: 1, backgroundColor: theme.colors.border, marginVertical: 12 }} />
}

export function Row({
  children,
  gap = 8,
  wrap = true,
  align = 'center',
  justify = 'flex-start',
  style,
}: {
  children: ReactNode
  gap?: number
  wrap?: boolean
  align?: ViewStyle['alignItems']
  justify?: ViewStyle['justifyContent']
  style?: StyleProp<ViewStyle>
}) {
  return (
    <View
      style={[
        { flexDirection: 'row', flexWrap: wrap ? 'wrap' : 'nowrap', gap, alignItems: align, justifyContent: justify },
        style,
      ]}
    >
      {children}
    </View>
  )
}

export function Stack({
  children,
  gap = 10,
  style,
}: {
  children: ReactNode
  gap?: number
  style?: StyleProp<ViewStyle>
}) {
  return <View style={[{ gap }, style]}>{children}</View>
}

function withAlpha(hex: string, alpha: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex)
  if (!m) return hex
  const n = Number.parseInt(m[1]!, 16)
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  header: { marginBottom: 18 },
  headerTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 },
  headerText: { flex: 1, minWidth: 0 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingTop: 4 },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
    minHeight: 16,
  },
})

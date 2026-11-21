import type { ReactNode } from 'react'
import {
  ScrollView,
  StyleSheet,
  View,
  type ScrollViewProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { BackgroundLayer } from './background'
import { AppText } from './text'
import { useApp } from '@/state/app-provider'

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
  refreshControl,
}: PageProps) {
  const { theme } = useApp()
  const inner: StyleProp<ViewStyle> = [
    pad && { paddingHorizontal: 16 },
    aboveNav && { paddingBottom: 88 },
    pad && { paddingTop: 8 },
    contentStyle,
  ]
  return (
    <View style={[styles.root, { backgroundColor: theme.colors.bg }, style]}>
      <BackgroundLayer />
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
  description?: string
  actions?: ReactNode
  /** Optional content directly under the title. */
  children?: ReactNode
}

/** Accent rule, title, muted description and trailing actions. */
export function PageHeader({ title, description, actions, children }: PageHeaderProps) {
  const { theme } = useApp()
  return (
    <View style={styles.header}>
      <View style={styles.headerTop}>
        <View style={styles.headerText}>
          <View
            style={{
              width: 40,
              height: 4,
              borderRadius: 999,
              backgroundColor: theme.colors.accent,
              marginBottom: 10,
            }}
          />
          <AppText size="xl" weight="700" style={{ letterSpacing: -0.7 }} numberOfLines={2}>
            {title}
          </AppText>
          {description ? (
            <AppText size="base" muted style={{ marginTop: 4, maxWidth: 540 }}>
              {description}
            </AppText>
          ) : null}
        </View>
        {actions ? <View style={styles.headerActions}>{actions}</View> : null}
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
  return (
    <View
      style={[
        {
          backgroundColor: glass ? withAlpha(theme.colors.surface, 0.82) : theme.colors.surface,
          borderColor: glass ? withAlpha(theme.colors.border, 0.7) : theme.colors.border,
          borderWidth: 1,
          borderRadius: theme.radius.card,
          padding: theme.layout.cardPad,
          shadowColor: '#14161e',
          shadowOpacity: theme.cardStyle === 'elevated' ? (theme.mode === 'dark' ? 0.28 : 0.06) : 0,
          shadowRadius: 12,
          shadowOffset: { width: 0, height: 6 },
          elevation: theme.cardStyle === 'elevated' ? 2 : 0,
        },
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
    </View>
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

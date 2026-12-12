import { useEffect, type ReactNode } from 'react'
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useApp } from '@/state/app-provider'
import { AppText } from './text'
import { IconButton } from './button'
import { GlassBackdrop, glassSurface } from './glass'
import { X } from 'phosphor-react-native'

interface SheetProps {
  visible: boolean
  onClose: () => void
  title?: string
  description?: string
  children: ReactNode
  /** Percent of screen height the sheet may occupy. */
  height?: number
  footer?: ReactNode
  /** Icon tile shown before the title (web player-settings sheet). */
  headerIcon?: ReactNode
  /** Overrides the theme scrim (web player sheet uses black/65). */
  scrimColor?: string
  /** 12px description under the title (web player sheet). */
  compactHeader?: boolean
}

/** Bottom sheet used for pickers, dialogs and quick forms. */
export function Sheet({
  visible,
  onClose,
  title,
  description,
  children,
  height = 72,
  footer,
  headerIcon,
  scrimColor,
  compactHeader = false,
}: SheetProps) {
  const { theme } = useApp()
  const insets = useSafeAreaInsets()
  // The scrim fades in place while only the sheet panel slides up. The Modal's
  // own "slide" animation moved the dim layer with the sheet, which looked
  // like the background itself was being dragged upwards.
  const progress = useSharedValue(visible ? 1 : 0)
  const reduce = theme.motion === 'reduced'
  useEffect(() => {
    progress.value = visible
      ? reduce
        ? 1
        : withSpring(1, { damping: 26, stiffness: 260, mass: 0.9 })
      : reduce
        ? 0
        : withTiming(0, { duration: 180, easing: Easing.in(Easing.cubic) })
  }, [visible, reduce, progress])

  const scrimStyle = useAnimatedStyle(() => ({ opacity: progress.value }))
  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - progress.value) * 48 }],
  }))

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
      supportedOrientations={[
        'portrait',
        'portrait-upside-down',
        'landscape',
        'landscape-left',
        'landscape-right',
      ]}
    >
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        <View style={styles.fill}>
          <Animated.View
            style={[styles.scrim, { backgroundColor: scrimColor ?? theme.colors.scrim }, scrimStyle]}
          >
            <Pressable style={styles.fill} onPress={onClose} accessibilityLabel="Close sheet" />
          </Animated.View>
          <Animated.View
            style={[
              styles.sheet,
              {
                backgroundColor: glassSurface(theme, 0.85),
                borderColor: theme.colors.border,
                maxHeight: `${height}%` as never,
                paddingBottom: Math.max(insets.bottom, 14),
                borderTopLeftRadius: theme.radius.card + 8,
                borderTopRightRadius: theme.radius.card + 8,
              },
              sheetStyle,
            ]}
          >
            <GlassBackdrop
              intensity={45}
              style={{
                borderTopLeftRadius: theme.radius.card + 8,
                borderTopRightRadius: theme.radius.card + 8,
                overflow: 'hidden',
              }}
            />
            <View style={styles.grabberWrap}>
              <View style={[styles.grabber, { backgroundColor: theme.colors.border }]} />
            </View>
            {title ? (
              <View style={styles.head}>
                {headerIcon}
                <View style={{ flex: 1, minWidth: 0 }}>
                  <AppText size="lg" weight="700">
                    {title}
                  </AppText>
                  {description ? (
                    <AppText size={compactHeader ? 'xs' : 'sm'} muted style={{ marginTop: 2 }}>
                      {description}
                    </AppText>
                  ) : null}
                </View>
                <IconButton
                  size={36}
                  icon={<X size={17} weight="bold" color={theme.colors.textMuted} />}
                  accessibilityLabel="Close"
                  onPress={onClose}
                />
              </View>
            ) : null}
            <ScrollView
              style={{ flexGrow: 0, flexShrink: 1 }}
              contentContainerStyle={{ paddingHorizontal: 16, paddingTop: title ? 4 : 18, paddingBottom: 12 }}
              keyboardShouldPersistTaps="always"
              keyboardDismissMode="none"
              showsVerticalScrollIndicator={false}
            >
              {children}
            </ScrollView>
            {footer ? (
              <View style={[styles.footer, { borderTopColor: theme.colors.border }]}>{footer}</View>
            ) : null}
          </Animated.View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  )
}

interface DialogProps {
  visible: boolean
  onClose: () => void
  title: string
  description?: string
  children?: ReactNode
  footer?: ReactNode
  /** Side-by-side flex-1 footer buttons (web ConfirmDialog). */
  rowFooter?: boolean
  /** Fixed corner radius override (web watch dialogs use 24px). */
  radius?: number
  maxWidth?: number
  /** Show the 36px close button in the header (web Radix dialogs). */
  showClose?: boolean
  /** Icon rendered before the title. */
  titleIcon?: ReactNode
}

/** Small centred confirmation dialog. */
export function Dialog({
  visible,
  onClose,
  title,
  description,
  children,
  footer,
  rowFooter = false,
  radius,
  maxWidth = 420,
  showClose = false,
  titleIcon,
}: DialogProps) {
  const { theme } = useApp()
  const reduce = theme.motion === 'reduced'
  const progress = useSharedValue(0)
  useEffect(() => {
    progress.value = visible
      ? reduce
        ? 1
        : withSpring(1, { damping: 24, stiffness: 300, mass: 0.8 })
      : 0
  }, [visible, reduce, progress])
  const scrimStyle = useAnimatedStyle(() => ({ opacity: progress.value }))
  const panelStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [
      { scale: 0.94 + progress.value * 0.06 },
      { translateY: (1 - progress.value) * 10 },
    ],
  }))
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
      supportedOrientations={[
        'portrait',
        'portrait-upside-down',
        'landscape',
        'landscape-left',
        'landscape-right',
      ]}
    >
      <KeyboardAvoidingView behavior="padding" style={[styles.fill, styles.dialogFill]}>
        <Animated.View
          style={[styles.scrim, { backgroundColor: theme.colors.scrim }, scrimStyle]}
        >
          <Pressable style={styles.fill} onPress={onClose} accessibilityLabel="Close dialog" />
        </Animated.View>
        <Animated.View
          style={[
            {
              width: '100%',
              maxWidth,
              backgroundColor: glassSurface(theme, 0.85),
              borderColor: theme.colors.border,
              borderWidth: 1,
              borderRadius: radius ?? theme.radius.card,
              padding: theme.layout.cardPadLg,
              maxHeight: '88%',
              overflow: 'hidden',
            },
            panelStyle,
          ]}
        >
          <GlassBackdrop
            intensity={45}
            style={{ borderRadius: radius ?? theme.radius.card, overflow: 'hidden' }}
          />
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 16 }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                {titleIcon}
                <AppText size="lg" weight="700">
                  {title}
                </AppText>
              </View>
            </View>
            {showClose ? (
              <IconButton
                size={36}
                icon={<X size={18} weight="bold" color={theme.colors.textMuted} />}
                accessibilityLabel="Close"
                onPress={onClose}
              />
            ) : null}
          </View>
          <ScrollView
            style={{ flexShrink: 1 }}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            {description ? (
              <AppText size="base" muted style={{ marginTop: 8 }}>
                {description}
              </AppText>
            ) : null}
            {children}
          </ScrollView>
          {footer ? (
            rowFooter ? (
              <View style={{ marginTop: 20, flexDirection: 'row', gap: 8 }}>{footer}</View>
            ) : (
              <View style={{ marginTop: 16, gap: 8 }}>{footer}</View>
            )
          ) : null}
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  scrim: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    borderTopWidth: 1,
  },
  grabberWrap: { alignItems: 'center', paddingTop: 8, paddingBottom: 2 },
  grabber: { width: 40, height: 4, borderRadius: 999 },
  head: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 6,
  },
  footer: { gap: 8, paddingHorizontal: 16, paddingTop: 12, borderTopWidth: 1 },
  dialogFill: { alignItems: 'center', justifyContent: 'center', padding: 20 },
})

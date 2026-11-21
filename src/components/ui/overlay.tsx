import type { ReactNode } from 'react'
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useApp } from '@/state/app-provider'
import { AppText } from './text'
import { IconButton } from './button'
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
}

/** Bottom sheet used for pickers, dialogs and quick forms. */
export function Sheet({ visible, onClose, title, description, children, height = 72, footer }: SheetProps) {
  const { theme } = useApp()
  const insets = useSafeAreaInsets()
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.fill}>
        <Pressable style={[styles.scrim, { backgroundColor: theme.colors.scrim }]} onPress={onClose} />
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
              maxHeight: `${height}%` as never,
              paddingBottom: Math.max(insets.bottom, 14),
              borderTopLeftRadius: theme.radius.card + 6,
              borderTopRightRadius: theme.radius.card + 6,
            },
          ]}
        >
          <View style={styles.grabberWrap}>
            <View style={[styles.grabber, { backgroundColor: theme.colors.borderStrong }]} />
          </View>
          {title ? (
            <View style={styles.head}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <AppText size="lg" weight="700">
                  {title}
                </AppText>
                {description ? (
                  <AppText size="sm" muted style={{ marginTop: 2 }}>
                    {description}
                  </AppText>
                ) : null}
              </View>
              <IconButton
                icon={<X size={20} color={theme.colors.textMuted} />}
                accessibilityLabel="Close"
                onPress={onClose}
              />
            </View>
          ) : null}
          <ScrollView
            style={{ flexGrow: 0 }}
            contentContainerStyle={{ paddingHorizontal: 18, paddingTop: title ? 4 : 18, paddingBottom: 12 }}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {children}
          </ScrollView>
          {footer ? (
            <View style={[styles.footer, { borderTopColor: theme.colors.border }]}>{footer}</View>
          ) : null}
        </View>
      </View>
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
}

/** Small centred confirmation dialog. */
export function Dialog({ visible, onClose, title, description, children, footer }: DialogProps) {
  const { theme } = useApp()
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={[styles.fill, styles.dialogFill]}>
        <Pressable style={[styles.scrim, { backgroundColor: theme.colors.scrim }]} onPress={onClose} />
        <View
          style={{
            width: '100%',
            maxWidth: 420,
            backgroundColor: theme.colors.surface,
            borderColor: theme.colors.border,
            borderWidth: 1,
            borderRadius: theme.radius.card,
            padding: theme.layout.cardPadLg,
          }}
        >
          <AppText size="lg" weight="700">
            {title}
          </AppText>
          {description ? (
            <AppText size="base" muted style={{ marginTop: 6 }}>
              {description}
            </AppText>
          ) : null}
          {children}
          {footer ? <View style={{ marginTop: 16, gap: 8 }}>{footer}</View> : null}
        </View>
      </View>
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
    paddingHorizontal: 18,
    paddingTop: 8,
    paddingBottom: 6,
  },
  footer: { gap: 8, paddingHorizontal: 18, paddingTop: 12, borderTopWidth: 1 },
  dialogFill: { alignItems: 'center', justifyContent: 'center', padding: 20 },
})

import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react'
import {
  Dimensions,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native'
import { router } from 'expo-router'
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated'
import {
  Check,
  Desktop,
  GearSix,
  Moon,
  SignOut,
  SlidersHorizontal,
  Sun,
  Translate,
  UsersThree,
} from 'phosphor-react-native'
import type { ThemeChoice } from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { rgba } from '@/theme/tokens'
import { AppText } from './text'
import { Button } from './button'
import { Dialog } from './overlay'

const THEMES: { value: ThemeChoice; label: string; icon: typeof Sun }[] = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'System', icon: Desktop },
]

/** The guarded imperative navigation every header action here goes through. */
function guardNav(navigate: () => void): void {
  // The imperative router can be momentarily unbound while Expo Router
  // rebinds between navigations; retry on the next tick instead of crashing.
  try {
    navigate()
  } catch {
    setTimeout(() => {
      try {
        navigate()
      } catch {
        /* a later tap will work once the bridge has rebound */
      }
    }, 50)
  }
}

interface MenuRowProps {
  icon: ReactNode
  label: string
  onPress: () => void
  disabled?: boolean
  /** Leading slot ("●" for the active theme, a tick for Persian) — web parity. */
  indicator?: ReactNode
}

/** One dropdown row: 16px bold icon + label on a 9px-radius highlight (web). */
function MenuRow({ icon, label, onPress, disabled = false, indicator }: MenuRowProps) {
  const { theme } = useApp()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: 9,
        opacity: disabled ? 0.45 : 1,
        backgroundColor: pressed ? theme.colors.surface2 : 'transparent',
      })}
    >
      <View style={{ width: 14, alignItems: 'center' }}>{indicator}</View>
      {icon}
      <AppText size="sm" weight="500" numberOfLines={1} style={{ flexShrink: 1 }}>
        {label}
      </AppText>
    </Pressable>
  )
}

function MenuSeparator() {
  const { theme } = useApp()
  return <View style={{ height: 1, marginVertical: 4, backgroundColor: theme.colors.border }} />
}

function MenuLabel({ children }: { children: string }) {
  const { theme } = useApp()
  return (
    <AppText
      size="xs"
      weight="600"
      color={theme.colors.textMuted}
      style={{ paddingHorizontal: 12, paddingTop: 8, paddingBottom: 4, textTransform: 'uppercase' }}
    >
      {children}
    </AppText>
  )
}

/**
 * The same gear button on every destination — shape and position unchanged
 * (40px circle in `PageHeader`, 36px in `StackPage`) — but with the web
 * app's quick-access behaviour (`QuickAccessMenu` in gvm): tapping opens a
 * dropdown under the button instead of pushing Settings directly. Settings
 * is always offered; the theme switch, Persian toggle, profile switcher and
 * sign out appear only while their Settings → Quick access toggles are on.
 * The gear turns 90° while the menu is open (both skipped for reduced
 * motion), and the panel drops in from the top-right corner.
 */
export function SettingsButton({ size = 40 }: { size?: number }) {
  const { theme, settings, updateSettings, profile, profiles, signIn, signOut } = useApp()
  const { height: windowHeight } = useWindowDimensions()
  const reduceMotion = theme.motion === 'reduced'

  const [open, setOpen] = useState(false)
  const [anchor, setAnchor] = useState<{ top: number; right: number } | null>(null)
  const [confirmSignOut, setConfirmSignOut] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const [switchError, setSwitchError] = useState<string | null>(null)
  const [switchingId, setSwitchingId] = useState<string | null>(null)
  const [isPressed, setIsPressed] = useState(false)
  const buttonRef = useRef<ComponentRef<typeof View>>(null)

  // Web trigger motion: gear rotates to 90° while open (spring stiffness 420,
  // damping 22), the button itself squeezes to 0.9 while pressed.
  const rotation = useSharedValue(0)
  const pressScale = useSharedValue(1)
  useEffect(() => {
    rotation.value = reduceMotion
      ? open
        ? 90
        : 0
      : withSpring(open ? 90 : 0, { stiffness: 420, damping: 22 })
  }, [open, reduceMotion, rotation])

  useEffect(() => {
    pressScale.value = reduceMotion || !isPressed
      ? 1
      : withSpring(0.9, { stiffness: 500, damping: 30 })
  }, [isPressed, reduceMotion, pressScale])

  const gearStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${rotation.value}deg` }],
  }))
  const buttonScaleStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pressScale.value }],
  }))

  // Web panel entrance: fade + rise from y −6 at 0.97 scale (spring 480/34).
  const panelProgress = useSharedValue(0)
  useEffect(() => {
    if (!open) return
    panelProgress.value = reduceMotion ? 1 : 0
    if (!reduceMotion) {
      panelProgress.value = withSpring(1, { stiffness: 480, damping: 34 })
    }
  }, [open, reduceMotion, panelProgress])
  const panelStyle = useAnimatedStyle(() => ({
    opacity: panelProgress.value,
    transform: [
      { translateY: (1 - panelProgress.value) * -6 },
      { scale: 0.97 + panelProgress.value * 0.03 },
    ],
  }))

  const otherProfiles = profiles.filter((entry) => entry.id !== profile?.id)
  const showTheme = settings.showQuickTheme
  const showPersian = settings.showQuickPersian
  const showSignOut = settings.showQuickSignOut
  const showAccounts = settings.showQuickAccounts
  const showRest = showTheme || showPersian || showSignOut

  function openMenu(): void {
    setSwitchError(null)
    let placed = false
    const place = (top: number, right: number) => {
      placed = true
      setAnchor({ top, right })
      setOpen(true)
    }
    // Anchor the panel under the button, right-aligned (web: align="end",
    // sideOffset 6). measureInWindow is the header's own precedent.
    buttonRef.current?.measureInWindow((x, y, width, height) => {
      place(y + height + 6, Math.max(8, Dimensions.get('window').width - (x + width)))
    })
    // Fallback if the ref has no window position yet (top-right corner).
    setTimeout(() => {
      if (!placed) place(64, 16)
    }, 120)
  }

  function closeMenu(): void {
    setOpen(false)
  }

  function goSettings(): void {
    closeMenu()
    guardNav(() => router.push('/settings'))
  }

  /** Switching profiles drops the old profile's place, like the web app. */
  async function switchTo(id: string): Promise<void> {
    setSwitchError(null)
    setSwitchingId(id)
    try {
      await signIn(id)
      closeMenu()
      guardNav(() => router.replace('/library'))
    } catch {
      setSwitchError('Could not switch profiles. Try again.')
    } finally {
      setSwitchingId(null)
    }
  }

  /** Web radio behaviour: picking a theme applies it and closes the menu. */
  function chooseTheme(value: ThemeChoice): void {
    updateSettings({ theme: value })
    closeMenu()
  }

  async function confirmSignOutNow(): Promise<void> {
    setSigningOut(true)
    try {
      await signOut()
    } catch {
      /* the gate reappears on the next launch if the clear failed */
    } finally {
      setConfirmSignOut(false)
      setSigningOut(false)
    }
  }

  const iconColor = theme.colors.text
  const dot = (
    <View
      style={{
        width: 6,
        height: 6,
        borderRadius: 3,
        backgroundColor: theme.colors.text,
      }}
    />
  )

  return (
    <>
      <Animated.View style={buttonScaleStyle}>
        <View ref={buttonRef}>
          <Pressable
          accessibilityRole="button"
          accessibilityLabel="Quick settings"
          accessibilityState={{ expanded: open }}
          hitSlop={8}
          onPress={() => (open ? closeMenu() : openMenu())}
          onPressIn={() => setIsPressed(true)}
          onPressOut={() => setIsPressed(false)}
            style={({ pressed }) => [
              styles.base,
              {
                width: size,
                height: size,
                borderColor: rgba(theme.colors.borderStrong, theme.mode === 'dark' ? 0.65 : 0.8),
                backgroundColor: rgba(theme.colors.surface, theme.mode === 'dark' ? 0.55 : 0.68),
                shadowColor: '#000000',
                shadowOpacity: theme.mode === 'dark' ? 0.3 : 0.08,
                opacity: pressed && reduceMotion ? 0.72 : 1,
              },
            ]}
          >
            <Animated.View style={[styles.inner, gearStyle]}>
              <GearSix size={Math.round(size * 0.48)} weight="bold" color={iconColor} />
            </Animated.View>
          </Pressable>
        </View>
      </Animated.View>

      <Modal
        visible={open && anchor !== null}
        transparent
        animationType="none"
        statusBarTranslucent
        onRequestClose={closeMenu}
      >
        <View style={styles.fill}>
          {/* Non-modal in spirit: no dim, the page stays put while the menu
              is open (web keeps the page scrollbar for the same reason). */}
          <Pressable
            style={styles.fill}
            onPress={closeMenu}
            accessibilityLabel="Close menu"
            accessibilityRole="button"
          />
          <Animated.View
            style={[
              styles.panel,
              {
                top: anchor?.top ?? 64,
                right: anchor?.right ?? 16,
                borderRadius: theme.radius.card,
                maxHeight: windowHeight * 0.7,
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
                shadowOpacity: theme.mode === 'dark' ? 0.35 : 0.14,
              },
              panelStyle,
            ]}
          >
            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              <MenuRow
                icon={<SlidersHorizontal size={16} weight="bold" color={iconColor} />}
                label="Settings"
                onPress={goSettings}
              />

              {showAccounts && otherProfiles.length > 0 ? (
                <>
                  <MenuSeparator />
                  <MenuLabel>{profile?.name ? `Profile · ${profile.name}` : 'Profile'}</MenuLabel>
                  {otherProfiles.map((entry) => (
                    <MenuRow
                      key={entry.id}
                      icon={<UsersThree size={16} weight="bold" color={iconColor} />}
                      label={`Switch to ${entry.name}`}
                      disabled={switchingId !== null}
                      onPress={() => void switchTo(entry.id)}
                    />
                  ))}
                  {switchError ? (
                    <AppText
                      size="xs"
                      color={theme.colors.danger}
                      style={{ paddingHorizontal: 12, paddingVertical: 6 }}
                    >
                      {switchError}
                    </AppText>
                  ) : null}
                </>
              ) : null}

              {showRest ? <MenuSeparator /> : null}

              {showTheme ? (
                <>
                  <MenuLabel>Theme</MenuLabel>
                  {THEMES.map((option) => (
                    <MenuRow
                      key={option.value}
                      icon={<option.icon size={16} weight="bold" color={iconColor} />}
                      label={option.label}
                      indicator={settings.theme === option.value ? dot : null}
                      onPress={() => chooseTheme(option.value)}
                    />
                  ))}
                </>
              ) : null}

              {showTheme && (showPersian || showSignOut) ? <MenuSeparator /> : null}

              {showPersian ? (
                <MenuRow
                  icon={<Translate size={16} weight="bold" color={iconColor} />}
                  label="Show Persian text"
                  indicator={
                    settings.showPersian ? (
                      <Check size={13} weight="bold" color={iconColor} />
                    ) : null
                  }
                  onPress={() => updateSettings({ showPersian: !settings.showPersian })}
                />
              ) : null}

              {showPersian && showSignOut ? <MenuSeparator /> : null}

              {showSignOut ? (
                <MenuRow
                  icon={<SignOut size={16} weight="bold" color={iconColor} />}
                  label="Sign out"
                  onPress={() => {
                    closeMenu()
                    setConfirmSignOut(true)
                  }}
                />
              ) : null}
            </ScrollView>
          </Animated.View>
        </View>
      </Modal>

      <Dialog
        visible={confirmSignOut}
        onClose={() => setConfirmSignOut(false)}
        title="Sign out?"
        description="Your words stay on this profile. You can sign back in from the start screen."
        footer={
          <>
            <Button
              title="Sign out"
              variant="primary"
              full
              loading={signingOut}
              icon={<SignOut size={18} weight="bold" />}
              onPress={() => void confirmSignOutNow()}
            />
            <Button
              title="Cancel"
              variant="ghost"
              full
              onPress={() => setConfirmSignOut(false)}
            />
          </>
        }
      />
    </>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  base: {
    borderRadius: 999,
    borderWidth: 1,
    overflow: 'hidden',
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },
  inner: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  panel: {
    position: 'absolute',
    width: 248,
    borderWidth: 1,
    padding: 4,
    shadowColor: '#000000',
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
})

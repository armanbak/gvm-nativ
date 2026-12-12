import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
} from 'react'
import {
  BackHandler,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native'
import { router, usePathname } from 'expo-router'
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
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
import { EASE_OUT_EXPO } from './motion'
import { GlassBackdrop, glassSurface } from './glass'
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

/** Window-space anchor for the panel: just under the gear's right edge. */
interface MenuAnchor {
  top: number
  right: number
}

interface QuickMenuState {
  /** Null while closed; the last nonce is kept so nonces never repeat. */
  anchor: MenuAnchor | null
  ownerId: string | null
  /** Bumped on every open so the host can scope per-open state (the profile
   *  switch error) to this opening without an effect reset. */
  nonce: number
}

interface QuickMenuContextValue {
  isOpen: boolean
  ownerId: string | null
  openNonce: number
  /** Where the panel opens; set in the same state change as the open, so
   *  the panel never renders a frame at the previous gear's position. */
  anchor: MenuAnchor | null
  openMenu: (anchor: MenuAnchor, ownerId: string) => void
  closeMenu: () => void
}

const QuickMenuContext = createContext<QuickMenuContextValue | null>(null)

/**
 * Holds the one quick-access menu for the whole app. The panel itself lives
 * in `QuickMenuHost` at the root, mounted and laid out from the start — the
 * previous per-button RN `Modal` paid Android window presentation plus a
 * cold mount/layout of every row and icon on each open, and its entrance
 * spring started before the window was on screen, so the panel popped in
 * part-way. In-place at the root, opening is a single shared-value spring
 * whose first frame is already drawn.
 */
export function QuickMenuProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<QuickMenuState>({ anchor: null, ownerId: null, nonce: 0 })

  const openMenu = useCallback((anchor: MenuAnchor, ownerId: string) => {
    setState((prev) => ({ anchor, ownerId, nonce: prev.nonce + 1 }))
  }, [])
  const closeMenu = useCallback(() => {
    setState((prev) => ({ anchor: null, ownerId: null, nonce: prev.nonce }))
  }, [])

  const value = useMemo<QuickMenuContextValue>(
    () => ({
      isOpen: state.anchor !== null,
      ownerId: state.ownerId,
      openNonce: state.nonce,
      anchor: state.anchor,
      openMenu,
      closeMenu,
    }),
    [state, openMenu, closeMenu],
  )

  return <QuickMenuContext.Provider value={value}>{children}</QuickMenuContext.Provider>
}

function useQuickMenu(): QuickMenuContextValue {
  const value = useContext(QuickMenuContext)
  if (!value) throw new Error('useQuickMenu must be used inside QuickMenuProvider')
  return value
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
  const { theme } = useApp()
  const { isOpen, ownerId, openMenu, closeMenu } = useQuickMenu()
  const { width: windowWidth } = useWindowDimensions()
  const reduceMotion = theme.motion === 'reduced'
  const myId = useId()
  const active = isOpen && ownerId === myId

  const buttonRef = useRef<ComponentRef<typeof View>>(null)
  // Measured on press-in so the anchor is settled before `onPress` fires;
  // the open then lands at the right spot on its first frame instead of
  // jumping when a late measurement corrected an estimate.
  const anchorRef = useRef<MenuAnchor | null>(null)
  const measuredThisPressRef = useRef(false)

  const rotation = useSharedValue(0)
  const pressScale = useSharedValue(1)

  useEffect(() => {
    rotation.value = reduceMotion
      ? active
        ? 90
        : 0
      : withSpring(active ? 90 : 0, { stiffness: 420, damping: 22 })
  }, [active, reduceMotion, rotation])

  const gearStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${rotation.value}deg` }],
  }))
  const buttonScaleStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pressScale.value }],
  }))

  const anchorFrom = useCallback(
    (x: number, y: number, width: number, height: number): MenuAnchor => ({
      top: y + height + 6,
      right: Math.max(8, windowWidth - (x + width)),
    }),
    [windowWidth],
  )

  function measureAnchor(): void {
    buttonRef.current?.measureInWindow((x, y, width, height) => {
      anchorRef.current = anchorFrom(x, y, width, height)
      measuredThisPressRef.current = true
    })
  }

  function handlePress(): void {
    if (active) {
      closeMenu()
      return
    }
    if (measuredThisPressRef.current && anchorRef.current) {
      openMenu(anchorRef.current, myId)
      return
    }
    // Quick tap: the press-in measurement has not landed yet. Open from
    // its callback — one native hop, ~a frame — rather than at an estimate.
    buttonRef.current?.measureInWindow((x, y, width, height) => {
      const anchor = anchorFrom(x, y, width, height)
      anchorRef.current = anchor
      measuredThisPressRef.current = true
      openMenu(anchor, myId)
    })
  }

  const iconColor = theme.colors.text

  return (
    <Animated.View style={buttonScaleStyle}>
      <View ref={buttonRef}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Quick settings"
          accessibilityState={{ expanded: active }}
          hitSlop={8}
          onPress={handlePress}
          onPressIn={() => {
            measuredThisPressRef.current = false
            measureAnchor()
            if (!reduceMotion) pressScale.set(withSpring(0.9, { stiffness: 500, damping: 30 }))
          }}
          onPressOut={() => {
            if (!reduceMotion) pressScale.set(withSpring(1, { stiffness: 500, damping: 30 }))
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
  )
}

/**
 * The always-mounted quick-access panel, rendered once at the app root.
 * Closed it is opacity 0, touch-transparent and hidden from accessibility;
 * opening only moves the anchor (measured by the gear before the press)
 * and springs opacity/translate — no window, no mount, no re-layout.
 */
export function QuickMenuHost() {
  const { theme, settings, updateSettings, profile, profiles, signIn, signOut } = useApp()
  const { isOpen, anchor, openNonce, closeMenu } = useQuickMenu()
  const { height: windowHeight } = useWindowDimensions()
  const reduceMotion = theme.motion === 'reduced'
  const pathname = usePathname()

  const [confirmSignOut, setConfirmSignOut] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  // Scoped to the opening that produced it: a reopen bumps `openNonce`, so
  // a stale failure never reappears without an effect resetting state.
  const [switchError, setSwitchError] = useState<{ nonce: number; message: string } | null>(null)
  const [switchingId, setSwitchingId] = useState<string | null>(null)

  const panelProgress = useSharedValue(0)
  useEffect(() => {
    if (reduceMotion) {
      panelProgress.value = isOpen ? 1 : 0
      return
    }
    panelProgress.value = isOpen
      ? withSpring(1, { stiffness: 480, damping: 34 })
      : withTiming(0, { duration: 150, easing: EASE_OUT_EXPO })
  }, [isOpen, reduceMotion, panelProgress])

  // A panel left open across a navigation (tab switch, redirect) would
  // float over the new screen at the old gear's anchor.
  const prevPathnameRef = useRef(pathname)
  useEffect(() => {
    if (prevPathnameRef.current !== pathname) {
      prevPathnameRef.current = pathname
      if (isOpen) closeMenu()
    }
  }, [pathname, isOpen, closeMenu])

  // Android back closes the menu in place, like the old Modal's onRequestClose.
  useEffect(() => {
    if (!isOpen) return
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      closeMenu()
      return true
    })
    return () => subscription.remove()
  }, [isOpen, closeMenu])

  // No scale in the panel animation: scaling a shadowed, elevated view
  // forces a re-raster every frame on Android. Opacity + translate run on
  // the cached layer instead.
  const panelStyle = useAnimatedStyle(() => ({
    opacity: panelProgress.value,
    transform: [{ translateY: (1 - panelProgress.value) * -6 }],
  }))

  const otherProfiles = profiles.filter((entry) => entry.id !== profile?.id)
  const showTheme = settings.showQuickTheme
  const showPersian = settings.showQuickPersian
  const showSignOut = settings.showQuickSignOut
  const showAccounts = settings.showQuickAccounts
  const showRest = showTheme || showPersian || showSignOut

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
      setSwitchError({ nonce: openNonce, message: 'Could not switch profiles. Try again.' })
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
      <View
        pointerEvents={isOpen ? 'auto' : 'none'}
        accessibilityElementsHidden={!isOpen}
        importantForAccessibility={isOpen ? 'auto' : 'no-hide-descendants'}
        style={styles.host}
      >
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
              backgroundColor: glassSurface(theme, 0.82),
              borderColor: theme.colors.border,
              shadowOpacity: theme.mode === 'dark' ? 0.35 : 0.14,
            },
            panelStyle,
          ]}
        >
          {/* The panel lives outside the blur target (root sibling), so it
              may capture the stack behind it for a real Android blur. */}
          <GlassBackdrop
            capture
            intensity={50}
            style={{ borderRadius: theme.radius.card, overflow: 'hidden' }}
          />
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
                {switchError && switchError.nonce === openNonce ? (
                  <AppText
                    size="xs"
                    color={theme.colors.danger}
                    style={{ paddingHorizontal: 12, paddingVertical: 6 }}
                  >
                    {switchError.message}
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
  host: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 90,
    elevation: 90,
  },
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
    width: 224,
    borderWidth: 1,
    padding: 4,
    shadowColor: '#000000',
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
})

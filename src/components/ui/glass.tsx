import {
  createContext,
  useCallback,
  useContext,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
  type RefObject,
} from 'react'
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import { BlurTargetView, BlurView } from 'expo-blur'
import { useFocusEffect } from 'expo-router'
import { useApp } from '@/state/app-provider'
import { rgba, type Theme } from '@/theme/tokens'

type GlassTargetRef = RefObject<ComponentRef<typeof View> | null>

interface GlassContextValue {
  /** The focused screen's capture surface, registered by `GlassTargetView`. */
  activeTarget: GlassTargetRef | null
  setActiveTarget: (target: GlassTargetRef | null) => void
}

const GlassContext = createContext<GlassContextValue | null>(null)

/**
 * Holds the currently focused screen's blur capture. `Page` wraps its
 * content in `GlassTargetView`, which registers itself here while its
 * screen is focused (and unregisters on blur), so capture-mode backdrops
 * always blur the visible screen — never a frozen hidden tab.
 */
export function GlassTargetProvider({ children }: { children: ReactNode }) {
  const [activeTarget, setActiveTargetState] = useState<GlassTargetRef | null>(null)
  const setActiveTarget = useCallback((target: GlassTargetRef | null) => {
    setActiveTargetState((current) => (current === target ? current : target))
  }, [])
  const value = { activeTarget, setActiveTarget }
  return <GlassContext.Provider value={value}>{children}</GlassContext.Provider>
}

/**
 * The capture surface for one screen's content, registered while focused.
 * The tab bar and quick menu render OUTSIDE this subtree, so their capture
 * backdrops never record themselves — a BlurView capturing an ancestor
 * target recurses in libhwui and crashes the RenderThread.
 */
export function GlassTargetView({
  children,
  style,
}: {
  children: ReactNode
  style?: StyleProp<ViewStyle>
}) {
  const glass = useContext(GlassContext)
  const targetRef = useRef<ComponentRef<typeof View>>(null)
  const setActiveTarget = glass?.setActiveTarget
  useFocusEffect(
    useCallback(() => {
      setActiveTarget?.(targetRef)
      return () => setActiveTarget?.(null)
    }, [setActiveTarget]),
  )
  return (
    <BlurTargetView ref={targetRef} style={style}>
      {children}
    </BlurTargetView>
  )
}

/**
 * Surface colour for glass chrome: translucent when the transparency
 * toggle is on, the plain theme surface when it is off.
 */
export function glassSurface(theme: Theme, alpha = 0.72): string {
  return theme.translucent ? rgba(theme.colors.surface, alpha) : theme.colors.surface
}

/**
 * The actual backdrop-blur layer for a chrome surface. Renders nothing when
 * the blur toggle is off. Corner clipping is the caller's job via `style`
 * (borderRadius + overflow hidden), which also keeps the surface's own
 * shadow intact.
 *
 * `capture` opts into the Android dimezis capture of the focused screen:
 * real blur on Android 12+ (`dimezisBlurViewSdk31Plus`), falling back to a
 * translucent tint below that; iOS blurs natively either way. Only use it
 * for surfaces rendered outside the target subtree (tab bar, quick menu) —
 * never inside `GlassTargetView` content. Sheets and dialogs live in modal
 * windows the capture cannot reach, so they stay tint-only.
 */
export function GlassBackdrop({
  intensity = 48,
  capture = false,
  style,
}: {
  intensity?: number
  capture?: boolean
  style?: StyleProp<ViewStyle>
}) {
  const { theme } = useApp()
  const glass = useContext(GlassContext)
  if (!theme.blur) return null
  const target = capture ? glass?.activeTarget : null
  return (
    <BlurView
      pointerEvents="none"
      blurTarget={target ?? undefined}
      blurMethod={target ? 'dimezisBlurViewSdk31Plus' : undefined}
      blurReductionFactor={3}
      tint={theme.mode === 'dark' ? 'dark' : 'light'}
      intensity={intensity}
      style={[StyleSheet.absoluteFill, style]}
    />
  )
}

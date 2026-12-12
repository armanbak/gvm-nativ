import {
  createContext,
  useContext,
  useRef,
  type ComponentRef,
  type ReactNode,
  type RefObject,
} from 'react'
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import { BlurTargetView, BlurView } from 'expo-blur'
import { useApp } from '@/state/app-provider'
import { rgba, type Theme } from '@/theme/tokens'

type GlassTargetRef = RefObject<ComponentRef<typeof View> | null>

const GlassTargetContext = createContext<GlassTargetRef | null>(null)

/**
 * Holds the one app-wide blur target, wrapped around the stack in `_layout`.
 * Only capture-mode `GlassBackdrop`s (rendered outside this subtree) read
 * it; wrapping the stack once avoids re-rendering a capture per surface.
 */
export function GlassTargetProvider({ children }: { children: ReactNode }) {
  const targetRef = useRef<ComponentRef<typeof View>>(null)
  return <GlassTargetContext.Provider value={targetRef}>{children}</GlassTargetContext.Provider>
}

/** The capture surface every glass backdrop blurs (the app stack). */
export function GlassTargetView({
  children,
  style,
}: {
  children: ReactNode
  style?: StyleProp<ViewStyle>
}) {
  const targetRef = useContext(GlassTargetContext)
  return (
    <BlurTargetView ref={targetRef ?? undefined} style={style}>
      {children}
    </BlurTargetView>
  )
}

/**
 * Translucent surface colour for a glass surface: frosted when the backdrop
 * blur toggle is on, the plain theme surface when it is off.
 */
export function glassSurface(theme: Theme, alpha = 0.72): string {
  return theme.glass ? rgba(theme.colors.surface, alpha) : theme.colors.surface
}

/**
 * The actual backdrop-blur layer for a chrome surface. Renders nothing when
 * the toggle is off (the surface behind it is then solid, see
 * `glassSurface`). Corner clipping is the caller's job via `style`
 * (borderRadius + overflow hidden), which is also what keeps the surface's
 * own shadow intact.
 *
 * `capture` opts into the Android dimezis capture of the app-wide target.
 * That is only safe for surfaces rendered OUTSIDE the target subtree (the
 * quick menu at the root): a BlurView inside the captured hierarchy makes
 * the RenderNode record itself recursively and crashes the RenderThread
 * (verified on device — stack overflow in libhwui). In-hierarchy surfaces
 * (tab bar) and surfaces in other windows (sheets/dialogs) use the default
 * method instead: native blur on iOS, a translucent frosted tint on
 * Android, which still reads as glass over the translucent surface colour.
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
  const targetRef = useContext(GlassTargetContext)
  if (!theme.glass) return null
  return (
    <BlurView
      pointerEvents="none"
      blurTarget={capture ? (targetRef ?? undefined) : undefined}
      blurMethod={capture ? 'dimezisBlurViewSdk31Plus' : undefined}
      blurReductionFactor={3}
      tint={theme.mode === 'dark' ? 'dark' : 'light'}
      intensity={intensity}
      style={[StyleSheet.absoluteFill, style]}
    />
  )
}

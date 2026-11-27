import { useState } from 'react'
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Check, ListPlus, Sparkle, WarningCircle, X } from 'phosphor-react-native'
import { useApp } from '@/state/app-provider'
import { AppText } from '@/components/ui/text'
import { Button, IconButton } from '@/components/ui/button'

/** Page coordinates of the tapped word, used to anchor the popover. */
export interface BubbleAnchor {
  x: number
  y: number
}

/** Page rectangle of the video stage, so the popover stays over the picture. */
export interface BubbleBounds {
  x: number
  y: number
  width: number
  height: number
}

interface SubtitleBubbleProps {
  visible: boolean
  anchor: BubbleAnchor | null
  /** When the tap came from the picture, keep the bubble inside this rect. */
  bounds?: BubbleBounds | null
  word: string
  splitLabel: string | null
  cue: string
  persian: string | null
  persianNote: string | null
  loading: boolean
  error: string | null
  queued: boolean
  resolving: boolean
  onClose: () => void
  onRetry: () => void
  onSave: () => void
  onToggleQueue: () => void
}

const MARGIN = 12
const GAP = 14
const MAX_WIDTH = 340
const RADIUS = 20
/** Below this the popover escapes the picture instead of shrinking into it. */
const MIN_STAGE_HEIGHT = 270
/** Loaded by the app provider; a real RTL face instead of the UI font. */
const PERSIAN_FONT = 'vazirmatn-600'

/**
 * The Persian meaning as a floating card pinned to the tapped subtitle word.
 * It lives in a transparent modal so the player's overflow-hidden stage can
 * never clip it, and it flips above/below the word and clamps to the edges.
 *
 * The card is deliberately quiet: one surface, one hairline border, no accent
 * rules or badges. The meaning is the hero; the word and its sentence are a
 * small caption above it.
 */
export function SubtitleBubble({
  visible,
  anchor,
  bounds,
  word,
  splitLabel,
  cue,
  persian,
  persianNote,
  loading,
  error,
  queued,
  resolving,
  onClose,
  onRetry,
  onSave,
  onToggleQueue,
}: SubtitleBubbleProps) {
  const { theme } = useApp()
  const insets = useSafeAreaInsets()
  const viewport = useWindowDimensions()
  const [measured, setMeasured] = useState(0)

  if (!visible) return null

  const width = Math.min(MAX_WIDTH, viewport.width - MARGIN * 2)
  const screenTop = insets.top + MARGIN
  const screenBottom = viewport.height - insets.bottom - MARGIN
  // Prefer the picture when it is tall enough for the whole popover. Inline
  // stages are only ~200 pt high, so clamping blindly to them used to squeeze
  // the Persian text into a scroll slit; there the page below is the better
  // canvas. A tall stage (tablet, fullscreen) still keeps the bubble inside.
  const stageTop = bounds ? Math.max(screenTop, bounds.y + MARGIN) : screenTop
  const stageBottom = bounds
    ? Math.min(screenBottom, bounds.y + bounds.height - MARGIN)
    : screenBottom
  const overStage = bounds !== null && stageBottom - stageTop >= MIN_STAGE_HEIGHT
  const topLimit = overStage ? stageTop : screenTop
  const bottomLimit = overStage ? stageBottom : screenBottom
  const available = Math.max(150, bottomLimit - topLimit)
  const height = Math.min(measured || 250, available)

  // A queue lookup has no tapped word: centre the bubble in the upper half.
  const point =
    anchor && (anchor.x > 1 || anchor.y > 1)
      ? anchor
      : { x: viewport.width / 2, y: viewport.height * 0.38 }

  const fitsAbove = point.y - height - GAP >= topLimit
  const fitsBelow = point.y + GAP + 4 + height <= bottomLimit
  const rawTop = fitsBelow && !fitsAbove ? point.y + GAP + 4 : point.y - height - GAP
  const top = Math.max(topLimit, Math.min(rawTop, bottomLimit - height))
  const left = Math.max(MARGIN, Math.min(point.x - width / 2, viewport.width - width - MARGIN))
  const arrowX = Math.max(24, Math.min(point.x - left, width - 24))
  const arrowBelow = top > point.y
  const coversPoint = point.y >= top && point.y <= top + height
  const rtl = { writingDirection: 'rtl' as const, textAlign: 'right' as const }
  const failed = Boolean(error) || (!loading && !persian)

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      supportedOrientations={[
        'portrait',
        'portrait-upside-down',
        'landscape',
        'landscape-left',
        'landscape-right',
      ]}
      onRequestClose={onClose}
    >
      <View style={styles.fill}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityLabel="Close meaning"
        />
        <View
          onLayout={(event) => {
            const next = Math.round(event.nativeEvent.layout.height)
            if (next !== measured) setMeasured(next)
          }}
          style={[
            styles.box,
            {
              top,
              left,
              width,
              maxHeight: available,
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
              borderRadius: RADIUS,
            },
          ]}
        >
          {coversPoint ? null : (
            <View
              pointerEvents="none"
              style={[
                styles.arrow,
                {
                  left: arrowX - 7,
                  backgroundColor: theme.colors.surface,
                  borderColor: theme.colors.border,
                  ...(arrowBelow
                    ? { top: -7, borderLeftWidth: 1, borderTopWidth: 1 }
                    : { bottom: -7, borderRightWidth: 1, borderBottomWidth: 1 }),
                },
              ]}
            />
          )}

          <View style={styles.head}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <AppText size="md" weight="700" numberOfLines={2} style={styles.word}>
                {splitLabel ?? word}
              </AppText>
              <AppText size="xs" muted numberOfLines={2} style={styles.cue}>
                {cue}
              </AppText>
            </View>
            <IconButton
              accessibilityLabel="Close meaning"
              icon={<X size={16} weight="bold" color={theme.colors.textMuted} />}
              onPress={onClose}
            />
          </View>

          <ScrollView
            style={{ flexGrow: 0, flexShrink: 1, maxHeight: Math.max(96, available - 180) }}
            contentContainerStyle={styles.body}
            showsVerticalScrollIndicator={false}
          >
            {loading ? (
              <View style={styles.loading}>
                <ActivityIndicator size="small" color={theme.colors.accent} />
                <View style={{ flex: 1, gap: 4 }}>
                  <AppText size="sm" weight="600">
                    Reading this sentence…
                  </AppText>
                </View>
              </View>
            ) : persian ? (
              <View style={{ gap: 12 }}>
                <AppText
                  size="xl"
                  weight="600"
                  style={[rtl, { fontFamily: PERSIAN_FONT, lineHeight: 38 }]}
                >
                  {persian}
                </AppText>
                {persianNote ? (
                  <View
                    style={[
                      styles.note,
                      { backgroundColor: theme.colors.accentSoft },
                    ]}
                  >
                    <AppText
                      size="sm"
                      color={theme.colors.accentStrong}
                      style={[rtl, { fontFamily: PERSIAN_FONT, lineHeight: 26 }]}
                    >
                      {persianNote}
                    </AppText>
                  </View>
                ) : null}
              </View>
            ) : (
              <View style={styles.loading}>
                <WarningCircle
                  size={19}
                  weight="fill"
                  color={theme.colors.warningStrong}
                  style={{ marginTop: 1 }}
                />
                <View style={{ flex: 1, gap: 4 }}>
                  <AppText size="sm" weight="600">
                    No meaning came back
                  </AppText>
                  <AppText size="xs" muted>
                    {error ?? 'The model returned an empty answer for this word.'}
                  </AppText>
                </View>
              </View>
            )}
          </ScrollView>

          <View style={[styles.footer, { borderTopColor: theme.colors.border }]}>
            <View style={styles.actionRow}>
              <Button
                title="Full entry"
                small
                variant="primary"
                full
                icon={<Sparkle size={14} weight="bold" />}
                loading={resolving}
                style={{ flex: 1 }}
                onPress={onSave}
              />
              <Button
                title={queued ? 'Queued' : 'Queue'}
                small
                variant={queued ? 'soft' : 'outline'}
                icon={
                  queued ? (
                    <Check size={14} weight="bold" color={theme.colors.accentStrong} />
                  ) : (
                    <ListPlus size={14} weight="bold" />
                  )
                }
                onPress={onToggleQueue}
              />
            </View>
            {failed ? (
              <Button title="Try again" small variant="ghost" full onPress={onRetry} />
            ) : null}
          </View>
        </View>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  box: {
    position: 'absolute',
    borderWidth: 1,
    overflow: 'visible',
    elevation: 16,
    shadowColor: '#0d1017',
    shadowOpacity: 0.22,
    shadowRadius: 32,
    shadowOffset: { width: 0, height: 18 },
  },
  arrow: {
    position: 'absolute',
    width: 14,
    height: 14,
    transform: [{ rotate: '45deg' }],
  },
  head: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingLeft: 18,
    paddingRight: 10,
    paddingTop: 16,
    paddingBottom: 4,
  },
  word: { letterSpacing: -0.2 },
  cue: { marginTop: 3, lineHeight: 17 },
  body: {
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 16,
  },
  loading: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 11,
    paddingVertical: 6,
  },
  note: {
    borderRadius: 12,
    paddingHorizontal: 13,
    paddingVertical: 10,
  },
  footer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 14,
    gap: 6,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
})

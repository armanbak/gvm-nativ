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
import { X } from 'phosphor-react-native'
import { useApp } from '@/state/app-provider'
import { AppText } from '@/components/ui/text'
import { Button, IconButton } from '@/components/ui/button'

/** Page coordinates of the tapped word, used to anchor the popover. */
export interface BubbleAnchor {
  x: number
  y: number
  /** Top of the whole caption block, so the card can clear the text. */
  top?: number
  /** Bottom of the whole caption block, used when the card flips below. */
  bottom?: number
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
  /** Changes for every lookup, so the first frame is measured again. */
  bubbleId: number
  anchor: BubbleAnchor | null
  /** When the tap came from the picture, keep the bubble inside this rect. */
  bounds?: BubbleBounds | null
  word: string
  persian: string | null
  persianNote: string | null
  /** Recognised full form the selection belongs to. */
  lemma: string | null
  /** Short Persian note about a split verb or fixed preposition. */
  formNote: string | null
  source: 'library' | 'ai' | null
  loading: boolean
  error: string | null
  queued: boolean
  /** The tap action is "Persian + queue", so the queue status is shown. */
  showQueueStatus: boolean
  /**
   * The backdrop normally dismisses the bubble, but a press landing on the
   * tapped word itself is routed here instead, so the second tap on a queued
   * word removes it like on the web rather than only closing the bubble.
   */
  onWordTap?: () => void
  resolving: boolean
  onClose: () => void
  onRetry: () => void
  onSave: () => void
}

const MARGIN = 8
const GAP = 8
const MAX_WIDTH = 288
/** Below this the popover escapes the picture instead of shrinking into it. */
const MIN_STAGE_HEIGHT = 270
/** Loaded by the app provider; a real RTL face instead of the UI font. */
const PERSIAN_FONT = 'vazirmatn-500'

/**
 * The Persian meaning as a floating card pinned to the tapped subtitle word.
 * It lives in a transparent modal so the player's overflow-hidden stage can
 * never clip it, and it flips above/below the word and clamps to the edges.
 *
 * This mirrors the web bubble: word and source, the Persian sense, its note,
 * the recognised full form and finally the two actions.
 */
export function SubtitleBubble({
  visible,
  bubbleId,
  anchor,
  bounds,
  word,
  persian,
  persianNote,
  lemma,
  formNote,
  source,
  loading,
  error,
  queued,
  showQueueStatus,
  onWordTap,
  resolving,
  onClose,
  onRetry,
  onSave,
}: SubtitleBubbleProps) {
  const { theme } = useApp()
  const insets = useSafeAreaInsets()
  const viewport = useWindowDimensions()
  const [measured, setMeasured] = useState(0)
  const [measuredKey, setMeasuredKey] = useState<string | null>(null)
  const measureKey = `${bubbleId}|${word}|${anchor?.x ?? 0}|${anchor?.y ?? 0}`
  const placed = measured > 0 && measuredKey === measureKey

  if (!visible) return null

  const width = Math.min(
    MAX_WIDTH,
    Math.max(200, viewport.width - insets.left - insets.right - MARGIN * 2),
  )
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
  const available = Math.max(
    150,
    Math.min(bottomLimit - topLimit, 384, Math.round(viewport.height * 0.6)),
  )
  const height = Math.min(measured || 0, available)

  // A queue lookup has no tapped word: centre the bubble in the upper half.
  const point =
    anchor && (anchor.x > 1 || anchor.y > 1)
      ? anchor
      : { x: viewport.width / 2, y: viewport.height * 0.38 }

  // Anchor to the whole caption block when the overlay measured it: the card
  // clears every line of the cue instead of covering the lines above the word.
  const anchorTop = anchor?.top ?? point.y
  const anchorBottom = anchor?.bottom ?? point.y
  const fitsAbove = anchorTop - height - GAP >= topLimit
  const fitsBelow = anchorBottom + GAP + height <= bottomLimit
  const rawTop = fitsBelow && !fitsAbove ? anchorBottom + GAP : anchorTop - height - GAP
  // The first frame only measures the card. Painting it at a guessed height
  // made the popover appear in one place and jump to another once laid out.
  const top = placed
    ? Math.max(topLimit, Math.min(rawTop, bottomLimit - height))
    : -9999
  const left = Math.max(
    insets.left + MARGIN,
    Math.min(point.x - width / 2, viewport.width - insets.right - MARGIN - width),
  )
  const rtl = { writingDirection: 'rtl' as const, textAlign: 'right' as const }
  const fullForm = lemma && lemma.toLocaleLowerCase('de') !== word.toLocaleLowerCase('de')
  const sourceLabel =
    source === 'library' ? 'From your library' : source === 'ai' ? 'Instant AI' : null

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
          onPress={(event) => {
            const { pageX, pageY } = event.nativeEvent
            // The modal backdrop covers the tapped word, so a second tap on
            // it would never reach the subtitle: route presses near the word
            // to the word handler (web parity: second tap removes it from
            // the queue). Everywhere else still just dismisses.
            const halfWidth = Math.min(220, Math.max(90, word.length * 10))
            if (
              onWordTap &&
              anchor &&
              Math.abs(pageX - anchor.x) <= halfWidth &&
              Math.abs(pageY - anchor.y) <= 36
            ) {
              onWordTap()
              return
            }
            onClose()
          }}
          accessibilityLabel="Close meaning"
        />
        <View
          onLayout={(event) => {
            const next = Math.round(event.nativeEvent.layout.height)
            if (next !== measured) setMeasured(next)
            if (measuredKey !== measureKey) setMeasuredKey(measureKey)
          }}
          style={[
            styles.box,
            {
              top,
              left,
              width,
              maxHeight: available,
              opacity: placed ? 1 : 0,
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
              borderRadius: theme.radius.control,
            },
          ]}
        >
          <ScrollView
            style={{ flexGrow: 0, flexShrink: 1 }}
            contentContainerStyle={styles.body}
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.head}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <AppText size="base" weight="600" numberOfLines={1}>
                  {word}
                </AppText>
                {sourceLabel ? (
                  <AppText
                    size="xs"
                    weight="700"
                    muted
                    style={styles.source}
                    numberOfLines={1}
                  >
                    {sourceLabel}
                  </AppText>
                ) : null}
              </View>
              <IconButton
                size={36}
                accessibilityLabel="Close meaning"
                icon={<X size={14} weight="bold" color={theme.colors.textMuted} />}
                onPress={onClose}
              />
            </View>

            {loading ? (
              <View style={styles.loading}>
                <ActivityIndicator size="small" color={theme.colors.accent} />
              </View>
            ) : persian ? (
              <>
                <AppText
                  size="md"
                  weight="500"
                  style={[rtl, styles.persian, { fontFamily: PERSIAN_FONT }]}
                >
                  {persian}
                </AppText>
                {persianNote ? (
                  <AppText
                    size="sm"
                    muted
                    style={[rtl, styles.note, { fontFamily: PERSIAN_FONT }]}
                  >
                    {persianNote}
                  </AppText>
                ) : null}
                {fullForm ? (
                  <AppText size="xs" muted style={styles.meta}>
                    Full form:{' '}
                    <AppText size="xs" weight="600">
                      {lemma}
                    </AppText>
                  </AppText>
                ) : null}
                {formNote ? (
                  <AppText
                    size="xs"
                    muted
                    style={[rtl, styles.formNote, { fontFamily: PERSIAN_FONT }]}
                  >
                    {formNote}
                  </AppText>
                ) : null}
              </>
            ) : (
              <>
                <AppText size="sm" muted style={styles.failure}>
                  {error ?? 'Nothing came back.'}
                </AppText>
                <Button
                  title="Retry"
                  small
                  variant="ghost"
                  full
                  style={styles.action}
                  onPress={onRetry}
                />
              </>
            )}

            {showQueueStatus ? (
              <AppText size="xs" muted style={styles.queueStatus}>
                {queued ? 'Queued for the full entry.' : 'Removed from the queue.'}
              </AppText>
            ) : null}

            <Button
              title="Full meaning"
              small
              variant="ghost"
              full
              disabled={resolving}
              style={styles.action}
              onPress={onSave}
            />
          </ScrollView>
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
    overflow: 'hidden',
    elevation: 16,
    shadowColor: '#0d1017',
    shadowOpacity: 0.22,
    shadowRadius: 32,
    shadowOffset: { width: 0, height: 18 },
  },
  body: {
    padding: 12,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  source: {
    marginTop: 2,
    fontSize: 10,
    lineHeight: 14,
    letterSpacing: 0.3,
    textTransform: 'uppercase',
  },
  loading: {
    alignItems: 'center',
    paddingVertical: 10,
    marginTop: 4,
  },
  persian: {
    marginTop: 4,
    fontSize: 18,
    lineHeight: 34,
  },
  note: {
    marginTop: 4,
    lineHeight: 27,
  },
  meta: {
    marginTop: 4,
  },
  formNote: {
    marginTop: 4,
    lineHeight: 23,
  },
  failure: {
    marginTop: 4,
    fontStyle: 'italic',
  },
  queueStatus: {
    marginTop: 4,
  },
  action: {
    marginTop: 8,
  },
})

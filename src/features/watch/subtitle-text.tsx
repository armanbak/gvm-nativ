import { memo, useEffect, useMemo, useRef } from 'react'
import { Text, type StyleProp, type TextStyle } from 'react-native'
import { useApp } from '@/state/app-provider'
import { AppText, type TextSize } from '@/components/ui/text'
import { fontFamily } from '@/theme/fonts'
import { rgba } from '@/theme/tokens'
import { tokenize } from './helpers'
import type { BubbleAnchor } from './subtitle-bubble'

function sameQueued(a: Set<string> | undefined, b: Set<string> | undefined): boolean {
  if (a === b) return true
  if (!a || !b || a.size !== b.size) return false
  for (const word of a) if (!b.has(word)) return false
  return true
}

interface SubtitleTextProps {
  text: string
  queued?: Set<string>
  size?: TextSize
  /** Exact pixel size, used by the video overlay to mirror the web player. */
  fontSize?: number
  /** Exact line height; defaults to the web player's snug caption leading. */
  lineHeight?: number
  color?: string
  center?: boolean
  weight?: '400' | '500' | '600' | '700'
  /** Video captions sit on black, so queued words need a light accent. */
  tone?: 'video' | 'surface'
  /** Lines/transcript cards use the content typeface, like web .card text. */
  content?: boolean
  style?: StyleProp<TextStyle>
  onTap: (word: string, point?: BubbleAnchor) => void
}

/**
 * Caption text with every word individually tappable. Memoized: the player
 * re-renders on every playback tick, and tokenizing hundreds of transcript
 * cues each tick made the active line lag the audio on slower devices. The
 * comparator ignores `onTap`/`style` identity (callers pass fresh arrows);
 * the latest tap handler is read through a ref instead.
 */
export const SubtitleText = memo(SubtitleTextInner, (prev, next) =>
  prev.text === next.text &&
  sameQueued(prev.queued, next.queued) &&
  prev.size === next.size &&
  prev.fontSize === next.fontSize &&
  prev.lineHeight === next.lineHeight &&
  prev.color === next.color &&
  prev.center === next.center &&
  prev.weight === next.weight &&
  prev.tone === next.tone &&
  prev.content === next.content,
)

function SubtitleTextInner({
  text,
  queued,
  size = 'md',
  fontSize,
  lineHeight,
  color,
  center = false,
  weight = '500',
  tone = 'surface',
  content = false,
  style,
  onTap,
}: SubtitleTextProps) {
  const { theme, settings } = useApp()
  const onTapRef = useRef(onTap)
  useEffect(() => {
    onTapRef.current = onTap
  }, [onTap])
  const tokens = useMemo(() => tokenize(text), [text])
  // Android drops every sibling's dotted decoration when a background span is
  // added to an already laid-out paragraph in place (queueing a word while
  // paused/bubble open). Keying the paragraph by its queued set forces a
  // fresh layout, which draws all decorations again.
  const queuedSig = queued ? [...queued].sort().join('|') : ''
  const wordFamily = fontFamily(
    content ? settings.contentFontFamily : settings.fontFamily,
    500,
  )
  const resolvedLineHeight =
    lineHeight ??
    (fontSize
      ? Math.round(fontSize * 1.375)
      : Math.round(
          ({ xs: 14, sm: 16, base: 18, md: 20, lg: 24, xl: 28, '2xl': 34, '3xl': 42 } as const)[
            size
          ] * 1.32,
        ))

  function wordStyle(isQueued: boolean): TextStyle {
    return {
      // The web underlines every caption word with a dotted rule (offset 4px);
      // queued words switch to a solid accent rule with a translucent accent
      // background. The video overlay pins the 500 face like the web; elsewhere
      // the surrounding text keeps its weight so a transcript can emphasise its
      // active line. RN has no underline-offset/thickness, so the solid accent
      // rule sits at the baseline; the 2px side padding and rounded queued
      // ground match the web button (px-0.5, rounded) without shifting layout
      // when a word joins the queue.
      ...(fontSize !== undefined || content ? { fontFamily: wordFamily } : null),
      paddingHorizontal: 2,
      textDecorationLine: 'underline',
      textDecorationStyle: isQueued ? 'solid' : 'dotted',
      textDecorationColor: isQueued
        ? theme.colors.accent
        : tone === 'video'
          ? 'rgba(255,255,255,0.6)'
          : theme.colors.textMuted,
      ...(isQueued
        ? {
            borderRadius: 4,
            backgroundColor: rgba(
              theme.colors.accent,
              tone === 'video' ? 0.3 : 0.2,
            ),
          }
        : null),
    }
  }

  return (
    <AppText
      key={queuedSig || 'none'}
      size={size}
      weight={weight}
      color={color}
      center={center}
      content={content}
      style={[
        fontSize !== undefined ? { fontSize } : null,
        { lineHeight: resolvedLineHeight },
        style,
      ]}
    >
      {tokens.map((token) => {
        if (!token.word) return <Text key={token.key}>{token.trailing}</Text>
        const isQueued = queued?.has(token.word.toLocaleLowerCase('de')) ?? false
        return (
          <Text
            key={token.key}
            onPress={(event) => {
              // A word tap opens the meaning bubble; it must not also seek the
              // line card it sits in.
              event.stopPropagation()
              const { pageX, pageY } = event.nativeEvent
              onTapRef.current(token.word, { x: pageX, y: pageY })
            }}
            suppressHighlighting
          >
            {token.leading}
            <Text style={wordStyle(isQueued)}>{token.word}</Text>
            {token.trailing}
          </Text>
        )
      })}
    </AppText>
  )
}

import { Text, type StyleProp, type TextStyle } from 'react-native'
import { useApp } from '@/state/app-provider'
import { AppText, type TextSize } from '@/components/ui/text'
import { tokenize } from './helpers'

/** Caption text with every word individually tappable. */
export function SubtitleText({
  text,
  queued,
  size = 'md',
  color,
  center = false,
  weight = '500',
  tone = 'surface',
  style,
  onTap,
}: {
  text: string
  queued?: Set<string>
  size?: TextSize
  color?: string
  center?: boolean
  weight?: '400' | '500' | '600' | '700'
  /** Video captions sit on black, so queued words need a light accent. */
  tone?: 'video' | 'surface'
  style?: StyleProp<TextStyle>
  onTap: (word: string, point?: { x: number; y: number }) => void
}) {
  const { theme } = useApp()
  const queuedColor = tone === 'video' ? theme.colors.star : theme.colors.accentStrong
  const lineHeight = Math.round(
    ({ xs: 14, sm: 16, base: 18, md: 20, lg: 24, xl: 28, '2xl': 34, '3xl': 42 } as const)[size] *
      1.32,
  )
  return (
    <AppText
      size={size}
      weight={weight}
      color={color}
      center={center}
      style={[{ lineHeight }, style]}
    >
      {tokenize(text).map((token) => {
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
              onTap(token.word, { x: pageX, y: pageY })
            }}
            suppressHighlighting
          >
            {token.leading}
            <Text
              style={
                isQueued
                  ? {
                      color: queuedColor,
                      textDecorationLine: 'underline',
                      fontWeight: '700',
                    }
                  : undefined
              }
            >
              {token.word}
            </Text>
            {token.trailing}
          </Text>
        )
      })}
    </AppText>
  )
}

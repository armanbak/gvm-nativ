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
  style,
  onTap,
}: {
  text: string
  queued?: Set<string>
  size?: TextSize
  color?: string
  center?: boolean
  weight?: '400' | '500' | '600' | '700'
  style?: StyleProp<TextStyle>
  onTap: (word: string) => void
}) {
  const { theme } = useApp()
  return (
    <AppText
      size={size}
      weight={weight}
      color={color}
      center={center}
      style={[{ lineHeight: Math.round(22 * 1.28) }, style]}
    >
      {tokenize(text).map((token) => {
        if (!token.word) return <Text key={token.key}>{token.trailing}</Text>
        const isQueued = queued?.has(token.word.toLocaleLowerCase('de')) ?? false
        return (
          <Text key={token.key} onPress={() => onTap(token.word)} suppressHighlighting>
            {token.leading}
            <Text
              style={
                isQueued
                  ? {
                      color: theme.colors.accentStrong,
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

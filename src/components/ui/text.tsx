import { useApp } from '@/state/app-provider'
import { fontFamily } from '@/theme/fonts'
import type { Theme } from '@/theme/tokens'
import { Text, type TextProps, type TextStyle } from 'react-native'

export type TextSize = 'xs' | 'sm' | 'base' | 'md' | 'lg' | 'xl' | '2xl' | '3xl'

const SIZE: Record<TextSize, number> = {
  xs: 11,
  sm: 13,
  base: 15,
  md: 16,
  lg: 20,
  xl: 24,
  '2xl': 30,
  '3xl': 38,
}

export type FontWeightChoice = '300' | '400' | '500' | '600' | '700'

export function textFamily(theme: Theme, weight: FontWeightChoice, content = false): string | undefined {
  const settings = theme
  void settings
  return undefined
}

interface AppTextProps extends TextProps {
  size?: TextSize
  weight?: FontWeightChoice
  /** Learning content uses the content typeface. */
  content?: boolean
  color?: string
  muted?: boolean
  center?: boolean
}

/** Text that follows the selected theme font, weight, text size and colour. */
export function AppText({
  size = 'base',
  weight = '400',
  content = false,
  color,
  muted = false,
  center = false,
  style,
  ...rest
}: AppTextProps) {
  const { theme, settings } = useApp()
  const family = fontFamily(
    content ? settings.contentFontFamily : settings.fontFamily,
    Number(weight),
  )
  const fontSize = Math.round(SIZE[size] * theme.font.textScale * Math.sqrt(theme.font.scale))
  const textStyle: TextStyle = {
    fontFamily: family,
    fontSize,
    lineHeight: Math.round(fontSize * 1.42),
    color: color ?? (muted ? theme.colors.textMuted : theme.colors.text),
    textAlign: center ? 'center' : 'left',
  }
  return <Text {...rest} style={[textStyle, style]} />
}

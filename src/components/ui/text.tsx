import { useApp } from '@/state/app-provider'
import { fontFamily } from '@/theme/fonts'
import type { Theme } from '@/theme/tokens'
import { Text, type TextProps, type TextStyle } from 'react-native'

export type TextSize = 'xs' | 'sm' | 'base' | 'md' | 'lg' | 'xl' | '2xl' | '3xl'

// Web text sizes at scale 1 (styles/index.css): xs12 sm14 base15 md16 lg18 xl22 2xl28.
const SIZE: Record<TextSize, number> = {
  xs: 12,
  sm: 14,
  base: 15,
  md: 16,
  lg: 18,
  xl: 22,
  '2xl': 28,
  '3xl': 36,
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
  /** Persian text (web .fa): always Vazirmatn, generous 1.9 leading. */
  fa?: boolean
  color?: string
  muted?: boolean
  center?: boolean
  /** Line-height multiplier (web leading-snug 1.375, leading-relaxed 1.625…). */
  leading?: number
}

/** Text that follows the selected theme font, weight, text size and colour. */
export function AppText({
  size = 'base',
  weight,
  content = false,
  fa = false,
  color,
  muted = false,
  center = false,
  leading,
  style,
  ...rest
}: AppTextProps) {
  const { theme, settings } = useApp()
  const effectiveWeight = weight ?? theme.font.uiWeight
  const family = fa
    ? fontFamily('vazirmatn', Number(effectiveWeight))
    : fontFamily(
        theme.classic
          ? 'inter'
          : content
            ? settings.contentFontFamily
            : settings.fontFamily,
        Number(effectiveWeight),
      )
  const fontSize = Math.round(SIZE[size] * theme.font.textScale * theme.font.scale)
  const textStyle: TextStyle = {
    fontFamily: family,
    fontSize,
    lineHeight: Math.round(fontSize * (leading ?? (fa ? 1.9 : theme.classic ? 1.5 : 1.55))),
    color: color ?? (muted ? theme.colors.textMuted : theme.colors.text),
    textAlign: center ? 'center' : 'left',
  }
  return <Text {...rest} style={[textStyle, style]} />
}

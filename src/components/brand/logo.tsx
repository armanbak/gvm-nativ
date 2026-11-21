import Svg, { Circle, Path, Rect } from 'react-native-svg'
import { useApp } from '@/state/app-provider'
import { View } from 'react-native'
import { AppText } from '@/components/ui/text'

/** The Wortschatz mark, identical to the web app's logo geometry. */
export function LogoMark({ size = 40 }: { size?: number }) {
  const { theme } = useApp()
  return (
    <Svg width={size} height={size} viewBox="0 0 64 64">
      <Rect x="2" y="2" width="60" height="60" rx="10" fill={theme.colors.accent} />
      <Path
        d="M32 25.5c-3.6-2.9-8.4-4.4-13.4-4.4H15v21.4h3.4c5 0 9.9 1.5 13.6 4.4"
        fill="none"
        stroke="#fff"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M32 25.5c3.6-2.9 8.4-4.4 13.4-4.4H49v21.4h-3.4c-5 0-9.9 1.5-13.6 4.4"
        fill="none"
        stroke="#fff"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M35 30.5 38.5 37.5 42 30.5"
        fill="none"
        stroke="#fff"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M42 30.5 45.5 37.5 49 30.5"
        fill="none"
        stroke="#fff"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Circle cx="26" cy="50" r="3" fill={theme.colors.derSoft} />
      <Circle cx="32" cy="50" r="3" fill={theme.colors.dieSoft} />
      <Circle cx="38" cy="50" r="3" fill={theme.colors.dasSoft} />
      <Circle cx="26" cy="50" r="1.6" fill={theme.colors.der} />
      <Circle cx="32" cy="50" r="1.6" fill={theme.colors.die} />
      <Circle cx="38" cy="50" r="1.6" fill={theme.colors.das} />
    </Svg>
  )
}

export function Logo({ size = 40, withWordmark = false }: { size?: number; withWordmark?: boolean }) {
  if (!withWordmark) return <LogoMark size={size} />
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <LogoMark size={size} />
      <AppText size="lg" weight="700" style={{ letterSpacing: -0.4 }}>
        Wortschatz
      </AppText>
    </View>
  )
}

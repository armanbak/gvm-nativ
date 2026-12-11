import Svg, { Defs, G, LinearGradient, Path, Rect, Stop } from 'react-native-svg'
import { View } from 'react-native'
import { AppText } from '@/components/ui/text'

/**
 * The fixed brand gradient (`logo-icon.svg`): five indigo-to-violet stops.
 * The mark used to follow the reader's accent, but the dark-mode accents are
 * pale (the default indigo is #8a96e8 → #a3adf2), so the white w washed out
 * to a faint ghost. A brand mark stays one fixed, saturated tile in both
 * modes — exactly like the launcher icon it matches.
 */
const BRAND_STOPS: readonly (readonly [string, string])[] = [
  ['0', '#5549e8'],
  ['0.25', '#5f45e9'],
  ['0.5', '#6842ea'],
  ['0.75', '#723eec'],
  ['1', '#7c3aed'],
]

/**
 * The Wortschatz mark: a flowing cursive w — one smooth handwritten stroke
 * with rounded valleys — in white on the brand gradient tile. One geometry
 * everywhere: this component, `assets/images/logo-icon.svg` (app tile) and
 * `logo-mark.svg` (bare mark). The tile radius (15 on a 60 plate) is the
 * same 25% proportion the splash tile uses (12 on 48).
 */
export function LogoMark({ size = 40 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 64 64">
      <Defs>
        <LinearGradient id="logo-tile" x1="0" y1="0" x2="1" y2="1">
          {BRAND_STOPS.map(([offset, color]) => (
            <Stop key={offset} offset={offset} stopColor={color} />
          ))}
        </LinearGradient>
      </Defs>
      <Rect x="2" y="2" width="60" height="60" rx="15" fill="url(#logo-tile)" />
      {/* Matrix = scale 0.68 about (32, 33): the same reduced W as the
          launcher icon, so terminals clear every system mask. */}
      <G transform="matrix(0.68 0 0 0.68 10.24 11.24)">
        <Path
          d="M12.5 14.5C14.5 26 17 38 20.5 44.5C22 47.5 25 47 26.5 43.5C28.5 38 30 31 31.5 28C32.5 25.5 34 26 34.8 30C36 36 37.5 41 39.5 44.5C41 47.5 44 47 45.5 43.5C47.5 37 49.5 25 51.5 14.5"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="6.2"
          strokeLinecap="round"
        />
      </G>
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

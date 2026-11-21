import { View } from 'react-native'
import Svg, { Circle } from 'react-native-svg'
import { useApp } from '@/state/app-provider'
import { AppText } from '@/components/ui/text'
import { Section as Card } from '@/components/ui/layout'
import { Chip } from '@/components/ui/button'

function scoreColor(theme: ReturnType<typeof useApp>['theme'], score: number): string {
  if (score >= 85) return theme.colors.success
  if (score >= 60) return theme.colors.accent
  if (score >= 40) return theme.colors.warningStrong
  return theme.colors.danger
}

/** Shared examiner verdict: animated ring plus grade, level, verdict and summary. */
export function GradeCard({
  score,
  examGrade,
  cefr,
  verdict,
  summary,
}: {
  score: number
  examGrade: number
  cefr: string | null
  verdict: string
  summary: string
}) {
  const { theme } = useApp()
  const radius = 48
  const size = 112
  const circumference = 2 * Math.PI * radius
  const fraction = Math.min(100, Math.max(0, score)) / 100
  const color = scoreColor(theme, score)

  return (
    <Card style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 16 }}>
      <View
        accessibilityRole="image"
        accessibilityLabel={`Score ${score} von 100, Note ${examGrade}`}
        style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}
      >
        <Svg width={size} height={size} viewBox="0 0 120 120" style={{ position: 'absolute', transform: [{ rotate: '-90deg' }] }}>
          <Circle cx={60} cy={60} r={radius} fill="none" stroke={theme.colors.border} strokeWidth={10} />
          <Circle
            cx={60}
            cy={60}
            r={radius}
            fill="none"
            stroke={color}
            strokeWidth={10}
            strokeLinecap="round"
            strokeDasharray={`${circumference}`}
            strokeDashoffset={circumference * (1 - fraction)}
          />
        </Svg>
        <AppText size="xl" weight="700" center>
          {score}
        </AppText>
        <AppText size="xs" weight="700" muted center style={{ letterSpacing: 0.5 }}>
          / 100
        </AppText>
      </View>
      <View style={{ flex: 1, minWidth: 180, gap: 4 }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
          <AppText size="lg" weight="700">
            Note {examGrade}
          </AppText>
          {cefr ? <Chip label={cefr} active /> : null}
        </View>
        <AppText size="base" style={{ lineHeight: 22 }}>
          {verdict}
        </AppText>
        <AppText size="base" muted style={{ lineHeight: 22 }}>
          {summary}
        </AppText>
      </View>
    </Card>
  )
}

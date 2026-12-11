import { ActivityIndicator, View } from 'react-native'
import { ArrowRight, Flask } from 'phosphor-react-native'
import { useApp } from '@/state/app-provider'
import { AppText } from '@/components/ui/text'
import { Section as Card } from '@/components/ui/layout'
import { splitAffix, type LabDirection } from './lab-utils'

/** The playful centre of the lab: the source word bubbles into its derivation. */
export function TransformStage({
  source,
  target,
  direction,
  loading,
}: {
  source: string
  target: string | null
  direction: LabDirection
  loading: boolean
}) {
  const { theme } = useApp()
  const shown = target ?? source
  const { stem, affix } = splitAffix(shown, direction)

  return (
    <Card style={{ alignItems: 'center', paddingVertical: 26, gap: 16 }}>
      <Flask size={26} color={loading ? theme.colors.accentStrong : theme.colors.textMuted} />
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 10,
        }}
      >
        <View
          style={{
            borderWidth: 1,
            borderColor: theme.colors.border,
            backgroundColor: theme.colors.surface2,
            borderRadius: 999,
            paddingHorizontal: 12,
            paddingVertical: 6,
            maxWidth: '100%',
            flexShrink: 1,
          }}
        >
          <AppText size="base" weight="600" style={{ flexShrink: 1 }}>
            {source}
          </AppText>
        </View>
        <ArrowRight size={20} weight="bold" color={theme.colors.accentStrong} />
        {loading || !target ? (
          <View
            style={{
              borderWidth: 1,
              borderStyle: 'dashed',
              borderColor: theme.colors.border,
              borderRadius: 999,
              paddingHorizontal: 12,
              paddingVertical: 6,
              minWidth: 64,
              minHeight: 34,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {loading ? (
              <ActivityIndicator size="small" color={theme.colors.accent} />
            ) : (
              <AppText size="base" muted>
                …
              </AppText>
            )}
          </View>
        ) : (
          <View
            style={{
              borderWidth: 1,
              borderColor: theme.colors.accent,
              backgroundColor: theme.colors.accentSoft,
              borderRadius: 999,
              paddingHorizontal: 12,
              paddingVertical: 6,
              flexDirection: 'row',
              maxWidth: '100%',
              flexShrink: 1,
            }}
          >
            <AppText size="base" weight="600" color={theme.colors.accentStrong} style={{ flexShrink: 1 }}>
              {stem}
            </AppText>
            {affix ? (
              <AppText
                size="base"
                weight="700"
                color={theme.colors.accentStrong}
                style={{ textDecorationLine: 'underline' }}
              >
                {affix}
              </AppText>
            ) : null}
          </View>
        )}
      </View>
      <AppText size="xs" weight="700" muted style={{ letterSpacing: 0.7, textTransform: 'uppercase' }}>
        {loading ? 'Gemini is deriving…' : target ? 'Derived form' : 'Your result appears here'}
      </AppText>
    </Card>
  )
}

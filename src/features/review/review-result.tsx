import { useCallback, useState } from 'react'
import { BackHandler, Pressable, View } from 'react-native'
import { useFocusEffect } from 'expo-router'
import * as Clipboard from 'expo-clipboard'
import { ArrowCounterClockwise, ArrowLeft, CheckCircle, ClipboardText } from 'phosphor-react-native'
import type { AiReviewInvalid, AiReviewResponse } from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { AppText } from '@/components/ui/text'
import { Section as Card } from '@/components/ui/layout'
import { Button, Chip } from '@/components/ui/button'
import { GradeCard } from './grade-card'

const CATEGORY_LABELS: Record<string, string> = {
  grammar: 'Grammatik',
  vocabulary: 'Wortschatz',
  spelling: 'Rechtschreibung',
  style: 'Stil',
  idiom: 'Redewendung',
}

function severityLabel(severity: string): string {
  return severity === 'minor' ? 'Kleinigkeit' : severity === 'medium' ? 'Fehler' : 'Schwerer Fehler'
}

/** The examiner's verdict: grade, corrected text and one card per mistake. */
export function ReviewResult({
  review,
  invalid,
  onReset,
}: {
  review: AiReviewResponse
  invalid: AiReviewInvalid[]
  onReset: () => void
}) {
  const { theme } = useApp()
  const [copied, setCopied] = useState(false)

  // Hardware back returns to the review form, matching the on-screen Back.
  useFocusEffect(
    useCallback(() => {
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        onReset()
        return true
      })
      return () => subscription.remove()
    }, [onReset]),
  )

  const severityColor = (severity: string) =>
    severity === 'major' ? theme.colors.danger : severity === 'medium' ? theme.colors.warningStrong : theme.colors.textMuted

  return (
    <View style={{ gap: 10 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Back to the form"
        onPress={onReset}
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
          alignSelf: 'flex-start',
          paddingVertical: 8,
          paddingRight: 12,
          opacity: pressed ? 0.7 : 1,
        })}
      >
        <ArrowLeft size={16} weight="bold" color={theme.colors.textMuted} />
        <AppText size="sm" weight="600" muted>
          Back
        </AppText>
      </Pressable>
      <GradeCard
        score={review.grade.score}
        examGrade={review.grade.examGrade}
        cefr={review.grade.cefr}
        verdict={review.grade.verdict}
        summary={review.summary}
      />

      {review.sections.length > 0 ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {review.sections.map((section, index) => (
            <Chip
              key={`${section.kind}-${index}`}
              label={`${CATEGORY_LABELS[section.kind] ?? section.kind}${section.cefr ? ` · ${section.cefr}` : ''}`}
            />
          ))}
        </View>
      ) : null}

      <Card style={{ gap: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <AppText size="xs" weight="700" muted style={{ letterSpacing: 0.7, textTransform: 'uppercase' }}>
            Korrigierter Text
          </AppText>
          <Button
            title={copied ? 'Copied' : 'Copy'}
            variant="ghost"
            small
            icon={<ClipboardText size={15} color={theme.colors.textMuted} />}
            onPress={() => {
              void Clipboard.setStringAsync(review.correctedText).then(() => {
                setCopied(true)
                setTimeout(() => setCopied(false), 2000)
              })
            }}
          />
        </View>
        <AppText size="md" style={{ lineHeight: 24 }}>
          {review.correctedText}
        </AppText>
      </Card>

      {review.issues.length > 0 ? (
        review.issues.map((issue, index) => (
          <Card key={`${issue.category}-${index}`} style={{ gap: 6 }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              <Chip label={CATEGORY_LABELS[issue.category] ?? issue.category} />
              <Chip
                label={severityLabel(issue.severity)}
                color={severityColor(issue.severity)}
                active
              />
            </View>
            <AppText size="base" style={{ lineHeight: 23 }}>
              <AppText size="base" color={theme.colors.danger} style={{ textDecorationLine: 'line-through' }}>
                {issue.original}
              </AppText>
              {' → '}
              <AppText size="base" weight="600" color={theme.colors.successStrong}>
                {issue.suggestion}
              </AppText>
            </AppText>
            <AppText size="sm" muted style={{ lineHeight: 21 }}>
              {issue.explanation}
            </AppText>
          </Card>
        ))
      ) : (
        <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <CheckCircle size={22} color={theme.colors.success} weight="fill" />
          <AppText size="md" weight="600" style={{ flex: 1 }}>
            Fehlerfrei — sehr gut gemacht!
          </AppText>
        </Card>
      )}

      {invalid.length > 0 ? (
        <Card style={{ gap: 4 }}>
          <AppText size="sm" weight="600">
            {invalid.length} {invalid.length === 1 ? 'finding' : 'findings'} could not be shown
          </AppText>
          {invalid.map((entry, position) => (
            <AppText key={`${entry.index}-${position}`} size="sm" muted>
              Finding {entry.index + 1}
              {entry.category ? ` (${entry.category})` : ''}: {entry.message}
            </AppText>
          ))}
        </Card>
      ) : null}

      <Button
        title="Check another text"
        variant="outline"
        full
        icon={<ArrowCounterClockwise size={17} color={theme.colors.text} weight="bold" />}
        onPress={onReset}
      />
    </View>
  )
}

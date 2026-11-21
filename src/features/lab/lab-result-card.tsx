import { Pressable, View } from 'react-native'
import { CheckCircle, DownloadSimple, WarningCircle } from 'phosphor-react-native'
import { WORD_TYPE_LABELS, type AiWord } from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { AppText } from '@/components/ui/text'
import { Section as Card } from '@/components/ui/layout'
import { Button, Chip } from '@/components/ui/button'
import { MeaningsList, aiMeanings, displayLemma } from '@/features/words/word-content'

function articleColor(theme: ReturnType<typeof useApp>['theme'], article: string | null) {
  if (article === 'der') return theme.colors.der
  if (article === 'die') return theme.colors.die
  if (article === 'das') return theme.colors.das
  return theme.colors.text
}

/** One derived entry with the same meaning rendering as the Library. */
export function AiWordCard({
  word,
  showPersian,
  selected,
}: {
  word: AiWord
  showPersian: boolean
  selected?: boolean
}) {
  const { theme } = useApp()
  const article = word.type === 'noun' ? word.details.article : null
  const lemma = displayLemma(word.lemma, word.type)
  return (
    <Card
      style={{
        gap: 8,
        borderColor: selected ? theme.colors.accent : undefined,
        backgroundColor: selected ? theme.colors.accentSoft : undefined,
      }}
    >
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', gap: 6 }}>
        {article ? (
          <AppText size="md" weight="600" color={articleColor(theme, article)}>
            {article}
          </AppText>
        ) : null}
        <AppText size="lg" weight="700">
          {lemma}
        </AppText>
        <Chip label={WORD_TYPE_LABELS[word.type]} />
        {word.cefrLevel ? (
          <AppText size="xs" weight="700" muted style={{ letterSpacing: 0.6 }}>
            {word.cefrLevel}
          </AppText>
        ) : null}
      </View>
      <MeaningsList meanings={aiMeanings(word)} showPersian={showPersian} />
      {word.needsReview && word.reviewNote ? (
        <View style={{ flexDirection: 'row', gap: 6, alignItems: 'flex-start' }}>
          <WarningCircle size={15} color={theme.colors.warningStrong} style={{ marginTop: 2 }} />
          <AppText size="sm" color={theme.colors.warningStrong} style={{ flex: 1 }}>
            {word.reviewNote}
          </AppText>
        </View>
      ) : null}
    </Card>
  )
}

/** Derived entries with their meanings, plus one save button for the batch. */
export function LabResultCard({
  words,
  showPersian,
  saving,
  saved,
  onSave,
}: {
  words: AiWord[]
  showPersian: boolean
  saving: boolean
  saved: boolean
  onSave: () => void
}) {
  const { theme } = useApp()
  return (
    <View style={{ gap: 10 }}>
      {words.map((word, index) => (
        <AiWordCard key={`${word.lemma}-${index}`} word={word} showPersian={showPersian} />
      ))}
      <Button
        title={
          saved
            ? 'Saved to your library'
            : saving
              ? 'Saving…'
              : `Save ${words.length} ${words.length === 1 ? 'word' : 'words'} to library`
        }
        variant="primary"
        full
        disabled={saved}
        loading={saving}
        icon={
          saved ? (
            <CheckCircle size={17} color={theme.colors.onAccent} weight="fill" />
          ) : (
            <DownloadSimple size={17} color={theme.colors.onAccent} />
          )
        }
        onPress={onSave}
      />
    </View>
  )
}

/** Ranked translation candidates: tap one to choose it. */
export function AiResultPicker({
  words,
  showPersian,
  selected,
  onSelect,
}: {
  words: AiWord[]
  showPersian: boolean
  selected: number
  onSelect: (index: number) => void
}) {
  return (
    <View style={{ gap: 9 }}>
      {words.map((word, index) => {
        const active = index === selected
        return (
          <Pressable
            key={`${word.lemma}-${index}`}
            accessibilityRole="radio"
            accessibilityState={{ checked: active }}
            onPress={() => onSelect(index)}
            style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}
          >
            <AiWordCard word={word} showPersian={showPersian} selected={active} />
          </Pressable>
        )
      })}
    </View>
  )
}

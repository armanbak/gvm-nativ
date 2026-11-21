import { Pressable, View } from 'react-native'
import { ArrowsCounterClockwise, Star } from 'phosphor-react-native'
import { WORD_TYPE_LABELS, type StoredWord } from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { AppText } from '@/components/ui/text'
import { Section } from '@/components/ui/layout'
import { MeaningsList, storedMeanings } from '@/features/words/word-content'

function articleColor(theme: ReturnType<typeof useApp>['theme'], article: string | null) {
  if (article === 'der') return theme.colors.der
  if (article === 'die') return theme.colors.die
  if (article === 'das') return theme.colors.das
  return theme.colors.text
}

/**
 * Front and back of one practice card. The front turns it over; the back
 * shows every meaning with the same Persian reveal rules as the Library.
 */
export function FlashCard({
  word,
  flipped,
  showPersian,
  onFlip,
  onToggleStar,
}: {
  word: StoredWord
  flipped: boolean
  showPersian: boolean
  onFlip: () => void
  onToggleStar: () => void
}) {
  const { theme } = useApp()
  const article = word.type === 'noun' ? word.details.article : null
  const tone = articleColor(theme, article)

  if (flipped) {
    return (
      <Pressable accessibilityRole="button" accessibilityLabel="Hide the answer" onPress={onFlip}>
        <Section style={{ minHeight: 300, gap: 12 }}>
          <AppText size="xs" weight="700" muted style={{ letterSpacing: 0.8, textTransform: 'uppercase' }}>
            {word.lemma} · {WORD_TYPE_LABELS[word.type]}
          </AppText>
          <MeaningsList meanings={storedMeanings(word)} showPersian={showPersian} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 'auto', paddingTop: 12 }}>
            <ArrowsCounterClockwise size={14} color={theme.colors.textMuted} />
            <AppText size="xs" weight="600" muted style={{ letterSpacing: 0.6, textTransform: 'uppercase' }}>
              Tap to hide
            </AppText>
          </View>
        </Section>
      </Pressable>
    )
  }

  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Show the answer" onPress={onFlip}>
      <Section style={{ minHeight: 300, justifyContent: 'center' }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={word.isImportant ? 'Unstar this word' : 'Star this word'}
          accessibilityState={{ selected: word.isImportant }}
          onPress={onToggleStar}
          hitSlop={10}
          style={{
            position: 'absolute',
            top: 10,
            right: 10,
            width: 40,
            height: 40,
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 2,
          }}
        >
          <Star
            size={21}
            weight={word.isImportant ? 'fill' : 'regular'}
            color={word.isImportant ? theme.colors.star : theme.colors.textMuted}
          />
        </Pressable>

        <View style={{ alignItems: 'center', paddingHorizontal: 24, gap: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
            {article ? (
              <AppText size="xl" weight="700" color={tone}>
                {article}
              </AppText>
            ) : null}
            <AppText size="2xl" weight="700" color={tone} style={{ letterSpacing: -0.6 }} center>
              {word.lemma}
            </AppText>
          </View>
          <AppText size="xs" weight="700" muted center style={{ letterSpacing: 0.7, textTransform: 'uppercase' }}>
            {WORD_TYPE_LABELS[word.type]}
            {word.cefrLevel ? ` · ${word.cefrLevel}` : ''}
            {word.type === 'verb' ? ` · ${word.details.isSeparable ? 'separable' : 'inseparable'}` : ''}
          </AppText>
        </View>

        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            justifyContent: 'center',
            marginTop: 28,
          }}
        >
          <ArrowsCounterClockwise size={14} color={theme.colors.textMuted} />
          <AppText size="xs" weight="600" muted style={{ letterSpacing: 0.6, textTransform: 'uppercase' }}>
            Tap to reveal the meaning
          </AppText>
        </View>
      </Section>
    </Pressable>
  )
}

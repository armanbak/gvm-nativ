import { useEffect, useRef } from 'react'
import { Pressable, useWindowDimensions, View } from 'react-native'
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'
import { useApp } from '@/state/app-provider'
import { Star } from 'phosphor-react-native'
import { WORD_TYPE_LABELS, type StoredWord } from '@wortschatz/shared'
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
  const { height: windowHeight } = useWindowDimensions()
  // Keep the grade controls on screen: cap the card at ~38% of the viewport
  // (a fixed 300px pushed them below the fold on small phones).
  const cardMinHeight = Math.min(300, Math.max(200, Math.round(windowHeight * 0.38)))
  const article = word.type === 'noun' ? word.details.article : null
  const tone = articleColor(theme, article)

  // A short turn-over: the card tips a few degrees and settles as the face
  // swaps. One card on screen, transform/opacity only.
  const turn = useSharedValue(1)
  const firstFace = useRef(flipped)
  useEffect(() => {
    if (theme.motion === 'reduced' || firstFace.current === flipped) return
    firstFace.current = flipped
    turn.value = 0
    turn.value = withTiming(1, { duration: 240, easing: Easing.out(Easing.cubic) })
  }, [flipped, theme.motion, turn])
  const turnStyle = useAnimatedStyle(() => ({
    opacity: 0.55 + turn.value * 0.45,
    transform: [
      { perspective: 900 },
      { rotateY: `${(1 - turn.value) * -10}deg` },
      { scale: 0.985 + turn.value * 0.015 },
    ],
  }))

  if (flipped) {
    return (
      <Pressable accessibilityRole="button" accessibilityLabel="Hide the answer" onPress={onFlip}>
        <Animated.View style={turnStyle}>
        <Section style={{ minHeight: cardMinHeight, gap: 12 }}>
          <AppText size="xs" weight="700" muted style={{ letterSpacing: 0.8, textTransform: 'uppercase' }}>
            {word.lemma} · {WORD_TYPE_LABELS[word.type]}
          </AppText>
          <MeaningsList meanings={storedMeanings(word)} showPersian={showPersian} />
        </Section>
        </Animated.View>
      </Pressable>
    )
  }

  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Show the answer" onPress={onFlip}>
      <Animated.View style={turnStyle}>
      <Section style={{ minHeight: cardMinHeight, justifyContent: 'center' }}>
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
            <AppText
              size="2xl"
              weight="700"
              color={tone}
              center
              numberOfLines={2}
              adjustsFontSizeToFit
              minimumFontScale={0.65}
              style={{ letterSpacing: -0.6, flexShrink: 1 }}
            >
              {word.lemma}
            </AppText>
          </View>
          <AppText size="xs" weight="700" muted center style={{ letterSpacing: 0.7, textTransform: 'uppercase' }}>
            {WORD_TYPE_LABELS[word.type]}
            {word.cefrLevel ? ` · ${word.cefrLevel}` : ''}
            {word.type === 'verb' ? ` · ${word.details.isSeparable ? 'separable' : 'inseparable'}` : ''}
          </AppText>
        </View>
      </Section>
      </Animated.View>
    </Pressable>
  )
}

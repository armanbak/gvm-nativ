import { useEffect, useRef } from 'react'
import {
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
  type ScrollViewInstance,
} from 'react-native'
import type { CaptionCue } from '@wortschatz/shared'
import { ArrowDown } from 'phosphor-react-native'
import { useApp } from '@/state/app-provider'
import { Button } from '@/components/ui/button'
import { SubtitleText } from './subtitle-text'

interface SubtitleLinesProps {
  cues: CaptionCue[]
  /** Cue indexes to paint, already limited by the reader's line setting. */
  indexes: number[]
  activeIndex?: number
  follow: boolean
  onFollowChange: (follow: boolean) => void
  queued: (sentence: string) => Set<string>
  onTap: (word: string, sentence: string, point?: { x: number; y: number }) => void
  onSeek: (seconds: number) => void
}

/**
 * Lines below the video, mirroring the web's reading list: one card per cue,
 * the active cue outlined in the accent, a bare cue tap seeks to its start and
 * word taps still open the meaning bubble.
 */
export function SubtitleLines({
  cues,
  indexes,
  activeIndex,
  follow,
  onFollowChange,
  queued,
  onTap,
  onSeek,
}: SubtitleLinesProps) {
  const { theme } = useApp()
  const viewport = useWindowDimensions()
  const scrollRef = useRef<ScrollViewInstance>(null)
  const offsets = useRef(new Map<number, number>())

  function scrollToActive(): void {
    if (activeIndex === undefined) return
    const y = offsets.current.get(activeIndex)
    if (y === undefined) return
    scrollRef.current?.scrollTo({ y: Math.max(0, y - 8), animated: true })
  }

  // Follow the spoken line, but never yank the list while the reader is
  // scrolling it themselves: that gesture turns follow off in the first place.
  useEffect(() => {
    if (follow) scrollToActive()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- scroll when the active cue moves
  }, [activeIndex, follow])

  return (
    <View style={{ gap: 8 }}>
      {!follow ? (
        <View style={{ alignItems: 'center' }}>
          <Button
            title="Current line"
            small
            variant="soft"
            icon={<ArrowDown size={16} weight="bold" />}
            onPress={() => {
              onFollowChange(true)
              scrollToActive()
            }}
          />
        </View>
      ) : null}
      <ScrollView
        ref={scrollRef}
        nestedScrollEnabled
        showsVerticalScrollIndicator={false}
        onScrollBeginDrag={() => onFollowChange(false)}
        style={{ maxHeight: Math.round(viewport.height * 0.46) }}
        contentContainerStyle={{ gap: 8 }}
      >
        {indexes.map((index) => {
          const cue = cues[index]
          if (!cue) return null
          const active = index === activeIndex
          return (
            <Pressable
              key={`${cue.start}-${index}`}
              accessibilityRole="button"
              accessibilityLabel={cue.text}
              onLayout={(event) => {
                offsets.current.set(index, event.nativeEvent.layout.y)
              }}
              onPress={() => onSeek(cue.start + 0.01)}
              style={({ pressed }) => [
                styles.card,
                {
                  backgroundColor: theme.colors.surface,
                  borderColor: active ? theme.colors.accent : theme.colors.border,
                  opacity: pressed ? 0.82 : 1,
                },
              ]}
            >
              <SubtitleText
                text={cue.text}
                queued={queued(cue.text)}
                size="base"
                color={theme.colors.text}
                weight="400"
                onTap={(word, point) => onTap(word, cue.text, point)}
              />
            </Pressable>
          )
        })}
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
  },
})

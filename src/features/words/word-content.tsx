import { memo, useCallback, useMemo, useState } from 'react'
import { Pressable, View, useWindowDimensions } from 'react-native'
import {
  BookmarkSimple,
  Checks,
  DotsThreeVertical,
  Eye,
  EyeSlash,
  PencilSimple,
  Star,
} from 'phosphor-react-native'
import type { AiWord, Article, StoredWord } from '@wortschatz/shared'
import { WORD_TYPE_LABELS } from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { AppText } from '@/components/ui/text'
import { Section } from '@/components/ui/layout'
import { IconButton } from '@/components/ui/button'
import { CATEGORY_COLORS, rgba } from '@/theme/tokens'

export type WordCardAction =
  | 'more'
  | 'edit'
  | 'regenerate'
  | 'star'
  | 'known'
  | 'move'
  | 'copyToSection'
  | 'removeFromSection'
  | 'smartDelete'
  | 'deleteAll'
  | 'deriveNoun'
  | 'deriveVerb'
  | 'copyWord'

export interface MeaningView {
  isMain: boolean
  persian: string
  persianNote: string | null
  germanExplanation: string
  preposition: string | null
  prepositionCase: 'akkusativ' | 'dativ' | null
  similarWords: { word: string; differenceFa: string }[]
  examples: { de: string }[]
}

export function storedMeanings(word: StoredWord): MeaningView[] {
  return word.meanings.map((meaning) => ({
    ...meaning,
    similarWords: meaning.similarWords ?? [],
    examples: meaning.examples.map((example) => ({ de: example.german })),
  }))
}

/** The same view for a fresh AI answer, before it is stored. */
export function aiMeanings(word: AiWord): MeaningView[] {
  return word.meanings.map((meaning) => ({
    ...meaning,
    similarWords: meaning.similarWords ?? [],
    examples: meaning.examples.map((example) => ({ de: example.de })),
  }))
}

const LEADING_ARTICLE = /^(der|die|das)\s+/i

/** Noun lemmas are stored with their article; cards show the noun alone. */
export function displayLemma(lemma: string, type: string): string {
  if (type !== 'noun') return lemma
  return lemma.replace(LEADING_ARTICLE, '')
}

export function prepLabel(preposition: string, prepCase: 'akkusativ' | 'dativ' | null): string {
  return `${preposition} + ${prepCase === 'dativ' ? 'Dat.' : 'Akk.'}`
}

const PERSIAN_TEXT = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/u

export function hasPersianText(value: string): boolean {
  return PERSIAN_TEXT.test(value)
}

function normalizeSpace(value: string): string {
  return value.replace(/\s+/g, ' ').trim()
}

export interface SentenceNote {
  sentence: string
  meaning: string
  nuance: string | null
}

export function parseContextNote(note: string | null | undefined): SentenceNote | null {
  const text = note?.trim()
  if (!text) return null
  const [first, ...rest] = text.split(/\r?\n/)
  if (!first) return null
  const match = /^In this sentence:\s*[“"](.+)["”]\s*—\s*(.+)$/u.exec(first)
  if (!match) return null
  return {
    sentence: match[1]!.trim(),
    meaning: match[2]!.trim(),
    nuance: normalizeSpace(rest.join(' ')) || null,
  }
}

export function WordBadge({ word }: { word: StoredWord }) {
  const { theme } = useApp()
  const article = word.type === 'noun' ? word.details.article : null
  // Web badge: the strong article tone on its soft ground (WCAG AA on both).
  const color = article
    ? article === 'der'
      ? theme.colors.derStrong
      : article === 'die'
        ? theme.colors.dieStrong
        : theme.colors.dasStrong
    : theme.colors.textMuted
  const soft = article
    ? article === 'der'
      ? theme.colors.derSoft
      : article === 'die'
        ? theme.colors.dieSoft
        : theme.colors.dasSoft
    : theme.colors.surface2
  return (
    <View
      style={{
        minHeight: 24,
        paddingHorizontal: 10,
        paddingVertical: 2,
        justifyContent: 'center',
        borderRadius: 999,
        backgroundColor: soft,
      }}
    >
      <AppText size="xs" weight="700" color={color}>
        {article ?? WORD_TYPE_LABELS[word.type]}
      </AppText>
    </View>
  )
}

export function WordLevelBadge({ level }: { level: string }) {
  const { theme } = useApp()
  return (
    <View
      style={{
        minHeight: 24,
        paddingHorizontal: 10,
        paddingVertical: 2,
        justifyContent: 'center',
        borderRadius: 999,
        borderWidth: 1,
        borderColor: theme.colors.border,
      }}
    >
      <AppText size="xs" weight="600" muted>
        {level}
      </AppText>
    </View>
  )
}

function WordNote({ note, showPersian }: { note: string; showPersian: boolean }) {
  const { theme } = useApp()
  const [revealed, setRevealed] = useState(false)
  const parsed = parseContextNote(note)
  const needsReveal = !showPersian && hasPersianText(note)
  const visible = showPersian || revealed || !needsReveal
  return (
    <View
      style={{
        borderRadius: theme.radius.control,
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface2,
        paddingHorizontal: 12,
        paddingVertical: 8,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <AppText size="xs" weight="700" muted style={{ letterSpacing: 0.9, textTransform: 'uppercase' }}>
          {parsed ? 'In this sentence' : 'Note'}
        </AppText>
        {needsReveal ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={revealed ? 'Hide the note' : 'Show the note'}
            onPress={() => setRevealed((value) => !value)}
            hitSlop={4}
            style={{
              width: 28,
              height: 28,
              marginVertical: -4,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {revealed ? (
              <EyeSlash size={16} color={theme.colors.textMuted} />
            ) : (
              <Eye size={16} color={theme.colors.textMuted} />
            )}
          </Pressable>
        ) : null}
      </View>
      {visible ? (
        parsed ? (
          <>
            <AppText size="sm" muted leading={1.43} style={{ fontStyle: 'italic', marginTop: 4 }}>
              “{parsed.sentence}”
            </AppText>
            <AppText
              size="sm"
              fa
              weight="500"
              leading={1.43}
              style={{ writingDirection: 'rtl', textAlign: 'right', marginTop: 4 }}
            >
              {parsed.meaning}
            </AppText>
            {parsed.nuance ? (
              <AppText
                size="sm"
                fa
                weight="500"
                leading={1.43}
                muted
                style={{ writingDirection: 'rtl', textAlign: 'right', marginTop: 4 }}
              >
                {parsed.nuance}
              </AppText>
            ) : null}
          </>
        ) : (
          <AppText size="sm" leading={1.43} style={{ marginTop: 4 }}>
            {note}
          </AppText>
        )
      ) : (
        <AppText size="sm" muted leading={1.43} style={{ fontStyle: 'italic', marginTop: 4 }}>
          Note hidden
        </AppText>
      )}
    </View>
  )
}

/** Web .chip (min-height 24, 2x10 padding): tags, Main, and the preposition. */
function BadgePill({
  children,
  tone = 'soft',
}: {
  children: React.ReactNode
  tone?: 'soft' | 'outline' | 'main'
}) {
  const { theme } = useApp()
  return (
    <View
      style={{
        borderRadius: 999,
        minHeight: 24,
        paddingHorizontal: 10,
        paddingVertical: 2,
        justifyContent: 'center',
        backgroundColor:
          tone === 'soft' ? theme.colors.surface2 : theme.colors.surface,
        borderWidth: tone === 'outline' ? 1 : 0,
        borderColor: theme.colors.border,
      }}
    >
      {tone === 'main' ? (
        <AppText size="xs" weight="600" color={theme.colors.accentStrong}>
          {children}
        </AppText>
      ) : (
        <AppText size="xs" weight="600" muted>
          {children}
        </AppText>
      )}
    </View>
  )
}

/** Web BADGE (h-5, 11px bold): meaning number and the per-box counts. */
function CountBadge({
  children,
  accent = false,
}: {
  children: React.ReactNode
  accent?: boolean
}) {
  const { theme } = useApp()
  return (
    <View
      style={{
        height: 20,
        paddingHorizontal: 8,
        justifyContent: 'center',
        borderRadius: 999,
        backgroundColor: accent ? theme.colors.accentSoft : theme.colors.surface2,
      }}
    >
      <AppText
        size="xs"
        weight="700"
        color={accent ? theme.colors.accentStrong : theme.colors.textMuted}
        style={{ fontSize: 11, lineHeight: 11 }}
      >
        {children}
      </AppText>
    </View>
  )
}

const MeaningItem = memo(function MeaningItem({
  meaning,
  index,
  total,
  showPersian,
  onSetMain,
}: {
  meaning: MeaningView
  index: number
  total: number
  showPersian: boolean
  onSetMain?: (index: number) => void
}) {
  const { theme } = useApp()
  const [revealed, setRevealed] = useState(false)
  const persianVisible = showPersian || revealed
  return (
    <View
      style={{
        borderRadius: theme.radius.control,
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface2,
        padding: 12,
        gap: 8,
      }}
    >
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
        <CountBadge accent>{index + 1}</CountBadge>
        {meaning.isMain && total > 1 ? <BadgePill tone="main">Main</BadgePill> : null}
        {meaning.preposition ? (
          <BadgePill tone="outline">
            {prepLabel(meaning.preposition, meaning.prepositionCase)}
          </BadgePill>
        ) : null}
        {onSetMain ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Use meaning ${index + 1} as the main meaning`}
            onPress={() => onSetMain(index)}
            hitSlop={4}
            style={{
              marginLeft: 'auto',
              width: 28,
              height: 28,
              marginVertical: -4,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <BookmarkSimple
              size={16}
              weight={meaning.isMain ? 'fill' : 'regular'}
              color={meaning.isMain ? theme.colors.star : theme.colors.textMuted}
            />
          </Pressable>
        ) : null}
      </View>

      <AppText size="base" content leading={1.6}>
        {meaning.germanExplanation}
      </AppText>

      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          {persianVisible ? (
            <>
              <AppText
                size="lg"
                fa
                weight="500"
                style={{ writingDirection: 'rtl', textAlign: 'right' }}
              >
                {meaning.persian}
              </AppText>
              {meaning.persianNote ? (
                <AppText
                  size="xs"
                  fa
                  weight="400"
                  leading={1.6}
                  muted
                  style={{ writingDirection: 'rtl', textAlign: 'right', marginTop: 2, fontSize: 13, lineHeight: 21 }}
                >
                  {meaning.persianNote}
                </AppText>
              ) : null}
            </>
          ) : (
            <AppText size="sm" muted leading={1.43} style={{ textAlign: 'right', fontStyle: 'italic' }}>
              Persian hidden
            </AppText>
          )}
        </View>
        {!showPersian ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={revealed ? 'Hide the Persian text' : 'Show the Persian text'}
            onPress={() => setRevealed((value) => !value)}
            hitSlop={4}
            style={{
              width: 28,
              height: 28,
              marginVertical: -4,
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            {revealed ? (
              <EyeSlash size={16} color={theme.colors.textMuted} />
            ) : (
              <Eye size={16} color={theme.colors.textMuted} />
            )}
          </Pressable>
        ) : null}
      </View>

      <View
        style={{
          borderRadius: theme.radius.control,
          borderWidth: 1,
          borderColor: theme.colors.border,
          backgroundColor: theme.colors.surface,
          paddingHorizontal: 12,
          paddingVertical: 10,
          marginTop: 4,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <AppText size="xs" weight="700" muted style={{ letterSpacing: 0.9, textTransform: 'uppercase' }}>
            Examples
          </AppText>
          <CountBadge>{meaning.examples.length}</CountBadge>
        </View>
        <View style={{ marginTop: 4 }}>
          {meaning.examples.map((example, exampleIndex) => (
            <View
              key={exampleIndex}
              style={{
                paddingVertical: 8,
                paddingTop: exampleIndex === 0 ? 6 : 8,
                paddingBottom: exampleIndex === meaning.examples.length - 1 ? 0 : 8,
                borderTopWidth: exampleIndex === 0 ? 0 : 1,
                borderTopColor: theme.colors.border,
              }}
            >
              <AppText size="base" content leading={1.6}>
                {example.de}
              </AppText>
            </View>
          ))}
        </View>
      </View>

      {meaning.similarWords.length > 0 ? (
        <View
          style={{
            borderRadius: theme.radius.control,
            borderWidth: 1,
            borderColor: theme.colors.border,
            backgroundColor: theme.colors.surface,
            paddingHorizontal: 12,
            paddingVertical: 10,
            marginTop: 4,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <AppText size="xs" weight="700" muted style={{ letterSpacing: 0.9, textTransform: 'uppercase' }}>
              Don’t confuse with
            </AppText>
            <CountBadge>{meaning.similarWords.length}</CountBadge>
          </View>
          <View style={{ marginTop: 4 }}>
            {meaning.similarWords.map((similar, similarIndex) => (
              <View
                key={similarIndex}
                style={{
                  paddingVertical: 8,
                  paddingTop: similarIndex === 0 ? 6 : 8,
                  paddingBottom: similarIndex === meaning.similarWords.length - 1 ? 0 : 8,
                  borderTopWidth: similarIndex === 0 ? 0 : 1,
                  borderTopColor: theme.colors.border,
                }}
              >
                <AppText size="base" content weight="600" leading={1.6}>
                  {similar.word}
                </AppText>
                {persianVisible ? (
                  <AppText
                    size="xs"
                    fa
                    weight="400"
                    leading={1.6}
                    muted
                    style={{ writingDirection: 'rtl', textAlign: 'right', marginTop: 2, fontSize: 13, lineHeight: 21 }}
                  >
                    {similar.differenceFa}
                  </AppText>
                ) : (
                  <AppText size="sm" muted leading={1.43} style={{ textAlign: 'right', fontStyle: 'italic', marginTop: 2 }}>
                    Persian hidden
                  </AppText>
                )}
              </View>
            ))}
          </View>
        </View>
      ) : null}
    </View>
  )
})

export function MeaningsList({
  meanings,
  showPersian,
  onSetMain,
}: {
  meanings: MeaningView[]
  showPersian: boolean
  onSetMain?: (index: number) => void
}) {
  return (
    <View style={{ gap: 12 }}>
      {meanings.map((meaning, index) => (
        <MeaningItem
          key={index}
          meaning={meaning}
          index={index}
          total={meanings.length}
          showPersian={showPersian}
          onSetMain={onSetMain}
        />
      ))}
    </View>
  )
}

function WordMeta({ word }: { word: StoredWord }) {
  const { theme } = useApp()
  const { width } = useWindowDimensions()
  const facts: { label: string; value: string }[] = []
  if (word.type === 'noun') facts.push({ label: 'Plural', value: word.details.plural })
  if (word.type === 'verb') {
    facts.push({ label: 'Präteritum', value: word.details.praeteritum })
    facts.push({
      label: 'Partizip II',
      value: `${word.details.auxiliary} ${word.details.partizipPerfekt}`,
    })
  }
  const tags: string[] = []
  if (word.type === 'verb') {
    if (word.details.isReflexive) tags.push('reflexive')
    if (word.details.isSeparable) tags.push('separable')
  }
  if (word.meanings.length > 1) tags.push(`${word.meanings.length} meanings`)
  if (facts.length === 0 && tags.length === 0) return null
  return (
    <View
      style={{
        gap: 6,
        borderTopWidth: 1,
        borderTopColor: rgba(theme.colors.border, 0.6),
        paddingTop: 8,
      }}
    >
      {facts.length > 0 ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {facts.map(({ label, value }) => (
            <View
              key={label}
              style={{
                flexDirection: 'row',
                alignItems: 'baseline',
                gap: 6,
                borderRadius: theme.radius.control,
                borderWidth: 1,
                borderColor: theme.colors.border,
                backgroundColor: theme.colors.surface2,
                paddingHorizontal: 10,
                paddingVertical: 4,
                maxWidth: '100%',
              }}
            >
              <AppText
                size="xs"
                weight="600"
                muted
                style={{ textTransform: 'uppercase', letterSpacing: 0.3, flexShrink: 0, fontSize: 11, lineHeight: 16 }}
              >
                {label}
              </AppText>
              <AppText
                size="sm"
                content
                weight="600"
                leading={1.375}
                style={width >= 640 ? { flexShrink: 1, minWidth: 0 } : { flexShrink: 1, minWidth: 0, fontSize: 13, lineHeight: 18 }}
              >
                {value}
              </AppText>
            </View>
          ))}
        </View>
      ) : null}
      {tags.length > 0 ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {tags.map((tag) => (
            <BadgePill key={tag}>{tag}</BadgePill>
          ))}
        </View>
      ) : null}
    </View>
  )
}

export const WordCard = memo(function WordCard({
  word,
  showPersian,
  selectMode = false,
  selected = false,
  inSection = false,
  onToggleSelect,
  onAction,
  onSetMain,
}: {
  word: StoredWord
  showPersian: boolean
  selectMode?: boolean
  selected?: boolean
  inSection?: boolean
  onToggleSelect?: (id: string) => void
  onAction: (action: WordCardAction, word: StoredWord) => void
  onSetMain?: (word: StoredWord, index: number) => void
}) {
  const { theme } = useApp()
  const { width } = useWindowDimensions()
  const article: Article | null = word.type === 'noun' ? word.details.article : null
  // Web article rule: 3px in the strong article tone.
  const ruleColor =
    article === 'der'
      ? theme.colors.derStrong
      : article === 'die'
        ? theme.colors.dieStrong
        : article === 'das'
          ? theme.colors.dasStrong
          : theme.colors.border
  const lemmaColor =
    article === 'der'
      ? theme.colors.derStrong
      : article === 'die'
        ? theme.colors.dieStrong
        : article === 'das'
          ? theme.colors.dasStrong
          : undefined
  // Stable across re-renders of every other card: a fresh meanings array was
  // built on each render, defeating the memo on this card and its items.
  const meanings = useMemo(() => storedMeanings(word), [word])
  const handleSetMain = useCallback(
    (index: number) => onSetMain?.(word, index),
    [onSetMain, word],
  )

  return (
    <Pressable
      onPress={() => {
        if (selectMode && onToggleSelect) onToggleSelect(word.id)
      }}
      disabled={!selectMode}
    >
      <Section
        style={{
          borderLeftWidth: 3,
          borderLeftColor: ruleColor,
          ...(selected
            ? {
                // Web: bg-accent-soft/40 over the card surface.
                backgroundColor: rgba(theme.colors.accent, theme.mode === 'dark' ? 0.18 : 0.12),
                borderColor: theme.colors.accent,
              }
            : null),
          gap: width >= 640 ? 12 : 8,
        }}
      >
        <View style={{ gap: 6 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {selectMode ? (
            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked: selected }}
              accessibilityLabel={`Select ${word.lemma}`}
              hitSlop={8}
              onPress={() => onToggleSelect?.(word.id)}
              style={{
                width: 24,
                height: 24,
                borderRadius: 7,
                borderWidth: 1,
                borderColor: selected ? theme.colors.accent : theme.colors.border,
                backgroundColor: selected ? theme.colors.accent : 'transparent',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {selected ? <Checks size={14} color={theme.colors.onAccent} weight="bold" /> : null}
            </Pressable>
          ) : null}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 0 }}>
            <WordBadge word={word} />
            {word.cefrLevel ? <WordLevelBadge level={word.cefrLevel} /> : null}
          </View>
          <View style={{ marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 0 }}>
            <IconButton
              size={40}
              icon={
                <Star
                  size={20}
                  weight={word.isImportant ? 'fill' : 'regular'}
                  color={word.isImportant ? theme.colors.star : theme.colors.textMuted}
                />
              }
              accessibilityLabel={word.isImportant ? `Unstar ${word.lemma}` : `Star ${word.lemma}`}
              onPress={() => onAction('star', word)}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Edit ${word.lemma}`}
              onPress={() => onAction('edit', word)}
              style={{
                height: 40,
                paddingHorizontal: 10,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
              }}
            >
              <PencilSimple size={18} weight="bold" color={theme.colors.textMuted} />
              {width >= 480 ? (
                <AppText size="sm" color={theme.colors.textMuted}>
                  Edit
                </AppText>
              ) : null}
            </Pressable>
            <IconButton
              size={40}
              icon={<DotsThreeVertical size={20} color={theme.colors.textMuted} weight="bold" />}
              accessibilityLabel={`Actions for ${word.lemma}`}
              onPress={() => onAction('more', word)}
            />
          </View>
        </View>

        <AppText
          size="lg"
          content
          weight="600"
          color={lemmaColor}
          leading={1.375}
          numberOfLines={2}
        >
          {displayLemma(word.lemma, word.type)}
        </AppText>
        </View>

        <WordMeta word={word} />

        {word.notes?.trim() ? (
          <WordNote note={word.notes.trim()} showPersian={showPersian} />
        ) : null}

        <MeaningsList
          meanings={meanings}
          showPersian={showPersian}
          onSetMain={onSetMain ? handleSetMain : undefined}
        />
      </Section>
    </Pressable>
  )
})

export function categoryDotColor(color: string, mode: 'light' | 'dark'): string {
  return CATEGORY_COLORS[color]?.[mode] ?? CATEGORY_COLORS.slate![mode]
}

import { useState } from 'react'
import { Pressable, View } from 'react-native'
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
import { CATEGORY_COLORS } from '@/theme/tokens'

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
  const color = article
    ? article === 'der'
      ? theme.colors.der
      : article === 'die'
        ? theme.colors.die
        : theme.colors.das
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
        paddingHorizontal: 9,
        paddingVertical: 3,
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
        paddingHorizontal: 8,
        paddingVertical: 3,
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
        paddingVertical: 9,
        gap: 3,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <AppText size="xs" weight="700" muted style={{ letterSpacing: 0.7, textTransform: 'uppercase' }}>
          {parsed ? 'In this sentence' : 'Note'}
        </AppText>
        {needsReveal ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={revealed ? 'Hide the note' : 'Show the note'}
            onPress={() => setRevealed((value) => !value)}
            hitSlop={8}
          >
            {revealed ? (
              <EyeSlash size={15} color={theme.colors.textMuted} />
            ) : (
              <Eye size={15} color={theme.colors.textMuted} />
            )}
          </Pressable>
        ) : null}
      </View>
      {visible ? (
        parsed ? (
          <>
            <AppText size="sm" muted style={{ fontStyle: 'italic' }}>
              “{parsed.sentence}”
            </AppText>
            <AppText size="sm" style={{ writingDirection: 'rtl', textAlign: 'right' }}>
              {parsed.meaning}
            </AppText>
            {parsed.nuance ? (
              <AppText
                size="sm"
                muted
                style={{ writingDirection: 'rtl', textAlign: 'right' }}
              >
                {parsed.nuance}
              </AppText>
            ) : null}
          </>
        ) : (
          <AppText size="sm">{note}</AppText>
        )
      ) : (
        <AppText size="sm" muted style={{ fontStyle: 'italic' }}>
          Note hidden
        </AppText>
      )}
    </View>
  )
}

function BadgePill({ children, tone = 'soft' }: { children: React.ReactNode; tone?: 'soft' | 'outline' }) {
  const { theme } = useApp()
  return (
    <View
      style={{
        borderRadius: 999,
        paddingHorizontal: 9,
        paddingVertical: 3,
        backgroundColor: tone === 'soft' ? theme.colors.surface2 : 'transparent',
        borderWidth: tone === 'outline' ? 1 : 0,
        borderColor: theme.colors.border,
      }}
    >
      <AppText size="xs" weight="600" muted={tone === 'outline'}>
        {children}
      </AppText>
    </View>
  )
}

function MeaningItem({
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
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
        <View
          style={{
            minWidth: 22,
            height: 20,
            paddingHorizontal: 6,
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: 999,
            backgroundColor: theme.colors.accentSoft,
          }}
        >
          <AppText size="xs" weight="700" color={theme.colors.accentStrong}>
            {index + 1}
          </AppText>
        </View>
        {meaning.isMain && total > 1 ? <BadgePill>Main</BadgePill> : null}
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
            hitSlop={8}
            style={{ marginLeft: 'auto', padding: 2 }}
          >
            <BookmarkSimple
              size={17}
              weight={meaning.isMain ? 'fill' : 'regular'}
              color={meaning.isMain ? theme.colors.star : theme.colors.textMuted}
            />
          </Pressable>
        ) : null}
      </View>

      <AppText size="base" style={{ lineHeight: 23 }}>
        {meaning.germanExplanation}
      </AppText>

      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          {persianVisible ? (
            <>
              <AppText size="base" style={{ writingDirection: 'rtl', textAlign: 'right' }}>
                {meaning.persian}
              </AppText>
              {meaning.persianNote ? (
                <AppText
                  size="sm"
                  muted
                  style={{ writingDirection: 'rtl', textAlign: 'right', marginTop: 2 }}
                >
                  {meaning.persianNote}
                </AppText>
              ) : null}
            </>
          ) : (
            <AppText size="sm" muted style={{ textAlign: 'right', fontStyle: 'italic' }}>
              Persian hidden
            </AppText>
          )}
        </View>
        {!showPersian ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={revealed ? 'Hide the Persian text' : 'Show the Persian text'}
            onPress={() => setRevealed((value) => !value)}
            hitSlop={8}
            style={{ paddingTop: 2 }}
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
          paddingHorizontal: 10,
          paddingVertical: 8,
          gap: 4,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <AppText size="xs" weight="700" muted style={{ letterSpacing: 0.7, textTransform: 'uppercase' }}>
            Examples
          </AppText>
          <BadgePill>{meaning.examples.length}</BadgePill>
        </View>
        {meaning.examples.map((example, exampleIndex) => (
          <AppText key={exampleIndex} size="base" style={{ lineHeight: 23 }}>
            {example.de}
          </AppText>
        ))}
      </View>

      {meaning.similarWords.length > 0 ? (
        <View
          style={{
            borderRadius: theme.radius.control,
            borderWidth: 1,
            borderColor: theme.colors.border,
            backgroundColor: theme.colors.surface,
            paddingHorizontal: 10,
            paddingVertical: 8,
            gap: 5,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <AppText size="xs" weight="700" muted style={{ letterSpacing: 0.7, textTransform: 'uppercase' }}>
              Don’t confuse with
            </AppText>
            <BadgePill>{meaning.similarWords.length}</BadgePill>
          </View>
          {meaning.similarWords.map((similar, similarIndex) => (
            <View key={similarIndex} style={{ gap: 1 }}>
              <AppText size="base" weight="600">
                {similar.word}
              </AppText>
              {persianVisible ? (
                <AppText
                  size="sm"
                  muted
                  style={{ writingDirection: 'rtl', textAlign: 'right' }}
                >
                  {similar.differenceFa}
                </AppText>
              ) : (
                <AppText size="sm" muted style={{ textAlign: 'right', fontStyle: 'italic' }}>
                  Persian hidden
                </AppText>
              )}
            </View>
          ))}
        </View>
      ) : null}
    </View>
  )
}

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
    <View style={{ gap: 9 }}>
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
        borderTopColor: theme.colors.border,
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
                gap: 5,
                borderRadius: theme.radius.control,
                borderWidth: 1,
                borderColor: theme.colors.border,
                backgroundColor: theme.colors.surface2,
                paddingHorizontal: 8,
                paddingVertical: 4,
                maxWidth: '100%',
              }}
            >
              <AppText size="xs" weight="700" muted style={{ textTransform: 'uppercase', letterSpacing: 0.5 }}>
                {label}
              </AppText>
              <AppText size="sm" weight="600" style={{ flexShrink: 1 }}>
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

export function WordCard({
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
  const article: Article | null = word.type === 'noun' ? word.details.article : null
  const ruleColor =
    article === 'der'
      ? theme.colors.der
      : article === 'die'
        ? theme.colors.die
        : article === 'das'
          ? theme.colors.das
          : theme.colors.border

  return (
    <Pressable
      onPress={() => {
        if (selectMode && onToggleSelect) onToggleSelect(word.id)
      }}
      disabled={!selectMode}
    >
      <Section
        style={{
          borderLeftWidth: 4,
          borderLeftColor: ruleColor,
          ...(selected
            ? {
                backgroundColor: theme.colors.accentSoft,
                borderColor: theme.colors.accent,
              }
            : null),
          gap: 8,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          {selectMode ? (
            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked: selected }}
              accessibilityLabel={`Select ${word.lemma}`}
              onPress={() => onToggleSelect?.(word.id)}
              style={{
                width: 24,
                height: 24,
                borderRadius: 7,
                borderWidth: 1,
                borderColor: selected ? theme.colors.accent : theme.colors.borderStrong,
                backgroundColor: selected ? theme.colors.accent : 'transparent',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {selected ? <Checks size={14} color={theme.colors.onAccent} weight="bold" /> : null}
            </Pressable>
          ) : null}
          <WordBadge word={word} />
          {word.cefrLevel ? <WordLevelBadge level={word.cefrLevel} /> : null}
          <View style={{ marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', gap: 2 }}>
            <IconButton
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
            <IconButton
              icon={<PencilSimple size={18} color={theme.colors.text} />}
              accessibilityLabel={`Edit ${word.lemma}`}
              onPress={() => onAction('edit', word)}
            />
            <IconButton
              icon={<DotsThreeVertical size={20} color={theme.colors.text} weight="bold" />}
              accessibilityLabel={`Actions for ${word.lemma}`}
              onPress={() => onAction('more', word)}
            />
          </View>
        </View>

        <AppText size="lg" weight="600" style={{ lineHeight: 26 }} numberOfLines={2}>
          {word.lemma}
        </AppText>

        <WordMeta word={word} />

        {word.notes?.trim() ? (
          <WordNote note={word.notes.trim()} showPersian={showPersian} />
        ) : null}

        <MeaningsList
          meanings={storedMeanings(word)}
          showPersian={showPersian}
          onSetMain={onSetMain ? (index) => onSetMain(word, index) : undefined}
        />
      </Section>
    </Pressable>
  )
}

export function categoryDotColor(color: string, mode: 'light' | 'dark'): string {
  return CATEGORY_COLORS[color]?.[mode] ?? CATEGORY_COLORS.slate![mode]
}

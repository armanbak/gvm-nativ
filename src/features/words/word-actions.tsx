import { useState, type ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import * as Clipboard from 'expo-clipboard'
import { router } from 'expo-router'
import {
  ArrowsLeftRight,
  CheckCircle,
  CircleIcon as Circle,
  Copy,
  PencilSimple,
  Sparkle,
  Star,
  Trash,
} from 'phosphor-react-native'
import {
  WORD_TYPE_LABELS,
  type BulkWordsAction,
  type Category,
  type Section,
  type StoredWord,
  type Word,
} from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { AppText } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Dialog, Sheet } from '@/components/ui/overlay'
import { SectionPicker } from '@/features/words/section-picker'
import type { WordCardAction } from '@/features/words/word-content'
import { AiWordSheet } from '@/features/ai/ai-word-sheet'
import { runWordAction, updateWord } from '@/lib/words'

export interface WordActionsOptions {
  userId: string
  categories: Category[]
  sections: Section[]
  onChanged: () => void
  onPatch?: (wordIds: string[], patch: (word: StoredWord) => StoredWord) => void
  onRemove?: (wordIds: string[]) => void
  notify: (message: string) => void
}

function wordAsText(word: StoredWord): string {
  const head = word.type === 'noun' ? `${word.details.article} ${word.lemma}` : word.lemma
  const lines = [`${head} (${WORD_TYPE_LABELS[word.type]})`]
  word.meanings.forEach((meaning, index) => {
    lines.push(`${index + 1}. ${meaning.germanExplanation}`)
    lines.push(`   ${meaning.persian}`)
    meaning.examples.forEach((example) => lines.push(`   - ${example.german}`))
    ;(meaning.similarWords ?? []).forEach((similar) =>
      lines.push(`   ~ ${similar.word} — ${similar.differenceFa}`),
    )
  })
  return lines.join('\n')
}

function MenuRow({
  icon,
  label,
  onPress,
  danger = false,
}: {
  icon: ReactNode
  label: string
  onPress: () => void
  danger?: boolean
}) {
  const { theme } = useApp()
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        paddingVertical: 11,
        paddingHorizontal: 8,
        borderRadius: theme.radius.control,
        backgroundColor: pressed ? theme.colors.surface2 : 'transparent',
      })}
    >
      {icon}
      <AppText size="base" weight="500" color={danger ? theme.colors.dangerStrong : undefined}>
        {label}
      </AppText>
    </Pressable>
  )
}

/**
 * Every per-card shortcut (menu, move/copy picker, delete confirm, AI fill)
 * in one place so list screens only render the list and the returned node.
 */
export function useWordActions({
  userId,
  categories,
  sections,
  onChanged,
  onPatch,
  onRemove,
  notify,
}: WordActionsOptions) {
  const { theme } = useApp()
  const [menuWord, setMenuWord] = useState<StoredWord | null>(null)
  const [picker, setPicker] = useState<{ mode: 'move' | 'copy'; word: StoredWord } | null>(null)
  const [confirm, setConfirm] = useState<StoredWord | null>(null)
  const [ai, setAi] = useState<{ task: 'regenerate' | 'derive_noun_from_verb' | 'derive_verb_from_noun'; word: StoredWord } | null>(null)
  const [busy, setBusy] = useState(false)

  async function run(
    action: BulkWordsAction['action'],
    ids: string[],
    extra?: {
      targetSectionId?: string
      targetSectionIds?: string[]
      currentSectionId?: string
      currentCategoryId?: string
    },
  ) {
    if (busy) return
    setBusy(true)
    try {
      await runWordAction(userId, { action, wordIds: ids, ...extra } as BulkWordsAction)
      switch (action) {
        case 'markImportant':
          onPatch?.(ids, (word) => ({ ...word, isImportant: true }))
          break
        case 'unmarkImportant':
          onPatch?.(ids, (word) => ({ ...word, isImportant: false }))
          break
        case 'markKnown':
          onPatch?.(ids, (word) => ({ ...word, knownStatus: 'known' }))
          break
        case 'markUnknown':
          onPatch?.(ids, (word) => ({ ...word, knownStatus: 'unknown' }))
          break
        case 'deleteAll':
        case 'smartDelete':
          if (onRemove) onRemove(ids)
          else onChanged()
          break
        case 'move':
          if (extra?.['targetSectionId']) {
            if (onRemove) onRemove(ids)
            else onChanged()
          }
          break
        default:
          onChanged()
      }
      notify(
        action === 'deleteAll' || action === 'smartDelete'
          ? 'Deleted'
          : action === 'markImportant'
            ? 'Starred'
            : action === 'unmarkImportant'
              ? 'Unstarred'
              : action === 'markKnown'
                ? 'Marked as known'
                : action === 'markUnknown'
                  ? 'Moved back to learning'
                  : action === 'move'
                    ? 'Moved'
                    : action === 'copy'
                      ? 'Copied'
                      : 'Updated',
      )
      return true
    } catch {
      notify('That did not work. Please try again.')
      return false
    } finally {
      setBusy(false)
    }
  }

  async function fillWord(source: StoredWord, next: Word) {
    // The AI answer carries no user history: keep the record it replaces.
    const merged = {
      ...next,
      cefrLevel: source.cefrLevel,
      isImportant: source.isImportant,
      knownStatus: source.knownStatus,
      notes: source.notes,
    } as Word
    const saved = await updateWord(userId, source.id, merged)
    if (!saved) {
      notify('That did not work. Please try again.')
      return
    }
    setAi(null)
    onPatch?.([source.id], () => ({ ...source, ...merged }) as StoredWord)
    notify('Regenerated')
  }

  function openMenu(word: StoredWord) {
    setMenuWord(word)
  }

  function onCardAction(action: WordCardAction, word: StoredWord) {
    if (action === 'star') {
      void run(word.isImportant ? 'unmarkImportant' : 'markImportant', [word.id])
      return
    }
    if (action === 'edit') {
      router.push(`/words/${word.id}`)
      return
    }
    if (action === 'more') openMenu(word)
  }

  async function setMain(word: StoredWord, index: number) {
    const meanings = word.meanings.map((meaning, i) => ({ ...meaning, isMain: i === index }))
    onPatch?.([word.id], (current) => ({ ...current, meanings }))
    try {
      await updateWord(userId, word.id, { ...word, meanings } as Word)
    } catch {
      notify('That did not work. Please try again.')
    }
  }

  const node = (
    <>
      <Sheet
        visible={menuWord !== null}
        onClose={() => setMenuWord(null)}
        title={menuWord?.lemma}
        height={72}
      >
        {menuWord ? (
          <View style={{ gap: 2 }}>
            <MenuRow
              icon={<PencilSimple size={19} color={theme.colors.text} />}
              label="Edit word"
              onPress={() => {
                const id = menuWord.id
                setMenuWord(null)
                router.push(`/words/${id}`)
              }}
            />
            <MenuRow
              icon={
                <Star
                  size={19}
                  weight={menuWord.isImportant ? 'fill' : 'regular'}
                  color={menuWord.isImportant ? theme.colors.star : theme.colors.text}
                />
              }
              label={menuWord.isImportant ? 'Remove star' : 'Star'}
              onPress={() => {
                const word = menuWord
                setMenuWord(null)
                void run(word.isImportant ? 'unmarkImportant' : 'markImportant', [word.id])
              }}
            />
            <MenuRow
              icon={
                menuWord.knownStatus === 'known' ? (
                  <Circle size={19} color={theme.colors.text} />
                ) : (
                  <CheckCircle size={19} color={theme.colors.text} />
                )
              }
              label={menuWord.knownStatus === 'known' ? 'Move back to learning' : 'Mark as known'}
              onPress={() => {
                const word = menuWord
                setMenuWord(null)
                void run(word.knownStatus === 'known' ? 'markUnknown' : 'markKnown', [word.id])
              }}
            />
            <MenuRow
              icon={<ArrowsLeftRight size={19} color={theme.colors.text} />}
              label="Move to section"
              onPress={() => {
                setPicker({ mode: 'move', word: menuWord })
                setMenuWord(null)
              }}
            />
            <MenuRow
              icon={<Copy size={19} color={theme.colors.text} />}
              label="Copy to section"
              onPress={() => {
                setPicker({ mode: 'copy', word: menuWord })
                setMenuWord(null)
              }}
            />
            <MenuRow
              icon={<Sparkle size={19} color={theme.colors.text} />}
              label="Regenerate with AI"
              onPress={() => {
                setAi({ task: 'regenerate', word: menuWord })
                setMenuWord(null)
              }}
            />
            {menuWord.type === 'verb' ? (
              <MenuRow
                icon={<Sparkle size={19} color={theme.colors.text} />}
                label="Derive the noun"
                onPress={() => {
                  setAi({ task: 'derive_noun_from_verb', word: menuWord })
                  setMenuWord(null)
                }}
              />
            ) : menuWord.type === 'noun' ? (
              <MenuRow
                icon={<Sparkle size={19} color={theme.colors.text} />}
                label="Derive the verb"
                onPress={() => {
                  setAi({ task: 'derive_verb_from_noun', word: menuWord })
                  setMenuWord(null)
                }}
              />
            ) : null}
            <MenuRow
              icon={<Copy size={19} color={theme.colors.text} />}
              label="Copy as text"
              onPress={() => {
                const word = menuWord
                setMenuWord(null)
                void Clipboard.setStringAsync(wordAsText(word)).then(() =>
                  notify(`Copied ${word.lemma}`),
                )
              }}
            />
            <MenuRow
              icon={<Trash size={19} color={theme.colors.dangerStrong} />}
              label="Delete word"
              danger
              onPress={() => {
                setConfirm(menuWord)
                setMenuWord(null)
              }}
            />
          </View>
        ) : null}
      </Sheet>

      <SectionPicker
        visible={picker !== null}
        categories={categories}
        sections={sections}
        title={picker?.mode === 'move' ? 'Move to section' : 'Copy to section'}
        excludeSectionIds={[]}
        disabledSectionIds={picker?.mode === 'move' ? picker.word.sectionIds : []}
        onClose={() => setPicker(null)}
        onPick={(sectionId) => {
          if (!picker) return
          const word = picker.word
          setPicker(null)
          if (picker.mode === 'move') void run('move', [word.id], { targetSectionId: sectionId })
          else void run('copy', [word.id], { targetSectionIds: [sectionId] })
        }}
      />

      <Dialog
        visible={confirm !== null}
        onClose={() => setConfirm(null)}
        title="Delete this word?"
        description={confirm ? `“${confirm.lemma}” will be removed from every folder.` : undefined}
        footer={
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button title="Cancel" variant="outline" onPress={() => setConfirm(null)} style={{ flex: 1 }} />
            <Button
              title="Delete"
              variant="danger"
              loading={busy}
              onPress={() => {
                const word = confirm
                setConfirm(null)
                if (word) void run('deleteAll', [word.id])
              }}
              style={{ flex: 1 }}
            />
          </View>
        }
      />

      <AiWordSheet
        visible={ai !== null}
        onClose={() => setAi(null)}
        mode="fill"
        task={ai?.task ?? 'regenerate'}
        initial={ai?.word.lemma ?? ''}
        initialType={ai?.word.type ?? 'noun'}
        onFill={(next) => {
          if (ai) void fillWord(ai.word, next)
        }}
      />
    </>
  )

  return { onCardAction, onSetMain: setMain, node }
}

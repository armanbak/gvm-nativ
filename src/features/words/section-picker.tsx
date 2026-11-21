import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { CheckSquare, Square } from 'phosphor-react-native'
import type { Category, Section } from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { AppText } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Sheet } from '@/components/ui/overlay'
import { categoryDotColor } from './word-content'

interface SectionPickerProps {
  visible: boolean
  categories: Category[]
  sections: Section[]
  onClose: () => void
  onPick?: (sectionId: string) => void
  onPickMultiple?: (sectionIds: string[]) => void
  excludeSectionIds?: string[]
  disabledSectionIds?: string[]
  disabledHint?: string
  title?: string
  confirmLabel?: string
}

/** Move/copy destination picker, grouped by category like the web dialog. */
export function SectionPicker({
  visible,
  categories,
  sections,
  onClose,
  onPick,
  onPickMultiple,
  excludeSectionIds = [],
  disabledSectionIds = [],
  disabledHint = 'Already here',
  title = 'Move to section',
  confirmLabel = 'Copy',
}: SectionPickerProps) {
  const { theme } = useApp()
  const multi = onPickMultiple !== undefined
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const visibleSections = sections.filter((section) => !excludeSectionIds.includes(section.id))

  function toggle(id: string) {
    setPicked((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function close() {
    setPicked(new Set())
    onClose()
  }

  return (
    <Sheet
      visible={visible}
      onClose={close}
      title={title}
      height={85}
      footer={
        multi ? (
          <Button
            title={`${confirmLabel}${picked.size > 0 ? ` (${picked.size})` : ''}`}
            variant="primary"
            full
            disabled={picked.size === 0}
            onPress={() => {
              onPickMultiple?.([...picked])
              setPicked(new Set())
            }}
          />
        ) : undefined
      }
    >
      <View style={{ gap: 14 }}>
        {visibleSections.length === 0 ? (
          <AppText muted>
            {sections.length === 0
              ? 'You have no sections yet. Create one from a category first.'
              : 'There is no other section to pick.'}
          </AppText>
        ) : null}
        {categories.map((category) => {
          const owned = visibleSections.filter((section) => section.categoryId === category.id)
          if (!owned.length) return null
          return (
            <View key={category.id} style={{ gap: 6 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
                <View
                  style={{
                    width: 9,
                    height: 9,
                    borderRadius: 999,
                    backgroundColor: categoryDotColor(category.color, theme.mode),
                  }}
                />
                <AppText size="xs" weight="700" muted style={{ letterSpacing: 0.7, textTransform: 'uppercase' }}>
                  {category.name}
                </AppText>
              </View>
              {owned.map((section) => {
                const disabled = disabledSectionIds.includes(section.id)
                const active = picked.has(section.id)
                return (
                  <Pressable
                    key={section.id}
                    disabled={disabled}
                    accessibilityRole={multi ? 'checkbox' : 'button'}
                    accessibilityState={{ disabled, checked: multi ? active : undefined }}
                    onPress={() => {
                      if (disabled) return
                      if (multi) toggle(section.id)
                      else {
                        onPick?.(section.id)
                        onClose()
                      }
                    }}
                    style={({ pressed }) => ({
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 10,
                      paddingHorizontal: 12,
                      paddingVertical: 11,
                      borderRadius: theme.radius.control,
                      borderWidth: 1,
                      borderColor: active ? theme.colors.accent : theme.colors.border,
                      backgroundColor: pressed ? theme.colors.surface2 : theme.colors.surface,
                      opacity: disabled ? 0.55 : 1,
                    })}
                  >
                    {multi ? (
                      active ? (
                        <CheckSquare size={20} color={theme.colors.accentStrong} weight="fill" />
                      ) : (
                        <Square size={20} color={theme.colors.textMuted} />
                      )
                    ) : null}
                    <AppText size="md" style={{ flex: 1 }}>
                      {section.name}
                    </AppText>
                    {disabled ? (
                      <AppText size="sm" muted style={{ fontStyle: 'italic' }}>
                        · {disabledHint}
                      </AppText>
                    ) : null}
                  </Pressable>
                )
              })}
            </View>
          )
        })}
      </View>
    </Sheet>
  )
}

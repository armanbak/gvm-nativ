import { View } from 'react-native'
import {
  ARTICLES,
  CEFR_LEVELS,
  WORD_TYPES,
  WORD_TYPE_LABELS,
  type Article,
  type CefrLevel,
  type FilterState,
  type KnownStatus,
  type WordType,
} from '@wortschatz/shared'
import { AppText } from '@/components/ui/text'
import { Button, Chip } from '@/components/ui/button'
import { Sheet } from '@/components/ui/overlay'
import { Toggle } from '@/components/ui/field'

function ChipGroup<T extends string>({
  label,
  value,
  choices,
  onChange,
}: {
  label: string
  value: T
  choices: { value: T; label: string }[]
  onChange: (value: T) => void
}) {
  return (
    <View style={{ gap: 8 }}>
      <AppText size="xs" weight="700" muted style={{ letterSpacing: 0.7, textTransform: 'uppercase' }}>
        {label}
      </AppText>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
        {choices.map((choice) => (
          <Chip
            key={choice.value}
            label={choice.label}
            active={choice.value === value}
            onPress={() => onChange(choice.value)}
          />
        ))}
      </View>
    </View>
  )
}

export function FilterSheet({
  visible,
  filters,
  onClose,
  onChange,
  onClear,
}: {
  visible: boolean
  filters: FilterState
  onClose: () => void
  onChange: (filters: FilterState) => void
  onClear: () => void
}) {
  const patch = (next: Partial<FilterState>) => onChange({ ...filters, ...next })
  const types: { value: WordType | 'all'; label: string }[] = [
    { value: 'all', label: 'Any type' },
    ...WORD_TYPES.map((value) => ({ value, label: WORD_TYPE_LABELS[value] })),
  ]
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Filters"
      height={85}
      footer={
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Button title="Clear all" variant="outline" onPress={onClear} style={{ flex: 1 }} />
          <Button title="Show words" variant="primary" onPress={onClose} style={{ flex: 1 }} />
        </View>
      }
    >
      <View style={{ gap: 18 }}>
        <ChipGroup
          label="Word type"
          value={filters.type}
          choices={types}
          onChange={(type) => patch({ type })}
        />
        <ChipGroup
          label="Article"
          value={filters.article}
          choices={[
            { value: 'all', label: 'Any article' },
            ...ARTICLES.map((value) => ({ value, label: value })),
          ]}
          onChange={(article) => patch({ article: article as Article | 'all' })}
        />
        <ChipGroup
          label="Learning status"
          value={filters.known}
          choices={[
            { value: 'all', label: 'Everything' },
            { value: 'unknown', label: 'Still learning' },
            { value: 'known', label: 'Known' },
          ]}
          onChange={(known) => patch({ known: known as 'all' | KnownStatus })}
        />
        <ChipGroup
          label="CEFR level"
          value={filters.cefr}
          choices={[
            { value: 'all', label: 'Any level' },
            ...CEFR_LEVELS.map((value) => ({ value, label: value })),
          ]}
          onChange={(cefr) => patch({ cefr: cefr as CefrLevel | 'all' })}
        />
        <View style={{ gap: 8 }}>
          <Toggle
            label="Starred words only"
            checked={filters.importantOnly}
            onChange={(importantOnly) => patch({ importantOnly })}
          />
          <Toggle
            label="Multiple meanings only"
            checked={filters.multiMeaningOnly}
            onChange={(multiMeaningOnly) => patch({ multiMeaningOnly })}
          />
        </View>
      </View>
    </Sheet>
  )
}

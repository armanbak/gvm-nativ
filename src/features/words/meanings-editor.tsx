import { View, Pressable } from 'react-native'
import { Plus, Star, Trash } from 'phosphor-react-native'
import {
  PREPOSITION_CASES,
  type Example,
  type Meaning,
  type SimilarWord,
} from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { AppText } from '@/components/ui/text'
import { Button, IconButton } from '@/components/ui/button'
import { Input, Select, TextArea } from '@/components/ui/field'
import { Section } from '@/components/ui/layout'
import { newMeaning, type FieldErrors } from './editor-state'

const MAX_MEANINGS = 6
const MAX_EXAMPLES = 8
const MAX_SIMILAR = 3
const titleCase = (value: string) => value.charAt(0).toUpperCase() + value.slice(1)

function ExamplesEditor({
  meaningIndex,
  examples,
  errors,
  onChange,
}: {
  meaningIndex: number
  examples: Example[]
  errors: FieldErrors
  onChange: (examples: Example[]) => void
}) {
  const { theme } = useApp()
  const update = (index: number, patch: Partial<Example>) =>
    onChange(examples.map((example, i) => (i === index ? { ...example, ...patch } : example)))
  // The delete button aligns to the input box: label line-height + its 6px
  // gap (FieldShell). Derived from the theme so large text scales stay aligned.
  const labelOffset =
    Math.round(Math.round(12 * theme.font.textScale * theme.font.scale) * (theme.classic ? 1.5 : 1.55)) + 6
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <AppText size="xs" weight="700" muted style={{ letterSpacing: 0.7, textTransform: 'uppercase' }}>
          Examples
        </AppText>
        <Button
          title="Add example"
          variant="ghost"
          small
          icon={<Plus size={14} weight="bold" />}
          disabled={examples.length >= MAX_EXAMPLES}
          onPress={() => onChange([...examples, { german: '' }])}
        />
      </View>
      {examples.length <= 2 ? (
        <AppText size="xs" muted>
          At least 2 examples are required.
        </AppText>
      ) : null}
      {examples.map((example, index) => (
        <View key={index} style={{ flexDirection: 'row', gap: 4, alignItems: 'flex-start' }}>
          <View style={{ flex: 1 }}>
            <Input
              label={`German example ${index + 1}`}
              value={example.german}
              maxLength={300}
              error={errors[`meanings.${meaningIndex}.examples.${index}.german`]}
              onChangeText={(german) => update(index, { german })}
              style={{ marginBottom: 0 }}
            />
          </View>
          {examples.length > 2 ? (
            <IconButton
              icon={<Trash size={17} color={theme.colors.textMuted} />}
              accessibilityLabel={`Remove example ${index + 1}`}
              onPress={() => onChange(examples.filter((_, i) => i !== index))}
              style={{ marginTop: labelOffset }}
            />
          ) : null}
        </View>
      ))}
    </View>
  )
}

function SimilarWordsEditor({
  meaningIndex,
  similarWords,
  errors,
  onChange,
}: {
  meaningIndex: number
  similarWords: SimilarWord[]
  errors: FieldErrors
  onChange: (similarWords: SimilarWord[]) => void
}) {
  const { theme } = useApp()
  const update = (index: number, patch: Partial<SimilarWord>) =>
    onChange(
      similarWords.map((similar, i) => (i === index ? { ...similar, ...patch } : similar)),
    )
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <AppText size="xs" weight="700" muted style={{ letterSpacing: 0.7, textTransform: 'uppercase' }}>
          Don’t confuse with
        </AppText>
        <Button
          title="Add similar word"
          variant="ghost"
          small
          icon={<Plus size={14} weight="bold" />}
          disabled={similarWords.length >= MAX_SIMILAR}
          onPress={() => onChange([...similarWords, { word: '', differenceFa: '' }])}
        />
      </View>
      {similarWords.map((similar, index) => (
        <View
          key={index}
          style={{
            borderRadius: theme.radius.control,
            borderWidth: 1,
            borderColor: theme.colors.border,
            padding: 8,
            gap: 8,
          }}
        >
          <Input
            label={`Similar German word ${index + 1}`}
            value={similar.word}
            maxLength={60}
            error={errors[`meanings.${meaningIndex}.similarWords.${index}.word`]}
            onChangeText={(word) => update(index, { word })}
            style={{ marginBottom: 0 }}
          />
          <TextArea
            label="Difference in Persian"
            value={similar.differenceFa}
            maxLength={600}
            minHeight={60}
            error={errors[`meanings.${meaningIndex}.similarWords.${index}.differenceFa`]}
            onChangeText={(differenceFa) => update(index, { differenceFa })}
            textAlign="right"
            style={{ marginBottom: 0 }}
          />
          <Button
            title="Remove similar word"
            variant="ghost"
            small
            icon={<Trash size={15} color={theme.colors.dangerStrong} />}
            onPress={() => onChange(similarWords.filter((_, i) => i !== index))}
          />
        </View>
      ))}
    </View>
  )
}

export function MeaningsSection({
  meanings,
  errors,
  attempted,
  onChange,
}: {
  meanings: Meaning[]
  errors: FieldErrors
  attempted: boolean
  onChange: (meanings: Meaning[]) => void
}) {
  const { theme } = useApp()
  const shown = attempted ? errors : {}
  const update = (index: number, patch: Partial<Meaning>) =>
    onChange(meanings.map((meaning, i) => (i === index ? { ...meaning, ...patch } : meaning)))

  return (
    <Section title="Meanings and examples">
      <View style={{ gap: 12 }}>
        {meanings.map((meaning, index) => {
          const prefix = `meanings.${index}`
          const makeMain = () =>
            onChange(meanings.map((entry, i) => ({ ...entry, isMain: i === index })))
          return (
            <View
              key={index}
              style={{
                borderRadius: theme.radius.control,
                borderWidth: 1,
                borderColor: theme.colors.border,
                backgroundColor: theme.colors.surface2,
                padding: 10,
                gap: 8,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: meaning.isMain }}
                  onPress={makeMain}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 5,
                    paddingHorizontal: 10,
                    paddingVertical: 8,
                    borderRadius: 999,
                    backgroundColor: meaning.isMain
                      ? theme.colors.accentSoft
                      : theme.colors.surface,
                    borderWidth: 1,
                    borderColor: meaning.isMain ? 'transparent' : theme.colors.border,
                  }}
                >
                  <Star
                    size={13}
                    weight={meaning.isMain ? 'fill' : 'regular'}
                    color={meaning.isMain ? theme.colors.accentStrong : theme.colors.textMuted}
                  />
                  <AppText
                    size="sm"
                    weight="600"
                    color={meaning.isMain ? theme.colors.accentStrong : theme.colors.textMuted}
                  >
                    {meaning.isMain ? 'Main meaning' : 'Make main'}
                  </AppText>
                </Pressable>
                <AppText size="sm" muted style={{ marginLeft: 'auto' }}>
                  Meaning {index + 1}
                </AppText>
                {meanings.length > 1 ? (
                  <IconButton
                    icon={<Trash size={16} color={theme.colors.textMuted} />}
                    accessibilityLabel={`Remove meaning ${index + 1}`}
                    size={36}
                    onPress={() => {
                      const kept = meanings.filter((_, i) => i !== index)
                      const [first, ...rest] = kept
                      if (!first) return
                      const hasMain = kept.some((entry) => entry.isMain)
                      onChange(hasMain ? kept : [{ ...first, isMain: true }, ...rest])
                    }}
                  />
                ) : null}
              </View>

              <TextArea
                label="Persian meaning"
                value={meaning.persian}
                maxLength={300}
                minHeight={64}
                error={shown[`${prefix}.persian`]}
                onChangeText={(persian) => update(index, { persian })}
                textAlign="right"
                style={{ marginBottom: 0 }}
              />
              <TextArea
                label="German explanation"
                value={meaning.germanExplanation}
                maxLength={600}
                minHeight={64}
                error={shown[`${prefix}.germanExplanation`]}
                onChangeText={(germanExplanation) => update(index, { germanExplanation })}
                style={{ marginBottom: 0 }}
              />

              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <Input
                    label="Preposition (optional)"
                    value={meaning.preposition ?? ''}
                    maxLength={30}
                    error={shown[`${prefix}.preposition`]}
                    onChangeText={(preposition) =>
                      update(index, {
                        preposition: preposition || null,
                        prepositionCase: preposition ? meaning.prepositionCase : null,
                      })
                    }
                    style={{ marginBottom: 0 }}
                  />
                </View>
                {/* The case slot is always reserved so typing a preposition
                    does not shrink the field from full to half width. */}
                <View style={{ flex: 1 }}>
                  {meaning.preposition ? (
                    <Select
                      label="Case"
                      value={meaning.prepositionCase ?? ''}
                      options={[
                        { value: '', label: 'Choose a case' },
                        ...PREPOSITION_CASES.map((value) => ({
                          value,
                          label: titleCase(value),
                        })),
                      ]}
                      onChange={(value) =>
                        update(index, {
                          prepositionCase: (value || null) as
                            | (typeof PREPOSITION_CASES)[number]
                            | null,
                        })
                      }
                      style={{ marginBottom: 0 }}
                    />
                  ) : null}
                </View>
              </View>

              <ExamplesEditor
                meaningIndex={index}
                examples={meaning.examples}
                errors={shown}
                onChange={(examples) => update(index, { examples })}
              />
              <SimilarWordsEditor
                meaningIndex={index}
                similarWords={meaning.similarWords}
                errors={shown}
                onChange={(similarWords) => update(index, { similarWords })}
              />
            </View>
          )
        })}
        <Button
          title="Add meaning"
          variant="outline"
          full
          icon={<Plus size={17} weight="bold" color={theme.colors.text} />}
          disabled={meanings.length >= MAX_MEANINGS}
          onPress={() => onChange([...meanings, newMeaning(false)])}
        />
        {attempted && errors.meanings ? (
          <AppText size="sm" color={theme.colors.dangerStrong}>
            {errors.meanings}
          </AppText>
        ) : null}
      </View>
    </Section>
  )
}

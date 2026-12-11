import { View } from 'react-native'
import { ARTICLES, AUXILIARIES, PREPOSITION_CASES, REGISTERS, type Word } from '@wortschatz/shared'
import { Input, Select, TextArea, Toggle } from '@/components/ui/field'
import { Section } from '@/components/ui/layout'
import type { FieldErrors } from './editor-state'

const titleCase = (value: string) => value.charAt(0).toUpperCase() + value.slice(1)
const options = (values: readonly string[], label = titleCase) =>
  values.map((value) => ({ value, label: label(value) }))

export function DetailsSection({
  word,
  errors,
  attempted,
  onChange,
}: {
  word: Word
  errors: FieldErrors
  attempted: boolean
  onChange: (details: Word['details']) => void
}) {
  const shown = attempted ? errors : {}
  return (
    <Section title="Grammar">
      <View style={{ gap: 12 }}>
        {word.type === 'noun' ? (
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Select
                label="Article"
                value={word.details.article}
                options={options(ARTICLES, (value) => value)}
                onChange={(article) =>
                  onChange({
                    ...word.details,
                    article: article as (typeof ARTICLES)[number],
                  })
                }
                style={{ marginBottom: 0 }}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Input
                label="Plural"
                value={word.details.plural}
                maxLength={80}
                error={shown['details.plural']}
                onChangeText={(plural) => onChange({ ...word.details, plural })}
                style={{ marginBottom: 0 }}
              />
            </View>
          </View>
        ) : null}

        {word.type === 'verb' ? (
          <>
            <Input
              label="Infinitive"
              value={word.details.mainVerb}
              maxLength={80}
              error={shown['details.mainVerb']}
              onChangeText={(mainVerb) => onChange({ ...word.details, mainVerb })}
              style={{ marginBottom: 0 }}
            />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Input
                  label="Präteritum"
                  value={word.details.praeteritum}
                  maxLength={80}
                  error={shown['details.praeteritum']}
                  onChangeText={(praeteritum) => onChange({ ...word.details, praeteritum })}
                  style={{ marginBottom: 0 }}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Input
                  label="Partizip II"
                  value={word.details.partizipPerfekt}
                  maxLength={80}
                  error={shown['details.partizipPerfekt']}
                  onChangeText={(partizipPerfekt) =>
                    onChange({ ...word.details, partizipPerfekt })
                  }
                  style={{ marginBottom: 0 }}
                />
              </View>
            </View>
            <Select
              label="Auxiliary"
              value={word.details.auxiliary}
              options={options(AUXILIARIES)}
              onChange={(auxiliary) =>
                onChange({
                  ...word.details,
                  auxiliary: auxiliary as (typeof AUXILIARIES)[number],
                })
              }
              style={{ marginBottom: 0 }}
            />
            <Toggle
              label="Separable prefix"
              checked={word.details.isSeparable}
              onChange={(isSeparable) => onChange({ ...word.details, isSeparable })}
            />
            <Toggle
              label="Reflexive verb"
              checked={word.details.isReflexive}
              onChange={(isReflexive) =>
                onChange({ ...word.details, isReflexive, reflexiveCase: null })
              }
            />
            {word.details.isReflexive ? (
              <Select
                label="Reflexive case"
                value={word.details.reflexiveCase ?? ''}
                options={[{ value: '', label: 'Not set' }, ...options(PREPOSITION_CASES)]}
                onChange={(value) =>
                  onChange({
                    ...word.details,
                    reflexiveCase: (value || null) as
                      | (typeof PREPOSITION_CASES)[number]
                      | null,
                  })
                }
                style={{ marginBottom: 0 }}
              />
            ) : null}
          </>
        ) : null}

        {word.type === 'adjective' ? (
          <>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Input
                  label="Comparative"
                  value={word.details.comparative ?? ''}
                  maxLength={80}
                  error={shown['details.comparative']}
                  onChangeText={(comparative) =>
                    onChange({ ...word.details, comparative: comparative || null })
                  }
                  style={{ marginBottom: 0 }}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Input
                  label="Superlative"
                  value={word.details.superlative ?? ''}
                  maxLength={80}
                  error={shown['details.superlative']}
                  onChangeText={(superlative) =>
                    onChange({ ...word.details, superlative: superlative || null })
                  }
                  style={{ marginBottom: 0 }}
                />
              </View>
            </View>
            <Input
              label="Opposite"
              value={word.details.opposite ?? ''}
              maxLength={80}
              error={shown['details.opposite']}
              onChangeText={(opposite) => onChange({ ...word.details, opposite: opposite || null })}
              style={{ marginBottom: 0 }}
            />
          </>
        ) : null}

        {word.type === 'phrase' || word.type === 'adverb' || word.type === 'other' ? (
          <>
            <Select
              label="Register"
              value={word.details.register}
              options={options(REGISTERS)}
              onChange={(register) =>
                onChange({
                  ...word.details,
                  register: register as (typeof REGISTERS)[number],
                })
              }
              style={{ marginBottom: 0 }}
            />
            <TextArea
              label="Usage note"
              value={word.details.usageNote ?? ''}
              maxLength={300}
              minHeight={70}
              error={shown['details.usageNote']}
              onChangeText={(usageNote) =>
                onChange({ ...word.details, usageNote: usageNote || null })
              }
              style={{ marginBottom: 0 }}
            />
          </>
        ) : null}
      </View>
    </Section>
  )
}

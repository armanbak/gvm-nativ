import type {
  ExampleLength,
  LemmaForm,
  PromptVersion,
  ThinkingLevel,
} from '@wortschatz/shared'
import { GEMINI_MODELS, modelLabel } from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { Section } from '@/components/ui/layout'
import { AppText } from '@/components/ui/text'
import { OptionRow, ToggleRow, SectionHint } from './controls'

const MODEL_OPTIONS = GEMINI_MODELS.map((model) => ({
  value: model.id,
  label: model.label,
}))

/** AI defaults: prompt shape, model, temperature and word-form rules. */
export function AiSection() {
  const { settings, updateSettings } = useApp()

  return (
    <Section title="AI" actions={null}>
      <OptionRow
        label="Prompt version"
        help="Detailed asks for richer entries; classic keeps the older, shorter prompt."
        options={[
          { value: 'detailed', label: 'Detailed' },
          { value: 'classic', label: 'Classic' },
        ]}
        value={settings.promptVersion}
        onChange={(value) => updateSettings({ promptVersion: value as PromptVersion })}
      />

      <OptionRow
        label="Default model"
        options={MODEL_OPTIONS}
        value={settings.defaultModel}
        onChange={(value) => updateSettings({ defaultModel: value })}
        wrap={false}
      />
      <SectionHint text={`Currently ${modelLabel(settings.defaultModel)}.`} />

      <OptionRow
        label="Words per AI request"
        options={[
          { value: '3', label: '3 words (safest)' },
          { value: '5', label: '5 words' },
        ]}
        value={String(settings.aiBatchSize)}
        onChange={(value) => updateSettings({ aiBatchSize: Number(value) })}
      />

      {settings.promptVersion === 'detailed' ? (
        <>
          <OptionRow
            label="Examples per meaning"
            options={[2, 3, 4].map((value) => ({ value: String(value), label: `${value} examples` }))}
            value={String(settings.examplesPerMeaning)}
            onChange={(value) =>
              updateSettings({ examplesPerMeaning: Number(value) as 2 | 3 | 4 })
            }
          />
          <OptionRow
            label="Example length"
            options={[
              { value: 'short', label: 'Short' },
              { value: 'medium', label: 'Medium' },
              { value: 'long', label: 'Long' },
            ]}
            value={settings.exampleLength}
            onChange={(value) => updateSettings({ exampleLength: value as ExampleLength })}
          />
          <SectionHint text="Short is about 8–12 words, medium 10–20, long 15–30." />
          <OptionRow
            label="Explanation length"
            options={[1, 2, 3].map((value) => ({
              value: String(value),
              label: `${value} sentence${value === 1 ? '' : 's'}`,
            }))}
            value={String(settings.explanationSentences)}
            onChange={(value) =>
              updateSettings({ explanationSentences: Number(value) as 1 | 2 | 3 })
            }
          />
        </>
      ) : null}

      <OptionRow
        label="AI temperature"
        options={[0, 0.1, 0.2, 0.3, 0.5, 0.7, 1].map((value) => ({
          value: String(value),
          label:
            value === 0
              ? '0 exact'
              : value === 0.2
                ? '0.2 precise'
                : value === 0.5
                  ? '0.5 balanced'
                  : value === 1
                    ? '1 creative'
                    : String(value),
        }))}
        value={String(settings.temperature)}
        onChange={(value) => updateSettings({ temperature: Number(value) })}
      />

      <OptionRow
        label="AI thinking"
        options={[
          { value: 'low', label: 'Low' },
          { value: 'medium', label: 'Medium' },
          { value: 'high', label: 'High' },
        ]}
        value={settings.thinkingLevel}
        onChange={(value) => updateSettings({ thinkingLevel: value as ThinkingLevel })}
      />

      <ToggleRow
        label="Ask Gemini to proofread what I write"
        checked={settings.askForProofread}
        onChange={(askForProofread) => updateSettings({ askForProofread })}
      />

      <OptionRow
        label="Word form from AI"
        options={[
          { value: 'input', label: 'As typed' },
          { value: 'infinitive', label: 'Verbs as infinitive' },
          { value: 'base', label: 'Base form' },
        ]}
        value={settings.lemmaForm}
        onChange={(value) => updateSettings({ lemmaForm: value as LemmaForm })}
      />

      <ToggleRow
        label="Accept empty fields from AI"
        description="Keeps an entry when an optional field (for example an adjective superlative) is missing."
        checked={settings.flexibleFields}
        onChange={(flexibleFields) => updateSettings({ flexibleFields })}
      />

      <AppText size="xs" muted style={{ marginTop: 8 }}>
        AI traffic goes through your linked Wortschatz server. The device never holds a Gemini key.
      </AppText>
    </Section>
  )
}

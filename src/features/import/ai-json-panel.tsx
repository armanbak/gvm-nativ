import { useState } from 'react'
import { View } from 'react-native'
import * as Clipboard from 'expo-clipboard'
import { Check, ClipboardText } from 'phosphor-react-native'
import {
  fullPrompt,
  parseImportInput,
  type ExampleLength,
  type ImportInput,
  type LemmaForm,
  type ParseIssue,
  type PromptVersion,
} from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { AppText } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { TextArea } from '@/components/ui/field'
import { Sheet } from '@/components/ui/overlay'
import { ImportReview } from './import-review'
import { TargetSectionSelect, useTargetSection } from './target-section-select'

/** The words slot every model understands; the reader swaps in their own list. */
const PROMPT_PLACEHOLDER = '{{PASTE YOUR WORDS HERE}}'

export function aiPromptText(
  lemmaForm: LemmaForm,
  flexibleFields: boolean,
  promptVersion: PromptVersion = 'detailed',
  lengths: {
    examplesPerMeaning?: number
    exampleLength?: ExampleLength
    explanationSentences?: number
  } = {},
): string {
  return fullPrompt('generate', {
    words: [PROMPT_PLACEHOLDER],
    lemmaForm,
    flexibleFields,
    promptVersion,
    ...lengths,
  })
}

export function CopyPromptButton() {
  const { settings, theme } = useApp()
  const [copied, setCopied] = useState(false)
  const [preview, setPreview] = useState(false)
  const promptText = aiPromptText(settings.lemmaForm, settings.flexibleFields, settings.promptVersion, {
    examplesPerMeaning: settings.examplesPerMeaning,
    exampleLength: settings.exampleLength,
    explanationSentences: settings.explanationSentences,
  })

  async function copy(): Promise<void> {
    await Clipboard.setStringAsync(promptText)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Button
          title={copied ? 'Copied' : 'Copy AI prompt'}
          variant="outline"
          small
          icon={
            copied ? (
              <Check size={16} color={theme.colors.text} weight="bold" />
            ) : (
              <ClipboardText size={16} color={theme.colors.text} weight="bold" />
            )
          }
          onPress={() => void copy()}
        />
        <Button title="Preview prompt" variant="ghost" small onPress={() => setPreview(true)} />
      </View>
      <Sheet
        visible={preview}
        onClose={() => setPreview(false)}
        title="AI prompt"
        description="Paste this into any model, replace the placeholder with your words."
        height={88}
        footer={
          <Button
            title="Copy prompt"
            variant="primary"
            full
            icon={<ClipboardText size={16} color={theme.colors.onAccent} />}
            onPress={() => void copy()}
          />
        }
      >
        <AppText size="sm" style={{ lineHeight: 20 }}>
          {promptText}
        </AppText>
      </Sheet>
    </>
  )
}

/** Every reason the paste failed, most specific first. */
export function ErrorList({ issues }: { issues: ParseIssue[] }) {
  const { theme } = useApp()
  if (issues.length === 0) return null
  return (
    <View
      accessibilityRole="alert"
      accessibilityLabel="Problems found in the paste"
      style={{
        borderRadius: theme.radius.control,
        borderWidth: 1,
        borderColor: theme.colors.danger,
        backgroundColor: theme.colors.dangerSoft,
        padding: 10,
        gap: 3,
      }}
    >
      {issues.map((issue, index) => (
        <AppText key={index} size="sm">
          {issue.word !== undefined ? `Word ${issue.word}: ` : ''}
          {issue.line !== undefined ? `Line ${issue.line}: ` : ''}
          {issue.path}: {issue.message}
        </AppText>
      ))}
    </View>
  )
}

/**
 * Paste whatever JSON a model produced. Both export shapes and the bare
 * `{"words": [...]}` answer are accepted, code fences and all.
 */
export function AiJsonPanel() {
  const { settings, theme } = useApp()
  const [text, setText] = useState('')
  const [input, setInput] = useState<ImportInput | null>(null)
  const [issues, setIssues] = useState<ParseIssue[]>([])
  const { targetSectionId, setTargetSectionId, target, categories, sections } = useTargetSection()
  const [runId, setRunId] = useState(0)

  function preview(): void {
    const result = parseImportInput(text, { flexible: settings.flexibleFields })
    setIssues(result.issues)
    setInput(result.ok ? (result.data ?? null) : null)
    if (result.ok && result.data) setRunId((id) => id + 1)
  }

  function reset(): void {
    setText('')
    setInput(null)
    setIssues([])
  }

  const skippedWords = new Set(
    issues.map((issue) => issue.word).filter((word) => word !== undefined),
  ).size

  return (
    <View style={{ gap: 12 }}>
      <TextArea
        label="Paste the AI answer"
        value={text}
        minHeight={150}
        placeholder={'{"words": [...]}'}
        onChangeText={setText}
      />
      <Button
        title="Check it"
        variant="outline"
        full
        disabled={text.trim().length === 0}
        onPress={preview}
      />
      <AppText size="sm" muted>
        Long lists break most models — about 5 words per paste works best, and words with problems
        are skipped instead of rejecting everything.
      </AppText>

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
        <AppText size="xs" weight="700" muted style={{ letterSpacing: 0.6, textTransform: 'uppercase' }}>
          No model yet?
        </AppText>
        <CopyPromptButton />
      </View>

      <ErrorList issues={issues} />

      <TargetSectionSelect
        value={targetSectionId}
        onChange={setTargetSectionId}
        categories={categories}
        sections={sections}
      />

      {input ? (
        <View style={{ gap: 8 }}>
          <AppText size="xs" weight="700" muted style={{ letterSpacing: 0.6, textTransform: 'uppercase' }}>
            {input.entries.length} {input.entries.length === 1 ? 'word' : 'words'} recognised
            {skippedWords > 0 ? ` · ${skippedWords} skipped below` : ''}.
          </AppText>
          <ImportReview
            key={runId}
            input={input}
            target={target}
            onImported={() => setText('')}
            onReset={reset}
          />
        </View>
      ) : null}
    </View>
  )
}

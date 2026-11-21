import { useState } from 'react'
import { View } from 'react-native'
import * as DocumentPicker from 'expo-document-picker'
import { File } from 'expo-file-system'
import { FileArrowUp, WarningCircle } from 'phosphor-react-native'
import {
  type ExportWrapper,
  type ImportInput,
  type ImportMode,
  type ParseIssue,
} from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { AppText } from '@/components/ui/text'
import { Section as Card } from '@/components/ui/layout'
import { Button } from '@/components/ui/button'
import { Input, SegmentedControl, TextArea } from '@/components/ui/field'
import { Dialog } from '@/components/ui/overlay'
import { describeApiError } from '@/lib/api'
import { restoreImport, restoreInput } from '@/lib/import'
import { ImportReview } from './import-review'
import { ErrorList } from './ai-json-panel'
import {
  parseBackupFile,
  type BackupSummary,
} from './backup-file'

function unit(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`
}

/**
 * Restore a backup: merge it word by word, or wipe the library and replay the
 * file exactly. Replacing is guarded by typing REPLACE, as on the web.
 */
export function BackupPanel() {
  const { profile, theme } = useApp()
  const userId = profile?.id
  const [text, setText] = useState('')
  const [fileName, setFileName] = useState<string | null>(null)
  const [mode, setMode] = useState<ImportMode>('merge')
  const [issues, setIssues] = useState<ParseIssue[]>([])
  const [input, setInput] = useState<ImportInput | null>(null)
  const [summary, setSummary] = useState<BackupSummary | null>(null)
  const [wrapper, setWrapper] = useState<ExportWrapper | null>(null)
  const [reviewing, setReviewing] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<string | null>(null)
  const [replaceError, setReplaceError] = useState<string | null>(null)

  function clear(): void {
    setInput(null)
    setSummary(null)
    setReviewing(false)
    setWrapper(null)
  }

  function reset(): void {
    setText('')
    setFileName(null)
    setIssues([])
    setDone(null)
    setReplaceError(null)
    clear()
  }

  function apply(content: string, name: string | null): void {
    setText(content)
    setFileName(name)
    setDone(null)
    setReplaceError(null)
    setReviewing(false)
    const parsed = parseBackupFile(content)
    if (!parsed.ok) {
      clear()
      setIssues(parsed.issues)
      return
    }
    setIssues([])
    setWrapper(parsed.value.wrapper)
    setInput(parsed.value.input)
    setSummary(parsed.value.summary)
  }

  async function pickFile(): Promise<void> {
    setReplaceError(null)
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['application/json', 'text/plain'],
        copyToCacheDirectory: true,
        multiple: false,
      })
      if (result.canceled) return
      const asset = result.assets?.[0]
      if (!asset) return
      const content = await new File(asset.uri).text()
      apply(content, asset.name ?? null)
    } catch (cause) {
      setReplaceError(describeApiError(cause, 'That file could not be read.'))
    }
  }

  async function replaceEverything(): Promise<void> {
    if (!userId) return
    setReplaceError(null)
    setBusy(true)
    try {
      const result = wrapper
        ? await restoreImport(userId, wrapper)
        : input
          ? await restoreInput(userId, input)
          : null
      if (!result) {
        setReplaceError('There is nothing to restore.')
        return
      }
      setConfirming(false)
      setTyped('')
      reset()
      setDone(
        `Replaced your library with ${unit(result.added, 'word', 'words')}, ` +
          `${unit(result.categories, 'category', 'categories')} and ` +
          `${unit(result.sections, 'section', 'sections')}.`,
      )
    } catch (cause) {
      setReplaceError(describeApiError(cause, 'That backup could not be restored.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <View style={{ gap: 12 }}>
      <Card style={{ gap: 8 }}>
        <Button
          title="Choose a backup file"
          variant="outline"
          full
          icon={<FileArrowUp size={18} weight="bold" />}
          onPress={() => void pickFile()}
        />
        <AppText size="sm" muted center>
          or paste it below
        </AppText>
        {fileName ? (
          <AppText size="sm" weight="600" center>
            {fileName}
          </AppText>
        ) : null}
      </Card>

      <TextArea
        label="Paste the backup"
        value={text}
        minHeight={130}
        placeholder={'{"format":"wortschatz-export", …}'}
        onChangeText={(value) => apply(value, null)}
      />

      <View style={{ gap: 6 }}>
        <AppText size="sm" weight="600">
          How to apply it
        </AppText>
        <SegmentedControl
          options={[
            { value: 'merge', label: 'Merge' },
            { value: 'replace', label: 'Replace' },
          ]}
          value={mode}
          onChange={(value) => setMode(value as ImportMode)}
          label="How to apply the backup"
        />
        <AppText size="sm" muted>
          {mode === 'merge'
            ? 'Keeps everything you have. The file is shown next to your library so you can decide word by word.'
            : 'Deletes every word, section and category first, then restores the file exactly.'}
        </AppText>
      </View>

      <ErrorList issues={issues} />

      {summary && !reviewing ? (
        <Card style={{ gap: 8 }}>
          <AppText size="base" weight="700">
            {unit(summary.words, 'word', 'words')} ·{' '}
            {unit(summary.categories, 'category', 'categories')} ·{' '}
            {unit(summary.sections, 'section', 'sections')}
          </AppText>
          <AppText size="sm" muted>
            {fileName ? `${fileName} · ` : ''}
            Exported {summary.date ?? 'at an unknown time'}
          </AppText>

          {replaceError ? (
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 6 }}>
              <WarningCircle size={16} color={theme.colors.danger} style={{ marginTop: 2 }} />
              <AppText size="sm" color={theme.colors.danger} style={{ flex: 1 }}>
                {replaceError}
              </AppText>
            </View>
          ) : null}

          {mode === 'merge' ? (
            <Button
              title={`Review ${unit(summary.words, 'word', 'words')} to merge`}
              variant="primary"
              full
              onPress={() => setReviewing(true)}
            />
          ) : (
            <Button
              title="Replace everything"
              variant="danger"
              full
              disabled={busy}
              icon={<FileArrowUp size={18} weight="bold" />}
              onPress={() => {
                setTyped('')
                setConfirming(true)
              }}
            />
          )}
        </Card>
      ) : null}

      {reviewing && input ? (
        <View style={{ gap: 10 }}>
          <Button
            title="Back to the file"
            variant="ghost"
            full
            onPress={() => setReviewing(false)}
          />
          <ImportReview
            input={input}
            onImported={() => reset()}
            onReset={() => reset()}
          />
        </View>
      ) : null}

      {done ? (
        <AppText size="base" color={theme.colors.success}>
          {done}
        </AppText>
      ) : null}

      <Dialog
        visible={confirming}
        onClose={() => setConfirming(false)}
        title="Replace your whole library?"
        description="Everything you have now is deleted first, then this file is restored exactly. This cannot be undone."
        footer={
          <>
            <Input
              label="Type REPLACE to confirm"
              value={typed}
              autoCapitalize="characters"
              onChangeText={setTyped}
            />
            <Button
              title={busy ? 'Working…' : 'Replace everything'}
              variant="danger"
              full
              loading={busy}
              disabled={typed.trim() !== 'REPLACE'}
              onPress={() => void replaceEverything()}
            />
            <Button
              title="Cancel"
              variant="outline"
              full
              disabled={busy}
              onPress={() => setConfirming(false)}
            />
          </>
        }
      >
        <View style={{ height: 4 }} />
      </Dialog>
    </View>
  )
}

import { useState } from 'react'
import { View } from 'react-native'
import * as Sharing from 'expo-sharing'
import { File, Paths } from 'expo-file-system'
import { DownloadSimple, FileCsv } from 'phosphor-react-native'
import { exportFileName, wrapperToCsv } from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { AppText } from '@/components/ui/text'
import { Section as Card } from '@/components/ui/layout'
import { Button } from '@/components/ui/button'
import { describeApiError } from '@/lib/api'
import { buildLibraryExport } from '@/lib/import'

type ExportFormat = 'backup' | 'words'

/** Write the current library to the cache and hand it to the share sheet. */
export function ExportPanel() {
  const { profile, theme } = useApp()
  const [busy, setBusy] = useState<ExportFormat | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)

  async function run(format: ExportFormat): Promise<void> {
    if (!profile) return
    setBusy(format)
    setError(null)
    setDone(null)
    try {
      const wrapper = await buildLibraryExport(profile.id)
      const name = exportFileName(format)
      const content =
        format === 'backup'
          ? `${JSON.stringify(wrapper, null, 2)}\n`
          : wrapperToCsv(wrapper)
      const file = new File(Paths.cache, name)
      if (file.exists) file.delete()
      file.create({ overwrite: true })
      await file.write(content)

      if (!(await Sharing.isAvailableAsync())) {
        setError('Sharing is not available on this device, so the file could not be handed off.')
        return
      }
      await Sharing.shareAsync(file.uri, {
        mimeType:
          format === 'backup'
            ? 'application/json;charset=utf-8'
            : 'text/csv;charset=utf-8',
        dialogTitle: format === 'backup' ? 'Save your Wortschatz backup' : 'Save your words',
        UTI: format === 'backup' ? 'public.json' : 'public.comma-separated-values-text',
      })
      setDone(format === 'backup' ? 'Backup saved.' : 'CSV saved.')
    } catch (cause) {
      setError(describeApiError(cause, 'The export could not be created.'))
    } finally {
      setBusy(null)
    }
  }

  return (
    <Card style={{ gap: 10 }}>
      <AppText size="xs" weight="700" muted style={{ letterSpacing: 0.6, textTransform: 'uppercase' }}>
        Export
      </AppText>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Button
          title={busy === 'backup' ? 'Preparing…' : 'Backup file (JSON)'}
          variant="outline"
          loading={busy === 'backup'}
          disabled={busy !== null}
          icon={<DownloadSimple size={18} weight="bold" />}
          onPress={() => void run('backup')}
        />
        <Button
          title={busy === 'words' ? 'Preparing…' : 'Words (CSV)'}
          variant="outline"
          loading={busy === 'words'}
          disabled={busy !== null}
          icon={<FileCsv size={18} weight="bold" />}
          onPress={() => void run('words')}
        />
      </View>
      {error ? (
        <AppText size="sm" color={theme.colors.danger}>
          {error}
        </AppText>
      ) : null}
      {done ? (
        <AppText size="sm" color={theme.colors.success}>
          {done}
        </AppText>
      ) : null}
    </Card>
  )
}

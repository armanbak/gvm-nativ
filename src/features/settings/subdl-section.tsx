import { useEffect, useState } from 'react'
import { Linking, View } from 'react-native'
import { ArrowSquareOut } from 'phosphor-react-native'
import { useApp } from '@/state/app-provider'
import { Section } from '@/components/ui/layout'
import { AppText } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/field'
import {
  clearSubdlApiKey,
  hasBuiltInSubdlApiKey,
  readStoredSubdlApiKey,
  saveSubdlApiKey,
} from '@/features/watch/subdl'

const SUBDL_API_PAGE = 'https://subdl.com/panel/api'

/**
 * SubDL API key for “Find German subtitles on SubDL” on local videos.
 * The saved key stays on this device and takes precedence over any key built
 * into the app; clearing it falls back to the built-in one, if there is one.
 */
export function SubdlSection() {
  const { theme } = useApp()
  const [storedKey, setStoredKey] = useState('')
  const [draft, setDraft] = useState('')
  const [loaded, setLoaded] = useState(false)
  const [busy, setBusy] = useState<'save' | 'clear' | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const builtIn = hasBuiltInSubdlApiKey()

  useEffect(() => {
    let cancelled = false
    void readStoredSubdlApiKey()
      .then((key) => {
        if (cancelled) return
        setStoredKey(key)
        setDraft(key)
        setLoaded(true)
      })
      .catch(() => {
        if (!cancelled) setLoaded(true)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const trimmed = draft.trim()
  const canSave = loaded && busy === null && trimmed.length > 0 && trimmed !== storedKey

  async function saveKey(): Promise<void> {
    if (!canSave) return
    setBusy('save')
    setNotice(null)
    setError(null)
    try {
      await saveSubdlApiKey(trimmed)
      setStoredKey(trimmed)
      setNotice('SubDL key saved on this device.')
    } catch {
      setError('That key could not be saved on this phone.')
    } finally {
      setBusy(null)
    }
  }

  async function clearKey(): Promise<void> {
    if (busy !== null || !storedKey) return
    setBusy('clear')
    setNotice(null)
    setError(null)
    try {
      await clearSubdlApiKey()
      setStoredKey('')
      setDraft('')
      setNotice(
        builtIn
          ? 'Saved key removed — the key built into this app is used now.'
          : 'Saved key removed. German subtitle search is off until a key is added.',
      )
    } catch {
      setError('That key could not be removed.')
    } finally {
      setBusy(null)
    }
  }

  const status = !loaded
    ? 'Checking for a saved key…'
    : storedKey
      ? 'A key is saved on this device and used for German subtitle search.'
      : builtIn
        ? 'Using the key built into this app. Saving one here replaces it.'
        : 'No key saved — German subtitle search on local videos is off.'

  return (
    <Section title="SubDL subtitles">
      <AppText size="sm" muted style={{ marginBottom: 12 }}>
        {status}
      </AppText>
      <Input
        label="SubDL API key"
        value={draft}
        maxLength={200}
        placeholder="Paste your free SubDL API key"
        autoCapitalize="none"
        autoCorrect={false}
        secureTextEntry
        onChangeText={(value) => {
          setDraft(value)
          setNotice(null)
          setError(null)
        }}
      />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
        <Button
          title="Save key"
          variant="primary"
          small
          disabled={!canSave}
          loading={busy === 'save'}
          onPress={() => void saveKey()}
        />
        <Button
          title="Clear saved key"
          variant="outline"
          small
          disabled={!storedKey || busy !== null}
          loading={busy === 'clear'}
          onPress={() => void clearKey()}
        />
        <Button
          title="Get a free key"
          variant="ghost"
          small
          icon={<ArrowSquareOut size={15} color={theme.colors.textMuted} />}
          onPress={() => void Linking.openURL(SUBDL_API_PAGE).catch(() => undefined)}
        />
      </View>
      {notice ? (
        <AppText size="sm" color={theme.colors.success} style={{ marginBottom: 12 }}>
          {notice}
        </AppText>
      ) : null}
      {error ? (
        <AppText size="sm" color={theme.colors.danger} style={{ marginBottom: 12 }}>
          {error}
        </AppText>
      ) : null}
      <AppText size="xs" muted style={{ marginBottom: 12 }}>
        Used only for “Find German subtitles on SubDL” on local videos — German tracks only,
        with hearing-impaired subtitles offered first. The key stays on this device.
      </AppText>
    </Section>
  )
}

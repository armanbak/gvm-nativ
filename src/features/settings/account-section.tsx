import { useState } from 'react'
import { router } from 'expo-router'
import { View } from 'react-native'
import {
  ArrowsLeftRight,
  SignOut,
  Trash,
  UserCircle,
  WarningCircle,
} from 'phosphor-react-native'
import { useApp } from '@/state/app-provider'
import { Section } from '@/components/ui/layout'
import { AppText } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/field'
import { Dialog } from '@/components/ui/overlay'
import { ExportPanel } from '@/features/import/export-panel'
import { ServerLinkSection } from './server-link'

/**
 * Local-first account tab. Profiles live on the device; signing out only closes
 * the locally remembered profile, and deleting wipes its rows for good.
 */
export function AccountSection() {
  const {
    profile,
    profiles,
    theme,
    updateProfileName,
    signIn,
    signOut,
    deleteProfile,
  } = useApp()

  const [nameDraft, setNameDraft] = useState<{ id: string; value: string } | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [confirmSignOut, setConfirmSignOut] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [typed, setTyped] = useState('')

  if (!profile) return null

  const name = nameDraft?.id === profile.id ? nameDraft.value : profile.name
  const trimmed = name.trim()
  const canRename =
    trimmed.length >= 2 && trimmed.length <= 30 && trimmed !== profile.name && busy === null
  const canDelete = typed.trim() === profile.name

  async function saveName(): Promise<void> {
    if (!canRename) return
    setBusy('rename')
    setError(null)
    setNotice(null)
    try {
      await updateProfileName(trimmed)
      setNameDraft(null)
      setNotice('Name updated.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The name could not be saved.')
    } finally {
      setBusy(null)
    }
  }

  async function switchTo(id: string): Promise<void> {
    if (id === profile?.id) return
    setBusy(id)
    setError(null)
    setNotice(null)
    try {
      await signIn(id)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'That profile could not be opened.')
    } finally {
      setBusy(null)
    }
  }

  async function remove(): Promise<void> {
    setConfirmDelete(false)
    setBusy('delete')
    setError(null)
    try {
      await deleteProfile(profile!.id)
      setTyped('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The profile could not be deleted.')
      setBusy(null)
    }
  }

  const others = profiles.filter((entry) => entry.id !== profile.id)
  const linkedUrl = profile.serverUrl?.replace(/\/+$/, '') ?? null

  return (
    <>
      <Section title="This profile" actions={null}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 14 }}>
          <View
            style={{
              width: 42,
              height: 42,
              borderRadius: 21,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: theme.colors.accentSoft,
            }}
          >
            <UserCircle size={24} color={theme.colors.accentStrong} weight="fill" />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <AppText size="md" weight="600" numberOfLines={1}>
              {profile.name}
            </AppText>
            <AppText size="sm" muted numberOfLines={1}>
              {linkedUrl ? `Linked to ${linkedUrl}` : 'Local profile · stored on this device'}
            </AppText>
          </View>
        </View>

        <Input
          label="Profile name"
          value={name}
          maxLength={30}
          onChangeText={(value) => {
            setNameDraft({ id: profile.id, value })
            setNotice(null)
            setError(null)
          }}
          onSubmitEditing={() => void saveName()}
          returnKeyType="done"
          placeholder={profile.name}
          style={{ marginBottom: 8 }}
        />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 14 }}>
          <Button
            title="Save name"
            variant="outline"
            small
            disabled={!canRename}
            loading={busy === 'rename'}
            onPress={() => void saveName()}
          />
          {notice ? (
            <AppText size="sm" color={theme.colors.success}>
              {notice}
            </AppText>
          ) : null}
        </View>
        {error ? (
          <AppText size="sm" color={theme.colors.danger} style={{ marginBottom: 10 }}>
            {error}
          </AppText>
        ) : null}

        <Button
          title="Sign out"
          variant="outline"
          full
          icon={<SignOut size={18} weight="bold" color={theme.colors.text} />}
          onPress={() => setConfirmSignOut(true)}
        />
        <AppText size="xs" muted style={{ marginTop: 6 }}>
          Your words stay on this profile. You can open it again from the start screen.
        </AppText>
      </Section>

      {others.length > 0 ? (
        <Section title="Switch profile" actions={null}>
          <View style={{ gap: 6 }}>
            {others.map((entry) => (
              <View
                key={entry.id}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 10,
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                  borderRadius: theme.radius.control,
                  backgroundColor: theme.colors.surface2,
                  paddingHorizontal: 12,
                  paddingVertical: 9,
                }}
              >
                <UserCircle size={20} color={theme.colors.textMuted} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <AppText size="sm" weight="600" numberOfLines={1}>
                    {entry.name}
                  </AppText>
                  <AppText size="xs" muted numberOfLines={1}>
                    {entry.serverUrl ? 'Linked profile' : 'Local profile'}
                  </AppText>
                </View>
                <Button
                  title="Switch"
                  variant="ghost"
                  small
                  icon={<ArrowsLeftRight size={15} color={theme.colors.textMuted} />}
                  loading={busy === entry.id}
                  disabled={busy !== null}
                  onPress={() => void switchTo(entry.id)}
                />
              </View>
            ))}
          </View>
        </Section>
      ) : null}

      <Section title="Your data" actions={null}>
        <ExportPanel />
        <View style={{ height: 10 }} />
        <View style={{ gap: 8 }}>
          <Button
            title="Restore a backup"
            variant="outline"
            full
            icon={<WarningCircle size={18} color={theme.colors.text} />}
            onPress={() => router.push({ pathname: '/import', params: { tab: 'backup' } })}
          />
          <Button
            title="Import words"
            variant="outline"
            full
            onPress={() => router.push('/import')}
          />
          <Button
            title="Manage categories and sections"
            variant="outline"
            full
            onPress={() => router.push('/categories')}
          />
        </View>
      </Section>

      <ServerLinkSection />

      <Section title="Danger zone" actions={null}>
        <View
          style={{
            borderRadius: theme.radius.control,
            borderWidth: 1,
            borderColor: theme.colors.danger,
            backgroundColor: theme.colors.surface2,
            padding: 12,
          }}
        >
          <AppText size="md" weight="600" color={theme.colors.dangerStrong}>
            Delete this profile
          </AppText>
          <AppText size="sm" muted style={{ marginTop: 4 }}>
            Deleting wipes every local word, meaning, example, category and saved text for{' '}
            {profile.name}. This cannot be undone.
          </AppText>
          <View style={{ marginTop: 10 }}>
            <Input
              label="Type the profile name to confirm"
              value={typed}
              maxLength={30}
              placeholder={profile.name}
              autoCapitalize="none"
              autoCorrect={false}
              onChangeText={setTyped}
              style={{ marginBottom: 0 }}
            />
          </View>
          <View style={{ marginTop: 10 }}>
            <Button
              title="Delete this profile"
              variant="danger"
              full
              disabled={!canDelete || busy !== null}
              icon={<Trash size={18} weight="bold" color={theme.mode === 'dark' ? '#1a1115' : '#ffffff'} />}
              onPress={() => setConfirmDelete(true)}
            />
          </View>
        </View>
      </Section>

      <Dialog
        visible={confirmSignOut}
        onClose={() => setConfirmSignOut(false)}
        title="Sign out?"
        description="Your words stay on this profile. You can open it again from the start screen."
        footer={
          <>
            <Button
              title="Sign out"
              variant="primary"
              full
              icon={<SignOut size={18} weight="bold" />}
              onPress={() => {
                setConfirmSignOut(false)
                void signOut()
              }}
            />
            <Button title="Cancel" variant="ghost" full onPress={() => setConfirmSignOut(false)} />
          </>
        }
      />

      <Dialog
        visible={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title={`Delete ${profile.name}?`}
        description="Every local word, meaning, example, category and saved text is erased. This cannot be undone."
        footer={
          <>
            <Button
              title="Delete everything"
              variant="danger"
              full
              loading={busy === 'delete'}
              onPress={() => void remove()}
            />
            <Button title="Cancel" variant="ghost" full onPress={() => setConfirmDelete(false)} />
          </>
        }
      />
    </>
  )
}

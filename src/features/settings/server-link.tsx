import { useCallback, useEffect, useState } from 'react'
import { Pressable, View } from 'react-native'
import type { User } from '@wortschatz/shared'
import {
  ArrowLeft,
  ArrowRight,
  ArrowsClockwise,
  CheckCircle,
  Plus,
  UserCircle,
  Users,
  WarningCircle,
} from 'phosphor-react-native'
import { useApp } from '@/state/app-provider'
import { Section } from '@/components/ui/layout'
import { AppText } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/field'
import { Dialog, Sheet } from '@/components/ui/overlay'
import { ToggleRow } from '@/features/settings/controls'
import {
  findConflictingLink,
  isProfileEmpty,
  linkProfile,
  readServerProfileName,
  unlinkProfile,
} from '@/lib/profiles'
import {
  createServerProfile,
  fetchServerUsers,
  loginServerProfile,
  type ServerLinkSession,
} from '@/lib/server-link'
import {
  describeSyncError,
  readSyncStatus,
  setAutoSync,
  subscribeSync,
  syncNow,
  type SyncMode,
  type SyncStatus,
} from '@/lib/sync'

type LinkStep = 'address' | 'profile' | 'mode'

const MODES: { value: SyncMode; title: string; description: string }[] = [
  {
    value: 'merge',
    title: 'Merge both libraries',
    description: 'Keep everything from this device and the server. When both changed the same item, the newer edit wins.',
  },
  {
    value: 'use-server',
    title: 'Use the server copy',
    description: 'Replace the words, folders and Watch data on this device with the server copy. Local-only changes are removed.',
  },
  {
    value: 'replace',
    title: 'Replace the server copy',
    description: 'Make the server match this device. Words, folders and Watch data that exist only on the server are removed.',
  },
]

function formatWhen(value: string | null): string {
  if (!value) return 'Not yet'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Not yet'
  return date.toLocaleString()
}

function Choice({
  selected,
  title,
  description,
  onPress,
  disabled,
}: {
  selected: boolean
  title: string
  description: string
  onPress: () => void
  disabled?: boolean
}) {
  const { theme } = useApp()
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{
        flexDirection: 'row',
        gap: 10,
        padding: 12,
        borderRadius: theme.radius.control,
        borderWidth: 1,
        borderColor: selected ? theme.colors.accent : theme.colors.border,
        backgroundColor: selected ? theme.colors.accentSoft : theme.colors.surface2,
        opacity: disabled ? 0.55 : 1,
      }}
    >
      <View
        style={{
          width: 18,
          height: 18,
          borderRadius: 9,
          borderWidth: 2,
          borderColor: selected ? theme.colors.accent : theme.colors.borderStrong,
          alignItems: 'center',
          justifyContent: 'center',
          marginTop: 1,
        }}
      >
        {selected ? (
          <View
            style={{
              width: 8,
              height: 8,
              borderRadius: 4,
              backgroundColor: theme.colors.accent,
            }}
          />
        ) : null}
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <AppText size="sm" weight="600">
          {title}
        </AppText>
        <AppText size="xs" muted style={{ marginTop: 2 }}>
          {description}
        </AppText>
      </View>
    </Pressable>
  )
}

function UserRow({
  user,
  selected,
  onPress,
  disabled,
}: {
  user: User
  selected: boolean
  onPress: () => void
  disabled?: boolean
}) {
  const { theme } = useApp()
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        paddingHorizontal: 12,
        paddingVertical: 10,
        borderRadius: theme.radius.control,
        borderWidth: 1,
        borderColor: selected ? theme.colors.accent : theme.colors.border,
        backgroundColor: selected ? theme.colors.accentSoft : theme.colors.surface2,
        opacity: disabled ? 0.55 : 1,
      }}
    >
      <UserCircle size={20} color={selected ? theme.colors.accentStrong : theme.colors.textMuted} />
      <AppText size="sm" weight="600" style={{ flex: 1 }} numberOfLines={1}>
        {user.name}
      </AppText>
      {selected ? <CheckCircle size={18} color={theme.colors.accent} weight="fill" /> : null}
    </Pressable>
  )
}

/**
 * Server link and sync controls. Everything here is optional: an unlinked
 * profile keeps working offline and can be linked at any time.
 */
export function ServerLinkSection() {
  const { profile, theme, reloadProfile, refreshProfiles, bumpDataVersion } = useApp()

  const [status, setStatus] = useState<SyncStatus | null>(null)
  const [serverName, setServerName] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [confirmUnlink, setConfirmUnlink] = useState(false)

  const [linkOpen, setLinkOpen] = useState(false)
  const [step, setStep] = useState<LinkStep>('address')
  const [address, setAddress] = useState('')
  const [baseUrl, setBaseUrl] = useState<string | null>(null)
  const [users, setUsers] = useState<User[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [newName, setNewName] = useState('')
  const [session, setSession] = useState<ServerLinkSession | null>(null)
  const [mode, setMode] = useState<SyncMode>('merge')
  const [linkError, setLinkError] = useState<string | null>(null)

  const profileId = profile?.id ?? null

  const refresh = useCallback(async () => {
    if (!profileId) return
    const [next, name] = await Promise.all([
      readSyncStatus(profileId),
      readServerProfileName(profileId),
    ])
    setStatus(next)
    setServerName(name)
  }, [profileId])

  useEffect(() => {
    const timer = setTimeout(() => void refresh(), 0)
    const unsubscribe = subscribeSync((event) => {
      if (event.profileId !== profileId) return
      void refresh()
    })
    return () => {
      clearTimeout(timer)
      unsubscribe()
    }
  }, [profileId, refresh])

  if (!profile) return null

  const linked = Boolean(profile.serverUrl)
  const linkedUrl = profile.serverUrl?.replace(/\/api\/?$/i, '') ?? null
  const dirty = status?.dirty ?? 0
  const lastError = status?.lastError ?? null
  const autoSync = status?.autoSync ?? true

  function openLink(): void {
    setLinkOpen(true)
    setStep('address')
    setAddress('')
    setBaseUrl(null)
    setUsers([])
    setSelectedId(null)
    setSession(null)
    setMode('merge')
    setNewName(profile?.name ?? '')
    setLinkError(null)
    setError(null)
    setNotice(null)
  }

  function closeLink(): void {
    if (busy !== null) return
    setLinkOpen(false)
    setLinkError(null)
  }

  async function loadUsers(): Promise<void> {
    if (busy) return
    setBusy('address')
    setLinkError(null)
    try {
      const result = await fetchServerUsers(address)
      setBaseUrl(result.baseUrl)
      setUsers(result.users)
      setSelectedId(result.users[0]?.id ?? null)
      setNewName(profile?.name ?? '')
      setStep('profile')
    } catch (cause) {
      setLinkError(cause instanceof Error ? cause.message : 'That server could not be reached.')
    } finally {
      setBusy(null)
    }
  }

  async function finishLink(next: ServerLinkSession, nextMode: SyncMode): Promise<void> {
    if (!profile) return
    setBusy('sync')
    setLinkError(null)
    try {
      const conflict = await findConflictingLink(next.baseUrl, next.user.id, profile.id)
      if (conflict) {
        setLinkError(
          `That server profile is already linked to “${conflict.name}” on this device. Disconnect or delete that local profile first.`,
        )
        return
      }
      await linkProfile(profile.id, next.baseUrl, next.user.id, next.token, next.user.name)
      const outcome = await syncNow(profile.id, { mode: nextMode })
      if (outcome.appliedRemote > 0) bumpDataVersion()
      await reloadProfile()
      await refreshProfiles()
      await refresh()
      setLinkOpen(false)
      setNotice(
        outcome.appliedRemote > 0
          ? `Linked to ${next.user.name}. ${outcome.appliedRemote} item${outcome.appliedRemote === 1 ? '' : 's'} pulled from the server.`
          : `Linked to ${next.user.name}. The first sync is complete.`,
      )
    } catch (cause) {
      // The link itself is stored; keep the sheet open so the chosen mode can
      // be retried. A normal sync would otherwise silently merge instead.
      await reloadProfile().catch(() => undefined)
      await refreshProfiles().catch(() => undefined)
      await refresh().catch(() => undefined)
      setLinkError(describeSyncError(cause))
    } finally {
      setBusy(null)
    }
  }

  async function chooseSession(next: ServerLinkSession): Promise<void> {
    if (!profile) return
    setSession(next)
    if (await isProfileEmpty(profile.id)) {
      await finishLink(next, 'merge')
    } else {
      setStep('mode')
    }
  }

  async function linkExisting(): Promise<void> {
    if (!baseUrl || !selectedId || busy) return
    setBusy('link')
    setLinkError(null)
    try {
      await chooseSession(await loginServerProfile(baseUrl, selectedId))
    } catch (cause) {
      setLinkError(cause instanceof Error ? cause.message : 'That profile could not be linked.')
    } finally {
      setBusy(null)
    }
  }

  async function createAndLink(): Promise<void> {
    if (!baseUrl || busy) return
    const name = newName.trim()
    if (name.length < 2 || name.length > 30) {
      setLinkError('The server profile name must be 2 to 30 characters.')
      return
    }
    setBusy('create')
    setLinkError(null)
    try {
      await chooseSession(await createServerProfile(baseUrl, name))
    } catch (cause) {
      setLinkError(cause instanceof Error ? cause.message : 'That profile could not be created.')
    } finally {
      setBusy(null)
    }
  }

  async function startModeSync(): Promise<void> {
    if (!session || busy) return
    await finishLink(session, mode)
  }

  async function manualSync(): Promise<void> {
    if (!profile || busy) return
    setBusy('sync')
    setError(null)
    setNotice(null)
    try {
      const outcome = await syncNow(profile.id)
      if (outcome.appliedRemote > 0) bumpDataVersion()
      await refresh()
      setNotice(
        outcome.appliedPush + outcome.appliedRemote > 0
          ? `Sync complete · ${outcome.appliedPush + outcome.appliedRemote} item${outcome.appliedPush + outcome.appliedRemote === 1 ? '' : 's'} exchanged.`
          : 'Everything is already in sync.',
      )
    } catch (cause) {
      setError(describeSyncError(cause))
      await refresh().catch(() => undefined)
    } finally {
      setBusy(null)
    }
  }

  async function toggleAuto(next: boolean): Promise<void> {
    if (!profile) return
    await setAutoSync(profile.id, next)
    setStatus((current) => (current ? { ...current, autoSync: next } : current))
    if (next) void manualSync()
  }

  async function disconnect(): Promise<void> {
    if (!profile) return
    setConfirmUnlink(false)
    setBusy('unlink')
    setError(null)
    try {
      await unlinkProfile(profile.id)
      await reloadProfile()
      await refreshProfiles()
      await refresh()
      setNotice('Disconnected. Local data stays on this device.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The link could not be removed.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      <Section title="Server sync" actions={null}>
        {!linked ? (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 }}>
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
                <Users size={22} color={theme.colors.accentStrong} weight="fill" />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <AppText size="md" weight="600">
                  Sync across devices
                </AppText>
                <AppText size="sm" muted>
                  Link a server profile to keep your words, folders and Watch data together. The app keeps working offline.
                </AppText>
              </View>
            </View>
            <Button
              title="Link to server"
              variant="primary"
              full
              icon={<ArrowRight size={18} weight="bold" />}
              onPress={openLink}
            />
          </>
        ) : (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10 }}>
              <CheckCircle size={20} color={theme.colors.success} weight="fill" />
              <View style={{ flex: 1, minWidth: 0 }}>
                <AppText size="sm" weight="600" numberOfLines={1}>
                  {serverName ?? 'Linked profile'}
                </AppText>
                <AppText size="xs" muted numberOfLines={1}>
                  {linkedUrl}
                </AppText>
              </View>
            </View>

            <View style={{ gap: 4, marginBottom: 10 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
                <AppText size="sm" muted>
                  Last sync
                </AppText>
                <AppText size="sm" weight="500">
                  {formatWhen(status?.lastSyncAt ?? null)}
                </AppText>
              </View>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
                <AppText size="sm" muted>
                  Waiting to sync
                </AppText>
                <AppText size="sm" weight="500">
                  {dirty > 0 ? `${dirty} change${dirty === 1 ? '' : 's'}` : 'Nothing'}
                </AppText>
              </View>
            </View>

            {lastError ? (
              <View style={{ flexDirection: 'row', gap: 6, marginBottom: 10 }}>
                <WarningCircle size={16} color={theme.colors.danger} />
                <AppText size="xs" color={theme.colors.danger} style={{ flex: 1 }}>
                  {lastError}
                </AppText>
              </View>
            ) : null}

            <ToggleRow
              label="Auto sync"
              description="Sync when the app opens, after changes, and when you come back to it."
              checked={autoSync}
              onChange={(next) => void toggleAuto(next)}
            />

            <View style={{ gap: 8, marginTop: 10 }}>
              <Button
                title="Sync now"
                variant="outline"
                full
                loading={busy === 'sync'}
                disabled={busy !== null}
                icon={<ArrowsClockwise size={18} weight="bold" color={theme.colors.text} />}
                onPress={() => void manualSync()}
              />
              <Button
                title="Disconnect this device"
                variant="ghost"
                small
                loading={busy === 'unlink'}
                disabled={busy !== null}
                onPress={() => setConfirmUnlink(true)}
              />
            </View>
            <AppText size="xs" muted style={{ marginTop: 4 }}>
              Disconnecting stops sync but leaves every local and server word untouched.
            </AppText>
          </>
        )}

        {error ? (
          <AppText size="sm" color={theme.colors.danger} style={{ marginTop: 10 }}>
            {error}
          </AppText>
        ) : null}
        {notice ? (
          <AppText size="sm" color={theme.colors.success} style={{ marginTop: 10 }}>
            {notice}
          </AppText>
        ) : null}
      </Section>

      <Sheet
        visible={linkOpen}
        onClose={closeLink}
        title={
          step === 'address'
            ? 'Link to your server'
            : step === 'profile'
              ? 'Choose a profile'
              : 'First sync'
        }
        description={
          step === 'address'
            ? 'Enter the address of your Wortschatz server.'
            : step === 'profile'
              ? baseUrl ?? undefined
              : `How should ${session?.user.name ?? 'the server profile'} and this device be combined?`
        }
        height={86}
        footer={
          step === 'address' ? (
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Button title="Cancel" variant="ghost" full onPress={closeLink} />
              </View>
              <View style={{ flex: 2 }}>
                <Button
                  title="Continue"
                  variant="primary"
                  full
                  loading={busy === 'address'}
                  disabled={!address.trim() || busy !== null}
                  icon={<ArrowRight size={18} weight="bold" />}
                  onPress={() => void loadUsers()}
                />
              </View>
            </View>
          ) : step === 'profile' ? (
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Button
                  title="Back"
                  variant="ghost"
                  full
                  disabled={busy !== null}
                  icon={<ArrowLeft size={18} weight="bold" />}
                  onPress={() => {
                    setStep('address')
                    setLinkError(null)
                  }}
                />
              </View>
              <View style={{ flex: 2 }}>
                <Button
                  title="Link profile"
                  variant="primary"
                  full
                  loading={busy === 'link'}
                  disabled={!selectedId || busy !== null}
                  onPress={() => void linkExisting()}
                />
              </View>
            </View>
          ) : (
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Button
                  title="Back"
                  variant="ghost"
                  full
                  disabled={busy !== null}
                  icon={<ArrowLeft size={18} weight="bold" />}
                  onPress={() => {
                    setStep('profile')
                    setLinkError(null)
                  }}
                />
              </View>
              <View style={{ flex: 2 }}>
                <Button
                  title="Start sync"
                  variant="primary"
                  full
                  loading={busy === 'sync'}
                  disabled={busy !== null}
                  icon={<ArrowsClockwise size={18} weight="bold" />}
                  onPress={() => void startModeSync()}
                />
              </View>
            </View>
          )
        }
      >
        {step === 'address' ? (
          <View style={{ gap: 10 }}>
            <Input
              label="Server address"
              value={address}
              onChangeText={(value) => {
                setAddress(value)
                setLinkError(null)
              }}
              placeholder="wortschatz.example.com"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              returnKeyType="go"
              onSubmitEditing={() => void loadUsers()}
              style={{ marginBottom: 0 }}
            />
            <AppText size="xs" muted>
              HTTPS is added automatically. The server must be running the Wortschatz Worker with native sync.
            </AppText>
            {linkError ? (
              <AppText size="sm" color={theme.colors.danger}>
                {linkError}
              </AppText>
            ) : null}
          </View>
        ) : step === 'profile' ? (
          <View style={{ gap: 8 }}>
            {users.length > 0 ? (
              users.map((user) => (
                <UserRow
                  key={user.id}
                  user={user}
                  selected={selectedId === user.id}
                  disabled={busy !== null}
                  onPress={() => {
                    setSelectedId(user.id)
                    setLinkError(null)
                  }}
                />
              ))
            ) : (
              <AppText size="sm" muted>
                This server has no profiles yet. Create the first one below.
              </AppText>
            )}

            <View style={{ height: 1, backgroundColor: theme.colors.border, marginVertical: 8 }} />
            <AppText size="sm" weight="600">
              Create a new server profile
            </AppText>
            <Input
              label="Profile name"
              value={newName}
              maxLength={30}
              onChangeText={(value) => {
                setNewName(value)
                setLinkError(null)
              }}
              autoCapitalize="none"
              autoCorrect={false}
              style={{ marginBottom: 0 }}
            />
            <Button
              title="Create and link"
              variant="outline"
              small
              loading={busy === 'create'}
              disabled={busy !== null || newName.trim().length < 2}
              icon={<Plus size={16} weight="bold" color={theme.colors.text} />}
              onPress={() => void createAndLink()}
            />
            {linkError ? (
              <AppText size="sm" color={theme.colors.danger}>
                {linkError}
              </AppText>
            ) : null}
          </View>
        ) : (
          <View style={{ gap: 8 }}>
            {MODES.map((option) => (
              <Choice
                key={option.value}
                selected={mode === option.value}
                title={option.title}
                description={option.description}
                disabled={busy !== null}
                onPress={() => {
                  setMode(option.value)
                  setLinkError(null)
                }}
              />
            ))}
            {linkError ? (
              <AppText size="sm" color={theme.colors.danger}>
                {linkError}
              </AppText>
            ) : null}
          </View>
        )}
      </Sheet>

      <Dialog
        visible={confirmUnlink}
        onClose={() => setConfirmUnlink(false)}
        title="Disconnect this device?"
        description="Sync stops and this profile becomes local-only. Your server words stay where they are."
        footer={
          <>
            <Button
              title="Disconnect"
              variant="primary"
              full
              loading={busy === 'unlink'}
              onPress={() => void disconnect()}
            />
            <Button title="Cancel" variant="ghost" full onPress={() => setConfirmUnlink(false)} />
          </>
        }
      />
    </>
  )
}

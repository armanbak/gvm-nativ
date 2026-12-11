import { useState } from 'react'
import {
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { CheckCircle, Plus, UserCircle, WarningCircle } from 'phosphor-react-native'
import type { User } from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { Logo } from '@/components/brand/logo'
import { AppText } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/field'
import { DEFAULT_SERVER_HOST, DEFAULT_SERVER_URL } from '@/lib/api'
import { findConflictingLink, linkProfile, type LocalProfile } from '@/lib/profiles'
import {
  createServerProfile,
  fetchServerUsers,
  loginServerProfile,
  type ServerLinkSession,
} from '@/lib/server-link'
import { syncNow } from '@/lib/sync'

/**
 * First-run profile picker. New profiles are created on the default server
 * (`wortschatz.arm86bak.workers.dev`); the user then explicitly chooses the
 * sync account to link — or skips and chooses later in Settings.
 */
export function AccountGate() {
  const { profiles, loadError, signIn, createProfile, retryLoad, theme } = useApp()
  const insets = useSafeAreaInsets()
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [retrying, setRetrying] = useState(false)
  const trimmed = name.trim()
  const valid = trimmed.length >= 2 && trimmed.length <= 30

  // Sync-account step shown right after creating a profile, before sign-in.
  const [pendingProfile, setPendingProfile] = useState<LocalProfile | null>(null)
  const [syncUsers, setSyncUsers] = useState<User[]>([])
  const [syncBaseUrl, setSyncBaseUrl] = useState<string | null>(null)
  const [selectedSyncId, setSelectedSyncId] = useState<string | null>(null)
  const [syncName, setSyncName] = useState('')
  const [syncLoading, setSyncLoading] = useState(false)
  const [syncBusy, setSyncBusy] = useState<string | null>(null)
  const [syncError, setSyncError] = useState<string | null>(null)
  const syncNameValid =
    syncName.trim().length >= 2 && syncName.trim().length <= 30

  async function loadSyncUsers(): Promise<void> {
    setSyncLoading(true)
    setSyncError(null)
    try {
      const result = await fetchServerUsers(DEFAULT_SERVER_HOST)
      setSyncBaseUrl(result.baseUrl)
      setSyncUsers(result.users)
      // The user picks the account; nothing is pre-selected or auto-linked.
      setSelectedSyncId(null)
    } catch (cause) {
      setSyncError(
        cause instanceof Error
          ? cause.message
          : `The server at ${DEFAULT_SERVER_HOST} could not be reached.`,
      )
    } finally {
      setSyncLoading(false)
    }
  }

  async function create() {
    if (!valid || busy) return
    setBusy(true)
    setError(null)
    try {
      const profile = await createProfile(trimmed)
      setPendingProfile(profile)
      setSyncName(profile.name)
      setSyncUsers([])
      setSelectedSyncId(null)
      setSyncError(null)
      setName('')
      void loadSyncUsers()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not create the profile.')
    } finally {
      setBusy(false)
    }
  }

  /** Link the chosen/created server account, take the first sync, then enter. */
  async function finishSyncAccount(session: ServerLinkSession): Promise<void> {
    if (!pendingProfile) return
    const conflict = await findConflictingLink(
      session.baseUrl,
      session.user.id,
      pendingProfile.id,
    )
    if (conflict) {
      setSyncError(
        `That account is already linked to “${conflict.name}” on this device. Choose another account, or skip for now.`,
      )
      return
    }
    await linkProfile(
      pendingProfile.id,
      session.baseUrl,
      session.user.id,
      session.token,
      session.user.name,
    )
    try {
      // A brand-new local profile is empty, so merging just pulls the
      // server copy. A failure here is not fatal: the link is stored and
      // auto-sync retries on the next launch.
      await syncNow(pendingProfile.id, { mode: 'merge' })
    } catch {
      /* entered anyway; sync retries in the background */
    }
    await signIn(pendingProfile.id)
  }

  async function linkSelectedAccount(): Promise<void> {
    if (!pendingProfile || !selectedSyncId || syncBusy) return
    setSyncBusy('link')
    setSyncError(null)
    try {
      await finishSyncAccount(
        await loginServerProfile(syncBaseUrl ?? DEFAULT_SERVER_URL, selectedSyncId),
      )
    } catch (cause) {
      setSyncError(cause instanceof Error ? cause.message : 'That account could not be linked.')
    } finally {
      setSyncBusy(null)
    }
  }

  async function createSyncAccount(): Promise<void> {
    if (!pendingProfile || !syncNameValid || syncBusy) return
    setSyncBusy('create')
    setSyncError(null)
    try {
      await finishSyncAccount(
        await createServerProfile(syncBaseUrl ?? DEFAULT_SERVER_URL, syncName.trim()),
      )
    } catch (cause) {
      setSyncError(cause instanceof Error ? cause.message : 'That account could not be created.')
    } finally {
      setSyncBusy(null)
    }
  }

  async function skipSync(): Promise<void> {
    if (!pendingProfile || syncBusy) return
    setSyncBusy('skip')
    setSyncError(null)
    try {
      await signIn(pendingProfile.id)
    } catch (cause) {
      setSyncError(cause instanceof Error ? cause.message : 'That profile could not be opened.')
      setSyncBusy(null)
    }
  }

  async function retry() {
    if (retrying) return
    setRetrying(true)
    try {
      await retryLoad()
    } finally {
      setRetrying(false)
    }
  }

  return (
    <View style={[styles.root, { backgroundColor: theme.colors.bg }]}>
      <KeyboardAvoidingView behavior="padding" style={styles.flex}>
        <ScrollView
          contentContainerStyle={[
            styles.content,
            {
              paddingTop: insets.top + 36,
              paddingBottom: insets.bottom + 28,
            },
          ]}
          keyboardShouldPersistTaps="always"
          keyboardDismissMode="none"
          removeClippedSubviews={false}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.hero}>
            <Logo size={58} />
            <AppText size="2xl" weight="700" center style={{ letterSpacing: -0.8 }}>
              Wortschatz
            </AppText>
          </View>

          {pendingProfile ? (
            <View style={styles.createBlock}>
              <AppText size="lg" weight="700">
                Choose your sync account
              </AppText>
              <AppText size="sm" muted>
                {`New profiles connect to ${DEFAULT_SERVER_HOST}. Pick the account this profile syncs with, or create a new one.`}
              </AppText>

              {syncLoading ? (
                <AppText size="sm" muted>
                  Loading accounts…
                </AppText>
              ) : syncError ? (
                <View
                  style={[
                    styles.loadError,
                    {
                      backgroundColor: theme.colors.dangerSoft,
                      borderColor: theme.colors.danger,
                      borderRadius: theme.radius.card,
                    },
                  ]}
                >
                  <View style={styles.errorRow}>
                    <WarningCircle size={16} color={theme.colors.dangerStrong} weight="fill" />
                    <AppText size="sm" color={theme.colors.dangerStrong} style={{ flex: 1 }}>
                      {syncError}
                    </AppText>
                  </View>
                  <Button
                    title="Try again"
                    variant="outline"
                    small
                    loading={syncLoading}
                    disabled={syncBusy !== null}
                    onPress={() => void loadSyncUsers()}
                  />
                </View>
              ) : syncUsers.length === 0 ? (
                <AppText size="sm" muted>
                  No accounts on this server yet. Create the first one below.
                </AppText>
              ) : null}

              <View style={styles.list}>
                {syncUsers.map((user) => {
                  const selected = selectedSyncId === user.id
                  return (
                    <Pressable
                      key={user.id}
                      accessibilityRole="radio"
                      accessibilityState={{ selected, disabled: syncBusy !== null }}
                      disabled={syncBusy !== null || syncLoading}
                      onPress={() => {
                        setSelectedSyncId(user.id)
                        setSyncError(null)
                      }}
                      style={({ pressed }) => [
                        styles.profileCard,
                        {
                          backgroundColor: selected
                            ? theme.colors.accentSoft
                            : theme.colors.surface,
                          borderColor: selected ? theme.colors.accent : theme.colors.border,
                          borderRadius: theme.radius.card,
                          opacity: pressed && !selected ? 0.8 : 1,
                        },
                      ]}
                    >
                      <View
                        style={[
                          styles.avatar,
                          {
                            backgroundColor: selected
                              ? theme.colors.surface
                              : theme.colors.accentSoft,
                          },
                        ]}
                      >
                        <UserCircle size={22} color={theme.colors.accentStrong} weight="fill" />
                      </View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <AppText size="md" weight="600" numberOfLines={1}>
                          {user.name}
                        </AppText>
                        <AppText size="sm" muted>
                          Sync account
                        </AppText>
                      </View>
                      {selected ? (
                        <CheckCircle size={20} color={theme.colors.accent} weight="fill" />
                      ) : null}
                    </Pressable>
                  )
                })}
              </View>

              <Button
                title="Use this account"
                variant="primary"
                full
                loading={syncBusy === 'link'}
                disabled={!selectedSyncId || syncBusy !== null}
                onPress={() => void linkSelectedAccount()}
              />

              <View style={{ height: 1, backgroundColor: theme.colors.border }} />
              <AppText size="sm" weight="600">
                New sync account
              </AppText>
              <View style={styles.createRow}>
                <Input
                  value={syncName}
                  onChangeText={(value) => {
                    setSyncName(value)
                    setSyncError(null)
                  }}
                  placeholder="Account name"
                  maxLength={30}
                  autoCapitalize="none"
                  autoCorrect={false}
                  returnKeyType="done"
                  submitBehavior="submit"
                  onSubmitEditing={() => void createSyncAccount()}
                  style={{ flex: 1, marginBottom: 0 }}
                />
                <Button
                  variant="outline"
                  title="Create"
                  icon={<Plus size={17} weight="bold" />}
                  loading={syncBusy === 'create'}
                  disabled={!syncNameValid || syncBusy !== null}
                  onPress={() => void createSyncAccount()}
                />
              </View>

              <Button
                title="Skip for now"
                variant="ghost"
                full
                loading={syncBusy === 'skip'}
                disabled={syncBusy !== null}
                onPress={() => void skipSync()}
              />
              <AppText size="xs" muted center>
                You can choose a sync account any time in Settings → Server sync.
              </AppText>
            </View>
          ) : (
            <>
              <View style={styles.list}>
                {loadError ? (
                  <View
                    style={[
                      styles.loadError,
                      {
                        backgroundColor: theme.colors.dangerSoft,
                        borderColor: theme.colors.danger,
                        borderRadius: theme.radius.card,
                      },
                    ]}
                  >
                    <View style={styles.errorRow}>
                      <WarningCircle size={18} color={theme.colors.dangerStrong} weight="fill" />
                      <AppText size="sm" color={theme.colors.dangerStrong} style={{ flex: 1 }}>
                        Profiles could not be loaded from this device’s database.
                      </AppText>
                    </View>
                    <AppText size="xs" color={theme.colors.dangerStrong} style={{ opacity: 0.85 }}>
                      {loadError}
                    </AppText>
                    <Button
                      title="Try again"
                      variant="outline"
                      small
                      loading={retrying}
                      onPress={() => void retry()}
                    />
                  </View>
                ) : null}
                {profiles.map((profile) => (
                  <Pressable
                    key={profile.id}
                    disabled={busy}
                    onPress={() => {
                      setBusy(true)
                      setError(null)
                      void signIn(profile.id)
                        .catch((cause: unknown) => {
                          setError(
                            cause instanceof Error ? cause.message : 'That profile could not be opened.',
                          )
                        })
                        .finally(() => setBusy(false))
                    }}
                    style={({ pressed }) => [
                      styles.profileCard,
                      {
                        backgroundColor: theme.colors.surface,
                        borderColor: pressed ? theme.colors.accent : theme.colors.border,
                        borderRadius: theme.radius.card,
                        opacity: pressed ? 0.8 : 1,
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.avatar,
                        { backgroundColor: theme.colors.accentSoft },
                      ]}
                    >
                      <UserCircle size={22} color={theme.colors.accentStrong} weight="fill" />
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <AppText size="md" weight="600" numberOfLines={1}>
                        {profile.name}
                      </AppText>
                      <AppText size="sm" muted>
                        {profile.serverUserId
                          ? 'Synced with your server'
                          : profile.serverUrl
                            ? 'Sync account not chosen'
                            : 'Local profile'}
                      </AppText>
                    </View>
                  </Pressable>
                ))}
              </View>

              <View style={styles.createBlock}>
                <AppText size="sm" weight="600">
                  New profile
                </AppText>
                <View style={styles.createRow}>
                  <Input
                    value={name}
                    onChangeText={setName}
                    placeholder="Your name"
                    maxLength={30}
                    autoCapitalize="words"
                    returnKeyType="done"
                    submitBehavior="submit"
                    onSubmitEditing={() => void create()}
                    style={{ flex: 1, marginBottom: 0 }}
                  />
                  <Button
                    variant="primary"
                    title="Add"
                    icon={<Plus size={17} color={theme.colors.onAccent} weight="bold" />}
                    onPress={() => void create()}
                    disabled={!valid}
                    loading={busy}
                  />
                </View>
                <View style={{ minHeight: 18 }}>
                  {trimmed.length > 0 && !valid ? (
                    <AppText size="sm" color={theme.colors.danger}>
                      Use 2 to 30 characters.
                    </AppText>
                  ) : null}
                </View>
                {error ? (
                  <View style={styles.errorRow}>
                    <WarningCircle size={16} color={theme.colors.danger} weight="fill" />
                    <AppText size="sm" color={theme.colors.danger} style={{ flex: 1 }}>
                      {error}
                    </AppText>
                  </View>
                ) : null}
              </View>
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 20,
    gap: 24,
    maxWidth: 460,
    width: '100%',
    alignSelf: 'center',
  },
  hero: { alignItems: 'center', gap: 8 },
  list: { gap: 8 },
  loadError: { borderWidth: 1, padding: 12, gap: 8 },
  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderWidth: 1,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  createBlock: { gap: 8 },
  createRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  errorRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
})

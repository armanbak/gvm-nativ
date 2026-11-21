import { useState } from 'react'
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Plus, UserCircle, WarningCircle } from 'phosphor-react-native'
import { useApp } from '@/state/app-provider'
import { BackgroundLayer } from '@/components/ui/background'
import { Logo } from '@/components/brand/logo'
import { AppText } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/field'

/** First-run profile picker. Local profiles exist before any server link. */
export function AccountGate() {
  const { profiles, signIn, createProfile, theme } = useApp()
  const insets = useSafeAreaInsets()
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const trimmed = name.trim()
  const valid = trimmed.length >= 2 && trimmed.length <= 30

  async function create() {
    if (!valid || busy) return
    setBusy(true)
    setError(null)
    try {
      const profile = await createProfile(trimmed)
      await signIn(profile.id)
      setName('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not create the profile.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <View style={[styles.root, { backgroundColor: theme.colors.bg }]}>
      <BackgroundLayer />
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.flex}
      >
        <ScrollView
          contentContainerStyle={[
            styles.content,
            { paddingTop: insets.top + 36, paddingBottom: insets.bottom + 28 },
          ]}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.hero}>
            <Logo size={58} />
            <AppText size="2xl" weight="700" center style={{ letterSpacing: -0.8 }}>
              Wortschatz
            </AppText>
            <AppText size="base" muted center>
              Who is learning German today?
            </AppText>
          </View>

          <View style={styles.list}>
            {profiles.length === 0 ? (
              <AppText size="base" muted center>
                No profiles yet — create the first one below.
              </AppText>
            ) : null}
            {profiles.map((profile) => (
              <Pressable
                key={profile.id}
                disabled={busy}
                onPress={() => {
                  setBusy(true)
                  void signIn(profile.id).finally(() => setBusy(false))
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
                    {profile.serverUserId ? 'Synced with your server' : 'Local profile · tap to continue'}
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
                onSubmitEditing={() => void create()}
                error={trimmed.length > 0 && !valid ? 'Use 2 to 30 characters.' : undefined}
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
            {error ? (
              <View style={styles.errorRow}>
                <WarningCircle size={16} color={theme.colors.danger} weight="fill" />
                <AppText size="sm" color={theme.colors.danger} style={{ flex: 1 }}>
                  {error}
                </AppText>
              </View>
            ) : null}
          </View>

          <AppText size="xs" muted center style={{ maxWidth: 320, marginTop: 8 }}>
            Everything is stored on this device first. Link a profile to your Wortschatz server
            later in Settings to sync.
          </AppText>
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

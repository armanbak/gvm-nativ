import { useMemo, useState } from 'react'
import {
  ActivityIndicator,
  Image,
  Pressable,
  TextInput,
  View,
} from 'react-native'
import {
  CheckCircle,
  LockSimple,
  MagnifyingGlass,
  WarningCircle,
} from 'phosphor-react-native'
import { useApp } from '@/state/app-provider'
import { AppText } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Sheet } from '@/components/ui/overlay'
import type { FocusLockApp } from '../../../modules/focus-lock/src/FocusLockModule'

/**
 * Searchable list of launchable apps. Settings, installers, stores, launchers
 * and always-allowed system surfaces never reach this list.
 */
export function FocusAppPicker({
  visible,
  title = 'Allowed apps',
  apps,
  selected,
  loading,
  error,
  onToggle,
  onClose,
  onRetry,
}: {
  visible: boolean
  title?: string
  apps: FocusLockApp[]
  selected: string[]
  loading: boolean
  error: string | null
  onToggle: (packageName: string) => void
  onClose: () => void
  onRetry: () => void
}) {
  const { theme } = useApp()
  const [query, setQuery] = useState('')

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return apps
    return apps.filter((app) =>
      `${app.label} ${app.packageName}`.toLowerCase().includes(needle),
    )
  }, [apps, query])

  const chosen = new Set(selected)

  function close(): void {
    setQuery('')
    onClose()
  }

  return (
    <Sheet
      visible={visible}
      onClose={close}
      title={title}
      height={92}
      footer={<Button title="Done" variant="primary" full onPress={close} />}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          borderWidth: 1,
          borderColor: theme.colors.border,
          backgroundColor: theme.colors.surface2,
          borderRadius: theme.radius.control,
          paddingHorizontal: 11,
          marginBottom: 10,
        }}
      >
        <MagnifyingGlass size={16} color={theme.colors.textMuted} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search apps"
          placeholderTextColor={theme.colors.textMuted}
          autoCapitalize="none"
          autoCorrect={false}
          style={{
            flex: 1,
            color: theme.colors.text,
            paddingVertical: 9,
            fontSize: 15,
          }}
        />
      </View>

      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 11,
          paddingVertical: 8,
          paddingHorizontal: 8,
          marginBottom: 4,
        }}
      >
        <View
          style={{
            width: 38,
            height: 38,
            borderRadius: 10,
            backgroundColor: theme.colors.surface2,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <LockSimple size={17} weight="fill" color={theme.colors.textMuted} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <AppText size="sm" weight="500" muted numberOfLines={1}>
            Settings, installers, stores & launchers
          </AppText>
        </View>
        <AppText size="xs" weight="700" muted>
          Always blocked
        </AppText>
      </View>

      {loading ? (
        <View style={{ alignItems: 'center', gap: 9, paddingVertical: 30 }}>
          <ActivityIndicator size="small" color={theme.colors.accent} />
          <AppText size="sm" muted>
            Reading installed apps…
          </AppText>
        </View>
      ) : null}

      {!loading && error ? (
        <View
          style={{
            borderWidth: 1,
            borderColor: theme.colors.warningStrong,
            borderRadius: theme.radius.control,
            padding: 12,
            gap: 9,
          }}
        >
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
            <WarningCircle
              size={18}
              weight="fill"
              color={theme.colors.warningStrong}
              style={{ marginTop: 1 }}
            />
            <AppText size="sm" style={{ flex: 1 }}>
              {error}
            </AppText>
          </View>
          <Button title="Try again" small variant="outline" onPress={onRetry} />
        </View>
      ) : null}

      {!loading && !error
        ? filtered.map((app) => {
            const active = chosen.has(app.packageName)
            return (
              <Pressable
                key={app.packageName}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: active }}
                accessibilityLabel={`${app.label}${active ? (title === 'Blocked apps' ? ', blocked' : ', allowed') : ''}`}
                onPress={() => onToggle(app.packageName)}
                style={({ pressed }) => ({
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 11,
                  paddingVertical: 8,
                  paddingHorizontal: 8,
                  borderRadius: theme.radius.control,
                  backgroundColor: active
                    ? theme.colors.accentSoft
                    : pressed
                      ? theme.colors.surface2
                      : 'transparent',
                })}
              >
                <View
                  style={{
                    width: 38,
                    height: 38,
                    borderRadius: 10,
                    overflow: 'hidden',
                    backgroundColor: theme.colors.surface2,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {app.icon ? (
                    <Image
                      source={{ uri: app.icon }}
                      style={{ width: 38, height: 38 }}
                    />
                  ) : (
                    <AppText size="base" weight="700" muted>
                      {app.label.slice(0, 1).toUpperCase()}
                    </AppText>
                  )}
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <AppText
                    size="sm"
                    weight={active ? '600' : '500'}
                    numberOfLines={1}
                    color={active ? theme.colors.accentStrong : undefined}
                  >
                    {app.label}
                  </AppText>
                  <AppText size="xs" muted numberOfLines={1}>
                    {app.packageName}
                  </AppText>
                </View>
                {active ? (
                  <CheckCircle
                    size={21}
                    weight="fill"
                    color={theme.colors.accent}
                  />
                ) : (
                  <View
                    style={{
                      width: 21,
                      height: 21,
                      borderRadius: 11,
                      borderWidth: 2,
                      borderColor: theme.colors.borderStrong,
                    }}
                  />
                )}
              </Pressable>
            )
          })
        : null}

      {!loading && !error && filtered.length === 0 ? (
        <AppText size="sm" muted center style={{ paddingVertical: 26 }}>
          {query.trim()
            ? 'No installed app matches that search.'
            : 'No launchable apps were found on this phone.'}
        </AppText>
      ) : null}
    </Sheet>
  )
}

import { useCallback, useEffect, useMemo, useState } from 'react'
import { ActivityIndicator, Image, Pressable, View } from 'react-native'
import { router, useFocusEffect } from 'expo-router'
import {
  AppWindow,
  CheckCircle,
  LockSimple,
  PencilSimple,
  Plus,
  Trash,
  WarningCircle,
  X,
  XCircle,
} from 'phosphor-react-native'
import {
  canScheduleExactFocusAlarms,
  isFocusIgnoringBatteryOptimizations,
  listFocusApps,
  openFocusAccessibilitySettings,
  openFocusAppSettings,
  openFocusBatteryOptimizationSettings,
  openFocusExactAlarmSettings,
  type FocusLockApp,
  type FocusLockStatus,
} from '../../../modules/focus-lock/src/FocusLockModule'
import { useApp } from '@/state/app-provider'
import { rgba } from '@/theme/tokens'
import { Page, PageHeader, Section } from '@/components/ui/layout'
import { AppText } from '@/components/ui/text'
import { Badge, Button, Chip, IconButton } from '@/components/ui/button'
import { Input, Toggle } from '@/components/ui/field'
import { Dialog } from '@/components/ui/overlay'
import {
  focusLockAvailable,
  formatFocusClock,
  formatFocusDuration,
  formatFocusRemaining,
  newFocusLockPresetId,
  refreshFocusLock,
  startFocusLockSession,
  stopFocusLockSession,
  useFocusAccessibility,
  useFocusLock,
  useFocusPresets,
  useFocusSchedules,
  type FocusLockMode,
  type FocusLockPreset,
} from './focus-lock'
import { FocusAppPicker } from './focus-app-picker'
import { DurationField } from './focus-time-fields'
import { FocusSchedulesSection } from './focus-schedules-section'

/** Timer, allowed apps, schedules and the strict-start confirmation. */
export function FocusScreen() {
  const { theme } = useApp()
  const { status, loading, error } = useFocusLock()
  const {
    enabled,
    connected,
    refresh: refreshAccessibility,
  } = useFocusAccessibility()
  const {
    schedules,
    loading: schedulesLoading,
    error: schedulesError,
    reload: reloadSchedules,
    save: saveSchedules,
  } = useFocusSchedules()
  const {
    presets,
    loading: presetsLoading,
    error: presetsError,
    reload: reloadPresets,
    save: savePresets,
  } = useFocusPresets()
  const [apps, setApps] = useState<FocusLockApp[]>([])
  const [appsLoading, setAppsLoading] = useState(true)
  const [appsError, setAppsError] = useState<string | null>(null)
  const [selected, setSelected] = useState<string[]>([])
  const [mode, setMode] = useState<FocusLockMode>('allowed')
  const [allowQuickSettings, setAllowQuickSettings] = useState(false)
  const [allowNotifications, setAllowNotifications] = useState(false)
  const [duration, setDuration] = useState(25)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [starting, setStarting] = useState(false)
  const [startError, setStartError] = useState<string | null>(null)
  const [setupError, setSetupError] = useState<string | null>(null)
  const [scheduleActionError, setScheduleActionError] = useState<string | null>(
    null,
  )
  const [stopping, setStopping] = useState(false)
  const [exactAlarmsAllowed, setExactAlarmsAllowed] = useState(() =>
    canScheduleExactFocusAlarms(),
  )
  const [batteryIgnored, setBatteryIgnored] = useState(() =>
    isFocusIgnoringBatteryOptimizations(),
  )
  const [createPresetOpen, setCreatePresetOpen] = useState(false)
  const [newPresetName, setNewPresetName] = useState('')
  const [editingPresetId, setEditingPresetId] = useState<string | null>(null)
  const [startingPresetId, setStartingPresetId] = useState<string | null>(null)
  const [presetActionError, setPresetActionError] = useState<string | null>(null)

  const loadApps = useCallback(async () => {
    if (!focusLockAvailable) return
    try {
      setApps(await listFocusApps())
      setAppsError(null)
    } catch (reason) {
      setAppsError(
        reason instanceof Error
          ? reason.message
          : 'Installed apps could not be read.',
      )
    } finally {
      setAppsLoading(false)
    }
  }, [])

  useEffect(() => {
    // Deferred like the library loaders so the first render is not cascaded.
    const timer = setTimeout(() => void loadApps(), 0)
    return () => clearTimeout(timer)
  }, [loadApps])

  useFocusEffect(
    useCallback(() => {
      refreshAccessibility()
      setExactAlarmsAllowed(canScheduleExactFocusAlarms())
      setBatteryIgnored(isFocusIgnoringBatteryOptimizations())
      void refreshFocusLock()
      void reloadSchedules()
      void reloadPresets()
    }, [refreshAccessibility, reloadSchedules, reloadPresets]),
  )

  const appByPackage = useMemo(
    () => new Map(apps.map((app) => [app.packageName, app])),
    [apps],
  )
  const selectedApps = selected
    .map((packageName) => appByPackage.get(packageName))
    .filter((app): app is FocusLockApp => app !== undefined)

  function toggleApp(packageName: string): void {
    setSelected((current) =>
      current.includes(packageName)
        ? current.filter((item) => item !== packageName)
        : [...current, packageName],
    )
  }

  function openSettings(action: () => void): void {
    setSetupError(null)
    try {
      action()
    } catch (reason) {
      setSetupError(
        reason instanceof Error
          ? reason.message
          : 'Android settings could not be opened.',
      )
    }
  }

  async function start(): Promise<void> {
    if (!enabled || starting) return
    setStarting(true)
    setStartError(null)
    try {
      await startFocusLockSession(duration, selected, {
        mode,
        allowQuickSettings,
        allowNotifications,
      })
      setConfirmOpen(false)
    } catch (reason) {
      setStartError(
        reason instanceof Error
          ? reason.message
          : 'The focus lock could not be started.',
      )
    } finally {
      setStarting(false)
    }
  }

  async function debugStop(): Promise<void> {
    if (stopping) return
    setStopping(true)
    try {
      await stopFocusLockSession()
    } catch (reason) {
      setStartError(
        reason instanceof Error ? reason.message : 'The lock could not be stopped.',
      )
    } finally {
      setStopping(false)
    }
  }

  async function toggleSchedule(id: string, nextEnabled: boolean): Promise<void> {
    setScheduleActionError(null)
    try {
      await saveSchedules(
        schedules.map((schedule) =>
          schedule.id === id ? { ...schedule, enabled: nextEnabled } : schedule,
        ),
      )
      setExactAlarmsAllowed(canScheduleExactFocusAlarms())
    } catch (reason) {
      setScheduleActionError(
        reason instanceof Error
          ? reason.message
          : 'The schedule could not be updated.',
      )
    }
  }

  async function deleteSchedule(id: string): Promise<void> {
    setScheduleActionError(null)
    try {
      await saveSchedules(schedules.filter((schedule) => schedule.id !== id))
    } catch (reason) {
      setScheduleActionError(
        reason instanceof Error
          ? reason.message
          : 'The schedule could not be deleted.',
      )
    }
  }

  /** One tap starts the saved lock exactly as defined — no form to redo. */
  async function startPreset(preset: FocusLockPreset): Promise<void> {
    if (!enabled || startingPresetId) return
    setStartingPresetId(preset.id)
    setPresetActionError(null)
    try {
      await startFocusLockSession(preset.durationMinutes, preset.packages, {
        mode: preset.mode,
        allowQuickSettings: preset.allowQuickSettings,
        allowNotifications: preset.allowNotifications,
      })
    } catch (reason) {
      setPresetActionError(
        reason instanceof Error
          ? reason.message
          : 'That lock mode could not be started.',
      )
    } finally {
      setStartingPresetId(null)
    }
  }

  async function createPreset(): Promise<void> {
    const name = newPresetName.trim()
    if (!name) return
    setPresetActionError(null)
    try {
      await savePresets([
        ...presets,
        {
          id: newFocusLockPresetId(),
          name,
          durationMinutes: duration,
          packages: [...selected],
          mode,
          allowQuickSettings,
          allowNotifications,
          createdAt: Date.now(),
        },
      ])
      setNewPresetName('')
      setCreatePresetOpen(false)
    } catch (reason) {
      setPresetActionError(
        reason instanceof Error ? reason.message : 'That lock mode could not be saved.',
      )
    }
  }

  /** Loads a preset into the form below so its settings can be adjusted. */
  function editPreset(preset: FocusLockPreset): void {
    setDuration(preset.durationMinutes)
    setMode(preset.mode)
    setSelected([...preset.packages])
    setAllowQuickSettings(preset.allowQuickSettings)
    setAllowNotifications(preset.allowNotifications)
    setEditingPresetId(preset.id)
    setPresetActionError(null)
  }

  async function savePresetEdit(): Promise<void> {
    if (!editingPresetId) return
    setPresetActionError(null)
    try {
      await savePresets(
        presets.map((preset) =>
          preset.id === editingPresetId
            ? {
                ...preset,
                durationMinutes: duration,
                packages: [...selected],
                mode,
                allowQuickSettings,
                allowNotifications,
              }
            : preset,
        ),
      )
      setEditingPresetId(null)
    } catch (reason) {
      setPresetActionError(
        reason instanceof Error ? reason.message : 'That lock mode could not be saved.',
      )
    }
  }

  async function deletePreset(id: string): Promise<void> {
    setPresetActionError(null)
    try {
      await savePresets(presets.filter((preset) => preset.id !== id))
      if (editingPresetId === id) setEditingPresetId(null)
    } catch (reason) {
      setPresetActionError(
        reason instanceof Error ? reason.message : 'That lock mode could not be deleted.',
      )
    }
  }

  function openScheduleEditor(id?: string): void {
    if (id) {
      router.push({ pathname: '/focus-schedule', params: { id } })
    } else {
      router.push('/focus-schedule')
    }
  }

  const page = (...children: React.ReactNode[]) => (
    <Page>
      <PageHeader title="Focus" />
      {children}
    </Page>
  )

  if (!focusLockAvailable) {
    return page(
      <Section title="Installed Android app only">
        <AppText size="sm" muted>
          Open the installed Android app to use focus mode.
        </AppText>
      </Section>,
    )
  }

  if (loading && !status.active) {
    return page(
      <View style={{ alignItems: 'center', gap: 10, paddingVertical: 60 }}>
        <ActivityIndicator size="large" color={theme.colors.accent} />
        <AppText size="sm" muted>
          Reading the focus lock…
        </AppText>
      </View>,
    )
  }

  return page(
    <View style={{ gap: 14 }}>
      {error ? (
        <Section title="Could not read the lock">
          <View style={{ gap: 9 }}>
            <AppText size="sm" color={theme.colors.dangerStrong}>
              {error}
            </AppText>
            <Button
              title="Try again"
              small
              variant="outline"
              onPress={() => void refreshFocusLock()}
            />
          </View>
        </Section>
      ) : null}

      {status.active ? (
        <ActiveLock
          status={status}
          apps={appByPackage}
          accessibilityEnabled={enabled}
          serviceConnected={connected}
          stopping={stopping}
          stopError={startError}
          onOpenSettings={() => openSettings(openFocusAccessibilitySettings)}
          onDebugStop={() => void debugStop()}
        />
      ) : (
        <>
          <AccessibilitySetup
            enabled={enabled}
            connected={connected}
            batteryIgnored={batteryIgnored}
            error={setupError}
            onRefresh={() => {
              refreshAccessibility()
              setExactAlarmsAllowed(canScheduleExactFocusAlarms())
              setBatteryIgnored(isFocusIgnoringBatteryOptimizations())
            }}
            onOpenAccessibility={() =>
              openSettings(openFocusAccessibilitySettings)
            }
            onOpenAppInfo={() => openSettings(openFocusAppSettings)}
            onOpenBattery={() => openSettings(openFocusBatteryOptimizationSettings)}
          />

          <Section title="Lock modes">
            <View style={{ gap: 10 }}>
              <AppText size="sm" muted>
                Saved combinations of timer, lock style and apps. Tap Start on
                one and the lock begins right away.
              </AppText>

              {presetsError || presetActionError ? (
                <AppText size="sm" color={theme.colors.dangerStrong}>
                  {presetActionError ?? presetsError}
                </AppText>
              ) : null}

              {presetsLoading ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <ActivityIndicator size="small" color={theme.colors.accent} />
                  <AppText size="sm" muted>
                    Reading lock modes…
                  </AppText>
                </View>
              ) : presets.length === 0 ? (
                <AppText size="sm" muted>
                  No lock modes saved yet. Set the timer and apps below, then
                  save them here.
                </AppText>
              ) : null}

              {presets.map((preset) => {
                const appsSummary =
                  preset.mode === 'blocked'
                    ? `${preset.packages.length} blocked`
                    : preset.packages.length > 0
                      ? `${preset.packages.length} allowed`
                      : 'Wortschatz only'
                return (
                  <View
                    key={preset.id}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 10,
                      borderWidth: 1,
                      borderColor:
                        editingPresetId === preset.id
                          ? rgba(theme.colors.accent, 0.5)
                          : theme.colors.border,
                      backgroundColor:
                        editingPresetId === preset.id
                          ? rgba(theme.colors.accent, 0.08)
                          : 'transparent',
                      borderRadius: 12,
                      paddingHorizontal: 11,
                      paddingVertical: 9,
                    }}
                  >
                    <LockSimple size={18} weight="fill" color={theme.colors.accent} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <AppText size="sm" weight="700" numberOfLines={1}>
                        {preset.name}
                      </AppText>
                      <AppText size="xs" muted>
                        {formatFocusDuration(preset.durationMinutes)} ·{' '}
                        {preset.mode === 'blocked' ? 'Only chosen apps' : 'Block everything'}{' '}
                        · {appsSummary}
                      </AppText>
                    </View>
                    <Button
                      title="Start"
                      small
                      variant="primary"
                      icon={<LockSimple size={14} weight="bold" />}
                      loading={startingPresetId === preset.id}
                      disabled={!enabled || startingPresetId !== null}
                      onPress={() => void startPreset(preset)}
                    />
                    <IconButton
                      size={36}
                      accessibilityLabel={`Edit lock mode ${preset.name}`}
                      icon={<PencilSimple size={16} color={theme.colors.textMuted} />}
                      onPress={() => editPreset(preset)}
                    />
                    <IconButton
                      size={36}
                      accessibilityLabel={`Delete lock mode ${preset.name}`}
                      icon={<Trash size={16} color={theme.colors.textMuted} />}
                      onPress={() => void deletePreset(preset.id)}
                    />
                  </View>
                )
              })}

              {editingPresetId ? (
                <View
                  style={{
                    gap: 8,
                    borderWidth: 1,
                    borderColor: rgba(theme.colors.accent, 0.4),
                    backgroundColor: rgba(theme.colors.accent, 0.08),
                    borderRadius: 12,
                    padding: 11,
                  }}
                >
                  <AppText size="sm" style={{ flex: 1 }}>
                    Editing “
                    {presets.find((preset) => preset.id === editingPresetId)?.name ?? 'lock mode'}
                    ” — adjust the settings below, then save.
                  </AppText>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <Button
                      title="Save changes"
                      small
                      variant="primary"
                      style={{ flex: 1 }}
                      onPress={() => void savePresetEdit()}
                    />
                    <Button
                      title="Cancel"
                      small
                      variant="ghost"
                      style={{ flex: 1 }}
                      onPress={() => setEditingPresetId(null)}
                    />
                  </View>
                </View>
              ) : (
                <Button
                  title="Save as lock mode"
                  small
                  variant="outline"
                  icon={<Plus size={15} weight="bold" />}
                  onPress={() => {
                    setPresetActionError(null)
                    setCreatePresetOpen(true)
                  }}
                />
              )}

              {!enabled ? (
                <AppText size="xs" muted>
                  Turn on the accessibility service above to start a lock mode.
                </AppText>
              ) : null}
            </View>
          </Section>

          <Section title="Lock style">
            <View style={{ gap: 10 }}>
              <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                <Chip
                  label="Block everything"
                  active={mode === 'allowed'}
                  onPress={() => setMode('allowed')}
                />
                <Chip
                  label="Only chosen apps"
                  active={mode === 'blocked'}
                  onPress={() => setMode('blocked')}
                />
              </View>
              <AppText size="sm" muted>
                {mode === 'allowed'
                  ? 'Everything is blocked except Wortschatz and the apps you choose.'
                  : 'Only the apps you choose are blocked. Everything else stays usable.'}
              </AppText>
            </View>
          </Section>

          <Section title="Timer">
            <View style={{ gap: 12 }}>
              <DurationField minutes={duration} onChange={setDuration} />
            </View>
          </Section>

          <Section title={mode === 'allowed' ? 'Allowed apps' : 'Blocked apps'}>
            <View style={{ gap: 10 }}>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 10,
                  borderWidth: 1,
                  borderColor: rgba(theme.colors.accent, 0.35),
                  backgroundColor: rgba(theme.colors.accent, 0.1),
                  borderRadius: 12,
                  paddingHorizontal: 11,
                  paddingVertical: 9,
                }}
              >
                <LockSimple
                  size={18}
                  weight="fill"
                  color={theme.colors.accent}
                />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <AppText size="sm" weight="600">
                    Wortschatz
                  </AppText>
                </View>
                <Badge>{mode === 'allowed' ? 'Built in' : 'Never blocked'}</Badge>
              </View>

              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 10,
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                  borderRadius: 12,
                  paddingHorizontal: 11,
                  paddingVertical: 9,
                }}
              >
                <LockSimple size={18} weight="fill" color={theme.colors.textMuted} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <AppText size="sm" weight="600" muted>
                    Settings, stores & launchers
                  </AppText>
                </View>
                <Badge>Always blocked</Badge>
              </View>

              {selectedApps.length > 0 ? (
                // Homescreen-style icon grid: squircle app icons with labels;
                // tapping a tile (or its × badge) removes the app.
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                  {selectedApps.map((app) => (
                    <Pressable
                      key={app.packageName}
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${app.label}`}
                      onPress={() => toggleApp(app.packageName)}
                      style={({ pressed }) => ({
                        width: 64,
                        alignItems: 'center',
                        gap: 5,
                        opacity: pressed ? 0.7 : 1,
                      })}
                    >
                      <View>
                        <View
                          style={{
                            width: 48,
                            height: 48,
                            borderRadius: 13,
                            overflow: 'hidden',
                            backgroundColor: theme.colors.surface2,
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          {app.icon ? (
                            <Image
                              source={{ uri: app.icon }}
                              style={{ width: 48, height: 48 }}
                            />
                          ) : (
                            <AppText size="lg" weight="700" muted>
                              {app.label.slice(0, 1).toUpperCase()}
                            </AppText>
                          )}
                        </View>
                        <View
                          style={{
                            position: 'absolute',
                            top: -4,
                            right: -4,
                            width: 18,
                            height: 18,
                            borderRadius: 9,
                            backgroundColor: theme.colors.text,
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          <X size={10} weight="bold" color={theme.colors.surface} />
                        </View>
                      </View>
                      <AppText
                        size="xs"
                        muted
                        numberOfLines={1}
                        style={{ alignSelf: 'stretch', textAlign: 'center' }}
                      >
                        {app.label}
                      </AppText>
                    </Pressable>
                  ))}
                </View>
              ) : null}

              <Button
                title={
                  mode === 'blocked'
                    ? selectedApps.length > 0
                      ? 'Edit blocked apps'
                      : 'Choose apps to block'
                    : selectedApps.length > 0
                      ? 'Edit allowed apps'
                      : 'Choose allowed apps'
                }
                small
                variant="outline"
                icon={<AppWindow size={16} weight="bold" />}
                onPress={() => setPickerOpen(true)}
              />
            </View>
          </Section>

          {mode === 'allowed' ? (
            <Section title="System access">
              <View style={{ gap: 10 }}>
                <Toggle
                  label="Quick settings panel"
                  checked={allowQuickSettings}
                  onChange={setAllowQuickSettings}
                />
                <AppText size="xs" muted>
                  Wi-Fi, Bluetooth, flashlight and the other Android toggles in the
                  pull-down menu.
                </AppText>
                <Toggle
                  label="Notification shade"
                  checked={allowNotifications}
                  onChange={setAllowNotifications}
                />
                <AppText size="xs" muted>
                  Android has one shade for notifications and quick settings, so
                  it stays reachable while either is allowed, and collapses when
                  both are off. Emergency calling always stays available.
                </AppText>
              </View>
            </Section>
          ) : null}

          {/* The edit banner lives in the Lock modes section far above; this
              bar sits right after the last editable section so saving does
              not mean scrolling back up. */}
          {editingPresetId ? (
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Button
                title="Save changes"
                variant="primary"
                style={{ flex: 1 }}
                onPress={() => void savePresetEdit()}
              />
              <Button
                title="Cancel"
                variant="outline"
                style={{ flex: 1 }}
                onPress={() => setEditingPresetId(null)}
              />
            </View>
          ) : null}

          <FocusSchedulesSection
            schedules={schedules}
            loading={schedulesLoading}
            error={schedulesError ?? scheduleActionError}
            exactAlarmsAllowed={exactAlarmsAllowed}
            accessibilityEnabled={enabled}
            onAdd={() => openScheduleEditor()}
            onEdit={openScheduleEditor}
            onToggle={(id, next) => void toggleSchedule(id, next)}
            onDelete={(id) => void deleteSchedule(id)}
            onAllowExactAlarms={() =>
              openSettings(openFocusExactAlarmSettings)
            }
            onRetry={() => void reloadSchedules()}
          />

          <Button
            title={`Start ${formatFocusDuration(duration)} focus lock`}
            variant="primary"
            full
            icon={<LockSimple size={18} weight="bold" />}
            disabled={!enabled}
            onPress={() => {
              setStartError(null)
              setConfirmOpen(true)
            }}
          />
          {enabled && !connected ? (
            <AppText size="xs" muted center>
              Waiting for the focus service.
            </AppText>
          ) : null}
        </>
      )}
    </View>,

    <FocusAppPicker
      visible={pickerOpen}
      title={mode === 'blocked' ? 'Blocked apps' : 'Allowed apps'}
      apps={apps}
      selected={selected}
      loading={appsLoading}
      error={appsError}
      onToggle={toggleApp}
      onClose={() => setPickerOpen(false)}
      onRetry={() => {
        setAppsLoading(true)
        setAppsError(null)
        void loadApps()
      }}
    />,

    <Dialog
      visible={confirmOpen}
      onClose={() => {
        if (!starting) setConfirmOpen(false)
      }}
      title="Start a strict focus lock?"
      description={
        mode === 'blocked'
          ? `For ${formatFocusDuration(duration)}, only the ${selected.length} chosen app${
              selected.length === 1 ? '' : 's'
            } will be blocked — plus Settings, app stores and launchers, always. Everything else stays usable. It cannot be ended early.`
          : `For ${formatFocusDuration(duration)}, only Wortschatz${
              selected.length > 0
                ? ` and ${selected.length} selected app${selected.length === 1 ? '' : 's'}`
                : ''
            } will be reachable. It cannot be ended early.${
              allowQuickSettings && allowNotifications
                ? ''
                : allowQuickSettings || allowNotifications
                  ? ' The Android shade stays reachable while either quick settings or notifications is allowed — Android uses one shade for both.'
                  : ' The Android quick-settings shade and notifications are also blocked.'
            }`
      }
      footer={
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Button
            title="Cancel"
            variant="ghost"
            full
            style={{ flex: 1 }}
            disabled={starting}
            onPress={() => setConfirmOpen(false)}
          />
          <Button
            title="Start lock"
            variant="primary"
            full
            loading={starting}
            style={{ flex: 1 }}
            onPress={() => void start()}
          />
        </View>
      }
    >
      <View
        style={{
          marginTop: 14,
          gap: 7,
          borderWidth: 1,
          borderColor: rgba(theme.colors.warningStrong, 0.4),
          backgroundColor: rgba(theme.colors.warningStrong, 0.1),
          borderRadius: 12,
          padding: 11,
        }}
      >
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
          <WarningCircle
            size={18}
            weight="fill"
            color={theme.colors.warningStrong}
            style={{ marginTop: 1 }}
          />
          <AppText size="xs" style={{ flex: 1 }}>
            {mode === 'blocked'
              ? 'Chosen apps are blocked, and Settings cannot be opened to switch the lock off. Emergency calls stay available.'
              : 'Home, Recents and unselected apps are blocked. Emergency calls stay available.'}
          </AppText>
        </View>
        {startError ? (
          <AppText size="xs" color={theme.colors.dangerStrong}>
            {startError}
          </AppText>
        ) : null}
      </View>
    </Dialog>,

    <Dialog
      visible={createPresetOpen}
      onClose={() => setCreatePresetOpen(false)}
      title="New lock mode"
      description={`Saves the settings currently shown: ${formatFocusDuration(duration)}, ${
        mode === 'blocked' ? 'only chosen apps blocked' : 'block everything else'
      }, ${selected.length} picked app${selected.length === 1 ? '' : 's'}. Tap the mode later to start it instantly.`}
      footer={
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Button
            title="Cancel"
            variant="ghost"
            full
            style={{ flex: 1 }}
            onPress={() => setCreatePresetOpen(false)}
          />
          <Button
            title="Save mode"
            variant="primary"
            full
            style={{ flex: 1 }}
            disabled={!newPresetName.trim()}
            onPress={() => void createPreset()}
          />
        </View>
      }
    >
      <View style={{ marginTop: 14 }}>
        <Input
          label="Mode name"
          value={newPresetName}
          onChangeText={setNewPresetName}
          placeholder="e.g. Deep work, Evening wind-down"
          maxLength={40}
        />
      </View>
    </Dialog>,
  )
}

function AccessibilitySetup({
  enabled,
  connected,
  batteryIgnored,
  error,
  onRefresh,
  onOpenAccessibility,
  onOpenAppInfo,
  onOpenBattery,
}: {
  enabled: boolean
  connected: boolean
  batteryIgnored: boolean
  error: string | null
  onRefresh: () => void
  onOpenAccessibility: () => void
  onOpenAppInfo: () => void
  onOpenBattery: () => void
}) {
  const { theme } = useApp()

  const batteryHint = enabled && !batteryIgnored ? (
    <Section title="Battery optimisation">
      <View style={{ gap: 9 }}>
        <AppText size="sm" muted>
          Some phones kill long-running locks to save battery, which silently
          pauses blocking. Exempt Wortschatz from battery optimisation so a
          lock keeps protecting until its timer ends.
        </AppText>
        <Button title="Allow background running" small variant="outline" onPress={onOpenBattery} />
      </View>
    </Section>
  ) : null

  if (enabled && connected) {
    return (
      <>
        <Section title="Accessibility service">
          <View style={{ gap: 9 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
              <CheckCircle
                size={21}
                weight="fill"
                color={theme.colors.successStrong}
              />
              <View style={{ flex: 1, minWidth: 0 }}>
                <AppText size="sm" weight="600">
                  Focus Lock is ready
                </AppText>
              </View>
            </View>
            <Button title="Check again" small variant="ghost" onPress={onRefresh} />
          </View>
        </Section>
        {batteryHint}
      </>
    )
  }

  if (enabled && !connected) {
    return (
      <>
      <Section title="Service not connected">
        <View style={{ gap: 10 }}>
          <View style={{ flexDirection: 'row', gap: 9, alignItems: 'flex-start' }}>
            <WarningCircle
              size={20}
              weight="fill"
              color={theme.colors.warningStrong}
              style={{ marginTop: 1 }}
            />
            <AppText size="sm" style={{ flex: 1 }}>
              Android has not connected the focus service yet.
            </AppText>
          </View>
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            <Button
              title="Open accessibility settings"
              small
              variant="primary"
              onPress={onOpenAccessibility}
            />
            <Button title="Check again" small variant="outline" onPress={onRefresh} />
          </View>
          <AppText size="xs" muted>
            If the service stays disconnected after a long lock, turn
            Wortschatz off and on again in Accessibility settings, then come
            back and tap “Check again”.
          </AppText>
          {error ? (
            <AppText size="xs" color={theme.colors.dangerStrong}>
              {error}
            </AppText>
          ) : null}
        </View>
      </Section>
      {batteryHint}
      </>
    )
  }

  return (
    <Section title="Accessibility service is off">
      <View style={{ gap: 10 }}>
        {error ? (
          <AppText size="xs" color={theme.colors.dangerStrong}>
            {error}
          </AppText>
        ) : null}
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          <Button
            title="Open accessibility settings"
            small
            variant="primary"
            onPress={onOpenAccessibility}
          />
          <Button title="App info" small variant="outline" onPress={onOpenAppInfo} />
        </View>
      </View>
    </Section>
  )
}

function ActiveLock({
  status,
  apps,
  accessibilityEnabled,
  serviceConnected,
  stopping,
  stopError,
  onOpenSettings,
  onDebugStop,
}: {
  status: FocusLockStatus
  apps: Map<string, FocusLockApp>
  accessibilityEnabled: boolean
  serviceConnected: boolean
  stopping: boolean
  stopError: string | null
  onOpenSettings: () => void
  onDebugStop: () => void
}) {
  const { theme } = useApp()
  const remaining = status.remainingMs
  const total =
    status.startedAt !== null && status.endsAt !== null
      ? Math.max(1, status.endsAt - status.startedAt)
      : 0
  const elapsed = total > 0 ? Math.max(0, total - remaining) : 0
  const progress = total > 0 ? Math.min(1, elapsed / total) : 0
  const allowed = status.allowedPackages.map(
    (packageName) =>
      apps.get(packageName) ?? {
        packageName,
        label: packageName,
        icon: null,
      },
  )
  const blocked = !accessibilityEnabled || !serviceConnected

  return (
    <>
      <Section title="Focus lock is running">
        <View style={{ gap: 10, alignItems: 'center' }}>
          <AppText
            size="3xl"
            weight="700"
            color={theme.colors.accentStrong}
            style={{ fontVariant: ['tabular-nums'] }}
          >
            {formatFocusRemaining(remaining)}
          </AppText>
          <AppText size="sm" muted center>
            Ends at {formatFocusClock(status.endsAt)}
            {status.startedAt !== null
              ? ` · started at ${formatFocusClock(status.startedAt)}`
              : ''}
          </AppText>
          <AppText size="xs" muted center>
            {status.mode === 'blocked'
              ? 'Only the chosen apps are blocked'
              : `Quick settings ${status.allowQuickSettings ? 'allowed' : 'blocked'} · Notifications ${status.allowNotifications ? 'allowed' : 'blocked'}`}
          </AppText>
          <View
            style={{
              alignSelf: 'stretch',
              height: 6,
              borderRadius: 999,
              backgroundColor: rgba(theme.colors.accent, 0.18),
              overflow: 'hidden',
              marginTop: 2,
            }}
          >
            <View
              style={{
                width: `${Math.max(2, progress * 100)}%`,
                height: 6,
                borderRadius: 999,
                backgroundColor: theme.colors.accent,
              }}
            />
          </View>
        </View>
      </Section>

      {blocked ? (
        <Section title="Blocking is paused">
          <View style={{ gap: 9 }}>
            <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
              <WarningCircle
                size={19}
                weight="fill"
                color={theme.colors.dangerStrong}
                style={{ marginTop: 1 }}
              />
              <AppText size="sm" style={{ flex: 1 }}>
                {accessibilityEnabled
                  ? 'The focus service is not connected.'
                  : 'The accessibility service is off.'}
              </AppText>
            </View>
            {accessibilityEnabled ? (
              <AppText size="xs" muted>
                If this keeps happening after a long lock, turn Wortschatz off
                and on again in Accessibility settings.
              </AppText>
            ) : null}
            <Button
              title="Open accessibility settings"
              small
              variant="primary"
              onPress={onOpenSettings}
            />
          </View>
        </Section>
      ) : null}

      <Section title={status.mode === 'blocked' ? 'Blocked apps' : 'Allowed apps'}>
        <View style={{ gap: 8 }}>
          <AllowedRow
            label="Wortschatz"
            icon={null}
            accent
            blocked={status.mode === 'blocked' ? false : undefined}
            neverBlocked={status.mode === 'blocked'}
          />
          {status.mode === 'blocked' ? (
            <AllowedRow
              label="Settings, stores & launchers"
              icon={null}
              blocked
            />
          ) : null}
          {allowed.map((app) => (
            <AllowedRow
              key={app.packageName}
              label={app.label}
              detail={app.packageName}
              icon={app.icon}
              blocked={status.mode === 'blocked'}
            />
          ))}
        </View>
      </Section>

      {__DEV__ ? (
        <Section title="Debug">
          <View style={{ gap: 8 }}>
            {stopError ? (
              <AppText size="xs" color={theme.colors.dangerStrong}>
                {stopError}
              </AppText>
            ) : null}
            <Button
              title="End lock now (debug only)"
              small
              variant="danger"
              loading={stopping}
              onPress={onDebugStop}
            />
          </View>
        </Section>
      ) : null}
    </>
  )
}

function AllowedRow({
  label,
  detail,
  icon,
  accent = false,
  blocked = false,
  neverBlocked = false,
}: {
  label: string
  detail?: string
  icon: string | null
  accent?: boolean
  /** Trailing marker shows a blocked app instead of an allowed one. */
  blocked?: boolean
  /** Wortschatz row in selective mode: always allowed, never blocked. */
  neverBlocked?: boolean
}) {
  const { theme } = useApp()
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        borderWidth: 1,
        borderColor: accent
          ? rgba(theme.colors.accent, 0.35)
          : theme.colors.border,
        backgroundColor: accent
          ? rgba(theme.colors.accent, 0.1)
          : 'transparent',
        borderRadius: 11,
        paddingHorizontal: 10,
        paddingVertical: 8,
      }}
    >
      <View
        style={{
          width: 32,
          height: 32,
          borderRadius: 9,
          overflow: 'hidden',
          backgroundColor: theme.colors.surface2,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {icon ? (
          <Image source={{ uri: icon }} style={{ width: 32, height: 32 }} />
        ) : (
          <LockSimple size={16} weight="fill" color={theme.colors.accent} />
        )}
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <AppText size="sm" weight="600" numberOfLines={1}>
          {label}
        </AppText>
        {detail ? (
          <AppText size="xs" muted numberOfLines={1}>
            {detail}
          </AppText>
        ) : null}
      </View>
      {blocked ? (
        <XCircle size={18} weight="fill" color={theme.colors.dangerStrong} />
      ) : (
        <CheckCircle
          size={18}
          weight="fill"
          color={neverBlocked ? theme.colors.accentStrong : theme.colors.successStrong}
        />
      )}
    </View>
  )
}

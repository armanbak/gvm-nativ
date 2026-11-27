import { useCallback, useEffect, useMemo, useState } from 'react'
import { ActivityIndicator, Image, View } from 'react-native'
import { router, useFocusEffect } from 'expo-router'
import {
  AppWindow,
  CheckCircle,
  LockSimple,
  WarningCircle,
  X,
} from 'phosphor-react-native'
import {
  canScheduleExactFocusAlarms,
  listFocusApps,
  openFocusAccessibilitySettings,
  openFocusAppSettings,
  openFocusExactAlarmSettings,
  type FocusLockApp,
  type FocusLockStatus,
} from '../../../modules/focus-lock/src/FocusLockModule'
import { useApp } from '@/state/app-provider'
import { rgba } from '@/theme/tokens'
import { Page, PageHeader, Section } from '@/components/ui/layout'
import { AppText } from '@/components/ui/text'
import { Button, Chip } from '@/components/ui/button'
import { Dialog } from '@/components/ui/overlay'
import {
  focusLockAvailable,
  formatFocusClock,
  formatFocusDuration,
  formatFocusRemaining,
  refreshFocusLock,
  startFocusLockSession,
  stopFocusLockSession,
  useFocusAccessibility,
  useFocusLock,
  useFocusSchedules,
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
  const [apps, setApps] = useState<FocusLockApp[]>([])
  const [appsLoading, setAppsLoading] = useState(true)
  const [appsError, setAppsError] = useState<string | null>(null)
  const [selected, setSelected] = useState<string[]>([])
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
      void refreshFocusLock()
      void reloadSchedules()
    }, [refreshAccessibility, reloadSchedules]),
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
      await startFocusLockSession(duration, selected)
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
            error={setupError}
            onRefresh={() => {
              refreshAccessibility()
              setExactAlarmsAllowed(canScheduleExactFocusAlarms())
            }}
            onOpenAccessibility={() =>
              openSettings(openFocusAccessibilitySettings)
            }
            onOpenAppInfo={() => openSettings(openFocusAppSettings)}
          />

          <Section title="Timer">
            <View style={{ gap: 12 }}>
              <DurationField minutes={duration} onChange={setDuration} />
            </View>
          </Section>

          <Section title="Allowed apps">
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
                <Chip label="Built in" active />
              </View>

              {selectedApps.length > 0 ? (
                <View
                  style={{
                    flexDirection: 'row',
                    flexWrap: 'wrap',
                    gap: 6,
                  }}
                >
                  {selectedApps.map((app) => (
                    <Chip
                      key={app.packageName}
                      label={app.label}
                      icon={
                        <X
                          size={11}
                          color={theme.colors.accentStrong}
                          weight="bold"
                        />
                      }
                      active
                      onPress={() => toggleApp(app.packageName)}
                    />
                  ))}
                </View>
              ) : null}

              <Button
                title={
                  selectedApps.length > 0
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
      description={`For ${formatFocusDuration(duration)}, only Wortschatz${
        selected.length > 0
          ? ` and ${selected.length} selected app${selected.length === 1 ? '' : 's'}`
          : ''
      } will be reachable. It cannot be ended early.`}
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
            Home, Recents and unselected apps are blocked. Emergency calls stay
            available.
          </AppText>
        </View>
        {startError ? (
          <AppText size="xs" color={theme.colors.dangerStrong}>
            {startError}
          </AppText>
        ) : null}
      </View>
    </Dialog>,
  )
}

function AccessibilitySetup({
  enabled,
  connected,
  error,
  onRefresh,
  onOpenAccessibility,
  onOpenAppInfo,
}: {
  enabled: boolean
  connected: boolean
  error: string | null
  onRefresh: () => void
  onOpenAccessibility: () => void
  onOpenAppInfo: () => void
}) {
  const { theme } = useApp()

  if (enabled && connected) {
    return (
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
    )
  }

  if (enabled && !connected) {
    return (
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
          {error ? (
            <AppText size="xs" color={theme.colors.dangerStrong}>
              {error}
            </AppText>
          ) : null}
        </View>
      </Section>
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
            <Button
              title="Open accessibility settings"
              small
              variant="primary"
              onPress={onOpenSettings}
            />
          </View>
        </Section>
      ) : null}

      <Section title="Allowed apps">
        <View style={{ gap: 8 }}>
          <AllowedRow
            label="Wortschatz"
            icon={null}
            accent
          />
          {allowed.map((app) => (
            <AllowedRow
              key={app.packageName}
              label={app.label}
              detail={app.packageName}
              icon={app.icon}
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
}: {
  label: string
  detail?: string
  icon: string | null
  accent?: boolean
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
      <CheckCircle
        size={18}
        weight="fill"
        color={theme.colors.successStrong}
      />
    </View>
  )
}

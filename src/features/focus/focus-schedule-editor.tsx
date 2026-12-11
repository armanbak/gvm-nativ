import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, BackHandler, View } from 'react-native'
import { router } from 'expo-router'
import { AppWindow, CheckCircle, X } from 'phosphor-react-native'
import { useApp } from '@/state/app-provider'
import { rgba } from '@/theme/tokens'
import { StackPage } from '@/components/ui/stack-page'
import { Dialog } from '@/components/ui/overlay'
import { Section } from '@/components/ui/layout'
import { AppText } from '@/components/ui/text'
import { Button, Chip } from '@/components/ui/button'
import { Toggle } from '@/components/ui/field'
import {
  focusLockAvailable,
  formatFocusDuration,
  focusScheduleDurationMinutes,
  listFocusApps,
  useFocusSchedules,
  type FocusLockApp,
  type FocusSchedule,
} from './focus-lock'
import { FocusAppPicker } from './focus-app-picker'
import { TimeOfDayField } from './focus-time-fields'

const DAYS = [
  { value: 1, label: 'Mon' },
  { value: 2, label: 'Tue' },
  { value: 3, label: 'Wed' },
  { value: 4, label: 'Thu' },
  { value: 5, label: 'Fri' },
  { value: 6, label: 'Sat' },
  { value: 7, label: 'Sun' },
] as const

function newScheduleId(): string {
  return `schedule-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 8)}`
}

function goBackToFocus(): void {
  if (router.canGoBack()) router.back()
  else router.replace('/focus')
}

function scheduleSnapshot(
  startMinutes: number,
  endMinutes: number,
  days: number[],
  enabled: boolean,
  allowedPackages: string[],
): string {
  return JSON.stringify({
    startMinutes,
    endMinutes,
    days: [...days].sort((a, b) => a - b),
    enabled,
    allowedPackages: [...allowedPackages].sort(),
  })
}

/** Create or edit one recurring focus window. */
export function FocusScheduleEditor({ id }: { id?: string }) {
  const { theme } = useApp()
  const { schedules, loading, error: schedulesError, reload, save } =
    useFocusSchedules()
  const [startMinutes, setStartMinutes] = useState(9 * 60)
  const [endMinutes, setEndMinutes] = useState(12 * 60)
  const [days, setDays] = useState<number[]>([1, 2, 3, 4, 5])
  const [enabled, setEnabled] = useState(true)
  const [allowedPackages, setAllowedPackages] = useState<string[]>([])
  const [apps, setApps] = useState<FocusLockApp[]>([])
  const [appsLoading, setAppsLoading] = useState(true)
  const [appsError, setAppsError] = useState<string | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [baseline, setBaseline] = useState<string | null>(null)
  const [confirmLeave, setConfirmLeave] = useState(false)
  const initialized = useRef(false)
  const missing = id !== undefined && !loading && !schedules.some((s) => s.id === id)

  useEffect(() => {
    if (initialized.current || loading) return
    if (!id) {
      initialized.current = true
      const timer = setTimeout(
        () => setBaseline(scheduleSnapshot(9 * 60, 12 * 60, [1, 2, 3, 4, 5], true, [])),
        0,
      )
      return () => clearTimeout(timer)
    }
    const existing = schedules.find((schedule) => schedule.id === id)
    if (!existing) return
    // Deferred so the native read does not cascade into the first paint.
    const timer = setTimeout(() => {
      if (initialized.current) return
      initialized.current = true
      setStartMinutes(existing.startMinutes)
      setEndMinutes(existing.endMinutes)
      setDays(existing.days)
      setEnabled(existing.enabled)
      setAllowedPackages(existing.allowedPackages)
      setBaseline(
        scheduleSnapshot(
          existing.startMinutes,
          existing.endMinutes,
          existing.days,
          existing.enabled,
          existing.allowedPackages,
        ),
      )
    }, 0)
    return () => clearTimeout(timer)
  }, [id, loading, schedules])

  const loadApps = useCallback(async () => {
    if (!focusLockAvailable) return
    setAppsLoading(true)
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
    const timer = setTimeout(() => void loadApps(), 0)
    return () => clearTimeout(timer)
  }, [loadApps])

  const appByPackage = useMemo(
    () => new Map(apps.map((app) => [app.packageName, app])),
    [apps],
  )
  const selectedApps = allowedPackages.map(
    (packageName) =>
      appByPackage.get(packageName) ?? {
        packageName,
        label: packageName,
        icon: null,
      },
  )
  const duration = focusScheduleDurationMinutes({ startMinutes, endMinutes })
  const overnight = endMinutes <= startMinutes

  const dirty =
    baseline !== null &&
    scheduleSnapshot(startMinutes, endMinutes, days, enabled, allowedPackages) !== baseline
  const dirtyRef = useRef(false)
  // eslint-disable-next-line react-hooks/refs -- latest dirtiness for the back handler
  dirtyRef.current = dirty

  function leave(): void {
    if (dirtyRef.current) {
      setConfirmLeave(true)
      return
    }
    goBackToFocus()
  }

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!dirtyRef.current) return false
      setConfirmLeave(true)
      return true
    })
    return () => subscription.remove()
  }, [])

  function toggleApp(packageName: string): void {
    setAllowedPackages((current) =>
      current.includes(packageName)
        ? current.filter((item) => item !== packageName)
        : [...current, packageName],
    )
  }

  function toggleDay(day: number): void {
    setDays((current) =>
      current.includes(day)
        ? current.filter((item) => item !== day)
        : [...current, day].sort((a, b) => a - b),
    )
  }

  async function submit(): Promise<void> {
    if (saving || days.length === 0) return
    setSaving(true)
    setSaveError(null)
    try {
      const schedule: FocusSchedule = {
        id: id ?? newScheduleId(),
        startMinutes,
        endMinutes,
        days,
        enabled,
        allowedPackages,
      }
      const next = id
        ? schedules.map((item) => (item.id === id ? schedule : item))
        : [...schedules, schedule]
      await save(next)
      goBackToFocus()
    } catch (reason) {
      setSaveError(
        reason instanceof Error
          ? reason.message
          : 'The schedule could not be saved.',
      )
    } finally {
      setSaving(false)
    }
  }

  if (!focusLockAvailable) {
    return (
      <StackPage title="Focus schedule" showSettings={false}>
        <Section>
          <AppText size="sm" muted>
            Not available in this build.
          </AppText>
        </Section>
      </StackPage>
    )
  }

  if (loading) {
    return (
      <StackPage title={id ? 'Edit schedule' : 'New schedule'} showSettings={false}>
        <View style={{ alignItems: 'center', gap: 10, paddingVertical: 60 }}>
          <ActivityIndicator size="large" color={theme.colors.accent} />
          <AppText size="sm" muted>
            Reading the schedule…
          </AppText>
        </View>
      </StackPage>
    )
  }

  if (missing) {
    return (
      <StackPage title="Focus schedule" showSettings={false}>
        <Section title="Schedule not found">
          <View style={{ gap: 10 }}>
            <AppText size="sm" muted>
              This schedule was deleted.
            </AppText>
            <Button title="Back to focus" variant="primary" onPress={goBackToFocus} />
          </View>
        </Section>
      </StackPage>
    )
  }

  return (
    <StackPage
      title={id ? 'Edit schedule' : 'New schedule'}
      showSettings={false}
      onBackPress={leave}
    >
      <View style={{ gap: 14 }}>
        {schedulesError ? (
          <Section title="Could not read the schedules">
            <View style={{ gap: 8 }}>
              <AppText size="sm" color={theme.colors.dangerStrong}>
                {schedulesError}
              </AppText>
              <Button title="Try again" small variant="outline" onPress={() => void reload()} />
            </View>
          </Section>
        ) : null}

        <Section title="Time window">
          <View style={{ gap: 12 }}>
            <TimeOfDayField
              label="Starts"
              minutes={startMinutes}
              onChange={setStartMinutes}
            />
            <TimeOfDayField
              label="Ends"
              minutes={endMinutes}
              onChange={setEndMinutes}
            />
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 7,
                borderWidth: 1,
                borderColor: rgba(theme.colors.accent, 0.28),
                backgroundColor: rgba(theme.colors.accent, 0.07),
                borderRadius: theme.radius.control,
                paddingHorizontal: 10,
                paddingVertical: 8,
              }}
            >
              <CheckCircle size={17} weight="fill" color={theme.colors.accent} />
              <AppText size="sm" weight="600" style={{ flex: 1 }}>
                {formatFocusDuration(duration)} of focus
              </AppText>
              {overnight ? (
                <AppText size="xs" muted>
                  Ends next day
                </AppText>
              ) : null}
            </View>
          </View>
        </Section>

        <Section title="Repeat">
          <View style={{ gap: 10 }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {DAYS.map((day) => (
                <Chip
                  key={day.value}
                  label={day.label}
                  active={days.includes(day.value)}
                  onPress={() => toggleDay(day.value)}
                />
              ))}
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              <Button
                title="Every day"
                small
                variant="outline"
                onPress={() => setDays([1, 2, 3, 4, 5, 6, 7])}
              />
              <Button
                title="Weekdays"
                small
                variant="outline"
                onPress={() => setDays([1, 2, 3, 4, 5])}
              />
              <Button
                title="Weekends"
                small
                variant="outline"
                onPress={() => setDays([6, 7])}
              />
            </View>
            {days.length === 0 ? (
              <AppText size="xs" color={theme.colors.dangerStrong}>
                Pick at least one day.
              </AppText>
            ) : null}
          </View>
        </Section>

        <Section title="Allowed apps">
          <View style={{ gap: 10 }}>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 9,
                borderWidth: 1,
                borderColor: rgba(theme.colors.accent, 0.32),
                backgroundColor: rgba(theme.colors.accent, 0.08),
                borderRadius: theme.radius.control,
                paddingHorizontal: 10,
                paddingVertical: 8,
              }}
            >
              <CheckCircle size={18} weight="fill" color={theme.colors.accent} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <AppText size="sm" weight="600">
                  Wortschatz
                </AppText>
              </View>
              <Chip label="Built in" active />
            </View>

            {selectedApps.length > 0 ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {selectedApps.map((app) => (
                  <Chip
                    key={app.packageName}
                    label={app.label}
                    active
                    icon={
                      <X
                        size={11}
                        color={theme.colors.accentStrong}
                        weight="bold"
                      />
                    }
                    onPress={() => toggleApp(app.packageName)}
                  />
                ))}
              </View>
            ) : null}

            <Button
              title={
                selectedApps.length > 0 ? 'Edit allowed apps' : 'Choose allowed apps'
              }
              small
              variant="outline"
              icon={<AppWindow size={16} weight="bold" />}
              onPress={() => setPickerOpen(true)}
            />
          </View>
        </Section>

        <Section title="Status">
          <Toggle
            label="Schedule enabled"
            checked={enabled}
            onChange={setEnabled}
          />
        </Section>

        {appsError ? (
          <Section title="Installed apps">
            <View style={{ gap: 8 }}>
              <AppText size="sm" color={theme.colors.dangerStrong}>
                {appsError}
              </AppText>
              <Button title="Try again" small variant="outline" onPress={() => void loadApps()} />
            </View>
          </Section>
        ) : null}

        {saveError ? (
          <AppText size="sm" color={theme.colors.dangerStrong}>
            {saveError}
          </AppText>
        ) : null}

        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Button
            title="Cancel"
            variant="outline"
            style={{ flex: 1 }}
            disabled={saving}
            onPress={leave}
          />
          <Button
            title={id ? 'Save schedule' : 'Add schedule'}
            variant="primary"
            style={{ flex: 1 }}
            loading={saving}
            disabled={days.length === 0}
            onPress={() => void submit()}
          />
        </View>
      </View>

      <FocusAppPicker
        visible={pickerOpen}
        apps={apps}
        selected={allowedPackages}
        loading={appsLoading}
        error={appsError}
        onToggle={toggleApp}
        onClose={() => setPickerOpen(false)}
        onRetry={() => void loadApps()}
      />

      <Dialog
        visible={confirmLeave}
        onClose={() => setConfirmLeave(false)}
        title="Discard changes?"
        description="This schedule has unsaved edits."
        footer={
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button
              title="Keep editing"
              variant="outline"
              style={{ flex: 1 }}
              onPress={() => setConfirmLeave(false)}
            />
            <Button
              title="Discard"
              variant="danger"
              style={{ flex: 1 }}
              onPress={() => {
                setConfirmLeave(false)
                goBackToFocus()
              }}
            />
          </View>
        }
      />
    </StackPage>
  )
}

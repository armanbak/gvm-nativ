import { useState } from 'react'
import { ActivityIndicator, Pressable, Switch, View } from 'react-native'
import {
  Clock,
  PencilSimple,
  Plus,
  Timer,
  Trash,
  WarningCircle,
} from 'phosphor-react-native'
import { useApp } from '@/state/app-provider'
import { rgba } from '@/theme/tokens'
import { Section } from '@/components/ui/layout'
import { AppText } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/overlay'
import type { FocusSchedule } from '../../../modules/focus-lock/src/FocusLockModule'
import {
  formatFocusNextRun,
  formatFocusScheduleDays,
  formatFocusScheduleRange,
  focusScheduleDurationMinutes,
  formatFocusDuration,
} from './focus-lock'

/** Recurring focus windows that start a strict lock on their own. */
export function FocusSchedulesSection({
  schedules,
  loading,
  error,
  exactAlarmsAllowed,
  accessibilityEnabled,
  onAdd,
  onEdit,
  onToggle,
  onDelete,
  onAllowExactAlarms,
  onRetry,
}: {
  schedules: FocusSchedule[]
  loading: boolean
  error: string | null
  exactAlarmsAllowed: boolean
  accessibilityEnabled: boolean
  onAdd: () => void
  onEdit: (id: string) => void
  onToggle: (id: string, enabled: boolean) => void
  onDelete: (id: string) => void
  onAllowExactAlarms: () => void
  onRetry: () => void
}) {
  const { theme } = useApp()
  const [pendingDelete, setPendingDelete] = useState<FocusSchedule | null>(null)

  return (
    <Section
      title="Schedules"
      actions={
        <Button
          title="Add"
          variant="ghost"
          small
          icon={<Plus size={14} weight="bold" />}
          onPress={onAdd}
        />
      }
    >
      <View style={{ gap: 10 }}>
        {!accessibilityEnabled ? (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'flex-start',
              gap: 8,
              borderWidth: 1,
              borderColor: rgba(theme.colors.warningStrong, 0.38),
              backgroundColor: rgba(theme.colors.warningStrong, 0.1),
              borderRadius: theme.radius.control,
              padding: 10,
            }}
          >
            <WarningCircle
              size={17}
              weight="fill"
              color={theme.colors.warningStrong}
              style={{ marginTop: 1 }}
            />
            <AppText size="xs" style={{ flex: 1 }}>
              Schedules need the accessibility service.
            </AppText>
          </View>
        ) : null}

        {loading ? (
          <View style={{ alignItems: 'center', paddingVertical: 18 }}>
            <ActivityIndicator size="small" color={theme.colors.accent} />
          </View>
        ) : null}

        {!loading && error ? (
          <View style={{ gap: 8 }}>
            <AppText size="sm" color={theme.colors.dangerStrong}>
              {error}
            </AppText>
            <Button title="Try again" small variant="outline" onPress={onRetry} />
          </View>
        ) : null}

        {!loading && !error && schedules.length === 0 ? (
          <View
            style={{
              alignItems: 'center',
              gap: 7,
              paddingVertical: 18,
              paddingHorizontal: 12,
              borderWidth: 1,
              borderStyle: 'dashed',
              borderColor: theme.colors.border,
              borderRadius: theme.radius.control,
            }}
          >
            <Timer size={22} color={theme.colors.textMuted} />
            <AppText size="sm" weight="600" center>
              No scheduled focus yet
            </AppText>
          </View>
        ) : null}

        {schedules.map((schedule) => {
          const duration = focusScheduleDurationMinutes(schedule)
          return (
            <View
              key={schedule.id}
              style={{
                borderWidth: 1,
                borderColor: schedule.enabled
                  ? rgba(theme.colors.accent, 0.32)
                  : theme.colors.border,
                backgroundColor: schedule.enabled
                  ? rgba(theme.colors.accent, 0.07)
                  : theme.colors.surface2,
                borderRadius: theme.radius.control,
                padding: 10,
                gap: 7,
                opacity: schedule.enabled ? 1 : 0.7,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 9 }}>
                <View
                  style={{
                    width: 34,
                    height: 34,
                    borderRadius: 10,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: schedule.enabled
                      ? theme.colors.accentSoft
                      : theme.colors.surface,
                  }}
                >
                  <Clock
                    size={18}
                    weight={schedule.enabled ? 'fill' : 'regular'}
                    color={
                      schedule.enabled
                        ? theme.colors.accentStrong
                        : theme.colors.textMuted
                    }
                  />
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Edit ${formatFocusScheduleRange(schedule)} schedule`}
                  onPress={() => onEdit(schedule.id)}
                  style={{ flex: 1, minWidth: 0 }}
                >
                  <AppText size="base" weight="700" numberOfLines={1}>
                    {formatFocusScheduleRange(schedule)}
                  </AppText>
                  <AppText size="xs" muted>
                    {formatFocusScheduleDays(schedule.days)} ·{' '}
                    {formatFocusDuration(duration)} ·{' '}
                    {schedule.allowedPackages.length > 0
                      ? `${schedule.allowedPackages.length} extra app${
                          schedule.allowedPackages.length === 1 ? '' : 's'
                        }`
                      : 'Wortschatz only'}
                  </AppText>
                  <AppText
                    size="xs"
                    color={
                      schedule.enabled
                        ? theme.colors.accentStrong
                        : theme.colors.textMuted
                    }
                    style={{ marginTop: 2 }}
                  >
                    {schedule.enabled
                      ? `Next: ${formatFocusNextRun(schedule)}`
                      : 'Paused'}
                  </AppText>
                </Pressable>
                <Switch
                  accessibilityLabel={`${schedule.enabled ? 'Pause' : 'Enable'} schedule`}
                  value={schedule.enabled}
                  onValueChange={(value) => onToggle(schedule.id, value)}
                  trackColor={{
                    false: theme.colors.borderStrong,
                    true: theme.colors.accent,
                  }}
                  thumbColor={
                    schedule.enabled
                      ? theme.colors.onAccent
                      : theme.colors.surface
                  }
                />
              </View>

              <View style={{ flexDirection: 'row', gap: 6, justifyContent: 'flex-end' }}>
                <Button
                  title="Edit"
                  small
                  variant="ghost"
                  icon={<PencilSimple size={14} weight="bold" />}
                  onPress={() => onEdit(schedule.id)}
                />
                <Button
                  title="Delete"
                  small
                  variant="ghost"
                  icon={<Trash size={14} weight="bold" />}
                  onPress={() => setPendingDelete(schedule)}
                />
              </View>
            </View>
          )
        })}

        {!exactAlarmsAllowed && schedules.length > 0 ? (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'flex-start',
              gap: 8,
              borderWidth: 1,
              borderColor: rgba(theme.colors.warningStrong, 0.38),
              backgroundColor: rgba(theme.colors.warningStrong, 0.1),
              borderRadius: theme.radius.control,
              padding: 10,
            }}
          >
            <WarningCircle
              size={17}
              weight="fill"
              color={theme.colors.warningStrong}
              style={{ marginTop: 1 }}
            />
            <View style={{ flex: 1, minWidth: 0 }}>
              <AppText size="sm" style={{ marginBottom: 8 }}>
                Schedules start at the exact time only when Android allows exact
                alarms. Without permission they can start a few minutes late.
              </AppText>
              <Button
                title="Allow exact alarms"
                small
                variant="outline"
                onPress={onAllowExactAlarms}
              />
            </View>
          </View>
        ) : null}
      </View>

      <Dialog
        visible={pendingDelete !== null}
        onClose={() => setPendingDelete(null)}
        title="Delete this schedule?"
        description={
          pendingDelete
            ? `${formatFocusScheduleRange(pendingDelete)} on ${formatFocusScheduleDays(
                pendingDelete.days,
              ).toLowerCase()} will no longer start a focus lock.`
            : undefined
        }
        footer={
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button
              title="Cancel"
              variant="ghost"
              full
              style={{ flex: 1 }}
              onPress={() => setPendingDelete(null)}
            />
            <Button
              title="Delete"
              variant="danger"
              full
              style={{ flex: 1 }}
              onPress={() => {
                if (pendingDelete) onDelete(pendingDelete.id)
                setPendingDelete(null)
              }}
            />
          </View>
        }
      />
    </Section>
  )
}

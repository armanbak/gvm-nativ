import { Pressable, View } from 'react-native'
import {
  ArrowCounterClockwise,
  ArrowDown,
  ArrowUp,
  Eye,
  EyeSlash,
} from 'phosphor-react-native'
import { NAV_ITEM_IDS, type NavItemId } from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { Section } from '@/components/ui/layout'
import { AppText } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { NAV_ITEM_BY_ID } from '@/features/navigation/nav-items'

/**
 * Order and visibility of the tab bar. Every destination stays in the list
 * while hidden, so showing it again returns it to the position the reader
 * chose.
 */
export function NavigationSection() {
  const { theme, settings, updateSettings } = useApp()
  const { navOrder, hiddenNavItems } = settings
  const hidden = new Set(hiddenNavItems)
  // Only ids this client renders; other clients' destinations stay in the
  // saved order but have no row here.
  const knownOrder = navOrder.filter((id) => NAV_ITEM_BY_ID.has(id))
  const visibleCount = knownOrder.filter((id) => !hidden.has(id)).length

  function move(id: NavItemId, direction: 'up' | 'down'): void {
    const index = navOrder.indexOf(id)
    if (index < 0) return
    // Shared settings may contain ids for other clients (for example the
    // web-only destinations); those keep their slot and are skipped here.
    const step = direction === 'up' ? -1 : 1
    let next = index + step
    while (next >= 0 && next < navOrder.length && !NAV_ITEM_BY_ID.has(navOrder[next]!)) {
      next += step
    }
    if (next < 0 || next >= navOrder.length) return
    const order = [...navOrder]
    const [item] = order.splice(index, 1)
    if (!item) return
    order.splice(next, 0, item)
    updateSettings({ navOrder: order })
  }

  function toggleHidden(id: NavItemId): void {
    const isHidden = hidden.has(id)
    if (!isHidden && visibleCount <= 1) return
    updateSettings({
      hiddenNavItems: isHidden
        ? hiddenNavItems.filter((item) => item !== id)
        : [...hiddenNavItems, id],
    })
  }

  function reset(): void {
    updateSettings({
      navOrder: [...NAV_ITEM_IDS],
      hiddenNavItems: [],
    })
  }

  return (
    <Section
      title="Navigation"
      actions={
        <Button
          title="Reset"
          variant="ghost"
          small
          icon={<ArrowCounterClockwise size={14} weight="bold" />}
          onPress={reset}
        />
      }
    >
      <View style={{ gap: 8 }}>
        {knownOrder.map((id, index) => {
          const item = NAV_ITEM_BY_ID.get(id)
          if (!item) return null
          const isHidden = hidden.has(id)
          const onlyVisible = !isHidden && visibleCount <= 1
          const disabledUp = index === 0
          const disabledDown = index === knownOrder.length - 1
          const Icon = item.icon
          return (
            <View
              key={id}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 8,
                borderWidth: 1,
                borderColor: theme.colors.border,
                backgroundColor: theme.colors.surface2,
                borderRadius: theme.radius.control,
                paddingHorizontal: 8,
                paddingVertical: 6,
                opacity: isHidden ? 0.62 : 1,
              }}
            >
              <View
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 9,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: isHidden
                    ? 'transparent'
                    : theme.colors.accentSoft,
                }}
              >
                <Icon
                  size={18}
                  weight={isHidden ? 'regular' : 'bold'}
                  color={
                    isHidden ? theme.colors.textMuted : theme.colors.accentStrong
                  }
                />
              </View>

              <AppText
                size="sm"
                weight={isHidden ? '500' : '600'}
                muted={isHidden}
                numberOfLines={1}
                style={{ flex: 1, minWidth: 0 }}
              >
                {item.label}
              </AppText>

              <NavButton
                label={`Move ${item.label} up`}
                disabled={disabledUp}
                onPress={() => move(id, 'up')}
              >
                <ArrowUp size={15} weight="bold" color={theme.colors.textMuted} />
              </NavButton>
              <NavButton
                label={`Move ${item.label} down`}
                disabled={disabledDown}
                onPress={() => move(id, 'down')}
              >
                <ArrowDown size={15} weight="bold" color={theme.colors.textMuted} />
              </NavButton>
              <NavButton
                label={
                  isHidden ? `Show ${item.label}` : `Hide ${item.label}`
                }
                disabled={onlyVisible}
                onPress={() => toggleHidden(id)}
              >
                {isHidden ? (
                  <EyeSlash size={17} weight="bold" color={theme.colors.textMuted} />
                ) : (
                  <Eye size={17} weight="bold" color={theme.colors.accentStrong} />
                )}
              </NavButton>
            </View>
          )
        })}
      </View>
    </Section>
  )
}

function NavButton({
  label,
  disabled,
  onPress,
  children,
}: {
  label: string
  disabled: boolean
  onPress: () => void
  children: React.ReactNode
}) {
  const { theme } = useApp()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={4}
      style={({ pressed }) => ({
        width: 30,
        height: 30,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: 8,
        backgroundColor: pressed ? theme.colors.surface : 'transparent',
        opacity: disabled ? 0.3 : 1,
      })}
    >
      {children}
    </Pressable>
  )
}

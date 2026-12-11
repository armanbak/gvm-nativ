import type { NavItemId } from '@wortschatz/shared'
import {
  BookOpen,
  Books,
  ChalkboardTeacher,
  Files,
  Flask,
  Folders,
  GraduationCap,
  MonitorPlay,
  Timer,
  TrayArrowDown,
  type Icon,
} from 'phosphor-react-native'

export interface NavItem {
  /** Stable preference id; the route and label may change. */
  id: NavItemId
  label: string
  icon: Icon
}

/** The primary destinations, shared by the tab bar and the nav settings. */
export const NAV_ITEMS: NavItem[] = [
  { id: 'library', label: 'Library', icon: Books },
  { id: 'read', label: 'Read', icon: BookOpen },
  { id: 'learn', label: 'Learn', icon: GraduationCap },
  { id: 'focus', label: 'Focus', icon: Timer },
  { id: 'watch', label: 'Watch', icon: MonitorPlay },
  { id: 'local', label: 'Local', icon: Files },
  { id: 'lab', label: 'Lab', icon: Flask },
  { id: 'review', label: 'Text Check', icon: ChalkboardTeacher },
  { id: 'categories', label: 'Categories', icon: Folders },
  { id: 'import', label: 'Import', icon: TrayArrowDown },
]

export const NAV_ITEM_BY_ID = new Map<NavItemId, NavItem>(
  NAV_ITEMS.map((item) => [item.id, item]),
)

/**
 * Applies the saved order and hides the chosen destinations. Unknown ids are
 * ignored defensively; destinations missing from an old saved order keep their
 * default position at the end. If every destination was hidden the full list
 * is returned, so the bar can never disappear entirely.
 */
export function orderedNavItems(
  order: readonly NavItemId[],
  hidden: readonly NavItemId[],
): NavItem[] {
  const hiddenSet = new Set(hidden)
  const seen = new Set<NavItemId>()
  const items: NavItem[] = []
  for (const id of order) {
    const item = NAV_ITEM_BY_ID.get(id)
    if (!item || seen.has(id)) continue
    seen.add(id)
    items.push(item)
  }
  for (const item of NAV_ITEMS) {
    if (!seen.has(item.id)) items.push(item)
  }
  const visible = items.filter((item) => !hiddenSet.has(item.id))
  return visible.length > 0 ? visible : items
}

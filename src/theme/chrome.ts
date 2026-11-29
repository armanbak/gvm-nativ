/**
 * The tab bar floats over the page, so screens need to know how much room it
 * takes. Keep these numbers in one place: the bar, the page padding and the
 * floating action button all derive from them.
 */
export const TAB_BAR_HEIGHT = 64
export const TAB_BAR_TOP_PAD = 0
export const TAB_BAR_BOTTOM_PAD = 10
/** A little air between the floating tab bar and the system navigation area. */
export const TAB_BAR_LIFT = 8
export const FLOATING_GAP = 16

export function tabBarBottomPadding(bottomInset: number): number {
  return Math.max(bottomInset, TAB_BAR_BOTTOM_PAD) + TAB_BAR_LIFT
}

export function tabBarHeight(bottomInset: number): number {
  return TAB_BAR_TOP_PAD + TAB_BAR_HEIGHT + tabBarBottomPadding(bottomInset)
}

/** Bottom offset for a control that should sit just above the tab bar. */
export function aboveTabBar(bottomInset: number): number {
  return tabBarHeight(bottomInset) + FLOATING_GAP
}

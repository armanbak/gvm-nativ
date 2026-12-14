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

/**
 * Geometry of the floating cast miniplayer. Kept here so the overlay and the
 * pages reserving room for its dock spot cannot drift apart.
 */
export const MINI_PLAYER_BAR_HEIGHT = 48
/** YouTube will not display an embedded player smaller than 200×200. */
const MINI_PLAYER_MIN_WIDTH = 208
const MINI_PLAYER_MAX_WIDTH = 230
const YOUTUBE_MIN_VIEWPORT_HEIGHT = 210

/** Width of the floating cast at a given window width, capped for phones. */
export function miniPlayerWidth(windowWidth: number): number {
  // A YouTube cast needs a full-size embed viewport, so the card cannot
  // shrink below its minimum even on a narrow phone.
  return Math.max(
    MINI_PLAYER_MIN_WIDTH,
    Math.min(MINI_PLAYER_MAX_WIDTH, Math.floor(windowWidth * 0.62)),
  )
}

/**
 * Height of the floating cast miniplayer. Audio and file casts keep the
 * compact 16:9 body; a YouTube cast reserves the embed's minimum viewport
 * height (the extra space letterboxes the picture in black).
 */
export function miniPlayerHeight(windowWidth: number, youtube = false): number {
  const width = miniPlayerWidth(windowWidth)
  const aspectHeight = Math.round((width * 9) / 16)
  const videoHeight = youtube
    ? Math.max(YOUTUBE_MIN_VIEWPORT_HEIGHT, aspectHeight)
    : aspectHeight
  return videoHeight + MINI_PLAYER_BAR_HEIGHT
}

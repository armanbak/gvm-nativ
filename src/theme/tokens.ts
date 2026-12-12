import type { Settings } from '@wortschatz/shared/settings'
import { PACK_COLORS, ACCENTS, type AccentColors, type PackColors } from './palettes'
import { fontFamily } from './fonts'

export type ThemeMode = 'light' | 'dark'

export interface Theme {
  mode: ThemeMode
  colors: PackColors &
    AccentColors & {
      onAccent: string
      der: string
      derSoft: string
      derStrong: string
      die: string
      dieSoft: string
      dieStrong: string
      das: string
      dasSoft: string
      dasStrong: string
      success: string
      successSoft: string
      successStrong: string
      danger: string
      dangerSoft: string
      dangerStrong: string
      warning: string
      warningSoft: string
      warningStrong: string
      star: string
      highlight: string
      overlay: string
      scrim: string
    }
  radius: { card: number; control: number; pill: number }
  layout: {
    cardPad: number
    cardPadLg: number
    controlH: number
    controlPx: number
    fieldPx: number
    rowGap: number
    navItemH: number
  }
  font: {
    ui: string | undefined
    heading: string | undefined
    content: string | undefined
    uiWeight: '300' | '400' | '500' | '600' | '700'
    contentWeight: '300' | '400' | '500' | '600' | '700'
    scale: number
    textScale: number
  }
  cardStyle: Settings['cardStyle']
  /** Actual backdrop blur behind chrome surfaces; never in classic design. */
  blur: boolean
  /** Translucent card/chrome surfaces (no blur on its own). */
  translucent: boolean
  classic: boolean
  motion: Settings['motion']
  background: {
    style: Settings['background']
    intensity: number
    animated: boolean
    customBackground: string
  }
}

const WEIGHTS: Record<string, Theme['font']['uiWeight']> = {
  light: '300',
  regular: '400',
  medium: '500',
  semibold: '600',
  bold: '700',
}

const SCALE: Record<string, number> = { small: 0.94, default: 1, large: 1.08, xlarge: 1.16 }
const TEXT_SCALE: Record<string, number> = { small: 0.92, default: 1, large: 1.08, xlarge: 1.16 }

const DENSITY = {
  compact: { cardPad: 13, cardPadLg: 16, controlH: 38, controlPx: 13, fieldPx: 12, rowGap: 8, navItemH: 38 },
  cozy: { cardPad: 16, cardPadLg: 20, controlH: 44, controlPx: 16, fieldPx: 14, rowGap: 12, navItemH: 44 },
  airy: { cardPad: 20, cardPadLg: 26, controlH: 50, controlPx: 20, fieldPx: 16, rowGap: 16, navItemH: 50 },
} as const

const RADIUS = {
  sharp: { card: 8, control: 6, pill: 999 },
  soft: { card: 20, control: 14, pill: 999 },
  round: { card: 24, control: 16, pill: 999 },
} as const

const SEMANTIC = {
  light: {
    der: '#4c7bd9',
    derSoft: '#e6eefb',
    derStrong: '#345eb0',
    die: '#d4607a',
    dieSoft: '#fbe8ed',
    dieStrong: '#a84056',
    das: '#4fae86',
    dasSoft: '#e4f4ec',
    dasStrong: '#257455',
    success: '#4fae86',
    successSoft: '#e4f4ec',
    successStrong: '#257455',
    danger: '#d4607a',
    dangerSoft: '#fbe8ed',
    dangerStrong: '#a84056',
    warning: '#d9a441',
    warningSoft: '#faf1de',
    warningStrong: '#856317',
    star: '#e0a93b',
    highlight: 'rgba(224, 169, 59, 0.36)',
    overlay: 'rgba(18, 20, 25, 0.55)',
    scrim: 'rgba(18, 20, 25, 0.35)',
  },
  dark: {
    der: '#7ea2ec',
    derSoft: 'rgba(126, 162, 236, 0.18)',
    derStrong: '#7ea2ec',
    die: '#e58aa0',
    dieSoft: 'rgba(229, 138, 160, 0.18)',
    dieStrong: '#e58aa0',
    das: '#77c9a4',
    dasSoft: 'rgba(119, 201, 164, 0.18)',
    dasStrong: '#77c9a4',
    success: '#77c9a4',
    successSoft: 'rgba(119, 201, 164, 0.16)',
    successStrong: '#77c9a4',
    danger: '#e58aa0',
    dangerSoft: 'rgba(229, 138, 160, 0.16)',
    dangerStrong: '#e58aa0',
    warning: '#e0b661',
    warningSoft: 'rgba(224, 182, 97, 0.16)',
    warningStrong: '#e0b661',
    star: '#e5b85a',
    highlight: 'rgba(229, 184, 90, 0.3)',
    overlay: 'rgba(0, 0, 0, 0.65)',
    scrim: 'rgba(0, 0, 0, 0.45)',
  },
} as const

export const HIGHLIGHT_COLORS: Record<string, { light: string; dark: string }> = {
  yellow: { light: 'rgba(224, 169, 59, 0.36)', dark: 'rgba(229, 184, 90, 0.3)' },
  green: { light: 'rgba(79, 174, 134, 0.32)', dark: 'rgba(119, 201, 164, 0.3)' },
  blue: { light: 'rgba(76, 123, 217, 0.3)', dark: 'rgba(126, 162, 236, 0.32)' },
  pink: { light: 'rgba(212, 96, 122, 0.3)', dark: 'rgba(229, 138, 160, 0.3)' },
  purple: { light: 'rgba(142, 107, 174, 0.3)', dark: 'rgba(174, 141, 208, 0.3)' },
  teal: { light: 'rgba(63, 158, 158, 0.3)', dark: 'rgba(111, 201, 196, 0.3)' },
}

export const CATEGORY_COLORS: Record<string, { light: string; dark: string }> = {
  slate: { light: '#64748b', dark: '#94a3b8' },
  indigo: { light: '#5563c1', dark: '#8a96e8' },
  teal: { light: '#3f9e9e', dark: '#6fc9c4' },
  sage: { light: '#7a9a6b', dark: '#a3c295' },
  sand: { light: '#a8834a', dark: '#cfa96b' },
  clay: { light: '#b4705a', dark: '#d1947e' },
  rose: { light: '#d4607a', dark: '#e58aa0' },
  plum: { light: '#8e6bae', dark: '#ae8dd0' },
}

export function parseHex(hex: string): [number, number, number] | null {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return null
  const n = Number.parseInt(m[1]!, 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

export function rgba(hex: string, alpha: number): string {
  const rgb = parseHex(hex)
  if (!rgb) return hex
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`
}

/** Mixes two hex colours; t = 0 returns a, t = 1 returns b. */
export function mix(a: string, b: string, t: number): string {
  const x = parseHex(a)
  const y = parseHex(b)
  if (!x || !y) return a
  const c = x.map((v, i) => Math.round(v + (y[i]! - v) * t))
  return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`
}

/** WCAG-ish relative luminance, used to pick readable text on a custom accent. */
export function contrastOn(hex: string): string {
  const rgb = parseHex(hex)
  if (!rgb) return '#ffffff'
  const channels = rgb.map((value) => {
    const normalized = value / 255
    return normalized <= 0.03928 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4
  })
  const luminance = 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!
  return luminance > 0.55 ? '#14161c' : '#ffffff'
}

// Classic design palettes (web styles/classic.css:12-125). Only the light/dark
// theme and the reader highlight colour keep working in this mode.
const CLASSIC_PACK: Record<ThemeMode, PackColors> = {
  light: {
    bg: '#f6f4ef', bgDeep: '#f6f4ef', surface: '#ffffff', surface2: '#fbfaf7',
    surfaceRaised: '#ffffff', border: '#e7e3da', borderStrong: '#d8d3c8',
    text: '#1e2230', textMuted: '#686d7d',
  },
  dark: {
    bg: '#14161c', bgDeep: '#14161c', surface: '#1c1f27', surface2: '#222632',
    surfaceRaised: '#1c1f27', border: '#2c3140', borderStrong: '#3a4052',
    text: '#eceef4', textMuted: '#9aa0b2',
  },
}

// Per-accent --on-accent in dark mode (web tokens.css dark accent blocks).
const DARK_ON_ACCENT: Record<string, string> = {
  indigo: '#101218', ocean: '#10161c', teal: '#101616', emerald: '#101613',
  amber: '#16130c', coral: '#1a1211', rose: '#1a1113', violet: '#14111a',
  graphite: '#12141a', sky: '#0c161b', lime: '#14180b', fuchsia: '#19101a',
  copper: '#1a120b', iris: '#10121c', sage: '#0f1710', crimson: '#1a1011',
}

export function buildTheme(settings: Settings, mode: ThemeMode): Theme {
  const classic = settings.classicDesign
  const pack = classic
    ? CLASSIC_PACK[mode]
    : (PACK_COLORS[settings.themePack as keyof typeof PACK_COLORS] ?? PACK_COLORS.warm)[mode]
  const preset = (ACCENTS[settings.accent as keyof typeof ACCENTS] ?? ACCENTS.indigo)[mode]

  const custom = !classic && settings.accent === 'custom' ? settings.customAccent : ''
  const accent = classic ? (mode === 'dark' ? '#8a96e8' : '#5563c1') : custom || preset.accent
  const accentSoft = classic
    ? mode === 'dark' ? '#262b4a' : '#e9ecfa'
    : custom
      ? mix(accent, pack.surface, mode === 'dark' ? 0.22 : 0.14)
      : preset.accentSoft
  const accentStrong = classic
    ? mode === 'dark' ? '#9aa4ee' : '#4451ab'
    : custom
      ? mix(accent, mode === 'dark' ? '#ffffff' : '#000000', mode === 'dark' ? 0.24 : 0.18)
      : preset.accentStrong
  const accentGlow = classic ? 'transparent' : custom ? rgba(accent, 0.3) : preset.accentGlow

  const customBg = classic ? '' : settings.customBackground
  const customSurface = classic ? '' : settings.customSurface
  const customText = classic ? '' : settings.customText
  const customBorder = classic ? '' : settings.customBorder

  const colors = {
    ...pack,
    bg: customBg || pack.bg,
    bgDeep: customBg ? mix(customBg, '#000000', 0.12) : pack.bgDeep,
    surface: customSurface || pack.surface,
    surface2: customSurface ? mix(customSurface, customBg || pack.bg, 0.06) : pack.surface2,
    surfaceRaised: customSurface || pack.surfaceRaised,
    text: customText || pack.text,
    textMuted: customText ? mix(customText, customBg || pack.bg, 0.38) : pack.textMuted,
    border: customBorder || pack.border,
    borderStrong: customBorder ? mix(customBorder, customBg || pack.bg, 0.2) : pack.borderStrong,
    accent,
    accentSoft,
    accentStrong,
    accentGlow,
    onAccent: classic
      ? mode === 'dark' ? '#14161c' : '#ffffff'
      : custom
        ? contrastOn(accent)
        : mode === 'dark'
          ? (DARK_ON_ACCENT[settings.accent] ?? '#101218')
          : '#ffffff',
  }

  const highlight = (HIGHLIGHT_COLORS[settings.highlightColor] ?? HIGHLIGHT_COLORS.yellow!)[mode]

  return {
    mode,
    colors: { ...colors, ...SEMANTIC[mode], highlight },
    radius: classic
      ? { card: 16, control: 12, pill: 999 }
      : (RADIUS[settings.corners as keyof typeof RADIUS] ?? RADIUS.soft),
    layout: classic
      ? DENSITY.cozy
      : (DENSITY[settings.density as keyof typeof DENSITY] ?? DENSITY.cozy),
    font: {
      ui: fontFamily(classic ? 'inter' : settings.fontFamily, classic ? 400 : Number(WEIGHTS[settings.fontWeight] ?? 400)),
      heading: fontFamily(classic ? 'inter' : settings.fontFamily, classic ? 400 : Number(WEIGHTS[settings.fontWeight] ?? 400)),
      content: fontFamily(
        classic ? 'inter' : settings.contentFontFamily,
        classic ? 400 : Number(WEIGHTS[settings.contentFontWeight] ?? 500),
      ),
      uiWeight: classic ? '400' : (WEIGHTS[settings.fontWeight] ?? '400'),
      contentWeight: classic ? '400' : (WEIGHTS[settings.contentFontWeight] ?? '500'),
      scale: classic ? 1 : (SCALE[settings.fontScale] ?? 1),
      textScale: classic ? 1 : (TEXT_SCALE[settings.textSize] ?? 1),
    },
    cardStyle: settings.cardStyle,
    blur: !classic && settings.backdropBlur,
    translucent: !classic && settings.surfaceTransparency,
    classic,
    motion: settings.motion,
    background: {
      style: settings.background,
      intensity: settings.backgroundIntensity,
      animated: classic ? false : settings.backgroundAnimated,
      customBackground: settings.customBackground,
    },
  }
}

export interface PlayerThemeColors {
  surface: string
  surface2: string
  surfaceRaised: string
  border: string
  borderStrong: string
  text: string
  textMuted: string
  accent: string
  accentSoft: string
  accentStrong: string
  accentGlow: string
  onAccent: string
}

// Player-stage palettes (web tokens.css [data-player-theme] blocks). The
// picture frame stays black; only the deck and lines-below panel follow these.
const PLAYER_PALETTES: Record<string, Omit<PlayerThemeColors, 'accent' | 'accentSoft' | 'accentStrong' | 'accentGlow' | 'onAccent'> & { dark: boolean }> = {
  midnight: { dark: true, surface: '#10141f', surface2: '#161c2a', surfaceRaised: '#1b2231', border: '#273044', borderStrong: '#36425c', text: '#e8edf8', textMuted: '#9aa6bd' },
  graphite: { dark: true, surface: '#15171b', surface2: '#1c1f24', surfaceRaised: '#22262c', border: '#2e333b', borderStrong: '#3f4651', text: '#eef0f4', textMuted: '#a2a8b3' },
  paper: { dark: false, surface: '#fbfaf7', surface2: '#f4f1ea', surfaceRaised: '#ffffff', border: '#e2ddd4', borderStrong: '#cfc8bc', text: '#26231e', textMuted: '#6f695f' },
  sand: { dark: false, surface: '#f6ecda', surface2: '#eddfc9', surfaceRaised: '#fbf4e8', border: '#ddcdb2', borderStrong: '#c8b08e', text: '#32271a', textMuted: '#7b6b55' },
  ocean: { dark: true, surface: '#0e1b21', surface2: '#14282f', surfaceRaised: '#1a333c', border: '#26434e', borderStrong: '#355965', text: '#e4f2f5', textMuted: '#93adb5' },
  plum: { dark: true, surface: '#1a1320', surface2: '#241a2c', surfaceRaised: '#2c2035', border: '#3d2f49', borderStrong: '#534061', text: '#f2eaf7', textMuted: '#b3a1c0' },
}

/** Scoped colours for the player deck/lines panel under the chosen player theme. */
export function playerThemeColors(settings: Settings, theme: Theme): PlayerThemeColors {
  const base: PlayerThemeColors = {
    surface: theme.colors.surface,
    surface2: theme.colors.surface2,
    surfaceRaised: theme.colors.surfaceRaised,
    border: theme.colors.border,
    borderStrong: theme.colors.borderStrong,
    text: theme.colors.text,
    textMuted: theme.colors.textMuted,
    accent: theme.colors.accent,
    accentSoft: theme.colors.accentSoft,
    accentStrong: theme.colors.accentStrong,
    accentGlow: theme.colors.accentGlow,
    onAccent: theme.colors.onAccent,
  }
  const palette = PLAYER_PALETTES[settings.playerTheme]
  if (!palette) return base
  const { dark, ...rest } = palette
  return {
    ...rest,
    accent: base.accent,
    accentSoft: mix(base.accent, palette.surface, dark ? 0.8 : 0.88),
    accentStrong: mix(base.accent, dark ? '#ffffff' : '#000000', dark ? 0.28 : 0.18),
    accentGlow: base.accentGlow,
    onAccent: base.onAccent,
  }
}

/** Font size for body copy, matching the web's 15px base. */
export function bodySize(theme: Theme): number {
  return Math.round(15 * theme.font.textScale * theme.font.scale)
}

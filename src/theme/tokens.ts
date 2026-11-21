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

export function buildTheme(settings: Settings, mode: ThemeMode): Theme {
  const pack = (PACK_COLORS[settings.themePack as keyof typeof PACK_COLORS] ?? PACK_COLORS.warm)[mode]
  const preset = (ACCENTS[settings.accent as keyof typeof ACCENTS] ?? ACCENTS.indigo)[mode]

  const custom = settings.accent === 'custom' ? settings.customAccent : ''
  const accent = custom || preset.accent
  const accentSoft = custom
    ? mix(accent, pack.surface, mode === 'dark' ? 0.22 : 0.14)
    : preset.accentSoft
  const accentStrong = custom
    ? mix(accent, mode === 'dark' ? '#ffffff' : '#000000', mode === 'dark' ? 0.24 : 0.18)
    : preset.accentStrong
  const accentGlow = custom ? rgba(accent, mode === 'dark' ? 0.3 : 0.22) : preset.accentGlow

  const colors = {
    ...pack,
    bg: settings.customBackground || pack.bg,
    bgDeep: settings.customBackground
      ? mix(settings.customBackground, '#000000', 0.12)
      : pack.bgDeep,
    surface: settings.customSurface || pack.surface,
    surface2: settings.customSurface
      ? mix(settings.customSurface, settings.customBackground || pack.bg, 0.06)
      : pack.surface2,
    surfaceRaised: settings.customSurface || pack.surfaceRaised,
    text: settings.customText || pack.text,
    textMuted: settings.customText
      ? mix(settings.customText, settings.customBackground || pack.bg, 0.38)
      : pack.textMuted,
    border: settings.customBorder || pack.border,
    borderStrong: settings.customBorder
      ? mix(settings.customBorder, settings.customBackground || pack.bg, 0.2)
      : pack.borderStrong,
    accent,
    accentSoft,
    accentStrong,
    accentGlow,
    onAccent: custom ? contrastOn(accent) : mode === 'dark' ? '#101218' : '#ffffff',
  }

  return {
    mode,
    colors: { ...colors, ...SEMANTIC[mode] },
    radius: RADIUS[settings.corners as keyof typeof RADIUS] ?? RADIUS.soft,
    layout: DENSITY[settings.density as keyof typeof DENSITY] ?? DENSITY.cozy,
    font: {
      ui: fontFamily(settings.fontFamily, Number(WEIGHTS[settings.fontWeight] ?? 400)),
      heading: fontFamily(settings.fontFamily, Number(WEIGHTS[settings.fontWeight] ?? 400)),
      content: fontFamily(
        settings.contentFontFamily,
        Number(WEIGHTS[settings.contentFontWeight] ?? 500),
      ),
      uiWeight: WEIGHTS[settings.fontWeight] ?? '400',
      contentWeight: WEIGHTS[settings.contentFontWeight] ?? '500',
      scale: SCALE[settings.fontScale] ?? 1,
      textScale: TEXT_SCALE[settings.textSize] ?? 1,
    },
    cardStyle: settings.cardStyle,
    motion: settings.motion,
    background: {
      style: settings.background,
      intensity: settings.backgroundIntensity,
      animated: settings.backgroundAnimated,
      customBackground: settings.customBackground,
    },
  }
}

/** Font size for body copy, matching the web's 15px base. */
export function bodySize(theme: Theme): number {
  return Math.round(15 * theme.font.textScale * theme.font.scale)
}

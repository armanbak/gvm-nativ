import { useEffect } from 'react'
import { Pressable, View } from 'react-native'
import { Check } from 'phosphor-react-native'
import type {
  AccentColor,
  BackgroundStyle,
  CardStyle,
  CornerStyle,
  FontScale,
  FontWeightChoice,
  HighlightColor,
  MotionChoice,
  TextSize,
  ThemeChoice,
  ThemePack,
  UiDensity,
  UiFont,
} from '@wortschatz/shared'
import {
  ACCENT_COLORS,
  BACKGROUND_STYLES,
  CARD_STYLES,
  CORNER_STYLES,
  DEFAULT_SETTINGS,
  FONT_SCALES,
  FONT_WEIGHTS,
  HIGHLIGHT_COLORS as HIGHLIGHT_KEYS,
  MOTION_CHOICES,
  TEXT_SIZES,
  UI_DENSITIES,
  UI_FONTS,
  WORDS_PER_PAGE_OPTIONS,
} from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { Section } from '@/components/ui/layout'
import { AppText } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { OptionRow, Swatch, ChoiceChip, ColorField, Stepper, ToggleRow } from './controls'
import { FONT_LABELS, fontFamily, loadFontFamilies } from '@/theme/fonts'
import { ACCENTS, PACK_COLORS } from '@/theme/palettes'

/** Neutral palettes offered independently of the named presets. */
const PACKS: { value: ThemePack; label: string; swatches: string[] }[] = [
  { value: 'warm', label: 'Warm', swatches: ['#f5f2ec', '#e6e1d7', '#1b1f2a'] },
  { value: 'sand', label: 'Sand', swatches: ['#f7f1e6', '#e8dcc8', '#292219'] },
  { value: 'cool', label: 'Cool', swatches: ['#f2f5fa', '#e0e6ef', '#1a2230'] },
  { value: 'slate', label: 'Slate', swatches: ['#f1f3f6', '#e0e4ea', '#1a1f27'] },
  { value: 'ocean', label: 'Ocean', swatches: ['#edf5f7', '#d9e8ec', '#17272b'] },
  { value: 'forest', label: 'Forest', swatches: ['#f2f6f0', '#dfe7d9', '#1d261d'] },
  { value: 'mint', label: 'Mint', swatches: ['#eef7f2', '#d9ebe1', '#17271f'] },
  { value: 'blush', label: 'Blush', swatches: ['#f9f3f5', '#ecdfe5', '#291f24'] },
  { value: 'plum', label: 'Plum', swatches: ['#f6f1f8', '#e8dcee', '#261d2b'] },
  { value: 'coffee', label: 'Coffee', swatches: ['#f4f0eb', '#e6ddd3', '#281f19'] },
  { value: 'mono', label: 'Mono', swatches: ['#f4f4f6', '#e4e4e8', '#1b1b1f'] },
  { value: 'porcelain', label: 'Porcelain', swatches: ['#f8f9fb', '#e4e8ef', '#161b24'] },
  { value: 'ink', label: 'Ink', swatches: ['#eef2f8', '#d9e2ee', '#14202f'] },
  { value: 'pine', label: 'Pine', swatches: ['#eff5f1', '#d9e7de', '#16241d'] },
  { value: 'terra', label: 'Terra', swatches: ['#f7f1ea', '#e9ddce', '#2a2019'] },
  { value: 'lilac', label: 'Lilac', swatches: ['#f4f2f8', '#e2ddef', '#211b2c'] },
]

const ACCENT_LABELS: Record<string, string> = {
  indigo: 'Indigo', ocean: 'Ocean', teal: 'Teal', emerald: 'Emerald', amber: 'Amber',
  coral: 'Coral', rose: 'Rose', violet: 'Violet', graphite: 'Graphite', sky: 'Sky',
  lime: 'Lime', fuchsia: 'Fuchsia', copper: 'Copper', iris: 'Iris', sage: 'Sage',
  crimson: 'Crimson',
}

const HIGHLIGHT_SWATCHES: Record<HighlightColor, string> = {
  yellow: '#d9a441',
  green: '#4fae86',
  blue: '#4c7bd9',
  pink: '#d4607a',
  purple: '#8e6bae',
  teal: '#3f9e9e',
}

const BACKGROUND_LABELS: Record<BackgroundStyle, string> = {
  plain: 'Plain', aura: 'Aura', mesh: 'Mesh', paper: 'Paper', grid: 'Grid', dots: 'Dots',
  sunset: 'Sunset', aurora: 'Aurora', lagoon: 'Lagoon', dawn: 'Dawn', dusk: 'Dusk',
  sakura: 'Sakura', nebula: 'Nebula', 'forest-mist': 'Forest mist', linen: 'Linen',
}

interface ThemePreset {
  id: string
  name: string
  blurb: string
  mode: ThemeChoice
  pack: ThemePack
  accent: Exclude<AccentColor, 'custom'>
  background: BackgroundStyle
  cardStyle: CardStyle
  corners: CornerStyle
  /** Background strength when the preset sets one; 1 = full. */
  intensity?: number
}

/**
 * Built-in one-tap themes. Dark first: the flagship (and the default for
 * new profiles) leads. Backgrounds stay plain/minimal except where a soft
 * glow is the point — expressive scenes remain in the Background picker.
 */
const PRESETS: ThemePreset[] = [
  { id: 'porcelain-ink', name: 'Porcelain Ink', blurb: 'Minimal ink-dark, iris accent', mode: 'dark', pack: 'porcelain', accent: 'iris', background: 'plain', cardStyle: 'elevated', corners: 'soft' },
  { id: 'midnight-garden', name: 'Midnight Garden', blurb: 'Deep pine, emerald glow', mode: 'dark', pack: 'pine', accent: 'emerald', background: 'plain', cardStyle: 'elevated', corners: 'soft' },
  { id: 'deep-ink', name: 'Deep Ink', blurb: 'Blue-black, sharp and calm', mode: 'dark', pack: 'ink', accent: 'sky', background: 'plain', cardStyle: 'flat', corners: 'sharp' },
  { id: 'ember', name: 'Ember', blurb: 'Warm terra, copper accent', mode: 'dark', pack: 'terra', accent: 'copper', background: 'plain', cardStyle: 'elevated', corners: 'soft' },
  { id: 'ultraviolet', name: 'Ultraviolet', blurb: 'Mono dark, violet mesh', mode: 'dark', pack: 'mono', accent: 'violet', background: 'mesh', cardStyle: 'glass', corners: 'round', intensity: 0.7 },
  { id: 'sage-night', name: 'Sage Night', blurb: 'Soft pine, quiet sage', mode: 'dark', pack: 'pine', accent: 'sage', background: 'plain', cardStyle: 'flat', corners: 'round' },
  { id: 'crimson-noir', name: 'Crimson Noir', blurb: 'Mono dark, crimson accent', mode: 'dark', pack: 'mono', accent: 'crimson', background: 'plain', cardStyle: 'elevated', corners: 'soft' },
  { id: 'moss-stone', name: 'Moss & Stone', blurb: 'Forest dark, lime edge', mode: 'dark', pack: 'forest', accent: 'lime', background: 'plain', cardStyle: 'flat', corners: 'soft' },
  { id: 'porcelain', name: 'Porcelain', blurb: 'Clean white, iris accent', mode: 'light', pack: 'porcelain', accent: 'iris', background: 'plain', cardStyle: 'elevated', corners: 'soft' },
  { id: 'linen', name: 'Linen', blurb: 'Warm paper, classic indigo', mode: 'light', pack: 'warm', accent: 'indigo', background: 'paper', cardStyle: 'elevated', corners: 'soft' },
  { id: 'arctic', name: 'Arctic', blurb: 'Icy ink, sharp minimal', mode: 'light', pack: 'ink', accent: 'sky', background: 'plain', cardStyle: 'flat', corners: 'sharp' },
  { id: 'botanic', name: 'Botanic', blurb: 'Pine light, sage accent', mode: 'light', pack: 'pine', accent: 'sage', background: 'plain', cardStyle: 'elevated', corners: 'soft' },
  { id: 'terra', name: 'Terra', blurb: 'Clay light, copper accent', mode: 'light', pack: 'terra', accent: 'copper', background: 'plain', cardStyle: 'flat', corners: 'soft' },
  { id: 'lilac-mist', name: 'Lilac Mist', blurb: 'Soft lilac, glass violet', mode: 'light', pack: 'lilac', accent: 'violet', background: 'plain', cardStyle: 'glass', corners: 'round' },
  { id: 'citrus', name: 'Citrus', blurb: 'Mint light, lime accent', mode: 'light', pack: 'mint', accent: 'lime', background: 'plain', cardStyle: 'flat', corners: 'round' },
  { id: 'rosewater', name: 'Rosewater', blurb: 'Blush light, rose accent', mode: 'light', pack: 'blush', accent: 'rose', background: 'sakura', cardStyle: 'glass', corners: 'round', intensity: 0.55 },
  { id: 'mono-adaptive', name: 'Mono', blurb: 'Follows your system', mode: 'system', pack: 'mono', accent: 'graphite', background: 'plain', cardStyle: 'flat', corners: 'sharp' },
  { id: 'coastal', name: 'Coastal', blurb: 'System, soft ocean aura', mode: 'system', pack: 'cool', accent: 'ocean', background: 'aura', cardStyle: 'elevated', corners: 'soft', intensity: 0.55 },
  { id: 'harvest', name: 'Harvest', blurb: 'System, sand and amber', mode: 'system', pack: 'sand', accent: 'amber', background: 'plain', cardStyle: 'elevated', corners: 'soft' },
  { id: 'orchid', name: 'Orchid', blurb: 'System, plum glass', mode: 'system', pack: 'plum', accent: 'fuchsia', background: 'plain', cardStyle: 'glass', corners: 'round' },
  { id: 'nordic', name: 'Nordic', blurb: 'System, slate lagoon', mode: 'system', pack: 'slate', accent: 'sky', background: 'lagoon', cardStyle: 'flat', corners: 'sharp', intensity: 0.5 },
]

const PRESET_GROUPS: { title: string; modes: ThemeChoice[] }[] = [
  { title: 'Dark themes', modes: ['dark'] },
  { title: 'Light themes', modes: ['light'] },
  { title: 'Follow system', modes: ['system'] },
]

/** A miniature of the theme: its ground, a card, a text line and the accent. */
function PresetCard({
  preset,
  active,
  previewMode,
  onPress,
}: {
  preset: ThemePreset
  active: boolean
  previewMode: 'light' | 'dark'
  onPress: () => void
}) {
  const { theme } = useApp()
  const pack = PACK_COLORS[preset.pack][previewMode]
  const accent = ACCENTS[preset.accent][previewMode]
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${preset.name} theme`}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={({ pressed }) => ({
        flexBasis: '48%',
        flexGrow: 1,
        borderRadius: theme.radius.card,
        borderWidth: active ? 2 : 1,
        borderColor: active ? accent.accent : pack.border,
        backgroundColor: pack.bg,
        padding: 10,
        gap: 8,
        transform: [{ scale: pressed ? 0.97 : 1 }],
      })}
    >
      <View
        style={{
          borderRadius: 10,
          backgroundColor: pack.surface,
          borderWidth: 1,
          borderColor: pack.border,
          padding: 8,
          gap: 5,
        }}
      >
        <View style={{ height: 7, width: '55%', borderRadius: 4, backgroundColor: pack.text }} />
        <View style={{ height: 6, width: '85%', borderRadius: 3, backgroundColor: pack.textMuted, opacity: 0.7 }} />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
          <View style={{ width: 36, height: 11, borderRadius: 6, backgroundColor: accent.accent }} />
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: accent.accentSoft, borderWidth: 1, borderColor: pack.border }} />
        </View>
      </View>
      <View style={{ gap: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
          <AppText size="sm" weight="700" numberOfLines={1} style={{ flexShrink: 1 }}>
            {preset.name}
          </AppText>
          {active ? (
            <View
              style={{
                width: 16,
                height: 16,
                borderRadius: 8,
                backgroundColor: accent.accent,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Check size={10} color="#ffffff" weight="bold" />
            </View>
          ) : null}
        </View>
        <AppText size="xs" muted numberOfLines={1}>
          {preset.blurb}
        </AppText>
      </View>
    </Pressable>
  )
}

function Heading({ title }: { title: string }) {
  return (
    <View style={{ marginTop: 12, marginBottom: 8 }}>
      <AppText size="sm" weight="700">
        {title}
      </AppText>
    </View>
  )
}

/** Appearance studio: theme mode, presets, palette and every layout knob. */
export function AppearanceSection() {
  const { settings, updateSettings, themeMode } = useApp()
  const classic = settings.classicDesign

  // The studio previews every typeface; warm those files up in the
  // background (after first paint) instead of blocking startup on them.
  useEffect(() => {
    const timer = setTimeout(() => loadFontFamilies(UI_FONTS), 700)
    return () => clearTimeout(timer)
  }, [])

  const activePreset = PRESETS.find(
    (preset) =>
      preset.mode === settings.theme &&
      preset.pack === settings.themePack &&
      preset.accent === settings.accent &&
      preset.background === settings.background &&
      preset.cardStyle === settings.cardStyle &&
      preset.corners === settings.corners,
  )

  function reset() {
    updateSettings({
      theme: DEFAULT_SETTINGS.theme,
      themePack: DEFAULT_SETTINGS.themePack,
      accent: DEFAULT_SETTINGS.accent,
      customAccent: DEFAULT_SETTINGS.customAccent,
      background: DEFAULT_SETTINGS.background,
      cardStyle: DEFAULT_SETTINGS.cardStyle,
      surfaceTransparency: DEFAULT_SETTINGS.surfaceTransparency,
      backdropBlur: DEFAULT_SETTINGS.backdropBlur,
      corners: DEFAULT_SETTINGS.corners,
      density: DEFAULT_SETTINGS.density,
      fontScale: DEFAULT_SETTINGS.fontScale,
      fontFamily: DEFAULT_SETTINGS.fontFamily,
      contentFontFamily: DEFAULT_SETTINGS.contentFontFamily,
      fontWeight: DEFAULT_SETTINGS.fontWeight,
      contentFontWeight: DEFAULT_SETTINGS.contentFontWeight,
      textSize: DEFAULT_SETTINGS.textSize,
      motion: DEFAULT_SETTINGS.motion,
      backgroundIntensity: DEFAULT_SETTINGS.backgroundIntensity,
      backgroundAnimated: DEFAULT_SETTINGS.backgroundAnimated,
      customBackground: '',
      customSurface: '',
      customText: '',
      customBorder: '',
    })
  }

  return (
    <>
      <Section title="Appearance" actions={
        <Button title="Reset" variant="ghost" small onPress={reset} />
      }>
        <ToggleRow
          label="Classic design"
          checked={classic}
          onChange={(classicDesign) => updateSettings({ classicDesign })}
        />

        <Heading title="Theme" />
        <OptionRow
          label="Theme"
          options={[
            { value: 'light', label: 'Light' },
            { value: 'dark', label: 'Dark' },
            { value: 'system', label: 'System' },
          ]}
          value={settings.theme}
          onChange={(value) => updateSettings({ theme: value as ThemeChoice })}
        />

        {classic ? (
          <>
            <Heading title="Highlight colour" />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5 }}>
              {(HIGHLIGHT_KEYS as readonly HighlightColor[]).map((color) => (
                <Swatch
                  key={color}
                  color={HIGHLIGHT_SWATCHES[color]}
                  active={settings.highlightColor === color}
                  label={color}
                  onPress={() => updateSettings({ highlightColor: color })}
                />
              ))}
            </View>
          </>
        ) : (
          <>
            <Heading title="Theme presets" />
            <AppText size="xs" muted style={{ marginBottom: 8 }}>
              One tap sets mode, palette, accent, background and corners. Porcelain Ink is the default for new profiles.
            </AppText>
            {PRESET_GROUPS.map((group) => (
              <View key={group.title} style={{ marginBottom: 12 }}>
                <AppText size="xs" weight="700" muted style={{ letterSpacing: 0.9, textTransform: 'uppercase', marginBottom: 6 }}>
                  {group.title}
                </AppText>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {PRESETS.filter((preset) => group.modes.includes(preset.mode)).map((preset) => (
                    <PresetCard
                      key={preset.id}
                      preset={preset}
                      active={activePreset?.id === preset.id}
                      previewMode={preset.mode === 'system' ? themeMode : preset.mode}
                      onPress={() =>
                        updateSettings({
                          theme: preset.mode,
                          themePack: preset.pack,
                          accent: preset.accent,
                          background: preset.background,
                          backgroundIntensity: preset.intensity ?? 1,
                          backgroundAnimated: false,
                          cardStyle: preset.cardStyle,
                          corners: preset.corners,
                          customBackground: '',
                          customSurface: '',
                          customText: '',
                          customBorder: '',
                        })
                      }
                    />
                  ))}
                </View>
              </View>
            ))}

            <Heading title="Neutral palette" />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {PACKS.map((pack) => (
                <ChoiceChip
                  key={pack.value}
                  label={pack.label}
                  active={settings.themePack === pack.value}
                  swatches={pack.swatches}
                  onPress={() => updateSettings({ themePack: pack.value })}
                />
              ))}
            </View>

            <Heading title="Accent" />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
              {(ACCENT_COLORS.filter((value) => value !== 'custom') as AccentColor[]).map(
                (accent) => (
                  <Swatch
                    key={accent}
                    color={ACCENTS[accent as keyof typeof ACCENTS]?.light.accent ?? '#5563c1'}
                    active={settings.accent === accent}
                    label={ACCENT_LABELS[accent] ?? accent}
                    onPress={() => updateSettings({ accent })}
                  />
                ),
              )}
            </View>
            <View style={{ marginTop: 12 }}>
              <ColorField
                label="Custom accent"
                value={settings.customAccent}
                fallback="#5563c1"
                onChange={(customAccent) =>
                  updateSettings({ customAccent, accent: customAccent ? 'custom' : 'indigo' })
                }
              />
            </View>

            <Heading title="Background" />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {(BACKGROUND_STYLES as readonly BackgroundStyle[]).map((style) => (
                <ChoiceChip
                  key={style}
                  label={BACKGROUND_LABELS[style]}
                  active={settings.background === style}
                  onPress={() => updateSettings({ background: style })}
                />
              ))}
            </View>
            <View style={{ marginTop: 12 }}>
              <Stepper
                label="Intensity"
                value={Math.round(settings.backgroundIntensity * 100)}
                min={20}
                max={150}
                step={5}
                format={(value) => `${value}%`}
                onChange={(value) => updateSettings({ backgroundIntensity: value / 100 })}
              />
            </View>
            <ToggleRow
              label="Animate background"
              checked={settings.backgroundAnimated}
              onChange={(backgroundAnimated) => updateSettings({ backgroundAnimated })}
            />

            <Heading title="Cards and corners" />
            <OptionRow
              label="Card style"
              options={CARD_STYLES.map((value) => ({ value, label: value[0]!.toUpperCase() + value.slice(1) }))}
              value={settings.cardStyle}
              onChange={(value) => updateSettings({ cardStyle: value as CardStyle })}
            />
            <ToggleRow
              label="Transparency"
              checked={settings.surfaceTransparency}
              onChange={(surfaceTransparency) => updateSettings({ surfaceTransparency })}
            />
            <AppText size="xs" muted>
              Translucent cards, tab bar, menus, sheets and dialogs. On its own
              it is just see-through colour; pair it with blur for frosted glass.
            </AppText>
            <ToggleRow
              label="Backdrop blur"
              checked={settings.backdropBlur}
              onChange={(backdropBlur) => updateSettings({ backdropBlur })}
            />
            <AppText size="xs" muted>
              Real frosted-glass blur behind the tab bar and menus. Costs a
              little battery on older phones.
            </AppText>
            <OptionRow
              label="Corners"
              options={CORNER_STYLES.map((value) => ({ value, label: value[0]!.toUpperCase() + value.slice(1) }))}
              value={settings.corners}
              onChange={(value) => updateSettings({ corners: value as CornerStyle })}
            />

            <Heading title="Layout" />
            <OptionRow
              label="Density"
              options={UI_DENSITIES.map((value) => ({
                value,
                label: value[0]!.toUpperCase() + value.slice(1),
              }))}
              value={settings.density}
              onChange={(value) => updateSettings({ density: value as UiDensity })}
            />
            <OptionRow
              label="Text size"
              options={TEXT_SIZES.map((value) => ({
                value,
                label: value === 'xlarge' ? 'XL' : value[0]!.toUpperCase() + value.slice(1),
              }))}
              value={settings.textSize}
              onChange={(value) => updateSettings({ textSize: value as TextSize })}
            />
            <OptionRow
              label="Layout scale"
              options={FONT_SCALES.map((value) => ({
                value,
                label: value === 'xlarge' ? 'Extra large' : value[0]!.toUpperCase() + value.slice(1),
              }))}
              value={settings.fontScale}
              onChange={(value) => updateSettings({ fontScale: value as FontScale })}
            />

            <Heading title="Typography" />
            <AppText size="xs" weight="600" muted style={{ marginBottom: 4 }}>
              Interface font
            </AppText>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {UI_FONTS.map((font) => (
                <ChoiceChip
                  key={font}
                  label={FONT_LABELS[font] ?? font}
                  active={settings.fontFamily === font}
                  fontFamily={fontFamily(font, 500)}
                  onPress={() => updateSettings({ fontFamily: font as UiFont })}
                />
              ))}
            </View>
            <View style={{ marginTop: 12 }}>
              <OptionRow
                label="Interface weight"
                options={WEIGHT_OPTIONS}
                value={settings.fontWeight}
                onChange={(value) => updateSettings({ fontWeight: value as FontWeightChoice })}
              />
            </View>
            <AppText size="xs" weight="600" muted style={{ marginBottom: 4 }}>
              Learning font
            </AppText>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {UI_FONTS.map((font) => (
                <ChoiceChip
                  key={font}
                  label={FONT_LABELS[font] ?? font}
                  active={settings.contentFontFamily === font}
                  fontFamily={fontFamily(font, 500)}
                  onPress={() => updateSettings({ contentFontFamily: font as UiFont })}
                />
              ))}
            </View>
            <View style={{ marginTop: 12 }}>
              <OptionRow
                label="Learning weight"
                options={WEIGHT_OPTIONS}
                value={settings.contentFontWeight}
                onChange={(value) =>
                  updateSettings({ contentFontWeight: value as FontWeightChoice })
                }
              />
            </View>

            <Heading title="Motion" />
            <OptionRow
              label="Motion"
              options={MOTION_CHOICES.map((value) => ({
                value,
                label: value[0]!.toUpperCase() + value.slice(1),
              }))}
              value={settings.motion}
              onChange={(value) => updateSettings({ motion: value as MotionChoice })}
            />

            <Heading title="Advanced colours" />
            <ColorField
              label="Background"
              value={settings.customBackground}
              fallback="#f5f2ec"
              onChange={(customBackground) => updateSettings({ customBackground })}
            />
            <ColorField
              label="Cards"
              value={settings.customSurface}
              fallback="#ffffff"
              onChange={(customSurface) => updateSettings({ customSurface })}
            />
            <ColorField
              label="Text"
              value={settings.customText}
              fallback="#1b1f2a"
              onChange={(customText) => updateSettings({ customText })}
            />
            <ColorField
              label="Borders"
              value={settings.customBorder}
              fallback="#e6e1d7"
              onChange={(customBorder) => updateSettings({ customBorder })}
            />

            <Heading title="Highlight colour" />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5 }}>
              {(HIGHLIGHT_KEYS as readonly HighlightColor[]).map((color) => (
                <Swatch
                  key={color}
                  color={HIGHLIGHT_SWATCHES[color]}
                  active={settings.highlightColor === color}
                  label={color}
                  onPress={() => updateSettings({ highlightColor: color })}
                />
              ))}
            </View>
          </>
        )}

        <ToggleRow
          label="Show Persian text"
          checked={settings.showPersian}
          onChange={(showPersian) => updateSettings({ showPersian })}
        />
        <ToggleRow
          label="Lock action button to bottom-right"
          checked={settings.fabLocked}
          onChange={(fabLocked) => updateSettings({ fabLocked })}
        />
      </Section>

      <Section title="Library">
        <OptionRow
          label="Words per page"
          options={WORDS_PER_PAGE_OPTIONS.map((value) => ({
            value: String(value),
            label: value === -1 ? 'All words' : `${value} words`,
          }))}
          value={String(settings.wordsPerPage)}
          onChange={(value) =>
            updateSettings({ wordsPerPage: Number(value) as typeof settings.wordsPerPage })
          }
        />
        <ToggleRow
          label="Show duplicates button"
          checked={settings.showDuplicates}
          onChange={(showDuplicates) => updateSettings({ showDuplicates })}
        />
      </Section>

      <Section title="Quick access" actions={null}>
        <ToggleRow
          label="Theme switch"
          checked={settings.showQuickTheme}
          onChange={(showQuickTheme) => updateSettings({ showQuickTheme })}
        />
        <ToggleRow
          label="Persian toggle"
          checked={settings.showQuickPersian}
          onChange={(showQuickPersian) => updateSettings({ showQuickPersian })}
        />
        <ToggleRow
          label="Profile switcher"
          checked={settings.showQuickAccounts}
          onChange={(showQuickAccounts) => updateSettings({ showQuickAccounts })}
        />
        <ToggleRow
          label="Sign out"
          checked={settings.showQuickSignOut}
          onChange={(showQuickSignOut) => updateSettings({ showQuickSignOut })}
        />
      </Section>
    </>
  )
}

const WEIGHT_OPTIONS = (FONT_WEIGHTS as readonly FontWeightChoice[])
  .filter((weight) => weight !== 'bold')
  .map((weight) => ({
    value: weight,
    label:
      weight === 'semibold'
        ? 'Semi'
        : weight[0]!.toUpperCase() + weight.slice(1),
  }))

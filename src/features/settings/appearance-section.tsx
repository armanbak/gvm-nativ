import { View } from 'react-native'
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
import { OptionRow, Swatch, ChoiceChip, ColorField, Stepper, ToggleRow, SectionHint } from './controls'
import { FONT_LABELS, fontFamily } from '@/theme/fonts'
import { ACCENTS } from '@/theme/palettes'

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
]

const ACCENT_LABELS: Record<string, string> = {
  indigo: 'Indigo', ocean: 'Ocean', teal: 'Teal', emerald: 'Emerald', amber: 'Amber',
  coral: 'Coral', rose: 'Rose', violet: 'Violet', graphite: 'Graphite', sky: 'Sky',
  lime: 'Lime', fuchsia: 'Fuchsia', copper: 'Copper',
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

const PRESETS: {
  id: string
  name: string
  pack: ThemePack
  accent: AccentColor
  background: BackgroundStyle
  cardStyle: CardStyle
  corners: CornerStyle
  swatches: string[]
}[] = [
  { id: 'linen', name: 'Linen', pack: 'warm', accent: 'indigo', background: 'aura', cardStyle: 'elevated', corners: 'soft', swatches: ['#f5f2ec', '#5563c1', '#ffffff'] },
  { id: 'parchment', name: 'Parchment', pack: 'sand', accent: 'copper', background: 'linen', cardStyle: 'elevated', corners: 'soft', swatches: ['#f7f1e6', '#a9612f', '#fffdf8'] },
  { id: 'midnight', name: 'Midnight', pack: 'mono', accent: 'violet', background: 'mesh', cardStyle: 'glass', corners: 'round', swatches: ['#111113', '#b394e6', '#1a1a1e'] },
  { id: 'neon', name: 'Neon', pack: 'mono', accent: 'fuchsia', background: 'nebula', cardStyle: 'glass', corners: 'round', swatches: ['#111113', '#d38ad9', '#1a1a1e'] },
  { id: 'coastal', name: 'Coastal', pack: 'cool', accent: 'ocean', background: 'aura', cardStyle: 'elevated', corners: 'soft', swatches: ['#f2f5fa', '#2f7fc1', '#ffffff'] },
  { id: 'nordic', name: 'Nordic', pack: 'slate', accent: 'sky', background: 'lagoon', cardStyle: 'flat', corners: 'sharp', swatches: ['#f1f3f6', '#2f8fc4', '#ffffff'] },
  { id: 'deep-sea', name: 'Deep sea', pack: 'ocean', accent: 'teal', background: 'aurora', cardStyle: 'elevated', corners: 'soft', swatches: ['#edf5f7', '#268d8d', '#ffffff'] },
  { id: 'evergreen', name: 'Evergreen', pack: 'forest', accent: 'emerald', background: 'forest-mist', cardStyle: 'elevated', corners: 'soft', swatches: ['#f2f6f0', '#2f8f63', '#ffffff'] },
  { id: 'moss', name: 'Moss', pack: 'mint', accent: 'lime', background: 'forest-mist', cardStyle: 'flat', corners: 'soft', swatches: ['#eef7f2', '#6f9a1f', '#ffffff'] },
  { id: 'blossom', name: 'Blossom', pack: 'blush', accent: 'rose', background: 'sakura', cardStyle: 'glass', corners: 'round', swatches: ['#f9f3f5', '#b8456b', '#ffffff'] },
  { id: 'lavender', name: 'Lavender', pack: 'plum', accent: 'violet', background: 'dusk', cardStyle: 'elevated', corners: 'round', swatches: ['#f6f1f8', '#7a58b8', '#ffffff'] },
  { id: 'espresso', name: 'Espresso', pack: 'coffee', accent: 'amber', background: 'linen', cardStyle: 'elevated', corners: 'soft', swatches: ['#f4f0eb', '#b1780f', '#fffdfa'] },
  { id: 'sunrise', name: 'Sunrise', pack: 'warm', accent: 'coral', background: 'dawn', cardStyle: 'elevated', corners: 'soft', swatches: ['#f5f2ec', '#c2554f', '#ffffff'] },
  { id: 'blue-hour', name: 'Blue hour', pack: 'cool', accent: 'sky', background: 'dusk', cardStyle: 'glass', corners: 'soft', swatches: ['#f2f5fa', '#2f8fc4', '#ffffff'] },
  { id: 'terracotta', name: 'Terracotta', pack: 'sand', accent: 'coral', background: 'sunset', cardStyle: 'flat', corners: 'soft', swatches: ['#f7f1e6', '#c2554f', '#fffdf8'] },
  { id: 'graphite', name: 'Graphite', pack: 'mono', accent: 'graphite', background: 'plain', cardStyle: 'flat', corners: 'sharp', swatches: ['#f4f4f6', '#4b5563', '#ffffff'] },
]

function Heading({ title, hint }: { title: string; hint?: string }) {
  return (
    <View style={{ marginTop: 12, marginBottom: 8 }}>
      <AppText size="sm" weight="700">
        {title}
      </AppText>
      {hint ? (
        <AppText size="xs" muted>
          {hint}
        </AppText>
      ) : null}
    </View>
  )
}

/** Appearance studio: theme mode, presets, palette and every layout knob. */
export function AppearanceSection() {
  const { settings, updateSettings } = useApp()
  const classic = settings.classicDesign

  const activePreset = PRESETS.find(
    (preset) =>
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
        <AppText size="sm" muted style={{ marginBottom: 10 }}>
          Shape the look of every screen. Changes apply instantly and are stored on this device.
        </AppText>
        <ToggleRow
          label="Classic design"
          description="Turns off the theme studio and restores the original layout and colours. Theme and highlight colour keep working."
          checked={classic}
          onChange={(classicDesign) => updateSettings({ classicDesign })}
        />

        <Heading title="Theme" hint="Light, dark or follow your device." />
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
            <Heading title="Highlight colour" hint="Used for saved passages." />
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
            <Heading title="Theme presets" hint="A complete look in one tap." />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {PRESETS.map((preset) => (
                <ChoiceChip
                  key={preset.id}
                  label={preset.name}
                  active={activePreset?.id === preset.id}
                  swatches={preset.swatches}
                  onPress={() =>
                    updateSettings({
                      themePack: preset.pack,
                      accent: preset.accent,
                      background: preset.background,
                      cardStyle: preset.cardStyle,
                      corners: preset.corners,
                    })
                  }
                />
              ))}
            </View>

            <Heading title="Neutral palette" hint="The paper, cards and text under every accent." />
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

            <Heading title="Accent" hint="Buttons, links and active navigation." />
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
            <View style={{ marginTop: 8 }}>
              <ColorField
                label="Custom accent"
                value={settings.customAccent}
                fallback="#5563c1"
                onChange={(customAccent) =>
                  updateSettings({ customAccent, accent: customAccent ? 'custom' : 'indigo' })
                }
              />
            </View>

            <Heading title="Background" hint="What sits behind your content." />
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
            <View style={{ marginTop: 8 }}>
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

            <Heading title="Cards and corners" hint="Surface depth and radius." />
            <OptionRow
              label="Card style"
              options={CARD_STYLES.map((value) => ({ value, label: value[0]!.toUpperCase() + value.slice(1) }))}
              value={settings.cardStyle}
              onChange={(value) => updateSettings({ cardStyle: value as CardStyle })}
            />
            <OptionRow
              label="Corners"
              options={CORNER_STYLES.map((value) => ({ value, label: value[0]!.toUpperCase() + value.slice(1) }))}
              value={settings.corners}
              onChange={(value) => updateSettings({ corners: value as CornerStyle })}
            />

            <Heading title="Layout" hint="Density, type size and scale." />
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

            <Heading title="Typography" hint="Give interface and learning content their own voices." />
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
            <View style={{ marginTop: 10 }}>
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
            <View style={{ marginTop: 10 }}>
              <OptionRow
                label="Learning weight"
                options={WEIGHT_OPTIONS}
                value={settings.contentFontWeight}
                onChange={(value) =>
                  updateSettings({ contentFontWeight: value as FontWeightChoice })
                }
              />
            </View>

            <Heading title="Motion" hint="Animations and transition speed." />
            <OptionRow
              label="Motion"
              options={MOTION_CHOICES.map((value) => ({
                value,
                label: value[0]!.toUpperCase() + value.slice(1),
              }))}
              value={settings.motion}
              onChange={(value) => updateSettings({ motion: value as MotionChoice })}
            />

            <Heading title="Advanced colours" hint="Override tokens when a preset is not quite right." />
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

            <Heading title="Highlight colour" hint="Used for saved passages in the reader." />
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
        <SectionHint text="Choose what the header quick menu offers." />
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

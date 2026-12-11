import { View } from 'react-native'
import type {
  CefrLevel,
  PlayerSeekSeconds,
  PlayerSpeed,
  PlayerTheme,
  PrefetchLookaheadMinutes,
  QueueLimit,
  SubtitleMode,
  SubtitleTap,
} from '@wortschatz/shared'
import {
  CEFR_LEVELS,
  DEFAULT_PLAYER_SUBTITLE_LAYOUT,
  GEMINI_MODELS,
  PLAYER_SEEK_OPTIONS,
  PLAYER_SPEEDS,
  PREFETCH_LOOKAHEAD_OPTIONS,
} from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { Section } from '@/components/ui/layout'
import { AppText } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { SegmentedControl, Select, Slider, Toggle } from '@/components/ui/field'
import { clearSubtitleLayouts, clearSubtitleSyncs } from '@/features/watch/helpers'

const PLAYER_THEME_LABELS: Record<PlayerTheme, string> = {
  app: 'Match app',
  midnight: 'Midnight',
  graphite: 'Graphite',
  paper: 'Paper',
  sand: 'Sand',
  ocean: 'Ocean',
  plum: 'Plum',
}

const LINES_OPTIONS = [1, 2, 3, 4, 5].map((value) => ({
  value: String(value),
  label: value === 1 ? '1 line' : `${value} lines`,
}))

const MODEL_OPTIONS = GEMINI_MODELS.map((model) => ({
  value: model.id,
  label: model.label,
}))

function Help({ children, warning = false }: { children: string; warning?: boolean }) {
  const { theme } = useApp()
  return (
    <AppText
      size="xs"
      muted={!warning}
      color={warning ? theme.colors.warningStrong : undefined}
      style={{ marginTop: 4 }}
    >
      {children}
    </AppText>
  )
}

function InlineSegmentedRow({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: { value: string; label: string }[]
  value: string
  onChange: (value: string) => void
}) {
  return (
    <View
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
        marginBottom: 12,
      }}
    >
      <AppText size="md">{label}</AppText>
      <SegmentedControl options={options} value={value} onChange={onChange} label={label} />
    </View>
  )
}

/** Player defaults and subtitle behaviour shared by every video. */
export function PlayerSection() {
  const { settings, updateSettings } = useApp()
  const layout = settings.playerSubtitleLayout

  return (
    <>
      <Section title="Player defaults">
        <Select
          label="Player color theme"
          options={(Object.keys(PLAYER_THEME_LABELS) as PlayerTheme[]).map((value) => ({
            value,
            label: PLAYER_THEME_LABELS[value],
          }))}
          value={settings.playerTheme}
          onChange={(value) => updateSettings({ playerTheme: value as PlayerTheme })}
        />
        <Select
          label="Playback speed"
          options={PLAYER_SPEEDS.map((value) => ({ value: String(value), label: `${value}×` }))}
          value={String(settings.playerSpeed)}
          onChange={(value) => updateSettings({ playerSpeed: Number(value) as PlayerSpeed })}
        />
        <Select
          label="Video quality"
          options={[
            { value: 'auto', label: 'Auto' },
            { value: 'hd1080', label: '1080p' },
            { value: 'hd720', label: '720p' },
            { value: 'large', label: '480p' },
            { value: 'medium', label: '360p' },
            { value: 'small', label: '240p' },
          ]}
          value={settings.playerQuality}
          onChange={(playerQuality) => updateSettings({ playerQuality })}
        />
        <Select
          label="Rewind / forward step"
          options={PLAYER_SEEK_OPTIONS.map((value) => ({
            value: String(value),
            label: `${value} seconds`,
          }))}
          value={String(settings.playerSeekSeconds)}
          onChange={(value) =>
            updateSettings({ playerSeekSeconds: Number(value) as PlayerSeekSeconds })
          }
        />
        <Help>
          Speed and quality changes inside the player last for this browser session; these are the
          values a new session starts with. The player color theme only changes the control deck
          and subtitle lines — the picture frame stays black.
        </Help>
        <View style={{ gap: 8, marginTop: 12 }}>
          <Toggle
            label="Autoplay the next video in the queue"
            checked={settings.playerAutoplayNext}
            onChange={(playerAutoplayNext) => updateSettings({ playerAutoplayNext })}
          />
          <Toggle
            label="Show related videos beside the player"
            checked={settings.showRelatedVideos}
            onChange={(showRelatedVideos) => updateSettings({ showRelatedVideos })}
          />
          <Toggle
            label="Show suggested starter channels"
            checked={settings.showStarterSuggestions}
            onChange={(showStarterSuggestions) => updateSettings({ showStarterSuggestions })}
          />
        </View>
      </Section>

      <Section title="Subtitles">
        <InlineSegmentedRow
          label="Placement"
          options={[
            { value: 'overlay', label: 'On the video' },
            { value: 'lines', label: 'Lines below' },
          ]}
          value={settings.subtitleMode}
          onChange={(value) => updateSettings({ subtitleMode: value as SubtitleMode })}
        />
        <Select
          label="Subtitle lines"
          options={LINES_OPTIONS}
          value={String(settings.subtitleLines)}
          onChange={(value) =>
            updateSettings({ subtitleLines: Number(value) as 1 | 2 | 3 | 4 | 5 })
          }
        />
        <Select
          label="Lines kept on the video"
          options={LINES_OPTIONS}
          value={String(settings.subtitleOverlayLines)}
          onChange={(value) =>
            updateSettings({ subtitleOverlayLines: Number(value) as 1 | 2 | 3 | 4 | 5 })
          }
        />
        <View style={{ marginTop: 12 }}>
          <Toggle
            label="Follow current subtitle line"
            checked={settings.subtitleFollow}
            onChange={(subtitleFollow) => updateSettings({ subtitleFollow })}
          />
        </View>
        <View style={{ marginTop: 12 }}>
          <Toggle
            label="Blur the video behind subtitles"
            checked={settings.subtitleBlur}
            onChange={(subtitleBlur) => updateSettings({ subtitleBlur })}
          />
        </View>
        <View style={{ marginTop: 12 }}>
          <InlineSegmentedRow
            label="Word tap"
            options={[
              { value: 'persian', label: 'Persian + queue' },
              { value: 'persian_only', label: 'Persian only' },
              { value: 'queue', label: 'Queue only' },
            ]}
            value={settings.subtitleTap}
            onChange={(value) => updateSettings({ subtitleTap: value as SubtitleTap })}
          />
        </View>
      </Section>

      <Section title="Subtitle position">
        <Toggle
          label="Use one position for every video"
          checked={settings.playerUseGlobalLayout}
          onChange={(playerUseGlobalLayout) => updateSettings({ playerUseGlobalLayout })}
        />
        <Help>
          {settings.playerUseGlobalLayout
            ? 'All videos use the position below. Dragging inside a video still updates it for that session.'
            : 'Each video remembers its own position. The position below is the starting point for new videos.'}
        </Help>
        <View style={{ gap: 16, marginTop: 16 }}>
          {(
            [
              { key: 'x', label: 'Horizontal', min: 4, max: 96, unit: '%' },
              { key: 'y', label: 'Vertical', min: 4, max: 96, unit: '%' },
              { key: 'fontSize', label: 'Font size', min: 14, max: 32, unit: 'px' },
            ] as const
          ).map((control) => (
            <View key={control.key}>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: 4,
                }}
              >
                <AppText size="xs" weight="600">
                  {control.label}
                </AppText>
                <AppText size="xs" muted>
                  {`${Math.round(layout[control.key])}${control.unit}`}
                </AppText>
              </View>
              <Slider
                label={control.label}
                value={layout[control.key]}
                min={control.min}
                max={control.max}
                onChange={(value) => updateSettings({ playerSubtitleLayout: { ...layout, [control.key]: value } })}
              />
            </View>
          ))}
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
          <Button
            title="Reset position"
            variant="outline"
            small
            onPress={() =>
              updateSettings({ playerSubtitleLayout: { ...DEFAULT_PLAYER_SUBTITLE_LAYOUT } })
            }
          />
          <Button
            title="Clear per-video positions and sync"
            variant="outline"
            small
            onPress={() =>
              void Promise.all([
                clearSubtitleLayouts().catch(() => undefined),
                clearSubtitleSyncs().catch(() => undefined),
              ])
            }
          />
        </View>
      </Section>

      <Section title="Word lookup">
        <Select
          label="Bubble translation model"
          options={MODEL_OPTIONS}
          value={settings.bubbleModel}
          onChange={(bubbleModel) => updateSettings({ bubbleModel })}
        />
        <Help>
          The instant Persian word bubble and its background prefetch use this model. Lite keeps
          taps fast; a larger model can give more careful meanings.
        </Help>
        <View style={{ marginTop: 8 }}>
          <Help>
            Instant meanings always recognise separable verbs, fixed prepositions and phrases
            (“fange … an” → “anfangen”, “warten auf”, “Angst vor”). Ordinary conjugated or plural
            words keep the form you tapped.
          </Help>
        </View>
        <View style={{ marginTop: 12 }}>
          <Toggle
            label="Prefetch upcoming Persian"
            checked={settings.prefetchPersian}
            onChange={(prefetchPersian) => updateSettings({ prefetchPersian })}
          />
        </View>
        <Help>
          Warms upcoming subtitle words so instant taps open from cache. Playback prefetch only
          runs for the instant Persian tap modes above.
        </Help>
        {settings.subtitleTap === 'queue' && settings.prefetchPersian ? (
          <Help warning>
            Queue only never asks for instant Persian, so playback prefetch is inactive until you
            pick one.
          </Help>
        ) : null}
        {settings.prefetchPersian ? (
          <>
            <View style={{ marginTop: 12 }}>
              <Select
                label="Prefetch from level"
                options={CEFR_LEVELS.map((level) => ({ value: level, label: level }))}
                value={settings.prefetchMinLevel}
                onChange={(value) => updateSettings({ prefetchMinLevel: value as CefrLevel })}
              />
            </View>
            <View style={{ marginTop: 12 }}>
              <Select
                label="Keep next minutes ready"
                options={PREFETCH_LOOKAHEAD_OPTIONS.map((minutes) => ({
                  value: String(minutes),
                  label: minutes === 1 ? '1 minute ahead' : `${minutes} minutes ahead`,
                }))}
                value={String(settings.prefetchLookaheadMinutes)}
                onChange={(value) =>
                  updateSettings({
                    prefetchLookaheadMinutes: Number(value) as PrefetchLookaheadMinutes,
                  })
                }
              />
            </View>
          </>
        ) : null}
        <View style={{ marginTop: 12 }}>
          <Select
            label="Queue limit"
            options={[20, 50, 100, 200].map((value) => ({
              value: String(value),
              label: `${value} words`,
            }))}
            value={String(settings.queueLimit)}
            onChange={(value) => updateSettings({ queueLimit: Number(value) as QueueLimit })}
          />
        </View>
        <View style={{ marginTop: 12 }}>
          <Toggle
            label="Auto-fetch full meanings"
            checked={settings.autoFetchMeanings}
            onChange={(autoFetchMeanings) => updateSettings({ autoFetchMeanings })}
          />
        </View>
        <Help>
          Fetches complete entries for queued words once a batch is ready. Turn this off to look
          meanings up manually.
        </Help>
        {settings.autoFetchMeanings ? (
          <View style={{ marginTop: 12 }}>
            <Select
              label="Auto-fetch batch size"
              options={[3, 5, 10].map((value) => ({
                value: String(value),
                label: `Every ${value} words`,
              }))}
              value={String(settings.autoFetchBatchSize)}
              onChange={(value) =>
                updateSettings({ autoFetchBatchSize: Number(value) as 3 | 5 | 10 })
              }
            />
          </View>
        ) : null}
      </Section>
    </>
  )
}

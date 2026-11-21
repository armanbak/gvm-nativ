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
import { OptionRow, Stepper, ToggleRow, SectionHint } from './controls'

const PLAYER_THEME_LABELS: Record<PlayerTheme, string> = {
  app: 'Match app',
  midnight: 'Midnight',
  graphite: 'Graphite',
  paper: 'Paper',
  sand: 'Sand',
  ocean: 'Ocean',
  plum: 'Plum',
}

const MODEL_OPTIONS = GEMINI_MODELS.map((model) => ({
  value: model.id,
  label: model.label,
}))

/** Player defaults and subtitle behaviour shared by every video. */
export function PlayerSection() {
  const { settings, updateSettings } = useApp()
  const layout = settings.playerSubtitleLayout

  return (
    <>
      <Section title="Player defaults" actions={null}>
        <OptionRow
          label="Player colour theme"
          options={(Object.keys(PLAYER_THEME_LABELS) as PlayerTheme[]).map((value) => ({
            value,
            label: PLAYER_THEME_LABELS[value],
          }))}
          value={settings.playerTheme}
          onChange={(value) => updateSettings({ playerTheme: value as PlayerTheme })}
        />
        <OptionRow
          label="Playback speed"
          options={PLAYER_SPEEDS.map((value) => ({ value: String(value), label: `${value}×` }))}
          value={String(settings.playerSpeed)}
          onChange={(value) => updateSettings({ playerSpeed: Number(value) as PlayerSpeed })}
        />
        <OptionRow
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
        <OptionRow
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
        <SectionHint text="Speed and quality changes inside the player last for this session; these are the values a new session starts with." />
        <ToggleRow
          label="Autoplay the next video in the queue"
          checked={settings.playerAutoplayNext}
          onChange={(playerAutoplayNext) => updateSettings({ playerAutoplayNext })}
        />
        <ToggleRow
          label="Show related videos beside the player"
          checked={settings.showRelatedVideos}
          onChange={(showRelatedVideos) => updateSettings({ showRelatedVideos })}
        />
        <ToggleRow
          label="Show suggested starter channels"
          checked={settings.showStarterSuggestions}
          onChange={(showStarterSuggestions) => updateSettings({ showStarterSuggestions })}
        />
      </Section>

      <Section title="Subtitles" actions={null}>
        <OptionRow
          label="Placement"
          options={[
            { value: 'overlay', label: 'On the video' },
            { value: 'lines', label: 'Lines below' },
          ]}
          value={settings.subtitleMode}
          onChange={(value) => updateSettings({ subtitleMode: value as SubtitleMode })}
        />
        <OptionRow
          label="Subtitle lines"
          options={[1, 2, 3, 4, 5].map((value) => ({ value: String(value), label: `${value}` }))}
          value={String(settings.subtitleLines)}
          onChange={(value) =>
            updateSettings({ subtitleLines: Number(value) as 1 | 2 | 3 | 4 | 5 })
          }
        />
        <OptionRow
          label="Lines kept on the video"
          options={[1, 2, 3, 4, 5].map((value) => ({ value: String(value), label: `${value}` }))}
          value={String(settings.subtitleOverlayLines)}
          onChange={(value) =>
            updateSettings({ subtitleOverlayLines: Number(value) as 1 | 2 | 3 | 4 | 5 })
          }
        />
        <ToggleRow
          label="Follow current subtitle line"
          checked={settings.subtitleFollow}
          onChange={(subtitleFollow) => updateSettings({ subtitleFollow })}
        />
        <ToggleRow
          label="Blur the video behind subtitles"
          checked={settings.subtitleBlur}
          onChange={(subtitleBlur) => updateSettings({ subtitleBlur })}
        />
        <OptionRow
          label="Word tap"
          help="What a tap on a subtitle word does."
          options={[
            { value: 'persian', label: 'Persian + queue' },
            { value: 'persian_only', label: 'Persian only' },
            { value: 'queue', label: 'Queue only' },
          ]}
          value={settings.subtitleTap}
          onChange={(value) => updateSettings({ subtitleTap: value as SubtitleTap })}
        />
      </Section>

      <Section title="Subtitle position" actions={null}>
        <ToggleRow
          label="Use one position for every video"
          checked={settings.playerUseGlobalLayout}
          onChange={(playerUseGlobalLayout) => updateSettings({ playerUseGlobalLayout })}
        />
        <SectionHint
          text={
            settings.playerUseGlobalLayout
              ? 'All videos use this position. Dragging inside a video still updates it for that session.'
              : 'Each video remembers its own position. This is the starting point for new videos.'
          }
        />
        <Stepper
          label="Horizontal"
          value={Math.round(layout.x)}
          min={4}
          max={96}
          format={(value) => `${value}%`}
          onChange={(x) => updateSettings({ playerSubtitleLayout: { ...layout, x } })}
        />
        <Stepper
          label="Vertical"
          value={Math.round(layout.y)}
          min={4}
          max={96}
          format={(value) => `${value}%`}
          onChange={(y) => updateSettings({ playerSubtitleLayout: { ...layout, y } })}
        />
        <Stepper
          label="Font size"
          value={Math.round(layout.fontSize)}
          min={14}
          max={32}
          format={(value) => `${value}px`}
          onChange={(fontSize) => updateSettings({ playerSubtitleLayout: { ...layout, fontSize } })}
        />
        <Button
          title="Reset position"
          variant="outline"
          small
          onPress={() =>
            updateSettings({ playerSubtitleLayout: { ...DEFAULT_PLAYER_SUBTITLE_LAYOUT } })
          }
        />
      </Section>

      <Section title="Word lookup" actions={null}>
        <OptionRow
          label="Bubble translation model"
          help="The instant Persian bubble and its background prefetch use this model."
          options={MODEL_OPTIONS}
          value={settings.bubbleModel}
          onChange={(bubbleModel) => updateSettings({ bubbleModel })}
          wrap={false}
        />
        <ToggleRow
          label="Prefetch upcoming Persian"
          checked={settings.prefetchPersian}
          onChange={(prefetchPersian) => updateSettings({ prefetchPersian })}
        />
        <SectionHint text="Warms upcoming subtitle words so instant taps open from cache. Only runs for the instant Persian tap modes." />
        {settings.subtitleTap === 'queue' && settings.prefetchPersian ? (
          <AppText size="xs" color={undefined} style={{ marginBottom: 8 }}>
            Queue only never asks for instant Persian, so playback prefetch is inactive until you
            pick one.
          </AppText>
        ) : null}
        {settings.prefetchPersian ? (
          <>
            <OptionRow
              label="Prefetch from level"
              options={CEFR_LEVELS.map((level) => ({ value: level, label: level }))}
              value={settings.prefetchMinLevel}
              onChange={(value) => updateSettings({ prefetchMinLevel: value as CefrLevel })}
            />
            <OptionRow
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
          </>
        ) : null}
        <OptionRow
          label="Queue limit"
          options={[20, 50, 100, 200].map((value) => ({
            value: String(value),
            label: `${value} words`,
          }))}
          value={String(settings.queueLimit)}
          onChange={(value) => updateSettings({ queueLimit: Number(value) as QueueLimit })}
        />
        <OptionRow
          label="Auto-fetch full meanings"
          options={[3, 5, 10].map((value) => ({
            value: String(value),
            label: `Every ${value} words`,
          }))}
          value={String(settings.autoFetchBatchSize)}
          onChange={(value) =>
            updateSettings({ autoFetchBatchSize: Number(value) as 3 | 5 | 10 })
          }
        />
      </Section>
    </>
  )
}

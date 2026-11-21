import type { CefrLevel, ReadingPrefetchAheadWords } from '@wortschatz/shared'
import { CEFR_LEVELS, READING_PREFETCH_AHEAD_OPTIONS } from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { Section } from '@/components/ui/layout'
import { AppText } from '@/components/ui/text'
import { OptionRow, ToggleRow } from './controls'

/** Reading-room behaviour: how generated texts warm their tap meanings. */
export function ReadingSection() {
  const { settings, updateSettings } = useApp()

  return (
    <Section title="Reading practice" actions={null}>
      <ToggleRow
        label="Prefetch upcoming reading words"
        checked={settings.readingPrefetch}
        onChange={(readingPrefetch) => updateSettings({ readingPrefetch })}
      />
      <AppText size="sm" muted style={{ marginTop: 4, marginBottom: 14 }}>
        Warms the Persian meaning of words just ahead in a generated text, so a tap opens from
        cache instead of waiting for Gemini. Prefetch pauses whenever an interactive lookup is
        pending.
      </AppText>

      {settings.readingPrefetch ? (
        <>
          <OptionRow
            label="Prefetch from level"
            options={CEFR_LEVELS.map((level) => ({ value: level, label: level }))}
            value={settings.readingPrefetchMinLevel}
            onChange={(value) =>
              updateSettings({ readingPrefetchMinLevel: value as CefrLevel })
            }
          />
          <OptionRow
            label="Keep this many words ready"
            options={READING_PREFETCH_AHEAD_OPTIONS.map((words) => ({
              value: String(words),
              label: `${words} words ahead`,
            }))}
            value={String(settings.readingPrefetchAheadWords)}
            onChange={(value) =>
              updateSettings({
                readingPrefetchAheadWords: Number(value) as ReadingPrefetchAheadWords,
              })
            }
          />
        </>
      ) : null}
    </Section>
  )
}

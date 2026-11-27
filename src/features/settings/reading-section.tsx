import type { CefrLevel, ReadingPrefetchAheadWords } from '@wortschatz/shared'
import { CEFR_LEVELS, READING_PREFETCH_AHEAD_OPTIONS } from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { Section } from '@/components/ui/layout'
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

import { useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native'
import { DownloadSimple, EarSlash, MagnifyingGlass } from 'phosphor-react-native'
import type { CaptionCue } from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { AppText } from '@/components/ui/text'
import { Badge, Button } from '@/components/ui/button'
import { Input } from '@/components/ui/field'
import {
  SUBDL_MISSING_KEY_MESSAGE,
  downloadGermanSubtitleCues,
  readSubdlApiKey,
  searchGermanSubtitlesByName,
  type SubdlSubtitleOption,
} from './subdl'

interface SubdlSubtitlePickerProps {
  /** Title prefilled in the search box (editable before searching). */
  initialQuery: string
  /** Original release file name, when the import flow still has it. */
  fileName?: string | null
  /** Hands the downloaded cues to the import / subtitles flow. */
  onPick: (cues: CaptionCue[]) => void | Promise<void>
  onBack: () => void
}

/**
 * German subtitles from SubDL for the local-videos page. Shows every option
 * SubDL returns for the name — hearing-impaired tracks first, badged for deaf
 * and hard-of-hearing readers — and downloads the tapped one into cues for
 * the caller to save with the video.
 */
export function SubdlSubtitlePicker({
  initialQuery,
  fileName,
  onPick,
  onBack,
}: SubdlSubtitlePickerProps) {
  const { theme } = useApp()
  const [query, setQuery] = useState(initialQuery)
  const [hasKey, setHasKey] = useState<boolean | null>(null)
  const [searching, setSearching] = useState(false)
  const [results, setResults] = useState<SubdlSubtitleOption[] | null>(null)
  const [searchedFor, setSearchedFor] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [downloadingId, setDownloadingId] = useState<string | null>(null)
  const mountedRef = useRef(true)
  const autoSearchedRef = useRef(false)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const searchingRef = useRef(false)

  const runSearch = useCallback(
    async (name: string): Promise<void> => {
      const clean = name.trim()
      if (!clean || searchingRef.current) return
      searchingRef.current = true
      setSearching(true)
      setError(null)
      try {
        const options = await searchGermanSubtitlesByName({ name: clean, fileName })
        if (!mountedRef.current) return
        setResults(options)
        setSearchedFor(clean)
      } catch (searchError) {
        if (!mountedRef.current) return
        setResults(null)
        setError(
          searchError instanceof Error
            ? searchError.message
            : 'SubDL could not be searched.',
        )
      } finally {
        searchingRef.current = false
        if (mountedRef.current) setSearching(false)
      }
    },
    [fileName],
  )

  useEffect(() => {
    let cancelled = false
    void readSubdlApiKey()
      .then((key) => {
        if (cancelled) return
        const found = key.length > 0
        setHasKey(found)
        // With a saved key, search right away: the reader tapped this button
        // expecting the options, not an empty form. Guarded so re-renders
        // never search twice unasked.
        if (found && !autoSearchedRef.current) {
          autoSearchedRef.current = true
          if (initialQuery.trim()) void runSearch(initialQuery)
        }
      })
      .catch(() => {
        if (!cancelled) setHasKey(false)
      })
    return () => {
      cancelled = true
    }
  }, [initialQuery, runSearch])

  async function pick(option: SubdlSubtitleOption): Promise<void> {
    if (downloadingId) return
    setDownloadingId(option.id)
    setError(null)
    try {
      const cues = await downloadGermanSubtitleCues(option)
      await onPick(cues)
    } catch (pickError) {
      if (mountedRef.current) {
        setError(
          pickError instanceof Error
            ? pickError.message
            : 'Those SubDL subtitles could not be downloaded.',
        )
      }
    } finally {
      if (mountedRef.current) setDownloadingId(null)
    }
  }

  if (hasKey === null) {
    return (
      <View style={styles.rowCenter}>
        <ActivityIndicator size="small" color={theme.colors.accent} />
        <AppText size="sm" muted>
          Checking SubDL…
        </AppText>
      </View>
    )
  }

  return (
    <View style={{ gap: 10 }}>
      {hasKey ? (
        <>
          <Input
            label="Search SubDL by name (German)"
            value={query}
            onChangeText={setQuery}
            placeholder="Film or series title"
            maxLength={160}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            onSubmitEditing={() => void runSearch(query)}
          />
          <Button
            title={searching ? 'Searching SubDL…' : 'Search German subtitles'}
            variant="primary"
            full
            icon={<MagnifyingGlass size={16} weight="bold" />}
            disabled={!query.trim() || searching}
            loading={searching}
            onPress={() => void runSearch(query)}
          />
        </>
      ) : (
        <>
          <AppText size="sm" muted>
            {SUBDL_MISSING_KEY_MESSAGE}
          </AppText>
          <AppText size="xs" muted>
            Get a free key at subdl.com/panel/api, then add it in Settings → Player → SubDL
            subtitles.
          </AppText>
        </>
      )}

      {error ? (
        <AppText size="sm" color={theme.colors.warningStrong}>
          {error}
        </AppText>
      ) : null}

      {searching ? (
        <View style={styles.rowCenter}>
          <ActivityIndicator size="small" color={theme.colors.accent} />
          <AppText size="sm" muted>
            Looking for German subtitles…
          </AppText>
        </View>
      ) : results !== null && results.length === 0 ? (
        <AppText size="sm" muted>
          No German subtitles on SubDL for “{searchedFor}”. Try the original title or the
          release file name.
        </AppText>
      ) : results !== null ? (
        <>
          <AppText size="xs" muted>
            {results.length} German subtitle{results.length === 1 ? '' : 's'} · hearing-impaired
            (for deaf readers) shown first
          </AppText>
          {results.map((option, index) => {
            const isFirstHearingImpaired = option.hearingImpaired && index === 0
            const downloading = downloadingId === option.id
            const meta = [
              option.fullSeason
                ? `Season pack${option.season !== null ? ` ${option.season}` : ''}`
                : option.season !== null && option.episode !== null
                  ? `S${option.season}E${option.episode}`
                  : null,
              option.author ? `by ${option.author}` : null,
              option.downloads !== null && option.downloads > 0
                ? `${option.downloads.toLocaleString('de-DE')} downloads`
                : null,
              option.unpackFiles.length > 1
                ? `${option.unpackFiles.length} files`
                : option.format,
            ]
              .filter(Boolean)
              .join(' · ')
            return (
              <Pressable
                key={option.id}
                accessibilityRole="button"
                accessibilityLabel={
                  option.hearingImpaired
                    ? `Download hearing-impaired German subtitles: ${option.releaseName}`
                    : `Download German subtitles: ${option.releaseName}`
                }
                accessibilityState={{ disabled: !!downloadingId, busy: downloading }}
                disabled={!!downloadingId}
                onPress={() => void pick(option)}
                style={({ pressed }) => [
                  styles.option,
                  {
                    backgroundColor:
                      index === 0 && option.hearingImpaired
                        ? theme.colors.accentSoft
                        : pressed
                          ? theme.colors.surface2
                          : theme.colors.surface,
                    borderColor:
                      index === 0 && option.hearingImpaired
                        ? theme.colors.accent
                        : theme.colors.border,
                  },
                ]}
              >
                <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                  <AppText size="sm" weight="600" numberOfLines={2}>
                    {option.releaseName}
                  </AppText>
                  {option.hearingImpaired ? (
                    <View style={styles.badges}>
                      <Badge color={theme.colors.accentStrong}>
                        For deaf & hard-of-hearing
                      </Badge>
                      {isFirstHearingImpaired ? <Badge>First choice</Badge> : null}
                    </View>
                  ) : null}
                  {meta ? (
                    <AppText size="xs" muted numberOfLines={1}>
                      {meta}
                    </AppText>
                  ) : null}
                  <AppText size="xs" muted numberOfLines={1}>
                    SubDL language: {option.rawLanguage ?? '—'} · {option.rawLang ?? '—'}
                  </AppText>
                  {option.name !== option.releaseName ? (
                    <AppText size="xs" muted numberOfLines={1}>
                      {option.name}
                    </AppText>
                  ) : null}
                </View>
                {downloading ? (
                  <ActivityIndicator size="small" color={theme.colors.accentStrong} />
                ) : option.hearingImpaired ? (
                  <EarSlash size={18} color={theme.colors.accentStrong} weight="bold" />
                ) : (
                  <DownloadSimple size={18} color={theme.colors.textMuted} weight="bold" />
                )}
              </Pressable>
            )
          })}
        </>
      ) : null}

      <Button title="Back" variant="ghost" full onPress={onBack} />
    </View>
  )
}

const styles = StyleSheet.create({
  rowCenter: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 12,
    padding: 10,
  },
  badges: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
})

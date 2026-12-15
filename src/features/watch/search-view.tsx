import { useEffect, useMemo, useState } from 'react'
import { Pressable, useWindowDimensions, View } from 'react-native'
import { Image } from 'expo-image'
import { LinearGradient } from 'expo-linear-gradient'
import {
  ArrowUpRight,
  CaretDown,
  Check,
  MagnifyingGlass,
  SlidersHorizontal,
  Sparkle,
  Trash,
  Users,
} from 'phosphor-react-native'
import {
  STARTER_CHANNELS,
  YOUTUBE_CATEGORIES,
  type YoutubeCategoryId,
  type YoutubeChannelSummary,
  type YoutubePlaylistSummary,
  type YoutubeSearchDuration,
  type YoutubeSearchPage,
  type YoutubeSearchResult,
  type YoutubeSearchSort,
  type YoutubeSearchType,
  type YoutubeSearchUpload,
  type YoutubeVideoSummary,
} from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { rgba } from '@/theme/tokens'
import { AppText } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { SegmentedControl } from '@/components/ui/field'
import { Sheet } from '@/components/ui/overlay'
import { searchYoutube } from './watch-api'
import {
  ChannelCard,
  PlaylistCard,
  Pulse,
  SectionHeader,
  VideoRow,
  WatchEmpty,
} from './watch-ui'
import { clearRecentSearches, readRecentSearches, recordRecentSearch } from './helpers'

const TYPES: { value: YoutubeSearchType; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'video', label: 'Videos' },
  { value: 'channel', label: 'Channels' },
  { value: 'playlist', label: 'Playlists' },
  { value: 'live', label: 'Live' },
]

const SORT_OPTIONS: { value: YoutubeSearchSort; label: string }[] = [
  { value: 'relevance', label: 'Relevance' },
  { value: 'date', label: 'Newest' },
  { value: 'views', label: 'View count' },
  { value: 'rating', label: 'Rating' },
]

const UPLOAD_OPTIONS: { value: YoutubeSearchUpload; label: string }[] = [
  { value: 'any', label: 'Any time' },
  { value: 'hour', label: 'Last hour' },
  { value: 'today', label: 'Today' },
  { value: 'week', label: 'This week' },
  { value: 'month', label: 'This month' },
  { value: 'year', label: 'This year' },
]

const DURATION_OPTIONS: { value: YoutubeSearchDuration; label: string }[] = [
  { value: 'any', label: 'Any length' },
  { value: 'short', label: 'Under 4 minutes' },
  { value: 'medium', label: '4–20 minutes' },
  { value: 'long', label: 'Over 20 minutes' },
]

const SUGGESTIONS = ['tagesschau', 'Kurzgesagt', 'MrWissen2go', 'Easy German']

const CATEGORY_SEARCH: Record<YoutubeCategoryId, string> = {
  news: 'tagesschau',
  science: 'Kurzgesagt',
  history: 'Terra X History',
  knowledge: 'MrWissen2go',
  learning: 'Easy German',
}

function resultKey(result: YoutubeSearchResult): string {
  if (result.kind === 'video') return `video:${result.videoId}`
  if (result.kind === 'channel') return `channel:${result.channelId}`
  return `playlist:${result.playlistId}`
}

/**
 * One search filter as a pill that opens a bottom sheet of radio options.
 * The options live in a modal Sheet — never an inline absolute dropdown:
 * inside the page ScrollView an absolutely-positioned menu is painted over
 * (and hit-tested under) the results below it, so its lower options could
 * not be tapped. The sheet renders above everything, always.
 */
function FilterPill<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled = false,
}: {
  label: string
  value: T
  options: { value: T; label: string }[]
  onChange: (value: T) => void
  disabled?: boolean
}) {
  const { theme } = useApp()
  const [open, setOpen] = useState(false)
  const current = options.find((option) => option.value === value)?.label ?? value
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open, disabled }}
        accessibilityLabel={`${label}: ${current}${disabled ? ' (not available for this result type)' : ''}`}
        disabled={disabled}
        onPress={() => setOpen(true)}
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
          borderRadius: 999,
          borderWidth: 1,
          borderColor: open ? theme.colors.accent : theme.colors.border,
          backgroundColor: theme.colors.surface,
          paddingHorizontal: 12,
          paddingVertical: 6,
          opacity: disabled ? 0.45 : pressed ? 0.85 : 1,
        })}
      >
        <AppText size="xs" weight="600" muted>
          {label}
        </AppText>
        <AppText size="xs" weight="600" color={open ? theme.colors.text : undefined}>
          {current}
        </AppText>
        <CaretDown
          size={11}
          weight="bold"
          color={theme.colors.textMuted}
          style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }}
        />
      </Pressable>
      <Sheet visible={open && !disabled} onClose={() => setOpen(false)} title={label} height={60}>
        <View style={{ gap: 2, marginTop: 4 }}>
          {options.map((option) => {
            const active = option.value === value
            return (
              <Pressable
                key={option.value}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                accessibilityLabel={option.label}
                onPress={() => {
                  onChange(option.value)
                  setOpen(false)
                }}
                style={({ pressed }) => ({
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  minHeight: 44,
                  borderRadius: 12,
                  paddingHorizontal: 12,
                  paddingVertical: 8,
                  backgroundColor: active
                    ? theme.colors.accentSoft
                    : pressed
                      ? theme.colors.surface2
                      : 'transparent',
                })}
              >
                <AppText
                  size="sm"
                  weight={active ? '600' : '400'}
                  color={active ? theme.colors.accentStrong : rgba(theme.colors.text, 0.85)}
                >
                  {option.label}
                </AppText>
                {active ? <Check size={16} weight="bold" color={theme.colors.accentStrong} /> : null}
              </Pressable>
            )
          })}
        </View>
      </Sheet>
    </>
  )
}

export function WatchSearchView({
  query,
  followedIds,
  savedPlaylistIds,
  onSearch,
  onPlay,
  onOpenChannel,
  onOpenPlaylist,
  onOpenChannels,
  onSavePlaylist,
  onFollowChannel,
  onUnfollowChannel,
}: {
  query: string
  followedIds: Set<string>
  savedPlaylistIds: Set<string>
  onSearch: (query: string) => void
  onPlay: (video: YoutubeVideoSummary) => void
  onOpenChannel: (channelId: string) => void
  onOpenPlaylist: (playlistId: string) => void
  onOpenChannels: () => void
  onSavePlaylist: (playlist: YoutubePlaylistSummary) => void
  onFollowChannel?: (channel: YoutubeChannelSummary) => void
  onUnfollowChannel?: (channelId: string) => void
}) {
  const { theme, profile } = useApp()
  const { width: windowWidth } = useWindowDimensions()
  const [type, setType] = useState<YoutubeSearchType>('all')
  const [sort, setSort] = useState<YoutubeSearchSort>('relevance')
  const [uploaded, setUploaded] = useState<YoutubeSearchUpload>('any')
  const [duration, setDuration] = useState<YoutubeSearchDuration>('any')
  const [page, setPage] = useState<YoutubeSearchPage | null>(null)
  const [extra, setExtra] = useState<YoutubeSearchResult[]>([])
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState(false)
  const [recent, setRecent] = useState<string[]>([])
  const [recentLoaded, setRecentLoaded] = useState(false)
  const [followingId, setFollowingId] = useState<string | null>(null)

  useEffect(() => {
    void readRecentSearches().then((terms) => {
      setRecent(terms)
      setRecentLoaded(true)
    })
  }, [])

  useEffect(() => {
    if (!query.trim()) {
      const timer = setTimeout(() => {
        setPage(null)
        setExtra([])
        setError(false)
      }, 0)
      return () => clearTimeout(timer)
    }
    let cancelled = false
    const timer = setTimeout(() => {
      setLoading(true)
      setError(false)
      setPage(null)
      setExtra([])
      void searchYoutube(profile?.id ?? '', {
        q: query,
        type,
        sort,
        uploaded,
        duration,
      })
        .then((result) => {
          if (cancelled) return
          setPage(result)
          setLoading(false)
        })
        .catch(() => {
          if (cancelled) return
          setError(true)
          setLoading(false)
        })
      void recordRecentSearch(query).then((terms) => {
        if (!cancelled) setRecent(terms)
      })
    }, 0)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [query, type, sort, uploaded, duration, profile?.id])

  const results = useMemo(() => {
    const all = [...(page?.results ?? []), ...extra]
    const seen = new Set<string>()
    return all.filter((result) => {
      const key = resultKey(result)
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
  }, [page, extra])

  const videos = results.filter(
    (result): result is YoutubeSearchResult & { kind: 'video' } => result.kind === 'video',
  )
  const channels = results.filter(
    (result): result is YoutubeSearchResult & { kind: 'channel' } => result.kind === 'channel',
  )
  const playlists = results.filter(
    (result): result is YoutubeSearchResult & { kind: 'playlist' } => result.kind === 'playlist',
  )

  const activeFilters = sort !== 'relevance' || uploaded !== 'any' || duration !== 'any'
  const summary = [
    TYPES.find((item) => item.value === type)?.label,
    sort !== 'relevance' ? SORT_OPTIONS.find((item) => item.value === sort)?.label : null,
    uploaded !== 'any' ? UPLOAD_OPTIONS.find((item) => item.value === uploaded)?.label : null,
    duration !== 'any' ? DURATION_OPTIONS.find((item) => item.value === duration)?.label : null,
  ]
    .filter(Boolean)
    .join(' · ')

  const explore = useMemo(
    () =>
      YOUTUBE_CATEGORIES.map((category) => ({
        category,
        term: CATEGORY_SEARCH[category.id],
        channel:
          STARTER_CHANNELS.find(
            (channel) => channel.category === category.id && channel.bannerUrl,
          ) ?? STARTER_CHANNELS.find((channel) => channel.category === category.id),
      })),
    [],
  )

  async function loadMore(): Promise<void> {
    if (!page?.nextCursor || loadingMore) return
    setLoadingMore(true)
    try {
      const next = await searchYoutube(profile?.id ?? '', {
        q: query,
        type,
        sort,
        uploaded,
        duration,
        cursor: page.nextCursor,
      })
      setExtra((current) => [...current, ...next.results])
      setPage((current) => (current ? { ...current, nextCursor: next.nextCursor } : next))
    } catch {
      /* the first-page error banner already explains upstream failures */
    } finally {
      setLoadingMore(false)
    }
  }

  function resetFilters(): void {
    setSort('relevance')
    setUploaded('any')
    setDuration('any')
  }

  // YouTube only honours sort/upload/duration for videos (and sort for live):
  // channels and playlists are always relevance-ordered, and live streams
  // have no upload window or length. Sending those filters anyway — or
  // leaving them set when switching back — made the pills look broken, so
  // they are disabled per type and reset the moment the type changes.
  const sortEnabled = type === 'all' || type === 'video' || type === 'live'
  const uploadEnabled = type === 'all' || type === 'video'
  const durationEnabled = type === 'all' || type === 'video'

  function handleTypeChange(next: YoutubeSearchType): void {
    setType(next)
    if (next === 'channel' || next === 'playlist') {
      setSort('relevance')
      setUploaded('any')
      setDuration('any')
    } else if (next === 'live') {
      setUploaded('any')
      setDuration('any')
    }
  }

  if (!query.trim()) {
    return (
      <View style={{ marginTop: 16, gap: 32 }}>
        <View
          style={{
            borderRadius: 28,
            borderWidth: 1,
            borderColor: theme.colors.border,
            backgroundColor: theme.colors.surface,
            paddingHorizontal: 20,
            paddingVertical: 40,
            alignItems: 'center',
            overflow: 'hidden',
            shadowColor: '#14161e',
            shadowOpacity: theme.mode === 'dark' ? 0.25 : 0.05,
            shadowRadius: 6,
            shadowOffset: { width: 0, height: 1 },
            elevation: 1,
          }}
        >
          <View
            pointerEvents="none"
            style={{
              position: 'absolute',
              left: -64,
              top: -80,
              width: 256,
              height: 256,
              borderRadius: 999,
              backgroundColor: rgba(theme.colors.accent, 0.15),
            }}
          />
          <View
            pointerEvents="none"
            style={{
              position: 'absolute',
              right: -40,
              bottom: -96,
              width: 256,
              height: 256,
              borderRadius: 999,
              backgroundColor: rgba('#3f9e9e', 0.15),
            }}
          />
          <View
            style={{
              width: 56,
              height: 56,
              borderRadius: 16,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: theme.colors.surface2,
              shadowColor: '#14161e',
              shadowOpacity: 0.08,
              shadowRadius: 4,
              shadowOffset: { width: 0, height: 1 },
              elevation: 1,
            }}
          >
            <MagnifyingGlass size={26} weight="duotone" color={theme.colors.accentStrong} />
          </View>
          <AppText size="2xl" weight="700" center style={{ marginTop: 16, letterSpacing: -0.5 }}>
            Search all of YouTube
          </AppText>
          <AppText size="sm" muted center leading={1.625} style={{ marginTop: 8, maxWidth: 576 }}>
            German news, science, history and language learning — with captions, transcripts and
            your saved words in one place. Start with a topic or a channel.
          </AppText>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 20, justifyContent: 'center' }}>
            {SUGGESTIONS.map((suggestion) => (
              <Pressable
                key={suggestion}
                accessibilityRole="button"
                onPress={() => onSearch(suggestion)}
                style={({ pressed }) => ({
                  borderRadius: 999,
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                  backgroundColor: theme.colors.surface,
                  paddingHorizontal: 14,
                  paddingVertical: 6,
                  opacity: pressed ? 0.8 : 1,
                })}
              >
                <AppText size="sm" weight="600">
                  {suggestion}
                </AppText>
              </Pressable>
            ))}
          </View>
          {recentLoaded && recent.length > 0 ? (
            <View
              style={{
                marginTop: 28,
                width: '100%',
                maxWidth: 672,
                borderTopWidth: 1,
                borderTopColor: theme.colors.border,
                paddingTop: 20,
                alignItems: 'center',
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <AppText
                  size="xs"
                  weight="700"
                  muted
                  style={{ letterSpacing: 0.9, textTransform: 'uppercase' }}
                >
                  Recent searches
                </AppText>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setRecent([])
                    void clearRecentSearches()
                  }}
                  style={({ pressed }) => ({
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 4,
                    opacity: pressed ? 0.7 : 1,
                  })}
                >
                  <Trash size={12} weight="bold" color={theme.colors.textMuted} />
                  <AppText size="xs" weight="600" muted>
                    Clear
                  </AppText>
                </Pressable>
              </View>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center', marginTop: 8 }}>
                {recent.map((term) => (
                  <Pressable
                    key={term}
                    accessibilityRole="button"
                    onPress={() => onSearch(term)}
                    style={({ pressed }) => ({
                      borderRadius: 999,
                      backgroundColor: theme.colors.surface2,
                      paddingHorizontal: 12,
                      paddingVertical: 6,
                      opacity: pressed ? 0.8 : 1,
                    })}
                  >
                    <AppText size="sm" muted>
                      {term}
                    </AppText>
                  </Pressable>
                ))}
              </View>
            </View>
          ) : null}
        </View>

        <View>
          <SectionHeader
            title="Explore German YouTube"
            description="Curated doorways into the channels people actually learn from."
          />
          <View style={{ gap: 16 }}>
            {explore.map(({ category, term, channel }) => (
              <Pressable
                key={category.id}
                accessibilityLabel={`Explore ${category.label}`}
                onPress={() => onSearch(term)}
                style={{
                  aspectRatio: 16 / 10,
                  borderRadius: 24,
                  overflow: 'hidden',
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                  backgroundColor: theme.colors.surface,
                  shadowColor: '#14161e',
                  shadowOpacity: theme.mode === 'dark' ? 0.25 : 0.06,
                  shadowRadius: 8,
                  shadowOffset: { width: 0, height: 2 },
                  elevation: 1,
                }}
              >
                {channel ? (
                  <Image
                    source={{ uri: channel.bannerUrl || channel.avatarUrl }}
                    style={{ position: 'absolute', left: 0, top: 0, width: '100%', height: '100%', opacity: 0.75 }}
                    contentFit="cover" transition={120}
                  />
                ) : null}
                <View style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.4)' }} />
                <LinearGradient
                  colors={['rgba(0,0,0,0.3)', 'rgba(0,0,0,0.8)', 'rgba(0,0,0,1)']}
                  style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}
                />
                <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: 16 }}>
                  <AppText
                    size="xs"
                    weight="700"
                    color="rgba(255,255,255,0.6)"
                    style={{ fontSize: 10, lineHeight: 14, letterSpacing: 1.8, textTransform: 'uppercase' }}
                  >
                    Explore
                  </AppText>
                  <AppText size="xl" weight="700" color="#fff" style={{ marginTop: 4, letterSpacing: -0.3 }}>
                    {category.label}
                  </AppText>
                  <AppText
                    size="xs"
                    color="rgba(255,255,255,0.8)"
                    numberOfLines={2}
                    leading={1.625}
                    style={{ marginTop: 4 }}
                  >
                    {category.description}
                  </AppText>
                </View>
                <View
                  style={{
                    position: 'absolute',
                    right: 12,
                    top: 12,
                    backgroundColor: 'rgba(255,255,255,0.15)',
                    borderRadius: 999,
                    padding: 8,
                  }}
                >
                  <ArrowUpRight size={15} weight="bold" color="#fff" />
                </View>
              </Pressable>
            ))}
            <Pressable
              accessibilityLabel="All channels"
              onPress={onOpenChannels}
              style={{
                aspectRatio: 16 / 10,
                borderRadius: 24,
                borderWidth: 1,
                borderColor: theme.colors.border,
                overflow: 'hidden',
                shadowColor: '#14161e',
                shadowOpacity: theme.mode === 'dark' ? 0.25 : 0.06,
                shadowRadius: 8,
                shadowOffset: { width: 0, height: 2 },
                elevation: 1,
              }}
            >
              <LinearGradient
                colors={[theme.colors.accentSoft, theme.colors.surface2, theme.colors.dieSoft]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={{ flex: 1, justifyContent: 'flex-end', padding: 16 }}
              >
                <View style={{ position: 'absolute', right: -16, top: -16 }}>
                  <Users size={132} weight="duotone" color={rgba(theme.colors.accent, 0.2)} />
                </View>
                <AppText
                  size="xs"
                  weight="700"
                  color={theme.colors.accentStrong}
                  style={{ fontSize: 10, lineHeight: 14, letterSpacing: 1.8, textTransform: 'uppercase' }}
                >
                  Directory
                </AppText>
                <AppText size="xl" weight="700" style={{ marginTop: 4, letterSpacing: -0.3 }}>
                  All channels
                </AppText>
                <AppText size="xs" muted leading={1.625} style={{ marginTop: 4 }}>
                  {`${STARTER_CHANNELS.length} curated starting points, plus any channel you add.`}
                </AppText>
                <View
                  style={{
                    position: 'absolute',
                    right: 12,
                    top: 12,
                    backgroundColor: rgba(theme.colors.surface, 0.7),
                    borderRadius: 999,
                    padding: 8,
                  }}
                >
                  <ArrowUpRight size={15} weight="bold" color={theme.colors.accentStrong} />
                </View>
              </LinearGradient>
            </Pressable>
          </View>
        </View>
      </View>
    )
  }

  return (
    <View style={{ marginTop: 16, gap: 24 }}>
      <View
        style={{
          // The type switcher has five options; side by side with the title
          // on a phone it squeezed the left column into one character per
          // line. Stack them on narrow screens and give the switcher a row
          // of its own.
          flexDirection: windowWidth >= 720 ? 'row' : 'column',
          flexWrap: 'wrap',
          alignItems: windowWidth >= 720 ? 'flex-end' : 'stretch',
          justifyContent: 'space-between',
          gap: 12,
        }}
      >
        <View style={{ flex: windowWidth >= 720 ? 1 : undefined, minWidth: 0 }}>
          <AppText
            size="xs"
            weight="700"
            muted
            style={{ letterSpacing: 0.9, textTransform: 'uppercase' }}
          >
            Search results
          </AppText>
          <AppText size="xl" weight="700" style={{ letterSpacing: -0.3 }}>
            {query}
          </AppText>
          <AppText size="xs" muted style={{ marginTop: 2 }}>
            {summary}
          </AppText>
        </View>
        <SegmentedControl
          variant="surface"
          options={TYPES}
          value={type}
          onChange={(value) => handleTypeChange(value as YoutubeSearchType)}
          label="Result type"
        />
      </View>

      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: 8,
          borderRadius: 16,
          borderWidth: 1,
          borderColor: theme.colors.border,
          backgroundColor: theme.colors.surface,
          padding: 8,
          shadowColor: '#14161e',
          shadowOpacity: theme.mode === 'dark' ? 0.25 : 0.05,
          shadowRadius: 6,
          shadowOffset: { width: 0, height: 1 },
          elevation: 1,
        }}
      >
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            paddingHorizontal: 6,
          }}
        >
          <SlidersHorizontal size={14} weight="bold" color={theme.colors.textMuted} />
          <AppText
            size="xs"
            weight="700"
            muted
            style={{ fontSize: 10, lineHeight: 14, letterSpacing: 1.4, textTransform: 'uppercase' }}
          >
            Filters
          </AppText>
        </View>
        <FilterPill
          label="Sort"
          value={sort}
          options={SORT_OPTIONS}
          onChange={setSort}
          disabled={!sortEnabled}
        />
        <FilterPill
          label="Uploaded"
          value={uploaded}
          options={UPLOAD_OPTIONS}
          onChange={setUploaded}
          disabled={!uploadEnabled}
        />
        <FilterPill
          label="Duration"
          value={duration}
          options={DURATION_OPTIONS}
          onChange={setDuration}
          disabled={!durationEnabled}
        />
        {activeFilters ? (
          <Pressable
            accessibilityRole="button"
            onPress={resetFilters}
            style={({ pressed }) => ({
              borderRadius: 999,
              paddingHorizontal: 10,
              paddingVertical: 6,
              opacity: pressed ? 0.7 : 1,
            })}
          >
            <AppText size="xs" weight="600" muted>
              Reset
            </AppText>
          </Pressable>
        ) : null}
        <View style={{ marginLeft: 'auto', paddingHorizontal: 8 }}>
          <AppText size="xs" muted>
            {results.length > 0 ? `${results.length} results` : 'Searching public YouTube'}
          </AppText>
        </View>
      </View>

      {error ? (
        <View
          style={{
            borderRadius: 16,
            borderWidth: 1,
            borderColor: rgba(theme.colors.danger, 0.3),
            backgroundColor: rgba(theme.colors.dangerSoft, 0.5),
            padding: 16,
          }}
        >
          <AppText size="sm" weight="600">
            YouTube did not answer.
          </AppText>
          <AppText size="sm" muted style={{ marginTop: 2 }}>
            Wait a moment, then try the search again.
          </AppText>
        </View>
      ) : null}

      {loading && results.length === 0 ? (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            borderRadius: 16,
            borderWidth: 1,
            borderColor: theme.colors.border,
            backgroundColor: theme.colors.surface,
            padding: 16,
          }}
        >
          <Pulse>
            <Sparkle size={18} weight="duotone" color={theme.colors.accentStrong} />
          </Pulse>
          <AppText size="sm" muted>
            Searching YouTube…
          </AppText>
        </View>
      ) : null}

      {!loading && !error && results.length === 0 ? (
        <WatchEmpty title="No results">
          <AppText size="sm" muted center>
            Try a shorter search, a channel handle, or switch the filter.
          </AppText>
        </WatchEmpty>
      ) : null}

      {videos.length > 0 ? (
        <View>
          <SectionHeader
            title="Videos"
            description="Tap a result to open the player with German subtitles."
          />
          <View style={{ gap: 20 }}>
            {videos.map((video) => (
              <VideoRow
                key={video.videoId}
                video={video}
                onPlay={() => onPlay(video)}
                onOpenChannel={
                  video.channelId ? () => onOpenChannel(video.channelId!) : undefined
                }
              />
            ))}
          </View>
        </View>
      ) : null}

      {channels.length > 0 ? (
        <View>
          <SectionHeader
            title="Channels"
            description="Follow a channel to put its latest uploads into your home feed."
          />
          <View style={{ gap: 16 }}>
            {channels.map((channel) => (
              <ChannelCard
                key={channel.channelId}
                channel={channel}
                following={followedIds.has(channel.channelId)}
                compact
                onOpen={() => onOpenChannel(channel.channelId)}
                onToggleFollow={
                  onFollowChannel && !followedIds.has(channel.channelId)
                    ? () => {
                        setFollowingId(channel.channelId)
                        void Promise.resolve(onFollowChannel(channel)).finally(() =>
                          setFollowingId(null),
                        )
                      }
                    : onUnfollowChannel && followedIds.has(channel.channelId)
                      ? () => {
                          setFollowingId(channel.channelId)
                          void Promise.resolve(onUnfollowChannel(channel.channelId)).finally(() =>
                            setFollowingId(null),
                          )
                        }
                      : onFollowChannel
                        ? () => onOpenChannel(channel.channelId)
                        : undefined
                }
                busy={followingId === channel.channelId}
              />
            ))}
          </View>
        </View>
      ) : null}

      {playlists.length > 0 ? (
        <View>
          <SectionHeader
            title="Playlists"
            description="Open a public playlist and study its videos with subtitles."
          />
          <View style={{ gap: 16 }}>
            {playlists.map((playlist) => (
              <PlaylistCard
                key={playlist.playlistId}
                playlist={playlist}
                saved={savedPlaylistIds.has(playlist.playlistId)}
                onOpen={() => onOpenPlaylist(playlist.playlistId)}
                onSave={() => onSavePlaylist(playlist)}
              />
            ))}
          </View>
        </View>
      ) : null}

      {page?.nextCursor ? (
        <View style={{ alignItems: 'center' }}>
          <Button
            title={loadingMore ? 'Loading…' : 'Load more'}
            variant="outline"
            disabled={loadingMore}
            style={{ minWidth: 200, alignSelf: 'center' }}
            onPress={() => void loadMore()}
          />
        </View>
      ) : null}
    </View>
  )
}

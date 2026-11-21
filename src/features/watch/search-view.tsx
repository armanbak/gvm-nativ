import { useEffect, useMemo, useState } from 'react'
import { Image, Pressable, View } from 'react-native'
import {
  ArrowUpRight,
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
import { AppText } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Input, SegmentedControl, Select } from '@/components/ui/field'
import { Sheet } from '@/components/ui/overlay'
import { Section } from '@/components/ui/layout'
import { searchYoutube } from './watch-api'
import {
  ChannelCard,
  PlaylistCard,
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
}) {
  const { theme, profile } = useApp()
  const [input, setInput] = useState(query)
  const [type, setType] = useState<YoutubeSearchType>('all')
  const [sort, setSort] = useState<YoutubeSearchSort>('relevance')
  const [uploaded, setUploaded] = useState<YoutubeSearchUpload>('any')
  const [duration, setDuration] = useState<YoutubeSearchDuration>('any')
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [page, setPage] = useState<YoutubeSearchPage | null>(null)
  const [extra, setExtra] = useState<YoutubeSearchResult[]>([])
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState(false)
  const [recent, setRecent] = useState<string[]>([])
  const [recentLoaded, setRecentLoaded] = useState(false)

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

  const searchField = (
    <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
      <View style={{ flex: 1 }}>
        <Input
          value={input}
          onChangeText={setInput}
          placeholder="Search all of YouTube"
          returnKeyType="search"
          autoCapitalize="none"
          autoCorrect={false}
          onSubmitEditing={() => onSearch(input.trim())}
        />
      </View>
      <Button
        title="Search"
        variant="primary"
        icon={<MagnifyingGlass size={16} weight="bold" />}
        onPress={() => onSearch(input.trim())}
      />
    </View>
  )

  if (!query.trim()) {
    return (
      <View style={{ gap: 20 }}>
        {searchField}
        <View
          style={{
            borderRadius: 24,
            borderWidth: 1,
            borderColor: theme.colors.border,
            backgroundColor: theme.colors.surface,
            padding: 22,
            alignItems: 'center',
          }}
        >
          <View
            style={{
              width: 54,
              height: 54,
              borderRadius: 18,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: theme.colors.accentSoft,
            }}
          >
            <MagnifyingGlass size={26} weight="duotone" color={theme.colors.accentStrong} />
          </View>
          <AppText size="xl" weight="700" center style={{ marginTop: 14 }}>
            Search all of YouTube
          </AppText>
          <AppText size="sm" muted center style={{ marginTop: 6, maxWidth: 340 }}>
            German news, science, history and language learning — with captions, transcripts and
            your saved words in one place.
          </AppText>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14, justifyContent: 'center' }}>
            {SUGGESTIONS.map((suggestion) => (
              <Button
                key={suggestion}
                title={suggestion}
                small
                variant="outline"
                onPress={() => {
                  setInput(suggestion)
                  onSearch(suggestion)
                }}
              />
            ))}
          </View>
          {recentLoaded && recent.length > 0 ? (
            <View style={{ marginTop: 18, width: '100%', borderTopWidth: 1, borderTopColor: theme.colors.border, paddingTop: 14 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 12 }}>
                <AppText size="xs" weight="700" muted style={{ letterSpacing: 0.7, textTransform: 'uppercase' }}>
                  Recent searches
                </AppText>
                <Button
                  title="Clear"
                  small
                  variant="ghost"
                  icon={<Trash size={12} weight="bold" />}
                  onPress={() => {
                    setRecent([])
                    void clearRecentSearches()
                  }}
                />
              </View>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center', marginTop: 8 }}>
                {recent.map((term) => (
                  <Button
                    key={term}
                    title={term}
                    small
                    variant="soft"
                    onPress={() => {
                      setInput(term)
                      onSearch(term)
                    }}
                  />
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
          <View style={{ gap: 14 }}>
            {explore.map(({ category, term, channel }) => (
              <Pressable
                key={category.id}
                accessibilityLabel={`Explore ${category.label}`}
                onPress={() => {
                  setInput(term)
                  onSearch(term)
                }}
                style={{
                  aspectRatio: 16 / 9,
                  borderRadius: 22,
                  overflow: 'hidden',
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                  backgroundColor: '#111',
                }}
              >
                {channel ? (
                  <Image
                    source={{ uri: channel.bannerUrl || channel.avatarUrl }}
                    style={{ width: '100%', height: '100%', opacity: 0.75 }}
                  />
                ) : null}
                <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, top: 0, backgroundColor: 'rgba(0,0,0,0.45)' }} />
                <View style={{ position: 'absolute', left: 16, right: 16, bottom: 14 }}>
                  <AppText size="xs" weight="700" color="rgba(255,255,255,0.7)" style={{ letterSpacing: 1.4, textTransform: 'uppercase' }}>
                    Explore
                  </AppText>
                  <AppText size="xl" weight="700" color="#fff" style={{ marginTop: 2 }}>
                    {category.label}
                  </AppText>
                  <AppText size="xs" color="rgba(255,255,255,0.82)" numberOfLines={2} style={{ marginTop: 2 }}>
                    {category.description}
                  </AppText>
                </View>
                <View style={{ position: 'absolute', right: 12, top: 12, backgroundColor: 'rgba(255,255,255,0.18)', borderRadius: 999, padding: 7 }}>
                  <ArrowUpRight size={15} weight="bold" color="#fff" />
                </View>
              </Pressable>
            ))}
            <Pressable
              accessibilityLabel="All channels"
              onPress={onOpenChannels}
              style={{
                borderRadius: 22,
                borderWidth: 1,
                borderColor: theme.colors.border,
                backgroundColor: theme.colors.surface,
                padding: 18,
                gap: 4,
              }}
            >
              <Users size={26} color={theme.colors.accentStrong} />
              <AppText size="lg" weight="700" style={{ marginTop: 4 }}>
                All channels
              </AppText>
              <AppText size="sm" muted>
                {STARTER_CHANNELS.length} curated starting points, plus any channel you add.
              </AppText>
            </Pressable>
          </View>
        </View>
      </View>
    )
  }

  return (
    <View style={{ gap: 16 }}>
      {searchField}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <AppText size="xs" weight="700" muted style={{ letterSpacing: 0.7, textTransform: 'uppercase' }}>
            Search results
          </AppText>
          <AppText size="lg" weight="700" numberOfLines={1}>
            {query}
          </AppText>
          <AppText size="xs" muted numberOfLines={1}>
            {summary}
          </AppText>
        </View>
        <Button
          title="Filters"
          small
          variant={activeFilters ? 'soft' : 'outline'}
          icon={<SlidersHorizontal size={14} weight="bold" />}
          onPress={() => setFiltersOpen(true)}
        />
      </View>

      <SegmentedControl
        options={TYPES}
        value={type}
        onChange={(value) => setType(value as YoutubeSearchType)}
      />

      <Sheet
        visible={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        title="Search filters"
        height={60}
        footer={
          <Button
            title="Done"
            variant="primary"
            full
            onPress={() => setFiltersOpen(false)}
          />
        }
      >
        <Select
          label="Sort by"
          value={sort}
          options={SORT_OPTIONS}
          onChange={(value) => setSort(value as YoutubeSearchSort)}
        />
        <Select
          label="Uploaded"
          value={uploaded}
          options={UPLOAD_OPTIONS}
          onChange={(value) => setUploaded(value as YoutubeSearchUpload)}
        />
        <Select
          label="Duration"
          value={duration}
          options={DURATION_OPTIONS}
          onChange={(value) => setDuration(value as YoutubeSearchDuration)}
        />
        {activeFilters ? (
          <Button
            title="Reset filters"
            variant="ghost"
            full
            onPress={() => {
              setSort('relevance')
              setUploaded('any')
              setDuration('any')
            }}
          />
        ) : null}
      </Sheet>

      {error ? (
        <View style={{ borderRadius: 16, borderWidth: 1, borderColor: theme.colors.danger, padding: 14 }}>
          <AppText size="sm" weight="600">
            YouTube did not answer.
          </AppText>
          <AppText size="sm" muted>
            Wait a moment, then try the search again.
          </AppText>
        </View>
      ) : null}

      {loading && results.length === 0 ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Sparkle size={18} weight="duotone" color={theme.colors.accentStrong} />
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
        <Section title="Videos">
          <View style={{ gap: 16 }}>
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
        </Section>
      ) : null}

      {channels.length > 0 ? (
        <Section title="Channels">
          <View style={{ gap: 14 }}>
            {channels.map((channel) => (
              <ChannelCard
                key={channel.channelId}
                channel={channel}
                following={followedIds.has(channel.channelId)}
                onOpen={() => onOpenChannel(channel.channelId)}
                onToggleFollow={() => onOpenChannel(channel.channelId)}
              />
            ))}
          </View>
        </Section>
      ) : null}

      {playlists.length > 0 ? (
        <Section title="Playlists">
          <View style={{ gap: 18 }}>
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
        </Section>
      ) : null}

      {page?.nextCursor ? (
        <Button
          title={loadingMore ? 'Loading…' : 'Load more'}
          variant="outline"
          full
          loading={loadingMore}
          onPress={() => void loadMore()}
        />
      ) : null}
    </View>
  )
}

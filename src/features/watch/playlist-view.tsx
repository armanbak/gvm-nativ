import { useEffect, useMemo, useState } from 'react'
import { Image, Pressable, View } from 'react-native'
import { ArrowLeft, BookmarkSimple, Check, List, Play, Plus } from 'phosphor-react-native'
import type { SavedPlaylist } from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { AppText } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Input, Select } from '@/components/ui/field'
import { Section } from '@/components/ui/layout'
import {
  createLibraryVideo,
  createVideoGroup,
  fetchPlaylistPage,
  savePlaylist,
  type PlaylistPage,
  type VideoGroupWithVideos,
} from '@/lib/videos'
import { Thumbnail, WatchEmpty } from './watch-ui'

interface PlaylistVideo {
  videoId: string
  title: string
  thumbnailUrl?: string
  channelId?: string | null
  channelTitle?: string
  durationText?: string | null
}

export function WatchPlaylistView({
  playlistId,
  saved,
  groups,
  onBack,
  onPlay,
  onChanged,
}: {
  playlistId: string
  saved: SavedPlaylist | null
  groups: VideoGroupWithVideos[]
  onBack: () => void
  onPlay: (videoId: string, title: string) => void
  onChanged: () => void
}) {
  const { theme, profile } = useApp()
  const [query, setQuery] = useState('')
  const [debounced, setDebounced] = useState('')
  const [videos, setVideos] = useState<PlaylistVideo[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [title, setTitle] = useState<string | null>(null)
  const [thumbnailUrl, setThumbnailUrl] = useState<string | null>(null)
  const [channelTitle, setChannelTitle] = useState<string | null>(null)
  const [videoCountText, setVideoCountText] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [selectMode, setSelectMode] = useState(false)
  const [targetGroupId, setTargetGroupId] = useState('')

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query.trim()), 350)
    return () => clearTimeout(timer)
  }, [query])

  useEffect(() => {
    let cancelled = false
    const timer = setTimeout(() => {
      setLoading(true)
      setProblem(null)
      void fetchPlaylistPage(profile?.id ?? '', playlistId, null, 25, debounced)
        .then((page) => {
          if (cancelled) return
          setVideos(page.videos)
          setCursor(page.nextCursor)
          setTitle(page.title)
          setThumbnailUrl(page.thumbnailUrl ?? page.videos[0]?.thumbnailUrl ?? null)
          setChannelTitle(page.channelTitle ?? page.videos[0]?.channelTitle ?? null)
          setVideoCountText(page.videoCountText ?? null)
          setSelected(new Set())
          setLoading(false)
        })
        .catch(() => {
          if (cancelled) return
          setProblem('That playlist could not be read. Try its videos one by one.')
          setLoading(false)
        })
    }, 0)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [playlistId, debounced, profile?.id])

  const selectedVideos = useMemo(
    () => videos.filter((video) => selected.has(video.videoId)),
    [videos, selected],
  )
  const effectiveGroupId = targetGroupId || saved?.groupId || groups[0]?.id || ''

  function toggleSelect(videoId: string): void {
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(videoId)) next.delete(videoId)
      else next.add(videoId)
      return next
    })
  }

  async function loadMore(): Promise<void> {
    if (!cursor || loadingMore) return
    setLoadingMore(true)
    try {
      const page: PlaylistPage = await fetchPlaylistPage(
        profile?.id ?? '',
        playlistId,
        cursor,
        25,
        debounced,
      )
      setVideos((current) => {
        const seen = new Set(current.map((video) => video.videoId))
        return [...current, ...page.videos.filter((video) => !seen.has(video.videoId))]
      })
      setCursor(page.nextCursor)
      if (page.title && !title) setTitle(page.title)
      if (!thumbnailUrl) setThumbnailUrl(page.thumbnailUrl ?? page.videos[0]?.thumbnailUrl ?? null)
    } catch {
      setProblem('More videos could not be loaded. Try again.')
    } finally {
      setLoadingMore(false)
    }
  }

  async function handleSave(): Promise<void> {
    if (!profile || busy) return
    setBusy(true)
    setStatus(null)
    try {
      await savePlaylist(profile.id, {
        playlistId,
        title: title ?? undefined,
        groupId: targetGroupId || undefined,
        groupName: !targetGroupId && !saved ? (title ?? undefined) : undefined,
        thumbnailUrl,
        channelTitle,
        videoCountText,
      })
      onChanged()
      setStatus(saved ? 'Playlist updated.' : 'Playlist saved — selected videos can go to its group.')
    } catch {
      setStatus('That playlist could not be saved. Try again.')
    } finally {
      setBusy(false)
    }
  }

  async function handleImport(): Promise<void> {
    if (!profile || busy) return
    if (selectedVideos.length === 0) {
      setStatus('Select at least one video to import.')
      return
    }
    setBusy(true)
    setStatus(null)
    try {
      let groupId = targetGroupId || saved?.groupId || groups[0]?.id || ''
      if (!groupId) {
        const group = await createVideoGroup(profile.id, (title ?? 'Playlist').slice(0, 60))
        groupId = group.id
      }
      if (!saved) {
        await savePlaylist(profile.id, {
          playlistId,
          title: title ?? undefined,
          groupId,
          thumbnailUrl,
          channelTitle,
          videoCountText,
        })
      }
      let added = 0
      let skipped = 0
      for (const video of selectedVideos) {
        const row = await createLibraryVideo(profile.id, {
          groupId,
          videoId: video.videoId,
          title: video.title,
          thumbnailUrl: video.thumbnailUrl,
          channelId: video.channelId,
          channelTitle: video.channelTitle,
          durationText: video.durationText,
        })
        if (row) added += 1
        else skipped += 1
      }
      setSelected(new Set())
      onChanged()
      setStatus(
        added === 0
          ? 'Those videos are already in that group.'
          : `Added ${added} video${added === 1 ? '' : 's'}${skipped > 0 ? ` (${skipped} already saved).` : '.'}`,
      )
    } catch {
      setStatus('Those videos could not be imported. Try again.')
    } finally {
      setBusy(false)
    }
  }

  const displayTitle = title ?? saved?.title ?? 'Playlist'
  const displayThumb = thumbnailUrl ?? saved?.thumbnailUrl ?? null
  const displayChannel = channelTitle ?? saved?.channelTitle ?? null
  const displayCount = videoCountText ?? saved?.videoCountText ?? null

  return (
    <View style={{ gap: 16 }}>
      <Button
        title="Back"
        small
        variant="ghost"
        icon={<ArrowLeft size={16} weight="bold" />}
        onPress={onBack}
      />

      <View
        style={{
          borderRadius: 22,
          overflow: 'hidden',
          borderWidth: 1,
          borderColor: theme.colors.border,
          backgroundColor: theme.colors.surface,
        }}
      >
        <View style={{ height: 150, backgroundColor: '#111' }}>
          {displayThumb ? (
            <Image source={{ uri: displayThumb }} style={{ width: '100%', height: '100%' }} />
          ) : (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
              <List size={38} color="#fff" />
            </View>
          )}
          <View
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: 0,
              top: 0,
              backgroundColor: 'rgba(0,0,0,0.45)',
            }}
          />
          <View style={{ position: 'absolute', left: 16, right: 16, bottom: 12 }}>
            <AppText size="lg" weight="700" color="#fff" numberOfLines={2}>
              {displayTitle}
            </AppText>
            <AppText size="xs" weight="600" color="rgba(255,255,255,0.82)" numberOfLines={1}>
              {[displayChannel, displayCount ?? `${videos.length}${cursor ? '+' : ''} videos`]
                .filter(Boolean)
                .join(' · ')}
            </AppText>
          </View>
          {saved ? (
            <View
              style={{
                position: 'absolute',
                right: 12,
                top: 12,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 4,
                backgroundColor: 'rgba(255,255,255,0.2)',
                borderRadius: 999,
                paddingHorizontal: 10,
                paddingVertical: 5,
              }}
            >
              <Check size={13} weight="bold" color="#fff" />
              <AppText size="xs" weight="700" color="#fff">
                Saved
              </AppText>
            </View>
          ) : (
            <View style={{ position: 'absolute', right: 12, top: 12 }}>
              <Button
                title={busy ? 'Saving…' : 'Save playlist'}
                small
                variant="soft"
                icon={<BookmarkSimple size={14} weight="bold" />}
                loading={busy}
                onPress={() => void handleSave()}
              />
            </View>
          )}
        </View>
      </View>

      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Button
          title="Play first"
          variant="primary"
          small
          icon={<Play size={15} weight="fill" />}
          disabled={videos.length === 0}
          onPress={() => {
            const first = videos[0]
            if (first) onPlay(first.videoId, first.title)
          }}
        />
        <Button
          title={selectMode ? 'Done selecting' : 'Select videos'}
          variant={selectMode ? 'soft' : 'outline'}
          small
          onPress={() => {
            setSelectMode((value) => !value)
            if (selectMode) setSelected(new Set())
          }}
        />
      </View>

      <Input
        value={query}
        onChangeText={setQuery}
        placeholder="Search this playlist"
        autoCapitalize="none"
        autoCorrect={false}
      />

      {selectMode ? (
        <Section title="Import selected">
          <AppText size="sm" muted>
            {selectedVideos.length} selected
          </AppText>
          {groups.length > 0 ? (
            <Select
              label="Video group"
              value={effectiveGroupId}
              options={groups.map((group) => ({ value: group.id, label: group.name }))}
              onChange={setTargetGroupId}
            />
          ) : (
            <AppText size="sm" muted style={{ marginBottom: 8 }}>
              A group will be created from the playlist title.
            </AppText>
          )}
          <Button
            title={busy ? 'Importing…' : `Import ${selectedVideos.length || ''}`}
            variant="primary"
            small
            icon={<Plus size={15} weight="bold" />}
            loading={busy}
            disabled={selectedVideos.length === 0}
            onPress={() => void handleImport()}
          />
        </Section>
      ) : null}

      {problem ? (
        <View style={{ borderRadius: 16, borderWidth: 1, borderColor: theme.colors.danger, padding: 14 }}>
          <AppText size="sm" muted>
            {problem}
          </AppText>
        </View>
      ) : null}
      {status ? (
        <AppText size="sm" muted>
          {status}
        </AppText>
      ) : null}

      {loading ? (
        <AppText size="sm" muted>
          Reading the playlist…
        </AppText>
      ) : videos.length === 0 && !problem ? (
        <WatchEmpty title="No videos found">
          <AppText size="sm" muted center>
            Try a different search inside this playlist.
          </AppText>
        </WatchEmpty>
      ) : (
        <View style={{ gap: 12 }}>
          {videos.map((video) => {
            const checked = selected.has(video.videoId)
            return (
              <View key={video.videoId} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                {selectMode ? (
                  <Pressable
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked }}
                    accessibilityLabel={`Select ${video.title}`}
                    onPress={() => toggleSelect(video.videoId)}
                    style={{
                      width: 24,
                      height: 24,
                      borderRadius: 6,
                      borderWidth: 2,
                      borderColor: checked ? theme.colors.accent : theme.colors.borderStrong,
                      backgroundColor: checked ? theme.colors.accent : 'transparent',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {checked ? <Check size={14} weight="bold" color={theme.colors.onAccent} /> : null}
                  </Pressable>
                ) : null}
                <Pressable
                  onPress={() =>
                    selectMode ? toggleSelect(video.videoId) : onPlay(video.videoId, video.title)
                  }
                  style={{ width: 118 }}
                >
                  <Thumbnail
                    uri={video.thumbnailUrl ?? `https://i.ytimg.com/vi/${video.videoId}/hqdefault.jpg`}
                    duration={video.durationText ?? null}
                  />
                </Pressable>
                <Pressable
                  onPress={() =>
                    selectMode ? toggleSelect(video.videoId) : onPlay(video.videoId, video.title)
                  }
                  style={{ flex: 1, minWidth: 0 }}
                >
                  <AppText size="sm" weight="600" numberOfLines={2}>
                    {video.title}
                  </AppText>
                  <AppText size="xs" muted numberOfLines={1}>
                    {video.channelTitle ?? displayChannel ?? 'YouTube'}
                  </AppText>
                </Pressable>
              </View>
            )
          })}
        </View>
      )}

      {cursor ? (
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

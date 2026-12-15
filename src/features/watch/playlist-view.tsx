import { useEffect, useMemo, useState } from 'react'
import { ActivityIndicator, Pressable, useWindowDimensions, View } from 'react-native'
import { Image } from 'expo-image'
import { LinearGradient } from 'expo-linear-gradient'
import { ArrowLeft, BookmarkSimple, Check, List, PencilSimple, Play, Plus } from 'phosphor-react-native'
import { useApp } from '@/state/app-provider'
import { rgba } from '@/theme/tokens'
import { AppText } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Input, Select } from '@/components/ui/field'
import {
  createLibraryVideo,
  createVideoGroup,
  deleteSavedPlaylist,
  fetchPlaylistPage,
  savePlaylist,
  type PlaylistPage,
  type SavedPlaylistLocal,
  type VideoGroupWithVideos,
} from '@/lib/videos'
import { EditPlaylistSheet } from './dialogs'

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
  saved: SavedPlaylistLocal | null
  groups: VideoGroupWithVideos[]
  onBack: () => void
  onPlay: (videoId: string, title: string) => void
  onChanged: () => void
}) {
  const { theme, profile } = useApp()
  const { width } = useWindowDimensions()
  const wide = width >= 640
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
  const [targetGroupId, setTargetGroupId] = useState('')
  /** Optional own name, used when this playlist is first saved from here. */
  const [saveName, setSaveName] = useState('')
  const [editOpen, setEditOpen] = useState(false)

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
  const effectiveGroupId = targetGroupId || saved?.groupId || ''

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
      setStatus('More videos could not be loaded. Try again.')
    } finally {
      setLoadingMore(false)
    }
  }

  /** The custom name to store on save, when it differs from YouTube's title. */
  const customSaveName = ((): string | undefined => {
    const clean = saveName.trim()
    const youtubeTitle = title ?? saved?.title ?? ''
    return clean && clean !== youtubeTitle ? clean : undefined
  })()

  async function handleSave(): Promise<void> {
    if (!profile || busy) return
    setBusy(true)
    setStatus(null)
    try {
      await savePlaylist(profile.id, {
        playlistId,
        title: title ?? undefined,
        customTitle: customSaveName,
        groupId: targetGroupId || undefined,
        groupName:
          !targetGroupId && !saved ? (customSaveName ?? title ?? undefined) : undefined,
        thumbnailUrl,
        channelTitle,
        videoCountText,
      })
      onChanged()
      setStatus(saved ? 'Playlist updated.' : 'Playlist saved with its cover on this phone.')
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
      let groupId = effectiveGroupId
      if (!groupId) {
        const group = await createVideoGroup(
          profile.id,
          (customSaveName ?? title ?? 'Playlist').slice(0, 60),
        )
        groupId = group.id
      }
      if (!saved) {
        await savePlaylist(profile.id, {
          playlistId,
          title: title ?? undefined,
          customTitle: customSaveName,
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

  async function removeSaved(): Promise<void> {
    if (!profile || !saved) return
    setStatus(null)
    try {
      await deleteSavedPlaylist(profile.id, saved.id)
      onChanged()
      setStatus('Removed from saved playlists; imported videos stay.')
    } catch {
      setStatus('That playlist could not be removed.')
    }
  }

  const displayTitle = saved?.customTitle?.trim() || title || saved?.title || 'Playlist'
  const displayThumb = saved?.localCoverUri ?? thumbnailUrl ?? saved?.thumbnailUrl ?? null
  const displayChannel = channelTitle ?? saved?.channelTitle ?? null
  const displayCount = videoCountText ?? saved?.videoCountText ?? null
  const renamed = Boolean(saved?.customTitle) && saved!.customTitle !== saved!.title
  const statusText = problem ?? status

  return (
    <View style={{ marginTop: 16 }}>
      <Pressable
        accessibilityRole="button"
        onPress={onBack}
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
          alignSelf: 'flex-start',
          marginBottom: 8,
          opacity: pressed ? 0.7 : 1,
        })}
      >
        <ArrowLeft size={16} weight="bold" color={theme.colors.textMuted} />
        <AppText size="sm" weight="600" muted>
          All playlists
        </AppText>
      </Pressable>

      <View
        style={{
          marginTop: 12,
          borderRadius: 24,
          borderWidth: 1,
          borderColor: theme.colors.border,
          backgroundColor: theme.colors.surface,
          overflow: 'hidden',
          shadowColor: '#14161e',
          shadowOpacity: theme.mode === 'dark' ? 0.25 : 0.05,
          shadowRadius: 6,
          shadowOffset: { width: 0, height: 1 },
          elevation: 1,
        }}
      >
        <View style={{ height: wide ? 176 : 128, backgroundColor: theme.colors.surface2 }}>
          <LinearGradient
            colors={[theme.colors.accentSoft, theme.colors.surface2, theme.colors.warningSoft]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}
          />
          {displayThumb ? (
            <Image source={{ uri: displayThumb }} style={{ width: '100%', height: '100%' }} contentFit="cover" transition={120} />
          ) : null}
          <LinearGradient
            colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.15)', 'rgba(0,0,0,0.75)']}
            start={{ x: 0, y: 0 }}
            end={{ x: 0, y: 1 }}
            style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}
          />
          <View
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: 0,
              flexDirection: 'row',
              alignItems: 'flex-end',
              gap: 12,
              padding: wide ? 20 : 16,
            }}
          >
            <View
              style={{
                width: 44,
                height: 44,
                borderRadius: 12,
                backgroundColor: 'rgba(255,255,255,0.15)',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <List size={22} weight="bold" color="#fff" />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <AppText size={wide ? '2xl' : 'xl'} weight="700" color="#fff" numberOfLines={1}>
                {displayTitle}
              </AppText>
              <AppText
                size="xs"
                weight="600"
                color="rgba(255,255,255,0.8)"
                numberOfLines={1}
                style={{ marginTop: 2 }}
              >
                {[displayChannel, displayCount ?? `${videos.length}${cursor ? '+' : ''} videos`]
                  .filter(Boolean)
                  .join(' · ')}
              </AppText>
              {renamed ? (
                <AppText
                  size="xs"
                  color="rgba(255,255,255,0.65)"
                  numberOfLines={1}
                  style={{ marginTop: 1 }}
                >
                  {`YouTube title: ${saved!.title}`}
                </AppText>
              ) : null}
            </View>
            {saved ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Rename playlist and change its cover"
                  onPress={() => setEditOpen(true)}
                  style={({ pressed }) => ({
                    width: 36,
                    height: 36,
                    borderRadius: 999,
                    backgroundColor: 'rgba(255,255,255,0.15)',
                    alignItems: 'center',
                    justifyContent: 'center',
                    opacity: pressed ? 0.75 : 1,
                  })}
                >
                  <PencilSimple size={15} weight="bold" color="#fff" />
                </Pressable>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 4,
                    backgroundColor: 'rgba(255,255,255,0.15)',
                    borderRadius: 999,
                    paddingHorizontal: 10,
                    paddingVertical: 4,
                  }}
                >
                  <Check size={13} weight="bold" color="#fff" />
                  <AppText size="xs" weight="700" color="#fff">
                    Saved
                  </AppText>
                </View>
              </View>
            ) : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Save playlist"
                accessibilityState={{ disabled: busy }}
                disabled={busy}
                onPress={() => void handleSave()}
                style={({ pressed }) => ({
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 6,
                  minHeight: 36,
                  paddingHorizontal: 12,
                  borderRadius: 999,
                  backgroundColor: '#ffffff',
                  opacity: busy ? 0.45 : pressed ? 0.85 : 1,
                  flexShrink: 0,
                })}
              >
                <BookmarkSimple size={15} weight="bold" color="#000" />
                {/* Icon-only on narrow screens so the title keeps its room. */}
                {wide || busy ? (
                  <AppText size="sm" weight="700" color="#000">
                    {busy ? 'Saving…' : 'Save playlist'}
                  </AppText>
                ) : null}
              </Pressable>
            )}
          </View>
        </View>

        <View style={{ padding: wide ? 20 : 16 }}>
          {videos.length > 0 ? (
            <View
              style={{
                marginBottom: 12,
                flexDirection: 'row',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: 8,
                borderBottomWidth: 1,
                borderBottomColor: theme.colors.border,
                paddingBottom: 12,
              }}
            >
              <Button
                title="Play first"
                variant="primary"
                small
                icon={<Play size={16} weight="fill" />}
                onPress={() => {
                  const first = videos[0]
                  if (first) onPlay(first.videoId, first.title)
                }}
              />
              <AppText size="xs" muted>
                {`${videos.length}${cursor ? '+' : ''} videos loaded`}
              </AppText>
            </View>
          ) : null}

          {!saved ? (
            <View style={{ marginBottom: 8 }}>
              <Input
                label="Your name for this playlist (optional)"
                value={saveName}
                onChangeText={(value) => setSaveName(value.slice(0, 300))}
                placeholder={title ?? 'YouTube title'}
                autoCapitalize="none"
                autoCorrect={false}
                style={{ marginBottom: 0 }}
              />
            </View>
          ) : null}

          <View style={{ flexDirection: wide ? 'row' : 'column', gap: 8 }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Input
                label="Search videos"
                value={query}
                onChangeText={setQuery}
                placeholder="Filter by title…"
                autoCapitalize="none"
                autoCorrect={false}
                style={{ marginBottom: 0 }}
              />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Select
                label="Import into group"
                value={effectiveGroupId}
                options={[
                  { value: '', label: groups.length > 0 ? 'Pick a group' : 'Create a group first' },
                  ...groups.map((group) => ({ value: group.id, label: group.name })),
                ]}
                onChange={setTargetGroupId}
                style={{ marginBottom: 0 }}
              />
            </View>
          </View>

          {loading && videos.length === 0 ? (
            <View style={{ alignItems: 'center', paddingVertical: 32 }}>
              <ActivityIndicator size="large" color={theme.colors.accent} />
            </View>
          ) : null}

          {!loading && videos.length === 0 && !statusText ? (
            <AppText size="sm" muted style={{ marginTop: 12 }}>
              {debounced ? 'No videos match that search.' : 'That playlist has no playable videos.'}
            </AppText>
          ) : null}

          {videos.length > 0 ? (
            <View style={{ marginTop: 12, gap: 4 }}>
              {videos.map((video, index) => {
                const checked = selected.has(video.videoId)
                return (
                  <View
                    key={video.videoId}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 12,
                      borderRadius: 12,
                      borderWidth: 1,
                      borderColor: checked ? theme.colors.accent : 'transparent',
                      backgroundColor: checked ? rgba(theme.colors.accentSoft, 0.4) : 'transparent',
                      paddingHorizontal: 8,
                      paddingVertical: 8,
                    }}
                  >
                    <Pressable
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked }}
                      accessibilityLabel={`Select ${video.title}`}
                      hitSlop={12}
                      onPress={() => toggleSelect(video.videoId)}
                      style={{
                        width: 20,
                        height: 20,
                        borderRadius: 4,
                        borderWidth: 2,
                        borderColor: checked ? theme.colors.accent : theme.colors.borderStrong,
                        backgroundColor: checked ? theme.colors.accent : 'transparent',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      {checked ? <Check size={13} weight="bold" color={theme.colors.onAccent} /> : null}
                    </Pressable>
                    <Pressable
                      onPress={() => onPlay(video.videoId, video.title)}
                      accessibilityLabel={`Play ${video.title}`}
                      style={{
                        width: 112,
                        flexShrink: 0,
                        aspectRatio: 16 / 9,
                        borderRadius: 8,
                        overflow: 'hidden',
                        backgroundColor: theme.colors.surface2,
                      }}
                    >
                      <Image
                        source={{ uri: video.thumbnailUrl ?? `https://i.ytimg.com/vi/${video.videoId}/hqdefault.jpg` }}
                        style={{ width: '100%', height: '100%' }}
                        contentFit="cover" transition={120}
                      />
                      <View
                        style={{
                          position: 'absolute',
                          left: 4,
                          top: 4,
                          borderRadius: 3,
                          backgroundColor: 'rgba(0,0,0,0.7)',
                          paddingHorizontal: 4,
                        }}
                      >
                        <AppText size="xs" weight="700" color="#fff" style={{ fontSize: 10, lineHeight: 14 }}>
                          {index + 1}
                        </AppText>
                      </View>
                      {video.durationText ? (
                        <View
                          style={{
                            position: 'absolute',
                            right: 4,
                            bottom: 4,
                            borderRadius: 3,
                            backgroundColor: 'rgba(0,0,0,0.8)',
                            paddingHorizontal: 4,
                          }}
                        >
                          <AppText size="xs" weight="700" color="#fff" style={{ fontSize: 10, lineHeight: 14 }}>
                            {video.durationText}
                          </AppText>
                        </View>
                      ) : null}
                    </Pressable>
                    <Pressable
                      onPress={() => onPlay(video.videoId, video.title)}
                      style={{ flex: 1, minWidth: 0 }}
                    >
                      <AppText size="sm" weight="600" leading={1.375} numberOfLines={2}>
                        {video.title}
                      </AppText>
                      <AppText size="xs" muted numberOfLines={1} style={{ marginTop: 2 }}>
                        {video.channelTitle ?? displayChannel ?? 'YouTube'}
                      </AppText>
                    </Pressable>
                  </View>
                )
              })}
            </View>
          ) : null}

          <View style={{ marginTop: 16, flexDirection: wide ? 'row' : 'column', gap: 8 }}>
            {cursor ? (
              <Button
                title={loadingMore ? 'Loading…' : `Load more (${videos.length} shown)`}
                variant="outline"
                disabled={loadingMore}
                style={{ flex: 1 }}
                onPress={() => void loadMore()}
              />
            ) : null}
            {videos.length > 0 ? (
              <Button
                title={
                  busy
                    ? 'Importing…'
                    : selected.size === 0
                      ? 'Select videos to import'
                      : `Import ${selected.size} selected`
                }
                variant="primary"
                icon={<Plus size={18} weight="bold" />}
                disabled={busy || selected.size === 0}
                style={{ flex: 1 }}
                onPress={() => void handleImport()}
              />
            ) : null}
          </View>

          {videos.length > 0 ? (
            <View style={{ marginTop: 8, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
              <Button
                title="Select all shown"
                variant="ghost"
                small
                onPress={() => setSelected(new Set(videos.map((v) => v.videoId)))}
              />
              {selected.size > 0 ? (
                <Button
                  title="Clear selection"
                  variant="ghost"
                  small
                  onPress={() => setSelected(new Set())}
                />
              ) : null}
              {saved ? (
                <View style={{ marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <Check size={14} weight="bold" color={theme.colors.textMuted} />
                  <AppText size="sm" muted>
                    Saved
                  </AppText>
                  <Pressable accessibilityRole="button" onPress={() => void removeSaved()}>
                    <AppText size="sm" muted style={{ textDecorationLine: 'underline' }}>
                      remove
                    </AppText>
                  </Pressable>
                </View>
              ) : null}
            </View>
          ) : null}

          {statusText ? (
            <AppText size="sm" muted style={{ marginTop: 12 }}>
              {statusText}
            </AppText>
          ) : null}
        </View>
      </View>

      <EditPlaylistSheet
        visible={editOpen}
        onClose={() => setEditOpen(false)}
        playlist={saved}
        onChanged={onChanged}
      />
    </View>
  )
}

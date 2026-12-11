import { useEffect, useState, type ReactNode } from 'react'
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native'
import { Image } from 'expo-image'
import { LinearGradient } from 'expo-linear-gradient'
import {
  BookmarkSimple,
  CaretDown,
  Check,
  CheckCircle,
  Funnel,
  FolderSimple,
  List,
  MagnifyingGlass,
  Plus,
} from 'phosphor-react-native'
import type { FollowedChannel } from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { rgba } from '@/theme/tokens'
import { AppText } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Input, Select } from '@/components/ui/field'
import { Dialog } from '@/components/ui/overlay'
import {
  createLibraryVideo,
  fetchPlaylistPage,
  savePlaylist,
  type VideoGroupWithVideos,
} from '@/lib/videos'
import { parsePlaylistLink } from './helpers'

/* ---------------------------- channel picker ----------------------------- */

export function LatestChannelPicker({
  channels,
  selectedIds,
  onChange,
}: {
  channels: FollowedChannel[]
  selectedIds: string[]
  onChange: (ids: string[]) => void
}) {
  const [open, setOpen] = useState(false)
  const { theme } = useApp()
  const allSelected = selectedIds.length === 0
  const selected = new Set(selectedIds)
  const chosen = allSelected
    ? channels
    : channels.filter((channel) => selected.has(channel.channelId))

  function toggle(channelId: string): void {
    const next = new Set(allSelected ? channels.map((channel) => channel.channelId) : selectedIds)
    if (next.has(channelId)) {
      if (next.size <= 1) return
      next.delete(channelId)
    } else {
      next.add(channelId)
    }
    const ids = channels
      .filter((channel) => next.has(channel.channelId))
      .map((channel) => channel.channelId)
    onChange(ids.length === channels.length ? [] : ids)
  }

  return (
    <View style={{ marginBottom: 12 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((value) => !value)}
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
          alignSelf: 'flex-start',
          minHeight: 32,
          paddingHorizontal: 12,
          borderRadius: 999,
          borderWidth: 1,
          borderColor: theme.colors.border,
          backgroundColor: theme.colors.surface,
          opacity: pressed ? 0.85 : 1,
        })}
      >
        <Funnel size={14} weight="bold" color={theme.colors.textMuted} />
        <AppText size="xs" weight="600" muted>
          {allSelected || chosen.length === channels.length
            ? `All ${channels.length} channel${channels.length === 1 ? '' : 's'}`
            : `${chosen.length} of ${channels.length} channels`}
        </AppText>
        <CaretDown
          size={12}
          weight="bold"
          color={theme.colors.textMuted}
          style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }}
        />
      </Pressable>
      {open ? (
        <View
          style={{
            marginTop: 8,
            borderRadius: 16,
            borderWidth: 1,
            borderColor: theme.colors.border,
            backgroundColor: rgba(theme.colors.surface2, 0.6),
            padding: 12,
          }}
        >
          <View
            style={{
              marginBottom: 8,
              flexDirection: 'row',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
            }}
          >
            <AppText size="xs" weight="600" muted>
              One newest video from each selected channel.
            </AppText>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: allSelected }}
              disabled={allSelected}
              onPress={() => onChange([])}
            >
              <AppText
                size="xs"
                weight="600"
                color={allSelected ? theme.colors.textMuted : theme.colors.accentStrong}
              >
                Select all
              </AppText>
            </Pressable>
          </View>
          {channels.length === 0 ? (
            <AppText size="xs" muted>
              Follow channels to choose a feed.
            </AppText>
          ) : (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {channels.map((channel) => {
                const included = allSelected || selected.has(channel.channelId)
                return (
                  <Pressable
                    key={channel.channelId}
                    accessibilityRole="button"
                    accessibilityState={{ selected: included }}
                    accessibilityLabel={`${included ? 'Hide' : 'Show'} latest video from ${channel.title}`}
                    onPress={() => toggle(channel.channelId)}
                    style={({ pressed }) => ({
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 6,
                      minHeight: 32,
                      maxWidth: '100%',
                      paddingHorizontal: 10,
                      borderRadius: 999,
                      borderWidth: 1,
                      borderColor: included ? rgba(theme.colors.accent, 0.4) : theme.colors.border,
                      backgroundColor: included ? theme.colors.accentSoft : theme.colors.surface,
                      opacity: pressed ? 0.85 : 1,
                    })}
                  >
                    {included ? (
                      <Check size={13} weight="bold" color={theme.colors.accentStrong} />
                    ) : channel.avatarUrl ? (
                      <Image
                        source={{ uri: channel.avatarUrl }}
                        style={{ width: 20, height: 20, borderRadius: 999, backgroundColor: theme.colors.surface2 }}
                      />
                    ) : (
                      <View
                        style={{
                          width: 20,
                          height: 20,
                          borderRadius: 999,
                          backgroundColor: theme.colors.surface2,
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <AppText size="xs" weight="700" muted style={{ fontSize: 9, lineHeight: 12 }}>
                          {channel.title.slice(0, 1).toUpperCase()}
                        </AppText>
                      </View>
                    )}
                    <AppText
                      size="xs"
                      weight="600"
                      numberOfLines={1}
                      color={included ? theme.colors.accentStrong : theme.colors.textMuted}
                    >
                      {channel.title}
                    </AppText>
                  </Pressable>
                )
              })}
            </View>
          )}
        </View>
      ) : null}
    </View>
  )
}

/* ------------------------------ save video ------------------------------- */

export interface SaveVideoInput {
  videoId: string
  title: string
  channelId?: string | null
  channelTitle?: string
  thumbnailUrl?: string
  durationText?: string | null
}

export function SaveVideoSheet({
  visible,
  onClose,
  video,
  groups,
  onSaved,
  onOpenLibrary,
}: {
  visible: boolean
  onClose: () => void
  video: SaveVideoInput | null
  groups: VideoGroupWithVideos[]
  /** Reports the saved row's group + title so the caller can shelf the video. */
  onSaved?: (saved: { groupId: string; title: string }) => void
  onOpenLibrary: () => void
}) {
  const { profile, theme } = useApp()
  const [title, setTitle] = useState('')
  const [groupId, setGroupId] = useState('')
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<string | null>(null)

  useEffect(() => {
    if (!visible) return
    const timer = setTimeout(() => {
      setTitle(video?.title.slice(0, 120) ?? '')
      setStatus(null)
      setGroupId((current) => current || groups[0]?.id || '')
    }, 0)
    return () => clearTimeout(timer)
  }, [visible, video, groups])

  async function save(): Promise<void> {
    if (!profile || !video || !groupId || !title.trim() || busy) return
    setBusy(true)
    setStatus(null)
    try {
      const saved = await createLibraryVideo(profile.id, {
        groupId,
        videoId: video.videoId,
        title: title.trim(),
        thumbnailUrl: video.thumbnailUrl,
        channelId: video.channelId,
        channelTitle: video.channelTitle,
        durationText: video.durationText,
      })
      if (!saved) {
        setStatus('That video is already saved in this group.')
        return
      }
      onSaved?.({ groupId: saved.groupId, title: saved.title })
      onClose()
    } catch {
      setStatus('The video could not be saved. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      visible={visible}
      onClose={onClose}
      title="Save to library"
      titleIcon={<BookmarkSimple size={20} weight="bold" color={theme.colors.text} />}
      description="The video gets a real library row. Learned words from it file under the title you choose here."
      radius={24}
      maxWidth={480}
      showClose
    >
      <View style={{ marginTop: 16, gap: 12 }}>
        {groups.length === 0 ? (
          <View
            style={{
              borderWidth: 1,
              borderStyle: 'dashed',
              borderColor: theme.colors.border,
              backgroundColor: theme.colors.surface2,
              borderRadius: 16,
              padding: 16,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <FolderSimple size={18} weight="duotone" color={theme.colors.text} />
              <AppText size="sm" weight="600">
                No video groups yet
              </AppText>
            </View>
            <AppText size="sm" muted style={{ marginTop: 4 }}>
              Create a group in the Library first, then save videos into it.
            </AppText>
            <Button
              title="Open Library"
              variant="primary"
              small
              style={{ marginTop: 12, alignSelf: 'flex-start' }}
              onPress={() => {
                onClose()
                onOpenLibrary()
              }}
            />
          </View>
        ) : (
          <>
            <Input
              label="Video title"
              value={title}
              onChangeText={(value) => setTitle(value.slice(0, 120))}
              style={{ marginBottom: 0 }}
            />
            <Select
              label="Video group"
              value={groupId}
              options={groups.map((group) => ({ value: group.id, label: group.name }))}
              onChange={setGroupId}
              style={{ marginBottom: 0 }}
            />
            <Button
              title={busy ? 'Saving…' : 'Save video'}
              variant="primary"
              full
              icon={<BookmarkSimple size={18} weight="bold" />}
              disabled={busy || !groupId || !title.trim()}
              onPress={() => void save()}
            />
          </>
        )}
        {status ? (
          <AppText size="sm" color={theme.colors.danger} style={{ marginTop: 12 }}>
            {status}
          </AppText>
        ) : null}
      </View>
    </Dialog>
  )
}

/* ----------------------------- add playlist ------------------------------ */

interface PlaylistPreview {
  playlistId: string
  title: string
  thumbnailUrl: string | null
  channelId: string | null
  channelTitle: string
  videoCountText: string | null
}

export function AddPlaylistSheet({
  visible,
  onClose,
  savedPlaylistIds,
  groups,
  onSaved,
  onOpenPlaylist,
}: {
  visible: boolean
  onClose: () => void
  savedPlaylistIds: Set<string>
  groups: VideoGroupWithVideos[]
  onSaved?: () => void
  onOpenPlaylist: (playlistId: string) => void
}) {
  const { profile, theme } = useApp()
  const [link, setLink] = useState('')
  const [preview, setPreview] = useState<PlaylistPreview | null>(null)
  const [groupId, setGroupId] = useState('')
  const [status, setStatus] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (visible) return
    const timer = setTimeout(() => {
      setLink('')
      setPreview(null)
      setGroupId('')
      setStatus(null)
    }, 0)
    return () => clearTimeout(timer)
  }, [visible])

  const alreadySaved = preview ? savedPlaylistIds.has(preview.playlistId) : false

  async function previewPlaylist(): Promise<void> {
    if (!profile || busy) return
    const playlistId = parsePlaylistLink(link)
    setStatus(null)
    setPreview(null)
    if (!playlistId) {
      setStatus('Paste a YouTube playlist link, or a watch link that contains a list.')
      return
    }
    setBusy(true)
    try {
      const page = await fetchPlaylistPage(profile.id, playlistId, null, 1)
      const first = page.videos[0]
      setPreview({
        playlistId,
        title: page.title?.trim() || first?.title || 'YouTube playlist',
        thumbnailUrl: page.thumbnailUrl ?? first?.thumbnailUrl ?? null,
        channelId: page.channelId ?? first?.channelId ?? null,
        channelTitle: page.channelTitle ?? first?.channelTitle ?? '',
        videoCountText: page.videoCountText ?? null,
      })
    } catch {
      setStatus('That playlist could not be read. Check the link and try again.')
    } finally {
      setBusy(false)
    }
  }

  async function save(): Promise<void> {
    if (!profile || !preview || busy) return
    setBusy(true)
    setStatus(null)
    try {
      await savePlaylist(profile.id, {
        playlistId: preview.playlistId,
        title: preview.title,
        groupId: groupId || undefined,
        groupName: groupId ? undefined : preview.title,
        thumbnailUrl: preview.thumbnailUrl,
        channelId: preview.channelId,
        channelTitle: preview.channelTitle || null,
        videoCountText: preview.videoCountText,
      })
      onSaved?.()
      onClose()
      onOpenPlaylist(preview.playlistId)
    } catch {
      setStatus('That playlist could not be saved. Try again in a moment.')
    } finally {
      setBusy(false)
    }
  }

  const { width } = useWindowDimensions()
  const wide = width >= 640
  return (
    <Dialog
      visible={visible}
      onClose={onClose}
      title="Add a playlist"
      titleIcon={<List size={20} weight="bold" color={theme.colors.text} />}
      description="Paste a public YouTube playlist. We fetch its photo, title, channel and video count before saving it to your library."
      radius={24}
      maxWidth={560}
      showClose
      footer={
        <View
          style={{
            flexDirection: wide ? 'row' : 'column-reverse',
            gap: 8,
            justifyContent: 'flex-end',
          }}
        >
          <Button title="Cancel" variant="outline" onPress={onClose} />
          {preview && alreadySaved ? (
            <Button
              title="Open saved playlist"
              variant="primary"
              onPress={() => {
                onClose()
                onOpenPlaylist(preview.playlistId)
              }}
            />
          ) : (
            <Button
              title={busy && preview ? 'Saving…' : 'Save playlist'}
              variant="primary"
              icon={<Plus size={17} weight="bold" />}
              disabled={!preview || busy}
              onPress={() => void save()}
            />
          )}
        </View>
      }
    >
      <View style={{ marginTop: 16 }}>
        <View style={{ flexDirection: wide ? 'row' : 'column', gap: 8, alignItems: wide ? 'flex-start' : 'stretch' }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Input
              value={link}
              onChangeText={setLink}
              placeholder="https://youtube.com/playlist?list=PL…"
              autoCapitalize="none"
              autoCorrect={false}
              accessibilityLabel="Playlist link"
              onSubmitEditing={() => void previewPlaylist()}
              style={{ marginBottom: 0 }}
            />
          </View>
          <Button
            title={busy && !preview ? 'Reading…' : 'Preview'}
            variant="primary"
            icon={busy && !preview ? undefined : <MagnifyingGlass size={16} weight="bold" />}
            disabled={busy || !link.trim()}
            onPress={() => void previewPlaylist()}
          />
        </View>

        {preview ? (
          <View
            style={{
              marginTop: 16,
              borderWidth: 1,
              borderColor: theme.colors.border,
              borderRadius: 16,
              backgroundColor: theme.colors.surface,
              overflow: 'hidden',
              shadowColor: '#14161e',
              shadowOpacity: theme.mode === 'dark' ? 0.25 : 0.05,
              shadowRadius: 6,
              shadowOffset: { width: 0, height: 1 },
              elevation: 1,
            }}
          >
            <View style={{ aspectRatio: 16 / 9, backgroundColor: theme.colors.surface2 }}>
              {preview.thumbnailUrl ? (
                <Image
                  source={{ uri: preview.thumbnailUrl }}
                  style={{ width: '100%', height: '100%' }}
                  contentFit="cover" transition={120}
                />
              ) : (
                <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
                  <List size={42} weight="duotone" color={theme.colors.textMuted} />
                </View>
              )}
              <LinearGradient
                colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.1)', 'rgba(0,0,0,0.85)']}
                style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}
              />
              <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: 16 }}>
                <AppText size="md" weight="700" color="#fff" leading={1.375} numberOfLines={2}>
                  {preview.title}
                </AppText>
                <AppText
                  size="xs"
                  color="rgba(255,255,255,0.75)"
                  numberOfLines={1}
                  style={{ marginTop: 4 }}
                >
                  {[preview.channelTitle, preview.videoCountText].filter(Boolean).join(' · ') ||
                    'Public YouTube playlist'}
                </AppText>
              </View>
              {alreadySaved ? (
                <View
                  style={{
                    position: 'absolute',
                    right: 12,
                    top: 12,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 4,
                    borderRadius: 999,
                    backgroundColor: 'rgba(255,255,255,0.9)',
                    paddingHorizontal: 10,
                    paddingVertical: 4,
                  }}
                >
                  <CheckCircle size={13} weight="fill" color="#047857" />
                  <AppText size="xs" weight="700" color="#047857" style={{ fontSize: 11, lineHeight: 14 }}>
                    Saved
                  </AppText>
                </View>
              ) : null}
            </View>
            <View style={{ padding: 14, gap: 12 }}>
              <Select
                label="Library group"
                value={groupId}
                options={[
                  { value: '', label: 'Create a new group for this playlist' },
                  ...groups.map((group) => ({ value: group.id, label: group.name })),
                ]}
                onChange={setGroupId}
                style={{ marginBottom: 0 }}
              />
              <AppText size="xs" muted>
                {groupId
                  ? 'The playlist is linked to the selected group.'
                  : 'A new library group named after the playlist is created automatically.'}
              </AppText>
            </View>
          </View>
        ) : null}

        {status ? (
          <AppText size="sm" color={theme.colors.danger} style={{ marginTop: 12 }}>
            {status}
          </AppText>
        ) : null}
      </View>
    </Dialog>
  )
}

/** Small pressable list row used by sheets. */
export function SheetRow({
  title,
  description,
  icon,
  onPress,
  disabled,
  first = false,
}: {
  title: string
  description?: string
  icon?: ReactNode
  onPress: () => void
  disabled?: boolean
  /** The first row in a group does not need the top hairline. */
  first?: boolean
}) {
  const { theme } = useApp()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      disabled={disabled}
      onPress={onPress}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        paddingVertical: 10,
        opacity: disabled ? 0.45 : 1,
        borderTopWidth: first ? 0 : StyleSheet.hairlineWidth,
        borderTopColor: theme.colors.border,
      }}
    >
      {icon}
      <View style={{ flex: 1, minWidth: 0 }}>
        <AppText size="base" weight="600" numberOfLines={1}>
          {title}
        </AppText>
        {description ? (
          <AppText size="sm" muted numberOfLines={2}>
            {description}
          </AppText>
        ) : null}
      </View>
    </Pressable>
  )
}

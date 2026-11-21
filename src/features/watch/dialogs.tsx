import { useEffect, useState, type ReactNode } from 'react'
import { ActivityIndicator, Image, Pressable, View } from 'react-native'
import {
  BookmarkSimple,
  Check,
  Funnel,
  FolderSimple,
  List,
  Plus,
} from 'phosphor-react-native'
import type { FollowedChannel } from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { AppText } from '@/components/ui/text'
import { Button, Chip } from '@/components/ui/button'
import { Input, Select } from '@/components/ui/field'
import { Sheet } from '@/components/ui/overlay'
import {
  createLibraryVideo,
  createVideoGroup,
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
      <Button
        title={
          allSelected || chosen.length === channels.length
            ? `All ${channels.length} channel${channels.length === 1 ? '' : 's'}`
            : `${chosen.length} of ${channels.length} channels`
        }
        small
        variant="outline"
        icon={<Funnel size={14} weight="bold" />}
        onPress={() => setOpen((value) => !value)}
      />
      {open ? (
        <View
          style={{
            marginTop: 8,
            borderRadius: 16,
            borderWidth: 1,
            borderColor: '#8884',
            padding: 12,
            gap: 8,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <AppText size="xs" muted style={{ flex: 1 }}>
              One newest video from each selected channel.
            </AppText>
            <Button
              title="Select all"
              small
              variant="ghost"
              disabled={allSelected}
              onPress={() => onChange([])}
            />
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
                  <Chip
                    key={channel.channelId}
                    label={channel.title}
                    active={included}
                    icon={included ? <Check size={12} weight="bold" /> : undefined}
                    onPress={() => toggle(channel.channelId)}
                  />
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
  onSaved?: () => void
  onOpenLibrary: () => void
}) {
  const { profile } = useApp()
  const [title, setTitle] = useState('')
  const [groupId, setGroupId] = useState('')
  const [newGroup, setNewGroup] = useState('')
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<string | null>(null)

  useEffect(() => {
    if (!visible) return
    const timer = setTimeout(() => {
      setTitle(video?.title.slice(0, 120) ?? '')
      setStatus(null)
      setNewGroup('')
      setGroupId(groups[0]?.id ?? '')
    }, 0)
    return () => clearTimeout(timer)
  }, [visible, video, groups])

  async function save(): Promise<void> {
    if (!profile || !video || !title.trim() || busy) return
    setBusy(true)
    setStatus(null)
    try {
      let target = groupId
      if (!target && newGroup.trim()) {
        const created = await createVideoGroup(profile.id, newGroup.trim())
        target = created.id
      }
      if (!target) {
        setStatus('Choose a group or name a new one.')
        return
      }
      const saved = await createLibraryVideo(profile.id, {
        groupId: target,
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
      onSaved?.()
      onClose()
    } catch {
      setStatus('The video could not be saved. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Save to library"
      description="The video gets a real library row. Learned words from it file under the title you choose here."
      height={78}
      footer={
        groups.length > 0 || newGroup.trim() ? (
          <Button
            title={busy ? 'Saving…' : 'Save video'}
            variant="primary"
            full
            icon={<BookmarkSimple size={17} weight="bold" />}
            loading={busy}
            disabled={!title.trim()}
            onPress={() => void save()}
          />
        ) : undefined
      }
    >
      <View style={{ gap: 12 }}>
        {groups.length === 0 ? (
          <View
            style={{
              borderWidth: 1,
              borderStyle: 'dashed',
              borderColor: '#8886',
              borderRadius: 14,
              padding: 14,
              gap: 8,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
              <FolderSimple size={18} weight="duotone" />
              <AppText size="base" weight="600">
                No video groups yet
              </AppText>
            </View>
            <AppText size="sm" muted>
              Name a group here, or create one in the Library first.
            </AppText>
            <Input
              label="New group name"
              value={newGroup}
              onChangeText={setNewGroup}
              placeholder="e.g. Tagesschau"
              maxLength={60}
            />
            <Button
              title="Open Library"
              small
              variant="outline"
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
            />
            <Select
              label="Video group"
              value={groupId}
              options={groups.map((group) => ({ value: group.id, label: group.name }))}
              onChange={setGroupId}
            />
            <Input
              label="Or create a new group"
              value={newGroup}
              onChangeText={setNewGroup}
              placeholder="Leave empty to use the group above"
              maxLength={60}
            />
          </>
        )}
        {status ? (
          <AppText size="sm" color="#c0392b">
            {status}
          </AppText>
        ) : null}
      </View>
    </Sheet>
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
  const { profile } = useApp()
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

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Add a playlist"
      description="Paste a public YouTube playlist. We fetch its photo, title, channel and video count before saving it."
      height={84}
      footer={
        preview ? (
          <Button
            title={alreadySaved ? 'Already saved' : busy ? 'Saving…' : 'Save playlist'}
            variant="primary"
            full
            icon={<BookmarkSimple size={17} weight="bold" />}
            loading={busy}
            disabled={alreadySaved}
            onPress={() => void save()}
          />
        ) : (
          <Button
            title={busy ? 'Reading…' : 'Preview playlist'}
            variant="primary"
            full
            loading={busy}
            disabled={!link.trim()}
            onPress={() => void previewPlaylist()}
          />
        )
      }
    >
      <View style={{ gap: 12 }}>
        <Input
          label="Playlist link"
          value={link}
          onChangeText={setLink}
          placeholder="https://www.youtube.com/playlist?list=…"
          autoCapitalize="none"
          autoCorrect={false}
        />
        {preview ? (
          <View
            style={{
              borderWidth: 1,
              borderColor: '#8884',
              borderRadius: 16,
              overflow: 'hidden',
            }}
          >
            <View style={{ aspectRatio: 16 / 9, backgroundColor: '#111' }}>
              {preview.thumbnailUrl ? (
                <Image
                  source={{ uri: preview.thumbnailUrl }}
                  style={{ width: '100%', height: '100%' }}
                />
              ) : (
                <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
                  <List size={34} color="#fff" />
                </View>
              )}
            </View>
            <View style={{ padding: 12, gap: 3 }}>
              <AppText size="base" weight="700" numberOfLines={2}>
                {preview.title}
              </AppText>
              <AppText size="sm" muted numberOfLines={1}>
                {[preview.channelTitle, preview.videoCountText].filter(Boolean).join(' · ') ||
                  'YouTube playlist'}
              </AppText>
            </View>
          </View>
        ) : null}
        {groups.length > 0 ? (
          <Select
            label="Video group"
            value={groupId}
            options={[
              { value: '', label: 'Create a group from the title' },
              ...groups.map((group) => ({ value: group.id, label: group.name })),
            ]}
            onChange={setGroupId}
          />
        ) : null}
        {status ? (
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 6 }}>
            <Plus size={15} style={{ marginTop: 3 }} />
            <AppText size="sm" muted style={{ flex: 1 }}>
              {status}
            </AppText>
          </View>
        ) : null}
        {alreadySaved ? (
          <AppText size="sm" muted>
            This playlist is already in your saved list.
          </AppText>
        ) : null}
        {busy && !preview ? (
          <ActivityIndicator size="small" />
        ) : null}
      </View>
    </Sheet>
  )
}

/** Small pressable list row used by sheets. */
export function SheetRow({
  title,
  description,
  icon,
  onPress,
  disabled,
}: {
  title: string
  description?: string
  icon?: ReactNode
  onPress: () => void
  disabled?: boolean
}) {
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

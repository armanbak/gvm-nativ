import { useEffect, useState } from 'react'
import { ActivityIndicator, Pressable, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import {
  ArrowsLeftRight,
  CaretDown,
  Check,
  FolderPlus,
  MagnifyingGlass,
  PencilSimple,
  Plus,
  Trash,
  VideoCamera,
  X,
} from 'phosphor-react-native'
import type { LibraryVideo, VideoGroup } from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { rgba } from '@/theme/tokens'
import { AppText } from '@/components/ui/text'
import { Button, IconButton } from '@/components/ui/button'
import { Input, Select } from '@/components/ui/field'
import { Dialog } from '@/components/ui/overlay'
import { miniPlayerHeight, tabBarHeight } from '@/theme/chrome'
import { useMiniPlayer } from '@/state/miniplayer'
import {
  createLibraryVideo,
  createVideoGroup,
  deleteLibraryVideo,
  deleteVideoGroup,
  fetchCaptions,
  renameVideoGroup,
  updateLibraryVideo,
  type VideoGroupWithVideos,
} from '@/lib/videos'
import { formatSeconds, parseVideoLink } from './helpers'
import { Thumbnail } from './watch-ui'

export interface LibraryFabActions {
  onAddGroup: () => void
  onAddVideo: () => void
}

/** Floating add menu (web LibraryFab): accent circle + Add group/video pills. */
export function LibraryFab({ onAddGroup, onAddVideo }: LibraryFabActions) {
  const { theme } = useApp()
  const mini = useMiniPlayer()
  const insets = useSafeAreaInsets()
  const { width } = useWindowDimensions()
  const [open, setOpen] = useState(false)
  // Lift the FAB clear of the docked cast miniplayer, which shares this corner.
  const bottom =
    tabBarHeight(insets.bottom) +
    24 +
    (mini.session ? miniPlayerHeight(width, mini.session.kind === 'youtube') + 12 : 0)

  function pill(label: string, Icon: typeof FolderPlus, action: () => void): React.ReactNode {
    return (
      <Pressable
        key={label}
        accessibilityRole="button"
        onPress={() => {
          setOpen(false)
          action()
        }}
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          borderRadius: 999,
          borderWidth: 1,
          borderColor: theme.colors.border,
          backgroundColor: theme.colors.surface,
          paddingVertical: 10,
          paddingLeft: 16,
          paddingRight: 20,
          shadowColor: '#14161e',
          shadowOpacity: theme.mode === 'dark' ? 0.35 : 0.14,
          shadowRadius: 16,
          shadowOffset: { width: 0, height: 6 },
          elevation: 4,
          opacity: pressed ? 0.85 : 1,
        })}
      >
        <Icon size={20} weight="bold" color={theme.colors.text} />
        <AppText size="md" weight="600">
          {label}
        </AppText>
      </Pressable>
    )
  }

  return (
    <View
      pointerEvents="box-none"
      style={{ position: 'absolute', right: 16, bottom, zIndex: 30, alignItems: 'flex-end', gap: 8 }}
    >
      {open ? pill('Add group', FolderPlus, onAddGroup) : null}
      {open ? pill('Add video', VideoCamera, onAddVideo) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={open ? 'Close add menu' : 'Add to library'}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((value) => !value)}
        style={({ pressed }) => ({
          width: 56,
          height: 56,
          borderRadius: 999,
          backgroundColor: theme.colors.accent,
          alignItems: 'center',
          justifyContent: 'center',
          shadowColor: theme.colors.accent,
          shadowOpacity: 0.35,
          shadowRadius: 14,
          shadowOffset: { width: 0, height: 6 },
          elevation: 6,
          opacity: pressed ? 0.9 : 1,
        })}
      >
        <Plus
          size={26}
          weight="bold"
          color={theme.colors.onAccent}
          style={{ transform: [{ rotate: open ? '45deg' : '0deg' }] }}
        />
      </Pressable>
    </View>
  )
}

export function WatchLibraryView({
  library,
  loading,
  error,
  onPlay,
  onChanged,
  onOpenSearch,
  onRegisterFab,
}: {
  library: VideoGroupWithVideos[]
  loading: boolean
  error: boolean
  onPlay: (video: LibraryVideo) => void
  onChanged: () => void
  onOpenSearch?: () => void
  onRegisterFab?: (actions: LibraryFabActions) => void
}) {
  const { theme, profile } = useApp()
  const { width } = useWindowDimensions()
  const wide = width >= 640
  // null = not yet initialized: every group starts collapsed (web default).
  const [collapsed, setCollapsed] = useState<Set<string> | null>(null)
  const [formOpen, setFormOpen] = useState<'group' | 'video' | null>(null)
  const [newGroupName, setNewGroupName] = useState('')
  const [groupError, setGroupError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [readingDetails, setReadingDetails] = useState(false)
  const [editingGroup, setEditingGroup] = useState<{ id: string; name: string } | null>(null)
  const [movingVideo, setMovingVideo] = useState<{ id: string; groupId: string } | null>(null)
  const [deletingGroup, setDeletingGroup] = useState<VideoGroup | null>(null)
  const [deletingVideo, setDeletingVideo] = useState<LibraryVideo | null>(null)
  const [editingVideo, setEditingVideo] = useState<{ id: string; title: string } | null>(null)
  const [addVideoGroupId, setAddVideoGroupId] = useState('')
  const [link, setLink] = useState('')
  const [videoTitle, setVideoTitle] = useState('')
  const [videoError, setVideoError] = useState<string | null>(null)

  useEffect(() => {
    onRegisterFab?.({
      onAddGroup: () => setFormOpen('group'),
      onAddVideo: () => setFormOpen('video'),
    })
  }, [onRegisterFab])

  function isCollapsed(id: string): boolean {
    return collapsed === null ? true : collapsed.has(id)
  }

  function toggleGroup(id: string): void {
    setCollapsed((current) => {
      const next = new Set(current ?? library.map((group) => group.id))
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function expandGroup(id: string): void {
    setCollapsed((current) => {
      const next = new Set(current ?? library.map((group) => group.id))
      next.delete(id)
      return next
    })
  }

  async function addGroup(): Promise<void> {
    if (!profile || !newGroupName.trim() || busy) return
    setBusy(true)
    setGroupError(null)
    try {
      const group = await createVideoGroup(profile.id, newGroupName.trim())
      setNewGroupName('')
      setFormOpen(null)
      expandGroup(group.id)
      onChanged()
    } catch {
      setGroupError('That group could not be created. Try again.')
    } finally {
      setBusy(false)
    }
  }

  async function addVideo(): Promise<void> {
    if (!profile || busy) return
    const parsed = parseVideoLink(link)
    if (parsed.kind !== 'video') {
      setVideoError('Paste a YouTube video link — playlists open in the Playlists tab.')
      return
    }
    if (!addVideoGroupId || !library.some((group) => group.id === addVideoGroupId)) {
      setVideoError('Pick a group for this video first.')
      return
    }
    setBusy(true)
    setVideoError(null)
    setReadingDetails(true)
    try {
      let title = videoTitle.trim()
      let thumbnailUrl: string | undefined
      let channelId: string | null = null
      let channelTitle: string | undefined
      let durationText: string | null = null
      try {
        const captions = await fetchCaptions(profile.id, parsed.videoId)
        if (!title) title = captions.title
        if (captions.meta) {
          thumbnailUrl = captions.meta.thumbnailUrl
          channelId = captions.meta.channelId
          channelTitle = captions.meta.channelTitle
          durationText = captions.meta.durationSeconds
            ? formatSeconds(captions.meta.durationSeconds)
            : null
        }
      } catch {
        if (!title) {
          setVideoError('No German captions were found. Type a name, then save again.')
          return
        }
      } finally {
        setReadingDetails(false)
      }
      const row = await createLibraryVideo(profile.id, {
        groupId: addVideoGroupId,
        videoId: parsed.videoId,
        title: title || parsed.videoId,
        thumbnailUrl,
        channelId,
        channelTitle,
        durationText,
      })
      if (!row) {
        setVideoError('That video is already in this group.')
        return
      }
      setLink('')
      setVideoTitle('')
      setFormOpen(null)
      expandGroup(addVideoGroupId)
      onChanged()
    } catch {
      setVideoError('That video could not be added. Check the link and try again.')
    } finally {
      setBusy(false)
      setReadingDetails(false)
    }
  }

  async function saveGroupName(group: VideoGroupWithVideos): Promise<void> {
    if (!profile || !editingGroup) return
    const name = editingGroup.name.trim()
    setEditingGroup(null)
    if (!name || name === group.name || busy) return
    setBusy(true)
    try {
      await renameVideoGroup(profile.id, group.id, name)
      onChanged()
    } catch {
      /* the name reverts on refresh */
    } finally {
      setBusy(false)
    }
  }

  async function saveVideoTitle(video: LibraryVideo): Promise<void> {
    if (!profile || !editingVideo) return
    const title = editingVideo.title.trim()
    setEditingVideo(null)
    if (!title || title === video.title || busy) return
    setBusy(true)
    try {
      await updateLibraryVideo(profile.id, video.id, { title })
      onChanged()
    } catch {
      /* the title reverts on refresh */
    } finally {
      setBusy(false)
    }
  }

  async function saveVideoMove(video: LibraryVideo): Promise<void> {
    if (!profile || !movingVideo) return
    const target = movingVideo.groupId
    setMovingVideo(null)
    if (!target || target === video.groupId || busy) return
    setBusy(true)
    try {
      await updateLibraryVideo(profile.id, video.id, { groupId: target })
      onChanged()
    } catch {
      /* the row reverts on refresh */
    } finally {
      setBusy(false)
    }
  }

  async function removeGroup(group: VideoGroup): Promise<void> {
    if (!profile || busy) return
    setBusy(true)
    try {
      await deleteVideoGroup(profile.id, group.id)
      onChanged()
    } finally {
      setBusy(false)
      setDeletingGroup(null)
    }
  }

  async function removeVideo(video: LibraryVideo): Promise<void> {
    if (!profile || busy) return
    setBusy(true)
    try {
      await deleteLibraryVideo(profile.id, video.id)
      onChanged()
    } finally {
      setBusy(false)
      setDeletingVideo(null)
    }
  }

  if (loading) {
    return (
      <View
        style={{
          marginTop: 12,
          borderRadius: theme.radius.card,
          borderWidth: 1,
          borderColor: theme.colors.border,
          backgroundColor: theme.colors.surface,
          padding: 16,
          paddingVertical: 40,
          alignItems: 'center',
        }}
      >
        <ActivityIndicator size="large" color={theme.colors.accent} />
      </View>
    )
  }

  return (
    <View>
      <View
        style={{
          marginTop: 16,
          marginBottom: 12,
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'flex-end',
          justifyContent: 'space-between',
          gap: 8,
        }}
      >
        <View>
          <AppText size="xl" weight="700" style={{ letterSpacing: -0.3 }}>
            My videos
          </AppText>
          <AppText size="sm" muted style={{ marginTop: 2 }}>
            Saved videos and groups. Learned words file into the group you choose.
          </AppText>
        </View>
        {onOpenSearch ? (
          <Button
            title="Find a video"
            variant="outline"
            small
            icon={<MagnifyingGlass size={16} weight="bold" />}
            onPress={onOpenSearch}
          />
        ) : null}
      </View>

      <View style={{ gap: 12, paddingBottom: 96 }}>
        {error ? (
          <View
            style={{
              borderRadius: theme.radius.card,
              borderWidth: 1,
              borderColor: theme.colors.border,
              backgroundColor: theme.colors.surface,
              padding: 16,
            }}
          >
            <AppText size="md" weight="600">
              Your videos could not be loaded.
            </AppText>
            <AppText size="base" muted style={{ marginTop: 4 }}>
              Check your connection and try again — you can still create groups with the + button.
            </AppText>
          </View>
        ) : null}

        {!error && library.length === 0 && formOpen === null ? (
          <AppText size="base" muted>
            No groups yet. Tap + to create a group, then save videos into it.
          </AppText>
        ) : null}

        {library.map((group) => {
          const collapsedGroup = isCollapsed(group.id)
          return (
            <View
              key={group.id}
              style={{
                borderWidth: 1,
                borderColor: theme.colors.border,
                borderRadius: theme.radius.card,
                backgroundColor: theme.colors.surface,
                padding: 16,
                shadowColor: '#14161e',
                shadowOpacity: theme.mode === 'dark' ? 0.3 : 0.06,
                shadowRadius: 12,
                shadowOffset: { width: 0, height: 3 },
                elevation: 1,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                {editingGroup?.id === group.id ? (
                  <>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Input
                        label="Group name"
                        value={editingGroup.name}
                        onChangeText={(name) => setEditingGroup({ id: group.id, name })}
                        maxLength={60}
                        style={{ marginBottom: 0 }}
                      />
                    </View>
                    <IconButton
                      size={36}
                      accessibilityLabel="Save group name"
                      icon={<Check size={18} weight="bold" color={theme.colors.text} />}
                      style={{ alignSelf: 'flex-end', opacity: editingGroup.name.trim() ? 1 : 0.45 }}
                      onPress={() => void saveGroupName(group)}
                    />
                    <IconButton
                      size={36}
                      accessibilityLabel="Cancel rename"
                      icon={<X size={18} color={theme.colors.text} />}
                      style={{ alignSelf: 'flex-end' }}
                      onPress={() => setEditingGroup(null)}
                    />
                  </>
                ) : (
                  <>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ expanded: !collapsedGroup }}
                      accessibilityLabel={`${collapsedGroup ? 'Show' : 'Hide'} videos of ${group.name}`}
                      onPress={() => toggleGroup(group.id)}
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1, minWidth: 0 }}
                    >
                      <CaretDown
                        size={18}
                        weight="bold"
                        color={theme.colors.text}
                        style={{ transform: [{ rotate: collapsedGroup ? '-90deg' : '0deg' }] }}
                      />
                      <AppText size="lg" weight="700" numberOfLines={1} style={{ flex: 1 }}>
                        {group.name}
                      </AppText>
                    </Pressable>
                    <AppText
                      size="xs"
                      weight="700"
                      muted
                      style={{ letterSpacing: 0.9, textTransform: 'uppercase', flexShrink: 0 }}
                    >
                      {`${group.videos.length} ${group.videos.length === 1 ? 'video' : 'videos'}`}
                    </AppText>
                    <IconButton
                      size={36}
                      accessibilityLabel={`Rename group ${group.name}`}
                      icon={<PencilSimple size={16} color={theme.colors.textMuted} />}
                      onPress={() => setEditingGroup({ id: group.id, name: group.name })}
                    />
                    <IconButton
                      size={36}
                      accessibilityLabel={`Delete group ${group.name}`}
                      icon={<Trash size={16} color={theme.colors.textMuted} />}
                      onPress={() => setDeletingGroup(group)}
                    />
                  </>
                )}
              </View>

              {!collapsedGroup && group.videos.length > 0 ? (
                <View style={{ marginTop: 12, gap: 8 }}>
                  {group.videos.map((video) =>
                    movingVideo?.id === video.id ? (
                      <View
                        key={video.id}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 8,
                          borderRadius: theme.radius.control,
                          borderWidth: 1,
                          borderColor: theme.colors.border,
                          backgroundColor: theme.colors.surface2,
                          paddingHorizontal: 12,
                          paddingVertical: 8,
                        }}
                      >
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Select
                            label={`Move ${video.title} to`}
                            value={movingVideo.groupId}
                            options={library.map((target) => ({ value: target.id, label: target.name }))}
                            onChange={(groupId) => setMovingVideo({ id: video.id, groupId })}
                            style={{ marginBottom: 0 }}
                          />
                        </View>
                        <IconButton
                          size={36}
                          accessibilityLabel={`Confirm move of ${video.title}`}
                          icon={<Check size={18} weight="bold" color={theme.colors.text} />}
                          style={{ alignSelf: 'flex-end' }}
                          onPress={() => void saveVideoMove(video)}
                        />
                        <IconButton
                          size={36}
                          accessibilityLabel="Cancel move"
                          icon={<X size={18} color={theme.colors.text} />}
                          style={{ alignSelf: 'flex-end' }}
                          onPress={() => setMovingVideo(null)}
                        />
                      </View>
                    ) : editingVideo?.id === video.id ? (
                      <View
                        key={video.id}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 8,
                          borderRadius: theme.radius.control,
                          borderWidth: 1,
                          borderColor: theme.colors.border,
                          backgroundColor: theme.colors.surface2,
                          paddingHorizontal: 12,
                          paddingVertical: 8,
                        }}
                      >
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Input
                            label="Video name"
                            value={editingVideo.title}
                            onChangeText={(title) => setEditingVideo({ id: video.id, title })}
                            maxLength={120}
                            style={{ marginBottom: 0 }}
                          />
                        </View>
                        <IconButton
                          size={36}
                          accessibilityLabel="Save video name"
                          icon={<Check size={18} weight="bold" color={theme.colors.text} />}
                          style={{ alignSelf: 'flex-end', opacity: editingVideo.title.trim() ? 1 : 0.45 }}
                          onPress={() => void saveVideoTitle(video)}
                        />
                        <IconButton
                          size={36}
                          accessibilityLabel="Cancel rename"
                          icon={<X size={18} color={theme.colors.text} />}
                          style={{ alignSelf: 'flex-end' }}
                          onPress={() => setEditingVideo(null)}
                        />
                      </View>
                    ) : (
                      <View
                        key={video.id}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 12,
                          borderRadius: 16,
                          borderWidth: 1,
                          borderColor: theme.colors.border,
                          backgroundColor: rgba(theme.colors.surface2, 0.6),
                          padding: 8,
                        }}
                      >
                        <Pressable
                          onPress={() => onPlay(video)}
                          accessibilityLabel={`Play ${video.title}`}
                          style={{ width: wide ? 168 : 96, flexShrink: 0 }}
                        >
                          <Thumbnail
                            uri={
                              video.thumbnailUrl ??
                              `https://i.ytimg.com/vi/${video.videoId}/hqdefault.jpg`
                            }
                            duration={video.durationText}
                            radius={12}
                            durationSize={10}
                          />
                        </Pressable>
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Pressable onPress={() => onPlay(video)}>
                            <AppText size="sm" weight="600" leading={1.375} numberOfLines={2}>
                              {video.title}
                            </AppText>
                          </Pressable>
                          <AppText size="xs" muted numberOfLines={1} style={{ marginTop: 4 }}>
                            {video.channelTitle || 'Saved YouTube video'}
                          </AppText>
                        </View>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2, flexShrink: 0 }}>
                          {wide ? (
                            <Button
                              title="Move"
                              small
                              variant="ghost"
                              onPress={() => setMovingVideo({ id: video.id, groupId: group.id })}
                            />
                          ) : (
                            <IconButton
                              size={36}
                              accessibilityLabel={`Move ${video.title}`}
                              icon={<ArrowsLeftRight size={16} color={theme.colors.textMuted} />}
                              onPress={() => setMovingVideo({ id: video.id, groupId: group.id })}
                            />
                          )}
                          <IconButton
                            size={36}
                            accessibilityLabel={`Rename ${video.title}`}
                            icon={<PencilSimple size={16} color={theme.colors.textMuted} />}
                            onPress={() => setEditingVideo({ id: video.id, title: video.title })}
                          />
                          <IconButton
                            size={36}
                            accessibilityLabel={`Remove ${video.title}`}
                            icon={<Trash size={16} color={theme.colors.textMuted} />}
                            onPress={() => setDeletingVideo(video)}
                          />
                        </View>
                      </View>
                    ),
                  )}
                </View>
              ) : null}
            </View>
          )
        })}
      </View>

      <Dialog
        visible={formOpen === 'group'}
        onClose={() => {
          setFormOpen(null)
          setGroupError(null)
        }}
        title="New group"
        description="Creating a group also creates a matching category — learned words file into it automatically."
      >
        <View style={{ marginTop: 16, flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Input
              label="Group name"
              value={newGroupName}
              onChangeText={setNewGroupName}
              placeholder="e.g. Nachrichten"
              maxLength={60}
              style={{ marginBottom: 0 }}
            />
          </View>
          <Button
            title="Add"
            variant="outline"
            icon={<Plus size={18} weight="bold" />}
            disabled={!newGroupName.trim() || busy}
            style={{ alignSelf: 'flex-end' }}
            onPress={() => void addGroup()}
          />
        </View>
        {groupError ? (
          <AppText size="base" color={theme.colors.danger} style={{ marginTop: 8 }}>
            {groupError}
          </AppText>
        ) : null}
      </Dialog>

      <Dialog
        visible={formOpen === 'video'}
        onClose={() => {
          setFormOpen(null)
          setVideoError(null)
        }}
        title="New video"
        description="Save a YouTube video into one of your groups."
      >
        <View style={{ marginTop: 16, gap: 8 }}>
          <Input
            label="YouTube link"
            value={link}
            onChangeText={setLink}
            placeholder="Paste a video URL…"
            autoCapitalize="none"
            autoCorrect={false}
            style={{ marginBottom: 0 }}
          />
          <View style={{ flexDirection: wide ? 'row' : 'column', gap: 8 }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Select
                label="Group"
                value={addVideoGroupId}
                options={[
                  { value: '', label: library.length > 0 ? 'Pick a group' : 'Create a group first' },
                  ...library.map((group) => ({ value: group.id, label: group.name })),
                ]}
                onChange={setAddVideoGroupId}
                style={{ marginBottom: 0 }}
              />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Input
                label="Name (optional)"
                value={videoTitle}
                onChangeText={setVideoTitle}
                maxLength={120}
                placeholder="Defaults to the YouTube title"
                style={{ marginBottom: 0 }}
              />
            </View>
          </View>
          <Button
            title={readingDetails ? 'Reading video details…' : 'Save video'}
            variant="primary"
            full
            icon={<Plus size={18} weight="bold" />}
            disabled={busy || !link.trim()}
            onPress={() => void addVideo()}
          />
        </View>
        {videoError ? (
          <AppText size="base" color={theme.colors.danger} style={{ marginTop: 8 }}>
            {videoError}
          </AppText>
        ) : null}
      </Dialog>

      <Dialog
        visible={deletingGroup !== null}
        onClose={() => setDeletingGroup(null)}
        title={deletingGroup ? `Delete group ${deletingGroup.name}?` : 'Delete group?'}
        description="Its category goes away too; learned words stay in your library."
        rowFooter
        footer={
          <>
            <View style={{ flex: 1 }}>
              <Button title="Cancel" variant="outline" full onPress={() => setDeletingGroup(null)} />
            </View>
            <View style={{ flex: 1 }}>
              <Button
                title={busy ? 'Working…' : 'Delete'}
                variant="danger"
                full
                disabled={busy}
                onPress={() => {
                  if (deletingGroup) void removeGroup(deletingGroup)
                }}
              />
            </View>
          </>
        }
      />

      <Dialog
        visible={deletingVideo !== null}
        onClose={() => setDeletingVideo(null)}
        title={deletingVideo ? `Remove ${deletingVideo.title}?` : 'Remove video?'}
        description="The video leaves your library. Words you learned from it stay."
        rowFooter
        footer={
          <>
            <View style={{ flex: 1 }}>
              <Button title="Cancel" variant="outline" full onPress={() => setDeletingVideo(null)} />
            </View>
            <View style={{ flex: 1 }}>
              <Button
                title={busy ? 'Working…' : 'Remove'}
                variant="danger"
                full
                disabled={busy}
                onPress={() => {
                  if (deletingVideo) void removeVideo(deletingVideo)
                }}
              />
            </View>
          </>
        }
      />
    </View>
  )
}

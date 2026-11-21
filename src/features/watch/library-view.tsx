import { useState } from 'react'
import { Pressable, View } from 'react-native'
import {
  CaretDown,
  CaretRight,
  FolderPlus,
  PencilSimple,
  Plus,
  Trash,
  VideoCamera,
} from 'phosphor-react-native'
import type { LibraryVideo, VideoGroup } from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { AppText } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Input, Select } from '@/components/ui/field'
import { Dialog } from '@/components/ui/overlay'
import { Section } from '@/components/ui/layout'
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
import { Thumbnail, WatchEmpty } from './watch-ui'

export function WatchLibraryView({
  library,
  loading,
  error,
  onPlay,
  onChanged,
}: {
  library: VideoGroupWithVideos[]
  loading: boolean
  error: boolean
  onPlay: (video: LibraryVideo) => void
  onChanged: () => void
}) {
  const { theme, profile } = useApp()
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const [newGroupName, setNewGroupName] = useState('')
  const [groupError, setGroupError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [editingGroup, setEditingGroup] = useState<{ id: string; name: string } | null>(null)
  const [deletingGroup, setDeletingGroup] = useState<VideoGroup | null>(null)
  const [deletingVideo, setDeletingVideo] = useState<LibraryVideo | null>(null)
  const [editingVideo, setEditingVideo] = useState<{ id: string; title: string } | null>(null)
  const [addVideoGroupId, setAddVideoGroupId] = useState('')
  const [link, setLink] = useState('')
  const [videoTitle, setVideoTitle] = useState('')
  const [videoError, setVideoError] = useState<string | null>(null)

  function toggleGroup(id: string): void {
    setCollapsed((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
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
      setCollapsed((current) => {
        const next = new Set(current)
        next.delete(group.id)
        return next
      })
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
      setCollapsed((current) => {
        const next = new Set(current)
        next.delete(addVideoGroupId)
        return next
      })
      onChanged()
    } catch {
      setVideoError('That video could not be added. Check the link and try again.')
    } finally {
      setBusy(false)
    }
  }

  async function renameGroup(): Promise<void> {
    if (!profile || !editingGroup || !editingGroup.name.trim() || busy) return
    setBusy(true)
    try {
      await renameVideoGroup(profile.id, editingGroup.id, editingGroup.name.trim())
      setEditingGroup(null)
      onChanged()
    } finally {
      setBusy(false)
    }
  }

  async function renameVideo(): Promise<void> {
    if (!profile || !editingVideo || !editingVideo.title.trim() || busy) return
    setBusy(true)
    try {
      await updateLibraryVideo(profile.id, editingVideo.id, { title: editingVideo.title.trim() })
      setEditingVideo(null)
      onChanged()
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

  return (
    <View style={{ gap: 18 }}>
      <Section title="Video groups">
        <AppText size="sm" muted style={{ marginBottom: 10 }}>
          Groups are real word-library categories. Words learned from a video file into a section
          named after the video.
        </AppText>
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
          <View style={{ flex: 1 }}>
            <Input
              value={newGroupName}
              onChangeText={setNewGroupName}
              placeholder="New group name"
              maxLength={60}
              onSubmitEditing={() => void addGroup()}
            />
          </View>
          <Button
            title="Create"
            variant="primary"
            icon={<FolderPlus size={16} weight="bold" />}
            disabled={!newGroupName.trim() || busy}
            onPress={() => void addGroup()}
          />
        </View>
        {groupError ? (
          <AppText size="sm" color={theme.colors.danger}>
            {groupError}
          </AppText>
        ) : null}
      </Section>

      {library.length > 0 ? (
        <Section title="Add a video">
          <View style={{ gap: 8 }}>
            <Input
              label="YouTube link"
              value={link}
              onChangeText={setLink}
              placeholder="https://www.youtube.com/watch?v=…"
              autoCapitalize="none"
              autoCorrect={false}
            />
            <Select
              label="Video group"
              value={addVideoGroupId || library[0]?.id || ''}
              options={library.map((group) => ({ value: group.id, label: group.name }))}
              onChange={setAddVideoGroupId}
            />
            <Input
              label="Title (optional)"
              value={videoTitle}
              onChangeText={setVideoTitle}
              placeholder="Fetched from the video when empty"
              maxLength={120}
            />
            <Button
              title={busy ? 'Adding…' : 'Add video'}
              variant="primary"
              small
              icon={<Plus size={15} weight="bold" />}
              loading={busy}
              disabled={!link.trim()}
              onPress={() => void addVideo()}
            />
            {videoError ? (
              <AppText size="sm" color={theme.colors.danger}>
                {videoError}
              </AppText>
            ) : null}
          </View>
        </Section>
      ) : null}

      {error ? (
        <View style={{ borderRadius: 16, borderWidth: 1, borderColor: theme.colors.danger, padding: 14 }}>
          <AppText size="sm" weight="600">
            Your videos could not be loaded.
          </AppText>
          <AppText size="sm" muted>
            Check the connection and try again — you can still create groups above.
          </AppText>
        </View>
      ) : null}

      {loading ? (
        <AppText size="sm" muted>
          Loading your video library…
        </AppText>
      ) : null}

      {!loading && !error && library.length === 0 ? (
        <WatchEmpty icon={<VideoCamera size={28} weight="duotone" />} title="No video groups yet">
          <AppText size="sm" muted center>
            Create a group above, then save videos from the player or add a YouTube link.
          </AppText>
        </WatchEmpty>
      ) : null}

      {library.map((group) => {
        const open = !collapsed.has(group.id)
        return (
          <View
            key={group.id}
            style={{
              borderWidth: 1,
              borderColor: theme.colors.border,
              borderRadius: theme.radius.card,
              backgroundColor: theme.colors.surface,
              overflow: 'hidden',
            }}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${open ? 'Collapse' : 'Expand'} ${group.name}`}
              onPress={() => toggleGroup(group.id)}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12 }}
            >
              {open ? (
                <CaretDown size={16} weight="bold" color={theme.colors.textMuted} />
              ) : (
                <CaretRight size={16} weight="bold" color={theme.colors.textMuted} />
              )}
              <View style={{ flex: 1, minWidth: 0 }}>
                <AppText size="base" weight="700" numberOfLines={1}>
                  {group.name}
                </AppText>
                <AppText size="xs" muted numberOfLines={1}>
                  {group.videos.length} video{group.videos.length === 1 ? '' : 's'}
                </AppText>
              </View>
              <Button
                title="Rename"
                small
                variant="ghost"
                icon={<PencilSimple size={14} weight="bold" />}
                onPress={() => setEditingGroup({ id: group.id, name: group.name })}
              />
              <Button
                title="Delete"
                small
                variant="ghost"
                icon={<Trash size={14} weight="bold" />}
                onPress={() => setDeletingGroup(group)}
              />
            </Pressable>
            {open ? (
              <View style={{ paddingHorizontal: 12, paddingBottom: 12, gap: 12 }}>
                {group.videos.length === 0 ? (
                  <AppText size="sm" muted>
                    No videos in this group yet. Save the playing video from the Player tab, or add
                    a link above.
                  </AppText>
                ) : (
                  group.videos.map((video) => (
                    <View key={video.id} style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
                      <Pressable onPress={() => onPlay(video)} style={{ width: 118 }}>
                        <Thumbnail
                          uri={
                            video.thumbnailUrl ??
                            `https://i.ytimg.com/vi/${video.videoId}/hqdefault.jpg`
                          }
                          duration={video.durationText}
                        />
                      </Pressable>
                      <Pressable onPress={() => onPlay(video)} style={{ flex: 1, minWidth: 0 }}>
                        <AppText size="sm" weight="600" numberOfLines={2}>
                          {video.title}
                        </AppText>
                        <AppText size="xs" muted numberOfLines={1}>
                          {video.channelTitle ?? 'YouTube'}
                        </AppText>
                      </Pressable>
                      <Button
                        title="Edit"
                        small
                        variant="ghost"
                        onPress={() => setEditingVideo({ id: video.id, title: video.title })}
                      />
                      <Button
                        title="Remove"
                        small
                        variant="ghost"
                        onPress={() => setDeletingVideo(video)}
                      />
                    </View>
                  ))
                )}
              </View>
            ) : null}
          </View>
        )
      })}

      <Dialog
        visible={editingGroup !== null}
        onClose={() => setEditingGroup(null)}
        title="Rename group"
        footer={
          <>
            <Button
              title={busy ? 'Saving…' : 'Save name'}
              variant="primary"
              full
              loading={busy}
              onPress={() => void renameGroup()}
            />
            <Button title="Cancel" variant="ghost" full onPress={() => setEditingGroup(null)} />
          </>
        }
      >
        <Input
          value={editingGroup?.name ?? ''}
          onChangeText={(value) =>
            setEditingGroup((current) => (current ? { ...current, name: value } : current))
          }
          maxLength={60}
        />
      </Dialog>

      <Dialog
        visible={editingVideo !== null}
        onClose={() => setEditingVideo(null)}
        title="Rename video"
        footer={
          <>
            <Button
              title={busy ? 'Saving…' : 'Save title'}
              variant="primary"
              full
              loading={busy}
              onPress={() => void renameVideo()}
            />
            <Button title="Cancel" variant="ghost" full onPress={() => setEditingVideo(null)} />
          </>
        }
      >
        <Input
          value={editingVideo?.title ?? ''}
          onChangeText={(value) =>
            setEditingVideo((current) => (current ? { ...current, title: value } : current))
          }
          maxLength={120}
        />
      </Dialog>

      <Dialog
        visible={deletingGroup !== null}
        onClose={() => setDeletingGroup(null)}
        title="Delete group?"
        description="The group and its category are removed. The words saved in that category are deleted too."
        footer={
          <>
            <Button
              title={busy ? 'Deleting…' : 'Delete group'}
              variant="danger"
              full
              loading={busy}
              onPress={() => {
                if (deletingGroup) void removeGroup(deletingGroup)
              }}
            />
            <Button title="Cancel" variant="ghost" full onPress={() => setDeletingGroup(null)} />
          </>
        }
      />

      <Dialog
        visible={deletingVideo !== null}
        onClose={() => setDeletingVideo(null)}
        title="Remove video?"
        description="Only the saved row is removed. Words already learned from it stay in your library."
        footer={
          <>
            <Button
              title={busy ? 'Removing…' : 'Remove video'}
              variant="danger"
              full
              loading={busy}
              onPress={() => {
                if (deletingVideo) void removeVideo(deletingVideo)
              }}
            />
            <Button title="Cancel" variant="ghost" full onPress={() => setDeletingVideo(null)} />
          </>
        }
      />
    </View>
  )
}

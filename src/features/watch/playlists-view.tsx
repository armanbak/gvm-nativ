import { useEffect, useRef, useState } from 'react'
import { useWindowDimensions, View } from 'react-native'
import { Link as LinkIcon, List, Plus } from 'phosphor-react-native'
import { useApp } from '@/state/app-provider'
import { rgba } from '@/theme/tokens'
import { AppText } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/field'
import {
  deleteSavedPlaylist,
  ensurePlaylistCoverLocal,
  type SavedPlaylistLocal,
  type VideoGroupWithVideos,
} from '@/lib/videos'
import { parsePlaylistLink, parseVideoLink } from './helpers'
import { AddPlaylistSheet, EditPlaylistSheet } from './dialogs'
import { PlaylistCard, Pulse, WatchEmpty } from './watch-ui'

export function WatchPlaylistsView({
  playlists,
  groups,
  loading,
  error,
  onOpenPlaylist,
  onChanged,
}: {
  playlists: SavedPlaylistLocal[]
  groups: VideoGroupWithVideos[]
  loading: boolean
  error: boolean
  onOpenPlaylist: (playlistId: string) => void
  onChanged: () => void
}) {
  const { theme, profile } = useApp()
  const { width } = useWindowDimensions()
  const wide = width >= 640
  const [link, setLink] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [addOpen, setAddOpen] = useState(false)
  const [editing, setEditing] = useState<SavedPlaylistLocal | null>(null)
  const [busy, setBusy] = useState(false)
  /** Remote covers already pulled onto this phone during this visit. */
  const coverAttemptedRef = useRef<Set<string>>(new Set())

  // Playlists saved before covers lived on-device (or from another client)
  // arrive with remote URLs; pull each cover down once, then refresh the
  // list so the local files take over — same pass as the Downloads tab.
  useEffect(() => {
    if (!profile || loading) return
    const missing = playlists.filter(
      (playlist) =>
        !playlist.localCoverUri &&
        playlist.thumbnailUrl &&
        /^https?:\/\//i.test(playlist.thumbnailUrl) &&
        !coverAttemptedRef.current.has(playlist.playlistId),
    )
    if (missing.length === 0) return
    let cancelled = false
    void (async () => {
      let changed = false
      for (const playlist of missing) {
        if (cancelled) return
        coverAttemptedRef.current.add(playlist.playlistId)
        const uri = await ensurePlaylistCoverLocal(profile.id, playlist)
        if (uri) changed = true
      }
      if (!cancelled && changed) onChanged()
    })()
    return () => {
      cancelled = true
    }
  }, [profile, playlists, loading, onChanged])

  function openLink(): void {
    const playlistId = parsePlaylistLink(link)
    const parsed = parseVideoLink(link)
    setProblem(null)
    if (playlistId) {
      setLink('')
      onOpenPlaylist(playlistId)
    } else if (parsed.kind === 'video') {
      setProblem('That is a single video. Use Search or the Player tab to watch it.')
    } else {
      setProblem('Paste a YouTube playlist URL, for example youtube.com/playlist?list=…')
    }
  }

  async function remove(playlist: SavedPlaylistLocal): Promise<void> {
    if (!profile || busy) return
    setBusy(true)
    try {
      await deleteSavedPlaylist(profile.id, playlist.id)
      onChanged()
    } catch {
      /* the list refreshes from local state on the next sync */
    } finally {
      setBusy(false)
    }
  }

  return (
    <View style={{ marginTop: 16, gap: 24 }}>
      <View
        style={{
          borderRadius: 16,
          borderWidth: 1,
          borderColor: theme.colors.border,
          backgroundColor: theme.colors.surface,
          padding: wide ? 20 : 16,
          shadowColor: '#14161e',
          shadowOpacity: theme.mode === 'dark' ? 0.25 : 0.05,
          shadowRadius: 6,
          shadowOffset: { width: 0, height: 1 },
          elevation: 1,
        }}
      >
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12 }}>
          <View style={{ flex: 1, minWidth: 200, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View
              style={{
                width: 44,
                height: 44,
                borderRadius: 13,
                backgroundColor: theme.colors.accentSoft,
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <List size={22} weight="duotone" color={theme.colors.accentStrong} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <AppText size="xl" weight="700" style={{ letterSpacing: -0.3 }}>
                Saved playlists
              </AppText>
              <AppText size="sm" muted style={{ marginTop: 2 }}>
                Your name, your cover — saved on this phone. Tap the pencil on any playlist to rename it.
              </AppText>
            </View>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <View
              style={{
                borderRadius: 999,
                backgroundColor: theme.colors.accentSoft,
                paddingHorizontal: 10,
                paddingVertical: 4,
              }}
            >
              <AppText size="xs" weight="700" color={theme.colors.accentStrong}>
                {`${playlists.length} saved`}
              </AppText>
            </View>
            <Button
              title="Add playlist"
              small
              variant="primary"
              icon={<Plus size={16} weight="bold" />}
              onPress={() => setAddOpen(true)}
            />
          </View>
        </View>
        <View style={{ marginTop: 16, flexDirection: wide ? 'row' : 'column', gap: 8, alignItems: wide ? 'flex-start' : 'stretch' }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Input
              label="Playlist link"
              value={link}
              onChangeText={setLink}
              placeholder="https://www.youtube.com/playlist?list=…"
              autoCapitalize="none"
              autoCorrect={false}
              onSubmitEditing={openLink}
              style={{ marginBottom: 0 }}
            />
          </View>
          <Button
            title="Browse playlist"
            variant="primary"
            icon={<LinkIcon size={17} weight="bold" />}
            style={wide ? { alignSelf: 'flex-end', marginTop: 24 } : { alignSelf: 'stretch' }}
            onPress={openLink}
          />
        </View>
        {problem ? (
          <AppText size="sm" color={theme.colors.danger} style={{ marginTop: 8 }}>
            {problem}
          </AppText>
        ) : null}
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
            Saved playlists could not be loaded.
          </AppText>
          <AppText size="sm" muted style={{ marginTop: 2 }}>
            Check the connection and try again.
          </AppText>
        </View>
      ) : null}

      {loading ? (
        <View style={{ gap: 12 }}>
          {Array.from({ length: 3 }, (_, index) => (
            <View
              key={index}
              style={{
                flexDirection: 'row',
                gap: 12,
                borderWidth: 1,
                borderColor: theme.colors.border,
                borderRadius: 16,
                backgroundColor: theme.colors.surface,
                padding: 10,
              }}
            >
              <Pulse
                style={{
                  width: wide ? 156 : 124,
                  aspectRatio: 16 / 9,
                  borderRadius: 12,
                  backgroundColor: theme.colors.surface2,
                }}
              />
              <View style={{ flex: 1, justifyContent: 'center', gap: 8 }}>
                <Pulse style={{ height: 15, width: '85%', borderRadius: 999, backgroundColor: theme.colors.surface2 }} />
                <Pulse style={{ height: 12, width: '55%', borderRadius: 999, backgroundColor: theme.colors.surface2 }} />
              </View>
            </View>
          ))}
        </View>
      ) : null}

      {!loading && !error && playlists.length === 0 ? (
        <WatchEmpty
          icon={<List size={28} weight="duotone" color={theme.colors.accentStrong} />}
          title="No saved playlists"
        >
          <AppText size="sm" muted center>
            Add a playlist to fetch its photo and keep it here, or browse one above without saving.
          </AppText>
          <View style={{ marginTop: 16 }}>
            <Button
              title="Add playlist"
              small
              variant="primary"
              icon={<Plus size={16} weight="bold" />}
              onPress={() => setAddOpen(true)}
            />
          </View>
        </WatchEmpty>
      ) : null}

      {!loading && playlists.length > 0 ? (
        <View
          style={
            wide
              ? { flexDirection: 'row', flexWrap: 'wrap', gap: 12 }
              : { gap: 12 }
          }
        >
          {playlists.map((playlist) => (
            <View
              key={playlist.id}
              style={wide ? { flexBasis: '48%', flexGrow: 1, minWidth: 300 } : undefined}
            >
              <PlaylistCard
                playlist={playlist}
                groupName={
                  playlist.groupId
                    ? (groups.find((group) => group.id === playlist.groupId)?.name ?? null)
                    : null
                }
                onOpen={() => onOpenPlaylist(playlist.playlistId)}
                onEdit={() => setEditing(playlist)}
                onDelete={() => void remove(playlist)}
              />
            </View>
          ))}
        </View>
      ) : null}

      <AddPlaylistSheet
        visible={addOpen}
        onClose={() => setAddOpen(false)}
        savedPlaylistIds={new Set(playlists.map((playlist) => playlist.playlistId))}
        groups={groups}
        onSaved={onChanged}
        onOpenPlaylist={onOpenPlaylist}
      />
      <EditPlaylistSheet
        visible={editing !== null}
        onClose={() => setEditing(null)}
        playlist={editing}
        onChanged={onChanged}
      />
    </View>
  )
}

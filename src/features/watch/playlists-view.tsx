import { useState } from 'react'
import { View } from 'react-native'
import { List, Plus } from 'phosphor-react-native'
import type { SavedPlaylist } from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { AppText } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/field'
import { Dialog } from '@/components/ui/overlay'
import { Section } from '@/components/ui/layout'
import { deleteSavedPlaylist, type VideoGroupWithVideos } from '@/lib/videos'
import { parsePlaylistLink, parseVideoLink } from './helpers'
import { AddPlaylistSheet } from './dialogs'
import { PlaylistCard, SectionHeader, WatchEmpty } from './watch-ui'

export function WatchPlaylistsView({
  playlists,
  groups,
  loading,
  error,
  onOpenPlaylist,
  onChanged,
}: {
  playlists: SavedPlaylist[]
  groups: VideoGroupWithVideos[]
  loading: boolean
  error: boolean
  onOpenPlaylist: (playlistId: string) => void
  onChanged: () => void
}) {
  const { theme, profile } = useApp()
  const [link, setLink] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [addOpen, setAddOpen] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState<SavedPlaylist | null>(null)
  const [busy, setBusy] = useState(false)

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

  async function remove(playlist: SavedPlaylist): Promise<void> {
    if (!profile || busy) return
    setBusy(true)
    try {
      await deleteSavedPlaylist(profile.id, playlist.id)
      onChanged()
    } finally {
      setBusy(false)
      setConfirmDelete(null)
    }
  }

  return (
    <View style={{ gap: 18 }}>
      <Section title="Saved playlists">
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <AppText size="sm" muted style={{ flex: 1 }}>
            Open any public playlist, then save it here or import selected videos into a group.
          </AppText>
          <Button
            title="Add playlist"
            small
            variant="primary"
            icon={<Plus size={15} weight="bold" />}
            onPress={() => setAddOpen(true)}
          />
        </View>
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start', marginTop: 12 }}>
          <View style={{ flex: 1 }}>
            <Input
              value={link}
              onChangeText={setLink}
              placeholder="https://www.youtube.com/playlist?list=…"
              autoCapitalize="none"
              autoCorrect={false}
              onSubmitEditing={openLink}
            />
          </View>
          <Button
            title="Browse"
            variant="outline"
            disabled={!link.trim()}
            onPress={openLink}
          />
        </View>
        {problem ? (
          <AppText size="sm" color={theme.colors.danger} style={{ marginTop: 4 }}>
            {problem}
          </AppText>
        ) : null}
      </Section>

      {error ? (
        <View style={{ borderRadius: 16, borderWidth: 1, borderColor: theme.colors.danger, padding: 14 }}>
          <AppText size="sm" weight="600">
            Saved playlists could not be loaded.
          </AppText>
          <AppText size="sm" muted>
            Check the connection and try again.
          </AppText>
        </View>
      ) : null}

      {loading ? (
        <AppText size="sm" muted>
          Loading saved playlists…
        </AppText>
      ) : null}

      {!loading && !error && playlists.length === 0 ? (
        <WatchEmpty icon={<List size={28} weight="duotone" />} title="No saved playlists">
          <AppText size="sm" muted center>
            Add a playlist to fetch its photo and keep it here, or browse one above without saving.
          </AppText>
          <View style={{ marginTop: 12 }}>
            <Button
              title="Add playlist"
              small
              variant="primary"
              icon={<Plus size={15} weight="bold" />}
              onPress={() => setAddOpen(true)}
            />
          </View>
        </WatchEmpty>
      ) : null}

      {playlists.length > 0 ? (
        <View>
          <SectionHeader title={`${playlists.length} saved`} />
          <View style={{ gap: 18 }}>
            {playlists.map((playlist) => (
              <PlaylistCard
                key={playlist.id}
                playlist={playlist}
                onOpen={() => onOpenPlaylist(playlist.playlistId)}
                onDelete={() => setConfirmDelete(playlist)}
              />
            ))}
          </View>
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

      <Dialog
        visible={confirmDelete !== null}
        onClose={() => setConfirmDelete(null)}
        title="Remove playlist?"
        description="The saved playlist row is removed. Videos already imported into a group stay there."
        footer={
          <>
            <Button
              title={busy ? 'Removing…' : 'Remove'}
              variant="danger"
              full
              loading={busy}
              onPress={() => {
                if (confirmDelete) void remove(confirmDelete)
              }}
            />
            <Button title="Cancel" variant="ghost" full onPress={() => setConfirmDelete(null)} />
          </>
        }
      />
    </View>
  )
}

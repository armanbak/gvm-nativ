import type { ReactNode } from 'react'
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native'
import { BookmarkSimple, Check, List, Play, Plus, Trash, Users } from 'phosphor-react-native'
import type {
  FollowedChannel,
  SavedPlaylist,
  WatchHistoryItem,
  YoutubePlaylistSummary,
  YoutubeVideoSummary,
} from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { AppText } from '@/components/ui/text'
import { Button, IconButton } from '@/components/ui/button'
import { formatSeconds, relativeDate, watchProgress, durationLabel } from './helpers'

export function SectionHeader({
  title,
  description,
  action,
}: {
  title: string
  description?: string
  action?: ReactNode
}) {
  return (
    <View style={styles.sectionHeader}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <AppText size="lg" weight="700">
          {title}
        </AppText>
        {description ? (
          <AppText size="sm" muted style={{ marginTop: 2 }}>
            {description}
          </AppText>
        ) : null}
      </View>
      {action}
    </View>
  )
}

export function WatchEmpty({
  icon,
  title,
  children,
}: {
  icon?: ReactNode
  title: string
  children?: ReactNode
}) {
  const { theme } = useApp()
  return (
    <View
      style={{
        borderWidth: 1,
        borderStyle: 'dashed',
        borderColor: theme.colors.border,
        borderRadius: theme.radius.card,
        padding: 22,
        alignItems: 'center',
      }}
    >
      {icon ? <View style={{ marginBottom: 8 }}>{icon}</View> : null}
      <AppText size="md" weight="600" center>
        {title}
      </AppText>
      {children ? (
        <View style={{ marginTop: 6, alignItems: 'center' }}>{children}</View>
      ) : null}
    </View>
  )
}

export function Thumbnail({
  uri,
  duration,
  progress,
  onRemove,
}: {
  uri: string
  duration?: string | null
  progress?: number | null
  onRemove?: () => void
}) {
  const { theme } = useApp()
  return (
    <View style={styles.thumbWrap}>
      <Image source={{ uri }} style={styles.thumb} resizeMode="cover" />
      <View style={styles.playBadge}>
        <Play size={18} color="#fff" weight="fill" />
      </View>
      {duration ? (
        <View style={styles.durationBadge}>
          <AppText size="xs" weight="700" color="#fff">
            {duration}
          </AppText>
        </View>
      ) : null}
      {progress !== null && progress !== undefined && progress > 0 ? (
        <View style={styles.progressTrack}>
          <View style={[styles.progressFill, { width: `${Math.round(progress * 100)}%` }]} />
        </View>
      ) : null}
      {onRemove ? (
        <Pressable
          accessibilityLabel="Remove from history"
          onPress={onRemove}
          style={[styles.removeBadge, { backgroundColor: 'rgba(0,0,0,0.7)' }]}
        >
          <Trash size={14} color="#fff" weight="bold" />
        </Pressable>
      ) : null}
      <View style={[styles.thumbBorder, { borderColor: theme.colors.border }]} />
    </View>
  )
}

export function VideoCard({
  video,
  onPlay,
  progress = null,
  onRemove,
  width,
}: {
  video: YoutubeVideoSummary
  onPlay: () => void
  progress?: number | null
  onRemove?: () => void
  width?: number
}) {
  const duration = durationLabel(video)
  return (
    <View style={{ width, minWidth: 0 }}>
      <Pressable onPress={onPlay} accessibilityLabel={`Play ${video.title}`}>
        <Thumbnail uri={video.thumbnailUrl} duration={duration} progress={progress} onRemove={onRemove} />
      </Pressable>
      <Pressable onPress={onPlay} style={{ marginTop: 8 }}>
        <AppText size="sm" weight="600" numberOfLines={2}>
          {video.title}
        </AppText>
      </Pressable>
      <AppText size="sm" muted numberOfLines={1} style={{ marginTop: 2 }}>
        {video.channelTitle || 'YouTube'}
      </AppText>
      <AppText size="xs" muted numberOfLines={1}>
        {[video.viewCountText, relativeDate(video.publishedAt, video.publishedText)]
          .filter(Boolean)
          .join(' · ')}
      </AppText>
    </View>
  )
}

export function VideoRow({
  video,
  onPlay,
  onOpenChannel,
}: {
  video: YoutubeVideoSummary
  onPlay: () => void
  onOpenChannel?: () => void
}) {
  return (
    <View style={styles.row}>
      <Pressable onPress={onPlay} style={{ width: 150 }}>
        <Thumbnail uri={video.thumbnailUrl} duration={durationLabel(video)} />
      </Pressable>
      <View style={{ flex: 1, minWidth: 0, paddingVertical: 2 }}>
        <Pressable onPress={onPlay}>
          <AppText size="base" weight="600" numberOfLines={2}>
            {video.title}
          </AppText>
        </Pressable>
        <AppText size="sm" muted numberOfLines={1} style={{ marginTop: 3 }}>
          {[video.viewCountText, relativeDate(video.publishedAt, video.publishedText)]
            .filter(Boolean)
            .join(' · ')}
        </AppText>
        <Pressable onPress={onOpenChannel ?? onPlay} style={{ marginTop: 6, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <View style={styles.miniAvatar}>
            {video.channelAvatarUrl ? (
              <Image source={{ uri: video.channelAvatarUrl }} style={{ width: '100%', height: '100%' }} />
            ) : (
              <AppText size="xs" weight="700" muted>
                {(video.channelTitle || 'Y').slice(0, 1).toUpperCase()}
              </AppText>
            )}
          </View>
          <AppText size="sm" muted numberOfLines={1}>
            {video.channelTitle || 'YouTube'}
          </AppText>
        </Pressable>
      </View>
    </View>
  )
}

export function FollowButton({
  following,
  busy,
  onPress,
}: {
  following: boolean
  busy?: boolean
  onPress: () => void
}) {
  return (
    <Button
      title={busy ? 'Saving…' : following ? 'Following' : 'Follow'}
      small
      variant={following ? 'outline' : 'primary'}
      icon={
        following ? (
          <Check size={14} weight="bold" />
        ) : (
          <Plus size={14} weight="bold" />
        )
      }
      disabled={busy}
      onPress={onPress}
    />
  )
}

export function ChannelCard({
  channel,
  following,
  onOpen,
  onIgnore,
  busy,
  onToggleFollow,
}: {
  channel: FollowedChannel | (Omit<FollowedChannel, 'id' | 'createdAt'> & { id?: string; createdAt?: string })
  following: boolean
  onOpen: () => void
  onIgnore?: () => void
  busy?: boolean
  onToggleFollow?: () => void
}) {
  const { theme } = useApp()
  return (
    <View
      style={{
        borderWidth: 1,
        borderColor: theme.colors.border,
        borderRadius: theme.radius.card,
        backgroundColor: theme.colors.surface,
        overflow: 'hidden',
      }}
    >
      <Pressable onPress={onOpen} accessibilityLabel={`Open ${channel.title}`}>
        <View style={{ height: 76, backgroundColor: theme.colors.surface2 }}>
          {channel.bannerUrl ? (
            <Image source={{ uri: channel.bannerUrl }} style={{ width: '100%', height: '100%' }} />
          ) : (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
              <Users size={26} color={theme.colors.accentStrong} />
            </View>
          )}
        </View>
        <View style={{ paddingHorizontal: 14, paddingBottom: 8 }}>
          <View
            style={{
              width: 54,
              height: 54,
              borderRadius: 999,
              marginTop: -24,
              borderWidth: 3,
              borderColor: theme.colors.surface,
              backgroundColor: theme.colors.surface2,
              overflow: 'hidden',
            }}
          >
            {channel.avatarUrl ? (
              <Image source={{ uri: channel.avatarUrl }} style={{ width: '100%', height: '100%' }} />
            ) : (
              <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
                <Users size={20} color={theme.colors.textMuted} />
              </View>
            )}
          </View>
          <AppText size="md" weight="700" numberOfLines={1} style={{ marginTop: 6 }}>
            {channel.title}
          </AppText>
          <AppText size="sm" muted numberOfLines={1}>
            {channel.handle || 'YouTube channel'}
          </AppText>
          {channel.description ? (
            <AppText size="sm" muted numberOfLines={2} style={{ marginTop: 3 }}>
              {channel.description}
            </AppText>
          ) : null}
        </View>
      </Pressable>
      <View style={styles.channelFoot}>
        <AppText size="xs" muted numberOfLines={1} style={{ flex: 1 }}>
          {channel.subscriberText || 'Public YouTube channel'}
        </AppText>
        {onIgnore ? (
          <Button title="Not interested" small variant="ghost" onPress={onIgnore} />
        ) : onToggleFollow ? (
          <FollowButton following={following} busy={busy} onPress={onToggleFollow} />
        ) : null}
      </View>
    </View>
  )
}

export function PlaylistCard({
  playlist,
  onOpen,
  onSave,
  saved,
  onDelete,
}: {
  playlist: Pick<
    SavedPlaylist | YoutubePlaylistSummary,
    'playlistId' | 'title' | 'thumbnailUrl' | 'channelTitle' | 'videoCountText'
  >
  onOpen: () => void
  onSave?: () => void
  saved?: boolean
  onDelete?: () => void
}) {
  const { theme } = useApp()
  return (
    <View>
      <Pressable onPress={onOpen} accessibilityLabel={`Open playlist ${playlist.title}`}>
        <View style={[styles.thumbWrap, { aspectRatio: 16 / 9 }]}>
          {playlist.thumbnailUrl ? (
            <Image source={{ uri: playlist.thumbnailUrl }} style={styles.thumb} />
          ) : (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.surface2 }}>
              <List size={34} color={theme.colors.accentStrong} />
            </View>
          )}
          <View style={styles.playlistOverlay}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <List size={13} color="#fff" weight="bold" />
              <AppText size="xs" weight="700" color="#fff">
                Playlist
              </AppText>
            </View>
            {playlist.videoCountText ? (
              <AppText size="xs" weight="700" color="#fff">
                {playlist.videoCountText}
              </AppText>
            ) : null}
          </View>
        </View>
      </Pressable>
      {onSave || onDelete ? (
        <View style={{ position: 'absolute', top: 8, right: 8 }}>
          {onSave ? (
            <Button
              title={saved ? 'Saved' : 'Save'}
              small
              variant={saved ? 'soft' : 'primary'}
              icon={
                saved ? (
                  <Check size={13} weight="bold" />
                ) : (
                  <BookmarkSimple size={13} weight="bold" />
                )
              }
              disabled={saved}
              onPress={onSave}
            />
          ) : onDelete ? (
            <IconButton
              accessibilityLabel={`Remove ${playlist.title}`}
              icon={<Trash size={15} color="#fff" weight="bold" />}
              onPress={onDelete}
              style={{ backgroundColor: 'rgba(0,0,0,0.7)' }}
            />
          ) : null}
        </View>
      ) : null}
      <Pressable onPress={onOpen} style={{ marginTop: 7 }}>
        <AppText size="sm" weight="600" numberOfLines={2}>
          {playlist.title}
        </AppText>
      </Pressable>
      <AppText size="sm" muted numberOfLines={1} style={{ marginTop: 1 }}>
        {playlist.channelTitle || 'Saved playlist'}
      </AppText>
    </View>
  )
}

export function HorizontalScroll({ children }: { children: ReactNode }) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={{ flexGrow: 0 }}
      contentContainerStyle={{ gap: 12, paddingBottom: 2 }}
    >
      {children}
    </ScrollView>
  )
}

export function HistoryRow({
  item,
  onPlay,
  onRemove,
}: {
  item: WatchHistoryItem
  onPlay: () => void
  onRemove: () => void
}) {
  const { theme } = useApp()
  const progress = watchProgress(item)
  return (
    <View
      style={{
        flexDirection: 'row',
        gap: 10,
        padding: 8,
        borderWidth: 1,
        borderColor: theme.colors.border,
        borderRadius: theme.radius.card,
        backgroundColor: theme.colors.surface,
        alignItems: 'center',
      }}
    >
      <Pressable onPress={onPlay} style={{ width: 132 }}>
        <Thumbnail uri={item.thumbnailUrl} duration={item.durationText} progress={progress} />
      </Pressable>
      <Pressable onPress={onPlay} style={{ flex: 1, minWidth: 0 }}>
        <AppText size="sm" weight="600" numberOfLines={2}>
          {item.title}
        </AppText>
        <AppText size="sm" muted numberOfLines={1} style={{ marginTop: 2 }}>
          {item.channelTitle || 'YouTube'}
        </AppText>
        <AppText size="xs" muted numberOfLines={1}>
          {relativeDate(item.watchedAt)}
          {item.positionSeconds > 1 ? ` · Resume at ${formatSeconds(item.positionSeconds)}` : ''}
        </AppText>
      </Pressable>
      <IconButton
        accessibilityLabel={`Remove ${item.title}`}
        icon={<Trash size={16} color={theme.colors.textMuted} weight="bold" />}
        onPress={onRemove}
      />
    </View>
  )
}

export function VideoGrid({ children }: { children: ReactNode }) {
  return <View style={{ gap: 18 }}>{children}</View>
}

export function cardStyle(extra?: StyleProp<ViewStyle>): StyleProp<ViewStyle> {
  return extra
}

const styles = StyleSheet.create({
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 10,
  },
  thumbWrap: {
    width: '100%',
    aspectRatio: 16 / 9,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#111',
  },
  thumb: { width: '100%', height: '100%' },
  thumbBorder: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderWidth: 1,
    borderRadius: 12,
  },
  playBadge: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    marginLeft: -18,
    marginTop: -18,
    width: 36,
    height: 36,
    borderRadius: 999,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  durationBadge: {
    position: 'absolute',
    right: 6,
    bottom: 6,
    backgroundColor: 'rgba(0,0,0,0.82)',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
  },
  progressTrack: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 3,
    backgroundColor: 'rgba(255,255,255,0.28)',
  },
  progressFill: { height: '100%', backgroundColor: '#f04444' },
  removeBadge: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 28,
    height: 28,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  row: { flexDirection: 'row', gap: 10 },
  miniAvatar: {
    width: 22,
    height: 22,
    borderRadius: 999,
    overflow: 'hidden',
    backgroundColor: 'rgba(128,128,128,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  channelFoot: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingBottom: 12,
    paddingTop: 4,
  },
  playlistOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 10,
    paddingBottom: 6,
    paddingTop: 22,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
})

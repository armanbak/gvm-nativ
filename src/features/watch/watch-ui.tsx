import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react'
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native'
import { Image } from 'expo-image'
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated'
import { LinearGradient } from 'expo-linear-gradient'
import {
  BookmarkSimple,
  Check,
  Clock,
  EyeSlash,
  FolderSimple,
  List,
  MagnifyingGlass,
  PencilSimple,
  Plus,
  Trash,
  Users,
  X,
} from 'phosphor-react-native'
import type {
  FollowedChannel,
  WatchHistoryItem,
  YoutubeVideoSummary,
} from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { bodySize, rgba } from '@/theme/tokens'
import { AppText } from '@/components/ui/text'
import { IconButton } from '@/components/ui/button'
import { formatSeconds, relativeDate, watchProgress, durationLabel } from './helpers'
import { fetchSuggestions } from './watch-api'

/** Small text at an exact web pixel size (13px/11px/10px steps AppText lacks). */
function Tiny({
  size,
  weight = '400',
  color,
  muted,
  style,
  children,
  numberOfLines,
}: {
  size: number
  weight?: '400' | '600' | '700'
  color?: string
  muted?: boolean
  style?: StyleProp<ViewStyle>
  children: ReactNode
  numberOfLines?: number
}) {
  const { theme } = useApp()
  return (
    <AppText
      size="sm"
      weight={weight}
      color={color ?? (muted ? theme.colors.textMuted : undefined)}
      numberOfLines={numberOfLines}
      style={[{ fontSize: size, lineHeight: Math.round(size * 1.35) }, style as never]}
    >
      {children}
    </AppText>
  )
}

/** Pulsing surface block (web animate-pulse skeleton). */
export function Pulse({
  children,
  style,
}: {
  children?: ReactNode
  style?: StyleProp<ViewStyle>
}) {
  const { theme } = useApp()
  const opacity = useSharedValue(1)
  useEffect(() => {
    if (theme.motion === 'reduced') {
      opacity.value = 0.75
      return
    }
    opacity.value = withRepeat(
      withTiming(0.5, { duration: 1000, easing: Easing.inOut(Easing.ease) }),
      -1,
      true,
    )
    return () => {
      opacity.value = 1
    }
  }, [opacity, theme.motion])
  const animated = useAnimatedStyle(() => ({ opacity: opacity.value }))
  return <Animated.View style={[style, animated]}>{children}</Animated.View>
}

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
        <AppText size="xl" weight="700" style={{ letterSpacing: -0.3 }}>
          {title}
        </AppText>
        {description ? (
          <AppText size="sm" muted style={{ marginTop: 2, fontSize: 13, lineHeight: 18 }}>
            {description}
          </AppText>
        ) : null}
      </View>
      {action}
    </View>
  )
}

/** Accent text link with trailing icon (web "Manage →" / "View all"). */
export function TextLink({
  label,
  icon,
  iconBefore = false,
  onPress,
  muted = false,
}: {
  label: string
  icon?: ReactNode
  iconBefore?: boolean
  onPress: () => void
  muted?: boolean
}) {
  const { theme } = useApp()
  const text = (
    <AppText
      size="sm"
      weight="600"
      color={muted ? theme.colors.textMuted : theme.colors.accentStrong}
    >
      {label}
    </AppText>
  )
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        opacity: pressed ? 0.7 : 1,
        paddingVertical: 4,
      })}
    >
      {iconBefore ? (
        <>
          {icon}
          {text}
        </>
      ) : (
        <>
          {text}
          {icon}
        </>
      )}
    </Pressable>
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
        borderRadius: 16,
        backgroundColor: rgba(theme.colors.surface2, 0.6),
        paddingHorizontal: 24,
        paddingVertical: 56,
        alignItems: 'center',
      }}
    >
      <View
        style={{
          width: 56,
          height: 56,
          borderRadius: 16,
          backgroundColor: theme.colors.surface,
          alignItems: 'center',
          justifyContent: 'center',
          shadowColor: '#14161e',
          shadowOpacity: theme.mode === 'dark' ? 0.3 : 0.08,
          shadowRadius: 6,
          shadowOffset: { width: 0, height: 2 },
          elevation: 1,
        }}
      >
        {icon ?? <Clock size={26} weight="duotone" color={theme.colors.accentStrong} />}
      </View>
      <AppText size="lg" weight="700" center style={{ marginTop: 16 }}>
        {title}
      </AppText>
      {children ? (
        <View style={{ marginTop: 4, alignItems: 'center', maxWidth: 448 }}>{children}</View>
      ) : null}
    </View>
  )
}

export function Thumbnail({
  uri,
  duration,
  progress,
  onRemove,
  radius = 16,
  durationSize = 11,
}: {
  uri: string
  duration?: string | null
  progress?: number | null
  onRemove?: () => void
  radius?: number
  durationSize?: number
}) {
  const { theme } = useApp()
  return (
    <View style={[styles.thumbWrap, { borderRadius: radius, backgroundColor: theme.colors.surface2 }]}>
      <Image source={{ uri }} style={styles.thumb} contentFit="cover" transition={120} />
      {duration ? (
        <View style={[styles.durationBadge, { borderRadius: radius === 12 ? 4 : 6 }]}>
          <Text
            style={{
              fontSize: durationSize,
              lineHeight: durationSize + 3,
              fontWeight: '700',
              color: '#fff',
            }}
          >
            {duration}
          </Text>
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
          style={styles.removeBadge}
        >
          <Trash size={15} color="#fff" weight="bold" />
        </Pressable>
      ) : null}
    </View>
  )
}

export function VideoCard({
  video,
  onPlay,
  progress = null,
  onRemove,
  width,
  onOpenChannel,
}: {
  video: YoutubeVideoSummary
  onPlay: () => void
  progress?: number | null
  onRemove?: () => void
  width?: number
  onOpenChannel?: () => void
}) {
  const { theme } = useApp()
  const { width: viewportWidth } = useWindowDimensions()
  const showAvatar = viewportWidth >= 640
  const duration = durationLabel(video)
  return (
    <View style={{ width, minWidth: 0 }}>
      <View>
        <Pressable onPress={onPlay} accessibilityLabel={`Play ${video.title}`}>
          <Thumbnail uri={video.thumbnailUrl} duration={duration} progress={progress} />
        </Pressable>
        {/* Sibling overlay, not nested inside the play pressable: nested
            pressables rely on responder capture and break across platforms. */}
        {onRemove ? (
          <Pressable
            accessibilityLabel="Remove from history"
            hitSlop={6}
            onPress={onRemove}
            style={styles.removeBadge}
          >
            <Trash size={15} color="#fff" weight="bold" />
          </Pressable>
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
        {showAvatar ? (
          <Pressable
            onPress={onOpenChannel ?? onPlay}
            style={{
              width: 32,
              height: 32,
              borderRadius: 999,
              marginTop: 2,
              overflow: 'hidden',
              backgroundColor: theme.colors.surface2,
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
            accessibilityLabel={`Open ${video.channelTitle || 'channel'}`}
          >
            {video.channelAvatarUrl ? (
              <Image
                source={{ uri: video.channelAvatarUrl }}
                style={{ width: '100%', height: '100%' }}
              />
            ) : (
              <Users size={15} color={theme.colors.textMuted} />
            )}
          </Pressable>
        ) : null}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Pressable onPress={onPlay}>
            <AppText size="base" weight="600" leading={1.375} numberOfLines={2}>
              {video.title}
            </AppText>
          </Pressable>
          <Pressable onPress={onOpenChannel ?? onPlay}>
            <AppText size="sm" muted numberOfLines={1} style={{ marginTop: 2, fontSize: 13, lineHeight: 18 }}>
              {video.channelTitle || 'YouTube'}
            </AppText>
          </Pressable>
          <AppText size="sm" muted numberOfLines={1} style={{ fontSize: 13, lineHeight: 18 }}>
            {[video.viewCountText, relativeDate(video.publishedAt, video.publishedText)]
              .filter(Boolean)
              .join(' · ')}
          </AppText>
        </View>
      </View>
    </View>
  )
}

/** Search result row; `related` switches to the compact player-rail row. */
export function VideoRow({
  video,
  onPlay,
  onOpenChannel,
  related = false,
}: {
  video: YoutubeVideoSummary
  onPlay: () => void
  onOpenChannel?: () => void
  related?: boolean
}) {
  const { width } = useWindowDimensions()
  const wide = width >= 640

  if (related) {
    return (
      <Pressable onPress={onPlay} accessibilityLabel={`Play ${video.title}`} style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ width: 132, flexShrink: 0 }}>
          <Thumbnail uri={video.thumbnailUrl} duration={durationLabel(video)} radius={12} durationSize={10} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <AppText size="sm" weight="600" leading={1.375} numberOfLines={2}>
            {video.title}
          </AppText>
          <AppText size="xs" muted numberOfLines={1} style={{ marginTop: 4 }}>
            {video.channelTitle || 'YouTube'}
          </AppText>
          <AppText size="xs" muted numberOfLines={1}>
            {[video.viewCountText, relativeDate(video.publishedAt, video.publishedText)]
              .filter(Boolean)
              .join(' · ')}
          </AppText>
        </View>
      </Pressable>
    )
  }

  return (
    <View style={wide ? { flexDirection: 'row', gap: 12 } : { gap: 12 }}>
      <Pressable onPress={onPlay} style={wide ? { width: 300, flexShrink: 0 } : undefined} accessibilityLabel={`Play ${video.title}`}>
        <Thumbnail uri={video.thumbnailUrl} duration={durationLabel(video)} />
      </Pressable>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Pressable onPress={onPlay}>
          <AppText size="lg" weight="600" leading={1.375} numberOfLines={2}>
            {video.title}
          </AppText>
        </Pressable>
        <AppText size="sm" muted style={{ marginTop: 4, fontSize: 13, lineHeight: 18 }}>
          {[video.viewCountText, relativeDate(video.publishedAt, video.publishedText)]
            .filter(Boolean)
            .join(' · ')}
        </AppText>
        <Pressable
          onPress={onOpenChannel ?? onPlay}
          style={{ marginTop: 8, flexDirection: 'row', alignItems: 'center', gap: 8 }}
        >
          <View style={styles.miniAvatar}>
            {video.channelAvatarUrl ? (
              <Image source={{ uri: video.channelAvatarUrl }} style={{ width: '100%', height: '100%' }} />
            ) : (
              <Tiny size={10} weight="700" muted>
                {(video.channelTitle || 'Y').slice(0, 1).toUpperCase()}
              </Tiny>
            )}
          </View>
          <AppText size="sm" muted numberOfLines={1} style={{ fontSize: 13, lineHeight: 18 }}>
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
  error = false,
  compact = false,
  onPress,
}: {
  following: boolean
  busy?: boolean
  error?: boolean
  compact?: boolean
  onPress: () => void
}) {
  const { theme } = useApp()
  const label = busy ? 'Saving…' : error ? 'Try again' : following ? 'Following' : compact ? 'Follow' : 'Follow'
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!busy, selected: following }}
      disabled={busy}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: compact ? 4 : 6,
        minHeight: compact ? 32 : 36,
        paddingHorizontal: compact ? 12 : 14,
        borderRadius: 999,
        borderWidth: following && !error ? 1 : 0,
        borderColor: theme.colors.border,
        backgroundColor: following && !error ? theme.colors.surface2 : theme.colors.text,
        opacity: busy ? 0.45 : pressed ? 0.85 : 1,
      })}
    >
      {following && !error ? (
        <Check size={14} weight="bold" color={theme.colors.textMuted} />
      ) : (
        <Plus size={14} weight="bold" color={theme.colors.bg} />
      )}
      <AppText
        size={compact ? 'xs' : 'sm'}
        weight="700"
        color={following && !error ? theme.colors.textMuted : theme.colors.bg}
      >
        {label}
      </AppText>
    </Pressable>
  )
}

export function ChannelCard({
  channel,
  following,
  onOpen,
  onIgnore,
  busy,
  onToggleFollow,
  compact = false,
}: {
  channel: FollowedChannel | (Omit<FollowedChannel, 'id' | 'createdAt'> & { id?: string; createdAt?: string })
  following: boolean
  onOpen: () => void
  onIgnore?: () => void
  busy?: boolean
  onToggleFollow?: () => void
  compact?: boolean
}) {
  const { theme } = useApp()
  return (
    <View
      style={{
        borderWidth: 1,
        borderColor: theme.colors.border,
        borderRadius: 16,
        backgroundColor: theme.colors.surface,
        overflow: 'hidden',
        shadowColor: '#14161e',
        shadowOpacity: theme.mode === 'dark' ? 0.25 : 0.06,
        shadowRadius: 8,
        shadowOffset: { width: 0, height: 2 },
        elevation: 1,
      }}
    >
      <Pressable onPress={onOpen} accessibilityLabel={`Open ${channel.title}`}>
        <View style={{ height: compact ? 64 : 96, backgroundColor: theme.colors.surface2 }}>
          {channel.bannerUrl ? (
            <Image source={{ uri: channel.bannerUrl }} style={{ width: '100%', height: '100%' }} contentFit="cover" transition={120} />
          ) : (
            <LinearGradient
              colors={[theme.colors.accentSoft, theme.colors.surface2, theme.colors.dieSoft]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}
            >
              <Users size={28} weight="duotone" color={theme.colors.accentStrong} />
            </LinearGradient>
          )}
          <LinearGradient
            colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.25)']}
            style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 36 }}
          />
        </View>
        <View style={{ paddingHorizontal: 16, paddingBottom: 8, paddingTop: compact ? 6 : 8 }}>
          <View
            style={{
              width: 56,
              height: 56,
              borderRadius: 999,
              marginTop: -28,
              marginLeft: 0,
              borderWidth: 4,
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
          <AppText size="base" weight="700" numberOfLines={1} style={{ marginTop: 6 }}>
            {channel.title}
          </AppText>
          <AppText size="xs" muted numberOfLines={1} style={{ marginTop: 2 }}>
            {channel.handle || 'YouTube channel'}
          </AppText>
          {!compact && channel.description ? (
            <AppText size="sm" muted numberOfLines={2} leading={1.375} style={{ marginTop: 4, fontSize: 13 }}>
              {channel.description}
            </AppText>
          ) : null}
        </View>
      </Pressable>
      {onIgnore ? (
        <Pressable
          accessibilityLabel={`Not interested in ${channel.title}`}
          onPress={onIgnore}
          style={{
            position: 'absolute',
            top: 8,
            right: 8,
            width: 32,
            height: 32,
            borderRadius: 999,
            backgroundColor: 'rgba(0,0,0,0.45)',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <EyeSlash size={15} color="#fff" weight="bold" />
        </Pressable>
      ) : null}
      <View style={styles.channelFoot}>
        <AppText size="xs" muted numberOfLines={1} style={{ flex: 1 }}>
          {channel.subscriberText || 'Public YouTube channel'}
        </AppText>
        {onToggleFollow ? (
          <FollowButton following={following} busy={busy} compact={compact} onPress={onToggleFollow} />
        ) : null}
      </View>
    </View>
  )
}

/**
 * One playlist as a compact eastern row: stacked-sheet cover (the on-device
 * file when the playlist has one, else YouTube's remote cover), the user's
 * own name when set, channel/count meta, and quiet icon actions. Sibling
 * pressables only — nested pressables break responder capture on Android.
 */
export function PlaylistCard({
  playlist,
  onOpen,
  onSave,
  saved,
  onDelete,
  onEdit,
  groupName,
}: {
  playlist: {
    playlistId: string
    title: string
    thumbnailUrl?: string | null
    channelTitle?: string | null
    videoCountText?: string | null
    customTitle?: string | null
    localCoverUri?: string | null
  }
  onOpen: () => void
  onSave?: () => void
  saved?: boolean
  onDelete?: () => void
  onEdit?: () => void
  groupName?: string | null
}) {
  const { theme } = useApp()
  const { width: viewportWidth } = useWindowDimensions()
  const thumbWidth = viewportWidth >= 640 ? 156 : 124
  const coverUri = playlist.localCoverUri ?? playlist.thumbnailUrl ?? null
  const displayTitle = playlist.customTitle?.trim() || playlist.title
  const renamed = displayTitle !== playlist.title
  const meta = [playlist.channelTitle, playlist.videoCountText].filter(Boolean) as string[]
  return (
    <View
      style={{
        flexDirection: 'row',
        gap: 12,
        borderWidth: 1,
        borderColor: theme.colors.border,
        borderRadius: 16,
        backgroundColor: theme.colors.surface,
        padding: 10,
        shadowColor: '#14161e',
        shadowOpacity: theme.mode === 'dark' ? 0.25 : 0.06,
        shadowRadius: 8,
        shadowOffset: { width: 0, height: 2 },
        elevation: 1,
      }}
    >
      <Pressable
        onPress={onOpen}
        accessibilityRole="button"
        accessibilityLabel={`Open playlist ${displayTitle}`}
        style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1, flexShrink: 0, marginRight: 2 })}
      >
        <View style={{ width: thumbWidth, aspectRatio: 16 / 9 }}>
          {/* Two offset sheets behind the cover: the playlist-stack cue. */}
          <View
            style={{
              position: 'absolute',
              top: -4,
              right: -4,
              width: '100%',
              height: '100%',
              borderRadius: 12,
              borderWidth: 1,
              borderColor: theme.colors.border,
              backgroundColor: theme.colors.surface2,
            }}
          />
          <View
            style={{
              position: 'absolute',
              top: -2,
              right: -2,
              width: '100%',
              height: '100%',
              borderRadius: 12,
              borderWidth: 1,
              borderColor: theme.colors.border,
              backgroundColor: theme.colors.surface2,
            }}
          />
          <View
            style={{
              flex: 1,
              borderRadius: 12,
              overflow: 'hidden',
              borderWidth: 1,
              borderColor: theme.colors.border,
              backgroundColor: theme.colors.surface2,
            }}
          >
            {coverUri ? (
              <Image source={{ uri: coverUri }} style={styles.thumb} contentFit="cover" transition={120} />
            ) : (
              <LinearGradient
                colors={[theme.colors.accentSoft, theme.colors.surface2, theme.colors.warningSoft]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}
              >
                <List size={30} weight="duotone" color={theme.colors.accentStrong} />
              </LinearGradient>
            )}
            <View
              style={{
                position: 'absolute',
                left: 6,
                bottom: 6,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 3,
                borderRadius: 999,
                backgroundColor: 'rgba(0,0,0,0.62)',
                paddingHorizontal: 7,
                paddingVertical: 3,
              }}
            >
              <List size={11} color="#fff" weight="bold" />
              <Tiny size={11} weight="700" color="#fff">
                Playlist
              </Tiny>
            </View>
            {playlist.videoCountText ? (
              <View
                style={{
                  position: 'absolute',
                  right: 6,
                  bottom: 6,
                  borderRadius: 999,
                  backgroundColor: 'rgba(0,0,0,0.62)',
                  paddingHorizontal: 7,
                  paddingVertical: 3,
                }}
              >
                <Tiny size={11} weight="700" color="#fff">
                  {playlist.videoCountText}
                </Tiny>
              </View>
            ) : null}
          </View>
        </View>
      </Pressable>

      <View style={{ flex: 1, minWidth: 0, justifyContent: 'center' }}>
        <Pressable onPress={onOpen} accessibilityLabel={`Open playlist ${displayTitle}`}>
          <AppText size="base" weight="600" leading={1.3} numberOfLines={2}>
            {displayTitle}
          </AppText>
        </Pressable>
        {renamed ? (
          <AppText size="xs" muted numberOfLines={1} style={{ marginTop: 2 }}>
            {`YouTube title: ${playlist.title}`}
          </AppText>
        ) : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 4 }}>
          {meta.map((part, index) => (
            <View key={`${part}-${index}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              {index > 0 ? (
                <AppText size="xs" muted>
                  ·
                </AppText>
              ) : null}
              <AppText size="sm" muted numberOfLines={1} style={{ fontSize: 13, lineHeight: 18 }}>
                {part}
              </AppText>
            </View>
          ))}
          {groupName ? (
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 4,
                borderRadius: 999,
                backgroundColor: theme.colors.accentSoft,
                paddingHorizontal: 8,
                paddingVertical: 3,
              }}
            >
              <FolderSimple size={11} weight="bold" color={theme.colors.accentStrong} />
              <AppText size="xs" weight="600" color={theme.colors.accentStrong} numberOfLines={1}>
                {groupName}
              </AppText>
            </View>
          ) : null}
        </View>
      </View>

      <View style={{ gap: 6, alignItems: 'flex-end', justifyContent: 'center' }}>
        {onEdit ? (
          <IconButton
            size={34}
            accessibilityLabel={`Rename and cover for ${displayTitle}`}
            icon={<PencilSimple size={15} weight="bold" color={theme.colors.textMuted} />}
            onPress={onEdit}
          />
        ) : null}
        {onDelete ? (
          <IconButton
            size={34}
            accessibilityLabel={`Remove ${displayTitle}`}
            icon={<Trash size={15} color={theme.colors.textMuted} weight="bold" />}
            onPress={onDelete}
          />
        ) : null}
        {onSave ? (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: !!saved }}
            accessibilityLabel={saved ? `${displayTitle} is saved` : `Save ${displayTitle}`}
            disabled={saved}
            onPress={onSave}
            style={({ pressed }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              gap: 4,
              minHeight: 32,
              paddingHorizontal: 10,
              borderRadius: 999,
              backgroundColor: saved ? theme.colors.successSoft : theme.colors.text,
              opacity: pressed ? 0.85 : 1,
            })}
          >
            {saved ? (
              <>
                <Check size={13} weight="bold" color={theme.colors.successStrong} />
                <Tiny size={12} weight="700" color={theme.colors.successStrong}>
                  Saved
                </Tiny>
              </>
            ) : (
              <>
                <BookmarkSimple size={13} weight="bold" color={theme.colors.bg} />
                <Tiny size={12} weight="700" color={theme.colors.bg}>
                  Save
                </Tiny>
              </>
            )}
          </Pressable>
        ) : null}
      </View>
    </View>
  )
}

export function HorizontalScroll({ children }: { children: ReactNode }) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={{ flexGrow: 0 }}
      contentContainerStyle={{ gap: 8, paddingBottom: 8, paddingHorizontal: 4 }}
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
  const { width } = useWindowDimensions()
  const progress = watchProgress(item)
  const thumbWidth = width >= 640 ? 190 : Math.min(118, Math.round(width * 0.3))
  const resumeText =
    item.positionSeconds > 1 ? ` · Resume at ${formatSeconds(item.positionSeconds)}` : ''
  return (
    <View
      style={{
        flexDirection: 'row',
        gap: 12,
        padding: width >= 640 ? 12 : 10,
        borderWidth: 1,
        borderColor: theme.colors.border,
        borderRadius: 16,
        backgroundColor: theme.colors.surface,
        alignItems: 'center',
        shadowColor: '#14161e',
        shadowOpacity: theme.mode === 'dark' ? 0.25 : 0.05,
        shadowRadius: 6,
        shadowOffset: { width: 0, height: 1 },
        elevation: 1,
      }}
    >
      <Pressable onPress={onPlay} style={{ width: thumbWidth, flexShrink: 0 }}>
        <Thumbnail uri={item.thumbnailUrl} duration={item.durationText} progress={progress} radius={12} durationSize={10} />
      </Pressable>
      <Pressable onPress={onPlay} style={{ flex: 1, minWidth: 0, alignSelf: 'flex-start', paddingVertical: 4 }}>
        <AppText size="sm" weight="600" leading={1.375} numberOfLines={2}>
          {item.title}
        </AppText>
        <AppText size="sm" muted numberOfLines={1} style={{ marginTop: 4, fontSize: 13, lineHeight: 18 }}>
          {item.channelTitle || 'YouTube'}
        </AppText>
        <Text
          style={{
            marginTop: 2,
            fontSize: 13,
            lineHeight: 19,
            color: theme.colors.textMuted,
          }}
          numberOfLines={2}
        >
          {relativeDate(item.watchedAt)}
          {resumeText ? (
            <Text style={{ color: theme.colors.accentStrong, fontWeight: '600' }}>{resumeText}</Text>
          ) : null}
        </Text>
      </Pressable>
      <IconButton
        size={36}
        accessibilityLabel={`Remove ${item.title}`}
        icon={<Trash size={16} color={theme.colors.textMuted} weight="bold" />}
        onPress={onRemove}
      />
    </View>
  )
}

export function VideoGrid({ children }: { children: ReactNode }) {
  return <View style={{ gap: 28 }}>{children}</View>
}

/** Skeleton cards matching the web VideoSkeleton (pulse blocks). */
export function VideoSkeleton({ count = 3 }: { count?: number }) {
  const { theme } = useApp()
  return (
    <View style={{ gap: 16 }}>
      {Array.from({ length: count }, (_, index) => (
        <View key={index}>
          <Pulse
            style={{
              aspectRatio: 16 / 9,
              borderRadius: 16,
              backgroundColor: theme.colors.surface2,
            }}
          />
          <Pulse
            style={{
              marginTop: 12,
              height: 16,
              width: '80%',
              borderRadius: 999,
              backgroundColor: theme.colors.surface2,
            }}
          />
          <Pulse
            style={{
              marginTop: 8,
              height: 12,
              width: '50%',
              borderRadius: 999,
              backgroundColor: theme.colors.surface2,
            }}
          />
        </View>
      ))}
    </View>
  )
}

/**
 * YouTube-style search pill with debounced autocomplete (web WatchSearchBar).
 * Suggestions come from the worker; the dropdown floats over the nav row.
 */
export function WatchSearchBar({
  profileId,
  value,
  onChange,
  onSubmit,
  placeholder = 'Search YouTube in German…',
}: {
  profileId: string | null
  value: string
  onChange: (value: string) => void
  onSubmit: (value: string) => void
  placeholder?: string
}) {
  const { theme } = useApp()
  const [focused, setFocused] = useState(false)
  const [open, setOpen] = useState(false)
  const [suggestions, setSuggestions] = useState<string[]>([])
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null)

  useEffect(() => {
    const term = value.trim()
    let cancelled = false
    const timer = setTimeout(
      () => {
        if (!focused || term.length < 2 || !profileId) {
          if (!cancelled) setSuggestions([])
          return
        }
        void fetchSuggestions(profileId, term)
          .then((data) => {
            if (cancelled) return
            setSuggestions(data.suggestions.slice(0, 8))
            setOpen(true)
          })
          .catch(() => {
            if (!cancelled) setSuggestions([])
          })
      },
      term.length >= 2 && focused && profileId ? 220 : 0,
    )
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [focused, value, profileId])

  function submit(term = value): void {
    const next = term.trim()
    if (!next) {
      inputRef.current?.focus()
      return
    }
    onChange(next)
    onSubmit(next)
    setOpen(false)
    setFocused(false)
    setSuggestions([])
    inputRef.current?.blur()
  }

  function choose(suggestion: string): void {
    onChange(suggestion)
    submit(suggestion)
  }

  const showList = focused && open && value.trim().length >= 2 && suggestions.length > 0

  return (
    <View style={{ position: 'relative', zIndex: 40, elevation: 20 }}>
      <View
        style={{
          height: 44,
          flexDirection: 'row',
          alignItems: 'center',
          borderRadius: 999,
          borderWidth: 1,
          borderColor: focused ? theme.colors.accent : theme.colors.border,
          backgroundColor: focused ? theme.colors.surface : theme.colors.surface2,
          paddingLeft: 14,
          paddingRight: 6,
        }}
      >
        <MagnifyingGlass size={18} weight="bold" color={theme.colors.textMuted} />
        <TextInput
          ref={inputRef}
          value={value}
          onChangeText={(text) => {
            onChange(text)
            setSuggestions([])
            setOpen(true)
          }}
          onFocus={() => {
            setFocused(true)
            if (value.trim().length >= 2) setOpen(true)
          }}
          onBlur={() => {
            setFocused(false)
            setOpen(false)
          }}
          onSubmitEditing={() => submit()}
          placeholder={placeholder}
          placeholderTextColor={theme.colors.textMuted}
          returnKeyType="search"
          accessibilityLabel="Search YouTube"
          style={{
            flex: 1,
            minWidth: 0,
            height: '100%',
            paddingHorizontal: 10,
            fontSize: bodySize(theme),
            color: theme.colors.text,
          }}
        />
        {value ? (
          <Pressable
            accessibilityLabel="Clear search"
            hitSlop={6}
            onPress={() => {
              onChange('')
              setSuggestions([])
              inputRef.current?.focus()
            }}
            style={{
              width: 32,
              height: 32,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <X size={15} weight="bold" color={theme.colors.textMuted} />
          </Pressable>
        ) : null}
        <Pressable
          accessibilityRole="button"
          onPress={() => submit()}
          style={({ pressed }) => ({
            borderRadius: 999,
            backgroundColor: theme.colors.text,
            paddingHorizontal: 14,
            paddingVertical: 6,
            opacity: pressed ? 0.75 : 1,
          })}
        >
          <Text style={{ fontSize: 12, lineHeight: 16, fontWeight: '700', color: theme.colors.bg }}>
            Search
          </Text>
        </Pressable>
      </View>
      {showList ? (
        <View
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: 52,
            zIndex: 40,
            elevation: 24,
            borderRadius: 16,
            borderWidth: 1,
            borderColor: theme.colors.border,
            backgroundColor: theme.colors.surface,
            paddingVertical: 6,
            overflow: 'hidden',
            shadowColor: '#000',
            shadowOpacity: 0.18,
            shadowRadius: 24,
            shadowOffset: { width: 0, height: 12 },
          }}
        >
          <ScrollView style={{ maxHeight: 264 }} keyboardShouldPersistTaps="handled">
          {suggestions.map((suggestion) => (
            <Pressable
              key={suggestion}
              onPressIn={() => choose(suggestion)}
              style={({ pressed }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                paddingHorizontal: 14,
                paddingVertical: 10,
                backgroundColor: pressed ? theme.colors.surface2 : 'transparent',
              })}
            >
              <MagnifyingGlass size={16} weight="bold" color={theme.colors.textMuted} />
              <AppText size="sm" numberOfLines={1} style={{ flex: 1, color: rgba(theme.colors.text, 0.85) }}>
                {suggestion}
              </AppText>
            </Pressable>
          ))}
          </ScrollView>
        </View>
      ) : null}
    </View>
  )
}

export function cardStyle(extra?: StyleProp<ViewStyle>): StyleProp<ViewStyle> {
  return extra
}

const styles = StyleSheet.create({
  sectionHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 12,
  },
  thumbWrap: {
    width: '100%',
    aspectRatio: 16 / 9,
    overflow: 'hidden',
  },
  thumb: { width: '100%', height: '100%' },
  durationBadge: {
    position: 'absolute',
    right: 8,
    bottom: 8,
    backgroundColor: 'rgba(0,0,0,0.8)',
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  progressTrack: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 4,
    backgroundColor: 'rgba(255,255,255,0.25)',
  },
  progressFill: { height: '100%', backgroundColor: '#f04444' },
  removeBadge: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 32,
    height: 32,
    borderRadius: 999,
    backgroundColor: 'rgba(0,0,0,0.65)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  miniAvatar: {
    width: 24,
    height: 24,
    borderRadius: 999,
    overflow: 'hidden',
    backgroundColor: 'rgba(128,128,128,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  channelFoot: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingBottom: 16,
    paddingTop: 8,
  },
})

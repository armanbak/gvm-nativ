import { useRef, useState, type ComponentRef } from 'react'
import { Pressable, useWindowDimensions, View } from 'react-native'
import { Image } from 'expo-image'
import { LinearGradient } from 'expo-linear-gradient'
import { Compass, EyeSlash, Link as LinkIcon, Plus, Sparkle, Users, X } from 'phosphor-react-native'
import {
  STARTER_CHANNELS,
  YOUTUBE_CATEGORIES,
  type FollowedChannel,
  type YoutubeCategoryId,
  type YoutubeChannelSummary,
} from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { rgba } from '@/theme/tokens'
import { AppText } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/field'
import { resolveChannel } from './watch-api'
import { ChannelCard, Pulse, WatchEmpty } from './watch-ui'

export function WatchChannelsView({
  channels,
  loading,
  error = false,
  followedIds,
  ignoredIds,
  followingStarterBusy,
  showStarterSuggestions,
  onOpenChannel,
  onFollowChannel,
  onUnfollowChannel,
  onFollowStarter,
  onIgnoreChannel,
  onRestoreChannel,
  onHideStarterSuggestions,
  onScrollToNode,
}: {
  channels: FollowedChannel[]
  loading: boolean
  error?: boolean
  followedIds: Set<string>
  ignoredIds: Set<string>
  followingStarterBusy: boolean
  showStarterSuggestions: boolean
  onOpenChannel: (channelId: string) => void
  onFollowChannel: (channel: YoutubeChannelSummary) => Promise<void>
  onUnfollowChannel: (channelId: string) => void
  onFollowStarter: () => void
  onIgnoreChannel: (channelId: string) => void
  onRestoreChannel: (channelId: string) => void
  onHideStarterSuggestions: () => void
  onScrollToNode?: (node: ComponentRef<typeof View> | null) => void
}) {
  const { theme, profile } = useApp()
  const { width } = useWindowDimensions()
  const wide = width >= 640
  const [channelLink, setChannelLink] = useState('')
  const [status, setStatus] = useState<string | null>(null)
  const [resolved, setResolved] = useState<YoutubeChannelSummary | null>(null)
  const [descExpanded, setDescExpanded] = useState(false)
  const [category, setCategory] = useState<'all' | YoutubeCategoryId>('all')
  const [resolving, setResolving] = useState(false)
  const [following, setFollowing] = useState(false)
  const [followBusyId, setFollowBusyId] = useState<string | null>(null)
  const suggestedRef = useRef<ComponentRef<typeof View>>(null)

  const suggested = showStarterSuggestions
    ? STARTER_CHANNELS.filter(
        (channel) => !followedIds.has(channel.channelId) && !ignoredIds.has(channel.channelId),
      )
    : []
  const hidden = showStarterSuggestions
    ? STARTER_CHANNELS.filter((channel) => ignoredIds.has(channel.channelId))
    : []
  const filteredSuggested =
    category === 'all' ? suggested : suggested.filter((channel) => channel.category === category)

  function showSuggestions(): void {
    onScrollToNode?.(suggestedRef.current)
  }

  async function addChannel(): Promise<void> {
    const value = channelLink.trim()
    if (!value || resolving) return
    setStatus(null)
    setResolved(null)
    setDescExpanded(false)
    setResolving(true)
    try {
      const { channel } = await resolveChannel(profile?.id ?? '', value)
      if (followedIds.has(channel.channelId)) {
        setStatus(`${channel.title} is already in your channels.`)
        return
      }
      setResolved(channel)
    } catch {
      setStatus('That channel could not be found. Paste its YouTube URL or @handle.')
    } finally {
      setResolving(false)
    }
  }

  async function confirmFollow(): Promise<void> {
    if (!resolved || following) return
    setFollowing(true)
    setStatus(null)
    try {
      await onFollowChannel(resolved)
      setStatus(`${resolved.title} was added with its photo and latest uploads.`)
      setResolved(null)
      setChannelLink('')
    } catch {
      setStatus('That channel could not be added. Try again in a moment.')
    } finally {
      setFollowing(false)
    }
  }

  function followSuggested(channel: YoutubeChannelSummary): void {
    setFollowBusyId(channel.channelId)
    void Promise.resolve(onFollowChannel(channel)).finally(() => setFollowBusyId(null))
  }

  return (
    <View style={{ marginTop: 16, gap: 28 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12 }}>
        <View>
          <AppText size="xl" weight="700" style={{ letterSpacing: -0.3 }}>
            Your channels
          </AppText>
          <AppText size="sm" muted style={{ marginTop: 2 }}>
            {loading
              ? 'Loading your follows…'
              : `${channels.length} channel${channels.length === 1 ? '' : 's'} · anonymous, no Google sign-in`}
          </AppText>
        </View>
        {suggested.length > 0 ? (
          <Button
            title="Suggested channels"
            variant="outline"
            small
            icon={<Compass size={16} weight="bold" />}
            onPress={showSuggestions}
          />
        ) : null}
      </View>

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
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
          <View style={{ flex: 1, minWidth: 200 }}>
            <AppText size="lg" weight="700">
              Add a channel
            </AppText>
            <AppText size="sm" muted style={{ marginTop: 2 }}>
              Paste a channel URL or @handle. We fetch the avatar, banner and newest videos before
              you follow.
            </AppText>
          </View>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              borderRadius: 999,
              backgroundColor: theme.colors.accentSoft,
              paddingHorizontal: 10,
              paddingVertical: 4,
            }}
          >
            <Users size={14} weight="bold" color={theme.colors.accentStrong} />
            <AppText size="xs" weight="700" color={theme.colors.accentStrong}>
              Public YouTube
            </AppText>
          </View>
        </View>
        <View style={{ marginTop: 12, gap: 8, flexDirection: wide ? 'row' : 'column', alignItems: wide ? 'flex-start' : 'stretch' }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Input
              value={channelLink}
              onChangeText={setChannelLink}
              placeholder="https://youtube.com/@tagesschau or @KurzgesagtDE"
              autoCapitalize="none"
              autoCorrect={false}
              onSubmitEditing={() => void addChannel()}
              style={{ marginBottom: 0 }}
            />
          </View>
          <Button
            title={resolving ? 'Finding…' : 'Add channel'}
            variant="primary"
            icon={resolving ? undefined : <Plus size={17} weight="bold" />}
            disabled={resolving || !channelLink.trim()}
            style={!wide ? { alignSelf: 'stretch' } : undefined}
            onPress={() => void addChannel()}
          />
        </View>
        {status ? (
          <View style={{ marginTop: 8, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <LinkIcon size={15} weight="bold" color={theme.colors.textMuted} />
            <AppText size="sm" muted style={{ flex: 1 }}>
              {status}
            </AppText>
          </View>
        ) : null}

        {resolved ? (
          <View
            style={{
              marginTop: 16,
              borderRadius: 16,
              borderWidth: 1,
              borderColor: rgba(theme.colors.accent, 0.3),
              backgroundColor: theme.colors.surface,
              overflow: 'hidden',
              shadowColor: '#14161e',
              shadowOpacity: theme.mode === 'dark' ? 0.25 : 0.05,
              shadowRadius: 6,
              shadowOffset: { width: 0, height: 1 },
              elevation: 1,
            }}
          >
            <View style={{ height: 96, backgroundColor: theme.colors.surface2 }}>
              {resolved.bannerUrl ? (
                <Image source={{ uri: resolved.bannerUrl }} style={{ width: '100%', height: '100%' }} contentFit="cover" transition={120} />
              ) : (
                <LinearGradient
                  colors={[theme.colors.accentSoft, theme.colors.surface2, theme.colors.dieSoft]}
                  style={{ flex: 1 }}
                />
              )}
              <LinearGradient
                colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.45)']}
                style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}
              />
              <Pressable
                accessibilityLabel="Dismiss channel preview"
                onPress={() => setResolved(null)}
                style={{
                  position: 'absolute',
                  right: 8,
                  top: 8,
                  width: 32,
                  height: 32,
                  borderRadius: 999,
                  backgroundColor: 'rgba(0,0,0,0.5)',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <X size={15} weight="bold" color="#fff" />
              </Pressable>
            </View>
            <View
              style={{
                padding: 16,
                gap: 12,
                flexDirection: wide ? 'row' : 'column',
                alignItems: wide ? 'center' : 'stretch',
              }}
            >
              <View
                style={{
                  width: 64,
                  height: 64,
                  borderRadius: 999,
                  marginTop: wide ? -48 : -40,
                  overflow: 'hidden',
                  borderWidth: 4,
                  borderColor: theme.colors.surface,
                  backgroundColor: theme.colors.surface2,
                  shadowColor: '#14161e',
                  shadowOpacity: 0.12,
                  shadowRadius: 6,
                  shadowOffset: { width: 0, height: 2 },
                  elevation: 2,
                  alignSelf: wide ? 'auto' : 'flex-start',
                }}
              >
                {resolved.avatarUrl ? (
                  <Image source={{ uri: resolved.avatarUrl }} style={{ width: '100%', height: '100%' }} />
                ) : (
                  <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
                    <Users size={22} color={theme.colors.textMuted} />
                  </View>
                )}
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <AppText size="md" weight="700" numberOfLines={1}>
                  {resolved.title}
                </AppText>
                <AppText size="xs" muted numberOfLines={1}>
                  {[resolved.handle, resolved.subscriberText].filter(Boolean).join(' · ')}
                </AppText>
                {resolved.description ? (
                  <>
                    <AppText
                      size="xs"
                      muted
                      leading={1.625}
                      numberOfLines={descExpanded ? undefined : 2}
                      style={{ marginTop: 4 }}
                    >
                      {resolved.description}
                    </AppText>
                    {resolved.description.length > 160 ? (
                      <Pressable onPress={() => setDescExpanded((value) => !value)} style={{ marginTop: 2, alignSelf: 'flex-start' }}>
                        <AppText size="xs" weight="600" color={theme.colors.accentStrong}>
                          {descExpanded ? 'Show less' : 'Show more'}
                        </AppText>
                      </Pressable>
                    ) : null}
                  </>
                ) : null}
              </View>
              <Button
                title={following ? 'Adding…' : 'Follow channel'}
                variant="primary"
                icon={<Plus size={17} weight="bold" />}
                disabled={following}
                onPress={() => void confirmFollow()}
              />
            </View>
          </View>
        ) : null}
      </View>

      {!loading && suggested.length > 0 ? (
        <View ref={suggestedRef} style={{ gap: 12 }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', gap: 8 }}>
            <View style={{ flex: 1, minWidth: 200 }}>
              <AppText size="lg" weight="700" style={{ letterSpacing: -0.3 }}>
                Suggested for you
              </AppText>
              <AppText size="sm" muted style={{ marginTop: 2 }}>
                The best German news, science, history and learning channels — with real photos.
              </AppText>
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
              <Pressable
                accessibilityRole="button"
                onPress={onHideStarterSuggestions}
                style={({ pressed }) => ({
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 6,
                  minHeight: 36,
                  paddingHorizontal: 10,
                  opacity: pressed ? 0.7 : 1,
                })}
              >
                <X size={15} weight="bold" color={theme.colors.textMuted} />
                <AppText size="sm" muted>
                  Remove suggestions
                </AppText>
              </Pressable>
              <Button
                title={
                  followingStarterBusy ? 'Adding channels…' : `Follow all ${suggested.length}`
                }
                variant="outline"
                small
                icon={<Sparkle size={16} weight="bold" />}
                disabled={followingStarterBusy}
                onPress={onFollowStarter}
              />
            </View>
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {[{ value: 'all' as const, label: 'All' }, ...YOUTUBE_CATEGORIES.map((item) => ({ value: item.id, label: item.label }))].map((item) => {
              const active = category === item.value
              return (
                <Pressable
                  key={item.value}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => setCategory(item.value as 'all' | YoutubeCategoryId)}
                  style={({ pressed }) => ({
                    borderRadius: 999,
                    borderWidth: 1,
                    borderColor: active ? theme.colors.accent : theme.colors.border,
                    backgroundColor: active ? theme.colors.accentSoft : theme.colors.surface,
                    paddingHorizontal: 12,
                    paddingVertical: 6,
                    opacity: pressed ? 0.85 : 1,
                  })}
                >
                  <AppText
                    size="xs"
                    weight="600"
                    color={active ? theme.colors.accentStrong : theme.colors.textMuted}
                  >
                    {item.label}
                  </AppText>
                </Pressable>
              )
            })}
          </View>
          {filteredSuggested.length > 0 ? (
            <View style={{ gap: 16 }}>
              {filteredSuggested.map((channel) => (
                <ChannelCard
                  key={channel.channelId}
                  channel={channel}
                  following={false}
                  compact
                  busy={followBusyId === channel.channelId}
                  onOpen={() => onOpenChannel(channel.channelId)}
                  onIgnore={() => onIgnoreChannel(channel.channelId)}
                  onToggleFollow={() => followSuggested(channel)}
                />
              ))}
            </View>
          ) : (
            <View
              style={{
                borderRadius: 16,
                borderWidth: 1,
                borderStyle: 'dashed',
                borderColor: theme.colors.border,
                backgroundColor: rgba(theme.colors.surface2, 0.6),
                padding: 16,
              }}
            >
              <AppText size="sm" muted>
                You already follow every suggested channel in this topic.
              </AppText>
            </View>
          )}
        </View>
      ) : null}

      {hidden.length > 0 ? (
        <View style={{ gap: 12 }}>
          <View>
            <AppText size="lg" weight="700" style={{ letterSpacing: -0.3 }}>
              Hidden recommendations
            </AppText>
            <AppText size="sm" muted style={{ marginTop: 2 }}>
              These channels no longer appear in suggestions or related videos.
            </AppText>
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {hidden.map((channel) => (
              <Pressable
                key={channel.channelId}
                accessibilityRole="button"
                onPress={() => onRestoreChannel(channel.channelId)}
                style={({ pressed }) => ({
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 6,
                  borderRadius: 999,
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                  backgroundColor: theme.colors.surface,
                  paddingHorizontal: 12,
                  paddingVertical: 6,
                  opacity: pressed ? 0.85 : 1,
                })}
              >
                <EyeSlash size={13} weight="bold" color={theme.colors.textMuted} />
                <AppText size="xs" weight="600" muted>
                  {channel.title}
                </AppText>
                <AppText size="xs" weight="600" color={theme.colors.accentStrong}>
                  Restore
                </AppText>
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}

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
            Your followed channels could not be loaded.
          </AppText>
          <AppText size="sm" muted style={{ marginTop: 2 }}>
            Check the connection and reload this page.
          </AppText>
        </View>
      ) : null}

      {loading ? (
        <View style={{ gap: 16 }}>
          {Array.from({ length: 3 }, (_, index) => (
            <Pulse
              key={index}
              style={{
                height: 256,
                borderRadius: 16,
                borderWidth: 1,
                borderColor: theme.colors.border,
                backgroundColor: theme.colors.surface2,
              }}
            />
          ))}
        </View>
      ) : null}

      {!loading && !error && channels.length === 0 ? (
        <WatchEmpty
          icon={<Users size={28} weight="duotone" color={theme.colors.accentStrong} />}
          title="No channels followed yet"
        >
          <AppText size="sm" muted center>
            Follow public German channels from the suggestions below or search. Their uploads will
            land in your home feed, and you can unfollow at any time.
          </AppText>
          {suggested.length > 0 ? (
            <View style={{ marginTop: 16 }}>
              <Button
                title="See suggested channels"
                variant="primary"
                icon={<Compass size={18} weight="bold" />}
                onPress={showSuggestions}
              />
            </View>
          ) : null}
        </WatchEmpty>
      ) : null}

      {!loading && channels.length > 0 ? (
        <View>
          <View style={{ marginBottom: 12 }}>
            <AppText size="lg" weight="700" style={{ letterSpacing: -0.3 }}>
              Following
            </AppText>
            <AppText size="sm" muted style={{ marginTop: 2 }}>
              Open a channel or unfollow it here.
            </AppText>
          </View>
          <View style={{ gap: 16 }}>
            {channels.map((channel) => (
              <ChannelCard
                key={channel.channelId}
                channel={channel}
                following={followedIds.has(channel.channelId)}
                onOpen={() => onOpenChannel(channel.channelId)}
                onToggleFollow={() => onUnfollowChannel(channel.channelId)}
              />
            ))}
          </View>
        </View>
      ) : null}
    </View>
  )
}

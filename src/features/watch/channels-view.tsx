import { useState } from 'react'
import { Image, View } from 'react-native'
import { EyeSlash, Plus, Sparkle, Users } from 'phosphor-react-native'
import {
  STARTER_CHANNELS,
  YOUTUBE_CATEGORIES,
  type FollowedChannel,
  type YoutubeCategoryId,
  type YoutubeChannelSummary,
} from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { AppText } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Input, SegmentedControl } from '@/components/ui/field'
import { Section } from '@/components/ui/layout'
import { resolveChannel } from './watch-api'
import { ChannelCard, FollowButton, SectionHeader, WatchEmpty } from './watch-ui'

export function WatchChannelsView({
  channels,
  loading,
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
}: {
  channels: FollowedChannel[]
  loading: boolean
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
}) {
  const { theme, profile } = useApp()
  const [channelLink, setChannelLink] = useState('')
  const [status, setStatus] = useState<string | null>(null)
  const [resolved, setResolved] = useState<YoutubeChannelSummary | null>(null)
  const [category, setCategory] = useState<'all' | YoutubeCategoryId>('all')
  const [busy, setBusy] = useState(false)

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

  async function addChannel(): Promise<void> {
    const value = channelLink.trim()
    if (!value || busy) return
    setStatus(null)
    setResolved(null)
    setBusy(true)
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
      setBusy(false)
    }
  }

  async function confirmFollow(): Promise<void> {
    if (!resolved) return
    setBusy(true)
    setStatus(null)
    try {
      await onFollowChannel(resolved)
      setStatus(`${resolved.title} was added with its photo and latest uploads.`)
      setResolved(null)
      setChannelLink('')
    } catch {
      setStatus('That channel could not be added. Try again in a moment.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <View style={{ gap: 20 }}>
      <View>
        <SectionHeader
          title="Your channels"
          description={
            loading
              ? 'Loading your follows…'
              : `${channels.length} channel${channels.length === 1 ? '' : 's'} · anonymous, no Google sign-in`
          }
        />
      </View>

      <Section title="Add a channel">
        <AppText size="sm" muted style={{ marginBottom: 10 }}>
          Paste a channel URL or @handle. We fetch the avatar, banner and newest videos before you
          follow.
        </AppText>
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
          <View style={{ flex: 1 }}>
            <Input
              value={channelLink}
              onChangeText={setChannelLink}
              placeholder="https://youtube.com/@tagesschau or @KurzgesagtDE"
              autoCapitalize="none"
              autoCorrect={false}
              onSubmitEditing={() => void addChannel()}
            />
          </View>
          <Button
            title={busy ? 'Finding…' : 'Add'}
            variant="primary"
            icon={<Plus size={16} weight="bold" />}
            disabled={!channelLink.trim() || busy}
            onPress={() => void addChannel()}
          />
        </View>
        {status ? (
          <AppText size="sm" muted style={{ marginTop: 2 }}>
            {status}
          </AppText>
        ) : null}

        {resolved ? (
          <View
            style={{
              marginTop: 12,
              borderRadius: 18,
              borderWidth: 1,
              borderColor: theme.colors.accent,
              overflow: 'hidden',
            }}
          >
            <View style={{ height: 92, backgroundColor: theme.colors.surface2 }}>
              {resolved.bannerUrl ? (
                <Image source={{ uri: resolved.bannerUrl }} style={{ width: '100%', height: '100%' }} />
              ) : null}
            </View>
            <View style={{ padding: 14, marginTop: -30, flexDirection: 'row', alignItems: 'flex-end', gap: 12 }}>
              <View
                style={{
                  width: 58,
                  height: 58,
                  borderRadius: 999,
                  overflow: 'hidden',
                  borderWidth: 3,
                  borderColor: theme.colors.surface,
                  backgroundColor: theme.colors.surface2,
                }}
              >
                {resolved.avatarUrl ? (
                  <Image source={{ uri: resolved.avatarUrl }} style={{ width: '100%', height: '100%' }} />
                ) : (
                  <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
                    <Users size={20} color={theme.colors.textMuted} />
                  </View>
                )}
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <AppText size="base" weight="700" numberOfLines={1}>
                  {resolved.title}
                </AppText>
                <AppText size="xs" muted numberOfLines={1}>
                  {[resolved.handle, resolved.subscriberText].filter(Boolean).join(' · ')}
                </AppText>
              </View>
              <FollowButton following={false} busy={busy} onPress={() => void confirmFollow()} />
            </View>
            {resolved.description ? (
              <AppText size="sm" muted numberOfLines={2} style={{ paddingHorizontal: 14, paddingBottom: 12 }}>
                {resolved.description}
              </AppText>
            ) : null}
          </View>
        ) : null}
      </Section>

      {channels.length > 0 ? (
        <Section title={`Following (${channels.length})`}>
          <View style={{ gap: 14 }}>
            {channels.map((channel) => (
              <ChannelCard
                key={channel.channelId}
                channel={channel}
                following
                onOpen={() => onOpenChannel(channel.channelId)}
                onToggleFollow={() => onUnfollowChannel(channel.channelId)}
              />
            ))}
          </View>
        </Section>
      ) : !loading ? (
        <WatchEmpty icon={<Users size={26} weight="duotone" />} title="No channels yet">
          <AppText size="sm" muted center>
            Add a channel above, or start with a curated suggestion below.
          </AppText>
        </WatchEmpty>
      ) : null}

      {showStarterSuggestions ? (
        <View>
          <SectionHeader
            title="Suggested channels"
            description="Curated German channels across news, science, history, knowledge and learning."
            action={
              <Button
                title="Hide"
                small
                variant="ghost"
                icon={<EyeSlash size={14} weight="bold" />}
                onPress={onHideStarterSuggestions}
              />
            }
          />
          <SegmentedControl
            options={[
              { value: 'all', label: 'All' },
              ...YOUTUBE_CATEGORIES.map((item) => ({ value: item.id, label: item.label })),
            ]}
            value={category}
            onChange={(value) => setCategory(value as 'all' | YoutubeCategoryId)}
          />
          <View style={{ marginTop: 10 }}>
            <Button
              title={followingStarterBusy ? 'Adding channels…' : 'Follow the starter pack'}
              variant="soft"
              small
              icon={<Sparkle size={14} weight="bold" />}
              disabled={followingStarterBusy}
              onPress={onFollowStarter}
            />
          </View>
          <View style={{ gap: 14, marginTop: 14 }}>
            {filteredSuggested.map((channel) => (
              <ChannelCard
                key={channel.channelId}
                channel={channel}
                following={false}
                onOpen={() => onOpenChannel(channel.channelId)}
                onIgnore={() => onIgnoreChannel(channel.channelId)}
              />
            ))}
          </View>
          {filteredSuggested.length === 0 ? (
            <AppText size="sm" muted style={{ marginTop: 10 }}>
              You already follow every suggestion in this category.
            </AppText>
          ) : null}

          {hidden.length > 0 ? (
            <View style={{ marginTop: 18 }}>
              <AppText size="xs" weight="700" muted style={{ letterSpacing: 0.7, textTransform: 'uppercase' }}>
                Hidden recommendations
              </AppText>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
                {hidden.map((channel) => (
                  <Button
                    key={channel.channelId}
                    title={`Restore ${channel.title}`}
                    small
                    variant="outline"
                    onPress={() => onRestoreChannel(channel.channelId)}
                  />
                ))}
              </View>
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  )
}

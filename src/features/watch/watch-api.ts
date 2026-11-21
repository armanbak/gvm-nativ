import type {
  FollowChannelRequest,
  FollowedChannel,
  WatchHistoryItem,
  WatchHistoryRequest,
  YoutubeChannelPage,
  YoutubeChannelSummary,
  YoutubeHome,
  YoutubeSearchFilters,
  YoutubeSearchPage,
  YoutubeSearchType,
  YoutubeSuggestions,
  YoutubeVideoSummary,
} from '@wortschatz/shared'
import { del, getJson, postJson } from '@/lib/api'

/** Worker proxies for the public YouTube layer; no Google account or key on the device. */

export function fetchHome(profileId: string, channelIds: string[]): Promise<YoutubeHome> {
  const query = channelIds.length > 0 ? `?channels=${encodeURIComponent(channelIds.join(','))}` : ''
  return getJson<YoutubeHome>(profileId, `/youtube/home${query}`)
}

export function searchYoutube(
  profileId: string,
  input: {
    q: string
    type: YoutubeSearchType
    sort?: YoutubeSearchFilters['sort']
    uploaded?: YoutubeSearchFilters['uploaded']
    duration?: YoutubeSearchFilters['duration']
    cursor?: string | null
  },
): Promise<YoutubeSearchPage> {
  const params = new URLSearchParams({ q: input.q, type: input.type })
  if (input.sort && input.sort !== 'relevance') params.set('sort', input.sort)
  if (input.uploaded && input.uploaded !== 'any') params.set('uploaded', input.uploaded)
  if (input.duration && input.duration !== 'any') params.set('duration', input.duration)
  if (input.cursor) params.set('cursor', input.cursor)
  return getJson<YoutubeSearchPage>(profileId, `/youtube/search?${params.toString()}`)
}

export function fetchSuggestions(profileId: string, query: string): Promise<YoutubeSuggestions> {
  return getJson<YoutubeSuggestions>(
    profileId,
    `/youtube/suggest?q=${encodeURIComponent(query)}`,
  )
}

export function listChannels(profileId: string): Promise<{ channels: FollowedChannel[] }> {
  return getJson(profileId, '/youtube/channels')
}

export function resolveChannel(
  profileId: string,
  query: string,
): Promise<{ channel: YoutubeChannelSummary }> {
  return getJson(profileId, `/youtube/resolve-channel?q=${encodeURIComponent(query)}`)
}

export function followChannelRequest(
  profileId: string,
  input: FollowChannelRequest,
): Promise<{ channel: FollowedChannel }> {
  return postJson(profileId, '/youtube/channels', input)
}

export function followStarterPack(
  profileId: string,
): Promise<{ channels: FollowedChannel[]; added: number }> {
  return postJson(profileId, '/youtube/channels/follow-starter', {})
}

export function unfollowChannelRequest(
  profileId: string,
  channelId: string,
): Promise<{ ok: boolean }> {
  return del(profileId, `/youtube/channels/${encodeURIComponent(channelId)}`)
}

export function fetchChannelPage(
  profileId: string,
  channelId: string,
  tab: 'videos' | 'playlists',
  cursor?: string | null,
): Promise<YoutubeChannelPage & { followed: boolean }> {
  const params = new URLSearchParams({ tab })
  if (cursor) params.set('cursor', cursor)
  return getJson(
    profileId,
    `/youtube/channel/${encodeURIComponent(channelId)}?${params.toString()}`,
  )
}

export function fetchRelated(
  profileId: string,
  videoId: string,
): Promise<{ videos: YoutubeVideoSummary[] }> {
  return getJson(profileId, `/youtube/related/${encodeURIComponent(videoId)}`)
}

export function fetchWatchHistory(profileId: string): Promise<{ items: WatchHistoryItem[] }> {
  return getJson(profileId, '/youtube/history')
}

export function saveWatchProgressRequest(
  profileId: string,
  input: WatchHistoryRequest,
): Promise<{ item: WatchHistoryItem }> {
  return postJson(profileId, '/youtube/history', input)
}

export function deleteHistoryRequest(
  profileId: string,
  videoId: string,
): Promise<{ ok: boolean }> {
  return del(profileId, `/youtube/history/${encodeURIComponent(videoId)}`)
}

export function clearHistoryRequest(profileId: string): Promise<{ ok: boolean }> {
  return del(profileId, '/youtube/history')
}

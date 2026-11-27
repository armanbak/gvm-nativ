import { requireOptionalNativeModule, type NativeModule } from 'expo'
import type { VideoMuxerRequest, VideoMuxerResult } from './VideoMuxer.types'

interface VideoMuxerNativeModule extends NativeModule<Record<string, never>> {
  muxAsync(request: VideoMuxerRequest): Promise<VideoMuxerResult>
}

/**
 * The muxer is an Android-only local module. Keeping it optional lets Expo Go
 * and the web build keep working, where only single-file downloads are offered.
 */
const nativeModule =
  requireOptionalNativeModule<VideoMuxerNativeModule>('VideoMuxer') ?? null

export const videoMuxerAvailable = nativeModule !== null

export function muxVideoAudio(
  request: VideoMuxerRequest,
): Promise<VideoMuxerResult> {
  if (!nativeModule) {
    return Promise.reject(
      new Error(
        'Merging higher-quality downloads needs the installed Android app. Expo Go can only save the single-file 360p version.',
      ),
    )
  }
  return nativeModule.muxAsync(request)
}

export default nativeModule

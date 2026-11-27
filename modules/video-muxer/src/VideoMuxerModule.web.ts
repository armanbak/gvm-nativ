import { registerWebModule, NativeModule } from 'expo'
import type { VideoMuxerRequest, VideoMuxerResult } from './VideoMuxer.types'

// VideoMuxerModule is not available on the web platform.
class VideoMuxerModule extends NativeModule<Record<string, never>> {}

/** Web builds can only save single-file qualities. */
export const videoMuxerAvailable = false

export function muxVideoAudio(
  _request: VideoMuxerRequest,
): Promise<VideoMuxerResult> {
  return Promise.reject(
    new Error('Merging video and audio is only available in the Android app.'),
  )
}

export default registerWebModule(VideoMuxerModule, 'VideoMuxerModule')

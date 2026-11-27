export type VideoMuxerContainer = 'mp4' | 'webm'

export interface VideoMuxerRequest {
  /** Local file URI returned by expo-file-system. */
  videoUri: string
  audioUri: string
  outputUri: string
  container: VideoMuxerContainer
}

export interface VideoMuxerResult {
  outputUri: string
  fileSize: number
  durationMs: number
  container: VideoMuxerContainer
}

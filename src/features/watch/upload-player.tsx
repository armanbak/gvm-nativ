import { useEffect } from 'react'
import { StyleSheet, View } from 'react-native'
import { useVideoPlayer, VideoView } from 'expo-video'

interface UploadPlayerProps {
  uri: string
  paused?: boolean
  playbackRate?: number
  seekSignal: { time: number; nonce: number } | null
  onTime?: (time: number) => void
  onPlayingChange?: (playing: boolean) => void
  onDurationChange?: (duration: number) => void
  onEnded?: () => void
}

/** Local video playback with the same signals as the YouTube wrapper. */
export function UploadPlayer({
  uri,
  paused = false,
  playbackRate = 1,
  seekSignal,
  onTime,
  onPlayingChange,
  onDurationChange,
  onEnded,
}: UploadPlayerProps) {
  const player = useVideoPlayer(uri, (instance) => {
    instance.timeUpdateEventInterval = 0.25
    instance.play()
  })

  useEffect(() => {
    const timeSub = player.addListener('timeUpdate', (event) => {
      onTime?.(event.currentTime)
      if (player.duration > 0) onDurationChange?.(player.duration)
    })
    const playingSub = player.addListener('playingChange', (event) => {
      onPlayingChange?.(event.isPlaying)
    })
    const endSub = player.addListener('playToEnd', () => onEnded?.())
    return () => {
      timeSub.remove()
      playingSub.remove()
      endSub.remove()
    }
  }, [player, onTime, onPlayingChange, onDurationChange, onEnded])

  useEffect(() => {
    // expo-video players are mutable native handles.
    // eslint-disable-next-line react-hooks/immutability
    player.playbackRate = playbackRate
  }, [player, playbackRate])

  useEffect(() => {
    if (paused) player.pause()
    else player.play()
  }, [player, paused])

  useEffect(() => {
    if (!seekSignal) return
    // eslint-disable-next-line react-hooks/immutability
    player.currentTime = seekSignal.time
  }, [player, seekSignal])

  return (
    <View style={styles.stage}>
      <VideoView
        player={player}
        style={styles.video}
        contentFit="contain"
        nativeControls
        allowsPictureInPicture={false}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  stage: { width: '100%', aspectRatio: 16 / 9, backgroundColor: '#000', overflow: 'hidden' },
  video: { flex: 1 },
})

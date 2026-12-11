import { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, StyleSheet, Pressable, View } from 'react-native'
import { useVideoPlayer, VideoView } from 'expo-video'
import { WarningCircle } from 'phosphor-react-native'
import { AppText } from '@/components/ui/text'
import { Button } from '@/components/ui/button'

/** The app owns fullscreen so its subtitle overlay never disappears. */
const NO_NATIVE_FULLSCREEN = { enable: false } as const

interface UploadPlayerProps {
  uri: string
  paused?: boolean
  /** Start playing as soon as the native player is ready. */
  autoPlay?: boolean
  startSeconds?: number
  playbackRate?: number
  seekSignal: { time: number; nonce: number } | null
  toggleSignal?: { nonce: number } | null
  /** Fill a parent stage instead of keeping the inline 16:9 shape. */
  fill?: boolean
  /** Fullscreen uses the app's own controls so subtitles stay on top. */
  nativeControls?: boolean
  onTime?: (time: number) => void
  onPlayingChange?: (playing: boolean) => void
  onDurationChange?: (duration: number) => void
  onEnded?: () => void
  /** A tap on the picture; the app owns the controls overlay. */
  onTap?: () => void
  /** Reports a load/play failure so the chrome can stand down its play button. */
  onPlaybackError?: (message: string | null) => void
}

/** Local video playback with the same signals as the YouTube wrapper. */
export function UploadPlayer({
  uri,
  paused = false,
  autoPlay = true,
  startSeconds = 0,
  playbackRate = 1,
  seekSignal,
  toggleSignal,
  fill = false,
  nativeControls = true,
  onTime,
  onPlayingChange,
  onDurationChange,
  onEnded,
  onTap,
  onPlaybackError,
}: UploadPlayerProps) {
  const player = useVideoPlayer(uri, (instance) => {
    instance.timeUpdateEventInterval = 0.1
    // Downloaded files keep playing (audio) when the app is minimized or the
    // screen locks; the now-playing notification carries the controls.
    instance.staysActiveInBackground = true
    instance.showNowPlayingNotification = true
    if (startSeconds > 0) instance.currentTime = startSeconds
    if (autoPlay) instance.play()
  })
  /** Resuming after a bubble should not undo a pause the reader chose. */
  const resumeAfterPause = useRef(false)
  // A newly mounted player must not replay commands meant for the old one.
  const lastSeek = useRef(seekSignal?.nonce ?? 0)
  const lastToggle = useRef(toggleSignal?.nonce ?? 0)
  /** A resume position can only be applied once the native item exists. */
  const startApplied = useRef(false)
  const pausedRef = useRef(paused)
  const [ready, setReady] = useState(player.status === 'readyToPlay')
  const [failure, setFailure] = useState<string | null>(null)

  // Parents pass inline callbacks (new identity every render); keep the
  // latest in refs so the native listeners subscribe once per player instead
  // of being torn down and re-added on every parent re-render.
  const callbacksRef = useRef({ onTime, onDurationChange, onPlayingChange, onEnded, onPlaybackError })
  useEffect(() => {
    callbacksRef.current = { onTime, onDurationChange, onPlayingChange, onEnded, onPlaybackError }
  }, [onTime, onDurationChange, onPlayingChange, onEnded, onPlaybackError])
  const startSecondsRef = useRef(startSeconds)
  const autoPlayRef = useRef(autoPlay)
  useEffect(() => {
    startSecondsRef.current = startSeconds
    autoPlayRef.current = autoPlay
  }, [startSeconds, autoPlay])

  useEffect(() => {
    const timeSub = player.addListener('timeUpdate', (event) => {
      callbacksRef.current.onTime?.(event.currentTime)
      if (player.duration > 0) callbacksRef.current.onDurationChange?.(player.duration)
    })
    const playingSub = player.addListener('playingChange', (event) => {
      callbacksRef.current.onPlayingChange?.(event.isPlaying)
    })
    const endSub = player.addListener('playToEnd', () => callbacksRef.current.onEnded?.())
    const statusSub = player.addListener('statusChange', (event) => {
      const message =
        event.status === 'error'
          ? event.error?.message || 'This video file could not be played.'
          : null
      setReady(event.status === 'readyToPlay')
      setFailure(message)
      callbacksRef.current.onPlaybackError?.(message)
      // `currentTime` set before the native item exists is ignored, which used
      // to restart every offline copy at 0:00 instead of its saved position.
      if (event.status === 'readyToPlay' && !startApplied.current) {
        startApplied.current = true
        if (startSecondsRef.current > 0) player.currentTime = startSecondsRef.current
        if (autoPlayRef.current && !pausedRef.current) player.play()
      }
    })
    return () => {
      timeSub.remove()
      playingSub.remove()
      endSub.remove()
      statusSub.remove()
    }
  }, [player])

  function retryPlayback(): void {
    setFailure(null)
    setReady(false)
    onPlaybackError?.(null)
    void player
      .replaceAsync(uri)
      .then(() => {
        if (!paused) player.play()
      })
      .catch((error: unknown) => {
        const message =
          error instanceof Error ? error.message : 'This video file could not be played.'
        setFailure(message)
        onPlaybackError?.(message)
      })
  }

  useEffect(() => {
    // expo-video players are mutable native handles.
    // eslint-disable-next-line react-hooks/immutability
    player.playbackRate = playbackRate
  }, [player, playbackRate])

  useEffect(() => {
    pausedRef.current = paused
    if (paused) {
      // Autoplay may not have flipped `playing` yet when a bubble opens right
      // after mount; the intent to play still has to survive the pause.
      resumeAfterPause.current =
        player.playing || (player.status !== 'readyToPlay' && autoPlay)
      player.pause()
    } else if (resumeAfterPause.current) {
      resumeAfterPause.current = false
      player.play()
    }
  }, [player, paused, autoPlay])

  useEffect(() => {
    if (!toggleSignal || toggleSignal.nonce === lastToggle.current) return
    lastToggle.current = toggleSignal.nonce
    if (player.playing) player.pause()
    else player.play()
  }, [player, toggleSignal])

  /* eslint-disable react-hooks/immutability -- expo-video players are mutable native handles */
  useEffect(() => {
    if (!seekSignal || seekSignal.nonce === lastSeek.current) return
    lastSeek.current = seekSignal.nonce
    // Seeking a paused native player can flap it back into playback on
    // Android; a seek must never undo a pause (web keeps the play state).
    const wasPlaying = player.playing
    player.currentTime = seekSignal.time
    if (!wasPlaying && player.status === 'readyToPlay') player.pause()
  }, [player, seekSignal])
  /* eslint-enable react-hooks/immutability */

  return (
    <View style={fill ? styles.fillStage : styles.stage}>
      <VideoView
        player={player}
        style={styles.video}
        contentFit="contain"
        nativeControls={nativeControls}
        // A TextureView honours the inline card's rounded corners and lets the
        // app's subtitle/chrome overlays paint over the picture on Android.
        // SurfaceView would punch a square hole through the rounded stage.
        surfaceType="textureView"
        fullscreenOptions={NO_NATIVE_FULLSCREEN}
        allowsPictureInPicture={false}
      />
      {onTap && !nativeControls ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Show or hide player controls"
          onPress={onTap}
          style={StyleSheet.absoluteFill}
        />
      ) : null}
      {!ready && !failure ? (
        <View pointerEvents="none" style={styles.loading}>
          <ActivityIndicator size="large" color="#fff" />
        </View>
      ) : null}
      {failure ? (
        <View style={styles.errorShield}>
          <WarningCircle size={26} weight="bold" color="#fff" />
          <AppText size="sm" weight="600" color="#fff" center>
            This video could not be played.
          </AppText>
          <AppText
            size="xs"
            center
            color="rgba(255,255,255,0.68)"
            numberOfLines={3}
          >
            {failure}
          </AppText>
          <View style={styles.errorAction}>
            <Button title="Try again" small variant="outline" onPress={retryPlayback} />
          </View>
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  stage: { width: '100%', aspectRatio: 16 / 9, backgroundColor: '#000', overflow: 'hidden' },
  fillStage: { flex: 1, width: '100%', backgroundColor: '#000', overflow: 'hidden' },
  video: { flex: 1 },
  loading: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorShield: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingHorizontal: 24,
    backgroundColor: 'rgba(6, 8, 12, 0.94)',
  },
  errorAction: { marginTop: 5 },
})

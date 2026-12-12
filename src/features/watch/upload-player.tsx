import { useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, StyleSheet, Pressable, View } from 'react-native'
import { useVideoPlayer, VideoView, type VideoContentFit } from 'expo-video'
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
  /** How the picture scales inside its stage. Fullscreen defaults to `cover`
      so the video truly fills the screen; callers can toggle back to `contain`. */
  contentFit?: VideoContentFit
  /** Changing this remounts only the native surface (same player instance),
      which clears a stale TextureView size after an orientation swing. */
  surfaceKey?: string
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
  /** Natural pixel size of the video track, once known (drives fullscreen orientation). */
  onVideoSize?: (width: number, height: number) => void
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
  contentFit = 'contain',
  surfaceKey,
  nativeControls = true,
  onTime,
  onPlayingChange,
  onDurationChange,
  onEnded,
  onTap,
  onPlaybackError,
  onVideoSize,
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
  /**
   * Whether playback was ever intended (autoplay or a play toggle), as
   * opposed to `player.playing`, which reads false during buffering and
   * right after a cast handoff even though play() was requested. The
   * `paused` effect resumes from this intent; the play/pause toggle is
   * what clears it.
   */
  const playIntentRef = useRef(autoPlay)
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
  const callbacksRef = useRef({ onTime, onDurationChange, onPlayingChange, onEnded, onPlaybackError, onVideoSize })
  useEffect(() => {
    callbacksRef.current = { onTime, onDurationChange, onPlayingChange, onEnded, onPlaybackError, onVideoSize }
  }, [onTime, onDurationChange, onPlayingChange, onEnded, onPlaybackError, onVideoSize])
  /** The duration cannot change frame to frame; only forward real changes so
      parents do not re-render on every 100ms time tick. */
  const lastDuration = useRef(0)
  const lastSize = useRef('')
  const reportVideoSize = useCallback((): void => {
    const size = player.videoTrack?.size ?? player.availableVideoTracks[0]?.size
    if (!size || size.width <= 0 || size.height <= 0) return
    const key = `${size.width}x${size.height}`
    if (key === lastSize.current) return
    lastSize.current = key
    callbacksRef.current.onVideoSize?.(size.width, size.height)
  }, [player])
  const startSecondsRef = useRef(startSeconds)
  const autoPlayRef = useRef(autoPlay)
  useEffect(() => {
    startSecondsRef.current = startSeconds
    autoPlayRef.current = autoPlay
  }, [startSeconds, autoPlay])

  // Applied on readyToPlay — and immediately when the effect subscribes to
  // an already-ready player (fast local files can reach readyToPlay before
  // this listener exists, which used to drop the resume seek entirely).
  /* eslint-disable react-hooks/immutability -- expo-video players are mutable native handles */
  const applyStart = useCallback(() => {
    if (startApplied.current) return
    startApplied.current = true
    if (startSecondsRef.current > 0) player.currentTime = startSecondsRef.current
    if (autoPlayRef.current && !pausedRef.current) player.play()
  }, [player])
  /* eslint-enable react-hooks/immutability */

  // eslint-disable-next-line react-hooks/immutability -- expo-video players are mutable native handles
  useEffect(() => {
    const timeSub = player.addListener('timeUpdate', (event) => {
      callbacksRef.current.onTime?.(event.currentTime)
      if (player.duration > 0 && player.duration !== lastDuration.current) {
        lastDuration.current = player.duration
        callbacksRef.current.onDurationChange?.(player.duration)
      }
      reportVideoSize()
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
      if (event.status === 'readyToPlay') {
        reportVideoSize()
        applyStart()
      }
    })
    if (player.status === 'readyToPlay') {
      reportVideoSize()
      applyStart()
    }
    return () => {
      timeSub.remove()
      playingSub.remove()
      endSub.remove()
      statusSub.remove()
    }
  }, [player, reportVideoSize, applyStart])

  function retryPlayback(): void {
    setFailure(null)
    setReady(false)
    onPlaybackError?.(null)
    void player
      .replaceAsync(uri)
      .then(() => {
        if (!paused) {
          playIntentRef.current = true
          player.play()
        }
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
      resumeAfterPause.current = playIntentRef.current
      player.pause()
    } else if (resumeAfterPause.current) {
      resumeAfterPause.current = false
      player.play()
    }
  }, [player, paused, autoPlay])

  useEffect(() => {
    if (!toggleSignal || toggleSignal.nonce === lastToggle.current) return
    lastToggle.current = toggleSignal.nonce
    if (player.playing) {
      playIntentRef.current = false
      player.pause()
    } else {
      playIntentRef.current = true
      player.play()
    }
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
        key={surfaceKey}
        player={player}
        style={styles.video}
        contentFit={contentFit}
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

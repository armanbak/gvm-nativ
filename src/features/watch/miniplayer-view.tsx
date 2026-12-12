import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native'
import { Image } from 'expo-image'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { router } from 'expo-router'
import {
  setAudioModeAsync,
  useAudioPlayer,
  useAudioPlayerStatus,
} from 'expo-audio'
import { MusicNote, Pause, Play, X } from 'phosphor-react-native'
import { useApp } from '@/state/app-provider'
import { useMiniPlayer, type MiniPlayerSession } from '@/state/miniplayer'
import { updateVideoDownloadPosition } from '@/lib/downloads'
import { aboveTabBar } from '@/theme/chrome'
import { AppText } from '@/components/ui/text'
import { IconButton } from '@/components/ui/button'
import { YouTubePlayer } from './youtube-player'
import { UploadPlayer } from './upload-player'

/** Width of the floating cast card, capped for small phones. */
function miniWidth(screenWidth: number): number {
  return Math.min(230, Math.floor(screenWidth * 0.62))
}

/**
 * The movable miniplayer ("cast") overlay: a small floating player card that
 * keeps playing while the reader browses the rest of the app. Drag it
 * anywhere, tap it (or its title) to reopen the full player, ✕ to stop.
 * Subtitles/word learning live in the full player — expanding returns there
 * at the current position.
 */
export function MiniPlayerOverlay() {
  const mini = useMiniPlayer()
  const session = mini.session
  if (!session) return null
  return <MiniPlayerCard key={session.nonce} session={session} />
}

function MiniPlayerCard({ session }: { session: MiniPlayerSession }) {
  const { theme, profile, settings } = useApp()
  const mini = useMiniPlayer()
  const insets = useSafeAreaInsets()
  const { width: screenWidth, height: screenHeight } = useWindowDimensions()
  const [playing, setPlaying] = useState(session.playing)
  const [toggleSignal, setToggleSignal] = useState<{ nonce: number } | null>(null)
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null)
  const dragBase = useRef({ x: 0, y: 0 })
  const movedRef = useRef(false)
  /** Cast-handoff churn guard (see the file player's onPlayingChange). */
  const mountedAtRef = useRef(0)
  const lastTrueAtRef = useRef(0)
  const userToggledRef = useRef(false)
  /** True once the cast player has reported a time near its start offset:
   *  earlier polls still report 0 and must not clobber the remembered
   *  position (expanding would then restart the video). */
  const sawStartRef = useRef(session.startSeconds <= 5)

  useEffect(() => {
    mountedAtRef.current = Date.now()
  }, [])

  const width = miniWidth(screenWidth)
  const videoHeight = Math.round((width * 9) / 16)
  const barHeight = 48
  const height = videoHeight + barHeight

  const defaultPosition = useMemo(
    () => ({
      x: Math.max(8, screenWidth - width - 12),
      y: Math.max(insets.top + 8, screenHeight - aboveTabBar(insets.bottom) - height - 12),
    }),
    [screenWidth, screenHeight, width, height, insets.top, insets.bottom],
  )

  const current = position ?? defaultPosition
  const clamped = useMemo(
    () => ({
      x: Math.min(Math.max(8, current.x), Math.max(8, screenWidth - width - 8)),
      y: Math.min(
        Math.max(insets.top + 8, current.y),
        Math.max(insets.top + 8, screenHeight - height - 8),
      ),
    }),
    [current.x, current.y, screenWidth, screenHeight, width, height, insets.top],
  )

  // Mount the YouTube WebView right away (it starts behind a facade otherwise).
  useEffect(() => {
    if (session.kind !== 'youtube') return
    const timer = setTimeout(() => setToggleSignal({ nonce: 1 }), 0)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per session
  }, [])

  // Gesture-handler Pan (not RN PanResponder): the card's inner Pressables
  // and the expo-video surface win the RN responder negotiation, which left
  // the cast immovable when a drag started on the picture (verified on
  // device). The pan activates only past the offset, so plain taps still
  // reach the expand/title Pressables inside the card.
  const clampedRef = useRef(clamped)
  useEffect(() => {
    clampedRef.current = clamped
  }, [clamped])
  /* eslint-disable react-hooks/refs -- gesture callbacks run on touch events, never during render */
  const panGesture = useMemo(
    () =>
      Gesture.Pan()
        .runOnJS(true)
        .activeOffsetX([-8, 8])
        .activeOffsetY([-8, 8])
        .onBegin(() => {
          movedRef.current = false
          dragBase.current = clampedRef.current
        })
        .onUpdate((event) => {
          movedRef.current = true
          setPosition({
            x: dragBase.current.x + event.translationX,
            y: dragBase.current.y + event.translationY,
          })
        })
        .onEnd(() => {
          // Let the tap that ends here be ignored by the expand handler.
          setTimeout(() => {
            movedRef.current = false
          }, 50)
        }),
    [],
  )
  /* eslint-enable react-hooks/refs */


  function flushPosition(): number {
    const time = session.positionRef.current
    if (profile && (session.kind === 'file' || session.kind === 'audio')) {
      const duration = session.durationRef.current
      void updateVideoDownloadPosition(
        profile.id,
        session.videoId,
        time,
        duration > 0 ? duration : null,
      ).catch(() => undefined)
    }
    return time
  }

  // A long cast (or an app kill) must not lose everything played since the
  // handoff: persist file/audio position periodically while it runs.
  useEffect(() => {
    if (!playing || (session.kind !== 'file' && session.kind !== 'audio')) return
    const timer = setInterval(() => flushPosition(), 15_000)
    return () => clearInterval(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- session/profile read at tick time via closure identity of this mount
  }, [playing, session.kind, profile?.id])

  /** True when a time tick may update the remembered cast position. Until
   *  the player first reports a time near the start offset, polls still
   *  report the pre-seek 0 and must not overwrite it. */
  function guardStartTime(time: number): boolean {
    if (sawStartRef.current) return true
    if (Math.abs(time - session.startSeconds) > 2) return false
    sawStartRef.current = true
    return true
  }

  function handleExpand(): void {
    if (movedRef.current) return
    flushPosition()
    mini.expand()
    // Deferred + guarded: expanding unmounts this card and rebinds the
    // router bridge in the same commit, and calling the imperative router
    // synchronously inside the tap crashed the app with "imperative router
    // is unavailable before the first render has finished" on device.
    // The Watch screen consumes the expand request either way; this only
    // brings its tab to the front.
    setTimeout(() => {
      try {
        router.navigate('/watch')
      } catch {
        setTimeout(() => {
          try {
            router.navigate('/watch')
          } catch {
            /* the pending expand still opens the player on the Watch tab */
          }
        }, 100)
      }
    }, 0)
  }

  function handleClose(): void {
    flushPosition()
    mini.close()
  }

  function handleToggle(): void {
    userToggledRef.current = true
    const next = !playing
    setPlaying(next)
    mini.setPlaying(next)
  }

  return (
    <GestureDetector gesture={panGesture}>
    <View
      style={[
        styles.card,
        {
          left: clamped.x,
          top: clamped.y,
          width,
          backgroundColor: theme.colors.surface,
          borderColor: theme.colors.border,
          borderRadius: theme.radius.card,
          shadowColor: '#14161e',
        },
      ]}
    >
      <View style={{ width: '100%', height: videoHeight, backgroundColor: '#000' }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${session.title} — tap to open the full player`}
          onPress={handleExpand}
          style={StyleSheet.absoluteFill}
        >
        {session.kind === 'audio' ? (
          <MiniAudioBody
            session={session}
            playing={playing}
            height={videoHeight}
            onPlayingChange={(next) => {
              if (next) {
                lastTrueAtRef.current = Date.now()
              } else if (
                !userToggledRef.current &&
                (lastTrueAtRef.current === 0 ||
                  (Date.now() - mountedAtRef.current < 2000 &&
                    Date.now() - lastTrueAtRef.current < 300))
              ) {
                return
              }
              setPlaying(next)
              mini.setPlaying(next)
            }}
          />
        ) : session.kind === 'youtube' ? (
          <YouTubePlayer
            videoId={session.videoId}
            seekSignal={null}
            toggleSignal={toggleSignal}
            paused={!playing}
            autoPlay
            startSeconds={session.startSeconds}
            playbackRate={settings.playerSpeed}
            quality={settings.playerQuality}
            fill
            // eslint-disable-next-line react-hooks/immutability -- position refs are mutable by design
            onTime={(time) => {
              if (!guardStartTime(time)) return
              // eslint-disable-next-line react-hooks/immutability -- position is a mutable ref by design
              session.positionRef.current = time
            }}
            onDurationChange={(duration) => {
              // eslint-disable-next-line react-hooks/immutability -- duration is a mutable ref by design
              session.durationRef.current = duration
            }}
            onPlayingChange={(next) => {
              if (next) {
                lastTrueAtRef.current = Date.now()
              } else if (
                !userToggledRef.current &&
                (lastTrueAtRef.current === 0 ||
                  (Date.now() - mountedAtRef.current < 2000 &&
                    Date.now() - lastTrueAtRef.current < 300))
              ) {
                // Startup buffering (or the same handoff churn as the file
                // player): a false before the first real PLAYING must not
                // flip the cast to paused and inject a pause into the
                // still-buffering iframe, which wedges it paused forever.
                return
              }
              setPlaying(next)
              mini.setPlaying(next)
            }}
            onEnded={() => {
              setPlaying(false)
              mini.setPlaying(false)
            }}
          />
        ) : session.fileUri ? (
          <UploadPlayer
            uri={session.fileUri}
            paused={!playing}
            autoPlay
            startSeconds={session.startSeconds}
            playbackRate={settings.playerSpeed}
            seekSignal={null}
            nativeControls={false}
            fill
            // eslint-disable-next-line react-hooks/immutability -- position refs are mutable by design
            onTime={(time) => {
              if (!guardStartTime(time)) return
              // eslint-disable-next-line react-hooks/immutability -- position is a mutable ref by design
              session.positionRef.current = time
            }}
            onDurationChange={(duration) => {
              // eslint-disable-next-line react-hooks/immutability -- duration is a mutable ref by design
              session.durationRef.current = duration
            }}
            onPlayingChange={(next) => {
              if (next) {
                lastTrueAtRef.current = Date.now()
              } else if (
                !userToggledRef.current &&
                (lastTrueAtRef.current === 0 ||
                  (Date.now() - mountedAtRef.current < 2000 &&
                    Date.now() - lastTrueAtRef.current < 300))
              ) {
                // Cast handoff churn: expo-video can emit a false in the
                // same millisecond as the initial true while the full
                // player tears down. Mirroring it would pause the cast on
                // its first frame (and the toggle could not resume it).
                return
              }
              setPlaying(next)
              mini.setPlaying(next)
            }}
            onEnded={() => {
              setPlaying(false)
              mini.setPlaying(false)
            }}
          />
        ) : null}
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close miniplayer"
          onPress={handleClose}
          hitSlop={6}
          style={styles.closeOverlay}
        >
          <X size={14} weight="bold" color="#fff" />
        </Pressable>
      </View>
      <View style={[styles.bar, { height: barHeight }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={session.title}
          onPress={handleExpand}
          style={{ flex: 1, minWidth: 0 }}
        >
          <AppText size="sm" weight="600" numberOfLines={1}>
            {session.title}
          </AppText>
        </Pressable>
        <IconButton
          size={36}
          accessibilityLabel={playing ? 'Pause miniplayer' : 'Play miniplayer'}
          icon={
            playing ? (
              <Pause size={17} weight="fill" color={theme.colors.text} />
            ) : (
              <Play size={17} weight="fill" color={theme.colors.text} />
            )
          }
          onPress={handleToggle}
        />
      </View>
    </View>
    </GestureDetector>
  )
}

/**
 * The audio cast body: a background-capable player (lock-screen controls,
 * keeps playing when the app is minimized) with the download's artwork.
 * Position flows back through the session refs like the video casts.
 */
function MiniAudioBody({
  session,
  playing,
  height,
  onPlayingChange,
}: {
  session: MiniPlayerSession
  playing: boolean
  height: number
  onPlayingChange: (playing: boolean) => void
}) {
  const { theme } = useApp()
  const player = useAudioPlayer(session.fileUri ?? '')
  const status = useAudioPlayerStatus(player)
  const startedRef = useRef(false)
  const sawStartRef = useRef(session.startSeconds <= 5)
  const playingRef = useRef(playing)
  useEffect(() => {
    playingRef.current = playing
  }, [playing])

  useEffect(() => {
    void setAudioModeAsync({
      playsInSilentMode: true,
      shouldPlayInBackground: true,
      interruptionMode: 'doNotMix',
      allowsRecording: false,
    }).catch(() => undefined)
    return () => {
      try {
        player.pause()
      } catch {
        /* already stopped */
      }
      try {
        player.clearLockScreenControls()
      } catch {
        /* already cleared */
      }
      void setAudioModeAsync({
        playsInSilentMode: true,
        shouldPlayInBackground: false,
        allowsRecording: false,
      }).catch(() => undefined)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per mount
  }, [])

  useEffect(() => {
    if (!status.isLoaded || startedRef.current) return
    startedRef.current = true
    try {
      player.setActiveForLockScreen(true, {
        title: session.title,
        artist: session.download?.channelTitle || undefined,
        artworkUrl: session.download?.thumbnailUrl || undefined,
      })
    } catch {
      /* lock-screen controls are best-effort */
    }
    if (session.startSeconds > 5) {
      void player.seekTo(session.startSeconds).catch(() => undefined)
    }
    if (playingRef.current) player.play()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- on load only
  }, [status.isLoaded])

  useEffect(() => {
    if (!startedRef.current) return
    if (playing) player.play()
    else player.pause()
  }, [playing, player])

  // eslint-disable-next-line react-hooks/immutability -- position refs are mutable by design
  useEffect(() => {
    if (!sawStartRef.current) {
      // Pre-seek polls report 0; never let them erase the cast position.
      if (Math.abs(status.currentTime - session.startSeconds) <= 2) {
        sawStartRef.current = true
      }
    }
    if (sawStartRef.current) {
      // eslint-disable-next-line react-hooks/immutability -- position refs are mutable by design
      session.positionRef.current = status.currentTime
    }
    if (status.duration > 0) session.durationRef.current = status.duration
    if (status.isLoaded) onPlayingChange(status.playing)
  }, [status.currentTime, status.duration, status.playing, status.isLoaded, session, onPlayingChange])

  const artwork = session.download?.thumbnailUrl
  return (
    <View
      style={{
        width: '100%',
        height,
        backgroundColor: theme.colors.surface2,
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
      }}
    >
      {artwork ? (
        <Image source={{ uri: artwork }} style={StyleSheet.absoluteFill} contentFit="cover" transition={120} />
      ) : (
        <MusicNote size={40} weight="fill" color={theme.colors.textMuted} />
      )}
      <View
        style={{
          position: 'absolute',
          right: 8,
          bottom: 8,
          paddingHorizontal: 7,
          paddingVertical: 2,
          borderRadius: 999,
          backgroundColor: 'rgba(0,0,0,0.62)',
        }}
      >
        <AppText size="xs" weight="700" color="#fff">
          Audio
        </AppText>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  card: {
    position: 'absolute',
    zIndex: 60,
    elevation: 12,
    borderWidth: 1,
    overflow: 'hidden',
    shadowOpacity: 0.35,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
  },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 10,
  },
  closeOverlay: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 28,
    height: 28,
    borderRadius: 999,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
})

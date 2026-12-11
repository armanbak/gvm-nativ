import { useEffect, useMemo, useRef, useState } from 'react'
import {
  PanResponder,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { router } from 'expo-router'
import { Pause, Play, X } from 'phosphor-react-native'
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
  const clamped = {
    x: Math.min(Math.max(8, current.x), Math.max(8, screenWidth - width - 8)),
    y: Math.min(
      Math.max(insets.top + 8, current.y),
      Math.max(insets.top + 8, screenHeight - height - 8),
    ),
  }

  // Mount the YouTube WebView right away (it starts behind a facade otherwise).
  useEffect(() => {
    if (session.kind !== 'youtube') return
    const timer = setTimeout(() => setToggleSignal({ nonce: 1 }), 0)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per session
  }, [])

  // The handlers only run on touch events (after render), never during it.
  // eslint-disable-next-line react-hooks/refs
  const panResponder = PanResponder.create({
    onStartShouldSetPanResponder: () => false,
    onMoveShouldSetPanResponder: (_event, gesture) =>
      Math.abs(gesture.dx) > 6 || Math.abs(gesture.dy) > 6,
    onPanResponderGrant: () => {
      movedRef.current = false
      dragBase.current = clamped
    },
    onPanResponderMove: (_event, gesture) => {
      movedRef.current = true
      setPosition({
        x: dragBase.current.x + gesture.dx,
        y: dragBase.current.y + gesture.dy,
      })
    },
    onPanResponderRelease: () => {
      // Let the tap that ends here be ignored by the expand handler.
      setTimeout(() => {
        movedRef.current = false
      }, 50)
    },
  })

  function flushPosition(): number {
    const time = session.positionRef.current
    if (profile && session.kind === 'file') {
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

  function handleExpand(): void {
    if (movedRef.current) return
    flushPosition()
    mini.expand()
    router.navigate('/watch')
  }

  function handleClose(): void {
    flushPosition()
    mini.close()
  }

  function handleToggle(): void {
    const next = !playing
    setPlaying(next)
    mini.setPlaying(next)
  }

  return (
    <View
      {...panResponder.panHandlers}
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
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${session.title} — tap to open the full player`}
        onPress={handleExpand}
        style={{ width: '100%', height: videoHeight, backgroundColor: '#000' }}
      >
        {session.kind === 'youtube' ? (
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
            onTime={(time) => {
              // eslint-disable-next-line react-hooks/immutability -- position is a mutable ref by design
              session.positionRef.current = time
            }}
            onDurationChange={(duration) => {
              // eslint-disable-next-line react-hooks/immutability -- duration is a mutable ref by design
              session.durationRef.current = duration
            }}
            onPlayingChange={(next) => {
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
            onTime={(time) => {
              // eslint-disable-next-line react-hooks/immutability -- position is a mutable ref by design
              session.positionRef.current = time
            }}
            onDurationChange={(duration) => {
              // eslint-disable-next-line react-hooks/immutability -- duration is a mutable ref by design
              session.durationRef.current = duration
            }}
            onPlayingChange={(next) => {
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
        <IconButton
          size={36}
          accessibilityLabel="Close miniplayer"
          icon={<X size={16} color={theme.colors.textMuted} />}
          onPress={handleClose}
        />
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
})

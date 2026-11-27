import { Image } from 'expo-image'
import { LinearGradient } from 'expo-linear-gradient'
import { Play } from 'phosphor-react-native'
import { Pressable, StyleSheet, View } from 'react-native'
import { useApp } from '@/state/app-provider'
import { AppText } from '@/components/ui/text'

interface PausedPosterProps {
  thumbnailUrl: string
  /** "Play video" before the first frame, "Resume video" afterwards. */
  started: boolean
  fullscreen: boolean
  onPlay: () => void
}

/**
 * The YouTube iframe always paints its own title, channel and "More videos"
 * overlay while paused, and those cannot be styled from the app. This poster
 * sits over the picture in the paused state so the app's own controls stay
 * readable, while still giving the reader a clear way back into playback.
 */
export function PausedPoster({
  thumbnailUrl,
  started,
  fullscreen,
  onPlay,
}: PausedPosterProps) {
  const { theme } = useApp()
  const playSize = fullscreen ? 34 : 26
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={started ? 'Resume video' : 'Play video'}
      onPress={onPlay}
      style={styles.fill}
    >
      <View style={styles.backdrop} />
      {thumbnailUrl ? (
        <Image
          source={thumbnailUrl}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          transition={220}
        />
      ) : null}
      <View style={styles.dim} />
      <LinearGradient
        pointerEvents="none"
        colors={['rgba(3,5,9,0.08)', 'rgba(3,5,9,0.58)', 'rgba(3,5,9,0.92)']}
        locations={[0, 0.56, 1]}
        style={StyleSheet.absoluteFill}
      />
      <View style={styles.center}>
        <View
          style={[
            styles.halo,
            {
              width: playSize + 48,
              height: playSize + 48,
              borderRadius: (playSize + 48) / 2,
              borderColor: 'rgba(255,255,255,0.18)',
              backgroundColor: 'rgba(8,10,15,0.32)',
            },
          ]}
        >
          <View
            style={[
              styles.playButton,
              {
                width: playSize + 18,
                height: playSize + 18,
                borderRadius: (playSize + 18) / 2,
                backgroundColor: theme.colors.accent,
              },
            ]}
          >
            <Play size={playSize} weight="fill" color={theme.colors.onAccent} />
          </View>
        </View>
        <View style={styles.caption}>
          <AppText
            size="xs"
            weight="700"
            color="rgba(255,255,255,0.58)"
            style={styles.eyebrow}
          >
            PAUSED
          </AppText>
        </View>
      </View>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  fill: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#05070b',
  },
  dim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(3,5,9,0.5)',
  },
  center: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
    paddingHorizontal: 24,
  },
  halo: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    shadowColor: '#000',
    shadowOpacity: 0.45,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 12 },
    elevation: 12,
  },
  playButton: { alignItems: 'center', justifyContent: 'center' },
  caption: { alignItems: 'center', gap: 3 },
  eyebrow: { letterSpacing: 2.2 },
})

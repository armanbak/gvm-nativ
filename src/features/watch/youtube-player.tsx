import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ActivityIndicator,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from 'react-native'
import { Image } from 'expo-image'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { WebView, type WebViewMessageEvent } from 'react-native-webview'
import { Play, WarningCircle } from 'phosphor-react-native'
import { useApp } from '@/state/app-provider'
import { AppText } from '@/components/ui/text'
import { Button } from '@/components/ui/button'

interface YouTubePlayerProps {
  videoId: string
  seekSignal: { time: number; nonce: number } | null
  toggleSignal?: { nonce: number } | null
  paused?: boolean
  /** Start playing as soon as the player is ready. */
  autoPlay?: boolean
  /** Mount the WebView immediately, skipping the tap-to-load facade. */
  autoStart?: boolean
  startSeconds?: number
  playbackRate?: number
  quality?: string
  /** Fill a parent stage instead of keeping the inline 16:9 shape. */
  fill?: boolean
  onTime?: (time: number) => void
  onDurationChange?: (duration: number) => void
  onPlayingChange?: (playing: boolean) => void
  onQualitiesChange?: (qualities: string[]) => void
  onEnded?: () => void
  onError?: (code: number) => void
  /** Lets the player hide its paused poster while YouTube shows an error. */
  onPlaybackError?: (message: string | null) => void
  /** The iframe is configured: safe to paint an app poster over a pause. */
  onReadyChange?: (ready: boolean) => void
  /** True only for a real pause/end, not for buffering. */
  onPausedChange?: (paused: boolean) => void
  /** A tap on the picture; the app owns the controls overlay. */
  onTap?: () => void
}

/**
 * A real origin is required by YouTube before it will configure an embedded
 * player. Without it the frame shows "Error 153: player configuration error"
 * (or error 152 / 15 in some WebViews). The value must match the `origin`
 * query parameter and is also what WebView sends as the Referer.
 */
const PLAYER_ORIGIN = 'https://com.wortschatz.app'

/** Android WebView reports a `; wv` token YouTube refuses to play in some cases. */
const ANDROID_USER_AGENT =
  'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36'

/** YouTube's numeric player errors, said in words the reader can act on. */
function errorMessage(code: number): string {
  if (code === 2) return 'The video id was rejected.'
  if (code === 5) return 'The embedded player could not play this video.'
  if (code === 15) return 'The video player could not be set up in this app.'
  if (code === 100) return 'This video is private or no longer exists.'
  if (code === 101 || code === 150) return 'The owner does not allow this video in an embed.'
  if (code === 152 || code === 153)
    return 'YouTube rejected the app as an embedder (missing origin or referrer).'
  return 'YouTube stopped playback before it started.'
}

function html(videoId: string, startSeconds: number, autoPlay: boolean): string {
  const origin = encodeURIComponent(PLAYER_ORIGIN)
  const start = Math.max(0, Math.floor(startSeconds))
  const params = [
    `autoplay=${autoPlay ? 1 : 0}`,
    'playsinline=1',
    'rel=0',
    'modestbranding=1',
    // The app owns the controls and fullscreen so the tappable subtitle
    // overlay stays on top. Native YouTube fullscreen would hide it.
    'controls=0',
    'fs=0',
    'iv_load_policy=3',
    'cc_load_policy=0',
    'enablejsapi=1',
    `origin=${origin}`,
    `widget_referrer=${origin}`,
    `start=${start}`,
  ].join('&')
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
  <meta name="referrer" content="strict-origin-when-cross-origin">
  <style>
    html, body { margin: 0; padding: 0; height: 100%; background: #000; overflow: hidden; }
    #player { display: block; width: 100%; height: 100%; border: 0; }
  </style>
</head>
<body>
  <iframe
    id="player"
    src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}?${params}"
    title="YouTube video"
    allow="autoplay; encrypted-media; picture-in-picture"
    referrerpolicy="strict-origin-when-cross-origin"
  ></iframe>
  <script>
    var player = null;
    var timer = null;
    var lastPlaying = null;
    var shouldAutoplay = ${autoPlay ? 'true' : 'false'};
    function send(type, payload) {
      window.ReactNativeWebView.postMessage(JSON.stringify(Object.assign({ type: type }, payload || {})));
    }
    function poll() {
      if (!player || typeof player.getCurrentTime !== 'function') return;
      try {
        var time = player.getCurrentTime() || 0;
        var duration = player.getDuration() || 0;
        var state = player.getPlayerState();
        // State 3 is buffering, which must not look like a user pause: the
        // paused poster would otherwise cover the stream on every stall.
        send('time', { time: time, duration: duration, paused: state === 2 || state === 0 });
        var playing = state === 1;
        if (playing !== lastPlaying) {
          lastPlaying = playing;
          send('playing', { playing: playing });
        }
      } catch (e) {}
    }
    window.onYouTubeIframeAPIReady = function () {
      // The iframe already exists with a complete src, referrer policy and
      // origin; the API only attaches to it instead of creating a new one
      // without those attributes.
      player = new YT.Player(document.getElementById('player'), {
        host: 'https://www.youtube-nocookie.com',
        events: {
          onReady: function (event) {
            send('ready', {});
            if (shouldAutoplay) {
              try { event.target.playVideo(); } catch (e) {}
            }
            var qualities = [];
            try { qualities = event.target.getAvailableQualityLevels() || []; } catch (e) {}
            send('qualities', { qualities: qualities });
            if (timer) clearInterval(timer);
            timer = setInterval(poll, 100);
          },
          onStateChange: function (event) {
            send('state', { state: event.data });
            if (event.data === 0) send('ended', {});
            if (event.data === 1) send('playing', { playing: true });
            if (event.data === 2) send('playing', { playing: false });
          },
          onError: function (event) { send('error', { code: event.data }); }
        }
      });
    };
    function handle(command) {
      if (!player) return;
      try {
        if (command.type === 'seek') player.seekTo(command.time, true);
        if (command.type === 'play') player.playVideo();
        if (command.type === 'pause') player.pauseVideo();
        if (command.type === 'toggle') {
          if (player.getPlayerState() === 1) player.pauseVideo();
          else player.playVideo();
        }
        if (command.type === 'rate') player.setPlaybackRate(command.rate);
        if (command.type === 'quality') player.setPlaybackQuality(command.quality);
        if (command.type === 'load') player.loadVideoById(command.videoId, command.start || 0);
      } catch (e) {}
    }
    document.addEventListener('message', function (event) { try { handle(JSON.parse(event.data)); } catch (e) {} });
    window.addEventListener('message', function (event) { try { handle(JSON.parse(event.data)); } catch (e) {} });
    // Define the callback before the API script can run it.
    var api = document.createElement('script');
    api.src = 'https://www.youtube.com/iframe_api';
    document.head.appendChild(api);
  </script>
</body>
</html>`
}

/** YouTube IFrame API in a WebView; the app never talks to Google directly. */
export function YouTubePlayer({
  videoId,
  seekSignal,
  toggleSignal,
  paused = false,
  autoPlay = true,
  autoStart = false,
  startSeconds = 0,
  playbackRate,
  quality,
  fill = false,
  onTime,
  onDurationChange,
  onPlayingChange,
  onQualitiesChange,
  onEnded,
  onError,
  onPlaybackError,
  onReadyChange,
  onPausedChange,
  onTap,
}: YouTubePlayerProps) {
  const ref = useRef<WebView<object>>(null)
  // A newly mounted player must not replay commands meant for the old one.
  const lastSeek = useRef(seekSignal?.nonce ?? 0)
  const lastToggle = useRef(toggleSignal?.nonce ?? 0)
  const pausedRef = useRef(paused)
  const autoPlayRef = useRef(autoPlay)
  const playingRef = useRef(false)
  /** Only resume after a bubble closes if playback was running before it. */
  const resumeAfterPause = useRef(false)
  const { theme } = useApp()
  const insets = useSafeAreaInsets()
  const [ready, setReady] = useState(false)
  const [playerError, setPlayerError] = useState<number | null>(null)
  const [slow, setSlow] = useState(false)
  const [retry, setRetry] = useState(0)
  // Web facade: no WebView/iframe exists until the reader taps play (or the
  // host mounts a cast that has no room for a facade).
  const [started, setStarted] = useState(autoStart)
  const [thumbFailed, setThumbFailed] = useState(false)
  const startedRef = useRef(false)

  useEffect(() => {
    startedRef.current = started
  }, [started])

  // Reset per-video failure states during render when the video changes.
  const [prevVideoId, setPrevVideoId] = useState(videoId)
  if (videoId !== prevVideoId) {
    setPrevVideoId(videoId)
    setThumbFailed(false)
    setPlayerError(null)
  }

  useEffect(() => {
    autoPlayRef.current = autoPlay
  }, [autoPlay])

  useEffect(() => {
    if (ready || playerError !== null) return
    const timer = setTimeout(() => setSlow(true), 9_000)
    return () => clearTimeout(timer)
  }, [ready, playerError, retry])

  function retryPlayer() {
    setPlayerError(null)
    setReady(false)
    setSlow(false)
    onPlaybackError?.(null)
    onReadyChange?.(false)
    onPausedChange?.(false)
    setRetry((value) => value + 1)
  }

  function openOnYouTube() {
    void Linking.openURL(`https://www.youtube.com/watch?v=${videoId}`).catch(() => undefined)
  }

  function inject(command: Record<string, unknown>) {
    ref.current?.injectJavaScript(
      `(function(){try{var e=new MessageEvent('message',{data:${JSON.stringify(
        JSON.stringify(command),
      )}});window.dispatchEvent(e);}catch(err){}})();true;`,
    )
  }

  useEffect(() => {
    if (!seekSignal || seekSignal.nonce === lastSeek.current) return
    lastSeek.current = seekSignal.nonce
    inject({ type: 'seek', time: seekSignal.time })
  }, [seekSignal])

  useEffect(() => {
    if (!toggleSignal || toggleSignal.nonce === lastToggle.current) return
    lastToggle.current = toggleSignal.nonce
    if (!startedRef.current) {
      // The deck's play button is the first tap: mount the WebView now.
      setStarted(true)
      onTime?.(Math.max(0, startSeconds))
      return
    }
    inject({ type: 'toggle' })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- startSeconds read at tap time
  }, [toggleSignal])

  const prevPausedRef = useRef(paused)
  useEffect(() => {
    pausedRef.current = paused
    if (paused) {
      resumeAfterPause.current = playingRef.current
      inject({ type: 'pause' })
    } else if (prevPausedRef.current) {
      // A real unpause (including recovery toggles from a stuck startup):
      // play unconditionally. Mount-time runs are safe — inject is a no-op
      // until the WebView/iframe exists, and the ready handler re-applies
      // the paused/autoplay intent once the player is configured.
      resumeAfterPause.current = false
      inject({ type: 'play' })
    }
    prevPausedRef.current = paused
  }, [paused])

  useEffect(() => {
    if (playbackRate) inject({ type: 'rate', rate: playbackRate })
  }, [playbackRate])

  useEffect(() => {
    if (quality && quality !== 'auto') inject({ type: 'quality', quality })
  }, [quality])

  function handlePlaying(next: boolean): void {
    playingRef.current = next
    onPlayingChange?.(next)
  }

  // Rebuilding this object on every render would make the native WebView load
  // the page again on each time update or fullscreen toggle.
  const htmlSource = useMemo(
    () => ({ html: html(videoId, startSeconds, autoPlay), baseUrl: PLAYER_ORIGIN }),
    [videoId, startSeconds, autoPlay],
  )

  function onMessage(event: WebViewMessageEvent) {
    try {
      const message = JSON.parse(event.nativeEvent.data) as {
        type: string
        time?: number
        duration?: number
        playing?: boolean
        paused?: boolean
        qualities?: string[]
        code?: number
      }
      if (message.type === 'time') {
        onTime?.(message.time ?? 0)
        if (typeof message.duration === 'number' && message.duration > 0)
          onDurationChange?.(message.duration)
        onPausedChange?.(Boolean(message.paused))
      } else if (message.type === 'playing') {
        handlePlaying(Boolean(message.playing))
      } else if (message.type === 'qualities') {
        onQualitiesChange?.(message.qualities ?? [])
      } else if (message.type === 'ended') {
        onEnded?.()
      } else if (message.type === 'ready') {
        setReady(true)
        setPlayerError(null)
        onPlaybackError?.(null)
        onReadyChange?.(true)
        if (pausedRef.current) {
          // Opened a bubble before the player finished loading: closing it
          // should still start the video when it was meant to autoplay.
          resumeAfterPause.current = autoPlayRef.current
          inject({ type: 'pause' })
        } else if (autoPlayRef.current) {
          inject({ type: 'play' })
        }
        if (playbackRate) inject({ type: 'rate', rate: playbackRate })
        if (quality && quality !== 'auto') inject({ type: 'quality', quality })
      } else if (message.type === 'error') {
        const code = typeof message.code === 'number' ? message.code : -1
        setPlayerError(code)
        playingRef.current = false
        onPlayingChange?.(false)
        onPlaybackError?.(errorMessage(code))
        onReadyChange?.(false)
        onError?.(code)
      }
    } catch {
      /* ignore malformed bridge messages */
    }
  }

  if (!started) {
    return (
      <View style={[fill ? styles.fillStage : styles.stage, { backgroundColor: '#000' }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Load the YouTube player"
          onPress={() => {
            setStarted(true)
            onTime?.(Math.max(0, startSeconds))
          }}
          style={StyleSheet.absoluteFill}
        >
          {thumbFailed ? (
            <View
              style={{
                flex: 1,
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                backgroundColor: theme.colors.surface2,
              }}
            >
              <Play size={28} weight="fill" color={theme.colors.textMuted} />
              <AppText size="sm" weight="600" muted>
                YouTube thumbnail blocked
              </AppText>
            </View>
          ) : (
            <Image
              source={{ uri: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` }}
              style={{ width: '100%', height: '100%' }}
              contentFit="cover" transition={120}
              onError={() => setThumbFailed(true)}
            />
          )}
          <View style={[StyleSheet.absoluteFill, styles.centerPlay]}>
            <View style={[styles.facadeButton, { backgroundColor: theme.colors.accent }]}>
              <Play size={26} weight="fill" color={theme.colors.onAccent} />
            </View>
          </View>
        </Pressable>
      </View>
    )
  }

  return (
    <View style={[fill ? styles.fillStage : styles.stage, { backgroundColor: '#000' }]}>
      <WebView
        key={`${videoId}-${retry}`}
        ref={ref}
        source={htmlSource}
        originWhitelist={['*']}
        javaScriptEnabled
        domStorageEnabled
        thirdPartyCookiesEnabled
        sharedCookiesEnabled
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction={false}
        onMessage={onMessage}
        style={styles.web}
        containerStyle={styles.web}
        allowsFullscreenVideo={false}
        setSupportMultipleWindows={false}
        androidLayerType="hardware"
        userAgent={Platform.OS === 'android' ? ANDROID_USER_AGENT : undefined}
        renderLoading={() => (
          <View style={[StyleSheet.absoluteFill, styles.loading]}>
            <ActivityIndicator size="large" color="#fff" />
          </View>
        )}
      />
      {/* The app paints its own controls, so this layer captures picture taps
          without covering the retry/error buttons that follow it. */}
      {onTap && ready && playerError === null ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Show or hide player controls"
          onPress={onTap}
          style={StyleSheet.absoluteFill}
        />
      ) : null}
      {!ready && playerError === null && !slow ? (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.loading]}>
          <ActivityIndicator size="large" color="#fff" />
        </View>
      ) : null}
      {slow && !ready && playerError === null ? (
        <View style={[styles.slowNote, { bottom: Math.max(8, insets.bottom + 4) }]}>
          <AppText size="xs" weight="600" color="#fff" center>
            YouTube is taking a while.
          </AppText>
          <View style={styles.errorActions}>
            <Button title="Try again" small variant="ghost" onPress={retryPlayer} />
            <Button
              title="Open on YouTube"
              small
              variant="ghost"
              onPress={openOnYouTube}
            />
          </View>
        </View>
      ) : null}
      {playerError !== null ? (
        <View
          style={[
            styles.errorBar,
            { backgroundColor: theme.colors.surface2, paddingBottom: Math.max(8, insets.bottom) },
          ]}
        >
          <WarningCircle size={16} color={theme.colors.textMuted} weight="bold" />
          <AppText size="sm" muted style={{ flex: 1 }}>
            YouTube reported this video cannot be embedded here — it may be restricted. Subtitles
            stay readable below.
          </AppText>
          <Button title="Try again" small variant="ghost" onPress={retryPlayer} />
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  // YouTube will not display an embedded player under 200×200 CSS pixels.
  stage: { width: '100%', aspectRatio: 16 / 9, minHeight: 210, overflow: 'hidden' },
  fillStage: { flex: 1, width: '100%', overflow: 'hidden' },
  web: { flex: 1, backgroundColor: '#000' },
  loading: { alignItems: 'center', justifyContent: 'center' },
  centerPlay: { alignItems: 'center', justifyContent: 'center' },
  facadeButton: {
    width: 64,
    height: 64,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.4)',
    shadowColor: '#000',
    shadowOpacity: 0.9,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
  errorBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  errorActions: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 },
  slowNote: {
    position: 'absolute',
    left: 10,
    right: 10,
    bottom: 8,
    alignItems: 'center',
    gap: 2,
    borderRadius: 10,
    paddingTop: 6,
    paddingBottom: 4,
    paddingHorizontal: 8,
    backgroundColor: 'rgba(6, 8, 12, 0.82)',
  },
})

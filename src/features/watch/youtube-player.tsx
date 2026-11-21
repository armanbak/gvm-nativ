import { useEffect, useRef } from 'react'
import { StyleSheet, View } from 'react-native'
import { WebView, type WebViewMessageEvent } from 'react-native-webview'
import { useApp } from '@/state/app-provider'

interface YouTubePlayerProps {
  videoId: string
  seekSignal: { time: number; nonce: number } | null
  toggleSignal?: { nonce: number } | null
  paused?: boolean
  startSeconds?: number
  playbackRate?: number
  quality?: string
  onTime?: (time: number) => void
  onDurationChange?: (duration: number) => void
  onPlayingChange?: (playing: boolean) => void
  onQualitiesChange?: (qualities: string[]) => void
  onEnded?: () => void
}

function html(videoId: string, startSeconds: number): string {
  return `<!doctype html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
  <style>
    html, body { margin: 0; padding: 0; height: 100%; background: #000; overflow: hidden; }
    #player { width: 100%; height: 100%; }
  </style>
</head>
<body>
  <div id="player"></div>
  <script src="https://www.youtube.com/iframe_api"></script>
  <script>
    var player = null;
    var timer = null;
    var lastPlaying = null;
    function send(type, payload) {
      window.ReactNativeWebView.postMessage(JSON.stringify(Object.assign({ type: type }, payload || {})));
    }
    function poll() {
      if (!player || typeof player.getCurrentTime !== 'function') return;
      try {
        var time = player.getCurrentTime() || 0;
        var duration = player.getDuration() || 0;
        var state = player.getPlayerState();
        send('time', { time: time, duration: duration });
        var playing = state === 1;
        if (playing !== lastPlaying) {
          lastPlaying = playing;
          send('playing', { playing: playing });
        }
      } catch (e) {}
    }
    window.onYouTubeIframeAPIReady = function () {
      player = new YT.Player('player', {
        videoId: ${JSON.stringify(videoId)},
        playerVars: {
          autoplay: 1,
          playsinline: 1,
          rel: 0,
          modestbranding: 1,
          controls: 1,
          start: ${Math.max(0, Math.floor(startSeconds))},
          origin: 'https://www.youtube.com'
        },
        events: {
          onReady: function (event) {
            send('ready', {});
            try { event.target.playVideo(); } catch (e) {}
            var qualities = [];
            try { qualities = event.target.getAvailableQualityLevels() || []; } catch (e) {}
            send('qualities', { qualities: qualities });
            if (timer) clearInterval(timer);
            timer = setInterval(poll, 250);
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
  startSeconds = 0,
  playbackRate,
  quality,
  onTime,
  onDurationChange,
  onPlayingChange,
  onQualitiesChange,
  onEnded,
}: YouTubePlayerProps) {
  const { theme } = useApp()
  const ref = useRef<WebView<object>>(null)
  const lastSeek = useRef(0)
  const lastToggle = useRef(0)
  const pausedRef = useRef(paused)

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
    inject({ type: 'toggle' })
  }, [toggleSignal])

  useEffect(() => {
    if (!paused) {
      inject({ type: 'play' })
      pausedRef.current = false
    } else {
      inject({ type: 'pause' })
      pausedRef.current = true
    }
  }, [paused])

  useEffect(() => {
    if (playbackRate) inject({ type: 'rate', rate: playbackRate })
  }, [playbackRate])

  useEffect(() => {
    if (quality && quality !== 'auto') inject({ type: 'quality', quality })
  }, [quality])

  function onMessage(event: WebViewMessageEvent) {
    try {
      const message = JSON.parse(event.nativeEvent.data) as {
        type: string
        time?: number
        duration?: number
        playing?: boolean
        qualities?: string[]
      }
      if (message.type === 'time') {
        onTime?.(message.time ?? 0)
        if (typeof message.duration === 'number' && message.duration > 0)
          onDurationChange?.(message.duration)
      } else if (message.type === 'playing') {
        onPlayingChange?.(Boolean(message.playing))
      } else if (message.type === 'qualities') {
        onQualitiesChange?.(message.qualities ?? [])
      } else if (message.type === 'ended') {
        onEnded?.()
      }
    } catch {
      /* ignore malformed bridge messages */
    }
  }

  return (
    <View style={[styles.stage, { backgroundColor: '#000' }]}>
      <WebView
        key={videoId}
        ref={ref}
        source={{ html: html(videoId, startSeconds), baseUrl: 'https://www.youtube.com' }}
        originWhitelist={['*']}
        javaScriptEnabled
        domStorageEnabled
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction={false}
        onMessage={onMessage}
        style={styles.web}
        containerStyle={styles.web}
        allowsFullscreenVideo
        setSupportMultipleWindows={false}
        onError={() => undefined}
        onHttpError={() => undefined}
        renderLoading={() => <View style={{ flex: 1, backgroundColor: theme.colors.bgDeep }} />}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  stage: { width: '100%', aspectRatio: 16 / 9, overflow: 'hidden' },
  web: { flex: 1, backgroundColor: '#000' },
})

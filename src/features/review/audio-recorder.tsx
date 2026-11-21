import { useEffect, useRef, useState } from 'react'
import { Platform, View } from 'react-native'
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioPlayer,
  useAudioPlayerStatus,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio'
import * as DocumentPicker from 'expo-document-picker'
import { File } from 'expo-file-system'
import { Microphone, Pause, Play, Stop, Trash, UploadSimple } from 'phosphor-react-native'
import {
  MAX_SPEECH_AUDIO_CHARS,
  MAX_SPEECH_SECONDS,
  MIN_SPEECH_SECONDS,
  type AiAudio,
  type SpeechAudioMimeType,
} from '@wortschatz/shared'
import { useApp } from '@/state/app-provider'
import { AppText } from '@/components/ui/text'
import { Button } from '@/components/ui/button'

/** A recording held in memory until the review request is sent. */
export interface LocalRecording extends AiAudio {
  /** Local file so the learner can play it back before sending. */
  uri: string
}

export function formatClock(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}:${seconds.toString().padStart(2, '0')}`
}

/** `voice.m4a` -> audio/m4a; null when Gemini cannot read that container. */
function mimeFromName(name: string): SpeechAudioMimeType | null {
  const extension = name.slice(name.lastIndexOf('.') + 1).toLowerCase()
  switch (extension) {
    case 'webm':
      return 'audio/webm'
    case 'ogg':
    case 'oga':
      return 'audio/ogg'
    case 'mp4':
      return 'audio/mp4'
    case 'm4a':
    case 'aac':
      return 'audio/m4a'
    case 'mp3':
      return 'audio/mpeg'
    case 'wav':
      return 'audio/wav'
    default:
      return null
  }
}

/** Small inline player for the take that is about to be reviewed. */
function RecordingPreview({ uri }: { uri: string }) {
  const { theme } = useApp()
  const player = useAudioPlayer({ uri })
  const status = useAudioPlayerStatus(player)

  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        borderRadius: theme.radius.control,
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface,
        paddingHorizontal: 10,
        paddingVertical: 8,
      }}
    >
      <Button
        variant="soft"
        small
        accessibilityLabel={status.playing ? 'Pause recording' : 'Play recording'}
        icon={
          status.playing ? (
            <Pause size={15} color={theme.colors.accentStrong} weight="fill" />
          ) : (
            <Play size={15} color={theme.colors.accentStrong} weight="fill" />
          )
        }
        onPress={() => {
          if (status.playing) {
            player.pause()
          } else {
            if (status.didJustFinish) player.seekTo(0)
            player.play()
          }
        }}
      />
      <View style={{ flex: 1 }}>
        <AppText size="sm" weight="600">
          Your recording
        </AppText>
        <AppText size="xs" muted>
          {formatClock(Math.round(status.currentTime))} /{' '}
          {formatClock(Math.round(status.duration || 0))}
        </AppText>
      </View>
    </View>
  )
}

/**
 * Native recorder for spoken practice. The take stays on the device until the
 * review request is sent; a picked audio file is accepted too, so a broken
 * microphone is not a dead end.
 */
export function AudioRecorder({
  recording,
  onChange,
  disabled = false,
  label = 'Record',
}: {
  recording: LocalRecording | null
  onChange: (recording: LocalRecording | null) => void
  disabled?: boolean
  label?: string
}) {
  const { theme } = useApp()
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY)
  const recorderState = useAudioRecorderState(recorder, 200)
  const [phase, setPhase] = useState<'idle' | 'recording' | 'processing'>('idle')
  const [error, setError] = useState<string | null>(null)
  const startedAt = useRef(0)
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  const recordingRef = useRef(recording)
  recordingRef.current = recording

  const elapsed = phase === 'recording' ? Math.floor(recorderState.durationMillis / 1000) : 0

  // expo-audio stops on forDuration; mirror the same cap when the state lags.
  useEffect(() => {
    if (phase === 'recording' && recorderState.durationMillis >= MAX_SPEECH_SECONDS * 1000 - 250) {
      void stop()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recorderState.durationMillis, phase])

  useEffect(() => {
    return () => {
      if (recorder.isRecording) void recorder.stop().catch(() => undefined)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function start(): Promise<void> {
    if (disabled) return
    setError(null)
    try {
      const permission = await requestRecordingPermissionsAsync()
      if (!permission.granted) {
        setError(
          'Microphone access is blocked. Allow the microphone for Wortschatz in Android settings, then try again — or upload a recording.',
        )
        return
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true })
      await recorder.prepareToRecordAsync()
      startedAt.current = Date.now()
      setPhase('recording')
      recorder.record({ forDuration: MAX_SPEECH_SECONDS })
    } catch {
      setPhase('idle')
      setError('The microphone could not start. Close other recording apps, then try again.')
    }
  }

  async function stop(): Promise<void> {
    if (phase !== 'recording') return
    setPhase('processing')
    try {
      const seconds = Math.max(1, Math.round(recorder.currentTime || elapsed))
      await recorder.stop()
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true })
      const uri = recorder.uri
      if (!uri) throw new Error('no_uri')
      if (seconds < MIN_SPEECH_SECONDS) {
        setError(`That take was too short. Record at least ${MIN_SPEECH_SECONDS} seconds.`)
        setPhase('idle')
        return
      }
      const file = new File(uri)
      if (file.size !== null && file.size * (4 / 3) > MAX_SPEECH_AUDIO_CHARS) {
        setError('That recording is too long. Keep it under five minutes.')
        setPhase('idle')
        return
      }
      const data = await file.base64()
      if (data.length > MAX_SPEECH_AUDIO_CHARS) {
        setError('That recording is too long. Keep it under five minutes.')
        setPhase('idle')
        return
      }
      onChangeRef.current({
        mimeType: Platform.OS === 'ios' ? 'audio/m4a' : 'audio/mp4',
        data,
        durationSeconds: Math.min(MAX_SPEECH_SECONDS, seconds),
        uri,
      })
      setPhase('idle')
    } catch {
      setPhase('idle')
      setError('That recording could not be read. Try again.')
    }
  }

  async function upload(): Promise<void> {
    if (disabled) return
    setError(null)
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['audio/*'],
        copyToCacheDirectory: true,
        multiple: false,
      })
      if (result.canceled) return
      const asset = result.assets[0]
      if (!asset) return
      const mimeType = mimeFromName(asset.name)
      if (!mimeType) {
        setError('Choose a WebM, Ogg, MP4, M4A, MP3 or WAV recording.')
        return
      }
      setPhase('processing')
      const file = new File(asset.uri)
      if (file.size !== null && file.size * (4 / 3) > MAX_SPEECH_AUDIO_CHARS) {
        setError('That file is too large. Keep it under five minutes.')
        setPhase('idle')
        return
      }
      const data = await file.base64()
      if (data.length > MAX_SPEECH_AUDIO_CHARS) {
        setError('That file is too large. Keep it under five minutes.')
        setPhase('idle')
        return
      }
      onChangeRef.current({ mimeType, data, uri: asset.uri })
      setPhase('idle')
    } catch {
      setPhase('idle')
      setError('That recording could not be read. Try another file.')
    }
  }

  function clear(): void {
    onChangeRef.current(null)
    setPhase('idle')
    setError(null)
  }

  return (
    <View
      style={{
        borderRadius: theme.radius.control,
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface2,
        padding: 12,
        gap: 10,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Microphone size={16} color={theme.colors.text} weight="bold" />
          <AppText size="base" weight="600">
            Recording
          </AppText>
        </View>
        {phase === 'recording' ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <View
              style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: theme.colors.danger }}
            />
            <AppText size="sm" weight="700" color={theme.colors.danger}>
              {formatClock(elapsed)} / {formatClock(MAX_SPEECH_SECONDS)}
            </AppText>
          </View>
        ) : null}
      </View>

      {phase === 'recording' ? (
        <Button
          title="Stop recording"
          variant="danger"
          full
          icon={<Stop size={15} color={theme.colors.onAccent} weight="fill" />}
          onPress={() => void stop()}
        />
      ) : recording ? (
        <View style={{ gap: 8 }}>
          <RecordingPreview uri={recording.uri} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <Button
              title="Record again"
              variant="outline"
              small
              disabled={disabled || phase === 'processing'}
              icon={<Microphone size={15} color={theme.colors.text} weight="bold" />}
              onPress={() => {
                onChangeRef.current(null)
                void start()
              }}
            />
            <Button
              title="Remove"
              variant="ghost"
              small
              disabled={disabled}
              icon={<Trash size={15} color={theme.colors.textMuted} />}
              onPress={clear}
            />
          </View>
          {recording.durationSeconds ? (
            <AppText size="xs" muted>
              {formatClock(recording.durationSeconds)} recorded.
            </AppText>
          ) : null}
        </View>
      ) : (
        <Button
          title={phase === 'processing' ? 'Preparing…' : label}
          variant="outline"
          full
          disabled={disabled}
          loading={phase === 'processing'}
          icon={<Microphone size={15} color={theme.colors.text} weight="bold" />}
          onPress={() => void start()}
        />
      )}

      <AppText size="xs" muted>
        Up to five minutes. The recording is sent to Gemini once for feedback and is not stored.
      </AppText>

      {!recording && phase !== 'recording' ? (
        <Button
          title="Or upload a recording"
          variant="ghost"
          small
          disabled={disabled || phase === 'processing'}
          icon={<UploadSimple size={15} color={theme.colors.textMuted} weight="bold" />}
          onPress={() => void upload()}
        />
      ) : null}

      {error ? (
        <AppText size="sm" color={theme.colors.danger}>
          {error}
        </AppText>
      ) : null}
    </View>
  )
}

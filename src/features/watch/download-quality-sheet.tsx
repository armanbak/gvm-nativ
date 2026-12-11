import { useEffect, useState } from 'react'
import { ActivityIndicator, Pressable, View } from 'react-native'
import type { CaptionCue, YoutubeVideoSummary } from '@wortschatz/shared'
import {
  CheckCircle,
  DownloadSimple,
  MusicNote,
  WarningCircle,
} from 'phosphor-react-native'
import { useApp } from '@/state/app-provider'
import { AppText } from '@/components/ui/text'
import { Button, Chip } from '@/components/ui/button'
import { Sheet } from '@/components/ui/overlay'
import { formatBytes } from '@/lib/downloads'
import { startAudioDownload, startYouTubeDownload } from './download-manager'
import {
  pickAudioOption,
  pickDownloadOption,
  resolveVideoStreams,
  type DownloadStreamOption,
  type StreamResolution,
} from './download-api'
import { readDownloadQuality, writeDownloadQuality } from './helpers'

/**
 * Per-video download picker. It shows every quality YouTube exposes for this
 * video, with their sizes, and remembers the reader's choice for the next
 * download. Resolutions above 360p arrive as separate picture and sound tracks;
 * the picker labels those rows as merged so the extra step is no surprise.
 */
export function DownloadQualitySheet({
  visible,
  video,
  cues,
  onClose,
  onStarted,
}: {
  visible: boolean
  video: YoutubeVideoSummary | null
  cues?: CaptionCue[]
  onClose: () => void
  onStarted?: (qualityLabel: string) => void
}) {
  const { profile, theme } = useApp()
  const [payload, setPayload] = useState<{
    videoId: string
    resolution: StreamResolution
  } | null>(null)
  const [selectedItag, setSelectedItag] = useState<number | null>(null)
  const [mode, setMode] = useState<'video' | 'audio'>('video')
  const [failure, setFailure] = useState<{
    videoId: string
    message: string
  } | null>(null)
  const [attempt, setAttempt] = useState(0)

  const videoId = video?.videoId ?? null

  useEffect(() => {
    if (!visible || !videoId) return
    let cancelled = false
    void Promise.all([
      resolveVideoStreams(videoId),
      readDownloadQuality().catch(() => null),
    ])
      .then(([next, preferred]) => {
        if (cancelled) return
        setPayload({ videoId, resolution: next })
        setSelectedItag(pickDownloadOption(next.options, preferred)?.itag ?? null)
        setMode('video')
        setFailure(null)
      })
      .catch((reason: unknown) => {
        if (cancelled) return
        setFailure({
          videoId,
          message:
            reason instanceof Error
              ? reason.message
              : 'YouTube did not offer a downloadable video for this item.',
        })
      })
    return () => {
      cancelled = true
    }
  }, [visible, videoId, attempt])

  // Only data resolved for the video on screen counts, so a previously opened
  // video never flashes its qualities in this one's sheet.
  const resolution = payload?.videoId === videoId ? payload.resolution : null
  const error = failure?.videoId === videoId ? failure.message : null
  const loading = resolution === null && error === null
  const selected =
    resolution?.options.find((option) => option.itag === selectedItag) ?? null
  const audioOption = resolution ? pickAudioOption(resolution.options) : null

  function retry(): void {
    // Drop the failed data so the sheet shows its spinner again.
    setFailure(null)
    setPayload(null)
    setSelectedItag(null)
    setAttempt((value) => value + 1)
  }

  function startDownload(): void {
    if (!profile || !video || !resolution) return
    // The queue owns the transfer from here; the sheet can close immediately.
    if (mode === 'audio') {
      void startAudioDownload(
        profile.id,
        video,
        cues && cues.length > 0 ? cues : undefined,
        audioOption ? { resolution, option: audioOption } : null,
      )
      onStarted?.('Audio')
      onClose()
      return
    }
    if (!selected) return
    void writeDownloadQuality(selected.qualityLabel).catch(() => undefined)
    void startYouTubeDownload(
      profile.id,
      video,
      cues && cues.length > 0 ? cues : undefined,
      { resolution, option: selected },
    )
    onStarted?.(selected.qualityLabel)
    onClose()
  }

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Download quality"
      height={78}
      footer={
        !error && resolution ? (
          <Button
            title={
              mode === 'audio'
                ? `Download audio${audioOption?.audioContentLength ? ` · ${formatBytes(audioOption.audioContentLength)}` : ''}`
                : selected
                  ? `Download ${selected.qualityLabel}${selected.contentLength ? ` · ${formatBytes(selected.contentLength)}` : ''}`
                  : 'Download'
            }
            variant="primary"
            full
            icon={<DownloadSimple size={17} weight="bold" />}
            disabled={mode === 'audio' ? !audioOption : !selected}
            onPress={startDownload}
          />
        ) : undefined
      }
    >
      <View style={{ gap: 12 }}>
        {loading ? (
          <View style={{ alignItems: 'center', gap: 10, paddingVertical: 26 }}>
            <ActivityIndicator size="small" color={theme.colors.accent} />
            <AppText size="sm" muted center>
              Checking qualities…
            </AppText>
          </View>
        ) : null}

        {error !== null ? (
          <View
            style={{
              borderWidth: 1,
              borderColor: theme.colors.warningStrong,
              borderRadius: theme.radius.card,
              padding: 14,
              gap: 10,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
              <WarningCircle
                size={19}
                weight="fill"
                color={theme.colors.warningStrong}
                style={{ marginTop: 1 }}
              />
              <AppText size="sm" style={{ flex: 1 }}>
                {error}
              </AppText>
            </View>
            <Button
              title="Try again"
              small
              variant="outline"
              onPress={retry}
            />
          </View>
        ) : null}

        {!error && resolution ? (
          <>
            {resolution.options.map((option, index) => (
              <QualityRow
                key={`${option.kind}-${option.itag}-${option.height ?? 0}`}
                option={option}
                selected={mode === 'video' && option.itag === selectedItag}
                best={resolution.options.length > 1 && index === 0}
                smallest={resolution.options.length > 1 && index === resolution.options.length - 1}
                onPress={() => {
                  setMode('video')
                  setSelectedItag(option.itag)
                }}
              />
            ))}
            {audioOption ? (
              <Pressable
                accessibilityRole="radio"
                accessibilityState={{ selected: mode === 'audio' }}
                accessibilityLabel="Audio only"
                onPress={() => setMode('audio')}
                style={({ pressed }) => ({
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 11,
                  borderWidth: 1,
                  borderColor: mode === 'audio' ? theme.colors.accent : theme.colors.border,
                  backgroundColor: mode === 'audio' ? theme.colors.accentSoft : theme.colors.surface,
                  borderRadius: theme.radius.control,
                  paddingVertical: 12,
                  paddingHorizontal: 13,
                  opacity: pressed ? 0.72 : 1,
                })}
              >
                {mode === 'audio' ? (
                  <CheckCircle size={21} weight="fill" color={theme.colors.accent} />
                ) : (
                  <View
                    style={{
                      width: 21,
                      height: 21,
                      borderRadius: 11,
                      borderWidth: 2,
                      borderColor: theme.colors.borderStrong,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <MusicNote size={11} weight="fill" color={theme.colors.textMuted} />
                  </View>
                )}
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                    <AppText size="base" weight="700">
                      Audio only
                    </AppText>
                    <Chip label="Audio" active={mode === 'audio'} />
                  </View>
                  <AppText size="xs" muted>
                    {audioOption.audioContentLength
                      ? `${formatBytes(audioOption.audioContentLength)} · sound only, with subtitles`
                      : 'Sound only, with subtitles'}
                  </AppText>
                </View>
              </Pressable>
            ) : null}
          </>
        ) : null}
      </View>
    </Sheet>
  )
}

function QualityRow({
  option,
  selected,
  best,
  smallest,
  onPress,
}: {
  option: DownloadStreamOption
  selected: boolean
  best: boolean
  smallest: boolean
  onPress: () => void
}) {
  const { theme } = useApp()
  const formatLabel = option.container.toUpperCase()
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={`${option.qualityLabel}${
        option.contentLength ? `, ${formatBytes(option.contentLength)}` : ''
      }`}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 11,
        borderWidth: 1,
        borderColor: selected ? theme.colors.accent : theme.colors.border,
        backgroundColor: selected ? theme.colors.accentSoft : theme.colors.surface,
        borderRadius: theme.radius.control,
        paddingVertical: 12,
        paddingHorizontal: 13,
        opacity: pressed ? 0.72 : 1,
      })}
    >
      {selected ? (
        <CheckCircle size={21} weight="fill" color={theme.colors.accent} />
      ) : (
        <View
          style={{
            width: 21,
            height: 21,
            borderRadius: 11,
            borderWidth: 2,
            borderColor: theme.colors.borderStrong,
          }}
        />
      )}
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
          <AppText size="base" weight="700">
            {option.qualityLabel}
          </AppText>
          {best ? <Chip label="Best" active /> : null}
          {smallest ? <Chip label="Smaller file" /> : null}
        </View>
        <AppText size="xs" muted>
          {option.contentLength
            ? `${formatBytes(option.contentLength)} · ${formatLabel}`
            : formatLabel}
        </AppText>
      </View>
    </Pressable>
  )
}

import { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native'
import { Image } from 'expo-image'
import {
  CloudArrowDown,
  DownloadSimple,
  MusicNote,
  Pause,
  Play,
  Trash,
  VideoCamera,
  WarningCircle,
  X,
} from 'phosphor-react-native'
import type { VideoDownload } from '@/lib/downloads'
import { ensureLocalCover, formatBytes, listVideoDownloads } from '@/lib/downloads'
import { useApp } from '@/state/app-provider'
import type { Theme } from '@/theme/tokens'
import { AppText } from '@/components/ui/text'
import { Button, IconButton } from '@/components/ui/button'
import { Dialog } from '@/components/ui/overlay'
import { formatSeconds } from './helpers'
import { SectionHeader, WatchEmpty } from './watch-ui'
import {
  cancelDownload,
  jobPercent,
  pauseDownload,
  removeDownload,
  resumeDownload,
  retryDownload,
  useDownloadJobs,
  useDownloadRevision,
  type DownloadJob,
} from './download-manager'

function phaseLabel(job: DownloadJob, queuePosition?: number): string {
  if (job.phase === 'queued')
    return queuePosition && queuePosition > 0
      ? `Queued · ${queuePosition} ahead`
      : 'Waiting in the download queue…'

  if (job.phase === 'preparing')
    return job.qualityLabel
      ? `Resolving the ${job.qualityLabel} stream…`
      : 'Resolving the best available stream…'

  if (job.phase === 'captions') return 'Loading German captions…'
  if (job.phase === 'downloading' || job.phase === 'paused') {
    const written = formatBytes(job.bytesWritten)
    const size =
      job.totalBytes > 0
        ? `${written} of ${formatBytes(job.totalBytes)}`
        : `${written} downloaded`
    return job.phase === 'paused' ? `Paused · ${size} kept on this phone` : size
  }
  if (job.phase === 'merging') return 'Merging picture and sound on this phone…'
  if (job.phase === 'saving') return 'Finishing the offline copy…'
  if (job.phase === 'error') return job.error ?? 'The download failed.'
  return 'Saved'
}

/**
 * Offline media kept on this phone, with captions and resume positions.
 * `scope` picks the kind this tab lists: downloaded videos (YouTube) or
 * downloaded audio. Local imports never appear here — they live in the
 * Local tab.
 */
export function WatchDownloadsView({
  profileId,
  scope = 'videos',
  onPlay,
  onPlayAudio,
  onOpenPlayer,
}: {
  profileId: string | null
  scope?: 'videos' | 'audio'
  onPlay: (download: VideoDownload) => void
  /** Audio-only downloads open the dedicated audio player instead. */
  onPlayAudio?: (download: VideoDownload) => void
  onOpenPlayer: () => void
}) {
  const { theme } = useApp()
  const revision = useDownloadRevision()
  const jobs = useDownloadJobs()
  const [rows, setRows] = useState<VideoDownload[]>([])
  const [loadedKey, setLoadedKey] = useState<string | null>(null)
  /** Remote covers already pulled onto this phone during this visit. */
  const coverAttemptedRef = useRef<Set<string>>(new Set())
  const [pendingDelete, setPendingDelete] = useState<VideoDownload | null>(null)
  const [deleting, setDeleting] = useState(false)

  // Jobs belong to the profile that started them; never show another
  // profile's transfers in this list.
  const ownJobs = profileId
    ? jobs.filter(
        (job) =>
          job.userId === profileId &&
          (scope === 'audio' ? job.kind === 'audio' : job.kind === 'youtube'),
      )
    : []
  const transferJobs = ownJobs.filter(
    (job) =>
      job.phase === 'queued' ||
      job.phase === 'preparing' ||
      job.phase === 'captions' ||
      job.phase === 'downloading' ||
      job.phase === 'merging' ||
      job.phase === 'saving',
  )
  // Paused/failed jobs stay in the queue with their partial files on disk,
  // ready to resume; they no longer touch the saved-videos list underneath.
  const stoppedJobs = ownJobs.filter((job) => job.phase === 'paused' || job.phase === 'error')
  const visibleJobs = [...transferJobs, ...stoppedJobs].sort(
    (a, b) => a.queuedAt - b.queuedAt,
  )
  const transferCount = transferJobs.length
  const queryKey = profileId ? `${profileId}:${revision}` : null
  // Rows are only trusted once the query for this profile and revision lands.
  // The revision may move while another transfer runs, so match the profile
  // rather than the exact revision to avoid hiding saved videos mid-queue.
  let visibleRows: VideoDownload[] = []
  if (profileId && loadedKey && loadedKey.startsWith(`${profileId}:`)) {
    // A broken row being replaced by an active transfer is not playable; keep
    // the progress card as the single source of truth until it finishes.
    const replacing = new Set(transferJobs.map((job) => job.video.videoId))
    visibleRows = rows.filter(
      (row) =>
        !replacing.has(row.videoId) &&
        (scope === 'audio' ? row.kind === 'audio' : row.kind === 'youtube'),
    )
  }
  const loading = queryKey !== null && loadedKey !== queryKey && transferCount === 0

  // Reload the SQLite rows whenever the revision moves (job start/finish,
  // pause, cancel). Progress ticks only publish() without bumping the
  // revision, so this never queries per progress event — and rows no longer
  // freeze for the whole duration of a long transfer.
  useEffect(() => {
    if (!profileId) return
    let cancelled = false
    const requestedKey = `${profileId}:${revision}`
    void listVideoDownloads(profileId)
      .then((next) => {
        if (cancelled) return
        setRows(next)
        setLoadedKey(requestedKey)
      })
      .catch(() => {
        if (cancelled) return
        setRows([])
        setLoadedKey(requestedKey)
      })
    return () => {
      cancelled = true
    }
  }, [profileId, revision, transferCount])

  // Covers for YouTube downloads arrive as remote URLs; pull each one onto
  // the phone once so the lists (and the players) keep their pictures
  // without a connection, then reload the rows so the local files show.
  useEffect(() => {
    if (!profileId || !loadedKey || !loadedKey.startsWith(`${profileId}:`)) return
    const missing = rows.filter(
      (row) =>
        (scope === 'audio' ? row.kind === 'audio' : row.kind === 'youtube') &&
        /^https?:\/\//i.test(row.thumbnailUrl) &&
        !coverAttemptedRef.current.has(row.videoId),
    )
    if (missing.length === 0) return
    let cancelled = false
    void (async () => {
      for (const row of missing) {
        if (cancelled) return
        coverAttemptedRef.current.add(row.videoId)
        await ensureLocalCover(row)
      }
      if (cancelled) return
      try {
        setRows(await listVideoDownloads(profileId))
      } catch {
        /* keep showing the remote covers */
      }
    })()
    return () => {
      cancelled = true
    }
  }, [profileId, loadedKey, rows, scope])

  const totalBytes = visibleRows.reduce(
    (sum, row) => sum + (row.fileSize ?? 0),
    0,
  )

  async function confirmDelete(): Promise<void> {
    if (!profileId || !pendingDelete || deleting) return
    setDeleting(true)
    try {
      await removeDownload(profileId, pendingDelete.videoId)
      setPendingDelete(null)
    } finally {
      setDeleting(false)
    }
  }

  return (
    <View style={{ marginTop: 16, gap: 14 }}>
      <View style={styles.summary}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <AppText size="xl" weight="700" style={{ letterSpacing: -0.3 }}>
            {scope === 'audio' ? 'Offline audio' : 'Offline videos'}
          </AppText>
          {visibleRows.length > 0 ? (
            <AppText size="sm" muted style={{ marginTop: 2 }}>
              {scope === 'audio'
                ? `${visibleRows.length} audio file${visibleRows.length === 1 ? '' : 's'} · ${formatBytes(totalBytes)}`
                : `${visibleRows.length} video${visibleRows.length === 1 ? '' : 's'} · ${formatBytes(totalBytes)}`}
            </AppText>
          ) : null}
        </View>
        <View
          style={[
            styles.summaryMark,
            {
              backgroundColor: theme.colors.accentSoft,
              borderColor: theme.colors.accent,
            },
          ]}
        >
          {scope === 'audio' ? (
            <MusicNote size={20} weight="bold" color={theme.colors.accentStrong} />
          ) : (
            <DownloadSimple size={20} weight="bold" color={theme.colors.accentStrong} />
          )}
        </View>
      </View>

      {visibleJobs.length > 0 ? <SectionHeader title="Download queue" /> : null}

      {visibleJobs.map((job, index) => {
        const percent = Math.round(jobPercent(job) * 100)
        const stopped = job.phase === 'paused' || job.phase === 'error'
        const running =
          job.phase === 'preparing' ||
          job.phase === 'captions' ||
          job.phase === 'downloading' ||
          job.phase === 'merging' ||
          job.phase === 'saving'
        const queuedAhead = visibleJobs
          .slice(0, index)
          .filter((entry) => entry.phase === 'queued' || entry.phase === 'preparing' || entry.phase === 'captions' || entry.phase === 'downloading' || entry.phase === 'merging' || entry.phase === 'saving').length
        const showBar = job.phase !== 'queued' && job.totalBytes > 0
        return (
          <View
            key={job.key}
            style={[
              styles.jobCard,
              {
                backgroundColor: theme.colors.surface,
                borderColor:
                  stopped && job.error ? theme.colors.warningStrong : theme.colors.border,
                borderRadius: theme.radius.card,
              },
            ]}
          >
            <View style={styles.jobHead}>
              <View
                style={[
                  styles.jobIcon,
                  {
                    backgroundColor:
                      stopped && job.error
                        ? theme.colors.warningSoft
                        : theme.colors.accentSoft,
                  },
                ]}
              >
                {stopped && job.error ? (
                  <WarningCircle
                    size={20}
                    weight="fill"
                    color={theme.colors.warningStrong}
                  />
                ) : stopped ? (
                  <Pause size={20} weight="fill" color={theme.colors.accentStrong} />
                ) : (
                  <CloudArrowDown
                    size={20}
                    weight="bold"
                    color={theme.colors.accentStrong}
                  />
                )}
              </View>
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <AppText size="sm" weight="600" numberOfLines={2}>
                  {job.video.title}
                </AppText>
                <AppText size="xs" muted numberOfLines={2}>
                  {phaseLabel(job, queuedAhead)}
                </AppText>
                {stopped && job.error ? (
                  <AppText size="xs" selectable color={theme.colors.warningStrong}>
                    {job.error}
                  </AppText>
                ) : null}
              </View>
              {job.phase === 'queued' ? null : (
                <AppText
                  size="sm"
                  weight="700"
                  color={stopped && job.error ? theme.colors.warningStrong : theme.colors.accentStrong}
                >
                  {percent > 0 ? `${percent}%` : '…'}
                </AppText>
              )}
              <IconButton
                accessibilityLabel={
                  stopped
                    ? 'Discard this download and its partial file'
                    : job.phase === 'queued'
                      ? 'Remove from the download queue'
                      : 'Cancel and discard download'
                }
                icon={<X size={15} color={theme.colors.textMuted} />}
                onPress={() => cancelDownload(job.userId, job.video.videoId)}
              />
            </View>
            {showBar ? (
              <View
                style={[styles.progressTrack, { backgroundColor: theme.colors.surface2 }]}
              >
                <View
                  style={[
                    styles.progressFill,
                    {
                      width: `${Math.max(2, percent)}%`,
                      backgroundColor:
                        stopped && job.error ? theme.colors.warningStrong : theme.colors.accent,
                    },
                  ]}
                />
              </View>
            ) : null}
            {running ? (
              <View style={styles.jobActions}>
                <Button
                  title="Pause"
                  small
                  variant="outline"
                  icon={<Pause size={14} weight="fill" />}
                  onPress={() => pauseDownload(job.userId, job.video.videoId)}
                />
              </View>
            ) : stopped ? (
              <View style={styles.jobActions}>
                <Button
                  title="Resume"
                  small
                  variant="primary"
                  icon={<Play size={14} weight="fill" />}
                  onPress={() => resumeDownload(job.userId, job.video.videoId)}
                />
                <Button
                  title="Start over"
                  small
                  variant="outline"
                  onPress={() => retryDownload(job.userId, job.video.videoId)}
                />
              </View>
            ) : null}
          </View>
        )
      })}

      {loading && visibleRows.length === 0 && visibleJobs.length === 0 ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <ActivityIndicator size="small" color={theme.colors.accent} />
          <AppText size="sm" muted>
            {scope === 'audio' ? 'Reading offline audio…' : 'Reading offline videos…'}
          </AppText>
        </View>
      ) : null}

      {!loading && visibleRows.length === 0 && visibleJobs.length === 0 ? (
        <WatchEmpty
          icon={
            scope === 'audio' ? (
              <MusicNote size={28} color={theme.colors.textMuted} weight="bold" />
            ) : (
              <DownloadSimple size={28} color={theme.colors.textMuted} weight="bold" />
            )
          }
          title={scope === 'audio' ? 'No offline audio yet' : 'No offline videos yet'}
        >
          {scope === 'audio' ? (
            <AppText size="sm" muted style={{ marginTop: 4, textAlign: 'center' }}>
              Download a video as audio from the player and it will show up here.
            </AppText>
          ) : null}
          <View style={{ marginTop: 10 }}>
            <Button title="Open the player" small variant="outline" onPress={onOpenPlayer} />
          </View>
        </WatchEmpty>
      ) : null}

      {visibleRows.length > 0 ? <SectionHeader title="On this phone" /> : null}

      {visibleRows.map((download) => (
        <View
          key={download.id}
          style={[
            styles.card,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
              borderRadius: theme.radius.card,
            },
          ]}
        >
          <View style={styles.cardRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Play ${download.title}`}
              onPress={() =>
                download.kind === 'audio' && onPlayAudio
                  ? onPlayAudio(download)
                  : onPlay(download)
              }
              style={styles.thumb}
            >
              {download.thumbnailUrl ? (
                <Image source={{ uri: download.thumbnailUrl }} style={styles.thumbImage} />
              ) : (
                <View
                  style={[
                    styles.thumbImage,
                    styles.thumbFallback,
                    { backgroundColor: theme.colors.surface2 },
                  ]}
                >
                  {download.kind === 'audio' ? (
                    <MusicNote size={22} weight="fill" color={theme.colors.textMuted} />
                  ) : (
                    <VideoCamera size={22} weight="fill" color={theme.colors.textMuted} />
                  )}
                </View>
              )}
              <View style={styles.thumbPlay}>
                <Play size={13} weight="fill" color="#fff" />
              </View>
              {download.durationSeconds ? (
                <View style={styles.thumbDuration}>
                  <AppText size="xs" weight="700" color="#fff">
                    {formatSeconds(download.durationSeconds)}
                  </AppText>
                </View>
              ) : null}
            </Pressable>
            <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Play ${download.title}`}
                onPress={() =>
                  download.kind === 'audio' && onPlayAudio
                    ? onPlayAudio(download)
                    : onPlay(download)
                }
              >
                <AppText size="sm" weight="700" numberOfLines={2}>
                  {download.title}
                </AppText>
              </Pressable>
              <AppText size="xs" muted numberOfLines={1}>
                {download.channelTitle || 'Saved video'}
              </AppText>
              <View style={styles.metaRow}>
                <Meta label={formatBytes(download.fileSize)} theme={theme} />
                {download.qualityLabel ? (
                  <Meta label={download.qualityLabel} theme={theme} />
                ) : null}
                <Meta
                  label={`${download.cues.length} cue${download.cues.length === 1 ? '' : 's'}`}
                  theme={theme}
                />
              </View>
              {download.positionSeconds > 5 ? (
                <AppText size="xs" color={theme.colors.accentStrong} numberOfLines={1}>
                  Continue at {formatSeconds(download.positionSeconds)}
                </AppText>
              ) : null}
            </View>
            <IconButton
              accessibilityLabel={`Delete ${download.title}`}
              icon={<Trash size={16} color={theme.colors.textMuted} />}
              onPress={() => setPendingDelete(download)}
            />
          </View>
          <View style={styles.cardActions}>
            <Button
              title={
                download.kind === 'audio'
                  ? download.positionSeconds > 5
                    ? 'Resume audio'
                    : 'Play audio'
                  : download.positionSeconds > 5
                    ? 'Resume'
                    : 'Play offline'
              }
              small
              variant="primary"
              icon={<Play size={14} weight="fill" />}
              onPress={() =>
                download.kind === 'audio' && onPlayAudio
                  ? onPlayAudio(download)
                  : onPlay(download)
              }
            />
            <AppText size="xs" muted style={{ flex: 1 }} numberOfLines={1}>
              {download.kind === 'youtube'
                ? 'YouTube download'
                : download.kind === 'audio'
                  ? 'Audio download'
                  : 'Your own file'}
            </AppText>
          </View>
        </View>
      ))}

      <Dialog
        visible={pendingDelete !== null}
        onClose={() => setPendingDelete(null)}
        title={scope === 'audio' ? 'Delete this offline audio?' : 'Delete this offline video?'}
        description={
          pendingDelete
            ? `“${pendingDelete.title}” and its saved captions will be removed from this phone.`
            : undefined
        }
        rowFooter
        footer={
          <>
            <View style={{ flex: 1 }}>
              <Button title="Keep" variant="outline" full onPress={() => setPendingDelete(null)} />
            </View>
            <View style={{ flex: 1 }}>
              <Button
                title={deleting ? 'Working…' : 'Delete'}
                variant="danger"
                full
                disabled={deleting}
                onPress={() => void confirmDelete()}
              />
            </View>
          </>
        }
      />
    </View>
  )
}

function Meta({
  label,
  theme,
}: {
  label: string
  theme: Theme
}) {
  return (
    <View
      style={[
        styles.meta,
        { backgroundColor: theme.colors.surface2, borderColor: theme.colors.border },
      ]}
    >
      <AppText size="xs" weight="600" muted>
        {label}
      </AppText>
    </View>
  )
}

const styles = StyleSheet.create({
  summary: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  summaryMark: {
    width: 44,
    height: 44,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  jobCard: { borderWidth: 1, padding: 12, gap: 9 },
  jobActions: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  jobHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 9 },
  jobIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  progressTrack: { height: 5, borderRadius: 999, overflow: 'hidden' },
  progressFill: { height: 5, borderRadius: 999 },
  card: { borderWidth: 1, padding: 10, gap: 9 },
  cardRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  thumb: { width: 104, borderRadius: 12, overflow: 'hidden', position: 'relative' },
  thumbImage: { width: '100%', aspectRatio: 16 / 9, borderRadius: 12 },
  thumbFallback: { alignItems: 'center', justifyContent: 'center' },
  thumbPlay: {
    position: 'absolute',
    left: 6,
    bottom: 6,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(0,0,0,0.62)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbDuration: {
    position: 'absolute',
    right: 5,
    bottom: 5,
    borderRadius: 5,
    paddingHorizontal: 4,
    paddingVertical: 1,
    backgroundColor: 'rgba(0,0,0,0.72)',
  },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 5, flexWrap: 'wrap' },
  meta: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 7,
    paddingVertical: 1,
  },
  cardActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
})

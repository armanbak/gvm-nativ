import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native'
import { Image } from 'expo-image'
import { router } from 'expo-router'
import * as DocumentPicker from 'expo-document-picker'
import { File } from 'expo-file-system'
import {
  CloudArrowDown,
  Pause,
  PencilSimple,
  Play,
  Plus,
  Subtitles,
  Trash,
  VideoCamera,
  WarningCircle,
  X,
} from 'phosphor-react-native'
import type { CaptionCue, Category } from '@wortschatz/shared'
import type { VideoDownload } from '@/lib/downloads'
import {
  copyIntoDownloads,
  deleteDownloadedFile,
  formatBytes,
  generateDownloadCover,
  listVideoDownloads,
  updateVideoDownloadCues,
  updateVideoDownloadMeta,
} from '@/lib/downloads'
import {
  createVideoGroup,
  ensureVideoGroupForCategory,
  listLibrary,
  resolveVideoSection,
  type VideoGroupWithVideos,
} from '@/lib/videos'
import { listCategories } from '@/lib/words'
import { useApp } from '@/state/app-provider'
import { useMiniPlayer } from '@/state/miniplayer'
import type { Theme } from '@/theme/tokens'
import { AppText } from '@/components/ui/text'
import { Button, IconButton } from '@/components/ui/button'
import { Input, Select, TextArea } from '@/components/ui/field'
import { Page, PageHeader } from '@/components/ui/layout'
import { Dialog, Sheet } from '@/components/ui/overlay'
import {
  clearSubtitleLayout,
  clearSubtitleSync,
  formatSeconds,
  parseSubtitleFile,
  uploadKeyFor,
} from './helpers'
import {
  cancelDownload,
  jobPercent,
  pauseDownload,
  removeDownload,
  resumeDownload,
  startLocalDownload,
  useDownloadJobs,
  useDownloadRevision,
} from './download-manager'
import { WatchPlayerView, type PlayerTarget } from './player-view'
import { SubdlSubtitlePicker } from './subdl-picker'
import { WatchEmpty } from './watch-ui'

interface PendingImport {
  name: string
  uri: string
  size: number | null
}

/** Select sentinel for "create a new category for this file". */
const NEW_CATEGORY = '__new__'

/** The file name without its extension — the starting point for a custom name. */
function stripExtension(name: string): string {
  return name.replace(/\.[A-Za-z0-9]{1,5}$/, '')
}

/**
 * The dedicated home for files the reader imported (or saved from the Watch
 * player): each row keeps a permanent copy in app documents together with its
 * subtitle track, resume position, subtitle layout and sync offset, so
 * reopening a video restores everything exactly as left.
 */
export function LocalVideosScreen() {
  const { theme, profile } = useApp()
  const mini = useMiniPlayer()
  const revision = useDownloadRevision()
  const jobs = useDownloadJobs()
  const [rows, setRows] = useState<VideoDownload[]>([])
  const [loaded, setLoaded] = useState(false)
  const [library, setLibrary] = useState<VideoGroupWithVideos[]>([])
  const [playing, setPlaying] = useState<VideoDownload | null>(null)
  const [playNonce, setPlayNonce] = useState(0)
  const [pendingImport, setPendingImport] = useState<PendingImport | null>(null)
  const [categories, setCategories] = useState<Category[]>([])
  const [importTitle, setImportTitle] = useState('')
  const [importCategoryId, setImportCategoryId] = useState('')
  const [importNewCategory, setImportNewCategory] = useState('')
  const [editTarget, setEditTarget] = useState<VideoDownload | null>(null)
  const [editTitle, setEditTitle] = useState('')
  const [editCategoryId, setEditCategoryId] = useState('')
  const [editNewCategory, setEditNewCategory] = useState('')
  const [editBusy, setEditBusy] = useState(false)
  const [editError, setEditError] = useState<string | null>(null)
  const [subsTarget, setSubsTarget] = useState<VideoDownload | null>(null)
  const [pendingDelete, setPendingDelete] = useState<VideoDownload | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [sheetError, setSheetError] = useState<string | null>(null)
  const [importPasting, setImportPasting] = useState(false)
  const [subsPasting, setSubsPasting] = useState(false)
  /** SubDL German-subtitle picker open inside the import sheet. */
  const [subdlInImport, setSubdlInImport] = useState(false)
  /** SubDL German-subtitle picker open inside the subtitles sheet. */
  const [subdlInSubs, setSubdlInSubs] = useState(false)
  /**
   * Durable documents copy of the picked file, started in the background at
   * pick time (see pickVideo). Awaited by finalizeImport; deleted if the
   * import sheet is dismissed first.
   */
  const stagedCopyRef = useRef<ReturnType<typeof copyIntoDownloads> | null>(null)
  /** Videos whose cover extraction already ran (or failed) this session. */
  const coverAttemptedRef = useRef<Set<string>>(new Set())
  const [pastedText, setPastedText] = useState('')

  const profileId = profile?.id ?? null
  const localJobs = profileId
    ? jobs.filter((job) => job.userId === profileId && job.kind === 'local')
    : []
  const reload = useCallback(async () => {
    if (!profileId) return
    try {
      const all = await listVideoDownloads(profileId)
      setRows(all.filter((row) => row.kind === 'local'))
    } catch {
      setRows([])
    } finally {
      setLoaded(true)
    }
  }, [profileId])

  useEffect(() => {
    if (!profileId) return
    let cancelled = false
    void listVideoDownloads(profileId)
      .then((all) => {
        if (!cancelled) setRows(all.filter((row) => row.kind === 'local'))
      })
      .catch(() => {
        if (!cancelled) setRows([])
      })
      .finally(() => {
        if (!cancelled) setLoaded(true)
      })
    return () => {
      cancelled = true
    }
  }, [profileId, revision])

  // Files imported before covers existed (or whose import-time extraction
  // failed) get one background attempt each; a failed attempt is remembered
  // for the session so an unextractable file is not retried on every render.
  useEffect(() => {
    if (!profileId || !loaded) return
    const missing = rows.filter(
      (row) => !row.thumbnailUrl && !coverAttemptedRef.current.has(row.videoId),
    )
    if (missing.length === 0) return
    let cancelled = false
    void (async () => {
      for (const row of missing) {
        if (cancelled) return
        coverAttemptedRef.current.add(row.videoId)
        await generateDownloadCover(profileId, row.videoId, row.fileUri)
      }
      if (!cancelled) await reload()
    })()
    return () => {
      cancelled = true
    }
  }, [profileId, loaded, rows, reload])

  const reloadCategories = useCallback(async () => {
    if (!profileId) return
    try {
      setCategories(await listCategories(profileId))
    } catch {
      setCategories([])
    }
  }, [profileId])

  const reloadLibrary = useCallback(async () => {
    if (!profileId) return
    try {
      setLibrary(await listLibrary(profileId))
    } catch {
      setLibrary([])
    }
  }, [profileId])

  useEffect(() => {
    if (!profileId) return
    let cancelled = false
    void listCategories(profileId)
      .then((next) => {
        if (!cancelled) setCategories(next)
      })
      .catch(() => {
        if (!cancelled) setCategories([])
      })
    return () => {
      cancelled = true
    }
  }, [profileId])

  useEffect(() => {
    if (!profileId) return
    let cancelled = false
    void listLibrary(profileId)
      .then((groups) => {
        if (!cancelled) setLibrary(groups)
      })
      .catch(() => {
        if (!cancelled) setLibrary([])
      })
    return () => {
      cancelled = true
    }
  }, [profileId])

  const totalBytes = rows.reduce((sum, row) => sum + (row.fileSize ?? 0), 0)

  function categoryNameFor(row: VideoDownload): string | null {
    if (row.categoryId) {
      const category = categories.find((entry) => entry.id === row.categoryId)
      if (category) return category.name
    }
    if (row.groupId) {
      const group = library.find((entry) => entry.id === row.groupId)
      if (group) return group.name
    }
    return null
  }

  /**
   * Turns a category-picker selection into stored ids. A new category is
   * created the Watch-Library way — a video group backed by a matching word
   * category — while an existing category gets its group ensured on the spot.
   */
  async function resolveCategorySelection(
    selection: string,
    newName: string,
  ): Promise<{ groupId: string | null; categoryId: string | null }> {
    if (!profileId) return { groupId: null, categoryId: null }
    if (!selection) return { groupId: null, categoryId: null }
    if (selection === NEW_CATEGORY) {
      const name = newName.trim()
      if (!name) throw new Error('Name the new category first.')
      const group = await createVideoGroup(profileId, name)
      return { groupId: group.id, categoryId: group.categoryId }
    }
    const group = await ensureVideoGroupForCategory(profileId, selection)
    return { groupId: group?.id ?? null, categoryId: selection }
  }

  function categoryOptions() {
    return [
      { value: '', label: 'No category — words go to “My Videos”' },
      ...categories.map((category) => ({ value: category.id, label: category.name })),
      { value: NEW_CATEGORY, label: 'New category…' },
    ]
  }

  function openEdit(row: VideoDownload): void {
    setEditError(null)
    setEditTitle(row.title)
    setEditCategoryId(row.categoryId ?? '')
    setEditNewCategory('')
    setEditTarget(row)
    void reloadCategories()
  }

  async function saveEdit(): Promise<void> {
    if (!profileId || !editTarget || editBusy) return
    const title = editTitle.trim()
    if (!title) {
      setEditError('Give the video a name first.')
      return
    }
    if (editCategoryId === NEW_CATEGORY && !editNewCategory.trim()) {
      setEditError('Name the new category first.')
      return
    }
    setEditBusy(true)
    setEditError(null)
    try {
      const assignment = await resolveCategorySelection(editCategoryId, editNewCategory)
      await updateVideoDownloadMeta(profileId, editTarget.videoId, {
        title,
        groupId: assignment.groupId,
        categoryId: assignment.categoryId,
      })
      // Create the word section named after the video right away, so the
      // category shows up in the library even before the first word is saved.
      if (assignment.categoryId) {
        await resolveVideoSection(profileId, {
          groupId: assignment.groupId,
          categoryId: assignment.categoryId,
          title,
        }).catch(() => null)
      }
      setEditTarget(null)
      await reload()
      await reloadCategories()
      await reloadLibrary()
    } catch (error) {
      setEditError(
        error instanceof Error ? error.message : 'Those details could not be saved.',
      )
    } finally {
      setEditBusy(false)
    }
  }

  async function pickVideo(): Promise<void> {
    try {
      // copyToCacheDirectory:false — the picker returns the picked file's own
      // URI immediately. With the default (true) it first copies the whole
      // video into the cache before returning, which made this sheet appear
      // to hang for large files; awaiting a second documents copy before
      // opening it doubled that wait.
      const result = await DocumentPicker.getDocumentAsync({
        type: 'video/*',
        copyToCacheDirectory: false,
        multiple: false,
      })
      if (result.canceled) return
      const asset = result.assets[0]
      if (!asset) return
      setSheetError(null)
      setImportPasting(false)
      setSubdlInImport(false)
      setPastedText('')
      setImportTitle(stripExtension(asset.name))
      setImportCategoryId('')
      setImportNewCategory('')
      // Stage a durable copy in documents in the background, in parallel
      // with the sheet below: the picked URI (a content:// grant on Android)
      // can expire or be swept while an import sits paused in the queue,
      // which would make a later resume impossible. The queued copy job
      // reuses this file (runLocalJob's already-staged check), and
      // finalizeImport awaits it — by then the reader has usually finished
      // naming the video / choosing subtitles above it.
      stagedCopyRef.current = copyIntoDownloads(asset.uri, asset.name)
      // finalizeImport / sheet dismissal own the outcome; swallow here so a
      // failed background copy is not an unhandled rejection while the sheet
      // is open (finalize falls back to the picked URI and the job retries).
      stagedCopyRef.current.catch(() => undefined)
      setPendingImport({ name: asset.name, uri: asset.uri, size: asset.size ?? null })
      void reloadCategories()
    } catch {
      setSheetError('That video file could not be opened.')
    }
  }

  async function readSubtitleCues(): Promise<CaptionCue[] | null> {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['text/vtt', 'text/plain', 'application/x-subrip', '*/*'],
        copyToCacheDirectory: true,
        multiple: false,
      })
      if (result.canceled) return null
      const asset = result.assets[0]
      if (!asset) return null
      const text = await new File(asset.uri).text()
      return parseSubtitleFile(text)
    } catch (error) {
      setSheetError(
        error instanceof Error ? error.message : 'That subtitle file could not be read.',
      )
      return null
    }
  }

  async function finalizeImport(cues: CaptionCue[]): Promise<void> {
    if (!profileId || !pendingImport) return
    if (importCategoryId === NEW_CATEGORY && !importNewCategory.trim()) {
      setSheetError('Name the new category first.')
      return
    }
    const title = importTitle.trim() || stripExtension(pendingImport.name)
    let assignment: { groupId: string | null; categoryId: string | null }
    try {
      assignment = await resolveCategorySelection(importCategoryId, importNewCategory)
    } catch (error) {
      setSheetError(
        error instanceof Error ? error.message : 'That category could not be created.',
      )
      return
    }
    // Close the sheet before awaiting the background documents copy (still
    // running for a large file): the copy job's card shows the progress
    // ("Keeping this file on the phone…") instead of a frozen sheet.
    const pending = pendingImport
    const staged = stagedCopyRef.current
    stagedCopyRef.current = null
    setPendingImport(null)
    setImportPasting(false)
    setSubdlInImport(false)
    setPastedText('')
    setSheetError(null)
    let uri = pending.uri
    try {
      uri = (await staged)?.uri ?? uri
    } catch {
      // The staging copy failed; the queued job retries the copy from the
      // picked URI and surfaces any failure in its card (with Resume).
    }
    void startLocalDownload(profileId, {
      name: pending.name,
      title,
      groupId: assignment.groupId,
      categoryId: assignment.categoryId,
      uri,
      cues,
      durationSeconds: null,
      sourceKey: uploadKeyFor(pending.name, pending.size, pending.uri),
    }).catch(() => undefined)
    // A filed video gets its word section (named after the video, inside its
    // category) immediately — learned words then land there automatically.
    if (assignment.categoryId) {
      void resolveVideoSection(profileId, {
        groupId: assignment.groupId,
        categoryId: assignment.categoryId,
        title,
      }).catch(() => null)
    }
    void reloadCategories()
    void reloadLibrary()
  }

  async function importWithSubtitleFile(): Promise<void> {
    const cues = await readSubtitleCues()
    if (cues) await finalizeImport(cues)
  }

  function importWithPasted(): void {
    try {
      void finalizeImport(parseSubtitleFile(pastedText))
    } catch (error) {
      setSheetError(error instanceof Error ? error.message : 'Those subtitles could not be read.')
    }
  }

  async function applySubtitles(cues: CaptionCue[]): Promise<void> {
    if (!profileId || !subsTarget) return
    try {
      await updateVideoDownloadCues(profileId, subsTarget.videoId, cues)
    } catch {
      setSheetError('Those subtitles could not be saved with this video.')
      return
    }
    setSubsTarget(null)
    setSubsPasting(false)
    setSubdlInSubs(false)
    setPastedText('')
    setSheetError(null)
    await reload()
  }

  async function subsWithSubtitleFile(): Promise<void> {
    const cues = await readSubtitleCues()
    if (cues) await applySubtitles(cues)
  }

  function subsWithPasted(): void {
    try {
      const cues = parseSubtitleFile(pastedText)
      void applySubtitles(cues)
    } catch (error) {
      setSheetError(error instanceof Error ? error.message : 'Those subtitles could not be read.')
    }
  }

  async function confirmDelete(): Promise<void> {
    if (!profileId || !pendingDelete || deleting) return
    setDeleting(true)
    try {
      const videoId = pendingDelete.videoId
      await removeDownload(profileId, videoId)
      // The file and row are gone; forget its layout/sync too so a later file
      // with the same name starts from defaults.
      await clearSubtitleLayout(videoId).catch(() => undefined)
      await clearSubtitleSync(videoId).catch(() => undefined)
      setPendingDelete(null)
      await reload()
    } finally {
      setDeleting(false)
    }
  }

  function openPlayer(row: VideoDownload): void {
    mini.close()
    setPlaying(row)
    setPlayNonce((value) => value + 1)
  }

  if (playing) {
    const playingCategoryId =
      playing.categoryId ??
      library.find((group) => group.id === playing.groupId)?.categoryId ??
      null
    const target: PlayerTarget = {
      // The file's category + custom name become the shelf: words learned
      // here file into that category, in a section named after the video.
      shelf: {
        groupId: playing.groupId ?? null,
        categoryId: playingCategoryId,
        title: playing.title,
      },
      video: {
        videoId: playing.videoId,
        title: playing.title,
        channelId: playing.channelId,
        channelTitle: playing.channelTitle || 'Your file',
        channelAvatarUrl: null,
        thumbnailUrl: playing.thumbnailUrl || '',
        durationText: playing.durationSeconds
          ? formatSeconds(playing.durationSeconds)
          : null,
        durationSeconds: playing.durationSeconds,
        viewCountText: null,
        publishedText: null,
        publishedAt: null,
      },
      resumeSeconds: playing.positionSeconds,
      download: playing,
    }
    return (
      <WatchPlayerView
        key={`${playing.id}:${playNonce}`}
        target={target}
        library={library}
        onBack={() => {
          setPlaying(null)
          // The player flushes its resume position on unmount; reload just
          // after that write lands so the list shows the fresh spot.
          setTimeout(() => void reload(), 700)
        }}
        onOpenChannel={() => router.navigate('/watch')}
        onOpenPlaylist={() => router.navigate('/watch')}
        onOpenLibrary={() => router.navigate('/library')}
        onOpenSearch={() => router.navigate('/watch')}
        onHistoryChanged={() => undefined}
        onMinimize={(session) => {
          mini.minimize(session)
          setPlaying(null)
          setTimeout(() => void reload(), 700)
        }}
      />
    )
  }

  // Rows grouped under their category (uncategorised last, headings only
  // once categories are actually in use).
  const groupedRows: { key: string; label: string; rows: VideoDownload[] }[] = []
  for (const row of rows) {
    const key = row.categoryId ?? row.groupId ?? '__none__'
    const label = categoryNameFor(row) ?? 'Uncategorized'
    const group = groupedRows.find((entry) => entry.key === key)
    if (group) group.rows.push(row)
    else groupedRows.push({ key, label, rows: [row] })
  }
  groupedRows.sort((a, b) => {
    if (a.key === '__none__') return 1
    if (b.key === '__none__') return -1
    return a.label.localeCompare(b.label)
  })
  const orderedRows = groupedRows.flatMap((group) => group.rows)
  const showGroupHeadings =
    groupedRows.length > 1 || groupedRows.some((group) => group.key !== '__none__')

  return (
    <Page background>
      <PageHeader title="Local videos" />
      <View style={{ marginTop: 16, gap: 14 }}>
        <View style={styles.summary}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <AppText size="sm" muted>
              {rows.length > 0
                ? `${rows.length} video${rows.length === 1 ? '' : 's'} · ${formatBytes(totalBytes)} · paths, subtitles and settings are remembered`
                : 'Videos you import stay on this phone with their subtitles and settings.'}
            </AppText>
          </View>
          <Button
            title="Add a video"
            small
            variant="primary"
            icon={<Plus size={14} weight="bold" />}
            onPress={() => void pickVideo()}
          />
        </View>

        {localJobs.map((job) => {
          const stopped = job.phase === 'paused' || job.phase === 'error'
          const failed = stopped && !!job.error
          return (
            <View
              key={job.key}
              style={[
                styles.jobCard,
                {
                  backgroundColor: theme.colors.surface,
                  borderColor: failed ? theme.colors.warningStrong : theme.colors.border,
                  borderRadius: theme.radius.card,
                },
              ]}
            >
              <View style={styles.jobHead}>
                <View
                  style={[
                    styles.jobIcon,
                    {
                      backgroundColor: failed
                        ? theme.colors.warningSoft
                        : theme.colors.accentSoft,
                    },
                  ]}
                >
                  {failed ? (
                    <WarningCircle size={20} weight="fill" color={theme.colors.warningStrong} />
                  ) : (
                    <CloudArrowDown size={20} weight="bold" color={theme.colors.accentStrong} />
                  )}
                </View>
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <AppText size="sm" weight="600" numberOfLines={2}>
                    {job.video.title}
                  </AppText>
                  <AppText
                    size="xs"
                    muted
                    selectable={failed}
                    color={failed ? theme.colors.warningStrong : undefined}
                  >
                    {failed
                      ? (job.error ?? 'Saving failed.')
                      : stopped
                        ? job.totalBytes > 0
                          ? `Paused · ${formatBytes(job.totalBytes)} kept — resume it any time.`
                          : 'Paused — resume it any time.'
                        : job.phase === 'queued'
                          ? 'In the download queue…'
                          : 'Keeping this file on the phone…'}
                  </AppText>
                </View>
                <IconButton
                  accessibilityLabel={stopped ? 'Discard this import' : 'Cancel saving'}
                  icon={<X size={15} color={theme.colors.textMuted} />}
                  onPress={() => cancelDownload(job.userId, job.video.videoId)}
                />
              </View>
              {job.totalBytes > 0 ? (
                <View style={{ height: 5, borderRadius: 999, overflow: 'hidden', backgroundColor: theme.colors.surface2 }}>
                  <View
                    style={{
                      height: 5,
                      borderRadius: 999,
                      width: `${Math.max(2, Math.round(jobPercent(job) * 100))}%`,
                      backgroundColor: failed ? theme.colors.warningStrong : theme.colors.accent,
                    }}
                  />
                </View>
              ) : null}
              {stopped ? (
                <View style={styles.cardActions}>
                  <Button
                    title="Resume"
                    small
                    variant="primary"
                    icon={<Play size={14} weight="fill" />}
                    onPress={() => resumeDownload(job.userId, job.video.videoId)}
                  />
                </View>
              ) : job.phase !== 'queued' ? (
                <View style={styles.cardActions}>
                  <Button
                    title="Pause"
                    small
                    variant="outline"
                    icon={<Pause size={14} weight="fill" />}
                    onPress={() => pauseDownload(job.userId, job.video.videoId)}
                  />
                </View>
              ) : null}
            </View>
          )
        })}

        {!loaded && rows.length === 0 && localJobs.length === 0 ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <ActivityIndicator size="small" color={theme.colors.accent} />
            <AppText size="sm" muted>
              Reading local videos…
            </AppText>
          </View>
        ) : null}

        {loaded && rows.length === 0 && localJobs.length === 0 ? (
          <WatchEmpty
            icon={<VideoCamera size={28} color={theme.colors.textMuted} weight="bold" />}
            title="No local videos yet"
          >
            <AppText size="sm" muted style={{ marginTop: 4, textAlign: 'center' }}>
              Import a video file and its subtitles. Everything is remembered for next time.
            </AppText>
            <View style={{ marginTop: 10 }}>
              <Button
                title="Add a video"
                small
                variant="primary"
                icon={<Plus size={14} weight="bold" />}
                onPress={() => void pickVideo()}
              />
            </View>
          </WatchEmpty>
        ) : null}

        {orderedRows.map((row) => {
          const categoryName = categoryNameFor(row)
          const groupLabel =
            groupedRows.find((group) => group.rows[0]?.id === row.id)?.label ?? null
          return (
            <Fragment key={row.id}>
              {showGroupHeadings && groupLabel ? (
                <AppText
                  size="xs"
                  weight="700"
                  muted
                  style={{ letterSpacing: 0.9, textTransform: 'uppercase', marginTop: 6 }}
                >
                  {groupLabel}
                </AppText>
              ) : null}
              <View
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
                accessibilityLabel={`Play ${row.title}`}
                onPress={() => openPlayer(row)}
                style={styles.thumb}
              >
                {row.thumbnailUrl ? (
                  <Image
                    source={{ uri: row.thumbnailUrl }}
                    style={styles.thumbImage}
                    contentFit="cover"
                    transition={120}
                  />
                ) : (
                  <View
                    style={[
                      styles.thumbImage,
                      styles.thumbFallback,
                      { backgroundColor: theme.colors.surface2 },
                    ]}
                  >
                    <VideoCamera size={22} weight="fill" color={theme.colors.textMuted} />
                  </View>
                )}
                <View style={styles.thumbPlay}>
                  <Play size={13} weight="fill" color="#fff" />
                </View>
                {row.durationSeconds ? (
                  <View style={styles.thumbDuration}>
                    <AppText size="xs" weight="700" color="#fff">
                      {formatSeconds(row.durationSeconds)}
                    </AppText>
                  </View>
                ) : null}
              </Pressable>
              <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Play ${row.title}`}
                  onPress={() => openPlayer(row)}
                >
                  <AppText size="sm" weight="700" numberOfLines={2}>
                    {row.title}
                  </AppText>
                </Pressable>
                <AppText size="xs" muted numberOfLines={1}>
                  Your file
                  {row.fileSize ? ` · ${formatBytes(row.fileSize)}` : ''}
                </AppText>
                <View style={styles.metaRow}>
                  {categoryName ? <Meta label={categoryName} theme={theme} /> : null}
                  <Meta
                    label={
                      row.cues.length > 0
                        ? `${row.cues.length} subtitle cue${row.cues.length === 1 ? '' : 's'}`
                        : 'No subtitles'
                    }
                    theme={theme}
                  />
                  {row.positionSeconds > 5 ? (
                    <Meta label={`Resume ${formatSeconds(row.positionSeconds)}`} theme={theme} />
                  ) : null}
                </View>
              </View>
              <IconButton
                accessibilityLabel={`Delete ${row.title}`}
                icon={<Trash size={16} color={theme.colors.textMuted} />}
                onPress={() => setPendingDelete(row)}
              />
            </View>
            <View style={styles.cardActions}>
              <Button
                title={row.positionSeconds > 5 ? 'Resume' : 'Play'}
                small
                variant="primary"
                icon={<Play size={14} weight="fill" />}
                onPress={() => openPlayer(row)}
              />
              <Button
                title="Subtitles"
                small
                variant="outline"
                icon={<Subtitles size={14} weight="bold" />}
                onPress={() => {
                  setSheetError(null)
                  setSubsPasting(false)
                  setSubdlInSubs(false)
                  setPastedText('')
                  setSubsTarget(row)
                }}
              />
              <Button
                title="Edit"
                small
                variant="outline"
                icon={<PencilSimple size={14} weight="bold" />}
                onPress={() => openEdit(row)}
              />
            </View>
              </View>
            </Fragment>
          )
        })}
      </View>

      <Sheet
        visible={pendingImport !== null}
        onClose={() => {
          // Dismissing before the import starts: drop the staged copy so a
          // cancelled pick never leaves an orphan file behind. The copy may
          // still be running — delete its file once it settles.
          const staged = stagedCopyRef.current
          stagedCopyRef.current = null
          if (staged) {
            void staged
              .then((file) => deleteDownloadedFile(file.uri))
              .catch(() => undefined)
          } else if (pendingImport) {
            deleteDownloadedFile(pendingImport.uri)
          }
          setPendingImport(null)
          setImportPasting(false)
          setSubdlInImport(false)
          setPastedText('')
          setSheetError(null)
        }}
        title="Name, category & subtitles"
        description={pendingImport?.name}
        height={importPasting || subdlInImport ? 92 : 82}
      >
        <View style={{ gap: 10 }}>
          <Input
            label="Video name"
            value={importTitle}
            onChangeText={setImportTitle}
            placeholder="Give this video your own name"
            maxLength={120}
          />
          <Select
            label="Category"
            value={importCategoryId}
            options={categoryOptions()}
            onChange={setImportCategoryId}
          />
          {importCategoryId === NEW_CATEGORY ? (
            <Input
              label="New category name"
              value={importNewCategory}
              onChangeText={setImportNewCategory}
              placeholder="e.g. Nachrichten"
              maxLength={60}
            />
          ) : null}
          <AppText size="xs" muted>
            Words you save from this video will go into that category, in a section named after
            the video.
          </AppText>
          {sheetError ? (
            <AppText size="sm" color={theme.colors.warningStrong}>
              {sheetError}
            </AppText>
          ) : null}
          {subdlInImport && pendingImport ? (
            <SubdlSubtitlePicker
              initialQuery={importTitle.trim() || stripExtension(pendingImport.name)}
              fileName={pendingImport.name}
              onPick={(cues) => finalizeImport(cues)}
              onBack={() => setSubdlInImport(false)}
            />
          ) : importPasting ? (
            <>
              <TextArea
                label="Subtitles (.vtt or .srt text)"
                value={pastedText}
                onChangeText={setPastedText}
                placeholder={'WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nHallo Welt'}
                minHeight={130}
              />
              <Button
                title="Use pasted subtitles"
                variant="primary"
                full
                disabled={!pastedText.trim()}
                onPress={importWithPasted}
              />
              <Button
                title="Back"
                variant="ghost"
                full
                onPress={() => {
                  setImportPasting(false)
                  setSheetError(null)
                }}
              />
            </>
          ) : (
            <>
              <Button
                title="Choose subtitle file"
                variant="primary"
                full
                icon={<Subtitles size={16} weight="bold" />}
                onPress={() => void importWithSubtitleFile()}
              />
              <Button
                title="Find German subtitles on SubDL"
                variant="outline"
                full
                icon={<CloudArrowDown size={16} weight="bold" />}
                onPress={() => {
                  setSheetError(null)
                  setSubdlInImport(true)
                }}
              />
              <Button
                title="Paste subtitles"
                variant="outline"
                full
                onPress={() => {
                  setSheetError(null)
                  setImportPasting(true)
                }}
              />
              <Button
                title="Start without subtitles"
                variant="ghost"
                full
                onPress={() => void finalizeImport([])}
              />
            </>
          )}
        </View>
      </Sheet>

      <Sheet
        visible={subsTarget !== null}
        onClose={() => {
          setSubsTarget(null)
          setSubsPasting(false)
          setSubdlInSubs(false)
          setPastedText('')
          setSheetError(null)
        }}
        title="Subtitles"
        description={
          subsTarget
            ? subsTarget.cues.length > 0
              ? `${subsTarget.title} · ${subsTarget.cues.length} cues saved with this video`
              : `${subsTarget.title} · no subtitles attached yet`
            : undefined
        }
        height={subsPasting || subdlInSubs ? 92 : 60}
      >
        <View style={{ gap: 10 }}>
          {sheetError ? (
            <AppText size="sm" color={theme.colors.warningStrong}>
              {sheetError}
            </AppText>
          ) : null}
          {subdlInSubs ? (
            <SubdlSubtitlePicker
              initialQuery={subsTarget?.title ?? ''}
              onPick={(cues) => applySubtitles(cues)}
              onBack={() => setSubdlInSubs(false)}
            />
          ) : subsPasting ? (
            <>
              <TextArea
                label="Subtitles (.vtt or .srt text)"
                value={pastedText}
                onChangeText={setPastedText}
                placeholder={'WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nHallo Welt'}
                minHeight={130}
              />
              <Button
                title="Use pasted subtitles"
                variant="primary"
                full
                disabled={!pastedText.trim()}
                onPress={subsWithPasted}
              />
              <Button
                title="Back"
                variant="ghost"
                full
                onPress={() => {
                  setSubsPasting(false)
                  setSheetError(null)
                }}
              />
            </>
          ) : (
            <>
              <Button
                title="Choose subtitle file"
                variant="primary"
                full
                icon={<Subtitles size={16} weight="bold" />}
                onPress={() => void subsWithSubtitleFile()}
              />
              <Button
                title="Find German subtitles on SubDL"
                variant="outline"
                full
                icon={<CloudArrowDown size={16} weight="bold" />}
                onPress={() => {
                  setSheetError(null)
                  setSubdlInSubs(true)
                }}
              />
              <Button
                title="Paste subtitles"
                variant="outline"
                full
                onPress={() => {
                  setSheetError(null)
                  setSubsPasting(true)
                }}
              />
              <Button
                title="Remove subtitles"
                variant="outline"
                full
                disabled={!subsTarget || subsTarget.cues.length === 0}
                onPress={() => void applySubtitles([])}
              />
            </>
          )}
        </View>
      </Sheet>

      <Sheet
        visible={editTarget !== null}
        onClose={() => {
          setEditTarget(null)
          setEditError(null)
        }}
        title="Name & category"
        description="Words saved from now on file into this category, in a section named after the video. Words already saved keep their section."
        height={78}
      >
        <View style={{ gap: 10 }}>
          <Input
            label="Video name"
            value={editTitle}
            onChangeText={setEditTitle}
            placeholder="Give this video your own name"
            maxLength={120}
          />
          <Select
            label="Category"
            value={editCategoryId}
            options={categoryOptions()}
            onChange={setEditCategoryId}
          />
          {editCategoryId === NEW_CATEGORY ? (
            <Input
              label="New category name"
              value={editNewCategory}
              onChangeText={setEditNewCategory}
              placeholder="e.g. Nachrichten"
              maxLength={60}
            />
          ) : null}
          {editError ? (
            <AppText size="sm" color={theme.colors.warningStrong}>
              {editError}
            </AppText>
          ) : null}
          <Button
            title={editBusy ? 'Saving…' : 'Save'}
            variant="primary"
            full
            disabled={!editTitle.trim() || editBusy}
            onPress={() => void saveEdit()}
          />
          <Button
            title="Cancel"
            variant="ghost"
            full
            onPress={() => {
              setEditTarget(null)
              setEditError(null)
            }}
          />
        </View>
      </Sheet>

      <Dialog
        visible={pendingDelete !== null}
        onClose={() => setPendingDelete(null)}
        title="Delete this local video?"
        description={
          pendingDelete
            ? `“${pendingDelete.title}”, its subtitle track and its saved settings will be removed from this phone.`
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
    </Page>
  )
}

function Meta({ label, theme }: { label: string; theme: Theme }) {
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
  jobCard: { borderWidth: 1, padding: 12, gap: 9 },
  jobHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 9 },
  jobIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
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
  cardActions: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
})

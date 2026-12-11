import { DownloadTask, File, type DownloadPauseState } from 'expo-file-system'

/**
 * Resilient file transfer for watch downloads.
 *
 * `File.downloadFileAsync` gives up when the socket stalls for a minute. That is
 * fine for a thumbnail, but a 1440p track is >100 MB and YouTube throttles DASH
 * URLs, so the transfer regularly dies half way. This helper watches progress,
 * pauses the native task before its read timeout fires, and resumes from the
 * bytes already on disk with an HTTP Range request.
 */

export interface TransferProgress {
  bytesWritten: number
  totalBytes: number
}

export interface TransferOptions {
  url: string
  destination: File
  headers?: Record<string, string>
  signal: AbortSignal
  onProgress?: (progress: TransferProgress) => void
  /**
   * A pause state from an earlier, interrupted attempt (persisted by the
   * download queue). When set, the transfer continues from the bytes already
   * in `destination` instead of starting at zero.
   */
  initialPauseState?: DownloadPauseState | null
  /**
   * Receives the newest pause state whenever the transfer pauses or is about
   * to fail, so the caller can persist it and resume later — even after the
   * app restarts. Best-effort on platforms whose state is offset-based.
   */
  onPauseState?: (state: DownloadPauseState | null) => void
}

/** No progress for this long means the connection is dead, not just slow. */
const STALL_TIMEOUT_MS = 20_000
const WATCHDOG_INTERVAL_MS = 4_000
/** Enough resumes for a very long track on a flaky connection. */
const MAX_RESUMES = 16
/** A hard network error cannot be resumed, so restart the transfer instead. */
const MAX_RESTARTS = 2

function abortError(): Error {
  const error = new Error('Download cancelled.')
  error.name = 'AbortError'
  return error
}

/** The native error embeds the HTTP status, e.g. "… HTTP 403". */
function httpStatusOf(error: unknown): number | null {
  if (!(error instanceof Error)) return null
  const match = /\bHTTP (\d{3})\b/i.exec(error.message)
  return match ? Number(match[1]) : null
}

export async function downloadWithResume({
  url,
  destination,
  headers,
  signal,
  onProgress,
  initialPauseState,
  onPauseState,
}: TransferOptions): Promise<File> {
  let resumeState: DownloadPauseState | null = initialPauseState ?? null
  // A resume state whose partial file vanished (OS cache sweep, manual
  // cleanup) is useless — its offset would skip bytes that are not on disk.
  if (resumeState) {
    try {
      if (!destination.exists || (destination.info().size ?? 0) === 0) resumeState = null
    } catch {
      resumeState = null
    }
  }
  let resumes = 0
  let restarts = 0
  let lastError: unknown = null
  let lastBytes = 0

  /**
   * Hands the newest resumable state to the caller before this transfer
   * gives up, so the partial file can be continued later. Prefers the
   * task's own savable state; falls back to a synthesized offset state from
   * the bytes on disk (valid where resume data is just an offset).
   */
  function emitPauseState(task: DownloadTask): void {
    if (!onPauseState) return
    try {
      if (task.state === 'paused') {
        onPauseState(task.savable())
        return
      }
    } catch {
      /* fall through to the synthesized state */
    }
    try {
      const size = destination.exists ? (destination.info().size ?? lastBytes) : lastBytes
      onPauseState({
        url,
        fileUri: destination.uri,
        isDirectory: false,
        headers,
        resumeData: String(size),
      })
    } catch {
      /* persisting the resume state is best-effort */
    }
  }

  for (;;) {
    if (signal.aborted) throw abortError()

    let lastActivity = Date.now()
    const handleProgress = (progress: TransferProgress) => {
      lastActivity = Date.now()
      lastBytes = progress.bytesWritten
      onProgress?.(progress)
    }

    const task: DownloadTask = resumeState
      ? DownloadTask.fromSavable(resumeState, { headers, signal, onProgress: handleProgress })
      : File.createDownloadTask(url, destination, { headers, signal, onProgress: handleProgress })

    // Pausing keeps the bytes written so far and stores a resume offset. Doing
    // it before the native read timeout turns a dead socket into a Range
    // request instead of a failed download.
    const watchdog = setInterval(() => {
      if (task.state !== 'active') return
      if (Date.now() - lastActivity < STALL_TIMEOUT_MS) return
      lastActivity = Date.now()
      try {
        task.pause()
      } catch {
        // The task settled between the state check and the pause.
      }
    }, WATCHDOG_INTERVAL_MS)

    // Captured before the finally block releases the task: savable() is only
    // valid while paused, and the release must not come first.
    let pausedState: DownloadPauseState | null = null
    try {
      const result = resumeState ? await task.resumeAsync() : await task.downloadAsync()
      if (result) return result
      if (task.state === 'paused') {
        try {
          pausedState = task.savable()
        } catch {
          pausedState = null
        }
      }
    } catch (error) {
      if (signal.aborted) {
        // Paused/cancelled by the caller: hand back the newest resume state
        // so the partial file can be continued later.
        emitPauseState(task)
        throw abortError()
      }
      lastError = error
      const status = httpStatusOf(error)
      // A refused URL does not become valid by asking again. The one exception
      // is a paused transfer: only its open-ended Range request may have been
      // rejected, so a fresh attempt from zero can still succeed.
      if (status === 403 || status === 410) {
        if (!resumeState || restarts >= MAX_RESTARTS) {
          emitPauseState(task)
          throw error
        }
        restarts += 1
        resumeState = null
        continue
      }
      if (restarts >= MAX_RESTARTS) {
        emitPauseState(task)
        throw error
      }
      // A failed task cannot be resumed; the next attempt starts from zero.
      restarts += 1
      resumeState = null
      continue
    } finally {
      clearInterval(watchdog)
      try {
        task.release()
      } catch {
        // Best-effort native cleanup.
      }
    }

    // The watchdog paused the transfer, so continue from the bytes on disk.
    resumes += 1
    if (resumes > MAX_RESUMES) {
      if (pausedState) onPauseState?.(pausedState)
      else emitPauseState(task)
      throw lastError ?? new Error('The download kept stalling. Try a lower quality.')
    }
    resumeState =
      pausedState ??
      (() => {
        try {
          return task.state === 'paused' ? task.savable() : null
        } catch {
          return null
        }
      })()
    if (resumeState) onPauseState?.(resumeState)
  }
}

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
}: TransferOptions): Promise<File> {
  let resumeState: DownloadPauseState | null = null
  let resumes = 0
  let restarts = 0
  let lastError: unknown = null

  for (;;) {
    if (signal.aborted) throw abortError()

    let lastActivity = Date.now()
    const handleProgress = (progress: TransferProgress) => {
      lastActivity = Date.now()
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

    try {
      const result = resumeState ? await task.resumeAsync() : await task.downloadAsync()
      if (result) return result
    } catch (error) {
      if (signal.aborted) throw abortError()
      lastError = error
      const status = httpStatusOf(error)
      // A refused URL does not become valid by asking again. The one exception
      // is a paused transfer: only its open-ended Range request may have been
      // rejected, so a fresh attempt from zero can still succeed.
      if (status === 403 || status === 410) {
        if (!resumeState || restarts >= MAX_RESTARTS) throw error
        restarts += 1
        resumeState = null
        continue
      }
      if (restarts >= MAX_RESTARTS) throw error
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
      throw lastError ?? new Error('The download kept stalling. Try a lower quality.')
    }
    resumeState = task.savable()
  }
}

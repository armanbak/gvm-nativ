import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react'
import type { CaptionCue, YoutubeVideoSummary } from '@wortschatz/shared'
import type { VideoDownload } from '@/lib/downloads'

/**
 * A minimized ("cast") playback session that lives above whichever screen
 * the reader is on. The full player hands its current video over here when
 * minimized (button tap, or leaving the tab mid-playback); the overlay runs
 * a lightweight player from the same position. Expanding hands the position
 * back to the Watch screen, which reopens the full player there.
 */
export interface MiniPlayerSession {
  kind: 'youtube' | 'file' | 'audio'
  /** YouTube video id (kind=youtube) or download videoId (kind=file). */
  videoId: string
  title: string
  /** Snapshot for reopening the full YouTube player. */
  video?: YoutubeVideoSummary | null
  /** Media URI for file playback (offline download copy). */
  fileUri?: string | null
  /** Offline row snapshot, so expanding can restore shelf/resume/download. */
  download?: VideoDownload | null
  /** Subtitle cues for a picked-file cast with no downloads row. */
  cues?: CaptionCue[]
  startSeconds: number
  playing: boolean
  nonce: number
  /** Latest position reported by the mini player (mutable, not state). */
  positionRef: RefObject<number>
  /** Latest known duration (mutable, not state). */
  durationRef: RefObject<number>
}

export interface MiniPlayerExpandRequest {
  session: MiniPlayerSession
  startSeconds: number
  nonce: number
}

interface MiniPlayerContextValue {
  session: MiniPlayerSession | null
  pendingExpand: MiniPlayerExpandRequest | null
  minimize: (session: Omit<MiniPlayerSession, 'positionRef' | 'durationRef'>) => void
  expand: () => void
  close: () => void
  setPlaying: (playing: boolean) => void
  clearPendingExpand: () => void
}

const MiniPlayerContext = createContext<MiniPlayerContextValue | null>(null)

export function MiniPlayerProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<MiniPlayerSession | null>(null)
  const [pendingExpand, setPendingExpand] = useState<MiniPlayerExpandRequest | null>(null)
  // Mirrors `session` for use inside callbacks: reading it must never happen
  // inside a state updater (updaters can run twice / be discarded, which used
  // to lose or duplicate the expand request after the session was cleared).
  const sessionRef = useRef<MiniPlayerSession | null>(null)
  useEffect(() => {
    sessionRef.current = session
  }, [session])

  const minimize = useCallback(
    (next: Omit<MiniPlayerSession, 'positionRef' | 'durationRef'>) => {
      setSession({
        ...next,
        positionRef: { current: next.startSeconds },
        durationRef: { current: 0 },
      })
    },
    [],
  )

  const expand = useCallback(() => {
    const current = sessionRef.current
    if (!current) return
    setPendingExpand({
      session: current,
      startSeconds: current.positionRef.current,
      nonce: Date.now(),
    })
    setSession(null)
  }, [])

  const close = useCallback(() => {
    setSession(null)
  }, [])

  const setPlaying = useCallback((playing: boolean) => {
    setSession((current) =>
      current && current.playing !== playing ? { ...current, playing } : current,
    )
  }, [])

  const clearPendingExpand = useCallback(() => {
    setPendingExpand(null)
  }, [])

  const value = useMemo(
    () => ({
      session,
      pendingExpand,
      minimize,
      expand,
      close,
      setPlaying,
      clearPendingExpand,
    }),
    [session, pendingExpand, minimize, expand, close, setPlaying, clearPendingExpand],
  )

  return <MiniPlayerContext.Provider value={value}>{children}</MiniPlayerContext.Provider>
}

export function useMiniPlayer(): MiniPlayerContextValue {
  const context = useContext(MiniPlayerContext)
  if (!context) throw new Error('useMiniPlayer must be used inside MiniPlayerProvider')
  return context
}

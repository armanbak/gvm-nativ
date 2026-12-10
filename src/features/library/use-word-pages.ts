import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { StoredWord } from '@wortschatz/shared'
import { listWords, type WordListQuery } from '@/lib/words'

interface PagesState {
  words: StoredWord[]
  nextCursor: string | null
  total: number | null
  loading: boolean
  fetchingMore: boolean
  error: string | null
}

const EMPTY: PagesState = {
  words: [],
  nextCursor: null,
  total: null,
  loading: true,
  fetchingMore: false,
  error: null,
}

const LOAD_ALL_PAGE_SIZE = 200
/** Absolute safety net: 50 full pages (10k words) is far beyond any real library. */
const MAX_LOAD_ALL_PAGES = 50

function dedupe(words: StoredWord[]): StoredWord[] {
  const seen = new Set<string>()
  const out: StoredWord[] = []
  for (const word of words) {
    if (seen.has(word.id)) continue
    seen.add(word.id)
    out.push(word)
  }
  return out
}

export interface LoadAllResult {
  /** True when the query changed, a reset landed, or another drain was running. */
  cancelled: boolean
  /** True when the 10k-word safety net stopped the drain early. */
  truncated: boolean
  /**
   * Every word drained, deduped. Callers select from this — never from a
   * render-time snapshot, which may still hold the pre-load page.
   */
  words: StoredWord[]
}

const CANCELLED: LoadAllResult = { cancelled: true, truncated: false, words: [] }

/**
 * Paged local word list: resets on query changes, keeps pages on load more.
 *
 * Mirrors the web useWordPages contract: a background refetch never shrinks a
 * drained ("load all") list back to page one, only one drain runs at a time,
 * and a plain refetch does not cancel work in flight — only a query change or
 * an explicit reset does. That is what made native select-all flaky: the old
 * fetchFirst bumped the generation on every refetch (e.g. the sync-version
 * bump right after entering the library), silently aborting the drain's
 * state update mid-flight.
 */
export function useWordPages(
  userId: string | undefined,
  query: WordListQuery,
  pageSize: number,
  version = 0,
) {
  const key = JSON.stringify(query)
  // The caller usually passes an inline object. Derive a stable query from
  // its serialised key so the callbacks only change when the filters do.
  const stableQuery = useMemo(() => JSON.parse(key) as WordListQuery, [key])
  const [state, setState] = useState<PagesState>(EMPTY)
  const [loadingAll, setLoadingAll] = useState(false)
  const [loadedAllKey, setLoadedAllKey] = useState<string | null>(null)
  const generation = useRef(0)
  const fetchSeq = useRef(0)
  const cursorRef = useRef<string | null>(null)
  const loadingAllRef = useRef(false)
  const loadedAllKeyRef = useRef<string | null>(null)

  const markLoadedAll = useCallback((value: string | null) => {
    loadedAllKeyRef.current = value
    setLoadedAllKey(value)
  }, [])

  const fetchFirst = useCallback(async () => {
    if (!userId) return
    const mine = generation.current
    const seq = ++fetchSeq.current
    setState((current) => ({
      ...current,
      loading: current.words.length === 0,
      fetchingMore: current.words.length > 0,
      error: null,
    }))
    try {
      const page = await listWords(userId, { ...stableQuery, limit: pageSize, offset: 0 })
      if (mine !== generation.current || seq !== fetchSeq.current) return
      // A drained list stays drained: a background refetch of page one must
      // not shrink it back. reset() clears this once the list truly changes.
      if (loadedAllKeyRef.current === key) {
        setState((current) => ({ ...current, loading: false, fetchingMore: false, total: page.total }))
        return
      }
      cursorRef.current = page.nextCursor
      setState({
        words: page.words,
        nextCursor: page.nextCursor,
        total: page.total,
        loading: false,
        fetchingMore: false,
        error: null,
      })
    } catch {
      if (mine !== generation.current || seq !== fetchSeq.current) return
      setState((current) => ({
        ...current,
        loading: false,
        fetchingMore: false,
        error: 'Could not load your words.',
      }))
    }
  }, [userId, stableQuery, pageSize, key])

  // A new query abandons everything in flight: bump the generation so a slow
  // page-one fetch or a loadAll drain from the old filters can never merge
  // into the new list, and forget any drained state.
  useEffect(() => {
    generation.current += 1
    loadingAllRef.current = false
    loadedAllKeyRef.current = null
    cursorRef.current = null
    const timer = setTimeout(() => {
      setLoadingAll(false)
      setLoadedAllKey(null)
      setState(EMPTY)
      void fetchFirst()
    }, 0)
    return () => clearTimeout(timer)
  }, [fetchFirst])

  // A sync pull bumped the version: refetch the pages already on screen.
  useEffect(() => {
    if (version === 0) return
    cursorRef.current = null
    const timer = setTimeout(() => void fetchFirst(), 0)
    return () => clearTimeout(timer)
  }, [version, fetchFirst])

  const loadMore = useCallback(async () => {
    if (!userId || !cursorRef.current) return
    if (loadingAllRef.current || loadedAllKeyRef.current === key) return
    const offset = Number(cursorRef.current)
    const mine = generation.current
    setState((current) => ({ ...current, fetchingMore: true, error: null }))
    try {
      const page = await listWords(userId, { ...stableQuery, limit: pageSize, offset })
      if (mine !== generation.current) return
      cursorRef.current = page.nextCursor
      setState((current) => {
        const known = new Set(current.words.map((word) => word.id))
        return {
          ...current,
          words: [...current.words, ...page.words.filter((word) => !known.has(word.id))],
          nextCursor: page.nextCursor,
          total: page.total,
          fetchingMore: false,
        }
      })
    } catch {
      if (mine !== generation.current) return
      setState((current) => ({
        ...current,
        fetchingMore: false,
        error: 'Could not load more words.',
      }))
    }
  }, [userId, stableQuery, pageSize, key])

  const loadAll = useCallback(async (): Promise<LoadAllResult> => {
    if (!userId) return CANCELLED
    if (loadingAllRef.current) return CANCELLED
    const mine = ++generation.current
    loadingAllRef.current = true
    setLoadingAll(true)
    setState((current) => ({ ...current, fetchingMore: true, error: null }))
    try {
      const acc: StoredWord[] = []
      let offset = 0
      let total: number | null = null
      let truncated = false
      for (let round = 0; round < MAX_LOAD_ALL_PAGES; round += 1) {
        if (generation.current !== mine) return CANCELLED
        const page = await listWords(userId, {
          ...stableQuery,
          limit: LOAD_ALL_PAGE_SIZE,
          offset,
        })
        if (generation.current !== mine) return CANCELLED
        acc.push(...page.words)
        total = page.total
        // A cursor that never advances (or an empty page that claims more)
        // would loop forever on a broken page.
        if (!page.nextCursor || Number(page.nextCursor) === offset || page.words.length === 0) break
        offset = Number(page.nextCursor)
        if (round === MAX_LOAD_ALL_PAGES - 1) truncated = true
      }
      if (generation.current !== mine) return CANCELLED
      const drained = dedupe(acc)
      cursorRef.current = null
      markLoadedAll(key)
      setState({
        words: drained,
        nextCursor: null,
        total,
        loading: false,
        fetchingMore: false,
        error: null,
      })
      return { cancelled: false, truncated, words: drained }
    } catch (error) {
      if (generation.current === mine) {
        setState((current) => ({
          ...current,
          fetchingMore: false,
          error: 'Could not load all words.',
        }))
      }
      throw error
    } finally {
      if (generation.current === mine) {
        loadingAllRef.current = false
        setLoadingAll(false)
      }
    }
  }, [userId, stableQuery, key, markLoadedAll])

  /** Back to page one — used after a change reshapes the list (save, delete). */
  const reset = useCallback(() => {
    generation.current += 1
    loadingAllRef.current = false
    setLoadingAll(false)
    markLoadedAll(null)
    cursorRef.current = null
    void fetchFirst()
  }, [fetchFirst, markLoadedAll])

  const patchWords = useCallback(
    (ids: string[], patch: (word: StoredWord) => StoredWord) => {
      const set = new Set(ids)
      setState((current) => ({
        ...current,
        words: current.words.map((word) => (set.has(word.id) ? patch(word) : word)),
      }))
    },
    [],
  )

  const removeWords = useCallback((ids: string[]) => {
    const set = new Set(ids)
    setState((current) => {
      const removed = current.words.filter((word) => set.has(word.id)).length
      return {
        ...current,
        words: current.words.filter((word) => !set.has(word.id)),
        total: current.total !== null ? Math.max(0, current.total - removed) : null,
      }
    })
  }, [])

  const hasMore = loadedAllKey === key ? false : state.nextCursor !== null
  return useMemo(
    () => ({
      ...state,
      hasMore,
      isLoadingAll: loadingAll,
      refetch: fetchFirst,
      reset,
      loadMore,
      loadAll,
      patchWords,
      removeWords,
    }),
    [state, hasMore, loadingAll, fetchFirst, reset, loadMore, loadAll, patchWords, removeWords],
  )
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { StoredWord } from '@wortschatz/shared'
import { listWords, type WordListQuery } from '@/lib/words'

interface PagesState {
  words: StoredWord[]
  nextCursor: string | null
  loading: boolean
  fetchingMore: boolean
  error: string | null
}

const EMPTY: PagesState = {
  words: [],
  nextCursor: null,
  loading: true,
  fetchingMore: false,
  error: null,
}

const LOAD_ALL_LIMIT = 10_000

/** Paged local word list: resets on query changes, keeps pages on load more. */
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
  const generation = useRef(0)
  const cursorRef = useRef<string | null>(null)

  const fetchFirst = useCallback(async () => {
    if (!userId) return
    const mine = ++generation.current
    setState((current) => ({
      ...current,
      loading: current.words.length === 0,
      fetchingMore: current.words.length > 0,
      error: null,
    }))
    try {
      const page = await listWords(userId, { ...stableQuery, limit: pageSize, offset: 0 })
      if (mine !== generation.current) return
      cursorRef.current = page.nextCursor
      setState({
        words: page.words,
        nextCursor: page.nextCursor,
        loading: false,
        fetchingMore: false,
        error: null,
      })
    } catch {
      if (mine !== generation.current) return
      setState((current) => ({
        ...current,
        loading: false,
        fetchingMore: false,
        error: 'Could not load your words.',
      }))
    }
  }, [userId, stableQuery, pageSize])

  useEffect(() => {
    cursorRef.current = null
    const timer = setTimeout(() => {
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
  }, [userId, stableQuery, pageSize])

  const loadAll = useCallback(async (): Promise<{ words: StoredWord[]; truncated: boolean }> => {
    if (!userId) return { words: [], truncated: false }
    const mine = ++generation.current
    setState((current) => ({ ...current, fetchingMore: true, error: null }))
    try {
      const all: StoredWord[] = []
      let offset = 0
      let truncated = false
      for (;;) {
        const page = await listWords(userId, { ...stableQuery, limit: 200, offset })
        all.push(...page.words)
        if (!page.nextCursor) break
        offset = Number(page.nextCursor)
        if (all.length >= LOAD_ALL_LIMIT) {
          truncated = true
          break
        }
      }
      if (mine !== generation.current) return { words: all, truncated }
      cursorRef.current = null
      setState({
        words: all,
        nextCursor: null,
        loading: false,
        fetchingMore: false,
        error: null,
      })
      return { words: all, truncated }
    } catch {
      if (mine === generation.current) {
        setState((current) => ({
          ...current,
          fetchingMore: false,
          error: 'Could not load all words.',
        }))
      }
      throw new Error('load failed')
    }
  }, [userId, stableQuery])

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
    setState((current) => ({
      ...current,
      words: current.words.filter((word) => !set.has(word.id)),
    }))
  }, [])

  const hasMore = state.nextCursor !== null
  return useMemo(
    () => ({
      ...state,
      hasMore,
      refetch: fetchFirst,
      reset: fetchFirst,
      loadMore,
      loadAll,
      patchWords,
      removeWords,
    }),
    [state, hasMore, fetchFirst, loadMore, loadAll, patchWords, removeWords],
  )
}

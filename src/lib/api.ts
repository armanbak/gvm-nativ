import { getDb } from './db'
import { readServerToken } from './server-token'

/**
 * Worker client. All AI, YouTube and sync traffic goes through the linked
 * Wortschatz server; the device never holds a Gemini key.
 */

export interface ServerConfig {
  baseUrl: string
  token: string | null
  userId: string | null
}

export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

/**
 * Every new profile is created pointing at this server. Choosing (or
 * creating) a sync account on it is a separate, explicit user step, so a
 * fresh profile has the address but no account linked yet.
 */
export const DEFAULT_SERVER_HOST = 'wortschatz.arm86bak.workers.dev'

/** Turns `example.com` into `https://example.com/api`, keeping a path prefix. */
export function normalizeServerUrl(input: string): string {
  let value = input.trim()
  if (!value) throw new Error('Enter your Wortschatz server address first.')
  if (!/^https?:\/\//i.test(value)) value = `https://${value}`
  value = value.replace(/\/+$/, '')
  if (!/\/api$/i.test(value)) value = `${value}/api`
  return value
}

/** Normalized default server address for new profiles. */
export const DEFAULT_SERVER_URL = normalizeServerUrl(DEFAULT_SERVER_HOST)

export async function serverConfig(profileId: string): Promise<ServerConfig | null> {
  const db = await getDb()
  const row = await db.getFirstAsync<{ server_url: string | null; server_user_id: string | null }>(
    'SELECT server_url, server_user_id FROM profiles WHERE id = ?',
    profileId,
  )
  // A default address alone is not a link: sync/AI need a chosen account.
  if (!row?.server_url || !row?.server_user_id) return null
  const token = await readServerToken(profileId)
  return { baseUrl: row.server_url, token, userId: row.server_user_id }
}

export async function apiFetch(
  profileId: string,
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  const config = await serverConfig(profileId)
  if (!config) {
    throw new ApiError(
      0,
      'not_linked',
      'Link your Wortschatz server in Settings before using AI or Watch.',
    )
  }
  const headers = new Headers(init.headers)
  if (!headers.has('content-type') && init.body) headers.set('content-type', 'application/json')
  headers.set('x-requested-with', 'wortschatz')
  if (config.token) headers.set('authorization', `Bearer ${config.token}`)
  const response = await fetch(`${config.baseUrl}${path}`, { ...init, headers })
  if (!response.ok) {
    let message = `The server answered ${response.status}.`
    let code = 'http_error'
    try {
      const body = (await response.json()) as { error?: { message?: string; code?: string } }
      message = body.error?.message ?? message
      code = body.error?.code ?? code
    } catch {
      /* keep the status line */
    }
    throw new ApiError(response.status, code, message)
  }
  return response
}

async function json<T>(profileId: string, path: string, init: RequestInit = {}): Promise<T> {
  const response = await apiFetch(profileId, path, init)
  return (await response.json()) as T
}

export async function aiRequest<T>(
  profileId: string,
  body: Record<string, unknown>,
): Promise<T> {
  return json<T>(profileId, '/ai', { method: 'POST', body: JSON.stringify(body) })
}

export async function getJson<T>(profileId: string, path: string): Promise<T> {
  return json<T>(profileId, path)
}

export async function postJson<T>(
  profileId: string,
  path: string,
  body: unknown,
): Promise<T> {
  return json<T>(profileId, path, { method: 'POST', body: JSON.stringify(body) })
}

export async function putJson<T>(
  profileId: string,
  path: string,
  body: unknown,
): Promise<T> {
  return json<T>(profileId, path, { method: 'PUT', body: JSON.stringify(body) })
}

export async function del<T>(profileId: string, path: string): Promise<T> {
  return json<T>(profileId, path, { method: 'DELETE' })
}

export function describeApiError(cause: unknown, fallback: string): string {
  if (cause instanceof ApiError) {
    if (cause.code === 'not_linked') return cause.message
    if (cause.status === 429) return 'The AI is rate limited right now. Wait a moment and try again.'
    if (cause.status === 401 || cause.status === 403)
      return 'Your server link expired. Reconnect the profile in Settings.'
    return cause.message || fallback
  }
  if (cause instanceof TypeError)
    return 'The server could not be reached. Check the address and your connection.'
  if (cause instanceof Error && cause.message) return cause.message
  return fallback
}

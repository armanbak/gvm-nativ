import type { User } from '@wortschatz/shared'
import { normalizeServerUrl } from './api'

/** Linking a device: discover server profiles and trade a passwordless login for a token. */

export interface ServerLinkSession {
  baseUrl: string
  user: User
  token: string
}

async function responseError(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { error?: { message?: string } }
    if (body.error?.message) return body.error.message
  } catch {
    /* fall through to the status line */
  }
  return `The server answered ${response.status}.`
}

function networkError(cause: unknown): Error {
  if (cause instanceof TypeError) {
    return new Error('The server could not be reached. Check the address and your connection.')
  }
  return cause instanceof Error ? cause : new Error('The server could not be reached.')
}

const NATIVE_HEADERS = {
  'content-type': 'application/json',
  'x-requested-with': 'wortschatz',
  'x-native-auth': '1',
}

export async function fetchServerUsers(
  input: string,
): Promise<{ baseUrl: string; users: User[] }> {
  const baseUrl = normalizeServerUrl(input)
  let response: Response
  try {
    response = await fetch(`${baseUrl}/users`, {
      headers: { 'x-requested-with': 'wortschatz' },
    })
  } catch (cause) {
    throw networkError(cause)
  }
  if (!response.ok) throw new Error(await responseError(response))
  const body = (await response.json()) as { users?: User[] }
  return { baseUrl, users: body.users ?? [] }
}

export async function loginServerProfile(
  baseUrl: string,
  userId: string,
): Promise<ServerLinkSession> {
  let response: Response
  try {
    response = await fetch(`${baseUrl}/users/${encodeURIComponent(userId)}/login`, {
      method: 'POST',
      headers: NATIVE_HEADERS,
      body: '{}',
    })
  } catch (cause) {
    throw networkError(cause)
  }
  if (!response.ok) throw new Error(await responseError(response))
  const body = (await response.json()) as { user: User; token?: string }
  if (!body.token) throw new Error('The server did not return a device token.')
  return { baseUrl, user: body.user, token: body.token }
}

export async function createServerProfile(
  baseUrl: string,
  name: string,
): Promise<ServerLinkSession> {
  let response: Response
  try {
    response = await fetch(`${baseUrl}/users`, {
      method: 'POST',
      headers: NATIVE_HEADERS,
      body: JSON.stringify({ name }),
    })
  } catch (cause) {
    throw networkError(cause)
  }
  if (!response.ok) throw new Error(await responseError(response))
  const body = (await response.json()) as { user: User; token?: string }
  if (!body.token) throw new Error('The server did not return a device token.')
  return { baseUrl, user: body.user, token: body.token }
}

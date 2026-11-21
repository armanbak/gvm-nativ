import * as SecureStore from 'expo-secure-store'
import { kvDelete, kvGet, kvSet } from './db'

/**
 * Device bearer tokens live in the platform keystore. Expo web has no
 * SecureStore, so a dev build falls back to the local key-value table.
 */
function secureKey(profileId: string): string {
  return `serverToken_${profileId}`
}

function fallbackKey(profileId: string): string {
  return `serverToken:${profileId}`
}

export async function saveServerToken(profileId: string, token: string): Promise<void> {
  try {
    await SecureStore.setItemAsync(secureKey(profileId), token)
  } catch {
    await kvSet(fallbackKey(profileId), token)
  }
}

export async function readServerToken(profileId: string): Promise<string | null> {
  try {
    const token = await SecureStore.getItemAsync(secureKey(profileId))
    if (token) return token
  } catch {
    /* web or an unavailable keystore */
  }
  return kvGet(fallbackKey(profileId))
}

export async function deleteServerToken(profileId: string): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(secureKey(profileId))
  } catch {
    /* nothing stored */
  }
  await kvDelete(fallbackKey(profileId))
}

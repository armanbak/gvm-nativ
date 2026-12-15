import type { CaptionCue } from '@wortschatz/shared'
import { readJson, writeJson } from '@/lib/videos'
import { parseSubtitleFile } from './helpers'

/**
 * German subtitle download from SubDL (https://subdl.com/developers).
 *
 * Search is by name — the video's title, or its original release file name
 * when the import flow still has it — and only German (`de`) results are
 * requested. Hearing-impaired ("for deaf and hard-of-hearing") subtitles are
 * sorted first, so the first option offered is the SDH/HI track whenever one
 * exists; the rest follow by download count.
 *
 * SubDL requires an API key on every request. The reader manages it in
 * Settings → Player → SubDL subtitles (stored on-device); a build-time
 * `EXPO_PUBLIC_SUBDL_API_KEY` still works as the fallback when none is saved.
 *
 * SubDL's own `languages` filter is not trusted on its own — search can come
 * back with other languages mixed in — so a result is only offered when it
 * carries positive German evidence (see `hasGermanEvidence`).
 */

const API_BASE = 'https://api.subdl.com'
const DL_BASE = 'https://dl.subdl.com'
const TIMEOUT_MS = 20_000
const KEY_STORAGE = 'subdlApiKey'

export const SUBDL_MISSING_KEY_MESSAGE =
  'Add your free SubDL API key in Settings → Player → SubDL subtitles, then search again.'

/** One German subtitle SubDL offers for a name, ready to show as an option. */
export interface SubdlSubtitleOption {
  /** Stable row key: the v2 `n_id` when present, else the download path. */
  id: string
  nId: string | null
  name: string
  releaseName: string
  /** True for hearing-impaired (SDH) subtitles — these sort first. */
  hearingImpaired: boolean
  /** Raw SubDL language values, shown in the picker: ISO code (`language`, e.g. "DE") and full name (`lang`, e.g. "german"). */
  rawLanguage: string | null
  rawLang: string | null
  author: string | null
  downloads: number | null
  format: string | null
  season: number | null
  episode: number | null
  fullSeason: boolean
  /** Absolute download URL (the .zip for packs, a raw file for singles). */
  downloadUrl: string | null
  /** Raw files inside a pack, when SubDL unpacked them. */
  unpackFiles: { name: string; url: string; format: string | null }[]
}

interface RawUnpackFile {
  name?: unknown
  url?: unknown
  format?: unknown
  lang?: unknown
  language?: unknown
  lang_code?: unknown
  language_code?: unknown
}

interface RawSubtitle {
  n_id?: unknown
  name?: unknown
  release_name?: unknown
  lang?: unknown
  language?: unknown
  lang_code?: unknown
  language_code?: unknown
  hi?: unknown
  hearing_impaired?: unknown
  author?: unknown
  downloads?: unknown
  format?: unknown
  season?: unknown
  episode?: unknown
  full_season?: unknown
  url?: unknown
  unpack_files?: unknown
}

/* ------------------------------- API key ------------------------------- */

function envApiKey(): string {
  return (process.env.EXPO_PUBLIC_SUBDL_API_KEY ?? '').trim()
}

/** The on-device key managed in Settings (empty when none was saved). */
export async function readStoredSubdlApiKey(): Promise<string> {
  const stored = await readJson<string>(KEY_STORAGE).catch(() => null)
  return typeof stored === 'string' ? stored.trim() : ''
}

/** True when this build carries its own key via `EXPO_PUBLIC_SUBDL_API_KEY`. */
export function hasBuiltInSubdlApiKey(): boolean {
  return envApiKey().length > 0
}

/**
 * Effective key for requests: the Settings key wins so the reader can rotate
 * or replace a built-in one; the build-time key is the fallback.
 */
export async function readSubdlApiKey(): Promise<string> {
  return (await readStoredSubdlApiKey()) || envApiKey()
}

export async function saveSubdlApiKey(key: string): Promise<void> {
  await writeJson(KEY_STORAGE, key.trim())
}

/** Forgets the Settings key (a built-in key, if any, becomes effective again). */
export async function clearSubdlApiKey(): Promise<void> {
  await writeJson(KEY_STORAGE, '')
}

/* ------------------------------ tiny parsers ---------------------------- */

function asText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function asNumber(value: unknown): number | null {
  const parsed = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(parsed) && parsed !== null && value !== null && value !== ''
    ? parsed
    : null
}

function asHearingImpaired(value: unknown): boolean {
  return (
    value === true ||
    value === 1 ||
    (typeof value === 'string' && /^(?:1|true|yes)$/i.test(value.trim()))
  )
}

const GERMAN_TOKENS = new Set(['de', 'deu', 'ger', 'german', 'deutsch'])

/** Lowercased letter tokens of a language-ish value ("German (SDH)" → [german, sdh]). */
function languageTokens(value: unknown): string[] {
  const text = asText(value)?.toLowerCase()
  if (!text) return []
  return text.split(/[^a-z]+/).filter(Boolean)
}

function rowLanguageFields(row: RawSubtitle): string[][] {
  return [
    languageTokens(row.lang),
    languageTokens(row.language),
    languageTokens(row.lang_code),
    languageTokens(row.language_code),
  ]
}

/**
 * Agreement rule over one payload's language fields: `null` when no field is
 * present, otherwise true only when **every** present field affirmatively
 * names German (`de`/`deu`/`ger`/`german`/`deutsch`). Requiring agreement —
 * not just any German token anywhere — means a row whose fields disagree
 * (e.g. `language: "EN"` next to `lang: "german"`) is rejected, never shown.
 */
function germanAgreement(fields: string[][]): boolean | null {
  const present = fields.filter((tokens) => tokens.length > 0)
  if (present.length === 0) return null
  return present.every((tokens) => tokens.some((token) => GERMAN_TOKENS.has(token)))
}

/**
 * Positive German evidence is required — SubDL search returns other languages
 * mixed in despite the `languages=de` request, and trusting a missing `lang`
 * field is what let English tracks through. When a row has no language field
 * at all, only an explicit German token in its file or release name counts,
 * so a German release with a thin payload still passes while an unlabelled
 * English one does not.
 */
function hasGermanEvidence(row: RawSubtitle): boolean {
  const agreement = germanAgreement(rowLanguageFields(row))
  if (agreement !== null) return agreement
  const nameTokens = [...languageTokens(row.name), ...languageTokens(row.release_name)]
  return nameTokens.some((token) => GERMAN_TOKENS.has(token))
}

/**
 * Pack contents carry their own language fields: an explicitly non-German
 * file is dropped, an unlabelled one rides on its (already proven German)
 * parent row.
 */
function isGermanUnpackFile(
  file: RawUnpackFile,
  parentHasGermanEvidence: boolean,
): boolean {
  const agreement = germanAgreement([
    languageTokens(file.lang),
    languageTokens(file.language),
    languageTokens(file.lang_code),
    languageTokens(file.language_code),
  ])
  if (agreement !== null) return agreement
  return parentHasGermanEvidence
}

function absoluteDlUrl(url: string | null): string | null {
  if (!url) return null
  if (/^https?:\/\//i.test(url)) return url
  return url.startsWith('/') ? `${DL_BASE}${url}` : `${DL_BASE}/${url}`
}

/**
 * Release file names double as titles once the dots come out
 * ("Inception.2010.1080p.BluRay" → "Inception 2010 1080p BluRay"). Only used
 * for the film-name fallback search; the exact file name is tried first.
 */
function cleanTitleForSearch(name: string): string {
  return name
    .replace(/\.[A-Za-z0-9]{2,5}$/, '')
    .replace(/[._]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Hearing-impaired first, then most downloaded, then name — stable and total. */
export function sortSubdlOptions(options: SubdlSubtitleOption[]): SubdlSubtitleOption[] {
  return [...options].sort(
    (a, b) =>
      Number(b.hearingImpaired) - Number(a.hearingImpaired) ||
      (b.downloads ?? 0) - (a.downloads ?? 0) ||
      a.name.localeCompare(b.name),
  )
}

function toOption(row: RawSubtitle): SubdlSubtitleOption | null {
  const name = asText(row.name) ?? asText(row.release_name)
  const downloadUrl = absoluteDlUrl(asText(row.url))
  if (!name && !downloadUrl) return null
  const nId =
    asText(row.n_id) ??
    (typeof row.n_id === 'number' && Number.isFinite(row.n_id) ? String(row.n_id) : null)
  const unpackFiles: SubdlSubtitleOption['unpackFiles'] = []
  if (Array.isArray(row.unpack_files)) {
    const parentGerman = hasGermanEvidence(row)
    for (const file of row.unpack_files as RawUnpackFile[]) {
      const url = absoluteDlUrl(asText(file?.url))
      if (!url || !isGermanUnpackFile(file, parentGerman)) continue
      unpackFiles.push({
        name: asText(file?.name) ?? 'Subtitle file',
        url,
        format: asText(file?.format),
      })
    }
  }
  return {
    id: nId ?? downloadUrl ?? name ?? '',
    nId,
    name: name ?? asText(row.release_name) ?? 'German subtitles',
    releaseName: asText(row.release_name) ?? name ?? 'German subtitles',
    hearingImpaired: asHearingImpaired(row.hi ?? row.hearing_impaired),
    rawLanguage: asText(row.language),
    rawLang: asText(row.lang),
    author: asText(row.author),
    downloads: asNumber(row.downloads),
    format: asText(row.format),
    season: asNumber(row.season),
    episode: asNumber(row.episode),
    fullSeason: row.full_season === true || row.full_season === 1,
    downloadUrl,
    unpackFiles,
  }
}

/* ------------------------------ HTTP helpers ---------------------------- */

async function fetchWithTimeout(url: string, init: RequestInit = {}): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

/** Reads SubDL's two error shapes (`{error:{message}}` v2, `{error:"…"}` v1). */
async function errorMessage(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as {
      error?: { message?: string; code?: string } | string
      message?: string
    }
    if (typeof body.error === 'string' && body.error) return body.error
    if (typeof body.error === 'object' && body.error?.message) return body.error.message
    if (body.message) return body.message
  } catch {
    /* fall through to the status line */
  }
  return `SubDL answered ${response.status}.`
}

function subtitlesFrom(payload: unknown): SubdlSubtitleOption[] {
  const rows = (payload as { subtitles?: unknown })?.subtitles
  if (!Array.isArray(rows)) return []
  const seen = new Set<string>()
  const options: SubdlSubtitleOption[] = []
  for (const row of rows as RawSubtitle[]) {
    if (!row || typeof row !== 'object' || !hasGermanEvidence(row)) continue
    const option = toOption(row)
    if (!option || seen.has(option.id)) continue
    seen.add(option.id)
    options.push(option)
  }
  return sortSubdlOptions(options)
}

/** One named search, v2 first and the classic v1 endpoint as fallback. */
async function searchOnce(
  apiKey: string,
  baseParams: URLSearchParams,
): Promise<SubdlSubtitleOption[]> {
  const v2Params = new URLSearchParams(baseParams)
  v2Params.set('languages', 'de')
  v2Params.set('unpack', '1')
  const v2Url = `${API_BASE}/api/v2/subtitles/search?${v2Params.toString()}`
  const v2Response = await fetchWithTimeout(v2Url, {
    headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
  })
  if (v2Response.ok) {
    const options = subtitlesFrom(await v2Response.json())
    if (options.length > 0) return options
    // Empty can mean "wrong key form for this title" on some catalogues;
    // the v1 pass below gets its chance before we call it a miss.
  } else if (v2Response.status === 401 || v2Response.status === 403) {
    throw new Error(
      'SubDL refused this API key. Check the key at subdl.com/panel/api and try again.',
    )
  }

  const v1Params = new URLSearchParams(baseParams)
  v1Params.set('api_key', apiKey)
  v1Params.set('languages', 'DE')
  v1Params.set('unpack', '1')
  v1Params.set('subs_per_page', '30')
  const v1Url = `${API_BASE}/api/v1/subtitles?${v1Params.toString()}`
  const v1Response = await fetchWithTimeout(v1Url, {
    headers: { Accept: 'application/json' },
  })
  if (!v1Response.ok) {
    throw new Error(await errorMessage(v1Response))
  }
  const payload = (await v1Response.json()) as { status?: boolean; error?: string }
  if (payload.status === false) {
    throw new Error(payload.error || 'SubDL found no German subtitles for that name.')
  }
  return subtitlesFrom(payload)
}

/* -------------------------------- search -------------------------------- */

export interface SubdlSearchInput {
  /** Title to search by (shown in the picker, editable there). */
  name: string
  /** Original release file name, when known — tried before the title. */
  fileName?: string | null
}

/**
 * German subtitles for a name. The exact release file name is tried first
 * (release-name matching), then the cleaned title. Results are sorted with
 * hearing-impaired tracks first. Throws a readable message on network/key
 * failures; an empty array means SubDL simply has none for that name.
 */
export async function searchGermanSubtitlesByName(
  input: SubdlSearchInput,
): Promise<SubdlSubtitleOption[]> {
  const apiKey = await readSubdlApiKey()
  if (!apiKey) throw new Error(SUBDL_MISSING_KEY_MESSAGE)

  const queries: URLSearchParams[] = []
  const fileName = input.fileName?.trim()
  if (fileName) queries.push(new URLSearchParams({ file_name: fileName }))
  const title = cleanTitleForSearch(input.name)
  if (title) queries.push(new URLSearchParams({ film_name: title }))

  let lastError: Error | null = null
  for (const params of queries) {
    try {
      const options = await searchOnce(apiKey, params)
      if (options.length > 0) return options
    } catch (error) {
      lastError =
        error instanceof TypeError
          ? new Error('SubDL could not be reached. Check the connection and try again.')
          : error instanceof Error
            ? error
            : new Error('SubDL could not be searched.')
      // A refused key (or quota) will refuse every follow-up query too.
      if (/refused this API key/i.test(lastError.message)) throw lastError
    }
  }
  if (lastError && queries.length > 0) throw lastError
  return []
}

/* ------------------------------- download ------------------------------- */

/**
 * SubDL subtitle files are often Windows-1252; read as UTF-8 they show German
 * umlauts as `Ã¤` and friends. Repairs the common sequences, leaves the rest.
 */
function fixMojibake(text: string): string {
  if (!text.includes('Ã')) return text
  return text
    .replace(/Ã¤/g, 'ä')
    .replace(/Ã¶/g, 'ö')
    .replace(/Ã¼/g, 'ü')
    .replace(/ÃŸ/g, 'ß')
    .replace(/Ã„/g, 'Ä')
    .replace(/Ã–/g, 'Ö')
    .replace(/Ãœ/g, 'Ü')
    .replace(/Â\u00A0/g, ' ')
}

function isZipBytes(text: string): boolean {
  return text.startsWith('PK\u0003\u0004')
}

async function downloadText(
  apiKey: string,
  url: string,
  headers: Record<string, string>,
): Promise<string> {
  const response = await fetchWithTimeout(url, { headers })
  if (!response.ok) throw new Error(await errorMessage(response))
  const text = await response.text()
  if (isZipBytes(text)) throw new Error('zip')
  return text
}

/**
 * Downloads one option as raw subtitle text: the first unpacked file when
 * SubDL listed the pack contents, else the v2 `format=file` download (the
 * archive's first file, unzipped). A bare .zip is refused readably — the app
 * has no unzip step, and a season pack needs an episode choice anyway.
 */
async function downloadSubtitleText(
  apiKey: string,
  option: SubdlSubtitleOption,
): Promise<string> {
  const attempts: (() => Promise<string>)[] = []

  const firstUnpacked = option.unpackFiles[0] ?? null
  if (firstUnpacked) {
    attempts.push(() =>
      downloadText(apiKey, firstUnpacked.url, { 'x-api-key': apiKey }),
    )
  }
  if (option.nId) {
    const nId = option.nId
    attempts.push(() =>
      downloadText(
        apiKey,
        `${API_BASE}/api/v2/subtitles/${encodeURIComponent(nId)}/download?format=file`,
        { Authorization: `Bearer ${apiKey}` },
      ),
    )
  }
  if (option.downloadUrl && !/\.zip(?:[?#]|$)/i.test(option.downloadUrl)) {
    const url = option.downloadUrl
    attempts.push(() => downloadText(apiKey, url, { 'x-api-key': apiKey }))
  }

  let lastError: Error | null = null
  for (const attempt of attempts) {
    try {
      return await attempt()
    } catch (error) {
      lastError =
        error instanceof Error && error.message !== 'zip'
          ? error
          : new Error('That SubDL result came back as an archive, not a subtitle file.')
    }
  }
  throw lastError ??
    new Error(
      'That SubDL result is only available as a .zip pack. Pick a single subtitle instead.',
    )
}

/** Downloads one German SubDL option and parses it into cues for the player. */
export async function downloadGermanSubtitleCues(
  option: SubdlSubtitleOption,
): Promise<CaptionCue[]> {
  const apiKey = await readSubdlApiKey()
  if (!apiKey) throw new Error(SUBDL_MISSING_KEY_MESSAGE)
  const text = fixMojibake(await downloadSubtitleText(apiKey, option))
  return parseSubtitleFile(text)
}

import * as Font from 'expo-font'

// Loads the same typefaces the web app offers. Font files are bundled so the
// interface never shifts when a font is picked offline.

export const FONT_OPTIONS = [
  { value: 'inter', label: 'Inter', package: '@expo-google-fonts/inter' },
  { value: 'manrope', label: 'Manrope', package: '@expo-google-fonts/manrope' },
  { value: 'space-grotesk', label: 'Space Grotesk', package: '@expo-google-fonts/space-grotesk' },
  { value: 'dm-sans', label: 'DM Sans', package: '@expo-google-fonts/dm-sans' },
  { value: 'figtree', label: 'Figtree', package: '@expo-google-fonts/figtree' },
  { value: 'outfit', label: 'Outfit', package: '@expo-google-fonts/outfit' },
  { value: 'plus-jakarta', label: 'Plus Jakarta', package: '@expo-google-fonts/plus-jakarta-sans' },
  { value: 'nunito', label: 'Nunito', package: '@expo-google-fonts/nunito' },
  { value: 'lora', label: 'Lora', package: '@expo-google-fonts/lora' },
  { value: 'source-serif', label: 'Source Serif', package: '@expo-google-fonts/source-serif-4' },
  { value: 'system', label: 'System', package: null },
] as const

export const FONT_LABELS: Record<string, string> = {
  'inter': 'Inter',
  'manrope': 'Manrope',
  'space-grotesk': 'Space Grotesk',
  'dm-sans': 'DM Sans',
  'figtree': 'Figtree',
  'outfit': 'Outfit',
  'plus-jakarta': 'Plus Jakarta',
  'nunito': 'Nunito',
  'lora': 'Lora',
  'source-serif': 'Source Serif',
  'system': 'System',
}

/** Registered family name for a font key and numeric weight. */
export function fontFamily(font: string, weight = 400): string | undefined {
  if (font === 'system') return undefined
  const w = weight >= 700 ? 700 : weight >= 600 ? 600 : weight >= 500 ? 500 : weight >= 400 ? 400 : 300
  // Lora ships no 300 face in the bundled assets; fall back to its 400 cut.
  if (font === 'lora' && w === 300) return 'lora-400'
  // Same for Vazirmatn (assets start at 400); Persian is never set light.
  if (font === 'vazirmatn' && w === 300) return 'vazirmatn-400'
  return `${font}-${w}`
}

export const FONT_ASSETS: Record<string, unknown> = {
  // Inter
  'inter-300': require('@expo-google-fonts/inter/300Light/Inter_300Light.ttf'),
  'inter-400': require('@expo-google-fonts/inter/400Regular/Inter_400Regular.ttf'),
  'inter-500': require('@expo-google-fonts/inter/500Medium/Inter_500Medium.ttf'),
  'inter-600': require('@expo-google-fonts/inter/600SemiBold/Inter_600SemiBold.ttf'),
  'inter-700': require('@expo-google-fonts/inter/700Bold/Inter_700Bold.ttf'),
  // Manrope
  'manrope-300': require('@expo-google-fonts/manrope/300Light/Manrope_300Light.ttf'),
  'manrope-400': require('@expo-google-fonts/manrope/400Regular/Manrope_400Regular.ttf'),
  'manrope-500': require('@expo-google-fonts/manrope/500Medium/Manrope_500Medium.ttf'),
  'manrope-600': require('@expo-google-fonts/manrope/600SemiBold/Manrope_600SemiBold.ttf'),
  'manrope-700': require('@expo-google-fonts/manrope/700Bold/Manrope_700Bold.ttf'),
  // SpaceGrotesk
  'space-grotesk-300': require('@expo-google-fonts/space-grotesk/300Light/SpaceGrotesk_300Light.ttf'),
  'space-grotesk-400': require('@expo-google-fonts/space-grotesk/400Regular/SpaceGrotesk_400Regular.ttf'),
  'space-grotesk-500': require('@expo-google-fonts/space-grotesk/500Medium/SpaceGrotesk_500Medium.ttf'),
  'space-grotesk-600': require('@expo-google-fonts/space-grotesk/600SemiBold/SpaceGrotesk_600SemiBold.ttf'),
  'space-grotesk-700': require('@expo-google-fonts/space-grotesk/700Bold/SpaceGrotesk_700Bold.ttf'),
  // DMSans
  'dm-sans-300': require('@expo-google-fonts/dm-sans/300Light/DMSans_300Light.ttf'),
  'dm-sans-400': require('@expo-google-fonts/dm-sans/400Regular/DMSans_400Regular.ttf'),
  'dm-sans-500': require('@expo-google-fonts/dm-sans/500Medium/DMSans_500Medium.ttf'),
  'dm-sans-600': require('@expo-google-fonts/dm-sans/600SemiBold/DMSans_600SemiBold.ttf'),
  'dm-sans-700': require('@expo-google-fonts/dm-sans/700Bold/DMSans_700Bold.ttf'),
  // Figtree
  'figtree-300': require('@expo-google-fonts/figtree/300Light/Figtree_300Light.ttf'),
  'figtree-400': require('@expo-google-fonts/figtree/400Regular/Figtree_400Regular.ttf'),
  'figtree-500': require('@expo-google-fonts/figtree/500Medium/Figtree_500Medium.ttf'),
  'figtree-600': require('@expo-google-fonts/figtree/600SemiBold/Figtree_600SemiBold.ttf'),
  'figtree-700': require('@expo-google-fonts/figtree/700Bold/Figtree_700Bold.ttf'),
  // Outfit
  'outfit-300': require('@expo-google-fonts/outfit/300Light/Outfit_300Light.ttf'),
  'outfit-400': require('@expo-google-fonts/outfit/400Regular/Outfit_400Regular.ttf'),
  'outfit-500': require('@expo-google-fonts/outfit/500Medium/Outfit_500Medium.ttf'),
  'outfit-600': require('@expo-google-fonts/outfit/600SemiBold/Outfit_600SemiBold.ttf'),
  'outfit-700': require('@expo-google-fonts/outfit/700Bold/Outfit_700Bold.ttf'),
  // PlusJakartaSans
  'plus-jakarta-300': require('@expo-google-fonts/plus-jakarta-sans/300Light/PlusJakartaSans_300Light.ttf'),
  'plus-jakarta-400': require('@expo-google-fonts/plus-jakarta-sans/400Regular/PlusJakartaSans_400Regular.ttf'),
  'plus-jakarta-500': require('@expo-google-fonts/plus-jakarta-sans/500Medium/PlusJakartaSans_500Medium.ttf'),
  'plus-jakarta-600': require('@expo-google-fonts/plus-jakarta-sans/600SemiBold/PlusJakartaSans_600SemiBold.ttf'),
  'plus-jakarta-700': require('@expo-google-fonts/plus-jakarta-sans/700Bold/PlusJakartaSans_700Bold.ttf'),
  // Nunito
  'nunito-300': require('@expo-google-fonts/nunito/300Light/Nunito_300Light.ttf'),
  'nunito-400': require('@expo-google-fonts/nunito/400Regular/Nunito_400Regular.ttf'),
  'nunito-500': require('@expo-google-fonts/nunito/500Medium/Nunito_500Medium.ttf'),
  'nunito-600': require('@expo-google-fonts/nunito/600SemiBold/Nunito_600SemiBold.ttf'),
  'nunito-700': require('@expo-google-fonts/nunito/700Bold/Nunito_700Bold.ttf'),
  // Lora
  'lora-400': require('@expo-google-fonts/lora/400Regular/Lora_400Regular.ttf'),
  'lora-500': require('@expo-google-fonts/lora/500Medium/Lora_500Medium.ttf'),
  'lora-600': require('@expo-google-fonts/lora/600SemiBold/Lora_600SemiBold.ttf'),
  'lora-700': require('@expo-google-fonts/lora/700Bold/Lora_700Bold.ttf'),
  // SourceSerif4
  'source-serif-300': require('@expo-google-fonts/source-serif-4/300Light/SourceSerif4_300Light.ttf'),
  'source-serif-400': require('@expo-google-fonts/source-serif-4/400Regular/SourceSerif4_400Regular.ttf'),
  'source-serif-500': require('@expo-google-fonts/source-serif-4/500Medium/SourceSerif4_500Medium.ttf'),
  'source-serif-600': require('@expo-google-fonts/source-serif-4/600SemiBold/SourceSerif4_600SemiBold.ttf'),
  'source-serif-700': require('@expo-google-fonts/source-serif-4/700Bold/SourceSerif4_700Bold.ttf'),
  // Vazirmatn — Persian meanings need a typeface with real RTL glyphs.
  'vazirmatn-400': require('@expo-google-fonts/vazirmatn/400Regular/Vazirmatn_400Regular.ttf'),
  'vazirmatn-500': require('@expo-google-fonts/vazirmatn/500Medium/Vazirmatn_500Medium.ttf'),
  'vazirmatn-600': require('@expo-google-fonts/vazirmatn/600SemiBold/Vazirmatn_600SemiBold.ttf'),
  'vazirmatn-700': require('@expo-google-fonts/vazirmatn/700Bold/Vazirmatn_700Bold.ttf'),
}

/** Families needed before the first frame: the defaults plus Persian. */
export const CORE_FONT_FAMILIES = ['inter', 'manrope', 'vazirmatn'] as const

function familyOfAsset(key: string): string {
  return key.replace(/-(300|400|500|600|700)$/, '')
}

/** The bundled assets for a set of families (`system` has none). */
export function fontAssetsFor(families: readonly string[]): Record<string, unknown> {
  const wanted = new Set(families.filter((family) => family !== 'system'))
  const out: Record<string, unknown> = {}
  for (const [key, asset] of Object.entries(FONT_ASSETS)) {
    if (wanted.has(familyOfAsset(key))) out[key] = asset
  }
  return out
}

const loadingFamilies = new Set<string>()

/**
 * Loads every weight of a family in the background. The splash screen used
 * to wait for all ~54 bundled faces; now only the core set blocks startup
 * and the rest arrive on demand (a picked font, or the appearance studio's
 * previews), swapping in without a reload when they land.
 */
export function loadFontFamilies(families: readonly string[]): void {
  const fresh = families.filter(
    (family) => family !== 'system' && !loadingFamilies.has(family),
  )
  if (fresh.length === 0) return
  for (const family of fresh) loadingFamilies.add(family)
  const assets = fontAssetsFor(fresh)
  if (Object.keys(assets).length === 0) return
  void Font.loadAsync(assets as never)
    .catch(() => {})
    .finally(() => {
      for (const family of fresh) loadingFamilies.delete(family)
    })
}

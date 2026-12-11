/**
 * Max-quality Android launcher icon: replace the bitmap adaptive-icon
 * foreground/monochrome layers that prebuild generates from
 * `android-icon-foreground.png` / `android-icon-monochrome.png` with vector
 * drawables of the same W.
 *
 * Bitmap buckets top out at 192px (xxxhdpi), so launchers that draw icons
 * larger than 48dp upscale them — and prebuild's Jimp downscale softens the
 * edges further. The glyph then looks blurry on the home screen. A vector
 * foreground is rasterised by the launcher at the exact pixel size it
 * displays, at any density and any icon size.
 *
 * The background stays the generated bitmap: a smooth diagonal gradient has
 * no edges to soften. Legacy `ic_launcher`/`ic_launcher_round` bitmaps are
 * likewise untouched for pre-adaptive launchers.
 *
 * Geometry: the cursive W path from `logo-icon.svg`, transformed into the
 * 108-unit adaptive viewport at the same 0.62 scale about the centre (plus
 * the +1 vertical shift) as the bitmap foreground, so terminals stay inside
 * the 66dp safe circle. Stroke width 6.2 in 64-space = 6.49 in 108-space.
 */
const { withDangerousMod } = require('expo/config-plugins')
const fs = require('node:fs')
const path = require('node:path')

const PATH_DATA =
  'M33.60,37.38C35.69,49.41 38.31,61.96 41.97,68.77C43.54,71.90 46.68,71.38 48.25,67.72C50.34,61.96 51.91,54.64 53.48,51.50C54.52,48.89 56.09,49.41 56.93,53.60C58.18,59.87 59.75,65.10 61.85,68.77C63.42,71.90 66.55,71.38 68.12,67.72C70.22,60.92 72.31,48.36 74.40,37.38'

function vectorDrawable(strokeColor) {
  return `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp"
    android:height="108dp"
    android:viewportWidth="108"
    android:viewportHeight="108">
    <path
        android:pathData="${PATH_DATA}"
        android:fillColor="#00000000"
        android:strokeColor="${strokeColor}"
        android:strokeWidth="6.49"
        android:strokeLineCap="round" />
</vector>
`
}

const ADAPTIVE_ICON_XML = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@mipmap/ic_launcher_background"/>
    <foreground android:drawable="@drawable/ic_launcher_foreground"/>
    <monochrome android:drawable="@drawable/ic_launcher_monochrome"/>
</adaptive-icon>
`

const BITMAP_LAYERS = ['ic_launcher_foreground.webp', 'ic_launcher_monochrome.webp']
const DENSITY_DIRS = ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi']

function withVectorAdaptiveIcon(config) {
  return withDangerousMod(config, [
    'android',
    async (config) => {
      const resDir = path.join(config.modRequest.platformProjectRoot, 'app/src/main/res')
      const drawableDir = path.join(resDir, 'drawable')
      fs.mkdirSync(drawableDir, { recursive: true })
      fs.writeFileSync(
        path.join(drawableDir, 'ic_launcher_foreground.xml'),
        vectorDrawable('#FFFFFF'),
      )
      fs.writeFileSync(
        path.join(drawableDir, 'ic_launcher_monochrome.xml'),
        vectorDrawable('#000000'),
      )

      const anydpiDir = path.join(resDir, 'mipmap-anydpi-v26')
      fs.mkdirSync(anydpiDir, { recursive: true })
      for (const name of ['ic_launcher.xml', 'ic_launcher_round.xml']) {
        fs.writeFileSync(path.join(anydpiDir, name), ADAPTIVE_ICON_XML)
      }

      // The bitmap layers are no longer referenced; drop them so release
      // builds neither ship nor re-crunch dead copies.
      for (const density of DENSITY_DIRS) {
        for (const layer of BITMAP_LAYERS) {
          const file = path.join(resDir, `mipmap-${density}`, layer)
          if (fs.existsSync(file)) fs.unlinkSync(file)
        }
      }

      return config
    },
  ])
}

module.exports = withVectorAdaptiveIcon

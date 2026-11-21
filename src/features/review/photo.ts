import { Image } from 'react-native'
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator'
import { File } from 'expo-file-system'
import { MAX_REVIEW_IMAGE_CHARS, type AiImage } from '@wortschatz/shared'

export interface ReviewPhoto extends AiImage {
  uri: string
}

function imageSize(uri: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    Image.getSize(
      uri,
      (width, height) => resolve({ width, height }),
      () => reject(new Error('decode')),
    )
  })
}

/**
 * Shrinks a photo until the base64 payload fits the review request: the web
 * downscale does the same in a canvas. JPEG q0.75 at 1600px is a good first
 * pass; two smaller retries cover dense scans.
 */
export async function preparePhoto(uri: string): Promise<ReviewPhoto> {
  const size = await imageSize(uri)
  const attempts = [
    { width: 1600, compress: 0.75 },
    { width: 1200, compress: 0.6 },
    { width: 900, compress: 0.5 },
  ]

  for (const attempt of attempts) {
    const width = Math.min(size.width, attempt.width)
    const result = await manipulateAsync(
      uri,
      width < size.width ? [{ resize: { width } }] : [],
      { compress: attempt.compress, format: SaveFormat.JPEG },
    )
    const data = await new File(result.uri).base64()
    if (data.length <= MAX_REVIEW_IMAGE_CHARS) {
      return { uri: result.uri, mimeType: 'image/jpeg', data }
    }
  }
  throw new Error('size')
}

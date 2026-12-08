import { fileTypeFromBuffer } from 'file-type/core'
import { supportedImageMimeTypes } from '@blinkweb/shared'

export const maxMediaBytes = 10 * 1024 * 1024

// Video support is intentionally empty until the Blink viewer and contracts
// support video media. Keeping it explicit prevents accidental acceptance of
// a format that the rest of the application cannot deliver correctly.
export const supportedVideoMimeTypes = [] as const

const supportedMediaMimeTypes = new Set<string>([
  ...supportedImageMimeTypes,
  ...supportedVideoMimeTypes,
])
const detectionSizeInBytes = 4100

export interface ValidatedMedia {
  contentType: string
}

export class MediaValidationError extends Error {
  constructor(message = 'The uploaded file is invalid.') {
    super(message)
    this.name = 'MediaValidationError'
  }
}

/**
 * Detects the media type from file bytes, not from the filename or browser
 * supplied MIME type. This checks a binary signature only; it is not malware
 * scanning or complete media-integrity validation.
 */
export async function validateUploadedMedia(file: File): Promise<ValidatedMedia> {
  if (file.size <= 0) throw new MediaValidationError('The uploaded file is empty.')
  if (file.size > maxMediaBytes) throw new MediaValidationError('The uploaded file must be 10 MB or smaller.')

  const header = new Uint8Array(await file.slice(0, detectionSizeInBytes).arrayBuffer())
  let detected
  try {
    detected = await fileTypeFromBuffer(header)
  } catch {
    throw new MediaValidationError('The uploaded file format is malformed.')
  }
  if (!detected || !supportedMediaMimeTypes.has(detected.mime)) {
    throw new MediaValidationError('The uploaded file format is not supported.')
  }

  return { contentType: detected.mime }
}

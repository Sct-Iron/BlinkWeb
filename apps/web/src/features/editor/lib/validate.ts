import { EditorError } from '../errors.ts'
import {
  editorImageMimeTypes,
  maxEditorInputBytes,
} from '../config.ts'

export function validateEditorBlob(blob: Blob): void {
  if (blob.size <= 0) throw new EditorError('EMPTY_INPUT', 'The selected image is empty.')
  if (!(editorImageMimeTypes as readonly string[]).includes(blob.type)) {
    throw new EditorError('UNSUPPORTED_TYPE', 'Use a JPEG, PNG, or WebP image.')
  }
  if (blob.size > maxEditorInputBytes) {
    throw new EditorError('TOO_LARGE', 'That image is too large to edit.')
  }
}

export function validateBitmapDimensions(width: number, height: number, maxPixels: number): void {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new EditorError('DECODE_FAILED', 'The image dimensions are invalid.')
  }
  if (width * height > maxPixels) {
    throw new EditorError('TOO_LARGE', 'That image has too many pixels to edit.')
  }
}


import {
  maxEditorInputPixels,
  maxEditorSide,
} from '../config.ts'
import { EditorError } from '../errors.ts'
import type { EditorSource } from '../types.ts'
import { fitWithin } from './geometry.ts'
import { validateBitmapDimensions, validateEditorBlob } from './validate.ts'

function closeBitmap(bitmap: ImageBitmap): void {
  bitmap.close()
}

function createCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas
}

async function decodeWithImageElement(blob: Blob): Promise<ImageBitmap> {
  const url = URL.createObjectURL(blob)
  try {
    const image = new Image()
    image.decoding = 'async'
    image.src = url
    await image.decode()

    validateBitmapDimensions(image.naturalWidth, image.naturalHeight, maxEditorInputPixels)
    const dimensions = fitWithin(image.naturalWidth, image.naturalHeight, maxEditorSide)
    const canvas = createCanvas(dimensions.width, dimensions.height)
    const context = canvas.getContext('2d')
    if (!context) throw new EditorError('CANVAS_UNAVAILABLE', 'The editor canvas is unavailable.')

    context.imageSmoothingEnabled = true
    context.imageSmoothingQuality = 'high'
    context.drawImage(image, 0, 0, dimensions.width, dimensions.height)
    return await createImageBitmap(canvas)
  } finally {
    URL.revokeObjectURL(url)
  }
}

async function normalizeBitmap(bitmap: ImageBitmap): Promise<ImageBitmap> {
  let keepSource = false
  try {
    validateBitmapDimensions(bitmap.width, bitmap.height, maxEditorInputPixels)
    const dimensions = fitWithin(bitmap.width, bitmap.height, maxEditorSide)

    if (dimensions.width === bitmap.width && dimensions.height === bitmap.height) {
      keepSource = true
      return bitmap
    }

    const canvas = createCanvas(dimensions.width, dimensions.height)
    const context = canvas.getContext('2d')
    if (!context) throw new EditorError('CANVAS_UNAVAILABLE', 'The editor canvas is unavailable.')

    context.imageSmoothingEnabled = true
    context.imageSmoothingQuality = 'high'
    context.drawImage(bitmap, 0, 0, dimensions.width, dimensions.height)
    const normalized = await createImageBitmap(canvas)
    return normalized
  } finally {
    if (!keepSource) closeBitmap(bitmap)
  }
}

async function decodeBlob(blob: Blob): Promise<ImageBitmap> {
  validateEditorBlob(blob)

  try {
    if (typeof createImageBitmap === 'function') {
      try {
        const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' })
        return await normalizeBitmap(bitmap)
      } catch (error) {
        if (error instanceof EditorError) throw error
      }
    }

    return await decodeWithImageElement(blob)
  } catch (error) {
    if (error instanceof EditorError) throw error
    throw new EditorError('DECODE_FAILED', 'The image could not be decoded for editing.')
  }
}

export async function decodeEditorSource(source: EditorSource): Promise<ImageBitmap> {
  if (source instanceof Blob) return decodeBlob(source)

  try {
    return await normalizeBitmap(source)
  } catch (error) {
    if (error instanceof EditorError) throw error
    throw new EditorError('DECODE_FAILED', 'The image could not be prepared for editing.')
  }
}


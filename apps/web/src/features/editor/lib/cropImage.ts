import { maxEditorSide } from '../config.ts'
import { EditorError } from '../errors.ts'
import { encodeCanvas } from './encode.ts'

export interface PixelCrop { x: number; y: number; width: number; height: number }

/** Crop an already orientation-normalized bitmap and use the editor's shared export encoder. */
export async function cropImage(source: CanvasImageSource, sourceWidth: number, sourceHeight: number, crop: PixelCrop) {
  const scale = Math.min(1, maxEditorSide / Math.max(crop.width, crop.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(crop.width * scale))
  canvas.height = Math.max(1, Math.round(crop.height * scale))
  const context = canvas.getContext('2d')
  if (!context) throw new EditorError('CANVAS_UNAVAILABLE', 'The crop could not be prepared.')
  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = 'high'
  context.drawImage(source, crop.x, crop.y, crop.width, crop.height, 0, 0, canvas.width, canvas.height)
  const encoded = await encodeCanvas(canvas)
  return { ...encoded, width: canvas.width, height: canvas.height, sourceWidth, sourceHeight }
}

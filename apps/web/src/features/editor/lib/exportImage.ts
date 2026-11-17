import { maxEditorSide } from '../config.ts'
import { EditorError } from '../errors.ts'
import { encodeCanvas } from './encode.ts'
import { renderScene } from './render.ts'
import type { EditorResult, Scene } from '../types.ts'

export async function exportImage(scene: Scene): Promise<EditorResult> {
  const width = Math.min(maxEditorSide, scene.base.width)
  const height = Math.min(maxEditorSide, Math.round(scene.base.height * (width / scene.base.width)))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, width)
  canvas.height = Math.max(1, height)

  const context = canvas.getContext('2d')
  if (!context) throw new EditorError('CANVAS_UNAVAILABLE', 'The editor canvas is unavailable.')

  renderScene(context, scene, canvas.width, canvas.height)
  const encoded = await encodeCanvas(canvas)
  return {
    blob: encoded.blob,
    width: canvas.width,
    height: canvas.height,
    type: encoded.type,
    overBudget: encoded.overBudget,
  }
}


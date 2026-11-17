import { editorQualitySteps, preferredEditorBytes } from '../config.ts'
import { EditorError } from '../errors.ts'

export interface EncodedCanvas {
  blob: Blob
  type: 'image/webp' | 'image/jpeg'
  overBudget: boolean
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob(resolve, type, quality)
  })
}

export async function encodeCanvas(canvas: HTMLCanvasElement): Promise<EncodedCanvas> {
  let format: 'image/webp' | 'image/jpeg' = 'image/webp'
  let smallest: Blob | null = null

  for (const quality of editorQualitySteps) {
    let blob = await toBlob(canvas, format, quality)

    if (blob && format === 'image/webp' && blob.type !== 'image/webp') {
      format = 'image/jpeg'
      blob = await toBlob(canvas, format, quality)
    }

    if (!blob || blob.type !== format) {
      throw new EditorError('ENCODE_FAILED', 'The edited image could not be encoded.')
    }

    if (!smallest || blob.size < smallest.size) smallest = blob
    if (blob.size <= preferredEditorBytes) {
      return { blob, type: format, overBudget: false }
    }
  }

  if (!smallest) throw new EditorError('ENCODE_FAILED', 'The edited image could not be encoded.')
  return { blob: smallest, type: format, overBudget: true }
}


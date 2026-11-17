export type EditorSource = Blob | ImageBitmap

export interface NormalizedPoint {
  x: number
  y: number
}

export interface Stroke {
  color: string
  width: number
  points: NormalizedPoint[]
}

export interface Scene {
  base: ImageBitmap
  strokes: Stroke[]
  caption: string
}

export interface EditorResult {
  blob: Blob
  width: number
  height: number
  type: 'image/webp' | 'image/jpeg'
  overBudget: boolean
}


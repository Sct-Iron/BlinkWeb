import type { NormalizedPoint } from '../types.ts'

export interface Dimensions {
  width: number
  height: number
}

export function fitWithin(width: number, height: number, maxSide: number): Dimensions {
  if (width <= 0 || height <= 0 || maxSide <= 0) throw new Error('Image dimensions must be positive.')

  const scale = Math.min(1, maxSide / Math.max(width, height))
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

export function normalizeContainPoint(
  x: number,
  y: number,
  bounds: DOMRect,
  imageWidth: number,
  imageHeight: number,
): NormalizedPoint | null {
  const viewportRatio = bounds.width / bounds.height
  const imageRatio = imageWidth / imageHeight
  let contentLeft = bounds.left
  let contentTop = bounds.top
  let contentWidth = bounds.width
  let contentHeight = bounds.height

  if (imageRatio > viewportRatio) {
    contentHeight = bounds.width / imageRatio
    contentTop += (bounds.height - contentHeight) / 2
  } else {
    contentWidth = bounds.height * imageRatio
    contentLeft += (bounds.width - contentWidth) / 2
  }

  if (
    x < contentLeft
    || x > contentLeft + contentWidth
    || y < contentTop
    || y > contentTop + contentHeight
  ) return null

  return {
    x: (x - contentLeft) / contentWidth,
    y: (y - contentTop) / contentHeight,
  }
}

export function denormalizePoint(point: NormalizedPoint, width: number, height: number): { x: number; y: number } {
  return { x: point.x * width, y: point.y * height }
}


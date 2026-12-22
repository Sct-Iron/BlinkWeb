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

export function normalizePoint(x: number, y: number, bounds: DOMRect): NormalizedPoint {
  return {
    x: Math.min(1, Math.max(0, (x - bounds.left) / bounds.width)),
    y: Math.min(1, Math.max(0, (y - bounds.top) / bounds.height)),
  }
}

export function normalizeCoverPoint(
  x: number,
  y: number,
  bounds: DOMRect,
  imageWidth: number,
  imageHeight: number,
): NormalizedPoint {
  const point = normalizePoint(x, y, bounds)
  const viewportRatio = bounds.width / bounds.height
  const imageRatio = imageWidth / imageHeight

  if (imageRatio > viewportRatio) {
    const visibleWidth = viewportRatio / imageRatio
    return { x: (1 - visibleWidth) / 2 + point.x * visibleWidth, y: point.y }
  }

  const visibleHeight = imageRatio / viewportRatio
  return { x: point.x, y: (1 - visibleHeight) / 2 + point.y * visibleHeight }
}

export function denormalizePoint(point: NormalizedPoint, width: number, height: number): { x: number; y: number } {
  return { x: point.x * width, y: point.y * height }
}


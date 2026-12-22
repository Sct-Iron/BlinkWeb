import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { maxEditorInputBytes, maxEditorInputPixels } from '../src/features/editor/config.ts'
import { EditorError } from '../src/features/editor/errors.ts'
import { denormalizePoint, fitWithin, normalizeContainPoint } from '../src/features/editor/lib/geometry.ts'
import { wrapCaption } from '../src/features/editor/lib/render.ts'
import { validateBitmapDimensions, validateEditorBlob } from '../src/features/editor/lib/validate.ts'

describe('editor foundations', () => {
  it('fits landscape images without upscaling', () => {
    assert.deepEqual(fitWithin(2_000, 1_000, 1_080), { width: 1_080, height: 540 })
    assert.deepEqual(fitWithin(800, 400, 1_080), { width: 800, height: 400 })
  })

  it('fits portrait and square images', () => {
    assert.deepEqual(fitWithin(6_000, 8_000, 1_080), { width: 810, height: 1_080 })
    assert.deepEqual(fitWithin(1_000, 1_000, 1_080), { width: 1_000, height: 1_000 })
  })

  it('handles the one-pixel edge case', () => {
    assert.deepEqual(fitWithin(1, 1, 1_080), { width: 1, height: 1 })
  })

  it('validates supported editor blobs', () => {
    assert.doesNotThrow(() => validateEditorBlob(new Blob([new Uint8Array(1)], { type: 'image/webp' })))
  })

  it('rejects empty, unsupported, and oversized blobs', () => {
    assert.throws(
      () => validateEditorBlob(new Blob([], { type: 'image/jpeg' })),
      (error: unknown) => error instanceof EditorError && error.code === 'EMPTY_INPUT',
    )
    assert.throws(
      () => validateEditorBlob(new Blob([new Uint8Array(1)], { type: 'image/gif' })),
      (error: unknown) => error instanceof EditorError && error.code === 'UNSUPPORTED_TYPE',
    )
    assert.throws(
      () => validateEditorBlob(new Blob([new Uint8Array(maxEditorInputBytes + 1)], { type: 'image/jpeg' })),
      (error: unknown) => error instanceof EditorError && error.code === 'TOO_LARGE',
    )
  })

  it('rejects invalid or overly large bitmap dimensions', () => {
    assert.throws(
      () => validateBitmapDimensions(0, 100, maxEditorInputPixels),
      (error: unknown) => error instanceof EditorError && error.code === 'DECODE_FAILED',
    )
    assert.throws(
      () => validateBitmapDimensions(10_000, 10_000, maxEditorInputPixels),
      (error: unknown) => error instanceof EditorError && error.code === 'TOO_LARGE',
    )
  })

  it('converts normalized points back to export coordinates', () => {
    assert.deepEqual(denormalizePoint({ x: 0.25, y: 0.5 }, 800, 600), { x: 200, y: 300 })
  })

  it('maps contained landscape image points and ignores letterboxing', () => {
    const bounds = { left: 0, top: 0, width: 400, height: 800 } as DOMRect
    assert.deepEqual(normalizeContainPoint(200, 287.5, bounds, 1600, 900), { x: 0.5, y: 0 })
    assert.deepEqual(normalizeContainPoint(200, 512.5, bounds, 1600, 900), { x: 0.5, y: 1 })
    assert.equal(normalizeContainPoint(200, 200, bounds, 1600, 900), null)
  })

  it('maps contained portrait image points and ignores letterboxing', () => {
    const bounds = { left: 0, top: 0, width: 800, height: 400 } as DOMRect
    assert.deepEqual(normalizeContainPoint(287.5, 200, bounds, 900, 1600), { x: 0, y: 0.5 })
    assert.deepEqual(normalizeContainPoint(512.5, 200, bounds, 900, 1600), { x: 1, y: 0.5 })
    assert.equal(normalizeContainPoint(100, 200, bounds, 900, 1600), null)
  })

  it('wraps captions and keeps them within the line limit', () => {
    const context = {
      measureText: (text: string) => ({ width: text.length * 10 }) as TextMetrics,
    }

    const lines = wrapCaption('one two three four five six seven', 100, context)

    assert.equal(lines.length <= 3, true)
    assert.equal(lines.every((line) => line.length <= 11), true)
  })
})

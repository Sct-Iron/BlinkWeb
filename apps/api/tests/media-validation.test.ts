import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { MediaValidationError, validateUploadedMedia } from '../src/media-validation.ts'

function file(bytes: number[], name: string, type: string): File {
  return new File([new Uint8Array(bytes)], name, { type })
}

const jpegHeader = [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00]
const pngHeader = [
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xde,
]
const webpHeader = [
  0x52, 0x49, 0x46, 0x46, 0x1a, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
  0x56, 0x50, 0x38, 0x20, 0x0e, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
]

describe('server media validation', () => {
  it('accepts a valid JPEG based on its binary signature', async () => {
    const result = await validateUploadedMedia(file(jpegHeader, 'not-a-png.png', 'image/png'))
    assert.equal(result.contentType, 'image/jpeg')
  })

  it('accepts the supported PNG and WebP signatures', async () => {
    assert.equal((await validateUploadedMedia(file(pngHeader, 'photo.bin', 'application/octet-stream'))).contentType, 'image/png')
    assert.equal((await validateUploadedMedia(file(webpHeader, 'photo.jpg', 'image/jpeg'))).contentType, 'image/webp')
  })

  it('rejects spoofed extensions and browser MIME types', async () => {
    await assert.rejects(
      () => validateUploadedMedia(file([0x54, 0x45, 0x58, 0x54], 'photo.jpg', 'image/jpeg')),
      MediaValidationError,
    )
  })

  it('rejects invalid signatures and unsupported formats', async () => {
    await assert.rejects(() => validateUploadedMedia(file([0x47, 0x49, 0x46, 0x38, 0x39, 0x61], 'photo.gif', 'image/gif')), MediaValidationError)
    await assert.rejects(() => validateUploadedMedia(file([0x01, 0x02, 0x03], 'photo.bin', 'image/jpeg')), MediaValidationError)
  })

  it('rejects empty and oversized uploads', async () => {
    await assert.rejects(() => validateUploadedMedia(file([], 'empty.jpg', 'image/jpeg')), /empty/)
    const oversized = new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'large.jpg', { type: 'image/jpeg' })
    await assert.rejects(() => validateUploadedMedia(oversized), /10 MB/)
  })
})

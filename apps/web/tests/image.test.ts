import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  createImagePreviewUrl,
  maxImageBytes,
  revokeImagePreviewUrl,
  validateImageFile,
} from '../src/features/camera/image.ts'

function imageFile(size: number, type = 'image/jpeg'): File {
  return new File([new Uint8Array(size)], 'photo.jpg', { type })
}

describe('image capture helpers', () => {
  it('accepts a non-empty image within the size limit', () => {
    assert.equal(validateImageFile(imageFile(10)), null)
  })

  it('rejects empty files', () => {
    assert.equal(validateImageFile(imageFile(0)), 'The selected image is empty.')
  })

  it('rejects non-image files', () => {
    assert.equal(validateImageFile(imageFile(10, 'text/plain')), 'Choose a JPEG, PNG, or WebP image.')
  })

  it('accepts the supported upload formats', () => {
    for (const type of ['image/jpeg', 'image/png', 'image/webp']) {
      assert.equal(validateImageFile(imageFile(10, type)), null)
    }
  })

  it('rejects image formats outside the supported upload formats', () => {
    assert.equal(validateImageFile(imageFile(10, 'image/gif')), 'Choose a JPEG, PNG, or WebP image.')
  })

  it('rejects images larger than the upload limit', () => {
    assert.equal(validateImageFile(imageFile(maxImageBytes + 1)), 'Images must be 10 MB or smaller.')
  })

  it('creates and revokes a preview URL', () => {
    const originalCreate = URL.createObjectURL
    const originalRevoke = URL.revokeObjectURL
    let revokedUrl: string | undefined

    URL.createObjectURL = () => 'blob:test-image'
    URL.revokeObjectURL = (url: string) => { revokedUrl = url }

    try {
      const previewUrl = createImagePreviewUrl(imageFile(10))
      assert.equal(previewUrl, 'blob:test-image')
      revokeImagePreviewUrl(previewUrl)
      assert.equal(revokedUrl, 'blob:test-image')
    } finally {
      URL.createObjectURL = originalCreate
      URL.revokeObjectURL = originalRevoke
    }
  })
})

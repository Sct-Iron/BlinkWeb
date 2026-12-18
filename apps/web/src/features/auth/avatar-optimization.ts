const avatarMaxSide = 512
const avatarMaxBytesBeforeReencode = 200 * 1024

/** Resize and re-encode profile photos before upload; server-side signature validation remains authoritative. */
export async function optimizeAvatarImage(file: File): Promise<File> {
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    throw new Error('This profile picture could not be decoded. Choose another image.')
  }

  try {
    if (file.size <= avatarMaxBytesBeforeReencode && Math.max(bitmap.width, bitmap.height) <= avatarMaxSide) return file
    const scale = Math.min(1, avatarMaxSide / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Image processing is unavailable in this browser.')
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)

    const webp = await toBlob(canvas, 'image/webp', 0.82)
    const blob = webp?.type === 'image/webp' ? webp : await toBlob(canvas, 'image/jpeg', 0.82)
    if (!blob || !['image/webp', 'image/jpeg'].includes(blob.type)) {
      throw new Error('This profile picture could not be optimized. Choose another image.')
    }

    const extension = blob.type === 'image/webp' ? 'webp' : 'jpg'
    return new File([blob], `avatar.${extension}`, { type: blob.type, lastModified: Date.now() })
  } finally {
    bitmap.close()
  }
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality))
}

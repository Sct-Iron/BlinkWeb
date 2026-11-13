export const maxImageBytes = 10 * 1024 * 1024

export type ImageSource = 'camera' | 'file'

export interface CapturedImage {
  file: File
  source: ImageSource
  previewUrl: string
}

export function validateImageFile(file: File): string | null {
  if (!file.type.startsWith('image/')) return 'Choose an image file.'
  if (file.size <= 0) return 'The selected image is empty.'
  if (file.size > maxImageBytes) return 'Images must be 10 MB or smaller.'
  return null
}

export function createImagePreviewUrl(file: File): string {
  return URL.createObjectURL(file)
}

export function revokeImagePreviewUrl(previewUrl: string): void {
  URL.revokeObjectURL(previewUrl)
}

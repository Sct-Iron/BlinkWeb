import { supportedImageMimeTypes } from '@blinkweb/shared'

export const maxEditorSide = 1_080
export const preferredEditorBytes = 300_000
export const editorQualitySteps = [0.82, 0.72, 0.62] as const
export const maxEditorInputBytes = 10 * 1024 * 1024
export const maxEditorInputPixels = 50_000_000
export const editorCaptionMaxChars = 100
export const editorBrushWidth = 0.012
export const editorBrushColors = ['#ffffff', '#ff3b5c', '#ffd60a'] as const
export const editorImageMimeTypes = supportedImageMimeTypes


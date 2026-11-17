import { denormalizePoint } from './geometry.ts'
import type { Scene, Stroke } from '../types.ts'

const captionPaddingRatio = 0.05
const captionFontRatio = 0.045
const captionLineHeight = 1.2
const captionMaxLines = 3

interface TextMeasurer {
  measureText(text: string): TextMetrics
}

function fitTextToWidth(text: string, maxWidth: number, context: TextMeasurer): string {
  if (context.measureText(text).width <= maxWidth) return text

  let result = text
  while (result.length > 0 && context.measureText(`${result}…`).width > maxWidth) {
    result = result.slice(0, -1)
  }
  return result.length > 0 ? `${result}…` : '…'
}

export function wrapCaption(text: string, maxWidth: number, context: TextMeasurer): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return []

  const lines: string[] = []
  let current = ''

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word
    if (!current || context.measureText(candidate).width <= maxWidth) {
      current = candidate
      continue
    }

    lines.push(current)
    current = word
    if (lines.length === captionMaxLines) break
  }

  if (lines.length < captionMaxLines && current) lines.push(current)

  if (lines.length > captionMaxLines) lines.length = captionMaxLines
  if (words.length > 0 && lines.length === captionMaxLines) {
    const consumed = lines.join(' ').split(/\s+/).length
    if (consumed < words.length || context.measureText(lines[lines.length - 1]).width > maxWidth) {
      lines[lines.length - 1] = fitTextToWidth(lines[lines.length - 1], maxWidth, context)
    }
  }

  return lines.map((line, index) => {
    if (index !== lines.length - 1) return line
    return fitTextToWidth(line, maxWidth, context)
  })
}

function drawStroke(context: CanvasRenderingContext2D, stroke: Stroke, width: number, height: number): void {
  const points = stroke.points.map((point) => denormalizePoint(point, width, height))
  if (points.length === 0) return

  const lineWidth = Math.max(1, stroke.width * width)
  context.save()
  context.strokeStyle = stroke.color
  context.fillStyle = stroke.color
  context.lineWidth = lineWidth
  context.lineCap = 'round'
  context.lineJoin = 'round'

  if (points.length === 1) {
    context.beginPath()
    context.arc(points[0].x, points[0].y, lineWidth / 2, 0, Math.PI * 2)
    context.fill()
    context.restore()
    return
  }

  context.beginPath()
  context.moveTo(points[0].x, points[0].y)
  for (let index = 1; index < points.length - 1; index += 1) {
    const current = points[index]
    const next = points[index + 1]
    const midpointX = (current.x + next.x) / 2
    const midpointY = (current.y + next.y) / 2
    context.quadraticCurveTo(current.x, current.y, midpointX, midpointY)
  }

  const last = points[points.length - 1]
  const previous = points[points.length - 2]
  context.quadraticCurveTo(previous.x, previous.y, last.x, last.y)
  context.stroke()
  context.restore()
}

function drawCaption(context: CanvasRenderingContext2D, caption: string, width: number, height: number): void {
  if (!caption.trim()) return

  const fontSize = Math.max(16, width * captionFontRatio)
  const horizontalPadding = width * captionPaddingRatio
  const maxTextWidth = width - horizontalPadding * 2
  const lineHeight = fontSize * captionLineHeight
  context.save()
  context.font = `600 ${fontSize}px system-ui, sans-serif`
  context.textAlign = 'center'
  context.textBaseline = 'middle'

  const lines = wrapCaption(caption, maxTextWidth, context)
  const bandHeight = lineHeight * lines.length + horizontalPadding
  context.fillStyle = 'rgba(0, 0, 0, 0.55)'
  context.fillRect(0, height - bandHeight, width, bandHeight)
  context.fillStyle = '#ffffff'

  lines.forEach((line, index) => {
    const y = height - bandHeight / 2 + (index - (lines.length - 1) / 2) * lineHeight
    context.fillText(line, width / 2, y, maxTextWidth)
  })
  context.restore()
}

export function renderScene(
  context: CanvasRenderingContext2D,
  scene: Scene,
  width: number,
  height: number,
): void {
  context.fillStyle = '#000000'
  context.fillRect(0, 0, width, height)
  context.drawImage(scene.base, 0, 0, width, height)
  scene.strokes.forEach((stroke) => drawStroke(context, stroke, width, height))
  drawCaption(context, scene.caption, width, height)
}


import { lazy, Suspense, useCallback, useEffect, useRef, useState, type PointerEvent } from 'react'
import { editorBrushColors, editorBrushWidth } from '../config.ts'
import { useDrawing } from '../hooks/useDrawing.ts'
import { useEditorSession } from '../hooks/useEditorSession.ts'
import { exportImage } from '../lib/exportImage.ts'
import { normalizeContainPoint } from '../lib/geometry.ts'
import { renderScene } from '../lib/render.ts'
import type { EditorResult, EditorSource, NormalizedPoint, Scene } from '../types.ts'
import { CaptionBar } from './CaptionBar.tsx'
import { ColorStrip } from './ColorStrip.tsx'
import { TopBar } from './TopBar.tsx'
import '../../../styles/features/editor.css'

const CropTool = lazy(async () => {
  const module = await import('./CropTool.tsx')
  return { default: module.CropTool }
})

interface PhotoEditorProps {
  source: EditorSource
  onDone: (result: EditorResult) => void | Promise<void>
  onDiscard: () => void
}

interface CanvasLayerProps {
  scene: Scene
  isDrawing: boolean
  activeColor: string
  onCommit: (points: NormalizedPoint[], color: string) => void
  onPreviewChange: (hasPreview: boolean) => void
}

function resolveBrushColor(color: string, element: HTMLElement): string {
  const token = /^var\((--[^)]+)\)$/.exec(color)
  if (!token) return color

  const resolvedColor = getComputedStyle(element).getPropertyValue(token[1]).trim()
  if (!resolvedColor) throw new Error(`The editor color token ${token[1]} is unavailable.`)
  return resolvedColor
}

function editorErrorMessage(error: Error | null): string {
  return error?.message ?? 'The image editor could not be opened.'
}

function drawCanvas(
  canvas: HTMLCanvasElement,
  scene: Scene,
  previewPoints: NormalizedPoint[] = [],
  previewColor = '#ffffff',
): void {
  const pixelRatio = window.devicePixelRatio || 1
  const width = scene.base.width
  const height = scene.base.height
  canvas.width = Math.round(width * pixelRatio)
  canvas.height = Math.round(height * pixelRatio)
  canvas.style.aspectRatio = `${width} / ${height}`
  const context = canvas.getContext('2d')
  if (!context) return
  context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0)
  renderScene(context, {
    ...scene,
    strokes: previewPoints.length > 0
      ? [...scene.strokes, { color: previewColor, width: editorBrushWidth, points: previewPoints }]
      : scene.strokes,
  }, width, height)
}

function CanvasLayer({ scene, isDrawing, activeColor, onCommit, onPreviewChange }: CanvasLayerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const sceneRef = useRef(scene)
  const activeColorRef = useRef(activeColor)

  useEffect(() => {
    sceneRef.current = scene
    if (canvasRef.current) drawCanvas(canvasRef.current, scene)
  }, [scene])

  useEffect(() => {
    activeColorRef.current = activeColor
  }, [activeColor])

  const handlePreview = useCallback((points: NormalizedPoint[]) => {
    onPreviewChange(points.length > 0)
    const canvas = canvasRef.current
    if (canvas) {
      drawCanvas(canvas, sceneRef.current, points, resolveBrushColor(activeColorRef.current, canvas))
    }
  }, [onPreviewChange])

  const pointFromEvent = useCallback((event: PointerEvent<HTMLCanvasElement>) => {
    const currentScene = sceneRef.current
    const bounds = event.currentTarget.getBoundingClientRect()
    return normalizeContainPoint(
      event.clientX,
      event.clientY,
      bounds,
      currentScene.base.width,
      currentScene.base.height,
    )
  }, [])

  const handleCommit = useCallback((points: NormalizedPoint[]) => {
    const canvas = canvasRef.current
    if (canvas) onCommit(points, resolveBrushColor(activeColorRef.current, canvas))
  }, [onCommit])

  const drawing = useDrawing({ onCommit: handleCommit, onPreview: handlePreview, pointFromEvent })

  return (
    <canvas
      ref={canvasRef}
      className="editor-canvas"
      onPointerDown={isDrawing ? drawing.onPointerDown : undefined}
      onPointerMove={isDrawing ? drawing.onPointerMove : undefined}
      onPointerUp={isDrawing ? drawing.onPointerUp : undefined}
      onPointerCancel={isDrawing ? drawing.onPointerCancel : undefined}
      aria-label="Photo editor canvas"
    />
  )
}

export function PhotoEditor({ source, onDone, onDiscard }: PhotoEditorProps) {
  const { state, scene, setCaption, commitStroke, undo, commitCrop } = useEditorSession(source)
  const [isPreviewingStroke, setIsPreviewingStroke] = useState(false)
  const [isExporting, setIsExporting] = useState(false)
  const [exportError, setExportError] = useState<string | null>(null)
  const [isDrawing, setIsDrawing] = useState(false)
  const [activeColor, setActiveColor] = useState<string>(editorBrushColors[0].value)
  const [isCropping, setIsCropping] = useState(false)

  function selectColor(color: string) {
    setActiveColor(color)
  }

  async function handleDone() {
    if (!scene || isExporting) return
    setIsExporting(true)
    setExportError(null)
    try {
      await onDone(await exportImage(scene))
    } catch (error) {
      setExportError(editorErrorMessage(error instanceof Error ? error : null))
    } finally {
      setIsExporting(false)
    }
  }

  async function handleCropApply(result: EditorResult) {
    try {
      const bitmap = await createImageBitmap(result.blob, { imageOrientation: 'from-image' })
      commitCrop(bitmap)
      setIsCropping(false)
    } catch {
      setExportError('The cropped image could not be opened. Please try again.')
    }
  }

  if (state.status === 'loading') {
    return <section className="editor-panel"><p className="status-message">Preparing image editor...</p></section>
  }

  if (state.status === 'error') {
    return (
      <section className="editor-panel" role="alert">
        <p className="status-message">{editorErrorMessage(state.error)}</p>
        <button type="button" onClick={onDiscard}>Choose another image</button>
      </section>
    )
  }

  if (!scene) return null

  return (
    <section className="editor-panel editor-fullbleed" aria-label="Photo editor">
      <div className="editor-workarea" data-drawing={isDrawing || undefined}>
        <CanvasLayer
          scene={scene}
          isDrawing={isDrawing}
          activeColor={activeColor}
          onCommit={commitStroke}
          onPreviewChange={setIsPreviewingStroke}
        />
      </div>
      <TopBar
        isDrawing={isDrawing}
        hasStrokes={state.strokes.length > 0 || state.cropUndo.length > 0}
        disabled={isExporting}
        onClose={onDiscard}
        onUndo={undo}
        onStartDrawing={() => setIsDrawing(true)}
        onDoneDrawing={() => setIsDrawing(false)}
        onCrop={() => setIsCropping(true)}
      />
      <div className="editor-bottom-scrim">
        {isDrawing ? (
          <ColorStrip activeColor={activeColor} disabled={isExporting} onColorChange={selectColor} />
        ) : (
          <CaptionBar
            value={state.caption}
            disabled={isExporting}
            onChange={setCaption}
            onSend={() => void handleDone()}
          />
        )}
        {exportError && <p className="editor-export-error" role="alert">{exportError}</p>}
      </div>
      {isPreviewingStroke && <span className="visually-hidden">Drawing in progress</span>}
      {isCropping && (
        <Suspense fallback={<div className="editor-crop-loading" role="status" aria-label="Loading crop tool" />}>
          <CropTool
            scene={scene}
            onApply={(result) => void handleCropApply(result)}
            onCancel={() => setIsCropping(false)}
          />
        </Suspense>
      )}
    </section>
  )
}

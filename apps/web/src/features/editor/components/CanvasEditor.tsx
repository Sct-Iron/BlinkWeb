import { useCallback, useEffect, useRef, useState } from 'react'
import { editorBrushWidth } from '../config.ts'
import { exportImage } from '../lib/exportImage.ts'
import { renderScene } from '../lib/render.ts'
import { useDrawing } from '../hooks/useDrawing.ts'
import { useEditorSession } from '../hooks/useEditorSession.ts'
import type { EditorResult, EditorSource, NormalizedPoint, Scene } from '../types.ts'
import { CaptionInput } from './CaptionInput.tsx'
import { Toolbar } from './Toolbar.tsx'
import { WorkspaceIcon } from '../../../app/workspaceIcons'

interface CanvasEditorProps {
  source: EditorSource
  onDone: (result: EditorResult) => void
  onDiscard: () => void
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

export function CanvasEditor({ source, onDone, onDiscard }: CanvasEditorProps) {
  const { state, scene, setCaption, setBrushColor, commitStroke, undo } = useEditorSession(source)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const sceneRef = useRef<Scene | null>(null)
  const [previewPoints, setPreviewPoints] = useState<NormalizedPoint[]>([])
  const [isExporting, setIsExporting] = useState(false)
  const [exportError, setExportError] = useState<string | null>(null)
  const brushColorRef = useRef(state.brushColor)

  useEffect(() => {
    sceneRef.current = scene
  }, [scene])

  useEffect(() => {
    brushColorRef.current = state.brushColor
  }, [state.brushColor])

  useEffect(() => {
    if (scene && canvasRef.current) drawCanvas(canvasRef.current, scene)
  }, [scene])

  const handlePreview = useCallback((points: NormalizedPoint[]) => {
    setPreviewPoints(points)
    const currentScene = sceneRef.current
    if (currentScene && canvasRef.current) drawCanvas(canvasRef.current, currentScene, points, brushColorRef.current)
  }, [])

  const drawing = useDrawing({ onCommit: commitStroke, onPreview: handlePreview })

  async function handleDone() {
    if (!scene || isExporting) return
    setIsExporting(true)
    setExportError(null)
    try {
      onDone(await exportImage(scene))
    } catch (error) {
      setExportError(editorErrorMessage(error instanceof Error ? error : null))
    } finally {
      setIsExporting(false)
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
    <section className="editor-panel" aria-labelledby="editor-title">
      <div className="editor-heading">
        <button type="button" className="editor-icon-button" onClick={onDiscard} disabled={isExporting} aria-label="Discard photo">
          <WorkspaceIcon name="x" size={20} />
        </button>
        <h2 id="editor-title">Edit photo</h2>
        <button type="button" className="editor-icon-button" onClick={undo} disabled={isExporting || state.strokes.length === 0} aria-label="Undo last drawing">
          <WorkspaceIcon name="undo" size={20} />
        </button>
      </div>
      <div className="editor-workarea">
        <canvas
          ref={canvasRef}
          className="editor-canvas"
          onPointerDown={drawing.onPointerDown}
          onPointerMove={drawing.onPointerMove}
          onPointerUp={drawing.onPointerUp}
          onPointerCancel={drawing.onPointerCancel}
          aria-label="Photo editor canvas"
        />
        <Toolbar
          selectedColor={state.brushColor}
          disabled={isExporting}
          onColorChange={setBrushColor}
          onDone={() => void handleDone()}
          onDiscard={onDiscard}
        />
      </div>
      <CaptionInput value={state.caption} onChange={setCaption} />
      {exportError && <p className="status-message" role="alert">{exportError}</p>}
      {previewPoints.length > 0 && <span className="visually-hidden">Drawing in progress</span>}
    </section>
  )
}

import '../../../styles/features/editor.css'

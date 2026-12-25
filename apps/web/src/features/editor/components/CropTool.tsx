import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import Cropper, { type Area } from 'react-easy-crop'
import { ArrowLeft, RotateCcw } from 'lucide-react'
import { cropImage } from '../lib/cropImage.ts'
import { renderScene } from '../lib/render.ts'
import type { EditorResult, Scene } from '../types.ts'
import '../../../styles/features/crop-tool.css'

interface Props { scene: Scene; onApply: (result: EditorResult) => void; onCancel: () => void }
const ratios = [{ label: 'Original', value: 'original' }, { label: 'Free', value: 'free' }, { label: '1:1', value: 'square' }, { label: '4:5', value: 'portrait' }, { label: '9:16', value: 'story' }] as const
type Ratio = typeof ratios[number]['value']
type ResizeHandle = 'left' | 'right' | 'top' | 'bottom'
interface ResizeGesture { handle: ResizeHandle; x: number; y: number; width: number; height: number; shiftX: number; shiftY: number }

export function CropTool({ scene, onApply, onCancel }: Props) {
  const stageRef = useRef<HTMLDivElement>(null)
  const [imageUrl, setImageUrl] = useState('')
  const [crop, setCrop] = useState({ x: 0, y: 0 })
  const [zoom, setZoom] = useState(1)
  const [ratio, setRatio] = useState<Ratio>('original')
  const [cropperRevision, setCropperRevision] = useState(0)
  const [cropSize, setCropSize] = useState<{ width: number; height: number } | null>(null)
  const [stageSize, setStageSize] = useState({ width: 1, height: 1 })
  const [frameShift, setFrameShift] = useState({ x: 0, y: 0 })
  const resizeGesture = useRef<ResizeGesture | null>(null)
  const [area, setArea] = useState<Area | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const sourceCanvas = useMemo(() => {
    const canvas = document.createElement('canvas')
    canvas.width = scene.base.width
    canvas.height = scene.base.height
    const context = canvas.getContext('2d')
    if (context) renderScene(context, scene, canvas.width, canvas.height)
    return canvas
  }, [scene])
  useEffect(() => {
    let url = ''
    let active = true
    sourceCanvas.toBlob((blob) => {
      if (!blob || !active) return
      url = URL.createObjectURL(blob)
      setImageUrl(url)
    }, 'image/png')
    return () => { active = false; if (url) URL.revokeObjectURL(url) }
  }, [sourceCanvas])
  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setStageSize({ width: entry.contentRect.width, height: entry.contentRect.height })
    })
    observer.observe(stage)
    return () => observer.disconnect()
  }, [])

  const aspect = ratio === 'free' ? undefined : ratio === 'original' ? scene.base.width / scene.base.height
    : ratio === 'square' ? 1 : ratio === 'portrait' ? 4 / 5 : 9 / 16
  function reset() {
    setArea(null)
    setCrop({ x: 0, y: 0 })
    setZoom(1)
    setRatio('original')
    setCropSize(null)
    setFrameShift({ x: 0, y: 0 })
    setCropperRevision((revision) => revision + 1)
  }
  function selectRatio(nextRatio: Ratio) {
    setArea(null)
    setRatio(nextRatio)
    setCropSize(nextRatio === 'free' ? { width: stageSize.width * 0.72, height: stageSize.height * 0.72 } : null)
    setFrameShift({ x: 0, y: 0 })
    setCrop({ x: 0, y: 0 })
    setZoom(1)
    setCropperRevision((revision) => revision + 1)
  }
  function beginResize(event: PointerEvent<HTMLDivElement>, handle: ResizeHandle) {
    if (!cropSize) return
    event.preventDefault()
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    resizeGesture.current = { handle, x: event.clientX, y: event.clientY, width: cropSize.width, height: cropSize.height, shiftX: frameShift.x, shiftY: frameShift.y }
  }
  function moveResize(event: PointerEvent<HTMLDivElement>) {
    const gesture = resizeGesture.current
    if (!gesture) return
    event.preventDefault()
    event.stopPropagation()
    const dx = event.clientX - gesture.x
    const dy = event.clientY - gesture.y
    const centerX = stageSize.width / 2 + gesture.shiftX
    const centerY = stageSize.height / 2 + gesture.shiftY
    const minX = 16
    const minY = 16
    const maxX = stageSize.width - 16
    const maxY = stageSize.height - 16
    let width = gesture.width
    let height = gesture.height
    let nextCenterX = centerX
    let nextCenterY = centerY

    if (gesture.handle === 'left') {
      const fixedRight = centerX + gesture.width / 2
      const left = Math.max(minX, Math.min(fixedRight - 80, centerX - gesture.width / 2 + dx))
      width = fixedRight - left
      nextCenterX = (left + fixedRight) / 2
    } else if (gesture.handle === 'right') {
      const fixedLeft = centerX - gesture.width / 2
      const right = Math.max(fixedLeft + 80, Math.min(maxX, centerX + gesture.width / 2 + dx))
      width = right - fixedLeft
      nextCenterX = (fixedLeft + right) / 2
    } else if (gesture.handle === 'top') {
      const fixedBottom = centerY + gesture.height / 2
      const top = Math.max(minY, Math.min(fixedBottom - 80, centerY - gesture.height / 2 + dy))
      height = fixedBottom - top
      nextCenterY = (top + fixedBottom) / 2
    } else {
      const fixedTop = centerY - gesture.height / 2
      const bottom = Math.max(fixedTop + 80, Math.min(maxY, centerY + gesture.height / 2 + dy))
      height = bottom - fixedTop
      nextCenterY = (fixedTop + bottom) / 2
    }

    setRatio('free')
    setFrameShift({ x: nextCenterX - stageSize.width / 2, y: nextCenterY - stageSize.height / 2 })
    setCropSize({ width, height })
  }
  function endResize(event: PointerEvent<HTMLDivElement>) {
    event.preventDefault()
    event.stopPropagation()
    resizeGesture.current = null
  }
  const handles: ResizeHandle[] = ['left', 'right', 'top', 'bottom']
  async function apply() {
    if (!area || busy) return
    setBusy(true)
    setError('')
    try {
      const result = await cropImage(sourceCanvas, scene.base.width, scene.base.height, area)
      onApply({ blob: result.blob, type: result.type, width: result.width, height: result.height, overBudget: result.overBudget })
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The crop could not be exported.')
    } finally { setBusy(false) }
  }

  return <div className="crop-tool" role="dialog" aria-modal="true" aria-label="Crop photo">
    <div className="crop-top-controls">
      <button type="button" className="crop-back" onClick={onCancel} disabled={busy}><ArrowLeft size={19} strokeWidth={2} /><span>Back</span></button>
      <button type="button" className="crop-reset" onClick={reset} disabled={busy}><RotateCcw size={17} strokeWidth={2} /><span>Reset</span></button>
    </div>
    <div ref={stageRef} className="crop-easy-stage" style={{ '--crop-shift-x': `${frameShift.x}px`, '--crop-shift-y': `${frameShift.y}px` } as CSSProperties}>
      {imageUrl && <Cropper
        key={cropperRevision}
        image={imageUrl}
        crop={crop}
        zoom={zoom}
        {...(aspect ? { aspect } : {})}
        cropSize={cropSize ?? undefined}
        minZoom={1}
        maxZoom={3}
        showGrid
        cropShape="rect"
        objectFit="contain"
        classes={{ containerClassName: 'crop-easy-container', cropAreaClassName: 'crop-easy-area' }}
        onCropChange={setCrop}
        onZoomChange={setZoom}
        onCropComplete={(_, pixels) => {
          const scaleX = cropSize ? pixels.width / cropSize.width : 1
          const scaleY = cropSize ? pixels.height / cropSize.height : 1
          setArea({ ...pixels, x: pixels.x - frameShift.x * scaleX, y: pixels.y - frameShift.y * scaleY })
        }}
        onCropSizeChange={setCropSize}
      />}
      {imageUrl && cropSize && <div className="crop-resize-handles" style={{ width: cropSize.width, height: cropSize.height, transform: `translate(calc(-50% + ${frameShift.x}px), calc(-50% + ${frameShift.y}px))` }} aria-label="Resize crop area">
        {handles.map((handle) => <div key={handle} role="separator" tabIndex={0} className={`crop-resize-handle is-${handle}`} aria-label={`Resize crop ${handle.replace('-', ' ')}`}
          onPointerDown={(event) => beginResize(event, handle)} onPointerMove={moveResize} onPointerUp={endResize} onPointerCancel={endResize} />)}
      </div>}
    </div>
    <div className="crop-tool-controls">
      <div className="crop-ratios" role="group" aria-label="Crop aspect ratio">{ratios.map((item) => <button type="button" key={item.value} aria-pressed={ratio === item.value} onClick={() => selectRatio(item.value)}>{item.label}</button>)}</div>
      <span className="crop-divider crop-action-divider" aria-hidden="true" />
      <div className="crop-actions"><button type="button" onClick={onCancel} disabled={busy}>Cancel</button><button type="button" className="crop-apply" onClick={() => void apply()} disabled={busy || !area}>{busy ? 'Applying…' : 'Apply Crop'}</button></div>
      {error && <p role="alert">{error}</p>}
    </div>
  </div>
}

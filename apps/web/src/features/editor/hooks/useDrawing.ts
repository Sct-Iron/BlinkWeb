import { useCallback, useRef, type PointerEvent } from 'react'
import type { NormalizedPoint } from '../types.ts'

interface DrawingCallbacks {
  onCommit: (points: NormalizedPoint[]) => void
  onPreview?: (points: NormalizedPoint[]) => void
  pointFromEvent: (event: PointerEvent<HTMLCanvasElement>) => NormalizedPoint | null
}

export interface DrawingHandlers {
  onPointerDown: (event: PointerEvent<HTMLCanvasElement>) => void
  onPointerMove: (event: PointerEvent<HTMLCanvasElement>) => void
  onPointerUp: (event: PointerEvent<HTMLCanvasElement>) => void
  onPointerCancel: (event: PointerEvent<HTMLCanvasElement>) => void
}

export function useDrawing({ onCommit, onPreview, pointFromEvent }: DrawingCallbacks): DrawingHandlers {
  const activePointerRef = useRef<number | null>(null)
  const pointsRef = useRef<NormalizedPoint[]>([])
  const frameRef = useRef<number | null>(null)

  const onPointerDown = useCallback((event: PointerEvent<HTMLCanvasElement>) => {
    if (activePointerRef.current !== null) return
    const point = pointFromEvent(event)
    if (!point) return
    activePointerRef.current = event.pointerId
    pointsRef.current = [point]
    event.currentTarget.setPointerCapture(event.pointerId)
    onPreview?.(pointsRef.current)
  }, [onPreview, pointFromEvent])

  const onPointerMove = useCallback((event: PointerEvent<HTMLCanvasElement>) => {
    if (activePointerRef.current !== event.pointerId) return
    const point = pointFromEvent(event)
    if (!point) return
    pointsRef.current.push(point)
    if (frameRef.current === null) {
      frameRef.current = window.requestAnimationFrame(() => {
        frameRef.current = null
        onPreview?.([...pointsRef.current])
      })
    }
  }, [onPreview, pointFromEvent])

  const finish = useCallback((event: PointerEvent<HTMLCanvasElement>, commit: boolean) => {
    if (activePointerRef.current !== event.pointerId) return
    if (frameRef.current !== null) {
      window.cancelAnimationFrame(frameRef.current)
      frameRef.current = null
    }
    if (commit) onCommit(pointsRef.current)
    onPreview?.([])
    pointsRef.current = []
    activePointerRef.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }, [onCommit, onPreview])

  const onPointerUp = useCallback((event: PointerEvent<HTMLCanvasElement>) => finish(event, true), [finish])
  const onPointerCancel = useCallback((event: PointerEvent<HTMLCanvasElement>) => finish(event, false), [finish])

  return { onPointerDown, onPointerMove, onPointerUp, onPointerCancel }
}


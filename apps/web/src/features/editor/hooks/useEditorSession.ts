import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react'
import { editorBrushWidth } from '../config.ts'
import { EditorError } from '../errors.ts'
import { decodeEditorSource } from '../lib/decode.ts'
import type { EditorSource, NormalizedPoint, Scene, Stroke } from '../types.ts'

export type EditorSessionStatus = 'loading' | 'ready' | 'error'

export interface EditorSessionState {
  status: EditorSessionStatus
  base: ImageBitmap | null
  strokes: Stroke[]
  caption: string
  error: EditorError | null
  cropUndo: Array<{ base: ImageBitmap; strokes: Stroke[]; caption: string }>
}

type EditorAction =
  | { type: 'loading' }
  | { type: 'ready'; base: ImageBitmap }
  | { type: 'error'; error: EditorError }
  | { type: 'setCaption'; caption: string }
  | { type: 'commitStroke'; points: NormalizedPoint[]; color: string }
  | { type: 'undo' }
  | { type: 'crop'; base: ImageBitmap }

const initialState: EditorSessionState = {
  status: 'loading',
  base: null,
  strokes: [],
  caption: '',
  error: null,
  cropUndo: [],
}

function reducer(state: EditorSessionState, action: EditorAction): EditorSessionState {
  switch (action.type) {
    case 'loading':
      return { ...state, status: 'loading', base: null, strokes: [], caption: '', error: null }
    case 'ready':
      return { ...state, status: 'ready', base: action.base, strokes: [], caption: '', error: null, cropUndo: [] }
    case 'error':
      return { ...state, status: 'error', base: null, strokes: [], error: action.error }
    case 'setCaption':
      return { ...state, caption: action.caption }
    case 'commitStroke':
      if (action.points.length === 0) return state
      return {
        ...state,
        strokes: [...state.strokes, { color: action.color, width: editorBrushWidth, points: action.points }],
      }
    case 'undo':
      if (state.strokes.length > 0) return { ...state, strokes: state.strokes.slice(0, -1) }
      if (state.cropUndo.length === 0) return state
      { const previous = state.cropUndo[state.cropUndo.length - 1]; return { ...state, ...previous, cropUndo: state.cropUndo.slice(0, -1) } }
    case 'crop':
      if (!state.base) return state
      return { ...state, base: action.base, strokes: [], caption: '', cropUndo: [...state.cropUndo, { base: state.base, strokes: state.strokes, caption: state.caption }] }
  }
}

function toEditorError(error: unknown): EditorError {
  if (error instanceof EditorError) return error
  return new EditorError('DECODE_FAILED', 'The image could not be prepared for editing.')
}

export interface EditorSessionResult {
  state: EditorSessionState
  scene: Scene | null
  setCaption: (caption: string) => void
  commitStroke: (points: NormalizedPoint[], color: string) => void
  undo: () => void
  commitCrop: (base: ImageBitmap) => void
}

export function useEditorSession(source: EditorSource): EditorSessionResult {
  const [state, dispatch] = useReducer(reducer, initialState)
  const ownedBitmaps = useRef(new Set<ImageBitmap>())

  useEffect(() => {
    let active = true
    let decodedBase: ImageBitmap | null = null
    const bitmaps = ownedBitmaps.current
    dispatch({ type: 'loading' })

    void decodeEditorSource(source)
      .then((base) => {
        decodedBase = base
        bitmaps.add(base)
        if (!active) {
          base.close()
          return
        }
        dispatch({ type: 'ready', base })
      })
      .catch((error: unknown) => {
        if (active) dispatch({ type: 'error', error: toEditorError(error) })
      })

    return () => {
      active = false
      for (const bitmap of bitmaps) bitmap.close()
      bitmaps.clear()
      decodedBase?.close()
    }
  }, [source])

  const setCaption = useCallback((caption: string) => dispatch({ type: 'setCaption', caption }), [])
  const commitStroke = useCallback((points: NormalizedPoint[], color: string) => dispatch({ type: 'commitStroke', points, color }), [])
  const undo = useCallback(() => dispatch({ type: 'undo' }), [])
  const commitCrop = useCallback((base: ImageBitmap) => { ownedBitmaps.current.add(base); dispatch({ type: 'crop', base }) }, [])

  const scene = useMemo(
    () => state.base ? { base: state.base, strokes: state.strokes, caption: state.caption } : null,
    [state.base, state.strokes, state.caption],
  )

  return { state, scene, setCaption, commitStroke, undo, commitCrop }
}


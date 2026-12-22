import { useCallback, useEffect, useMemo, useReducer } from 'react'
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
}

type EditorAction =
  | { type: 'loading' }
  | { type: 'ready'; base: ImageBitmap }
  | { type: 'error'; error: EditorError }
  | { type: 'setCaption'; caption: string }
  | { type: 'commitStroke'; points: NormalizedPoint[]; color: string }
  | { type: 'undo' }

const initialState: EditorSessionState = {
  status: 'loading',
  base: null,
  strokes: [],
  caption: '',
  error: null,
}

function reducer(state: EditorSessionState, action: EditorAction): EditorSessionState {
  switch (action.type) {
    case 'loading':
      return { ...state, status: 'loading', base: null, strokes: [], caption: '', error: null }
    case 'ready':
      return { ...state, status: 'ready', base: action.base, strokes: [], caption: '', error: null }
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
      return state.strokes.length === 0
        ? state
        : { ...state, strokes: state.strokes.slice(0, -1) }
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
}

export function useEditorSession(source: EditorSource): EditorSessionResult {
  const [state, dispatch] = useReducer(reducer, initialState)

  useEffect(() => {
    let active = true
    let decodedBase: ImageBitmap | null = null
    dispatch({ type: 'loading' })

    void decodeEditorSource(source)
      .then((base) => {
        decodedBase = base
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
      decodedBase?.close()
    }
  }, [source])

  const setCaption = useCallback((caption: string) => dispatch({ type: 'setCaption', caption }), [])
  const commitStroke = useCallback((points: NormalizedPoint[], color: string) => dispatch({ type: 'commitStroke', points, color }), [])
  const undo = useCallback(() => dispatch({ type: 'undo' }), [])

  const scene = useMemo(
    () => state.base ? { base: state.base, strokes: state.strokes, caption: state.caption } : null,
    [state.base, state.strokes, state.caption],
  )

  return { state, scene, setCaption, commitStroke, undo }
}


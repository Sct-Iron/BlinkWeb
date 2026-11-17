export type EditorErrorCode =
  | 'EMPTY_INPUT'
  | 'UNSUPPORTED_TYPE'
  | 'TOO_LARGE'
  | 'DECODE_FAILED'
  | 'CANVAS_UNAVAILABLE'
  | 'ENCODE_FAILED'

export class EditorError extends Error {
  readonly code: EditorErrorCode

  constructor(code: EditorErrorCode, message: string = code) {
    super(message)
    this.name = 'EditorError'
    this.code = code
  }
}


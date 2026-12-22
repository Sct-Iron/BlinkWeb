import { Check, Pencil, Undo2, X } from 'lucide-react'

interface TopBarProps {
  isDrawing: boolean
  hasStrokes: boolean
  disabled: boolean
  onClose: () => void
  onUndo: () => void
  onStartDrawing: () => void
  onDoneDrawing: () => void
}

export function TopBar({
  isDrawing,
  hasStrokes,
  disabled,
  onClose,
  onUndo,
  onStartDrawing,
  onDoneDrawing,
}: TopBarProps) {
  return (
    <header className="editor-topbar" aria-label="Photo editor controls">
      {isDrawing ? (
        <button
          type="button"
          className="editor-overlay-icon-button"
          onClick={onUndo}
          disabled={disabled || !hasStrokes}
          aria-label="Undo last drawing"
          title="Undo last drawing"
        >
          <Undo2 size={21} aria-hidden="true" />
        </button>
      ) : (
        <button
          type="button"
          className="editor-overlay-icon-button"
          onClick={onClose}
          disabled={disabled}
          aria-label="Close photo editor"
          title="Close photo editor"
        >
          <X size={21} aria-hidden="true" />
        </button>
      )}

      {isDrawing ? (
        <button
          type="button"
          className="editor-done-drawing"
          onClick={onDoneDrawing}
          disabled={disabled}
          aria-label="Done drawing"
        >
          <Check size={19} aria-hidden="true" />
          <span>Done</span>
        </button>
      ) : (
        <button
          type="button"
          className="editor-overlay-icon-button"
          onClick={onStartDrawing}
          disabled={disabled}
          aria-label="Start drawing"
          title="Start drawing"
        >
          <Pencil size={20} aria-hidden="true" />
        </button>
      )}
    </header>
  )
}

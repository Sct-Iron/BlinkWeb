import { Check, Crop, Pencil, Undo2, X } from 'lucide-react'

interface TopBarProps {
  isDrawing: boolean
  hasStrokes: boolean
  disabled: boolean
  onClose: () => void
  onUndo: () => void
  onStartDrawing: () => void
  onDoneDrawing: () => void
  onCrop: () => void
}

export function TopBar({
  isDrawing,
  hasStrokes,
  disabled,
  onClose,
  onUndo,
  onStartDrawing,
  onDoneDrawing,
  onCrop,
}: TopBarProps) {
  return (
    <header className="editor-topbar" aria-label="Photo editor controls">
      <div className="editor-tools">
        {hasStrokes && <button type="button" className="editor-overlay-icon-button" onClick={onUndo} disabled={disabled} aria-label="Undo last edit" title="Undo last edit"><Undo2 size={21} aria-hidden="true" /></button>}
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
      </div>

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
        <div className="editor-tools">
        <button type="button" className="editor-overlay-icon-button" onClick={onCrop} disabled={disabled} aria-label="Crop photo" title="Crop photo"><Crop size={20} aria-hidden="true" /></button>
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
        </div>
      )}
    </header>
  )
}

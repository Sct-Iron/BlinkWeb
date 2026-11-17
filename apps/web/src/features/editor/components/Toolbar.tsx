import { editorBrushColors } from '../config.ts'

interface ToolbarProps {
  selectedColor: string
  canUndo: boolean
  disabled: boolean
  onColorChange: (color: string) => void
  onUndo: () => void
  onDone: () => void
  onDiscard: () => void
}

export function Toolbar({
  selectedColor,
  canUndo,
  disabled,
  onColorChange,
  onUndo,
  onDone,
  onDiscard,
}: ToolbarProps) {
  return (
    <div className="editor-toolbar">
      <fieldset className="editor-colors" disabled={disabled}>
        <legend>Brush color</legend>
        {editorBrushColors.map((color) => (
          <label key={color} className="editor-color-option">
            <input
              type="radio"
              name="editor-brush-color"
              value={color}
              checked={selectedColor === color}
              onChange={() => onColorChange(color)}
            />
            <span style={{ backgroundColor: color }} aria-hidden="true" />
            <span className="visually-hidden">{color}</span>
          </label>
        ))}
      </fieldset>
      <div className="editor-actions">
        <button type="button" onClick={onUndo} disabled={disabled || !canUndo}>Undo</button>
        <button type="button" onClick={onDiscard} disabled={disabled}>Discard</button>
        <button type="button" onClick={onDone} disabled={disabled}>Done</button>
      </div>
    </div>
  )
}


import { Trash2 } from 'lucide-react'
import { editorBrushColors } from '../config.ts'
import { WorkspaceIcon } from '../../../app/workspaceIcons'

interface ToolbarProps {
  selectedColor: string
  disabled: boolean
  onColorChange: (color: string) => void
  onDone: () => void
  onDiscard: () => void
}

function colorName(color: string): string {
  if (color.toLowerCase() === '#ffffff' || color.toLowerCase() === '#fff') return 'White'
  if (color.toLowerCase() === '#ff3b5c') return 'Red'
  if (color.toLowerCase() === '#ffd60a') return 'Yellow'
  return color
}

export function Toolbar({
  selectedColor,
  disabled,
  onColorChange,
  onDone,
  onDiscard,
}: ToolbarProps) {
  return (
    <div className="editor-toolbar">
      <fieldset className="editor-colors" disabled={disabled}>
        <legend><WorkspaceIcon name="brush" size={18} /><span>Brush color</span></legend>
        {editorBrushColors.map((color) => (
          <label key={color} className="editor-color-option">
            <input
              type="radio"
              name="editor-brush-color"
              value={color}
              checked={selectedColor === color}
              aria-label={`${colorName(color)} brush`}
              onChange={() => onColorChange(color)}
            />
            <span style={{ backgroundColor: color }} aria-hidden="true" />
            <span className="visually-hidden">{colorName(color)} brush</span>
          </label>
        ))}
      </fieldset>
      <div className="editor-actions">
        <button type="button" className="workspace-button workspace-button-ghost" onClick={onDiscard} disabled={disabled}>
          <span><Trash2 size={18} aria-hidden="true" />Discard</span>
        </button>
        <button type="button" className="workspace-button workspace-button-primary editor-done" onClick={onDone} disabled={disabled}>
          <span><WorkspaceIcon name="check" size={18} />{disabled ? 'Preparing…' : 'Done'}</span>
        </button>
      </div>
    </div>
  )
}


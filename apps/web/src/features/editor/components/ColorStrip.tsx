import { editorBrushColors } from '../config.ts'

interface ColorStripProps {
  activeColor: string
  disabled: boolean
  onColorChange: (color: string) => void
}

export function ColorStrip({ activeColor, disabled, onColorChange }: ColorStripProps) {
  return (
    <div className="editor-color-strip" role="group" aria-label="Drawing colors">
      {editorBrushColors.map(({ name, value }) => (
        <button
          key={name}
          type="button"
          className={`editor-color-swatch${activeColor === value ? ' is-selected' : ''}`}
          style={{ backgroundColor: value }}
          onClick={() => onColorChange(value)}
          disabled={disabled}
          aria-label={`${name} drawing color`}
          aria-pressed={activeColor === value}
          title={name}
        />
      ))}
    </div>
  )
}

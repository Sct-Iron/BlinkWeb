import { editorCaptionMaxChars } from '../config.ts'

interface CaptionInputProps {
  value: string
  onChange: (value: string) => void
}

export function CaptionInput({ value, onChange }: CaptionInputProps) {
  return (
    <label className="editor-caption">
      Caption
      <input
        value={value}
        maxLength={editorCaptionMaxChars}
        onChange={(event) => onChange(event.target.value)}
        aria-describedby="editor-caption-count"
      />
      <span id="editor-caption-count">{value.length}/{editorCaptionMaxChars}</span>
    </label>
  )
}


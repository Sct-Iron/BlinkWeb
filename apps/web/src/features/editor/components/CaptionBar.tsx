import { useId } from 'react'
import { Send } from 'lucide-react'
import { editorCaptionMaxChars } from '../config.ts'

interface CaptionBarProps {
  value: string
  disabled: boolean
  onChange: (value: string) => void
  onSend: () => void
}

export function CaptionBar({ value, disabled, onChange, onSend }: CaptionBarProps) {
  const inputId = useId()
  return (
    <div className="editor-caption-bar">
      <label className="visually-hidden" htmlFor={inputId}>Add a caption</label>
      <input
        id={inputId}
        value={value}
        placeholder="Add a caption"
        maxLength={editorCaptionMaxChars}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        autoComplete="off"
      />
      <button
        type="button"
        className="editor-caption-send"
        onClick={onSend}
        disabled={disabled}
        aria-label="Continue with photo"
        title="Continue"
      >
        <Send size={19} aria-hidden="true" />
      </button>
    </div>
  )
}

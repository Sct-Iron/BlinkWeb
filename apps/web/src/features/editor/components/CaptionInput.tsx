import { useId } from 'react'
import { editorCaptionMaxChars } from '../config.ts'
import { WorkspaceIcon } from '../../../app/workspaceIcons'

interface CaptionInputProps {
  value: string
  onChange: (value: string) => void
}

export function CaptionInput({ value, onChange }: CaptionInputProps) {
  const id = useId()
  return (
    <label className="editor-caption">
      <span className="editor-caption-label">
        <WorkspaceIcon name="caption" size={18} />
        <span className="visually-hidden">Caption</span>
      </span>
      <input
        value={value}
        placeholder="Add a caption"
        maxLength={editorCaptionMaxChars}
        onChange={(event) => onChange(event.target.value)}
        aria-describedby={`${id}-count`}
      />
      <span id={`${id}-count`} aria-live="off">{value.length}/{editorCaptionMaxChars}</span>
    </label>
  )
}


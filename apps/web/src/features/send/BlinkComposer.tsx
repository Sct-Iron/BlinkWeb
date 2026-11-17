import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import type { User } from 'firebase/auth'
import { createBlink } from '../auth/apiClient'
import { CameraPanel } from '../camera/CameraPanel'
import { createImagePreviewUrl, revokeImagePreviewUrl, validateImageFile } from '../camera/image'
import { CanvasEditor } from '../editor/components/CanvasEditor'
import type { EditorResult } from '../editor/types'

interface BlinkComposerProps {
  user: User
}

export function BlinkComposer({ user }: BlinkComposerProps) {
  const [image, setImage] = useState<File | null>(null)
  const [recipientId, setRecipientId] = useState('')
  const [durationSeconds, setDurationSeconds] = useState(5)
  const [message, setMessage] = useState('')
  const [isBusy, setIsBusy] = useState(false)
  const [isCameraOpen, setIsCameraOpen] = useState(false)
  const [editorSource, setEditorSource] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [idempotencyKey, setIdempotencyKey] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    return () => {
      if (previewUrl) revokeImagePreviewUrl(previewUrl)
    }
  }, [previewUrl])

  function selectImage(nextImage: File | null) {
    setPreviewUrl(null)
    setImage(null)
    setIdempotencyKey(null)

    if (!nextImage) return
    const validationError = validateImageFile(nextImage)
    if (validationError) {
      setMessage(validationError)
      return
    }

    setImage(nextImage)
    setPreviewUrl(createImagePreviewUrl(nextImage))
    setIdempotencyKey(crypto.randomUUID())
    setMessage('')
  }

  function openEditor(nextImage: File | null) {
    if (!nextImage) return
    const validationError = validateImageFile(nextImage)
    if (validationError) {
      setMessage(validationError)
      return
    }

    selectImage(null)
    setEditorSource(nextImage)
    setIsCameraOpen(false)
    setMessage('')
  }

  function handleImageChange(event: ChangeEvent<HTMLInputElement>) {
    openEditor(event.target.files?.[0] ?? null)
  }

  function discardImage() {
    selectImage(null)
    setEditorSource(null)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  function handleEditorDone(result: EditorResult) {
    const extension = result.type === 'image/webp' ? 'webp' : 'jpg'
    const editedFile = new File([result.blob], `blink-${Date.now()}.${extension}`, { type: result.type })
    setEditorSource(null)
    selectImage(editedFile)
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    if (!image || !idempotencyKey || !recipientId.trim()) {
      setMessage('Choose an image and enter the recipient ID.')
      return
    }

    setIsBusy(true)
    setMessage('')
    try {
      const result = await createBlink(user, {
        image,
        recipientId: recipientId.trim(),
        durationSeconds,
        idempotencyKey,
      })
      setMessage(`Blink ${result.blinkId} was created.`)
      selectImage(null)
      setRecipientId('')
      form.reset()
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Blink creation failed.')
    } finally {
      setIsBusy(false)
    }
  }

  return (
    <section className="composer-panel" aria-labelledby="composer-title">
      <h2 id="composer-title">Send a Blink</h2>
      {isCameraOpen ? (
        <CameraPanel
          onCaptured={openEditor}
          onCancel={() => setIsCameraOpen(false)}
        />
      ) : editorSource ? (
        <CanvasEditor source={editorSource} onDone={handleEditorDone} onDiscard={discardImage} />
      ) : (
        <button type="button" onClick={() => setIsCameraOpen(true)} disabled={isBusy}>Use camera</button>
      )}
      {!editorSource && <form onSubmit={(event) => void handleSubmit(event)}>
        <label>
          Photo
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
            capture="environment"
            onChange={handleImageChange}
          />
        </label>
        {previewUrl && (
          <div>
            <img className="composer-preview" src={previewUrl} alt="Selected Blink preview" />
            <button type="button" onClick={discardImage} disabled={isBusy}>
              Discard photo
            </button>
          </div>
        )}
        <label>
          Recipient user ID
          <input value={recipientId} onChange={(event) => setRecipientId(event.target.value)} required />
        </label>
        <label>
          View duration
          <select value={durationSeconds} onChange={(event) => setDurationSeconds(Number(event.target.value))}>
            {[1, 2, 5, 10].map((seconds) => <option key={seconds} value={seconds}>{seconds} seconds</option>)}
          </select>
        </label>
        <button type="submit" disabled={isBusy}>
          {isBusy ? 'Sending...' : 'Send Blink'}
        </button>
      </form>}
      {message && <p className="status-message" role="status">{message}</p>}
    </section>
  )
}

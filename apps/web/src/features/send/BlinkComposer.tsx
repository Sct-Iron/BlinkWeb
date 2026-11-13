import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import type { User } from 'firebase/auth'
import { createBlink } from '../auth/apiClient'
import { CameraPanel } from '../camera/CameraPanel'
import { createImagePreviewUrl, revokeImagePreviewUrl, validateImageFile } from '../camera/image'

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
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [idempotencyKey, setIdempotencyKey] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    return () => {
      if (previewUrl) revokeImagePreviewUrl(previewUrl)
    }
  }, [previewUrl])

  function selectImage(nextImage: File | null) {
    if (previewUrl) revokeImagePreviewUrl(previewUrl)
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

  function handleImageChange(event: ChangeEvent<HTMLInputElement>) {
    selectImage(event.target.files?.[0] ?? null)
  }

  function discardImage() {
    selectImage(null)
    if (fileInputRef.current) fileInputRef.current.value = ''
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
          onCaptured={(file) => {
            selectImage(file)
            setIsCameraOpen(false)
          }}
          onCancel={() => setIsCameraOpen(false)}
        />
      ) : (
        <button type="button" onClick={() => setIsCameraOpen(true)} disabled={isBusy}>Use camera</button>
      )}
      <form onSubmit={(event) => void handleSubmit(event)}>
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
      </form>
      {message && <p className="status-message" role="status">{message}</p>}
    </section>
  )
}

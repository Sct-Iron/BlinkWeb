import { useState, type ChangeEvent, type FormEvent } from 'react'
import type { User } from 'firebase/auth'
import { createBlink } from '../auth/apiClient'

interface BlinkComposerProps {
  user: User
}

export function BlinkComposer({ user }: BlinkComposerProps) {
  const [image, setImage] = useState<File | null>(null)
  const [recipientId, setRecipientId] = useState('')
  const [durationSeconds, setDurationSeconds] = useState(5)
  const [message, setMessage] = useState('')
  const [isBusy, setIsBusy] = useState(false)

  function handleImageChange(event: ChangeEvent<HTMLInputElement>) {
    setImage(event.target.files?.[0] ?? null)
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    if (!image || !recipientId.trim()) {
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
        idempotencyKey: crypto.randomUUID(),
      })
      setMessage(`Blink ${result.blinkId} was created.`)
      setImage(null)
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
      <form onSubmit={(event) => void handleSubmit(event)}>
        <label>
          Photo
          <input type="file" accept="image/*" onChange={handleImageChange} required />
        </label>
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

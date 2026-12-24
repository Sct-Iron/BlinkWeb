import { useEffect, useRef, useState } from 'react'
import type { User } from 'firebase/auth'
import type { InboxItem } from '@blinkweb/shared'
import { acknowledgeBlink, claimBlink, closeBlink, getBlinkImage } from '../auth/apiClient'
import { ApiRequestError } from '../auth/api-error'

interface BlinkViewerProps {
  user: User
  item: InboxItem
  senderName: string
  onFinished: () => void
}

export function BlinkViewer({ user, item, senderName, onFinished }: BlinkViewerProps) {
  const [imageUrl, setImageUrl] = useState<string | null>(null)
  const [imageToken, setImageToken] = useState<string | null>(null)
  const [remainingMs, setRemainingMs] = useState(0)
  const [message, setMessage] = useState('Opening Blink...')
  const [isClosing, setIsClosing] = useState(false)
  const deadlineRef = useRef(0)

  useEffect(() => {
    let isCurrent = true
    let objectUrl: string | undefined

    async function openBlink() {
      try {
        const claim = await claimBlink(user, item.blinkId)
        const blob = await getBlinkImage(user, item.blinkId, claim.imageToken)
        const acknowledgement = await acknowledgeBlink(user, item.blinkId, claim.imageToken)
        objectUrl = URL.createObjectURL(blob)

        if (!isCurrent) {
          URL.revokeObjectURL(objectUrl)
          return
        }

        setImageToken(claim.imageToken)
        setImageUrl(objectUrl)
        setRemainingMs(acknowledgement.remainingMs)
        deadlineRef.current = Date.now() + acknowledgement.remainingMs
        setMessage('')
      } catch (error) {
        console.error('Blink could not be opened.', {
          status: error instanceof ApiRequestError ? error.status : undefined,
          code: error instanceof ApiRequestError ? error.code : undefined,
          reason: error instanceof Error ? error.message : String(error),
        })
        if (isCurrent) setMessage(error instanceof ApiRequestError && error.status === 410
          ? 'This Blink is no longer available.'
          : 'This Blink could not be opened. Check your connection and try again.')
      }
    }

    void openBlink()
    return () => {
      isCurrent = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [item.blinkId, user])

  useEffect(() => {
    if (!imageUrl || deadlineRef.current <= 0) return

    const timer = window.setInterval(() => {
      const nextRemainingMs = Math.max(0, deadlineRef.current - Date.now())
      setRemainingMs(nextRemainingMs)
      if (nextRemainingMs === 0) {
        if (imageUrl) URL.revokeObjectURL(imageUrl)
        setImageUrl(null)
        setImageToken(null)
        setMessage('This Blink has expired.')
      }
    }, 250)

    return () => window.clearInterval(timer)
  }, [imageUrl])

  async function handleClose() {
    if (!imageToken) {
      onFinished()
      return
    }

    setIsClosing(true)
    try {
      await closeBlink(user, item.blinkId, imageToken)
      onFinished()
    } catch (error) {
      console.error('Blink could not be closed.', {
        status: error instanceof ApiRequestError ? error.status : undefined,
        code: error instanceof ApiRequestError ? error.code : undefined,
        reason: error instanceof Error ? error.message : String(error),
      })
      setMessage('This Blink could not be closed. Try again.')
      setIsClosing(false)
    }
  }

  return (
    <section className="viewer-panel" aria-labelledby="viewer-title">
      <div className="viewer-heading">
        <h2 id="viewer-title">Blink from {senderName}</h2>
        <button
          type="button"
          className="workspace-button workspace-button-small"
          onClick={() => void handleClose()}
          disabled={isClosing}
        >
          {isClosing ? 'Closing...' : 'Close'}
        </button>
      </div>
      {message && <p className="status-message" role="status">{message}</p>}
      {imageUrl && (
        <>
          <img className="blink-image" src={imageUrl} alt="Ephemeral Blink" />
          <p className="viewer-countdown" aria-live="polite">
            {Math.ceil(remainingMs / 1000)} seconds remaining
          </p>
        </>
      )}
    </section>
  )
}

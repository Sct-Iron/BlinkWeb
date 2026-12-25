import { useEffect, useRef, useState } from 'react'
import { acknowledgeLinkBlink, claimLinkBlink, closeLinkBlink, getLinkBlinkImage } from '../auth/apiClient'
import { ApiRequestError } from '../auth/api-error'

interface BlinkLinkViewerProps {
  blinkId: string
  shareToken: string
}

export function BlinkLinkViewer({ blinkId, shareToken }: BlinkLinkViewerProps) {
  const [imageUrl, setImageUrl] = useState<string | null>(null)
  const [imageToken, setImageToken] = useState<string | null>(null)
  const [remainingMs, setRemainingMs] = useState(0)
  const [message, setMessage] = useState('Opening Blink...')
  const [isClosing, setIsClosing] = useState(false)
  const deadlineRef = useRef(0)

  useEffect(() => {
    let current = true
    let objectUrl: string | undefined

    async function openBlink() {
      try {
        const claim = await claimLinkBlink(blinkId, shareToken)
        const image = await getLinkBlinkImage(blinkId, shareToken, claim.imageToken)
        const opened = await acknowledgeLinkBlink(blinkId, shareToken, claim.imageToken)
        objectUrl = URL.createObjectURL(image)
        if (!current) {
          URL.revokeObjectURL(objectUrl)
          return
        }
        setImageToken(claim.imageToken)
        setImageUrl(objectUrl)
        setRemainingMs(opened.remainingMs)
        deadlineRef.current = Date.now() + opened.remainingMs
        setMessage('')
      } catch (error) {
        console.error('Link Blink could not be opened.', {
          status: error instanceof ApiRequestError ? error.status : undefined,
          code: error instanceof ApiRequestError ? error.code : undefined,
        })
        if (current) setMessage(error instanceof ApiRequestError && error.status === 410
          ? 'This Blink is no longer available.'
          : 'This Blink link is invalid or could not be opened. Check your connection and try again.')
      }
    }

    void openBlink()
    return () => {
      current = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [blinkId, shareToken])

  useEffect(() => {
    if (!imageUrl || deadlineRef.current <= 0) return
    const timer = window.setInterval(() => {
      const left = Math.max(0, deadlineRef.current - Date.now())
      setRemainingMs(left)
      if (left === 0) {
        URL.revokeObjectURL(imageUrl)
        setImageUrl(null)
        setImageToken(null)
        setMessage('This Blink has expired.')
      }
    }, 250)
    return () => window.clearInterval(timer)
  }, [imageUrl])

  async function closeBlink() {
    if (!imageToken) return
    setIsClosing(true)
    try {
      await closeLinkBlink(blinkId, shareToken, imageToken)
      URL.revokeObjectURL(imageUrl!)
      setImageUrl(null)
      setImageToken(null)
      setMessage('This Blink has been closed.')
    } catch {
      setMessage('This Blink could not be closed. Try again.')
      setIsClosing(false)
    }
  }

  return (
    <main className="viewer-panel blink-link-viewer" aria-labelledby="viewer-title">
      <div className="viewer-heading">
        <h1 id="viewer-title">A Blink for you</h1>
        {imageUrl && (
          <button type="button" className="blink-link-close" onClick={() => void closeBlink()} disabled={isClosing}>
            {isClosing ? 'Closing...' : 'Close'}
          </button>
        )}
      </div>
      {message && <p className="status-message" role="status">{message}</p>}
      {imageUrl && (
        <>
          <img className="blink-image" src={imageUrl} alt="Ephemeral Blink" />
          <p className="viewer-countdown" aria-live="polite">{Math.ceil(remainingMs / 1000)} seconds remaining</p>
        </>
      )}
      <aside className="blink-link-invitation">
        <p>Want to create and send your own Blinks?</p>
        <a href="/auth">Join BlinkWeb</a>
      </aside>
    </main>
  )
}

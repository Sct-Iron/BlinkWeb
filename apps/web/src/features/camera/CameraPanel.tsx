import { useEffect, useState } from 'react'
import { useCamera } from './useCamera'
import { validateImageFile } from './image'

interface CameraPanelProps {
  onCaptured: (file: File) => void
  onChooseFile: () => void
}

export function CameraPanel({ onCaptured, onChooseFile }: CameraPanelProps) {
  const {
    videoRef,
    state,
    error,
    start,
    stop,
    switchCamera,
    capture,
  } = useCamera()
  const [message, setMessage] = useState('')

  useEffect(() => {
    void start()
  }, [start])

  async function handleCapture() {
    setMessage('')
    try {
      const file = await capture()
      const validationError = validateImageFile(file)
      if (validationError) {
        setMessage(validationError)
        return
      }
      onCaptured(file)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'The camera image could not be captured.')
    }
  }

  return (
    <div className="camera-panel">
      <div className="camera-heading">
        <h3>Take a photo</h3>
        <button type="button" onClick={onChooseFile}>Use file instead</button>
      </div>
      <video
        ref={videoRef}
        className="camera-preview"
        autoPlay
        muted
        playsInline
        aria-label="Live camera preview"
      />
      {state === 'idle' && (
        <button type="button" onClick={() => void start()}>Enable camera</button>
      )}
      {state === 'requesting' && <p className="status-message">Requesting camera permission...</p>}
      {state === 'live' && (
        <div className="camera-actions">
          <button type="button" onClick={() => void handleCapture()}>Capture photo</button>
          <button type="button" onClick={() => void switchCamera()}>Switch camera</button>
          <button type="button" onClick={stop}>Stop camera</button>
        </div>
      )}
      {(error || message) && <p className="status-message" role="alert">{error ?? message}</p>}
      {state === 'error' && <button type="button" onClick={() => void start()}>Try camera again</button>}
    </div>
  )
}

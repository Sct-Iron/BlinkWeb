import { useEffect, useRef, useState } from 'react'
import { useCamera } from './useCamera'
import { validateImageFile } from './image'
import { WorkspaceIcon } from '../../app/workspaceIcons'

interface CameraPanelProps {
  onCaptured: (file: File) => void
  onChooseFile: () => void
}

export function CameraPanel({ onCaptured, onChooseFile }: CameraPanelProps) {
  const {
    videoRef,
    state,
    facingMode,
    error,
    start,
    stop,
    switchCamera,
    capture,
  } = useCamera()
  const [message, setMessage] = useState('')
  const autoStartedRef = useRef(false)

  useEffect(() => {
    let active = true
    void navigator.permissions?.query({ name: 'camera' as PermissionName }).then((permission) => {
      if (!active || permission.state !== 'granted' || autoStartedRef.current) return
      autoStartedRef.current = true
      void start()
    }).catch(() => {
      // Some browsers do not expose camera permission state. Keep the explicit
      // Use camera button as the fallback in those browsers.
    })
    return () => { active = false }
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
    <div className={`camera-panel camera-state-${state}`}>
      <div className="camera-heading">
        <h3>Send a Blink</h3>
        <button type="button" className="camera-attachment" onClick={onChooseFile}><WorkspaceIcon name="paperclip" size={18} />Choose a photo</button>
      </div>
      <div className="camera-viewfinder">
        <video
          ref={videoRef}
          className="camera-preview"
          data-facing-mode={facingMode}
          style={{ transform: facingMode === 'user' ? 'rotateY(180deg)' : 'none' }}
          autoPlay
          muted
          playsInline
          aria-label="Live camera preview"
        />
        {state === 'idle' && (
          <div className="camera-idle">
            <span className="camera-diamond"><WorkspaceIcon name="camera" size={40} /></span>
            <p>Take a photo or choose one from your device.</p>
            <button type="button" className="workspace-button workspace-button-primary" onClick={() => void start()}>
              <span><WorkspaceIcon name="camera" size={18} />Use camera</span>
            </button>
          </div>
        )}
        {state === 'requesting' && <p className="camera-starting" role="status">Starting your camera…</p>}
        {state === 'live' && (
          <>
            <button type="button" className="camera-close workspace-icon-button" onClick={stop} aria-label="Close camera" title="Close camera">
              <WorkspaceIcon name="x" size={20} />
            </button>
          </>
        )}
        <div className="camera-controls">
          <button type="button" className="camera-attachment" onClick={onChooseFile} aria-label="Choose a photo from your device">
            <WorkspaceIcon name="paperclip" size={22} />
          </button>
          <button type="button" className="camera-shutter" onClick={() => void handleCapture()} disabled={state !== 'live'} aria-label="Capture photo">
            <span />
          </button>
          <button type="button" onClick={() => void switchCamera()} disabled={state !== 'live'} aria-label="Switch camera">
            <WorkspaceIcon name="flip" size={22} />
          </button>
        </div>
      </div>
      {(error || message) && <p className="status-message" role="alert">{error ?? message}</p>}
      {state === 'error' && <button type="button" onClick={() => void start()}>Try camera again</button>}
    </div>
  )
}
import '../../styles/features/camera.css'

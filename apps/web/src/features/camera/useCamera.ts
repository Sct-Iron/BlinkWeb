import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'

export type CameraFacingMode = 'user' | 'environment'
export type CameraState = 'idle' | 'requesting' | 'live' | 'error'

export const cameraStartupTimeoutMs = 10_000

export interface UseCameraResult {
  videoRef: RefObject<HTMLVideoElement | null>
  state: CameraState
  facingMode: CameraFacingMode
  error: string | null
  start: () => Promise<void>
  stop: () => void
  switchCamera: () => Promise<void>
  capture: () => Promise<File>
}

function cameraErrorMessage(error: unknown): string {
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError' || error.name === 'PermissionDeniedError') {
      return 'Camera permission was denied. You can choose an image file instead.'
    }
    if (error.name === 'NotFoundError' || error.name === 'DevicesNotFoundError') {
      return 'No camera was found on this device.'
    }
    if (error.name === 'NotReadableError' || error.name === 'TrackStartError') {
      return 'The camera is busy or unavailable. Close other apps using it and try again.'
    }
    if (error.name === 'TimeoutError') {
      return 'The camera did not provide a usable preview in time. You can choose an image file instead.'
    }
  }

  return 'The camera could not be started. You can choose an image file instead.'
}

function stopStream(stream: MediaStream | null): void {
  stream?.getTracks().forEach((track) => track.stop())
}

function cameraError(name: string, message: string): DOMException {
  return new DOMException(message, name)
}

async function getUserMediaWithTimeout(constraints: MediaStreamConstraints): Promise<MediaStream> {
  let timedOut = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const request = navigator.mediaDevices.getUserMedia(constraints).then((stream) => {
    if (timedOut) stopStream(stream)
    return stream
  })

  try {
    return await Promise.race([
      request,
      new Promise<MediaStream>((_, reject) => {
        timer = setTimeout(() => {
          timedOut = true
          reject(cameraError('TimeoutError', 'The camera did not respond in time.'))
        }, cameraStartupTimeoutMs)
      }),
    ])
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

function waitForVideoFrame(video: HTMLVideoElement): Promise<void> {
  if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.videoWidth > 0 && video.videoHeight > 0) {
    return Promise.resolve()
  }

  return new Promise((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const deadline = Date.now() + cameraStartupTimeoutMs

    const cleanup = () => {
      video.removeEventListener('loadeddata', check)
      if (timer !== undefined) clearTimeout(timer)
    }

    const check = () => {
      if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.videoWidth > 0 && video.videoHeight > 0) {
        cleanup()
        resolve()
        return
      }

      if (Date.now() >= deadline) {
        cleanup()
        reject(cameraError('TimeoutError', 'The camera did not provide a video frame in time.'))
        return
      }

      timer = setTimeout(check, 50)
    }

    video.addEventListener('loadeddata', check)
    check()
  })
}

export function useCamera(): UseCameraResult {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const requestIdRef = useRef(0)
  const mountedRef = useRef(true)
  const facingModeRef = useRef<CameraFacingMode>('environment')
  const [state, setState] = useState<CameraState>('idle')
  const [facingMode, setFacingMode] = useState<CameraFacingMode>('environment')
  const [error, setError] = useState<string | null>(null)

  const stop = useCallback(() => {
    requestIdRef.current += 1
    stopStream(streamRef.current)
    streamRef.current = null
    if (videoRef.current) videoRef.current.srcObject = null
    if (mountedRef.current) {
      setState('idle')
      setError(null)
    }
  }, [])

  const startWithMode = useCallback(async (mode: CameraFacingMode): Promise<void> => {
    mountedRef.current = true

    if (!navigator.mediaDevices?.getUserMedia) {
      setError('This browser does not support camera access. You can choose an image file instead.')
      setState('error')
      return
    }

    const requestId = requestIdRef.current + 1
    requestIdRef.current = requestId
    stopStream(streamRef.current)
    streamRef.current = null
    if (videoRef.current) videoRef.current.srcObject = null
    setState('requesting')
    setError(null)

    try {
      const stream = await getUserMediaWithTimeout({
        video: { facingMode: { ideal: mode } },
        audio: false,
      })

      if (!mountedRef.current || requestId !== requestIdRef.current) {
        stopStream(stream)
        return
      }

      streamRef.current = stream
      if (videoRef.current) {
        videoRef.current.srcObject = stream
        await videoRef.current.play().catch(() => undefined)
        await waitForVideoFrame(videoRef.current)
      } else {
        throw cameraError('NotReadableError', 'The camera preview is unavailable.')
      }
      const actualFacingMode = stream.getVideoTracks()[0]?.getSettings().facingMode
      const resolvedMode: CameraFacingMode = actualFacingMode === 'user' || actualFacingMode === 'environment'
        ? actualFacingMode
        : mode
      facingModeRef.current = resolvedMode
      setFacingMode(resolvedMode)
      setState('live')
    } catch (caughtError) {
      if (!mountedRef.current || requestId !== requestIdRef.current) return
      stopStream(streamRef.current)
      streamRef.current = null
      if (videoRef.current) videoRef.current.srcObject = null
      setState('error')
      setError(cameraErrorMessage(caughtError))
    }
  }, [])

  const start = useCallback(() => startWithMode(facingModeRef.current), [startWithMode])

  const switchCamera = useCallback(() => {
    const nextMode: CameraFacingMode = facingMode === 'environment' ? 'user' : 'environment'
    return startWithMode(nextMode)
  }, [facingMode, startWithMode])

  const capture = useCallback(async (): Promise<File> => {
    const video = videoRef.current
    if (state !== 'live' || !video || video.videoWidth <= 0 || video.videoHeight <= 0) {
      throw new Error('The camera preview is not ready.')
    }

    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    const context = canvas.getContext('2d')
    if (!context) throw new Error('The camera image could not be prepared.')

    // Match the mirrored front-camera preview in the saved photo. Rear-camera
    // captures and uploaded images keep their original orientation.
    if (facingModeRef.current === 'user') {
      context.translate(canvas.width, 0)
      context.scale(-1, 1)
    }
    context.drawImage(video, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((result) => {
        if (result) resolve(result)
        else reject(new Error('The camera image could not be encoded.'))
      }, 'image/jpeg', 0.85)
    })

    return new File([blob], `blink-${Date.now()}.jpg`, { type: 'image/jpeg' })
  }, [state])

  useEffect(() => {
    const video = videoRef.current
    return () => {
      mountedRef.current = false
      stopStream(streamRef.current)
      streamRef.current = null
      if (video) video.srcObject = null
    }
  }, [])

  return { videoRef, state, facingMode, error, start, stop, switchCamera, capture }
}

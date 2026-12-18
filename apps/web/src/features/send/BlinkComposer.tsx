import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import type { User } from 'firebase/auth'
import { createBlink, createStory } from '../auth/apiClient'
import { listFriends } from '../auth/friendService'
import { getPublicProfileByUid, type UsernameSearchResult } from '../auth/usernameSearchService'
import { createImagePreviewUrl, revokeImagePreviewUrl, validateImageFile } from '../camera/image'
import type { EditorResult } from '../editor/types'
import { WorkspaceIcon } from '../../app/workspaceIcons'

const CameraPanel = lazy(async () => {
  const module = await import('../camera/CameraPanel')
  return { default: module.CameraPanel }
})

const CanvasEditor = lazy(async () => {
  const module = await import('../editor/components/CanvasEditor')
  return { default: module.CanvasEditor }
})

interface BlinkComposerProps {
  user: User
  onImmersiveChange?: (immersive: boolean) => void
}

export function BlinkComposer({ user, onImmersiveChange }: BlinkComposerProps) {
  const [image, setImage] = useState<File | null>(null)
  const [recipientUid, setRecipientUid] = useState('')
  const [friends, setFriends] = useState<UsernameSearchResult[]>([])
  const [friendsMessage, setFriendsMessage] = useState<string | null>(null)
  const [areFriendsLoading, setAreFriendsLoading] = useState(true)
  const [durationSeconds, setDurationSeconds] = useState(5)
  const [message, setMessage] = useState('')
  const [isBusy, setIsBusy] = useState(false)
  const [isFriendSendOpen, setIsFriendSendOpen] = useState(false)
  const [isCameraOpen, setIsCameraOpen] = useState(true)
  const [editorSource, setEditorSource] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [idempotencyKey, setIdempotencyKey] = useState<string | null>(null)
  const [storyIdempotencyKey, setStoryIdempotencyKey] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const loadFriends = useCallback(async () => {
    setAreFriendsLoading(true)
    try {
      const friendRecords = await listFriends(user.uid)
      const profiles = await Promise.all(friendRecords.map(async (friend) => {
        try {
          return await getPublicProfileByUid(user, friend.uid)
        } catch {
          return null
        }
      }))
      setFriends(profiles.filter((profile): profile is UsernameSearchResult => profile !== null))
      setFriendsMessage(null)
    } catch {
      setFriends([])
      setFriendsMessage('Your friends could not be loaded. Refresh and try again.')
    } finally {
      setAreFriendsLoading(false)
    }
  }, [user])

  useEffect(() => {
    void Promise.resolve().then(() => loadFriends())
  }, [loadFriends])

  useEffect(() => {
    return () => {
      if (previewUrl) revokeImagePreviewUrl(previewUrl)
    }
  }, [previewUrl])

  useEffect(() => {
    onImmersiveChange?.(Boolean(editorSource || image || isFriendSendOpen))
  }, [editorSource, image, isFriendSendOpen, onImmersiveChange])

  function selectImage(nextImage: File | null) {
    setPreviewUrl(null)
    setImage(null)
    setIdempotencyKey(null)
    setStoryIdempotencyKey(null)
    setIsFriendSendOpen(false)

    if (!nextImage) return
    const validationError = validateImageFile(nextImage)
    if (validationError) {
      setMessage(validationError)
      return
    }

    setImage(nextImage)
    setPreviewUrl(createImagePreviewUrl(nextImage))
    setIdempotencyKey(crypto.randomUUID())
    setStoryIdempotencyKey(crypto.randomUUID())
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
    const file = event.target.files?.[0] ?? null
    event.target.value = ''
    openEditor(file)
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

  async function handlePostToStory() {
    if (!image || !storyIdempotencyKey) {
      setMessage('Choose and edit a photo first.')
      return
    }

    setIsBusy(true)
    setMessage('')
    try {
      await createStory(user, image, storyIdempotencyKey)
      setMessage('Story posted. It will expire after 24 hours.')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Story could not be posted.')
    } finally {
      setIsBusy(false)
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    if (!image || !idempotencyKey || !recipientUid) {
      setMessage('Choose an image and a friend.')
      return
    }

    setIsBusy(true)
    setMessage('')
    try {
      const result = await createBlink(user, {
        image,
        recipientId: recipientUid,
        durationSeconds,
        idempotencyKey,
      })
      setMessage(`Blink ${result.blinkId} was created.`)
      selectImage(null)
      setRecipientUid('')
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
        <Suspense fallback={<p className="status-message" role="status">Loading camera...</p>}>
          <CameraPanel
            onCaptured={openEditor}
            onChooseFile={() => {
              setIsCameraOpen(false)
              fileInputRef.current?.click()
            }}
          />
        </Suspense>
      ) : editorSource ? (
        <Suspense fallback={<p className="status-message" role="status">Loading image editor...</p>}>
          <CanvasEditor source={editorSource} onDone={handleEditorDone} onDiscard={discardImage} />
        </Suspense>
      ) : (
        <button type="button" onClick={() => setIsCameraOpen(true)} disabled={isBusy}>Use camera</button>
      )}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
        capture="environment"
        onChange={handleImageChange}
        aria-label="Choose a photo for your Blink"
        hidden
      />
      {!editorSource && image && <form onSubmit={(event) => void handleSubmit(event)}>
        {previewUrl && (
          <div>
            <img className="composer-preview" src={previewUrl} alt="Selected Blink preview" />
            <button type="button" onClick={discardImage} disabled={isBusy}>
              Discard photo
            </button>
          </div>
        )}
        <div className="destination-actions" aria-label="Choose where to share this photo">
          <button type="button" onClick={() => void handlePostToStory()} disabled={isBusy || !image}>
            {isBusy ? 'Working...' : 'Post to Story'}
          </button>
          <span>or</span>
          <button type="button" onClick={() => setIsFriendSendOpen(true)} disabled={isBusy || !image}>
            Send to a friend
          </button>
        </div>
        {isFriendSendOpen && <div className="friend-send-options">
          <label>
            Friend
            <select
              value={recipientUid}
              onChange={(event) => setRecipientUid(event.target.value)}
              disabled={areFriendsLoading || friends.length === 0 || isBusy}
              required
            >
              <option value="">{areFriendsLoading ? 'Loading friends...' : 'Choose a friend'}</option>
              {friends.map((friend) => <option key={friend.uid} value={friend.uid}>{friend.displayName} (@{friend.username})</option>)}
            </select>
          </label>
          {friendsMessage && <p className="status-message" role="alert">{friendsMessage}</p>}
          {!areFriendsLoading && !friendsMessage && friends.length === 0 && <p className="status-message">Add a friend before sending a Blink.</p>}
          <button
            type="button"
            className={`bw-icon-btn bw-tilt-hover${areFriendsLoading ? ' is-spinning' : ''}`}
            onClick={() => void loadFriends()}
            disabled={areFriendsLoading || isBusy}
            aria-label="Refresh friends"
            title="Refresh friends"
          >
            <WorkspaceIcon name="refresh" size={18} />
          </button>
          <label>
            View duration
            <select value={durationSeconds} onChange={(event) => setDurationSeconds(Number(event.target.value))}>
              {[1, 2, 5, 10].map((seconds) => <option key={seconds} value={seconds}>{seconds} seconds</option>)}
            </select>
          </label>
          <button type="submit" disabled={isBusy}>
            {isBusy ? 'Sending...' : 'Send Blink'}
          </button>
        </div>}
      </form>}
      {message && <p className="status-message" role="status">{message}</p>}
    </section>
  )
}

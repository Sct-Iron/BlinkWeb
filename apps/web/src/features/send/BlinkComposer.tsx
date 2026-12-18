import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import type { User } from 'firebase/auth'
import { createBlink, createStory } from '../auth/apiClient'
import { friendsQueryOptions, publicProfileQueryOptions } from '../auth/queries'
import { createImagePreviewUrl, revokeImagePreviewUrl, validateImageFile } from '../camera/image'
import type { EditorResult } from '../editor/types'
import { WorkspaceIcon } from '../../app/workspaceIcons'
import { queryKeys } from '../../app/queryClient'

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
  const [message, setMessage] = useState('')
  const [isBusy, setIsBusy] = useState(false)
  const [isFriendSendOpen, setIsFriendSendOpen] = useState(false)
  const [isCameraOpen, setIsCameraOpen] = useState(true)
  const [editorSource, setEditorSource] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [idempotencyKey, setIdempotencyKey] = useState<string | null>(null)
  const [storyIdempotencyKey, setStoryIdempotencyKey] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const client = useQueryClient()
  const friendsQuery = useQuery(friendsQueryOptions(user))
  const friendRecords = friendsQuery.data ?? []
  const friendProfileQueries = useQueries({
    queries: friendRecords.map((friend) => publicProfileQueryOptions(user, friend.uid)),
  })
  const friends = useMemo(() => friendProfileQueries.flatMap((query) => query.data ? [query.data] : []), [friendProfileQueries])
  const areFriendsLoading = friendsQuery.isLoading || friendProfileQueries.some((query) => query.isLoading)

  async function loadFriends() {
    await client.invalidateQueries({ queryKey: queryKeys.friends(user.uid) })
    await friendsQuery.refetch()
  }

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

  async function sendToFriend(friendUid: string) {
    if (!image || !idempotencyKey) {
      setMessage('Choose and edit a photo first.')
      return
    }

    setIsBusy(true)
    setMessage('')
    try {
      const result = await createBlink(user, {
        image,
        recipientId: friendUid,
        durationSeconds: 5,
        idempotencyKey,
      })
      setMessage(`Blink ${result.blinkId} was created.`)
      selectImage(null)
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
      {!editorSource && image && <form>
        <div className="composer-heading">
          <button type="button" className="composer-back" onClick={discardImage} disabled={isBusy} aria-label="Discard photo and go back">
            <WorkspaceIcon name="back" size={20} />
          </button>
          <h2>Send to</h2>
        </div>
        {previewUrl && (
          <div className="composer-preview-wrap">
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
          <h3>Or send to a friend</h3>
          {friendsQuery.isError && <p className="status-message" role="alert">Your friends could not be loaded. Refresh and try again.</p>}
          {!areFriendsLoading && !friendsQuery.isError && friends.length === 0 && <p className="status-message">Add a friend before sending a Blink.</p>}
          <ul className="composer-friend-list">
            {friends.map((friend) => (
              <li key={friend.uid}>
                {friend.photoURL
                  ? <img className="composer-friend-avatar" src={friend.photoURL} alt="" width={44} height={44} />
                  : <span className="composer-friend-avatar" aria-hidden="true">{friend.displayName.trim().charAt(0).toUpperCase()}</span>}
                <span className="composer-friend-copy">
                  <strong>{friend.displayName}</strong>
                  <small>@{friend.username}</small>
                </span>
                <button type="button" className="composer-friend-send" onClick={() => void sendToFriend(friend.uid)} disabled={isBusy}>
                  <WorkspaceIcon name="send" size={16} />Send
                </button>
              </li>
            ))}
          </ul>
          {areFriendsLoading && <p className="status-message">Loading friends...</p>}
          <button
            type="button"
            className={`workspace-icon-button workspace-tilt-on-hover${areFriendsLoading ? ' is-spinning' : ''}`}
            onClick={() => void loadFriends()}
            disabled={areFriendsLoading || isBusy}
            aria-label="Refresh friends"
            title="Refresh friends"
          >
            <WorkspaceIcon name="refresh" size={18} />
          </button>
        </div>}
      </form>}
      {message && <p className="status-message" role="status">{message}</p>}
    </section>
  )
}
import '../../styles/features/composer.css'

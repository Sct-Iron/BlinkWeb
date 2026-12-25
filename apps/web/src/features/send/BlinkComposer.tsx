import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { X } from 'lucide-react'
import type { User } from 'firebase/auth'
import { createBlink, createStory } from '../auth/apiClient'
import { ApiRequestError } from '../auth/api-error'
import { friendsQueryOptions, publicProfileQueryOptions } from '../auth/queries'
import { createImagePreviewUrl, revokeImagePreviewUrl, validateImageFile } from '../camera/image'
import type { EditorResult } from '../editor/types'
import { WorkspaceIcon } from '../../app/workspaceIcons'
import { queryKeys } from '../../app/queryClient'
import '../../styles/features/composer.css'

const CameraPanel = lazy(async () => {
  const module = await import('../camera/CameraPanel')
  return { default: module.CameraPanel }
})

const PhotoEditor = lazy(async () => {
  const module = await import('../editor/components/PhotoEditor')
  return { default: module.PhotoEditor }
})

interface BlinkComposerProps {
  user: User
  onImmersiveChange?: (immersive: boolean) => void
  onSuccess: (message: string) => void
  onSendFailure?: (attempt: {
    image: File
    recipientId: string
    durationSeconds: number
    idempotencyKey: string
  }) => void
  directRecipientId?: string
  directRecipientName?: string
  onClose?: () => void
}

type ComposerFlow =
  | { screen: 'camera' }
  | { screen: 'editing'; source: File }
  | {
      screen: 'sharing'
      image: File
      previewUrl: string
      blinkKey: string
      storyKey: string
      friendPickerOpen: boolean
      deliveryMode: 'FRIEND' | 'LINK'
      shareUrl: string | null
    }

export function BlinkComposer({ user, onImmersiveChange, onSuccess, onSendFailure, directRecipientId, directRecipientName, onClose }: BlinkComposerProps) {
  const [flow, setFlow] = useState<ComposerFlow>({ screen: 'camera' })
  const [message, setMessage] = useState('')
  const [isBusy, setIsBusy] = useState(false)
  const [durationSeconds, setDurationSeconds] = useState(5)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const client = useQueryClient()
  const friendsQuery = useQuery(friendsQueryOptions(user))
  const friendRecords = friendsQuery.data ?? []
  const friendProfileQueries = useQueries({
    queries: friendRecords.map((friend) => publicProfileQueryOptions(user, friend.uid)),
  })
  const friends = useMemo(() => friendProfileQueries.flatMap((query) => query.data ? [query.data] : []), [friendProfileQueries])
  const areFriendsLoading = friendsQuery.isLoading || friendProfileQueries.some((query) => query.isLoading)
  const previewUrl = flow.screen === 'sharing' ? flow.previewUrl : null

  useEffect(() => () => {
    if (previewUrl) revokeImagePreviewUrl(previewUrl)
  }, [previewUrl])

  useEffect(() => {
    onImmersiveChange?.(flow.screen !== 'camera')
  }, [flow.screen, onImmersiveChange])

  function openEditor(source: File | null) {
    if (!source) return
    const validationError = validateImageFile(source)
    if (validationError) {
      setMessage(validationError)
      return
    }
    setMessage('')
    setFlow({ screen: 'editing', source })
  }

  function handleImageChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null
    event.target.value = ''
    openEditor(file)
  }

  function discardDraft() {
    setMessage('')
    setFlow({ screen: 'camera' })
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  function handleEditorDone(result: EditorResult) {
    const extension = result.type === 'image/webp' ? 'webp' : 'jpg'
    const editedImage = new File([result.blob], `blink-${Date.now()}.${extension}`, { type: result.type })
    setFlow({
      screen: 'sharing',
      image: editedImage,
      previewUrl: createImagePreviewUrl(editedImage),
      blinkKey: crypto.randomUUID(),
      storyKey: crypto.randomUUID(),
      friendPickerOpen: false,
      deliveryMode: 'FRIEND',
      shareUrl: null,
    })
    setMessage('')
  }

  async function handlePostToStory() {
    if (flow.screen !== 'sharing') return
    setIsBusy(true)
    setMessage('')
    try {
      await createStory(user, flow.image, flow.storyKey)
      setFlow({ screen: 'camera' })
      onSuccess('Your story has been posted successfully.')
      void client.invalidateQueries({ queryKey: queryKeys.stories(user.uid) })
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Story could not be posted.')
    } finally {
      setIsBusy(false)
    }
  }

  async function sendToFriend(friendUid: string) {
    if (flow.screen !== 'sharing') return
    const friend = friends.find((candidate) => candidate.uid === friendUid)
    if (!friend) {
      setMessage('That friend is no longer available. Try again after your friends list updates.')
      return
    }

    setIsBusy(true)
    setMessage('')
    try {
      await createBlink(user, {
        image: flow.image,
        deliveryMode: 'FRIEND',
        recipientId: friendUid,
        durationSeconds,
        idempotencyKey: flow.blinkKey,
      })
      setFlow({ screen: 'camera' })
      onSuccess(`Blink has been sent to '${friend.username}'`)
      void client.invalidateQueries({ queryKey: queryKeys.inbox(user.uid) })
      if (directRecipientId) void client.invalidateQueries({ queryKey: queryKeys.conversation(user.uid, directRecipientId) })
    } catch (error) {
      console.error('Blink could not be sent.', {
        status: error instanceof ApiRequestError ? error.status : undefined,
        code: error instanceof ApiRequestError ? error.code : undefined,
        reason: error instanceof Error ? error.message : String(error),
      })
      if (onSendFailure) {
        onSendFailure({
          image: flow.image,
          recipientId: friendUid,
          durationSeconds,
          idempotencyKey: flow.blinkKey,
        })
      } else {
        setMessage(error instanceof ApiRequestError && error.status === 403
          ? 'This friend is no longer available. Try again after your friends list updates.'
          : 'Your Blink could not be sent. Check your connection and try again.')
      }
    } finally {
      setIsBusy(false)
    }
  }

  async function retryFriends() {
    await client.invalidateQueries({ queryKey: queryKeys.friends(user.uid) })
    await friendsQuery.refetch()
  }

  async function createShareLink() {
    if (flow.screen !== 'sharing') return
    setIsBusy(true)
    setMessage('')
    try {
      const result = await createBlink(user, {
        image: flow.image,
        deliveryMode: 'LINK',
        durationSeconds,
        idempotencyKey: flow.blinkKey,
      })
      if (!result.shareUrl) throw new Error('The Blink link could not be created.')
      setFlow({ ...flow, shareUrl: result.shareUrl })
      onSuccess('Your Blink link is ready to share.')
    } catch (error) {
      if (error instanceof ApiRequestError && error.code === 'LINK_ALREADY_CREATED') {
        setFlow({ ...flow, blinkKey: crypto.randomUUID(), shareUrl: null })
      }
      setMessage(error instanceof Error ? error.message : 'The Blink link could not be created.')
    } finally {
      setIsBusy(false)
    }
  }

  async function copyShareLink() {
    if (flow.screen !== 'sharing' || !flow.shareUrl) return
    try {
      await navigator.clipboard.writeText(flow.shareUrl)
      onSuccess('Blink link copied to clipboard.')
    } catch {
      setMessage('The link could not be copied. Select and copy the link instead.')
    }
  }

  async function shareLink() {
    if (flow.screen !== 'sharing' || !flow.shareUrl) return
    if (!navigator.share) return copyShareLink()
    try {
      await navigator.share({ title: 'A Blink for you', text: 'Open this Blink before it disappears.', url: flow.shareUrl })
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') return
      setMessage('The share sheet could not be opened. You can copy the link instead.')
    }
  }

  return (
    <section className={`composer-panel${directRecipientId ? ' conversation-composer-panel' : ''}`} aria-labelledby="composer-title">
      {onClose && (
        <button
          className="conversation-compose-close"
          type="button"
          onClick={onClose}
          aria-label="Back to conversation"
        >
          <X size={20} aria-hidden="true" />
        </button>
      )}
      <h2 id="composer-title">Send a Blink</h2>

      {flow.screen === 'camera' && (
        <Suspense fallback={<p className="status-message" role="status">Loading camera...</p>}>
          <CameraPanel
            onCaptured={openEditor}
            onChooseFile={() => fileInputRef.current?.click()}
          />
        </Suspense>
      )}

      {flow.screen === 'editing' && (
        <Suspense fallback={<p className="status-message" role="status">Loading image editor...</p>}>
          <PhotoEditor source={flow.source} onDone={handleEditorDone} onDiscard={discardDraft} />
        </Suspense>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
        onChange={handleImageChange}
        aria-label="Choose a photo for your Blink"
        hidden
      />

      {flow.screen === 'sharing' && (
        <form>
          <div className="composer-heading">
            <h2>Choose how to share</h2>
          </div>
          <div className="composer-preview-section">
            <div className="composer-preview-wrap">
              <img className="composer-preview" src={flow.previewUrl} alt="Selected Blink preview" />
            </div>
            <button type="button" className="composer-discard" onClick={discardDraft} disabled={isBusy}>Discard photo</button>
          </div>
          <label className="composer-timer">
            <span>How long should it be visible?</span>
            <select
              value={durationSeconds}
              onChange={(event) => setDurationSeconds(Number(event.target.value))}
              disabled={isBusy}
            >
              {Array.from({ length: 10 }, (_, index) => index + 1).map((seconds) => (
                <option key={seconds} value={seconds}>{seconds} {seconds === 1 ? 'second' : 'seconds'}</option>
              ))}
            </select>
          </label>
          {!directRecipientId && !flow.shareUrl && (
            <div className="composer-delivery-options" aria-label="Blink delivery method">
              <button type="button" aria-pressed={flow.deliveryMode === 'FRIEND'} onClick={() => setFlow({ ...flow, deliveryMode: 'FRIEND', friendPickerOpen: !flow.friendPickerOpen })} disabled={isBusy}>Send to a friend</button>
              <button type="button" aria-pressed={flow.deliveryMode === 'LINK'} onClick={() => setFlow({ ...flow, deliveryMode: 'LINK', friendPickerOpen: false })} disabled={isBusy}>Share as a link</button>
            </div>
          )}
          {flow.deliveryMode === 'LINK' && !flow.shareUrl && (
            <p className="composer-link-warning">Anyone with the link can open this Blink. The link expires after 7 days, and the Blink disappears after your chosen viewing time.</p>
          )}
          <div className="destination-actions" aria-label="Choose where to share this photo">
            {!directRecipientId && !flow.shareUrl && (
              <button type="button" onClick={() => void handlePostToStory()} disabled={isBusy}>
                {isBusy ? 'Working...' : 'Post to Story'}
              </button>
            )}
            {flow.deliveryMode !== 'LINK' && directRecipientId && (
              <button type="button" onClick={() => void sendToFriend(directRecipientId)} disabled={isBusy}>
                {isBusy ? 'Sending…' : `Send to ${directRecipientName ?? 'friend'}`}
              </button>
            )}
            {flow.deliveryMode === 'LINK' && (flow.shareUrl
              ? <div className="composer-share-result">
                  <label htmlFor="blink-share-url">Your private Blink link</label>
                  <input id="blink-share-url" value={flow.shareUrl} readOnly onFocus={(event) => event.currentTarget.select()} />
                  <button type="button" onClick={() => void copyShareLink()}>Copy link</button>
                  <button type="button" onClick={() => void shareLink()}>Share link</button>
                </div>
              : <button type="button" onClick={() => void createShareLink()} disabled={isBusy}>{isBusy ? 'Creating link...' : 'Create Blink link'}</button>)}
          </div>

          {flow.deliveryMode === 'FRIEND' && flow.friendPickerOpen && !directRecipientId && (
            <div className="friend-send-options">
              <h3>Choose a friend</h3>
              {friendsQuery.isError && <p className="status-message" role="alert">
                Your friends could not be loaded. <button type="button" onClick={() => void retryFriends()}>Try again</button>
              </p>}
              {!areFriendsLoading && !friendsQuery.isError && friends.length === 0 && <p className="status-message">Add a friend before sending a Blink.</p>}
              <ul className="composer-friend-list">
                {friends.map((friend) => (
                  <li key={friend.uid}>
                    <span className="composer-friend-avatar" aria-hidden="true">{friend.displayName.trim().charAt(0).toUpperCase() || '?'}</span>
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
            </div>
          )}
        </form>
      )}

      {message && <p className="status-message" role="alert">{message}</p>}
    </section>
  )
}

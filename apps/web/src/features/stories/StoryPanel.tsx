import { lazy, Suspense, useCallback, useEffect, useState, type ChangeEvent } from 'react'
import type { User } from 'firebase/auth'
import type { StoryListItem } from '@blinkweb/shared'
import { createStory, deleteStory, getStories, getStoryImage } from '../auth/apiClient'
import { validateImageFile } from '../camera/image'
import type { EditorResult } from '../editor/types'

const CanvasEditor = lazy(async () => {
  const module = await import('../editor/components/CanvasEditor')
  return { default: module.CanvasEditor }
})

interface StoryPanelProps {
  user: User
}

function editedFile(result: EditorResult): File {
  const extension = result.type === 'image/webp' ? 'webp' : 'jpg'
  return new File([result.blob], `story-${Date.now()}.${extension}`, { type: result.type })
}

function profileInitials(displayName: string): string {
  return displayName.slice(0, 1).toUpperCase()
}

export function StoryPanel({ user }: StoryPanelProps) {
  const [items, setItems] = useState<StoryListItem[]>([])
  const [selected, setSelected] = useState<StoryListItem | null>(null)
  const [imageUrl, setImageUrl] = useState<string | null>(null)
  const [editorSource, setEditorSource] = useState<File | null>(null)
  const [editedImage, setEditedImage] = useState<File | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isBusy, setIsBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  const loadStories = useCallback(async () => {
    setIsLoading(true)
    setMessage(null)
    try {
      const result = await getStories(user)
      setItems(result.items)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Stories could not be loaded.')
    } finally {
      setIsLoading(false)
    }
  }, [user])

  useEffect(() => {
    void Promise.resolve().then(() => loadStories())
  }, [loadStories])

  useEffect(() => () => {
    if (imageUrl) URL.revokeObjectURL(imageUrl)
  }, [imageUrl])

  function beginStoryUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    const validationError = validateImageFile(file)
    if (validationError) {
      setMessage(validationError)
      return
    }
    setMessage(null)
    setEditedImage(null)
    setEditorSource(file)
  }

  function discardStoryDraft() {
    setEditorSource(null)
    setEditedImage(null)
  }

  function finishStoryEditing(result: EditorResult) {
    setEditorSource(null)
    setEditedImage(editedFile(result))
    setMessage(null)
  }

  async function publishStory() {
    if (!editedImage) return
    setIsBusy(true)
    setMessage(null)
    try {
      await createStory(user, editedImage, crypto.randomUUID())
      setEditedImage(null)
      await loadStories()
      setMessage('Story posted. It will expire after 24 hours.')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Story could not be posted.')
    } finally {
      setIsBusy(false)
    }
  }

  async function openStory(item: StoryListItem) {
    setSelected(item)
    setMessage(null)
    if (imageUrl) URL.revokeObjectURL(imageUrl)
    setImageUrl(null)
    try {
      const blob = await getStoryImage(user, item.storyId)
      setImageUrl(URL.createObjectURL(blob))
    } catch (error) {
      setSelected(null)
      setMessage(error instanceof Error ? error.message : 'Story could not be opened.')
    }
  }

  async function handleDelete(item: StoryListItem) {
    setIsBusy(true)
    setMessage(null)
    try {
      await deleteStory(user, item.storyId)
      if (selected?.storyId === item.storyId) {
        if (imageUrl) URL.revokeObjectURL(imageUrl)
        setImageUrl(null)
        setSelected(null)
      }
      setItems((current) => current.filter((story) => story.storyId !== item.storyId))
      setMessage('Story deleted.')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Story could not be deleted.')
    } finally {
      setIsBusy(false)
    }
  }

  function ownerName(item: StoryListItem): string {
    return item.owner.displayName
  }

  function ownerUsername(item: StoryListItem): string {
    return `@${item.owner.username}`
  }

  function ownerAvatar(item: StoryListItem): string | null {
    return item.owner.photoURL
  }

  return (
    <section className="stories-panel" aria-labelledby="stories-title">
      <div className="stories-heading">
        <div>
          <h2 id="stories-title">Stories</h2>
          <p>Share a photo with your friends for 24 hours.</p>
        </div>
        <label className="stories-upload-button">
          Choose photo
          <input type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" onChange={beginStoryUpload} disabled={isBusy || Boolean(editorSource)} />
        </label>
      </div>

      {editorSource && (
        <Suspense fallback={<p className="status-message" role="status">Loading image editor...</p>}>
          <CanvasEditor source={editorSource} onDone={finishStoryEditing} onDiscard={discardStoryDraft} />
        </Suspense>
      )}
      {editedImage && !editorSource && (
        <div className="story-draft-actions">
          <p className="status-message">Your edited Story is ready to publish.</p>
          <div className="destination-actions">
            <button type="button" onClick={() => void publishStory()} disabled={isBusy}>{isBusy ? 'Publishing...' : 'Publish Story'}</button>
            <button type="button" onClick={discardStoryDraft} disabled={isBusy}>Discard</button>
          </div>
        </div>
      )}

      <div className="stories-actions">
        <button type="button" onClick={() => void loadStories()} disabled={isLoading || isBusy || Boolean(editorSource)}>Refresh</button>
      </div>
      {isLoading && <p className="status-message">Loading Stories...</p>}
      {!isLoading && items.length === 0 && !message && <p className="status-message">No Stories from your friends yet.</p>}
      {message && <p className="status-message" role="status">{message}</p>}

      {selected && imageUrl && (
        <div className="story-viewer">
          <div className="story-owner-heading">
            {ownerAvatar(selected) ? <img className="story-avatar" src={ownerAvatar(selected) ?? undefined} alt="" /> : <span className="story-avatar story-avatar-fallback">{profileInitials(ownerName(selected))}</span>}
            <div className="story-owner-name"><h3>{ownerName(selected)}</h3><span>{ownerUsername(selected)}</span></div>
            <button type="button" onClick={() => { URL.revokeObjectURL(imageUrl); setImageUrl(null); setSelected(null) }}>Close</button>
          </div>
          <img className="story-image" src={imageUrl} alt={`Story from ${ownerName(selected)}`} />
          {selected.isOwner && <button type="button" onClick={() => void handleDelete(selected)} disabled={isBusy}>Delete Story</button>}
        </div>
      )}

      {!selected && items.length > 0 && !editorSource && !editedImage && (
        <ul className="stories-list">
          {items.map((item) => (
            <li key={item.storyId} className="story-item">
              <button type="button" onClick={() => void openStory(item)} disabled={isBusy}>
                {ownerAvatar(item) ? <img className="story-avatar" src={ownerAvatar(item) ?? undefined} alt="" /> : <span className="story-avatar story-avatar-fallback">{profileInitials(ownerName(item))}</span>}
                <span className="story-owner-name"><strong>{ownerName(item)}</strong><small>{ownerUsername(item)}</small></span>
              </button>
              {item.isOwner && <button type="button" onClick={() => void handleDelete(item)} disabled={isBusy}>Delete</button>}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

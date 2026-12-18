import { lazy, Suspense, useCallback, useEffect, useMemo, useState, type ChangeEvent } from 'react'
import { createPortal } from 'react-dom'
import { useQueryClient } from '@tanstack/react-query'
import type { User } from 'firebase/auth'
import type { StoryListItem } from '@blinkweb/shared'
import { useStoriesQuery, useStoryMutations } from '../auth/queries'
import { validateImageFile } from '../camera/image'
import type { EditorResult } from '../editor/types'
import { WorkspaceIcon } from '../../app/workspaceIcons'
import { StoryViewer } from './StoryViewer'
import { organizeStoryUpdates, timeAgo, type StoryGroup } from './storyGroups'
import { queryKeys } from '../../app/queryClient'

const CanvasEditor = lazy(async () => {
  const module = await import('../editor/components/CanvasEditor')
  return { default: module.CanvasEditor }
})

interface StoryPanelProps {
  user: User
  onImmersiveChange?: (immersive: boolean) => void
}

interface StoryViewerState {
  groups: StoryGroup[]
  initialGroupIndex: number
  initialStoryIndex: number
}

const emptyStoryItems: StoryListItem[] = []

function editedFile(result: EditorResult): File {
  const extension = result.type === 'image/webp' ? 'webp' : 'jpg'
  return new File([result.blob], `story-${Date.now()}.${extension}`, { type: result.type })
}

function profileInitials(displayName: string): string {
  return displayName.slice(0, 1).toUpperCase()
}

function firstUnviewedIndex(group: StoryGroup): number {
  const index = group.stories.findIndex((story) => !story.isViewed)
  return index < 0 ? 0 : index
}

export function StoryPanel({ user, onImmersiveChange }: StoryPanelProps) {
  const client = useQueryClient()
  const storiesQuery = useStoriesQuery(user)
  const storyMutations = useStoryMutations(user)
  const items = storiesQuery.data?.items ?? emptyStoryItems
  const [viewer, setViewer] = useState<StoryViewerState | null>(null)
  const [editorSource, setEditorSource] = useState<File | null>(null)
  const [editedImage, setEditedImage] = useState<File | null>(null)
  const isLoading = storiesQuery.isLoading
  const [isBusy, setIsBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  const editorActive = Boolean(editorSource || editedImage)
  const viewerActive = viewer !== null
  const updates = useMemo(() => organizeStoryUpdates(items), [items])
  const playbackGroups = useMemo(() => [...updates.recent, ...updates.viewed], [updates.recent, updates.viewed])
  const ownDisplayName = user.displayName || user.email?.split('@')[0] || 'You'

  useEffect(() => {
    onImmersiveChange?.(editorActive || viewerActive)
  }, [editorActive, onImmersiveChange, viewerActive])

  useEffect(() => () => {
    onImmersiveChange?.(false)
  }, [onImmersiveChange])

  const loadStories = useCallback(async () => {
    setMessage(null)
    const result = await storiesQuery.refetch()
    if (result.isError) setMessage(result.error.message || 'Stories could not be loaded.')
  }, [storiesQuery])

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
      await storyMutations.create.mutateAsync({ file: editedImage, idempotencyKey: crypto.randomUUID() })
      setEditedImage(null)
      setMessage('Story posted. It will expire after 24 hours.')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Story could not be posted.')
    } finally {
      setIsBusy(false)
    }
  }

  function openOwnStories() {
    if (!updates.own) return
    setViewer({
      groups: [updates.own],
      initialGroupIndex: 0,
      initialStoryIndex: firstUnviewedIndex(updates.own),
    })
  }

  function openFriendStories(group: StoryGroup) {
    const initialGroupIndex = playbackGroups.findIndex((candidate) => candidate.key === group.key)
    if (initialGroupIndex < 0) return
    setViewer({
      groups: playbackGroups,
      initialGroupIndex,
      initialStoryIndex: firstUnviewedIndex(group),
    })
  }

  function markStoryViewed(storyId: string) {
    client.setQueryData(queryKeys.stories(user.uid), (current: { items: StoryListItem[] } | undefined) => current
      ? { ...current, items: current.items.map((item) => item.storyId === storyId ? { ...item, isViewed: true } : item) }
      : current)
  }

  function removeUnavailableStory(storyId: string) {
    client.setQueryData(queryKeys.stories(user.uid), (current: { items: StoryListItem[] } | undefined) => current
      ? { ...current, items: current.items.filter((item) => item.storyId !== storyId) }
      : current)
  }

  async function handleDelete(item: StoryListItem): Promise<string | null> {
    setIsBusy(true)
    setMessage(null)
    try {
      await storyMutations.remove.mutateAsync(item.storyId)
      setMessage('Story deleted.')
      return null
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'Story could not be deleted.'
      setMessage(detail)
      return detail
    } finally {
      setIsBusy(false)
    }
  }

  return (
    <section
      className="stories-panel"
      aria-labelledby="stories-title"
      data-editor-open={editorActive || undefined}
      data-viewer-open={viewerActive || undefined}
    >
      {!viewer && (
        <div className="stories-heading">
          <div>
            <h2 id="stories-title">Stories</h2>
            <p>Share a photo with your friends for 24 hours.</p>
          </div>
        </div>
      )}

      {editorSource && (
        <Suspense fallback={<p className="status-message" role="status">Loading image editor...</p>}>
          <CanvasEditor source={editorSource} onDone={finishStoryEditing} onDiscard={discardStoryDraft} />
        </Suspense>
      )}
      {editedImage && !editorSource && (
        <div className="story-draft-actions">
          <p className="status-message">Your edited Story is ready to publish.</p>
          <div className="destination-actions">
            <button type="button" onClick={() => void publishStory()} disabled={isBusy}>{isBusy ? 'Posting...' : 'Post to Story'}</button>
            <button type="button" onClick={discardStoryDraft} disabled={isBusy}>Discard</button>
          </div>
        </div>
      )}

      {!viewer && (
        <>
          <div className="stories-actions">
            <button type="button" className={`workspace-icon-button workspace-tilt-on-hover${storiesQuery.isFetching ? ' is-spinning' : ''}`} onClick={() => void loadStories()} disabled={storiesQuery.isFetching || isBusy || Boolean(editorSource)} aria-label="Refresh Stories" title="Refresh Stories">
              <WorkspaceIcon name="refresh" size={18} />
            </button>
          </div>
          {isLoading && <ul className="workspace-loading-list" aria-label="Loading Stories" aria-busy="true">{[0, 1, 2].map((row) => <li className="workspace-loading-row" key={row}><span className="workspace-loading-avatar" /><span className="workspace-loading-copy"><i /><i /></span></li>)}</ul>}
          {message && <p className="status-message" role="status">{message}</p>}
          {!message && storiesQuery.isError && !storiesQuery.data && <p className="status-message" role="alert">{storiesQuery.error.message} <button type="button" onClick={() => void loadStories()}>Try again</button></p>}

          {!isLoading && !editorSource && !editedImage && (
            <div className="workspace-story-status-list">
              <div className="workspace-story-own-row">
                <button
                  type="button"
                  className="workspace-story-own-status"
                  onClick={openOwnStories}
                  disabled={!updates.own || isBusy}
                  aria-label={updates.own ? `View your ${updates.own.stories.length} Stories` : 'No Stories posted yet'}
                >
                  <span className="workspace-story-own-avatar">
                    {updates.own?.owner.photoURL || user.photoURL
                      ? <img src={updates.own?.owner.photoURL ?? user.photoURL ?? undefined} alt="" width={48} height={48} loading="lazy" decoding="async" />
                      : <span>{profileInitials(updates.own?.owner.displayName ?? ownDisplayName)}</span>}
                  </span>
                  <span className="workspace-story-status-copy">
                    <strong>My status</strong>
                    <small>{updates.own ? timeAgo(updates.own.latestCreatedAt) : 'Tap + to add a status'}</small>
                  </span>
                  {updates.own && updates.own.stories.length > 1 && <span className="workspace-story-count">{updates.own.stories.length}</span>}
                </button>
                <label className="workspace-story-add-control" title="Add to Story" aria-label="Add a photo to your Story">
                  <WorkspaceIcon name="plus" size={18} />
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                    onChange={beginStoryUpload}
                    disabled={isBusy}
                    aria-label="Add a photo to your Story"
                  />
                </label>
              </div>

              <section className="workspace-story-updates" aria-labelledby="recent-updates-title">
                <h3 id="recent-updates-title">Recent Updates</h3>
                {updates.recent.length === 0
                  ? <p className="workspace-story-empty">No recent updates.</p>
                  : (
                    <ul>
                      {updates.recent.map((group) => (
                        <StoryUpdateRow key={group.key} group={group} onOpen={() => openFriendStories(group)} />
                      ))}
                    </ul>
                  )}
              </section>

              <section className="workspace-story-updates" aria-labelledby="viewed-updates-title">
                <h3 id="viewed-updates-title">Viewed Updates</h3>
                {updates.viewed.length === 0
                  ? <p className="workspace-story-empty">Viewed updates will stay here until they expire.</p>
                  : (
                    <ul>
                      {updates.viewed.map((group) => (
                        <StoryUpdateRow key={group.key} group={group} onOpen={() => openFriendStories(group)} />
                      ))}
                    </ul>
                  )}
              </section>
            </div>
          )}
        </>
      )}

      {viewer && createPortal(
        <div className="workspace-app workspace-story-overlay-root">
          <StoryViewer
            user={user}
            groups={viewer.groups}
            initialGroupIndex={viewer.initialGroupIndex}
            initialStoryIndex={viewer.initialStoryIndex}
            onClose={() => setViewer(null)}
            onStoryViewed={markStoryViewed}
            onStoryUnavailable={removeUnavailableStory}
            onDelete={handleDelete}
          />
        </div>,
        document.body,
      )}
    </section>
  )
}

interface StoryUpdateRowProps {
  group: StoryGroup
  onOpen: () => void
}

function StoryUpdateRow({ group, onOpen }: StoryUpdateRowProps) {
  const viewed = !group.hasUnviewed
  return (
    <li>
      <button type="button" className="workspace-story-update" onClick={onOpen} aria-label={`View ${group.owner.displayName}'s ${group.stories.length} Stories`}>
        <span className="workspace-story-update-avatar" data-viewed={viewed}>
          {group.owner.photoURL
            ? <img src={group.owner.photoURL} alt="" width={44} height={44} loading="lazy" decoding="async" />
            : <span>{profileInitials(group.owner.displayName)}</span>}
        </span>
        <span className="workspace-story-status-copy">
          <strong>{group.owner.displayName}</strong>
          <small>{timeAgo(group.latestCreatedAt)}</small>
        </span>
        {group.stories.length > 1 && <span className="workspace-story-count">{group.stories.length}</span>}
      </button>
    </li>
  )
}
import '../../styles/features/stories.css'

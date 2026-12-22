import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { LoaderCircle, Trash2, X } from 'lucide-react'
import type { User } from 'firebase/auth'
import type { StoryListItem } from '@blinkweb/shared'
import { getStoryImage, reauthorizeStoryImage, StoryUnavailableError } from '../auth/apiClient'
import { queryKeys } from '../../app/queryClient'
import { timeAgo, type StoryGroup } from './storyGroups'
import { deleteCachedStoryMedia, getCachedStoryMedia, setCachedStoryMedia } from './storyMediaCache'

const storyDurationMs = 5_000
const holdPauseDelayMs = 180

interface StoryPosition {
  groupIndex: number
  storyIndex: number
}

interface StoryViewerProps {
  user: User
  groups: StoryGroup[]
  initialGroupIndex: number
  initialStoryIndex: number
  onClose: () => void
  onStoryViewed: (storyId: string) => void
  onStoryUnavailable: (storyId: string) => void
  onDelete: (story: StoryListItem) => Promise<string | null>
}

function firstAvailableIndex(group: StoryGroup, unavailable: Set<string>): number {
  const firstUnviewed = group.stories.findIndex((story) => !story.isViewed && !unavailable.has(story.storyId))
  if (firstUnviewed >= 0) return firstUnviewed
  return group.stories.findIndex((story) => !unavailable.has(story.storyId))
}

function nextPosition(groups: StoryGroup[], current: StoryPosition, unavailable: Set<string>): StoryPosition | null {
  for (let groupIndex = current.groupIndex; groupIndex < groups.length; groupIndex += 1) {
    const group = groups[groupIndex]
    if (!group) continue
    const startIndex = groupIndex === current.groupIndex
      ? current.storyIndex + 1
      : firstAvailableIndex(group, unavailable)
    for (let storyIndex = startIndex; storyIndex < group.stories.length; storyIndex += 1) {
      const story = group.stories[storyIndex]
      if (story && !unavailable.has(story.storyId)) return { groupIndex, storyIndex }
    }
  }
  return null
}

function previousPosition(groups: StoryGroup[], current: StoryPosition, unavailable: Set<string>): StoryPosition | null {
  for (let groupIndex = current.groupIndex; groupIndex >= 0; groupIndex -= 1) {
    const group = groups[groupIndex]
    if (!group) continue
    const startIndex = groupIndex === current.groupIndex ? current.storyIndex - 1 : group.stories.length - 1
    for (let storyIndex = startIndex; storyIndex >= 0; storyIndex -= 1) {
      const story = group.stories[storyIndex]
      if (story && !unavailable.has(story.storyId)) return { groupIndex, storyIndex }
    }
  }
  return null
}

function initials(displayName: string): string {
  return displayName.slice(0, 1).toUpperCase()
}

export function StoryViewer({
  user,
  groups,
  initialGroupIndex,
  initialStoryIndex,
  onClose,
  onStoryViewed,
  onStoryUnavailable,
  onDelete,
}: StoryViewerProps) {
  const queryClient = useQueryClient()
  const [sequenceGroups] = useState(groups)
  const [position, setPosition] = useState<StoryPosition>({ groupIndex: initialGroupIndex, storyIndex: initialStoryIndex })
  const [imageUrl, setImageUrl] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [progress, setProgress] = useState(0)
  const [isPaused, setIsPaused] = useState(false)
  const [isPageActive, setIsPageActive] = useState(true)
  const [isDeleting, setIsDeleting] = useState(false)
  const objectUrlRef = useRef<string | null>(null)
  const requestIdRef = useRef(0)
  const unavailableStoriesRef = useRef(new Set<string>())
  const positionRef = useRef(position)
  const elapsedMsRef = useRef(0)
  const holdTimerRef = useRef<number | null>(null)
  const heldRef = useRef(false)
  const closeRef = useRef(onClose)
  const viewedRef = useRef(onStoryViewed)
  const unavailableRef = useRef(onStoryUnavailable)
  const deleteRef = useRef(onDelete)
  const loadStoryRef = useRef<(next: StoryPosition) => Promise<void>>(async () => undefined)

  useEffect(() => {
    closeRef.current = onClose
    viewedRef.current = onStoryViewed
    unavailableRef.current = onStoryUnavailable
    deleteRef.current = onDelete
  }, [onClose, onDelete, onStoryUnavailable, onStoryViewed])

  const loadStory = useCallback(async (next: StoryPosition) => {
    const group = sequenceGroups[next.groupIndex]
    const story = group?.stories[next.storyIndex]
    if (!story || unavailableStoriesRef.current.has(story.storyId)) {
      closeRef.current()
      return
    }

    const requestId = ++requestIdRef.current
    const mediaKey = queryKeys.storyMedia(user.uid, story.storyId)
    const memoryCachedMedia = queryClient.getQueryData<Blob>(mediaKey)
    positionRef.current = next
    setPosition(next)
    setImageUrl(null)
    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current)
    objectUrlRef.current = null
    setIsLoading(true)
    setErrorMessage(null)
    setProgress(0)
    setIsPaused(false)
    elapsedMsRef.current = 0

    let preparedObjectUrl: string | null = null
    let cameFromCache = false
    try {
      if (story.expiresAt <= Date.now()) throw new StoryUnavailableError()
      let blob: Blob
      const cachedMedia = memoryCachedMedia ?? await getCachedStoryMedia(user.uid, story.storyId)
      if (cachedMedia) {
        cameFromCache = true
        queryClient.setQueryData(mediaKey, cachedMedia)
        // The authenticated feed already checked this Story's access on app
        // entry. Decode cached bytes immediately instead of waiting on another
        // per-Story access round trip.
        preparedObjectUrl = URL.createObjectURL(cachedMedia)
        const image = new Image()
        image.src = preparedObjectUrl
        await image.decode().catch(() => undefined)
        if (story.expiresAt <= Date.now()) throw new StoryUnavailableError()
        blob = cachedMedia
      } else {
        blob = await queryClient.fetchQuery({
          queryKey: mediaKey,
          queryFn: async () => {
            const media = await getStoryImage(user, story.storyId)
            if (story.expiresAt <= Date.now()) throw new StoryUnavailableError()
            return media
          },
          staleTime: Infinity,
          gcTime: Math.max(1, story.expiresAt - Date.now()),
        })
        void setCachedStoryMedia(user.uid, story.storyId, blob, story.expiresAt)
      }
      if (requestId !== requestIdRef.current) {
        if (preparedObjectUrl) URL.revokeObjectURL(preparedObjectUrl)
        return
      }
      const objectUrl = preparedObjectUrl ?? URL.createObjectURL(blob)
      preparedObjectUrl = null
      objectUrlRef.current = objectUrl
      setImageUrl(objectUrl)
      viewedRef.current(story.storyId)
      // Keep the existing server-side viewed state in sync without holding the
      // image behind this request. Feed authorization is the display gate.
      if (cameFromCache) {
        void reauthorizeStoryImage(user, story.storyId).catch((error) => {
          if (error instanceof StoryUnavailableError) void deleteCachedStoryMedia(user.uid, story.storyId)
        })
      }
    } catch (error) {
      if (preparedObjectUrl) URL.revokeObjectURL(preparedObjectUrl)
      if (requestId !== requestIdRef.current) return
      if (error instanceof StoryUnavailableError) {
        void deleteCachedStoryMedia(user.uid, story.storyId)
        unavailableStoriesRef.current.add(story.storyId)
        unavailableRef.current(story.storyId)
        const nextPositionToPlay = nextPositionInSequence(sequenceGroups, next, unavailableStoriesRef.current)
        if (nextPositionToPlay) {
          void loadStoryRef.current(nextPositionToPlay)
        } else {
          closeRef.current()
        }
        return
      }
      setErrorMessage(error instanceof Error ? error.message : 'Story could not be opened.')
    } finally {
      if (requestId === requestIdRef.current) setIsLoading(false)
    }
  }, [queryClient, sequenceGroups, user])

  useEffect(() => {
    loadStoryRef.current = loadStory
  }, [loadStory])

  const advance = useCallback(() => {
    const next = nextPositionInSequence(sequenceGroups, positionRef.current, unavailableStoriesRef.current)
    if (next) void loadStory(next)
    else closeRef.current()
  }, [loadStory, sequenceGroups])
  const goBack = useCallback(() => {
    const previous = previousPosition(sequenceGroups, positionRef.current, unavailableStoriesRef.current)
    if (previous) void loadStory(previous)
  }, [loadStory, sequenceGroups])

  useEffect(() => {
    let active = true
    queueMicrotask(() => {
      if (active) void loadStory({ groupIndex: initialGroupIndex, storyIndex: initialStoryIndex })
    })
    return () => {
      active = false
      requestIdRef.current += 1
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current)
      if (holdTimerRef.current !== null) window.clearTimeout(holdTimerRef.current)
    }
  }, [initialGroupIndex, initialStoryIndex, loadStory])

  useEffect(() => {
    const updateVisibility = () => setIsPageActive(document.visibilityState === 'visible' && document.hasFocus())
    const handleBlur = () => setIsPageActive(false)
    document.addEventListener('visibilitychange', updateVisibility)
    window.addEventListener('focus', updateVisibility)
    window.addEventListener('blur', handleBlur)
    updateVisibility()
    return () => {
      document.removeEventListener('visibilitychange', updateVisibility)
      window.removeEventListener('focus', updateVisibility)
      window.removeEventListener('blur', handleBlur)
    }
  }, [])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeRef.current()
      else if (event.key === 'ArrowRight') {
        event.preventDefault()
        advance()
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault()
        goBack()
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [advance, goBack])

  useEffect(() => {
    if (!imageUrl || isPaused || !isPageActive || errorMessage) return
    let frameId = 0
    const startedAt = performance.now() - elapsedMsRef.current
    const tick = (now: number) => {
      const elapsed = Math.min(storyDurationMs, now - startedAt)
      elapsedMsRef.current = elapsed
      setProgress(elapsed / storyDurationMs)
      if (elapsed >= storyDurationMs) {
        advance()
        return
      }
      frameId = requestAnimationFrame(tick)
    }
    frameId = requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(frameId)
  }, [advance, errorMessage, imageUrl, isPageActive, isPaused])

  const currentGroup = sequenceGroups[position.groupIndex]
  const currentStory = currentGroup?.stories[position.storyIndex]

  // Warm at most the next Story. The Worker validates access for this request
  // but does not mark a preloaded Story as viewed; opening it still reauthorizes.
  useEffect(() => {
    if (!imageUrl || !currentStory || !navigator.onLine) return
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection
    if (connection?.saveData || connection?.effectiveType === 'slow-2g' || connection?.effectiveType === '2g') return
    const next = nextPositionInSequence(sequenceGroups, position, unavailableStoriesRef.current)
    const nextStory = next && sequenceGroups[next.groupIndex]?.stories[next.storyIndex]
    if (!nextStory || nextStory.expiresAt <= Date.now()) return
    const nextKey = queryKeys.storyMedia(user.uid, nextStory.storyId)
    if (queryClient.getQueryData(nextKey)) return
    let cancelled = false
    void queryClient.fetchQuery({
      queryKey: nextKey,
      queryFn: () => getStoryImage(user, nextStory.storyId, true),
      staleTime: Infinity,
      gcTime: Math.max(1, nextStory.expiresAt - Date.now()),
    }).then((blob) => {
      if (!cancelled && nextStory.expiresAt > Date.now()) {
        void setCachedStoryMedia(user.uid, nextStory.storyId, blob, nextStory.expiresAt)
      }
    }).catch(() => undefined)
    return () => { cancelled = true }
  }, [currentStory, imageUrl, position, queryClient, sequenceGroups, user])

  function beginHold(event: PointerEvent<HTMLButtonElement>) {
    if (!imageUrl || isLoading || (event.pointerType === 'mouse' && event.button !== 0)) return
    event.currentTarget.setPointerCapture(event.pointerId)
    heldRef.current = false
    holdTimerRef.current = window.setTimeout(() => {
      heldRef.current = true
      setIsPaused(true)
    }, holdPauseDelayMs)
  }

  function releaseHold() {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current)
      holdTimerRef.current = null
    }
    if (heldRef.current) setIsPaused(false)
  }

  function cancelHold() {
    releaseHold()
    heldRef.current = false
  }

  function handleZoneClick(direction: 'previous' | 'next') {
    if (heldRef.current) {
      heldRef.current = false
      return
    }
    if (direction === 'next') advance()
    else goBack()
  }

  async function handleDelete() {
    if (!currentStory || isDeleting) return
    setIsDeleting(true)
    const error = await deleteRef.current(currentStory)
    if (error) {
      setErrorMessage(error)
      setIsDeleting(false)
      return
    }
    closeRef.current()
  }

  const storyFill = (index: number) => index < position.storyIndex ? 1 : index === position.storyIndex ? progress : 0

  return (
    <div
      className="workspace-story-viewer"
      role="dialog"
      aria-modal="true"
      aria-label={currentGroup && currentStory ? `Story from ${currentGroup.owner.username}, ${position.storyIndex + 1} of ${currentGroup.stories.length}` : 'Story viewer'}
    >
      {imageUrl && currentStory && (
        <img className="workspace-story-viewer-media" src={imageUrl} alt={`Story from ${currentGroup?.owner.username ?? 'friend'}`} />
      )}
      <div className="workspace-story-tap-zones" aria-hidden={false}>
        <button
          type="button"
          className="workspace-story-tap-zone workspace-story-tap-zone-previous"
          aria-label="Previous Story"
          disabled={isLoading || !imageUrl}
          onPointerDown={beginHold}
          onPointerUp={releaseHold}
          onPointerCancel={cancelHold}
          onClick={() => handleZoneClick('previous')}
          onContextMenu={(event) => event.preventDefault()}
        />
        <button
          type="button"
          className="workspace-story-tap-zone workspace-story-tap-zone-next"
          aria-label="Next Story"
          disabled={isLoading || !imageUrl}
          onPointerDown={beginHold}
          onPointerUp={releaseHold}
          onPointerCancel={cancelHold}
          onClick={() => handleZoneClick('next')}
          onContextMenu={(event) => event.preventDefault()}
        />
      </div>

      {currentGroup && (
        <>
          <div className="workspace-story-progress" role="group" aria-label={`Story ${position.storyIndex + 1} of ${currentGroup.stories.length}`}>
            {currentGroup.stories.map((story, index) => (
              <span className="workspace-story-progress-segment" key={story.storyId} aria-hidden="true">
                <span style={{ transform: `scaleX(${storyFill(index)})` }} />
              </span>
            ))}
          </div>
          <header className="workspace-story-viewer-header">
            <span className="workspace-story-viewer-avatar workspace-story-viewer-avatar-fallback">{initials(currentGroup.owner.username)}</span>
            <div className="workspace-story-viewer-owner">
              <strong>{currentGroup.owner.username}</strong>
              <span>@{currentGroup.owner.username} · {currentStory ? timeAgo(currentStory.createdAt) : ''}</span>
            </div>
            {isPaused && <span className="workspace-story-paused-label">Paused</span>}
            <button type="button" className="workspace-story-close" onClick={() => closeRef.current()} aria-label="Close Stories" title="Close Stories">
              <X size={20} aria-hidden="true" />
            </button>
          </header>
        </>
      )}

      {isLoading && (
        <div className="workspace-story-viewer-loader" role="status" aria-label="Loading Story">
          <span className="workspace-story-viewer-loader-text">Loading Story</span>
          <LoaderCircle size={30} strokeWidth={2.5} aria-hidden="true" />
        </div>
      )}
      {errorMessage && (
        <p className="workspace-story-viewer-message workspace-story-viewer-error" role="alert">{errorMessage}</p>
      )}
      {currentStory?.isOwner && (
        <button type="button" className="workspace-story-delete workspace-button workspace-button-danger workspace-button-small" onClick={() => void handleDelete()} disabled={isDeleting}>
          <span><Trash2 size={16} aria-hidden="true" />{isDeleting ? 'Deleting...' : 'Delete Story'}</span>
        </button>
      )}
    </div>
  )
}

function nextPositionInSequence(groups: StoryGroup[], current: StoryPosition, unavailable: Set<string>): StoryPosition | null {
  return nextPosition(groups, current, unavailable)
}

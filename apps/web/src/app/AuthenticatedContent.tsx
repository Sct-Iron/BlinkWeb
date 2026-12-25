import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { User } from 'firebase/auth'
import { AppShell } from './AppShell'
import { WorkspaceSkeleton } from './WorkspaceSkeleton'
import { useAuth } from '../features/auth/useAuth'
import { useStoriesQuery } from '../features/auth/queries'

const SuccessToast = lazy(async () => {
  const module = await import('../components/ui/SuccessToast')
  return { default: module.SuccessToast }
})

const BlinkComposer = lazy(async () => {
  const module = await import('../features/send/BlinkComposer')
  return { default: module.BlinkComposer }
})

const InboxPanel = lazy(async () => {
  const module = await import('../features/inbox/InboxPanel')
  return { default: module.InboxPanel }
})

const RelationshipPanel = lazy(async () => {
  const module = await import('../features/friends/RelationshipPanel')
  return { default: module.RelationshipPanel }
})

const StoryPanel = lazy(async () => {
  const module = await import('../features/stories/StoryPanel')
  return { default: module.StoryPanel }
})

const UserProfilePanel = lazy(async () => {
  const module = await import('../features/auth/UserProfilePanel')
  return { default: module.UserProfilePanel }
})

interface AuthenticatedContentProps {
  user: User
}

export function AuthenticatedContent({ user }: AuthenticatedContentProps) {
  const { profile } = useAuth()
  // The authenticated feed is the session's initial Story-access check. The
  // Stories panel observes the same query and reuses its cached result.
  useStoriesQuery(user)
  const queryClient = useQueryClient()
  const username = profile?.username ?? 'you'
  const [me, setMe] = useState({ username })
  if (me.username !== username) setMe({ username })
  const [immersive, setImmersive] = useState(false)
  const [storyImmersive, setStoryImmersive] = useState(false)
  const [unreadCount, setUnreadCount] = useState(0)
  const [inboxConversationOpen, setInboxConversationOpen] = useState(false)
  const [successNotice, setSuccessNotice] = useState<{ id: string; message: string } | null>(null)

  useEffect(() => {
    let unsubscribe: (() => void) | undefined
    let active = true
    void import('../features/auth/realtimeSync').then(({ subscribeToRealtimeData }) => {
      if (active) unsubscribe = subscribeToRealtimeData(user, queryClient)
    })
    return () => {
      active = false
      unsubscribe?.()
    }
  }, [queryClient, user])

  const handleProfileChange = useCallback((change: { username?: string }) => {
    setMe((current) => ({
      username: change.username ?? current.username,
    }))
  }, [])
  const handleUnreadCountChange = useCallback((count: number) => setUnreadCount(count), [])
  const showSuccess = useCallback((message: string) => {
    setSuccessNotice({ id: crypto.randomUUID(), message })
  }, [])
  const handleStoryPublished = useCallback(() => showSuccess('Your story has been posted successfully.'), [showSuccess])
  const dismissSuccess = useCallback((id: string) => {
    setSuccessNotice((current) => current?.id === id ? null : current)
  }, [])

  return (
    <>
      <AppShell
        me={me}
        initialTab="camera"
        immersive={immersive}
        storyImmersive={storyImmersive}
        inboxConversationOpen={inboxConversationOpen}
        unreadCount={unreadCount}
        onStoryPublished={handleStoryPublished}
        camera={(
          <Suspense fallback={<WorkspaceSkeleton section="camera" />}>
            <BlinkComposer user={user} onImmersiveChange={setImmersive} onSuccess={showSuccess} />
          </Suspense>
        )}
        stories={(layout, onStoryPublished) => (
          <div className={`workspace-feature-slot workspace-stories-${layout}`}>
            <Suspense fallback={<WorkspaceSkeleton section="stories" compact={layout === 'row'} />}>
              <StoryPanel user={user} username={me.username} onImmersiveChange={setStoryImmersive} onPublished={onStoryPublished} />
            </Suspense>
          </div>
        )}
        inbox={(
          <div className="workspace-feature-slot">
            <Suspense fallback={<WorkspaceSkeleton section="inbox" />}>
              <InboxPanel user={user} onUnreadCountChange={handleUnreadCountChange} onConversationActiveChange={setInboxConversationOpen} onSuccess={showSuccess} />
            </Suspense>
          </div>
        )}
        friends={(
          <div className="workspace-feature-slot">
            <Suspense fallback={<WorkspaceSkeleton section="friends" />}>
              <RelationshipPanel user={user} />
            </Suspense>
          </div>
        )}
        profile={(
          <div className="workspace-feature-slot">
            <Suspense fallback={<WorkspaceSkeleton section="profile" />}>
              <UserProfilePanel user={user} onProfileChange={handleProfileChange} />
            </Suspense>
          </div>
        )}
      />
      <Suspense fallback={null}>
        <SuccessToast notice={successNotice} onDismiss={dismissSuccess} />
      </Suspense>
    </>
  )
}

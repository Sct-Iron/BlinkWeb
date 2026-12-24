import { useCallback, useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { User } from 'firebase/auth'
import { AppShell } from './AppShell'
import { useAuth } from '../features/auth/useAuth'
import { BlinkComposer } from '../features/send/BlinkComposer'
import { InboxPanel } from '../features/inbox/InboxPanel'
import { RelationshipPanel } from '../features/friends/RelationshipPanel'
import { StoryPanel } from '../features/stories/StoryPanel'
import { UserProfilePanel } from '../features/auth/UserProfilePanel'
import { SuccessToast } from '../components/ui/SuccessToast'
import { useStoriesQuery } from '../features/auth/queries'
import { subscribeToRealtimeData } from '../features/auth/realtimeSync'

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
  const [immersive, setImmersive] = useState(false)
  const [storyImmersive, setStoryImmersive] = useState(false)
  const [unreadCount, setUnreadCount] = useState(0)
  const [inboxConversationOpen, setInboxConversationOpen] = useState(false)
  const [successNotice, setSuccessNotice] = useState<{ id: string; message: string } | null>(null)

  useEffect(() => {
    setMe({ username })
  }, [username])

  useEffect(() => subscribeToRealtimeData(user, queryClient), [queryClient, user])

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
        camera={<BlinkComposer user={user} onImmersiveChange={setImmersive} onSuccess={showSuccess} />}
        stories={(layout, onStoryPublished) => (
          <div className={`workspace-feature-slot workspace-stories-${layout}`}>
            <StoryPanel user={user} username={me.username} onImmersiveChange={setStoryImmersive} onPublished={onStoryPublished} />
          </div>
        )}
        inbox={<div className="workspace-feature-slot"><InboxPanel user={user} onUnreadCountChange={handleUnreadCountChange} onConversationActiveChange={setInboxConversationOpen} onSuccess={showSuccess} /></div>}
        friends={<div className="workspace-feature-slot"><RelationshipPanel user={user} /></div>}
        profile={<div className="workspace-feature-slot"><UserProfilePanel user={user} onProfileChange={handleProfileChange} /></div>}
      />
      <SuccessToast notice={successNotice} onDismiss={dismissSuccess} />
    </>
  )
}

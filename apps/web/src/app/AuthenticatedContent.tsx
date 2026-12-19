import { useCallback, useEffect, useState } from 'react'
import type { User } from 'firebase/auth'
import { AppShell } from './AppShell'
import { useAuth } from '../features/auth/useAuth'
import { BlinkComposer } from '../features/send/BlinkComposer'
import { InboxPanel } from '../features/inbox/InboxPanel'
import { RelationshipPanel } from '../features/friends/RelationshipPanel'
import { StoryPanel } from '../features/stories/StoryPanel'
import { UserProfilePanel } from '../features/auth/UserProfilePanel'

interface AuthenticatedContentProps {
  user: User
}

export function AuthenticatedContent({ user }: AuthenticatedContentProps) {
  const { profile } = useAuth()
  const username = profile?.username ?? 'you'
  const [me, setMe] = useState({ username })
  const [immersive, setImmersive] = useState(false)
  const [storyImmersive, setStoryImmersive] = useState(false)
  const [unreadCount, setUnreadCount] = useState(0)

  useEffect(() => {
    setMe({ username })
  }, [username])

  const handleProfileChange = useCallback((change: { username?: string }) => {
    setMe((current) => ({
      username: change.username ?? current.username,
    }))
  }, [])
  const handleUnreadCountChange = useCallback((count: number) => setUnreadCount(count), [])

  return (
    <AppShell
      me={me}
      initialTab="camera"
      immersive={immersive}
      storyImmersive={storyImmersive}
      unreadCount={unreadCount}
      camera={<BlinkComposer user={user} onImmersiveChange={setImmersive} />}
      stories={(layout) => (
        <div className={`workspace-feature-slot workspace-stories-${layout}`}>
          <StoryPanel user={user} username={me.username} onImmersiveChange={setStoryImmersive} />
        </div>
      )}
      inbox={<div className="workspace-feature-slot"><InboxPanel user={user} onUnreadCountChange={handleUnreadCountChange} /></div>}
      friends={<div className="workspace-feature-slot"><RelationshipPanel user={user} /></div>}
      profile={<div className="workspace-feature-slot"><UserProfilePanel user={user} onProfileChange={handleProfileChange} /></div>}
    />
  )
}

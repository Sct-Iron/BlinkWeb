import type { User } from 'firebase/auth'
import { BlinkComposer } from '../features/send/BlinkComposer'
import { InboxPanel } from '../features/inbox/InboxPanel'
import { RelationshipPanel } from '../features/friends/RelationshipPanel'
import { StoryPanel } from '../features/stories/StoryPanel'
import { ProfileTestPanel } from '../features/auth/ProfileTestPanel'

interface AuthenticatedContentProps {
  user: User
}

/**
 * Contains UI that must never be mounted for signed-out users.
 * The parent gives this component a stable session key so a new login gets
 * fresh feature state instead of reusing the previous user's component tree.
 */
export function AuthenticatedContent({ user }: AuthenticatedContentProps) {
  return (
    <>
      <ProfileTestPanel user={user} />
      <BlinkComposer user={user} />
      <StoryPanel user={user} />
      <RelationshipPanel user={user} />
      <InboxPanel user={user} />
    </>
  )
}

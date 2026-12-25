import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { User } from 'firebase/auth'
import type { UserProfile } from '@blinkweb/shared'
import { createStory, deleteStory, getConversation, getInbox, getProfile, getStories, updateUsername } from './apiClient'
import { getPublicProfileByUid } from './usernameSearchService'
import { queryKeys, storiesFeedGcTime, storiesFeedStaleTime } from '../../app/queryClient'
import { deleteCachedStoryMedia, pruneCachedStoryMedia } from '../stories/storyMediaCache'
import { mergeRealtimeItems } from '../inbox/conversation-utils'

export function useInboxQuery(user: User) {
  const client = useQueryClient()
  return useQuery({
    queryKey: queryKeys.inbox(user.uid),
    queryFn: async ({ signal }) => {
      const response = await getInbox(user, signal)
      const live = client.getQueryData<{ items: import('@blinkweb/shared').InboxItem[] }>(queryKeys.inbox(user.uid))
      return { items: mergeRealtimeItems(response.items, live?.items ?? []).slice(0, 50) }
    },
    staleTime: 15_000,
    refetchOnWindowFocus: true,
  })
}

export function useConversationQuery(user: User, friendId: string) {
  const client = useQueryClient()
  return useQuery(conversationQueryOptions(user, friendId, client))
}

export function conversationQueryOptions(user: User, friendId: string, client?: ReturnType<typeof useQueryClient>) {
  return {
    queryKey: queryKeys.conversation(user.uid, friendId),
    queryFn: async ({ signal }: { signal: AbortSignal }) => {
      const response = await getConversation(user, friendId, signal)
      const live = client?.getQueryData<{ items: import('@blinkweb/shared').InboxItem[] }>(queryKeys.conversation(user.uid, friendId))
      return { items: mergeRealtimeItems(response.items, live?.items ?? []) }
    },
    enabled: Boolean(friendId),
    staleTime: 30_000,
    gcTime: 10 * 60_000,
    refetchOnWindowFocus: true,
  }
}

export function storiesQueryOptions(user: User) {
  return {
    queryKey: queryKeys.stories(user.uid),
    queryFn: async ({ signal }: { signal: AbortSignal }) => {
      const feed = await getStories(user, signal)
      const activeIds = new Set(feed.items.filter((story) => story.expiresAt > Date.now()).map((story) => story.storyId))
      void pruneCachedStoryMedia(user.uid, activeIds)
      return feed
    },
    // Cached stories render immediately. Once stale, navigation/focus/reconnect
    // can refresh in the background without replacing the existing feed UI.
    staleTime: storiesFeedStaleTime,
    gcTime: storiesFeedGcTime,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  }
}

export function useStoriesQuery(user: User) {
  return useQuery(storiesQueryOptions(user))
}

export function useProfileQuery(user: User) {
  return useQuery({
    queryKey: queryKeys.profile(user.uid),
    queryFn: ({ signal }) => getProfile(user, signal),
    staleTime: 60_000,
  })
}

export function usePublicProfileQuery(user: User, profileUid: string) {
  return useQuery(publicProfileQueryOptions(user, profileUid))
}

export function publicProfileQueryOptions(user: User, profileUid: string) {
  return {
    queryKey: queryKeys.publicProfile(user.uid, profileUid),
    queryFn: ({ signal }: { signal: AbortSignal }) => getPublicProfileByUid(user, profileUid, signal),
    staleTime: 5 * 60_000,
    enabled: Boolean(profileUid),
  }
}

export function friendsQueryOptions(user: User) {
  return {
    queryKey: queryKeys.friends(user.uid),
    queryFn: async () => (await import('./friendService')).listFriends(user.uid),
    staleTime: 30_000,
  }
}

export function useRelationshipsQuery(user: User) {
  const client = useQueryClient()
  return useQuery({
    queryKey: queryKeys.relationships(user.uid),
    queryFn: async () => {
      const [friends, incoming, outgoing, blocked] = await Promise.all([
        client.ensureQueryData(friendsQueryOptions(user)),
        import('./friendService').then(({ listIncomingFriendRequests }) => listIncomingFriendRequests(user.uid)),
        import('./friendService').then(({ listOutgoingFriendRequests }) => listOutgoingFriendRequests(user.uid)),
        import('./friendService').then(({ listBlockedUsers }) => listBlockedUsers(user.uid)),
      ])
      const relatedUids = [...new Set([
        ...friends.map((friend) => friend.uid),
        ...incoming.map((request) => request.from),
        ...outgoing.map((request) => request.to),
        ...blocked,
      ])]
      const profiles = await Promise.all(relatedUids.map(async (profileUid) => {
        try {
          const profile = await client.ensureQueryData(publicProfileQueryOptions(user, profileUid))
          return [profileUid, profile] as const
        } catch {
          return null
        }
      }))
      return {
        friends: friends.map((friend) => friend.uid),
        incoming,
        outgoing,
        blocked,
        profiles: Object.fromEntries(profiles.filter((entry): entry is readonly [string, NonNullable<typeof entry>[1]] => entry !== null)),
      }
    },
    staleTime: 30_000,
  })
}

export function useStoryMutations(user: User) {
  const client = useQueryClient()
  const invalidate = () => client.invalidateQueries({ queryKey: queryKeys.stories(user.uid) })
  const create = useMutation({
    mutationFn: ({ file, idempotencyKey }: { file: File; idempotencyKey: string }) => createStory(user, file, idempotencyKey),
    onSuccess: invalidate,
  })
  const remove = useMutation({
    mutationFn: (storyId: string) => deleteStory(user, storyId),
    onSuccess: async (_result, storyId) => {
      client.removeQueries({ queryKey: queryKeys.storyMedia(user.uid, storyId), exact: true })
      void deleteCachedStoryMedia(user.uid, storyId)
      client.setQueryData<{ items: Array<{ storyId: string }> }>(queryKeys.stories(user.uid), (current) => current
        ? { ...current, items: current.items.filter((story) => story.storyId !== storyId) }
        : current)
      await invalidate()
    },
  })
  return { create, remove }
}

export function useProfileMutations(user: User) {
  const client = useQueryClient()
  const key = queryKeys.profile(user.uid)
  const update = useMutation({
    mutationFn: (username: string) => updateUsername(user, username),
    onSuccess: (profile) => client.setQueryData<UserProfile>(key, profile),
  })
  return { update }
}

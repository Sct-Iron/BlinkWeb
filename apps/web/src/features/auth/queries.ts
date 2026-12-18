import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { User } from 'firebase/auth'
import type { UserProfile } from '@blinkweb/shared'
import { createStory, deleteStory, getAvatar, getInbox, getProfile, getStories, updateUsername, uploadAvatar, removeAvatar } from './apiClient'
import { getPublicProfileByUid } from './usernameSearchService'
import { queryKeys } from '../../app/queryClient'
import {
  listBlockedUsers,
  listFriends,
  listIncomingFriendRequests,
  listOutgoingFriendRequests,
} from './friendService'

export function useInboxQuery(user: User) {
  return useQuery({
    queryKey: queryKeys.inbox(user.uid),
    queryFn: ({ signal }) => getInbox(user, signal),
    staleTime: 15_000,
  })
}

export function useStoriesQuery(user: User) {
  return useQuery({
    queryKey: queryKeys.stories(user.uid),
    queryFn: ({ signal }) => getStories(user, signal),
    // Keep the feed fresh across ordinary section navigation. The API remains
    // authoritative; explicit refresh and Story mutations still revalidate it.
    staleTime: 5 * 60_000,
    gcTime: 30 * 60_000,
  })
}

export function useProfileQuery(user: User) {
  return useQuery({
    queryKey: queryKeys.profile(user.uid),
    queryFn: ({ signal }) => getProfile(user, signal),
    staleTime: 60_000,
  })
}

export function useAvatarQuery(user: User, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.avatar(user.uid),
    queryFn: async ({ signal }) => blobToDataUrl(await getAvatar(user, signal)),
    staleTime: 2 * 60_000,
    enabled,
  })
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Avatar response could not be read.'))
    reader.onerror = () => reject(new Error('Avatar response could not be read.'))
    reader.readAsDataURL(blob)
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
    queryFn: () => listFriends(user.uid),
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
        listIncomingFriendRequests(user.uid),
        listOutgoingFriendRequests(user.uid),
        listBlockedUsers(user.uid),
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
  const avatar = useMutation({
    mutationFn: (file: File) => uploadAvatar(user, file),
    onSuccess: async (profile) => {
      client.setQueryData<UserProfile>(key, profile)
      await client.invalidateQueries({ queryKey: queryKeys.avatar(user.uid) })
    },
  })
  const removeAvatarMutation = useMutation({
    mutationFn: () => removeAvatar(user),
    onSuccess: () => {
      client.setQueryData<UserProfile>(key, (current) => current ? { ...current, avatarPath: null } : current)
      client.removeQueries({ queryKey: queryKeys.avatar(user.uid) })
    },
  })
  return { update, avatar, removeAvatar: removeAvatarMutation }
}

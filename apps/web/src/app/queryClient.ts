import { QueryClient } from '@tanstack/react-query'
import { ApiRequestError } from '../features/auth/api-error.ts'
import { createConversationId } from '@blinkweb/shared/conversation-id'

/** App-wide defaults are deliberately calm; feature queries override as needed. */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 5 * 60_000,
      retry: (failureCount, error) => {
        if (failureCount >= 1) return false
        if (error instanceof ApiRequestError) return error.status >= 500 || error.status === 408 || error.status === 429
        return true
      },
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
    },
    mutations: { retry: 0 },
  },
})

export const storiesFeedStaleTime = 60_000
export const storiesFeedGcTime = 24 * 60 * 60_000

export const queryKeys = {
  inbox: (uid: string) => ['inbox', uid] as const,
  conversation: (uid: string, friendId: string) => ['conversation', uid, createConversationId(uid, friendId)] as const,
  relationships: (uid: string) => ['relationships', uid] as const,
  friends: (uid: string) => ['friends', uid] as const,
  stories: (uid: string) => ['stories', uid] as const,
  storyMedia: (uid: string, storyId: string) => ['story-media', uid, storyId] as const,
  profile: (uid: string) => ['profile', uid] as const,
  publicProfile: (uid: string, profileUid: string) => ['public-profile', uid, profileUid] as const,
  usernameAvailability: (uid: string, username: string) => ['username-availability', uid, username] as const,
}

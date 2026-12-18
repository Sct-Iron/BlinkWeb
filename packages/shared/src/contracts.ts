import { z } from 'zod'

export const blinkStatusSchema = z.enum([
  'DELIVERED',
  'CLAIMED',
  'OPENED',
  'EXPIRED',
])

export const cleanupStatusSchema = z.enum(['NOT_REQUIRED', 'PENDING', 'COMPLETE'])
export const mirrorOutboxStatusSchema = z.enum(['PENDING', 'COMPLETE', 'FAILED'])
export const supportedImageMimeTypes = ['image/jpeg', 'image/png', 'image/webp'] as const

export const blinkEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('claim') }),
  z.object({ type: z.literal('ack') }),
  z.object({ type: z.literal('close') }),
  z.object({ type: z.literal('alarm') }),
])

export const blinkTransitionErrorCodeSchema = z.enum([
  'FORBIDDEN',
  'GONE',
  'CONFLICT',
])

export const blinkSchema = z.object({
  id: z.string().min(1),
  senderId: z.string().min(1),
  recipientId: z.string().min(1),
  objectKey: z.string().min(1),
  durationSeconds: z.number().int().min(1).max(10),
  status: blinkStatusSchema,
  createdAt: z.number().int().nonnegative(),
  claimedAt: z.number().int().nonnegative().optional(),
  openedAt: z.number().int().nonnegative().optional(),
  expiresAt: z.number().int().nonnegative().optional(),
})

export const blinkRecordSchema = blinkSchema.extend({
  version: z.number().int().positive(),
  claimAttempts: z.number().int().nonnegative(),
  unopenedExpiresAt: z.number().int().nonnegative(),
  idempotencyKey: z.string().min(1).max(128),
  cleanupStatus: cleanupStatusSchema,
  cleanupAttempts: z.number().int().nonnegative(),
  claimTokenHash: z.string().min(1).optional(),
  claimTokenExpiresAt: z.number().int().nonnegative().optional(),
})

export const blinkInitializationSchema = z.object({
  blinkId: z.string().min(1),
  senderId: z.string().min(1),
  recipientId: z.string().min(1),
  durationSeconds: z.number().int().min(1).max(10),
  idempotencyKey: z.string().min(1).max(128),
  objectKey: z.string().min(1),
}).strict()

export const blinkTransitionRequestSchema = z.object({
  actorId: z.string().min(1),
  event: blinkEventSchema,
  imageToken: z.string().min(1).optional(),
}).strict()

export const imageAuthorizationRequestSchema = z.object({
  actorId: z.string().min(1),
  imageToken: z.string().min(1),
}).strict()

export const mirrorOutboxEntrySchema = z.object({
  id: z.string().min(1),
  kind: z.literal('MIRROR_BLINK'),
  blinkId: z.string().min(1),
  status: mirrorOutboxStatusSchema,
  state: blinkStatusSchema,
  version: z.number().int().positive(),
  attempts: z.number().int().nonnegative(),
  createdAt: z.number().int().nonnegative(),
  nextAttemptAt: z.number().int().nonnegative(),
  lastError: z.string().max(500).optional(),
}).strict()

export const createBlinkRequestSchema = z.object({
  recipientId: z.string().min(1),
  durationSeconds: z.number().int().min(1).max(10),
  idempotencyKey: z.string().min(1).max(128),
})

export const createBlinkResponseSchema = z.object({
  blinkId: z.string().min(1),
})

export const inboxItemSchema = z.object({
  blinkId: z.string().min(1),
  senderId: z.string().min(1),
  recipientId: z.string().min(1),
  status: z.enum(['DELIVERED', 'CLAIMED', 'OPENED']),
  durationSeconds: z.number().int().min(1).max(10),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
  version: z.number().int().positive(),
}).strict()

export const inboxResponseSchema = z.object({
  items: z.array(inboxItemSchema).max(50),
}).strict()

export const storyStatusSchema = z.enum(['ACTIVE', 'EXPIRED'])
export const storyCleanupStatusSchema = z.enum(['PENDING', 'COMPLETE'])
export const storyAudienceSchema = z.literal('FRIENDS')
export const storyContentTypeSchema = z.enum(supportedImageMimeTypes)
export const storyIdempotencyKeySchema = z.string().min(1).max(128)

export const storySchema = z.object({
  storyId: z.string().min(1),
  ownerId: z.string().min(1),
  objectKey: z.string().min(1),
  contentType: storyContentTypeSchema,
  sizeBytes: z.number().int().positive(),
  audience: storyAudienceSchema,
  createdAt: z.number().int().nonnegative(),
  expiresAt: z.number().int().positive(),
  status: storyStatusSchema,
  cleanupStatus: storyCleanupStatusSchema,
  cleanupAttempts: z.number().int().nonnegative(),
  nextCleanupAt: z.number().int().nonnegative(),
  idempotencyKey: storyIdempotencyKeySchema,
  version: z.number().int().positive(),
}).strict().refine((story) => story.expiresAt > story.createdAt, {
  message: 'A Story must expire after it is created.',
  path: ['expiresAt'],
})

export const storyListItemSchema = z.object({
  storyId: z.string().min(1),
  owner: z.object({
    username: z.string().min(1),
    displayName: z.string().min(1),
    photoURL: z.string().url().nullable(),
  }).strict(),
  contentType: storyContentTypeSchema,
  createdAt: z.number().int().nonnegative(),
  expiresAt: z.number().int().positive(),
  isOwner: z.boolean(),
  isViewed: z.boolean().default(false),
}).strict()

export const storyViewSchema = z.object({
  storyId: z.string().min(1),
  viewerId: z.string().min(1),
  viewedAt: z.number().int().nonnegative(),
}).strict()

export const storiesResponseSchema = z.object({
  items: z.array(storyListItemSchema).max(50),
}).strict()

export const createStoryResponseSchema = z.object({
  storyId: z.string().min(1),
  expiresAt: z.number().int().positive(),
}).strict()

export const deleteStoryResponseSchema = z.object({
  storyId: z.string().min(1),
  status: z.literal('EXPIRED'),
}).strict()

export const conversationStatusSchema = z.enum([
  'SENT',
  'DELIVERED',
  'NEW',
  'OPENED',
  'SEEN',
])

export const conversationSchema = z.object({
  pairId: z.string().min(1),
  members: z.array(z.string().min(1)).length(2),
  lastActivityAt: z.number().int().nonnegative(),
  status: conversationStatusSchema,
})

export const apiErrorSchema = z.object({
  code: z.string().min(1),
  message: z.string().min(1),
})

export const passwordResetRequestSchema = z.object({
  email: z.string().trim().email().max(320),
}).strict()

export const emailDeliveryResponseSchema = z.object({
  accepted: z.literal(true),
}).strict()

export const claimResponseSchema = z.object({
  blinkId: z.string().min(1),
  imageToken: z.string().min(1),
  remainingMs: z.number().int().nonnegative(),
})

export const ackResponseSchema = z.object({
  blinkId: z.string().min(1),
  remainingMs: z.number().int().nonnegative(),
})

export const closeResponseSchema = z.object({
  blinkId: z.string().min(1),
  status: z.literal('EXPIRED'),
})

export const imageAccessRequestSchema = z.object({
  imageToken: z.string().min(1),
})

export const imageAccessResponseSchema = z.object({
  objectKey: z.string().min(1),
  remainingMs: z.number().int().nonnegative(),
})

export const healthResponseSchema = z.object({
  ok: z.literal(true),
  userId: z.string().min(1),
})

export const publicProfileSchema = z.object({
  uid: z.string().min(1),
  username: z.string().min(3).max(20),
  displayName: z.string().min(1).max(80),
  photoURL: z.string().url().nullable(),
  createdAt: z.number().int().nonnegative(),
}).strict()

export const publicProfileResultSchema = z.object({
  uid: z.string().min(1),
  username: z.string().min(3).max(20),
  displayName: z.string().min(1).max(80),
  photoURL: z.string().url().nullable(),
}).strict()

export const userProfileSchema = z.object({
  uid: z.string().min(1),
  username: z.string().min(3).max(20).nullable(),
  normalizedUsername: z.string().min(3).max(20).nullable(),
  displayName: z.string().min(1).max(80),
  avatarPath: z.string().min(1).nullable(),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
}).strict()

export const usernameAvailabilityResponseSchema = z.object({
  username: z.string().min(3).max(20),
  available: z.boolean(),
}).strict()

export const avatarUploadRequestSchema = z.object({
  sizeBytes: z.number().int().positive().max(5 * 1024 * 1024),
}).strict()

export const avatarUploadResponseSchema = z.object({
  objectKey: z.string().min(1),
  uploadUrl: z.string().url(),
  expiresIn: z.number().int().positive(),
}).strict()

export const avatarConfirmRequestSchema = z.object({
  objectKey: z.string().min(1),
}).strict()

export const avatarRemoveResponseSchema = z.object({
  removed: z.literal(true),
}).strict()

export const usernameDocumentSchema = z.object({
  uid: z.string().min(1),
  createdAt: z.number().int().nonnegative(),
}).strict()

export const friendRequestStatusSchema = z.enum(['pending', 'accepted', 'declined'])

export const friendRequestSchema = z.object({
  from: z.string().min(1),
  to: z.string().min(1),
  status: friendRequestStatusSchema,
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
}).strict().refine((value) => value.from !== value.to, {
  message: 'A user cannot send a friend request to themselves.',
  path: ['to'],
})

export const relationshipStateSchema = z.enum([
  'NONE',
  'OUTGOING_PENDING',
  'INCOMING_PENDING',
  'FRIENDS',
  'BLOCKED',
])

export const firestoreIdentityErrorCodeSchema = z.enum([
  'INVALID_USERNAME',
  'USERNAME_TAKEN',
  'USERNAME_RESERVED',
  'PROFILE_EXISTS',
  'SELF_REQUEST',
  'ALREADY_FRIENDS',
  'REQUEST_EXISTS',
  'REQUEST_NOT_FOUND',
  'FORBIDDEN',
  'BLOCKED',
])

export type Blink = z.infer<typeof blinkSchema>
export type BlinkRecord = z.infer<typeof blinkRecordSchema>
export type BlinkInitialization = z.infer<typeof blinkInitializationSchema>
export type BlinkTransitionRequest = z.infer<typeof blinkTransitionRequestSchema>
export type ImageAuthorizationRequest = z.infer<typeof imageAuthorizationRequestSchema>
export type MirrorOutboxEntry = z.infer<typeof mirrorOutboxEntrySchema>
export type BlinkEvent = z.infer<typeof blinkEventSchema>
export type BlinkTransitionErrorCode = z.infer<typeof blinkTransitionErrorCodeSchema>
export type Story = z.infer<typeof storySchema>
export type Conversation = z.infer<typeof conversationSchema>
export type ApiError = z.infer<typeof apiErrorSchema>
export type CreateBlinkRequest = z.infer<typeof createBlinkRequestSchema>
export type CreateBlinkResponse = z.infer<typeof createBlinkResponseSchema>
export type InboxItem = z.infer<typeof inboxItemSchema>
export type InboxResponse = z.infer<typeof inboxResponseSchema>
export type StoryListItem = z.infer<typeof storyListItemSchema>
export type StoryView = z.infer<typeof storyViewSchema>
export type StoriesResponse = z.infer<typeof storiesResponseSchema>
export type CreateStoryResponse = z.infer<typeof createStoryResponseSchema>
export type DeleteStoryResponse = z.infer<typeof deleteStoryResponseSchema>
export type ClaimResponse = z.infer<typeof claimResponseSchema>
export type AckResponse = z.infer<typeof ackResponseSchema>
export type CloseResponse = z.infer<typeof closeResponseSchema>
export type ImageAccessRequest = z.infer<typeof imageAccessRequestSchema>
export type ImageAccessResponse = z.infer<typeof imageAccessResponseSchema>
export type HealthResponse = z.infer<typeof healthResponseSchema>
export type PublicProfile = z.infer<typeof publicProfileSchema>
export type PublicProfileResult = z.infer<typeof publicProfileResultSchema>
export type UserProfile = z.infer<typeof userProfileSchema>
export type UsernameAvailabilityResponse = z.infer<typeof usernameAvailabilityResponseSchema>
export type AvatarUploadRequest = z.infer<typeof avatarUploadRequestSchema>
export type AvatarUploadResponse = z.infer<typeof avatarUploadResponseSchema>
export type UsernameDocument = z.infer<typeof usernameDocumentSchema>
export type FriendRequestStatus = z.infer<typeof friendRequestStatusSchema>
export type FriendRequest = z.infer<typeof friendRequestSchema>
export type RelationshipState = z.infer<typeof relationshipStateSchema>
export type FirestoreIdentityErrorCode = z.infer<typeof firestoreIdentityErrorCodeSchema>

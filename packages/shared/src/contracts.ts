import { z } from 'zod'

export const blinkStatusSchema = z.enum([
  'DELIVERED',
  'CLAIMED',
  'OPENED',
  'EXPIRED',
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

export const storySchema = z.object({
  id: z.string().min(1),
  ownerId: z.string().min(1),
  objectKey: z.string().min(1),
  createdAt: z.number().int().nonnegative(),
  expiresAt: z.number().int().nonnegative(),
})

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

export const claimResponseSchema = z.object({
  blinkId: z.string().min(1),
  imageToken: z.string().min(1),
  remainingMs: z.number().int().nonnegative(),
})

export const ackResponseSchema = z.object({
  blinkId: z.string().min(1),
  remainingMs: z.number().int().nonnegative(),
})

export const healthResponseSchema = z.object({
  ok: z.literal(true),
  userId: z.string().min(1),
})

export type Blink = z.infer<typeof blinkSchema>
export type Story = z.infer<typeof storySchema>
export type Conversation = z.infer<typeof conversationSchema>
export type ApiError = z.infer<typeof apiErrorSchema>
export type ClaimResponse = z.infer<typeof claimResponseSchema>
export type AckResponse = z.infer<typeof ackResponseSchema>
export type HealthResponse = z.infer<typeof healthResponseSchema>

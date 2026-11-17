import { z } from 'zod'

export const usernamePattern = /^[a-z0-9_]{3,20}$/

export const reservedUsernames = new Set([
  'admin',
  'administrator',
  'blinkweb',
  'help',
  'root',
  'support',
  'system',
])

export function normalizeUsername(value: string): string {
  return value.trim().toLowerCase()
}

export function validateUsername(value: string): string | null {
  const normalized = normalizeUsername(value)
  if (!usernamePattern.test(normalized)) return 'Username must be 3 to 20 characters using letters, numbers, or underscores.'
  if (/^\d+$/.test(normalized)) return 'Username cannot contain only numbers.'
  if (reservedUsernames.has(normalized)) return 'That username is reserved.'
  return null
}

export const usernameSchema = z.string()
  .transform(normalizeUsername)
  .refine((value) => usernamePattern.test(value), 'Username has an invalid format.')
  .refine((value) => !/^\d+$/.test(value), 'Username cannot contain only numbers.')
  .refine((value) => !reservedUsernames.has(value), 'Username is reserved.')

export const usernameClaimSchema = z.object({
  username: usernameSchema,
}).strict()

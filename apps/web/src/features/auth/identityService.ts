import type { User } from 'firebase/auth'
import { usernameClaimSchema } from '@blinkweb/shared'
import { checkUsernameAvailability, updateUsername } from './apiClient'

export type IdentityServiceErrorCode =
  | 'INVALID_USERNAME'
  | 'USERNAME_TAKEN'
  | 'PROFILE_EXISTS'
  | 'UNAVAILABLE'
  | 'SELF_REQUEST'
  | 'ALREADY_FRIENDS'
  | 'REQUEST_EXISTS'
  | 'REQUEST_NOT_FOUND'
  | 'FORBIDDEN'
  | 'BLOCKED'

export class IdentityServiceError extends Error {
  readonly code: IdentityServiceErrorCode

  constructor(code: IdentityServiceErrorCode, message: string) {
    super(message)
    this.name = 'IdentityServiceError'
    this.code = code
  }
}

export async function isUsernameAvailable(user: User, rawUsername: string): Promise<boolean> {
  const parsed = usernameClaimSchema.safeParse({ username: rawUsername })
  if (!parsed.success) return false
  return (await checkUsernameAvailability(user, parsed.data.username)).available
}

export async function claimUsername(user: User, rawUsername: string): Promise<string> {
  const parsed = usernameClaimSchema.safeParse({ username: rawUsername })
  if (!parsed.success) {
    throw new IdentityServiceError('INVALID_USERNAME', 'Choose a valid username.')
  }

  try {
    const profile = await updateUsername(user, parsed.data.username)
    return profile.normalizedUsername ?? profile.username ?? parsed.data.username
  } catch (error) {
    if (error instanceof Error && error.message.includes('409')) throw new IdentityServiceError('USERNAME_TAKEN', 'That username is already taken.')
    throw new IdentityServiceError('UNAVAILABLE', 'Your username could not be saved. Please try again.')
  }
}

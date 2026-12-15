export type AuthErrorCode =
  | 'CONFIGURATION'
  | 'INVALID_CREDENTIALS'
  | 'EMAIL_IN_USE'
  | 'WEAK_PASSWORD'
  | 'POPUP_BLOCKED'
  | 'TOO_MANY_REQUESTS'
  | 'NETWORK'
  | 'VERIFICATION'
  | 'UNKNOWN'

export interface AuthErrorInfo {
  code: AuthErrorCode
  message: string
}

export function mapAuthError(error: unknown): AuthErrorInfo {
  const code = error instanceof Error && 'code' in error && typeof error.code === 'string' ? error.code : ''
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') return { code: 'INVALID_CREDENTIALS', message: 'The email or password is incorrect.' }
  if (code === 'auth/email-already-in-use') return { code: 'EMAIL_IN_USE', message: 'An account already exists for this email address.' }
  if (code === 'auth/weak-password') return { code: 'WEAK_PASSWORD', message: 'Choose a stronger password.' }
  if (code === 'auth/popup-blocked') return { code: 'POPUP_BLOCKED', message: 'The sign-in popup was blocked. Allow popups and try again.' }
  if (code === 'auth/too-many-requests') return { code: 'TOO_MANY_REQUESTS', message: 'Too many attempts. Wait a moment and try again.' }
  if (code === 'auth/network-request-failed') return { code: 'NETWORK', message: 'A network error occurred. Check your connection and try again.' }
  return { code: 'UNKNOWN', message: 'Authentication could not be completed. Please try again.' }
}

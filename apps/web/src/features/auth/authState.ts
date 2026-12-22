import { createContext } from 'react'
import type { User } from 'firebase/auth'
import type { BootstrapProfile } from './profileService'

export type AuthStatus = 'loading' | 'signedOut' | 'needsVerification' | 'needsUsername' | 'ready' | 'profileError'

export interface AuthContextValue {
  status: AuthStatus
  user: User | null
  profile: BootstrapProfile | null
  error: string | null
  signOut: () => Promise<void>
  refreshVerification: () => Promise<boolean>
  refreshProfile: () => Promise<void>
}

export const AuthContext = createContext<AuthContextValue | null>(null)

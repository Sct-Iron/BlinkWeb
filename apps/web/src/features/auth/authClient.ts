import { getApps, initializeApp } from 'firebase/app'
import {
  connectAuthEmulator,
  getAuth,
  type Auth,
  type User,
} from 'firebase/auth'

const config = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
}

const isConfigured = Object.values(config).every(Boolean)
let emulatorConnected = false

export function isFirebaseConfigured(): boolean {
  return isConfigured
}

export function getFirebaseAuth(): Auth | null {
  if (!isConfigured) return null

  const app = getApps()[0] ?? initializeApp(config)
  const auth = getAuth(app)

  if (import.meta.env.VITE_USE_AUTH_EMULATOR === 'true' && !emulatorConnected) {
    connectAuthEmulator(
      auth,
      import.meta.env.VITE_FIREBASE_AUTH_EMULATOR_URL ?? 'http://127.0.0.1:9099',
      { disableWarnings: true },
    )
    emulatorConnected = true
  }

  return auth
}

export type AuthenticatedUser = User

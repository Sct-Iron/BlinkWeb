import {
  connectFirestoreEmulator,
  getFirestore,
  type Firestore,
} from 'firebase/firestore'
import { getFirebaseApp, isFirebaseConfigured } from './authClient'

let firestore: Firestore | null = null
let emulatorConnected = false

function emulatorEndpoint(): { host: string; port: number } {
  const rawUrl = import.meta.env.VITE_FIREBASE_FIRESTORE_EMULATOR_URL ?? 'http://127.0.0.1:8080'

  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    throw new Error('VITE_FIREBASE_FIRESTORE_EMULATOR_URL must be a valid URL.')
  }

  const port = parsed.port ? Number(parsed.port) : parsed.protocol === 'https:' ? 443 : 80
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error('VITE_FIREBASE_FIRESTORE_EMULATOR_URL must include a valid port.')
  }

  return { host: parsed.hostname, port }
}

export function getFirestoreDb(): Firestore | null {
  if (!isFirebaseConfigured()) return null

  const app = getFirebaseApp()
  if (!app) return null

  firestore ??= getFirestore(app)

  if (import.meta.env.VITE_USE_FIRESTORE_EMULATOR === 'true' && !emulatorConnected) {
    const endpoint = emulatorEndpoint()
    connectFirestoreEmulator(firestore, endpoint.host, endpoint.port)
    emulatorConnected = true
  }

  return firestore
}

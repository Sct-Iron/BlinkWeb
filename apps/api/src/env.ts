import type { DurableObjectNamespace } from '@cloudflare/workers-types'

export interface Env {
  FIREBASE_PROJECT_ID: string
  CORS_ORIGINS: string
  BLINK_INTERNAL_SECRET: string
  FIRESTORE_PROJECT_ID?: string
  FIRESTORE_CLIENT_EMAIL?: string
  FIRESTORE_PRIVATE_KEY?: string
  SUPABASE_URL: string
  SUPABASE_SERVICE_ROLE_KEY: string
  SUPABASE_STORAGE_BUCKET: string
  BLINKS?: DurableObjectNamespace
}

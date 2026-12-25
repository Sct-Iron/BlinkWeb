import type { DurableObjectNamespace, RateLimit } from '@cloudflare/workers-types'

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
  BLINK_PUBLIC_APP_URL?: string
  FIREBASE_WEB_API_KEY?: string
  FIREBASE_SERVICE_ACCOUNT_EMAIL?: string
  FIREBASE_SERVICE_ACCOUNT_PRIVATE_KEY?: string
  AUTH_ACTION_CONTINUE_URL?: string
  BREVO_API_KEY?: string
  BREVO_FROM_EMAIL?: string
  EMAIL_RATE_LIMITER?: RateLimit
  BLINK_LINK_RATE_LIMITER?: RateLimit
  BLINKS?: DurableObjectNamespace
}

import { SignJWT, importPKCS8 } from 'jose'

const googleTokenUrl = 'https://oauth2.googleapis.com/token'
const identityToolkitUrl = 'https://identitytoolkit.googleapis.com/v1/projects'
const brevoUrl = 'https://api.brevo.com/v3/smtp/email'
const identityToolkitScope = 'https://www.googleapis.com/auth/identitytoolkit'

export type EmailAction = 'VERIFY_EMAIL' | 'PASSWORD_RESET'

export class FirebaseActionLinkError extends Error {
  readonly status: number
  readonly providerCode?: string

  constructor(status: number, providerCode?: string) {
    super(`Firebase action-link request failed with ${status}${providerCode ? ` (${providerCode})` : ''}.`)
    this.name = 'FirebaseActionLinkError'
    this.status = status
    this.providerCode = providerCode
  }
}

export interface EmailEnvironment {
  FIREBASE_PROJECT_ID: string
  FIREBASE_WEB_API_KEY?: string
  FIREBASE_SERVICE_ACCOUNT_EMAIL?: string
  FIREBASE_SERVICE_ACCOUNT_PRIVATE_KEY?: string
  FIRESTORE_CLIENT_EMAIL?: string
  FIRESTORE_PRIVATE_KEY?: string
  AUTH_ACTION_CONTINUE_URL?: string
  BREVO_API_KEY?: string
  BREVO_FROM_EMAIL?: string
}

interface OAuthTokenResponse {
  access_token?: string
}

interface OobResponse {
  oobLink?: string
}

function requireValue(value: string | undefined, name: string): string {
  if (!value) throw new Error(`${name} is not configured.`)
  return value
}

function privateKey(value: string): string {
  return value.replace(/\\n/g, '\n')
}

async function getGoogleAccessToken(env: EmailEnvironment): Promise<string> {
  const clientEmail = requireValue(
    env.FIREBASE_SERVICE_ACCOUNT_EMAIL ?? env.FIRESTORE_CLIENT_EMAIL,
    'FIREBASE_SERVICE_ACCOUNT_EMAIL',
  )
  const privateKeyPem = requireValue(
    env.FIREBASE_SERVICE_ACCOUNT_PRIVATE_KEY ?? env.FIRESTORE_PRIVATE_KEY,
    'FIREBASE_SERVICE_ACCOUNT_PRIVATE_KEY',
  )
  const key = await importPKCS8(privateKey(privateKeyPem), 'RS256')
  const now = Math.floor(Date.now() / 1000)
  const assertion = await new SignJWT({ scope: identityToolkitScope })
    .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
    .setIssuer(clientEmail)
    .setSubject(clientEmail)
    .setAudience(googleTokenUrl)
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(key)

  const response = await fetch(googleTokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  })

  if (!response.ok) throw new Error(`Google OAuth token request failed with ${response.status}.`)
  const payload = await response.json() as OAuthTokenResponse
  return requireValue(payload.access_token, 'Google OAuth access token')
}

export async function generateFirebaseActionLink(
  env: EmailEnvironment,
  action: EmailAction,
  email: string,
): Promise<string> {
  try {
    const apiKey = requireValue(env.FIREBASE_WEB_API_KEY, 'FIREBASE_WEB_API_KEY')
    const accessToken = await getGoogleAccessToken(env)
    const response = await fetch(
      `${identityToolkitUrl}/${encodeURIComponent(env.FIREBASE_PROJECT_ID)}/accounts:sendOobCode?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          requestType: action,
          email,
          continueUrl: requireValue(env.AUTH_ACTION_CONTINUE_URL, 'AUTH_ACTION_CONTINUE_URL'),
          returnOobLink: true,
        }),
      },
    )

    if (!response.ok) {
      const providerCode = await firebaseErrorCode(response)
      throw new FirebaseActionLinkError(response.status, providerCode)
    }
    const payload = await response.json() as OobResponse
    return requireValue(payload.oobLink, 'Firebase action link')
  } catch (error) {
    console.error('Firebase action-link generation failed.', {
      action,
      status: error instanceof FirebaseActionLinkError ? error.status : undefined,
      providerCode: error instanceof FirebaseActionLinkError ? error.providerCode : undefined,
      reason: error instanceof Error ? error.message : String(error),
    })
    throw error
  }
}

async function firebaseErrorCode(response: Response): Promise<string | undefined> {
  try {
    const payload = await response.clone().json() as {
      error?: { status?: unknown; message?: unknown }
    }
    const code = payload.error?.status ?? payload.error?.message
    return typeof code === 'string' ? code.slice(0, 120) : undefined
  } catch {
    return undefined
  }
}

export async function sendBrandedEmail(
  env: EmailEnvironment,
  recipient: string,
  subject: string,
  html: string,
): Promise<void> {
  const apiKey = requireValue(env.BREVO_API_KEY, 'BREVO_API_KEY')
  const from = requireValue(env.BREVO_FROM_EMAIL, 'BREVO_FROM_EMAIL')
  const sender = parseSender(from)
  const response = await fetch(brevoUrl, {
    method: 'POST',
    headers: {
      'api-key': apiKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      sender,
      to: [{ email: recipient }],
      subject,
      htmlContent: html,
    }),
  })

  if (!response.ok) throw new Error(`Brevo email request failed with ${response.status}.`)
}

function parseSender(value: string): { name?: string; email: string } {
  const match = value.match(/^\s*(.*?)\s*<([^<>\s]+)>\s*$/)
  if (match) return { name: match[1].trim() || undefined, email: match[2] }
  return { email: value.trim() }
}

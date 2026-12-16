import { SignJWT, importPKCS8 } from 'jose'

const googleTokenUrl = 'https://oauth2.googleapis.com/token'
const identityToolkitUrl = 'https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode'
const resendUrl = 'https://api.resend.com/emails'
const identityToolkitScope = 'https://www.googleapis.com/auth/identitytoolkit'

export type EmailAction = 'VERIFY_EMAIL' | 'PASSWORD_RESET'

export class FirebaseActionLinkError extends Error {
  readonly status: number

  constructor(status: number) {
    super(`Firebase action-link request failed with ${status}.`)
    this.name = 'FirebaseActionLinkError'
    this.status = status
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
  RESEND_API_KEY?: string
  RESEND_FROM_EMAIL?: string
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
  const apiKey = requireValue(env.FIREBASE_WEB_API_KEY, 'FIREBASE_WEB_API_KEY')
  const accessToken = await getGoogleAccessToken(env)
  const response = await fetch(`${identityToolkitUrl}?key=${encodeURIComponent(apiKey)}`, {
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
      targetProjectId: env.FIREBASE_PROJECT_ID,
    }),
  })

  if (!response.ok) throw new FirebaseActionLinkError(response.status)
  const payload = await response.json() as OobResponse
  return requireValue(payload.oobLink, 'Firebase action link')
}

export async function sendBrandedEmail(
  env: EmailEnvironment,
  recipient: string,
  subject: string,
  html: string,
): Promise<void> {
  const apiKey = requireValue(env.RESEND_API_KEY, 'RESEND_API_KEY')
  const from = requireValue(env.RESEND_FROM_EMAIL, 'RESEND_FROM_EMAIL')
  const response = await fetch(resendUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ from, to: [recipient], subject, html }),
  })

  if (!response.ok) throw new Error(`Resend email request failed with ${response.status}.`)
}

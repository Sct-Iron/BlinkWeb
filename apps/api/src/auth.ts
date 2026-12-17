import { decodeProtectedHeader, importX509, jwtVerify, type JWTPayload } from 'jose'

const firebaseCertificateUrl =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
const defaultCertificateCacheLifetimeMs = 60 * 60 * 1000

interface CertificateCache {
  certificates: Record<string, string>
  expiresAt: number
}

let certificateCache: CertificateCache | null = null
let certificateFetch: Promise<CertificateCache> | null = null

export interface AuthenticatedUser {
  uid: string
  email?: string
  displayName?: string
}

export function parseBearerToken(header: string | null): string | null {
  if (!header) return null

  const match = /^Bearer\s+([^\s]+)$/i.exec(header.trim())
  return match?.[1] ?? null
}

function assertFirebasePayload(payload: JWTPayload): AuthenticatedUser {
  const subject = payload.sub
  const authTime = payload.auth_time
  const issuedAt = payload.iat
  const now = Math.floor(Date.now() / 1000)

  if (!subject || subject.length === 0) {
    throw new Error('Firebase token is missing a subject.')
  }

  if (typeof authTime !== 'number' || authTime > now) {
    throw new Error('Firebase token has an invalid auth_time.')
  }

  if (typeof issuedAt !== 'number' || issuedAt > now) {
    throw new Error('Firebase token has an invalid iat.')
  }

  return {
    uid: subject,
    email: typeof payload.email === 'string' ? payload.email : undefined,
    displayName: typeof payload.name === 'string' ? payload.name : undefined,
  }
}

function getMaxAgeMs(cacheControl: string | null): number {
  const match = cacheControl?.match(/(?:^|,)\s*max-age=(\d+)/i)
  const maxAgeSeconds = match ? Number(match[1]) : Number.NaN

  return Number.isFinite(maxAgeSeconds)
    ? maxAgeSeconds * 1000
    : defaultCertificateCacheLifetimeMs
}

async function fetchFirebaseCertificates(): Promise<CertificateCache> {
  const response = await fetch(firebaseCertificateUrl)

  if (!response.ok) {
    throw new Error(`Firebase certificate request failed with ${response.status}.`)
  }

  const certificates = (await response.json()) as Record<string, string>

  return {
    certificates,
    expiresAt: Date.now() + getMaxAgeMs(response.headers.get('Cache-Control')),
  }
}

async function getFirebaseCertificates(forceRefresh = false): Promise<CertificateCache> {
  if (!forceRefresh && certificateCache && certificateCache.expiresAt > Date.now()) {
    return certificateCache
  }

  if (!certificateFetch) {
    certificateFetch = fetchFirebaseCertificates()
      .then((cache) => {
        certificateCache = cache
        return cache
      })
      .finally(() => {
        certificateFetch = null
      })
  }

  return certificateFetch
}

export async function verifyFirebaseIdToken(
  token: string,
  projectId: string,
): Promise<AuthenticatedUser> {
  const protectedHeader = decodeProtectedHeader(token)

  if (protectedHeader.alg !== 'RS256' || !protectedHeader.kid) {
    throw new Error('Firebase token has an unsupported signing key.')
  }

  let certificateCache = await getFirebaseCertificates()
  let certificate = certificateCache.certificates[protectedHeader.kid]

  if (!certificate) {
    certificateCache = await getFirebaseCertificates(true)
    certificate = certificateCache.certificates[protectedHeader.kid]
  }

  if (!certificate) {
    throw new Error('Firebase token has an unsupported signing key.')
  }

  const key = await importX509(certificate, 'RS256')
  const { payload } = await jwtVerify(token, key, {
    algorithms: ['RS256'],
    audience: projectId,
    issuer: `https://securetoken.google.com/${projectId}`,
  })

  return assertFirebasePayload(payload)
}

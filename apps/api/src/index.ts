import { apiErrorSchema, healthResponseSchema } from '@blinkweb/shared'
import { parseBearerToken, verifyFirebaseIdToken, type AuthenticatedUser } from './auth.ts'

export interface Env {
  FIREBASE_PROJECT_ID: string
  CORS_ORIGINS: string
}

const preflightMaxAgeSeconds = 600

function parseAllowedOrigins(value: string): Set<string> {
  const origins = value
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)

  if (origins.length === 0) {
    throw new Error('CORS_ORIGINS must contain at least one origin.')
  }

  const normalizedOrigins = new Set<string>()

  for (const origin of origins) {
    const parsed = new URL(origin)
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.pathname !== '/' || parsed.search || parsed.hash) {
      throw new Error(`CORS_ORIGINS contains an invalid origin: ${origin}`)
    }

    normalizedOrigins.add(parsed.origin)
  }

  return normalizedOrigins
}

function getRequestOrigin(request: Request, env: Env): string | null {
  const allowedOrigins = parseAllowedOrigins(env.CORS_ORIGINS)
  const requestOrigin = request.headers.get('Origin')
  if (!requestOrigin) return null

  return allowedOrigins.has(requestOrigin) ? requestOrigin : null
}

function withCors(response: Response, origin: string | null, isPreflight = false): Response {
  const headers = new Headers(response.headers)
  headers.append('Vary', 'Origin')

  if (origin) headers.set('Access-Control-Allow-Origin', origin)
  headers.set('Access-Control-Allow-Headers', 'Authorization, Content-Type')
  headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  if (isPreflight) headers.set('Access-Control-Max-Age', String(preflightMaxAgeSeconds))

  return new Response(response.body, { status: response.status, headers })
}

function jsonResponse(body: unknown, status: number, origin: string | null, isPreflight = false): Response {
  return withCors(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    }),
    origin,
    isPreflight,
  )
}

async function authenticate(request: Request, env: Env, origin: string | null): Promise<AuthenticatedUser | Response> {
  const token = parseBearerToken(request.headers.get('Authorization'))

  if (!token) {
    return jsonResponse(apiErrorSchema.parse({ code: 'UNAUTHENTICATED', message: 'Authentication is required.' }), 401, origin)
  }

  try {
    return await verifyFirebaseIdToken(token, env.FIREBASE_PROJECT_ID)
  } catch (error) {
    console.error('Firebase ID token verification failed.', {
      reason: error instanceof Error ? error.message : String(error),
    })

    return jsonResponse(apiErrorSchema.parse({ code: 'UNAUTHENTICATED', message: 'The Firebase ID token is invalid.' }), 401, origin)
  }
}

export async function handleRequest(request: Request, env: Env): Promise<Response> {
  try {
    const origin = getRequestOrigin(request, env)

    if (request.method === 'OPTIONS') {
      return withCors(new Response(null, { status: 204 }), origin, true)
    }

    const url = new URL(request.url)

    if (request.method === 'GET' && url.pathname === '/health') {
      const user = await authenticate(request, env, origin)
      if (user instanceof Response) return user

      return jsonResponse(healthResponseSchema.parse({ ok: true, userId: user.uid }), 200, origin)
    }

    return jsonResponse(apiErrorSchema.parse({ code: 'NOT_FOUND', message: 'Route not found.' }), 404, origin)
  } catch (error) {
    console.error('Unhandled API request error.', {
      reason: error instanceof Error ? error.message : String(error),
    })

    let origin: string | null = null
    try {
      origin = getRequestOrigin(request, env)
    } catch {
      // Configuration errors cannot produce a trusted CORS origin.
    }

    return jsonResponse(
      apiErrorSchema.parse({ code: 'INTERNAL', message: 'An unexpected server error occurred.' }),
      500,
      origin,
    )
  }
}

export default { fetch: handleRequest }

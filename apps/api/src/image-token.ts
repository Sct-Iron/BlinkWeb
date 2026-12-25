const tokenByteLength = 32

function encodeBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)

  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/u, '')
}

export interface IssuedImageToken {
  token: string
  tokenHash: string
}

export async function issueImageToken(): Promise<IssuedImageToken> {
  const bytes = new Uint8Array(tokenByteLength)
  crypto.getRandomValues(bytes)
  const token = encodeBase64Url(bytes)

  return { token, tokenHash: await hashImageToken(token) }
}

export async function hashImageToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
  return encodeBase64Url(new Uint8Array(digest))
}

export async function matchesImageToken(token: string, expectedHash: string): Promise<boolean> {
  const actualHash = await hashImageToken(token)
  if (actualHash.length !== expectedHash.length) return false
  let difference = 0
  for (let index = 0; index < actualHash.length; index += 1) {
    difference |= actualHash.charCodeAt(index) ^ expectedHash.charCodeAt(index)
  }
  return difference === 0
}

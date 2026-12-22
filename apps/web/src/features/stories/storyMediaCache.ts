const databaseName = 'blinkweb-private-story-media'
const databaseVersion = 1
const objectStoreName = 'media'
const cacheVersion = 1
const maxCacheBytes = 100 * 1024 * 1024

export interface CachedStoryMedia {
  key: string
  userId: string
  storyId: string
  blob: Blob
  contentType: string
  cachedAt: number
  expiresAt: number
  lastAccessedAt: number
  size: number
  version: number
}

function cacheKey(userId: string, storyId: string): string {
  return `${userId}:${storyId}`
}

function openDatabase(factory: IDBFactory | undefined = globalThis.indexedDB): Promise<IDBDatabase | null> {
  if (!factory) return Promise.resolve(null)
  return new Promise((resolve, reject) => {
    const request = factory.open(databaseName, databaseVersion)
    request.onupgradeneeded = () => {
      const database = request.result
      if (!database.objectStoreNames.contains(objectStoreName)) {
        const store = database.createObjectStore(objectStoreName, { keyPath: 'key' })
        store.createIndex('userId', 'userId')
        store.createIndex('expiresAt', 'expiresAt')
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('Story media cache could not be opened.'))
    request.onblocked = () => reject(new Error('Story media cache upgrade is blocked.'))
  })
}

async function runTransaction<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  try {
    const database = await openDatabase()
    if (!database) return null
    const result = await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(objectStoreName, mode)
      const request = action(transaction.objectStore(objectStoreName))
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error ?? new Error('Story media cache request failed.'))
      transaction.onabort = () => reject(transaction.error ?? new Error('Story media cache transaction failed.'))
    })
    database.close()
    return result
  } catch {
    return null
  }
}

export async function getCachedStoryMedia(userId: string, storyId: string, now = Date.now()): Promise<Blob | null> {
  const entry = await runTransaction<CachedStoryMedia | undefined>('readwrite', (store) => store.get(cacheKey(userId, storyId)))
  if (!entry) return null
  if (entry.version !== cacheVersion || entry.expiresAt <= now || entry.userId !== userId) {
    await deleteCachedStoryMedia(userId, storyId)
    return null
  }
  await runTransaction('readwrite', (store) => store.put({ ...entry, lastAccessedAt: now }))
  return entry.blob
}

export async function setCachedStoryMedia(userId: string, storyId: string, blob: Blob, expiresAt: number): Promise<void> {
  if (expiresAt <= Date.now() || blob.size > maxCacheBytes) return
  const now = Date.now()
  const entry: CachedStoryMedia = {
    key: cacheKey(userId, storyId), userId, storyId, blob,
    contentType: blob.type || 'application/octet-stream', cachedAt: now,
    expiresAt, lastAccessedAt: now, size: blob.size, version: cacheVersion,
  }
  await runTransaction('readwrite', (store) => store.put(entry))
  await evictOldStoryMedia(userId, storyId)
}

export async function deleteCachedStoryMedia(userId: string, storyId: string): Promise<void> {
  await runTransaction('readwrite', (store) => store.delete(cacheKey(userId, storyId)))
}

export async function clearCachedStoryMediaForUser(userId: string): Promise<void> {
  const entries = await runTransaction<CachedStoryMedia[]>('readonly', (store) => store.index('userId').getAll(userId))
  if (!entries) return
  await Promise.all(entries.map((entry) => deleteCachedStoryMedia(userId, entry.storyId)))
}

export async function pruneCachedStoryMedia(userId: string, activeStoryIds: ReadonlySet<string>, now = Date.now()): Promise<void> {
  const entries = await runTransaction<CachedStoryMedia[]>('readonly', (store) => store.index('userId').getAll(userId))
  if (!entries) return
  const stale = entries.filter((entry) => entry.expiresAt <= now || entry.version !== cacheVersion || !activeStoryIds.has(entry.storyId))
  await Promise.all(stale.map((entry) => deleteCachedStoryMedia(userId, entry.storyId)))
}

async function evictOldStoryMedia(userId: string, keepStoryId: string): Promise<void> {
  const entries = await runTransaction<CachedStoryMedia[]>('readonly', (store) => store.index('userId').getAll(userId))
  if (!entries) return
  let totalBytes = entries.reduce((total, entry) => total + entry.size, 0)
  const oldestFirst = entries.filter((entry) => entry.storyId !== keepStoryId).sort((a, b) => a.lastAccessedAt - b.lastAccessedAt)
  for (const entry of oldestFirst) {
    if (totalBytes <= maxCacheBytes) break
    await deleteCachedStoryMedia(userId, entry.storyId)
    totalBytes -= entry.size
  }
}
